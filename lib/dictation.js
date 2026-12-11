/**
 * Spoken-punctuation post-processor for Hebrew dictation (shared by the browser and the API).
 * Turns spoken commands ("נקודה", "פסיק", "ירידת שורה", "כותרת מצרכים"…) into marks / line breaks.
 * Deterministic, dependency-free, safe to run more than once on the same text.
 */

/** Commands shown to the user (the tip in the voice sheet and the PR description are built from this). */
export const DICTATION_COMMANDS = [
  { say: ["נקודה"], gives: ".", note: "סוף משפט" },
  { say: ["פסיק"], gives: "," },
  { say: ["נקודתיים", "שתי נקודות"], gives: ":" },
  { say: ["נקודה ופסיק"], gives: ";" },
  { say: ["סימן שאלה"], gives: "?" },
  { say: ["סימן קריאה"], gives: "!" },
  { say: ["מקף"], gives: "-" },
  { say: ["שלוש נקודות"], gives: "…" },
  { say: ["פותחים סוגריים", "סוגריים פותחים"], gives: "(" },
  { say: ["סוגרים סוגריים", "סוגריים סוגרים"], gives: ")" },
  { say: ["ירידת שורה", "שורה חדשה"], gives: "↵" },
  { say: ["פסקה חדשה"], gives: "↵↵", note: "מפרידה בין חלקים" },
  { say: ["כותרת …"], gives: "↵", note: "כותרת בשורה נפרדת: ״כותרת מצרכים״ ← ״מצרכים:״" },
  { say: ["סעיף", "תבליט"], gives: "•", note: "שורה חדשה עם תבליט" },
];

/* ---------- token helpers ---------- */

