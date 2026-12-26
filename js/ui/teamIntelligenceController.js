/**
 * Team Intelligence controller (v3). Holds only PREVIEW state (which system is being looked at, manual role overrides).
 * It writes exactly three things, each on an explicit click: the active coach, the active tactic, the starting five.
 */
import { resolveCoach, ownedCoaches, saveAccount, setAccountCoach, setAccountTactic } from "../data/account.js";
import { TACTICS, coachTactics, isStarterCoach } from "../data/coaches.js";
import { coachProfile, selectableSystems, defaultSystem } from "../coaching/coachTacticalProfile.js";
import { ensureStarterCoach } from "../coaching/starterCoach.js";
import { analyzeTeam } from "../myteam/coachDrivenAnalysis.js";
import { recommendLineups } from "../myteam/lineupRecommendations.js";
import { teamIntelligenceHtml } from "./teamIntelligenceView.js";
import { TL } from "../i18n.js";

// Corrupt-input guards (B439): only real records/strings/functions count, a forged dataset
// tactic/coach is never written, and a throwing getter drops just its field. Valid input
// behaves byte-identically; corrupt input falls back to the existing empty/false shape.
const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const field = (o, k) => { try { return o?.[k]; } catch { return undefined; } };
const str = (v) => (typeof v === "string" && v ? v : null);
const list = (v) => { try { return Array.isArray(v) ? v.slice() : null; } catch { return null; } };
const fn = (v, fallback) => (typeof v === "function" ? v : fallback);

export function createTeamIntelligence(input) {
  const deps = record(input) || {};
  const getLangRaw = fn(field(deps, "getLang"), () => "zh");
  const getAccountRaw = fn(field(deps, "getAccount"), () => null);
  const saveLineup = fn(field(deps, "saveLineup"), () => ({ ok: false }));
  const getLang = () => { try { const l = getLangRaw(); return typeof l === "string" ? l : "zh"; } catch { return "zh"; } };
  const getAccount = () => { try { return record(getAccountRaw()); } catch { return null; } };
  let ownerId = null;
  let previewTactic = null;
  let roles = {};
  let notice = "";

  function reset() { previewTactic = null; roles = {}; notice = ""; }

  /** Switching coach keeps the active tactic only if the new coach (or the roster) can still run it. */
  function switchCoach(account, coachId) {
    setAccountCoach(account, coachId);
    const book = coachTactics(resolveCoach(coachId)).map((t) => t.id);
    if (book.length && !book.includes(account.tacticId)) setAccountTactic(account, book[0]);
  }

  function html(inputSummary) {
    const account = getAccount();
    const summary = record(inputSummary);
    if (!account || !summary || field(summary, "guest") === true) return "";
    if ((account.id || null) !== ownerId) { ownerId = account.id || null; reset(); }
    ensureStarterCoach(account, saveAccount);
    const card = resolveCoach(account.coachId);
    const starters = list(field(summary, "starters"));
    const roster = list(field(record(field(summary, "validation")) || {}, "roster"));
    if (!card || !starters || starters.length < 5 || !roster) return "";
    const systems = selectableSystems(card, roster);
    const active = systems.some((s) => s.id === account.tacticId) ? account.tacticId : defaultSystem(card, roster);
    const tacticId = systems.some((s) => s.id === previewTactic) ? previewTactic : active;
    const analysis = analyzeTeam({ coach: card, tacticalSystem: tacticId, starters, bench: field(summary, "bench"), playerRoles: roles });
    const rec = recommendLineups({ coach: card, tacticalSystem: tacticId, roster, currentIds: starters.map((c) => field(record(c) || {}, "id")) }); // overrides never enter the recommendation
    return teamIntelligenceHtml({
      lang: getLang(), coach: { card, profile: coachProfile(card) }, owned: ownedCoaches(account), systems, tacticId, activeTacticId: account.tacticId,
      starters, cards: field(summary, "cards"), analysis, rec, notice,
    });
  }

  /** @returns {boolean} true when the click was ours (caller re-renders). */
  function onClick(btn, inputSummary) {
    const account = getAccount();
    const dataset = record(field(record(btn) || {}, "dataset"));
    const act = str(field(dataset || {}, "act"));
    if (!account || !act || !act.startsWith("intel-")) return false;
    const summary = record(inputSummary);
    if (act === "intel-tactic") {
      const tactic = str(field(dataset, "tactic"));
      if (!tactic || !Object.hasOwn(TACTICS, tactic)) return true; // forged id: preview nothing, write nothing
      notice = ""; previewTactic = tactic; roles = {};
    } else if (act === "intel-coach") {
      const coachId = str(field(dataset, "coach"));
      const card = coachId ? resolveCoach(coachId) : null;
      if (!card || !(ownedCoaches(account).some((c) => c.id === coachId) || isStarterCoach(card))) return true;
      notice = ""; switchCoach(account, coachId); previewTactic = null; roles = {}; notice = TL(getLang(), "已更换主教练；球员属性没有改变。", "Coach changed; player attributes are untouched.");
    } else if (act === "intel-set-tactic") {
      notice = "";
      if (previewTactic && Object.hasOwn(TACTICS, previewTactic)) { setAccountTactic(account, previewTactic); notice = TL(getLang(), "已设为当前战术。", "Set as the active tactic."); }
    } else if (act === "intel-reset-roles") { notice = ""; roles = {}; notice = TL(getLang(), "已恢复自动分配的职责。", "Back to the automatic roles."); }
    else if (act === "intel-apply") {
      notice = "";
      const card = resolveCoach(account.coachId);
      const roster = summary ? list(field(record(field(summary, "validation")) || {}, "roster")) : null;
      const starters = summary ? list(field(summary, "starters")) : null;
      const rosterIds = summary ? list(field(record(field(summary, "draft")) || {}, "rosterIds")) : null;
      const rec = card && roster && starters
        ? recommendLineups({ coach: card, tacticalSystem: previewTactic || account.tacticId, roster, currentIds: starters.map((c) => field(record(c) || {}, "id")) })
        : null;
      const bestIds = list(field(record(field(record(rec) || {}, "best")) || {}, "ids"));
      let saved = false;
      if (field(record(rec) || {}, "verdict") === "swap" && bestIds && rosterIds) {
        try { saved = field(record(saveLineup(account.id, { rosterIds: [...rosterIds], starterIds: bestIds })) || {}, "ok") === true; } catch { saved = false; }
      }
      notice = saved ? TL(getLang(), "推荐首发已应用并保存。", "Recommended starters applied and saved.") : TL(getLang(), "应用失败。", "Could not apply.");
    } else return false; // an unknown intel-* act is not ours to claim
    return true;
  }

  function onRoleChange(select) {
    const dataset = record(field(record(select) || {}, "dataset"));
    const id = str(field(dataset || {}, "roleFor"));
    const value = field(record(select) || {}, "value");
    if (!id || id.length > 80 || typeof value !== "string" || value.length > 80) return false;
    if (!Object.hasOwn(roles, id) && Object.keys(roles).length >= 100) return false;
    roles = { ...roles, [id]: value };
    notice = "";
    return true;
  }

  return { html, onClick, onRoleChange };
}
