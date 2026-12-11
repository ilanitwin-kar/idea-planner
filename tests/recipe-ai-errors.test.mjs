import test from "node:test";
import assert from "node:assert/strict";
import { hebrewError } from "../lib/recipe-ai.js";

const err = (name, statusCode, message, extra = {}) => Object.assign(new Error(message), { name, statusCode, ...extra });

test("403 'add a credit card' is reported as card needed, not credits ran out", () => {
  const e = hebrewError(err("GatewayInternalServerError", 403, "To use free AI Gateway credit, add a credit card in the Vercel dashboard at https://vercel.com/x/~/ai-gateway?modal=add-credit-card."));
  assert.equal(e.code, "needs_card");
  assert.doesNotMatch(e.error, /נגמרו/);
  assert.match(e.error, /כרטיס אשראי/);
});

test("402 is no credits", () => {
  assert.equal(hebrewError(err("GatewayError", 402, "Insufficient funds")).code, "no_credits");
});

test("budget exceeded", () => {
  assert.equal(hebrewError(err("GatewayError", 402, "quota_for_entity_exceeded")).code, "budget");
});

test("401 is auth", () => {
  assert.equal(hebrewError(err("GatewayAuthenticationError", 401, "Authentication failed")).code, "auth");
});

test("other 403 is forbidden, not credits", () => {
  const e = hebrewError(err("GatewayForbiddenError", 403, "Forbidden"));
  assert.equal(e.code, "forbidden");
  assert.doesNotMatch(e.error, /נגמרו/);
});

test("429, 413, 404, generic", () => {
  assert.equal(hebrewError(err("GatewayRateLimitError", 429, "Rate limit exceeded")).code, "rate_limit");
  assert.equal(hebrewError(err("Error", 413, "Payload Too Large")).code, "too_large");
  assert.equal(hebrewError(err("GatewayModelNotFoundError", 404, "Model not found")).code, "model_unavailable");
  assert.equal(hebrewError(err("Error", 500, "boom")).code, "unknown");
});

test("retry wrapper is unwrapped", () => {
  const inner = err("GatewayInternalServerError", 403, "To use free AI Gateway credit, add a credit card");
  const wrap = Object.assign(new Error("Failed after 3 attempts"), { name: "AI_RetryError", lastError: inner });
  assert.equal(hebrewError(wrap).code, "needs_card");
});

test("403 free-tier model blocked gets its own message", () => {
  const e = hebrewError(err("GatewayInternalServerError", 403, "Free tier users do not have access to this model. Buy AI Gateway Credit at https://vercel.com/d?... to use it (pricing: https://vercel.com/ai-gateway/models/openai/gpt-5.6-terra), or switch to a model available on the free tier: https://vercel.com/ai-gateway/models?freeTier=true."));
  assert.equal(e.code, "model_not_free");
  assert.doesNotMatch(e.error, /נגמרו/);
});

test("default models are free-tier ones (no gemini-3.x / gpt-5.6 / gpt-transcribe)", async () => {
  const m = await import("../lib/recipe-ai.js");
  assert.equal(m.PARSE_MODEL, "google/gemini-2.5-flash");
  for (const id of [...m.PARSE_MODELS, ...m.TRANSCRIBE_MODELS]) assert.doesNotMatch(id, /gemini-3|gpt-5\.6|gpt-transcribe/);
});
