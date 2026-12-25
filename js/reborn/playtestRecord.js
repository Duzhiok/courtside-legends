/**
 * B232: the lab's "Copy record". One plain-text block a human playtester pastes to the developers after a session: which experiments were on, who the hero is, how far the
 * career has got, what the games asked and what he took, how his skills were used, where the fragments stand, how trust and minutes moved, and what broke on this page.
 * It READS the playtest books (js/reborn/playtest.js) and the save the game already keeps: nothing new is counted and nothing is stored, except a small in-memory list
 * of uncaught errors (watchErrors), kept for this page load only.
 *
 * What it never contains: the account, any login or cloud token, the save itself. The hero's name is in it (a tester names his own hero); nothing else that identifies a person.
 * What the game does not keep, it says: no build number (only the stylesheet versions the page loaded), no lifetime fragment spending (only the balance and the last
 * 12 paid games), no counter of how often the defense switch was used.
 */
import { countsOf, experimentGames, optionTable } from "./playtest.js";
import { fragmentLedger } from "./fragments.js";
import { loadoutOf } from "./loadout.js";
import { shelfOf, treeSkillIds } from "./skillTree.js";
import { overall } from "../data/players.js";
import { roleForTrust } from "./trust.js";
import { buildOf, rungLabel, statusOf } from "./tacticalStatus.js";
import { awakenedSkillIds } from "../career/player/signatureAwakening.js";

export const RECORD_FORMAT = 1;
const MAX_ERRORS = 10;
const MAX_ERROR_CHARS = 200;
const RECENT = 10;

const errorList = [];
let watching = false;

/** Keep the last few uncaught errors of THIS page load (message only, cut short). Safe to call twice. */
export function watchErrors(win = globalThis.window) {
  if (watching || !win?.addEventListener) return;
  watching = true;
  const push = (message) => { errorList.push(String(message ?? "unknown").slice(0, MAX_ERROR_CHARS)); if (errorList.length > MAX_ERRORS) errorList.shift(); };
  win.addEventListener("error", (e) => push(e?.message || "script error"));
  win.addEventListener("unhandledrejection", (e) => push(e?.reason?.message || e?.reason || "promise rejected"));
}
export const recordedErrors = () => [...errorList];

