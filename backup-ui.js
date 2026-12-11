/** מסך "גיבוי ושחזור" + חלון תצוגה מקדימה לשחזור (קובץ / ענן). */
import {
  localParsed, summarize, exportFullBackup, exportLegacyData, readBackupFile, planRestore, applyPlan,
  saveAutoBackup, listAutoBackups, autoBackupToFile, downloadJson, parsedFromRaw,
} from "./backup.js";

let ctx = null;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const CHEV = '<svg class="ico ico--chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6"/></svg>';
const fmtDate = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "תאריך לא ידוע";
  return `${d.toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" })} · ${d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}`;
};

export function initBackupUi(c) {
  ctx = c;
  const view = document.getElementById("viewBackup");
  view?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-bk]");
    if (!b) return;
    const act = b.dataset.bk;
    if (act === "export") {
      exportFullBackup();
      ctx.toast("הגיבוי ירד כקובץ (תיקיית הורדות).");
      renderBackupPage();
    } else if (act === "import") document.getElementById("backupFileInput")?.click();
    else if (act === "cloud") ctx.openCloudSettings();
    else if (act === "auto-restore") {
      const entry = listAutoBackups().find((x) => x.id === b.dataset.id);
      if (entry) openRestorePreview({ source: "גיבוי אוטומטי במכשיר", createdAt: entry.at, data: parsedFromRaw(entry.keys), note: entry.reason });
    } else if (act === "auto-download") {
      const entry = listAutoBackups().find((x) => x.id === b.dataset.id);
      if (entry) downloadJson(autoBackupToFile(entry), `idea-planner-auto-backup-${entry.at.slice(0, 10)}.json`);
    }
  });
  document.getElementById("backupFileInput")?.addEventListener("change", async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const b = await readBackupFile(file);
      openRestorePreview({ source: `קובץ: ${file.name}`, createdAt: b.createdAt, data: b.data, legacy: b.kind === "legacy" });
    } catch (err) {
      ctx.toast(String(err?.message || "לא הצלחתי לקרוא את הקובץ."), { durationMs: 6000 });
    }
  });
  document.getElementById("legacyExportBtn")?.addEventListener("click", () => {
    const f = exportLegacyData();
    const rows = summarize(f.data).map((r) => `${r.label}: ${r.text}`).join(" · ");
    ctx.toast(`הקובץ ירד. ${rows || "לא נמצאו נתונים ישנים במכשיר."}`, { durationMs: 7000 });
  });
}

export function renderBackupPage() {
  const root = document.getElementById("backupContent");
  if (!root) return;
  const rows = summarize(localParsed());
  const autos = listAutoBackups();
  root.innerHTML = `
    <div class="bk-actions">
      <button type="button" class="btn bk-primary" data-bk="export">הורדת גיבוי מלא</button>
      <button type="button" class="btn btn--secondary" data-bk="import">שחזור מקובץ…</button>
    </div>
    <p class="bk-hint">הקובץ כולל את כל מה שבמכשיר הזה. שחזור לא דורס בשקט — קודם רואים מה ישתנה, והמכשיר נשמר אוטומטית לפני כל שחזור.</p>

    <div class="section-label">מה שמור במכשיר עכשיו</div>
    <div class="group-list bk-list">${
      rows.length
        ? rows.map((r) => `<div class="bk-row"><span class="bk-row-main"><span class="bk-row-title">${esc(r.label)}</span></span><span class="bk-row-val">${esc(r.text)}</span></div>`).join("")
        : '<div class="bk-row"><span class="bk-row-val">אין נתונים שמורים.</span></div>'
    }</div>

    <div class="section-label">גיבוי לענן</div>
    <div class="group-list bk-list">
      <button type="button" class="set-row bk-link" data-bk="cloud"><span class="set-row-main"><span class="set-row-title">התחברות Google וגיבוי לענן</span><span class="set-row-sub">שחזור מהענן מציג תצוגה מקדימה ושומר גיבוי במכשיר לפני כן</span></span>${CHEV}</button>
    </div>

    <div class="section-label">גיבויים אוטומטיים במכשיר</div>
    <div class="group-list bk-list">${
      autos.length
        ? autos
            .map(
              (a) => `<div class="bk-row"><span class="bk-row-main"><span class="bk-row-title">${esc(fmtDate(a.at))}</span><span class="bk-row-sub">${esc(a.reason)}</span></span>
              <span class="bk-row-actions"><button type="button" class="link-btn" data-bk="auto-restore" data-id="${esc(a.id)}">שחזור</button><button type="button" class="link-btn" data-bk="auto-download" data-id="${esc(a.id)}">הורדה</button></span></div>`,
            )
            .join("")
        : '<div class="bk-row"><span class="bk-row-val">עוד לא נוצרו. נשמרים לפני שחזור או איפוס (עד 5 אחרונים).</span></div>'
    }</div>`;
}

/* ---------- restore preview ---------- */