const EDGE_PUNCT = /^[\s"'״׳“”‘’.,;:!?()[\]{}…\-–—]+|[\s"'״׳“”‘’.,;:!?()[\]{}…\-–—]+$/g;
// Hebrew points/cantillation (niqqud) — ignored when matching
const NIQQUD = /[\u0591-\u05C7]/g;

function norm(tok) {
  return tok.replace(NIQQUD, "").replace(EDGE_PUNCT, "").replace(/[״"]/g, "").replace(/'/g, "");
}
function trailing(tok) {
  const m = /[.,;:!?…]+$/.exec(tok);
  return m ? m[0] : "";
}

/** words that make "נקודה" a real noun ("עד נקודה שבה…") */
const NOT_DOT_PREV = new Set(["אותה", "באותה", "עד", "זו", "הזו", "הזאת", "כל", "איזו", "אחרונה", "ראשונה"]);
const NOT_DOT_NEXT = new Set(["שבה", "שבו", "בה", "זו", "הזו", "הזאת", "זאת", "אחת", "אחרת", "שוב"]);

/** [phrase tokens, kind, payload] — longest phrase wins. A leading ו is accepted on the first word. */
const CMD = [
  ["נקודה ופסיק", "mark", ";"],
  ["נקודה פסיק", "mark", ";"],
  ["שלוש נקודות", "mark", "…"],
  ["שתי נקודות", "mark", ":"],
  ["נקודתיים", "mark", ":"],
  ["נקודותיים", "mark", ":"],
  ["נקודתים", "mark", ":"],
  ["נקודה", "mark", ".", { guard: true }],
  ["פסיק", "mark", ","],
  ["סימן שאלה", "mark", "?"],
  ["סימן קריאה", "mark", "!"],
  ["מקף", "dash", "-"],
  ["סוגריים פותחים", "open", "("],
  ["פותחים סוגריים", "open", "("],
  ["פתח סוגריים", "open", "("],
  ["פתיחת סוגריים", "open", "("],
  ["סוגריים סוגרים", "mark", ")"],
  ["סוגרים סוגריים", "mark", ")"],
  ["סגור סוגריים", "mark", ")"],
  ["סגירת סוגריים", "mark", ")"],
  ["ירידת שורה", "nl", 1],
  ["ירידה שורה", "nl", 1],
  ["שורה חדשה", "nl", 1],
  ["שורה הבאה", "nl", 1],
  ["פסקה חדשה", "nl", 2],
  ["סעיף חדש", "bullet", 1],
  ["תבליט חדש", "bullet", 1],
  ["סעיף", "bullet", 1],
  ["תבליט", "bullet", 1],
  ["כותרת", "heading", 0],
]
  .map(([p, kind, val, opt]) => ({ words: p.split(" "), kind, val, opt: opt ?? {} }))
  .sort((a, b) => b.words.length - a.words.length);

function matchAt(toks, i) {
  for (const c of CMD) {
    if (i + c.words.length > toks.length) continue;
    let ok = true;
    for (let k = 0; k < c.words.length; k++) {
      let w = toks[i + k].n;
      if (k === 0 && w.length > c.words[0].length && w[0] === "ו" && w.slice(1) === c.words[0]) w = w.slice(1);
      if (w !== c.words[k]) { ok = false; break; }
    }
    if (!ok) continue;
    if (c.opt.guard) {
      if (NOT_DOT_PREV.has(toks[i - 1]?.n) || NOT_DOT_NEXT.has(toks[i + c.words.length]?.n)) continue;
    }
    return { cmd: c, len: c.words.length };
  }
  return null;
}

/** headings she is likely to dictate — closes the heading without needing "ירידת שורה" */
const KNOWN_HEADING = [
  /^(מצרכים|רכיבים|חומרים|מרכיבים|הערות|טיפים|הוראות|שלבים|תוספות|קישוט|ציפוי|מילוי|בצק|קרם|רוטב)$/,
  /^(אופן הכנה|דרך הכנה|הוראות הכנה|שלבי הכנה|אופן ההכנה|דרך ההכנה|הכנה|שלבי ההכנה)$/,
  /^(ל|ב)[א-ת]{2,}$/, // לבצק, לקרם, למילוי, לציפוי…
  /^(ל|ב)[א-ת]{2,} (ול|ו)[א-ת]{2,}$/,
];
const isKnownHeading = (s) => KNOWN_HEADING.some((r) => r.test(s));
const HEADING_MAX_WORDS = 5;

/* ---------- builder ---------- */

class Out {
  constructor() { this.s = ""; }
  get empty() { return this.s === ""; }
  word(w) {
    const t = this.s;
    const afterBullet = /(^|\n)- $/.test(t);
    if (t === "" || t.endsWith("\n") || t.endsWith("(") || afterBullet) this.s += w;
    else this.s += ` ${w}`;
  }
  mark(m) {
    this.s = this.s.replace(/[ \t]+$/, "");
    if (!this.s || this.s.endsWith("\n")) return; // nothing to attach to
    if (/[.,;:!?]$/.test(this.s) && m.length === 1 && /[.,;:!?]/.test(m)) this.s = this.s.slice(0, -1);
    this.s += m;
  }
  open(m) {
    this.s = this.s.replace(/[ \t]+$/, "");
    this.s += this.s && !this.s.endsWith("\n") ? ` ${m}` : m;
  }
  dash() {
    this.s = this.s.replace(/[ \t]+$/, "");
    if (!this.s || this.s.endsWith("\n")) return;
    this.s += " -";
  }
  nl(n) {
    this.s = this.s.replace(/[ \t]+$/, "").replace(/,$/, "");
    if (!this.s) return;
    const have = /\n*$/.exec(this.s)[0].length;
    if (have < n) this.s += "\n".repeat(n - have);
  }
  bullet() {
    this.nl(1);
    this.s += "- ";
  }
  heading(text, withColon) {
    this.nl(this.s ? 2 : 0);
    this.s += `${text}${withColon ? ":" : ""}\n`;
  }
}

/** Convert a raw transcript (spoken commands as words) to written text. */
export function applyDictationCommands(raw) {
  const input = String(raw ?? "").replace(/\r/g, "");
  if (!input.trim()) return "";
  // Split into tokens; keep explicit line breaks as their own tokens.
  const toks = [];
  for (const [li, line] of input.split("\n").entries()) {
    if (li > 0) toks.push({ t: "\n", n: "\n", nlTok: true });
    for (const w of line.split(/[ \t]+/)) if (w) toks.push({ t: w, n: norm(w) });
  }
  const out = new Out();
  for (let i = 0; i < toks.length; ) {
    const tk = toks[i];
    if (tk.nlTok) {
      out.nl(1);
      // a blank line in the source stays a blank line
      if (toks[i + 1]?.nlTok) { out.nl(2); while (toks[i + 1]?.nlTok) i++; }
      i++;
      continue;
    }
    if (!tk.n) { out.word(tk.t); i++; continue; } // a lone mark such as "-" or "—"
    const m = matchAt(toks, i);
    if (!m) { out.word(tk.t); i++; continue; }
    const { cmd, len } = m;
    i += len;
    switch (cmd.kind) {
      case "mark": out.mark(cmd.val); break;
      case "open": out.open(cmd.val); break;
      case "dash": out.dash(); break;
      case "nl": out.nl(cmd.val); break;
      case "bullet": out.bullet(); break;
      case "heading": {
        const words = [];
        let colon = false;
        while (i < toks.length && words.length < HEADING_MAX_WORDS) {
          const t = toks[i];
          if (t.nlTok) { i++; break; }
          const nx = matchAt(toks, i);
          if (nx && ["nl", "mark"].includes(nx.cmd.kind)) {
            // heading ends at an explicit break; ":" "." are swallowed, a comma is not part of it
            if (nx.cmd.kind === "nl" || nx.cmd.val === ":" || nx.cmd.val === ".") { colon = nx.cmd.val === ":"; i += nx.len; }
            break;
          }
          if (nx && nx.cmd.kind === "heading") break;
          if (!t.n) { i++; continue; }
          words.push(t.n);
          i++;
          const tr = trailing(t.t);
          if (tr) { colon = tr.includes(":"); break; }
          if (isKnownHeading(words.join(" ")) && !isKnownHeading(`${words.join(" ")} ${toks[i]?.n ?? ""}`)) break;
        }
        const text = words.join(" ");
        if (text) out.heading(text, colon || isKnownHeading(text));
        break;
      }
      default: break;
    }
  }
  return out.s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trimEnd();
}

/** Join an already-written base text with new dictated text, keeping line structure. */
export function joinDictation(base, addition) {
  const a = String(base ?? "").replace(/[ \t]+$/g, "");
  const b = String(addition ?? "").trim();
  if (!a) return b;
  if (!b) return a;
  return /[\n(]$/.test(a) ? `${a}${b}` : `${a} ${b}`;
}

/**
 * What the transcript box shows during LIVE dictation: the text that was there before, plus everything heard so far —
 * confirmed (final) segments AND the still-changing interim words — with spoken commands applied to the whole.
 * Interim words are shown immediately (raw, as heard); they are replaced by the confirmed version when it arrives.
 */
export function liveDisplay(base, finalRaw, interim) {
  const heard = `${String(finalRaw ?? "").trim()} ${String(interim ?? "").trim()}`.trim();
  return joinDictation(base, applyDictationCommands(heard));
}

/* ---------- hints for the transcription / parsing models ---------- */

export const TRANSCRIBE_PROMPT =
  "תמלול הכתבה בעברית של מתכון למטבח (אפייה ובישול). הדוברת מכתיבה סימני פיסוק ומבנה במילים: נקודה, פסיק, נקודתיים, סימן שאלה, סימן קריאה, מקף, סוגריים פותחים, סוגריים סוגרים, ירידת שורה, שורה חדשה, פסקה חדשה, כותרת, סעיף. כתבי את המילים האלה בדיוק כפי שנאמרו, ואל תמירי אותן לסימנים. מילות מטבח: קמח, סוכר, שמרים, חמאה, ביצים, גרם, כוס, כף, כפית, תבנית, תנור, מעלות.";

export const PARSE_DICTATION_NOTE = `הטקסט הוא תמלול של הכתבה בקול. הדוברת אמרה סימני פיסוק ומבנה במילים, והם כבר הומרו לסימנים ולירידות שורה (למשל: נקודה, פסיק, נקודתיים, ירידת שורה, פסקה חדשה, כותרת).
- כבדי ירידות שורה ושורות ריקות כגבולות בין חלקים. שורה שמסתיימת בנקודתיים היא כותרת של קבוצה (למשל "לבצק:" או "מצרכים:") — השתמשי בה כ-group למצרכים שאחריה.
- אם סימנים כאלה בכל זאת נשארו כמילים בטקסט ("נקודה", "פסיק", "ירידת שורה"), התעלמי מהן כמילים והתייחסי אליהן כסימני פיסוק.
- גם כשלא נאמרו פקודות: הסיקי לבד מה שם המתכון, איפה מתחילים המצרכים (רשימת כמויות), איפה מתחילות ההוראות, ואילו משפטים הם טיפים והערות. השם הוא בדרך כלל המשפט הראשון.
- שגיאות תמלול ברורות במילות מטבח תקני לפי ההקשר, אבל אל תמציאי מצרכים או כמויות.`;