// Number(null) is 0: a missing value must stay missing (no games is unknown minutes, not zero minutes).
const num = (x, d = 1) => (!Number.isFinite(x) ? null : Number(x.toFixed(d))); // B364: only a real finite number; "50"/true/[50] stay unknown
const show = (v) => (v === null || v === undefined || v === "" ? "n/a" : String(v));
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Build the record. Pure: everything it needs is passed in, so a test can pin every line. */
export function playtestRecord(opts = {}) {
  const { reborn, card: rawCard = null, experiments: rawExperiments = [], participation = null, autoDefense = null, page: rawPage = {}, errors: rawErrors = [], now = new Date() } = opts || {};
  const card = rawCard && typeof rawCard === "object" ? rawCard : null;
  const experiments = (Array.isArray(rawExperiments) ? rawExperiments : []).filter((e) => typeof e === "string");
  const page = rawPage && typeof rawPage === "object" ? rawPage : {};
  const errors = Array.isArray(rawErrors) ? rawErrors : [];
  const p = reborn?.player && typeof reborn.player === "object" && !Array.isArray(reborn.player) ? reborn.player : {};
  const log = (Array.isArray(p.seasonLog) ? p.seasonLog : []).filter((e) => e && typeof e === "object" && !Array.isArray(e));
  const rawCounts = countsOf(reborn);
  const counts = rawCounts && typeof rawCounts === "object" ? rawCounts : {};
  const lines = [];
  const put = (k, v) => lines.push(`${k}: ${show(v)}`);
  const head = (t) => lines.push("", `## ${t}`);

  lines.push(`== Courtside Legends playtest record (format ${RECORD_FORMAT}) ==`);
  put("when", now instanceof Date ? (Number.isFinite(now.getTime()) ? now.toISOString() : null) : typeof now === "string" ? now : null);
  put("page", `${show(page.styles)} | lang ${show(page.lang)} | ${show(page.viewport)}`);
  lines.push("note: the game has no build number; the stylesheet versions above are the closest marker");

  head("setup");
  put("experiments on", experiments.length ? [...experiments].sort().join(", ") : "none");
  put("mode", "Reborn");
  put("participation", participation);
  put("also defend on his own", autoDefense === true ? "on" : autoDefense === false ? "off" : "n/a (not in Automatic mode)");

  head("hero");
  const trust = Number.isFinite(p.coachTrust) ? p.coachTrust : null; // B364: Number(null) is 0 — missing trust is unknown, not zero
  put("name", reborn?.identity?.name);
  put("position / OVR", card ? `${show(card.pos)} / ${show(overall(card))}` : null);
  put("build (as the game classifies him)", card ? buildOf(card) : null);
  const year = Number.isFinite(p.seasonYear) ? p.seasonYear : Number.isFinite(reborn?.startYear) ? reborn.startYear + 1 : null;
  put("team / season year", `${show(p.teamId)} / ${show(year)}`);
  put("trust / role", trust === null ? null : `${trust} / ${roleForTrust(trust)}`);
  put("autonomy", num(p.autonomy, 0));
  let rung = null;
  try { rung = rungLabel(statusOf(reborn).rung, "en"); } catch { /* an old save has no status */ }
  put("tactical status", rung);

  head("progress");
  const played = log.filter((e) => Number.isFinite(e.min) && e.min > 0 && e.po !== true);
  const thisYear = log.filter((e) => e.year === year);
  put("games booked by the lab", counts.games || 0);
  put("games in the log (all seasons / this season / played this season)", `${log.length} / ${thisYear.length} / ${thisYear.filter((e) => Number.isFinite(e.min) && e.min > 0).length}`);
  put("record this season", `${thisYear.filter((e) => Number.isFinite(e.min) && e.won === true).length}-${thisYear.filter((e) => Number.isFinite(e.min) && e.won === false).length}`);
  const recent = played.slice(-RECENT);
  const trusts = recent.map((e) => e.trust).filter(Number.isFinite);
  put(`minutes per game, last ${recent.length} played`, num(mean(recent.map((e) => e.min)), 1));
  put(`trust, first -> last of the last ${recent.length} played`, trusts.length ? `${num(trusts[0], 0)} -> ${num(trusts.at(-1), 0)}` : null);
  put(`Game Score per game, last ${recent.length} played`, num(mean(recent.map((e) => e.gs).filter(Number.isFinite)), 1));

  head("fragments");
  const ledger = fragmentLedger(reborn);
  const paid = Array.isArray(ledger.history) ? ledger.history : [];
  const reasons = new Map(); // B364: "__proto__"/"constructor" reasons count plainly, never through the prototype
  for (const h of paid) for (const r of Array.isArray(h?.reasons) ? h.reasons : []) if (typeof r === "string") reasons.set(r, (reasons.get(r) || 0) + 1);
  put("balance", ledger.balance);
  put(`earned in the last ${paid.length} paid games`, paid.reduce((s, h) => s + (Number.isFinite(h?.earned) ? h.earned : 0), 0));
  put("reasons in those games", reasons.size ? [...reasons].map(([k, v]) => `${k} ${v}`).join(", ") : "none");
  put("this week's purchases", [ledger.intensiveWeek !== null && "intensive training", ledger.specialSkill && `specialisation ${ledger.specialSkill}`, ledger.studySkill && `${ledger.studyKind} study ${ledger.studySkill}`].filter(Boolean).join(", ") || "none");
  lines.push("note: lifetime earned and spent are not stored by the game (only the balance and the last paid games)");

  head("skills");
  const awakened = awakenedSkillIds(p.awakening);
  let tree = [];
  try { tree = treeSkillIds(reborn); } catch { /* no tree on an old save */ }
  const shelf = shelfOf(reborn);
  const loadout = loadoutOf(p);
  put("awakened", awakened.join(", ") || "none");
  put("tree skills", tree.join(", ") || "none");
  put("on the shelf", shelf.join(", ") || "none");
  put("waiting free awakenings", (Array.isArray(p.awakening?.ready) ? p.awakening.ready : []).map((r) => r?.skillId).filter((id) => typeof id === "string").join(", ") || "none");
  put("equipped (signature moves)", (loadout.equipped || []).join(", ") || "none");
  const usage = Object.entries(loadout.stats || {}).map(([id, s]) => `${id} used ${s?.u ?? "?"} made ${s?.m ?? "?"}`);
  put("signature usage (used / made)", usage.join("; ") || "none recorded");

  head("what the games asked (all options)");
  const exp = experimentGames(counts);
  put("games per experiment", Object.keys(exp).length ? Object.entries(exp).map(([k, v]) => `${k} ${v}`).join(", ") : "none");
  put("asks (human / automatic)", `${counts["h.asks"] || 0} / ${counts["a.asks"] || 0}`);
  put("ignored (human / automatic)", `${counts["h.ignored"] || 0} / ${counts["a.ignored"] || 0}`);
  const table = optionTable(counts);
  if (table.length) for (const r of table) lines.push(`  ${r.option}: offered ${r.offered}, taken ${r.taken}${r.rate === null ? "" : ` (${Math.round(r.rate * 100)}%)`}`);
  else lines.push("  nothing booked yet");

  head("errors on this page load");
  if (errors.length) for (const e of errors) lines.push(`  ${e}`);
  else lines.push("  none");
  return lines.join("\n");
}
