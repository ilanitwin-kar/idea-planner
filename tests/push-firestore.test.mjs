import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
  client_email: "svc@p.iam.gserviceaccount.com",
  private_key: privateKey.replace(/\n/g, "\\n"),
  project_id: "proj-x",
});

test("service-account auth: signed JWT, bearer token, no API key in URL, token cached", async () => {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("oauth2")) return new Response(JSON.stringify({ access_token: "tok123", expires_in: 3600 }), { status: 200 });
    if (init.method === "PATCH") return new Response("{}", { status: 200 });
    return new Response(JSON.stringify({ fields: { payload: { stringValue: JSON.stringify({ subscriptions: [{ endpoint: "e" }], reminders: [] }) } } }), { status: 200 });
  };
  const m = await import("../lib/push-firestore.js");
  const st = await m.loadPushState();
  await m.savePushState({ subscriptions: [], reminders: [], vapid: null });
  const [h, c, sig] = new URLSearchParams(calls[0].init.body).get("assertion").split(".");
  assert.ok(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(sig, "base64url")));
  assert.equal(JSON.parse(Buffer.from(c, "base64url")).scope, "https://www.googleapis.com/auth/datastore");
  assert.equal(st.subscriptions.length, 1);
  assert.match(calls[1].url, /projects\/proj-x\/databases/);
  assert.equal(calls[1].init.headers.Authorization, "Bearer tok123");
  assert.equal(calls[2].init.method, "PATCH");
  assert.ok(!calls[2].url.includes("key="));
  assert.equal(calls.filter((x) => x.url.includes("oauth2")).length, 1);
});
