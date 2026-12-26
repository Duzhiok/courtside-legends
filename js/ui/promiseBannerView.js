/**
 * Promise-settlement banner: shows, in one place, every promise the unified
 * engine settled — what was promised, kept or broken, and the exact trust /
 * relationship change. Promise text can be player-typed, so it is escaped.
 */
import { esc } from "../core/html.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const signed = (n) => (n > 0 ? `+${n}` : String(n));

// Corrupt-input isolation (B404): fields are read one by one so a throwing
// getter drops only itself; only the unified engine's two statuses render
// (an unknown status must not fabricate a "broken" line), only real strings
// are reasons and only finite numbers are effect readings.
const read = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};
const effectOf = (entry, key) => {
  const value = read(() => entry.effects?.[key], null);
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};

function lineHtml(entry, lang) {
  if (!entry || typeof entry !== "object") return null;
  const status = read(() => entry.status, null);
  if (status !== "fulfilled" && status !== "broken") return null;
  const kept = status === "fulfilled";
  const reason = read(() => (lang === "en" ? entry.reasonEn : entry.reason), null);
  return `<p class="promise-line ${kept ? "kept" : "broken"}">${kept ? "✓" : "✗"} ${esc(typeof reason === "string" ? reason : "")} `
    + `（${L("信任", "trust", lang)} ${signed(effectOf(entry, "trust"))} · ${L("关系", "relationship", lang)} ${signed(effectOf(entry, "relationship"))}）</p>`;
}

export function promiseBannerHtml(args = {}) {
  const settled = read(() => args?.settled, null);
  const lang = read(() => args?.lang, "zh");
  if (!Array.isArray(settled)) return "";
  const lines = [];
  try {
    for (const entry of settled) {
      const line = lineHtml(entry, lang);
      if (line) lines.push(line);
    }
  } catch {
    // A corrupt list (throwing iterator/index getter): keep the lines already
    // read rather than penetrating or fabricating the rest.
  }
  if (!lines.length) return "";
  return `<section class="reborn-promise-banner"><h3>${L("承诺结算", "Promises settled", lang)}</h3>${lines.join("")}</section>`;
}