let dlg = null;
function ensureDialog() {
  if (dlg) return dlg;
  dlg = document.createElement("dialog");
  dlg.id = "restoreDialog";
  dlg.className = "dialog dialog--wide";
  document.body.appendChild(dlg);
  return dlg;
}

/**
 * @param {{source:string, createdAt?:string, data:Record<string,any>, note?:string, legacy?:boolean}} opts
 */
export function openRestorePreview(opts) {
  const d = ensureDialog();
  let mode = "merge";
  const draw = () => {
    const plan = planRestore(opts.data, mode).filter((p) => !p.hidden);
    const changed = plan.filter((p) => p.changed);
    const lose = plan.filter((p) => p.willLose);
    const nothing = !changed.length;
    d.innerHTML = `<div class="dialog-inner rs">
      <div class="dialog-title">שחזור מגיבוי</div>
      <div class="rs-meta">
        <div><span>מקור</span><b>${esc(opts.source)}</b></div>
        <div><span>נשמר ב־</span><b>${esc(opts.createdAt ? fmtDate(opts.createdAt) : "תאריך לא ידוע")}</b></div>
        ${opts.note ? `<div><span>הערה</span><b>${esc(opts.note)}</b></div>` : ""}
      </div>
      <div class="segmented rs-seg" role="tablist">
        <button type="button" class="seg ${mode === "merge" ? "active" : ""}" data-rs-mode="merge">מיזוג (מומלץ)</button>
        <button type="button" class="seg ${mode === "replace" ? "active" : ""}" data-rs-mode="replace">החלפה</button>
      </div>
      <p class="dialog-text">${
        mode === "merge"
          ? "מוסיף רק מה שחסר במכשיר. מה שכבר כאן לא נמחק ולא נדרס."
          : "הנתונים שבגיבוי יחליפו את אלה שבמכשיר, בכל חלק שמופיע בגיבוי."
      }</p>
      <div class="group-list rs-list">${plan
        .map(
          (p) => `<div class="rs-row ${p.changed ? "" : "is-same"}">
          <div class="rs-row-head"><span class="rs-row-title">${esc(p.label)}</span><span class="rs-badge ${p.changed ? "" : "rs-badge--muted"}">${
            !p.changed ? "ללא שינוי" : mode === "merge" ? (p.added ? `+${p.added} חדשים` : "יתעדכן") : "יוחלף"
          }</span></div>
          <div class="rs-row-sub">בגיבוי: ${esc(p.file)}</div>
          <div class="rs-row-sub">במכשיר עכשיו: ${esc(p.device)}</div>
          ${mode === "merge" && p.kept ? `<div class="rs-row-sub">${p.kept} פריטים קיימים נשארים כמו שהם</div>` : ""}
        </div>`,
        )
        .join("")}</div>
      ${lose.length ? `<p class="rs-warn">שימי לב: ב־${esc(lose.map((p) => p.label).join(", "))} יש במכשיר יותר מאשר בגיבוי — החלפה תסיר אותם (אבל ייווצר גיבוי אוטומטי שאפשר לשחזר ממנו).</p>` : ""}
      <p class="dialog-hint">לפני השחזור נשמר במכשיר גיבוי אוטומטי של המצב הנוכחי.</p>
      <div class="dialog-actions">
        <button type="button" class="btn" data-rs="apply" ${nothing ? "disabled" : ""}>${nothing ? "אין מה לשחזר" : mode === "merge" ? "מיזוג הנתונים" : "החלפת הנתונים"}</button>
        <button type="button" class="btn btn--secondary" data-rs="cancel">ביטול</button>
      </div>
    </div>`;
  };
  d.onclick = (e) => {
    const m = e.target.closest("[data-rs-mode]");
    if (m) {
      mode = m.dataset.rsMode;
      draw();
      return;
    }
    const a = e.target.closest("[data-rs]");
    if (!a) return;
    if (a.dataset.rs === "cancel") {
      d.close();
      return;
    }
    if (a.dataset.rs === "apply") {
      const plan = planRestore(opts.data, mode);
      const snap = saveAutoBackup(
        `לפני שחזור (${mode === "merge" ? "מיזוג" : "החלפה"}) מ־${opts.source.replace(/^קובץ: /, "")}`.slice(0, 120),
      );
      if (!snap.ok) {
        // storage full: make the user keep a file copy before we touch anything
        const { exportFullBackup: dl } = { exportFullBackup };
        dl();
        if (!confirm("לא הצלחתי לשמור גיבוי אוטומטי במכשיר (אין מקום). ירד קובץ גיבוי של המצב הנוכחי. להמשיך בשחזור?")) return;
      }
      try {
        applyPlan(plan);
      } catch (err) {
        console.error(err);
        ctx.toast("השחזור נכשל באמצע. אפשר לשחזר את המצב הקודם מ«גיבויים אוטומטיים».", { durationMs: 7000 });
        return;
      }
      d.close();
      ctx.toast("השחזור הושלם. טוענת מחדש…", { durationMs: 3000 });
      setTimeout(() => location.reload(), 700);
    }
  };
  draw();
  d.showModal();
}
