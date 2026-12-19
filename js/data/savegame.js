/**
 * Local mid-session save / continue (localStorage).
 * Covers live game, draft, setup, career market, legend, tournament.
 */

import { clearSaveOwner, hiddenFromMe, keyHasData, moveSaveOwner, recordSaveWrite, saveVisibility, sessionSig, slotLockReason, slotLocked } from "./saveOwnership.js";
import { SLOT_MODES, listParkedRaw, modeOfPayload, parkRaw, promoteParked, slotKey, swapParked } from "./saveSlots.js";

const SAVE_KEY = "cls_savegame_v1";
const SAVE_VERSION = 1;

function reviveSets(value, setKeys = []) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => reviveSets(v, setKeys));
  const out = { ...value };
  for (const k of setKeys) {
    if (Array.isArray(out[k])) out[k] = new Set(out[k]);
  }
  return out;
}

function jsonClone(obj) {
  return JSON.parse(JSON.stringify(obj, (_k, v) => {
    if (v instanceof Set) return [...v];
    if (typeof v === "function") return undefined;
    return v;
  }));
}

export function hasSave() {
  return !!peekSave();
}

export function peekSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || data.v !== SAVE_VERSION) return null;
    return data;
  } catch {
    return null;
  }
}

/** The autosave slot holds another account's unfinished game: neither save over it nor delete it. */
/** opts.release: the player explicitly confirmed discarding an unassociated unfinished game. */
const sessionSlotLocked = (opts) => slotLocked("session", keyHasData(SAVE_KEY), undefined, opts);

export function clearSave({ release = false } = {}) {
  try {
    if (sessionSlotLocked({ release })) return false;
    localStorage.removeItem(SAVE_KEY);
    clearSaveOwner("session");
    promoteNewestParked();
  } catch (err) {
    console.error("[savegame] clearSave failed", err);
  }
}


/** The ownership slot name of a parked save (the primary keeps "session"). */
const parkedSlot = (mode) => `session:${mode}`;

/** B230 A3/A4: unfinished saves of other modes waiting behind the primary, newest first: [{ mode, savedAt, label, state }].
 *  Another player's (or the guest's, seen signed-in) parked save is never listed: hiding it is the ownership rule.
 *  `state` is the ownership visibility ("mine" | "unassociated") so A5's My Games rows can badge a local save. */
export function listParkedSaves() {
  try {
    return listParkedRaw(localStorage)
      .map((p) => ({ ...p, state: saveVisibility(parkedSlot(p.mode), "session") }))
      .filter(({ state }) => !hiddenFromMe(state))
      .map(({ mode, raw, savedAt, state }) => ({ mode, savedAt, label: JSON.parse(raw).label || "", state }));
  } catch {
    return [];
  }
}

/**
 * B230 A4: make a chosen parked save the Continue save, parking the current primary (another mode) in its
 * place. Refuses another player's save on either side; an unassociated save may be chosen explicitly, the
 * same as pressing Continue on it. Never loses a save: see swapParked. Returns { ok, reason? }.
 */
export function chooseParkedSave(mode) {
  try {
    if (hiddenFromMe(saveVisibility(parkedSlot(mode), "session"))) return { ok: false, reason: "foreign" };
    const primary = peekSave();
    if (primary && hiddenFromMe(saveVisibility("session", sessionSig(primary)))) return { ok: false, reason: "foreign" };
    const r = swapParked(localStorage, mode, SAVE_KEY);
    if (!r.ok) return r;
    if (r.parkedMode) moveSaveOwner("session", parkedSlot(r.parkedMode), "session");
    moveSaveOwner(parkedSlot(mode), "session", "session");
    lastWritten = null; // the primary key no longer holds what this page last wrote
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String(err?.message || err) };
  }
}

/**
 * B253: explicitly discard a parked save — the escape hatch for a parked slot the boot stamp
 * armed as unassociated (owners map lost, or unreadable newer/corrupt bytes). Another player's
 * parked save is never discarded here; an unassociated one needs `release` (the player confirmed
 * replacing/discarding it), exactly like clearSave({ release }) for the primary.
 */
export function discardParkedSave(mode, { release = false } = {}) {
  try {
    if (!SLOT_MODES.includes(mode)) return false;
    if (slotLockReason(parkedSlot(mode), keyHasData(slotKey(mode)), { release })) return false;
    localStorage.removeItem(slotKey(mode));
    clearSaveOwner(parkedSlot(mode));
    return true;
  } catch {
    return false;
  }
}

/**
 * B230 A4 pure gate decision: which existing unfinished saves would a NEW run of these slot modes replace?
 * [{ mode, where: "primary"|"parked", label, savedAt }] — empty means start without asking (a different
 * mode's save parks safely under A3, and another player's save is refused by the writers, never replaced).
 * `currentFlowId` exempts the save this very flow wrote (evolution, not a new run).
 */
export function sameModeReplaceRisks(slotModes, currentFlowId = null) {
  const risks = [];
  try {
    const primary = peekSave();
    const parked = listParkedSaves();
    for (const mode of slotModes) {
      if (primary && modeOfPayload(primary) === mode
        && !(currentFlowId && primary.flowId === currentFlowId)
        && !hiddenFromMe(saveVisibility("session", sessionSig(primary)))) {
        risks.push({ mode, where: "primary", label: primary.label || "", savedAt: Number(primary.savedAt) || 0 });
      }
      const p = parked.find((x) => x.mode === mode);
      if (p) risks.push({ mode, where: "parked", label: p.label, savedAt: p.savedAt, state: p.state });
      // B253: unreadable parked bytes (newer schema / corrupt) are a replace risk too — the boot
      // stamp arms them unassociated, so without asking here the new run would just be refused by
      // writeSave with no way out. Another player's (or the guest's) unreadable slot stays hidden
      // and unconfirmable: the writers refuse it, nobody confirms over it.
      else if (getItemSafe(slotKey(mode)) != null && !listParkedRaw(localStorage).some((x) => x.mode === mode)) {
        const state = saveVisibility(parkedSlot(mode), "session");
        if (!hiddenFromMe(state)) risks.push({ mode, where: "parked", label: "", savedAt: 0, state, unreadable: true });
      }
    }
  } catch { /* unreadable storage: the writers fail loudly on their own */ }
  return risks;
}

/** The primary was finished or discarded: the newest parked save becomes "Continue progress" (verified before the parked copy goes). */
function promoteNewestParked() {
  const next = listParkedRaw(localStorage)[0];
  if (!next) return;
  if (promoteParked(localStorage, next.mode).ok) moveSaveOwner(parkedSlot(next.mode), "session", "session");
}

// writeSave must never throw (disabled storage): a failed read here means "nothing there", the write itself then fails loudly
const getItemSafe = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
let lastWritten = null; // { text, data }: what this page last stored in the primary key
const parse = (raw) => { try { return JSON.parse(raw); } catch { return null; } };

/** Stored save labels are written in the language active at save time; translate known fragments on display. */
const STORED_LABEL_EN = [
  ["金币联赛", "Gold League"],
  ["Gold联赛", "Gold League"],
  ["历史季后赛挑战", "Historical Playoff Challenge"],
  ["历史总冠军挑战", "Historical Champions Challenge"],
  ["三十二强 · 32进16", "Round of 32 · 32→16"],
  ["十六强 · 16进8", "Round of 16 · 16→8"],
  ["八强 · 8进4", "Quarterfinals · 8→4"],
  ["四强 · 4进2", "Semifinals · 4→2"],
  ["总决赛 · 2进1", "Finals · 2→1"],
  ["赛前选首发", "Pre-game starters"],
  ["传奇组队", "Legendary team build"],
  ["双人模式进度", "Duel progress"],
  ["淘汰赛进度", "Knockout progress"],
  ["选秀", "Draft"],
  ["已选", "picked"],
  ["比赛", "Game"],
  ["进度", "Progress"],
  ["人", " players"],
];

export function translateStoredLabel(label, lang = "zh") {
  if (lang !== "en" || !label) return label;
  let out = label;
  for (const [zh, en] of STORED_LABEL_EN) out = out.split(zh).join(en);
  return out;
}

export function formatSaveLabel(meta, lang = "zh") {
  if (!meta) return lang === "en" ? "No save" : "无存档";
  const when = meta.savedAt
    ? new Date(meta.savedAt).toLocaleString(lang === "en" ? "en-US" : "zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  const label = translateStoredLabel(meta.label || (lang === "en" ? "Progress" : "进度"), lang);
  return when ? `${label} · ${when}` : label || (lang === "en" ? "Saved progress" : "已保存进度");
}

/**
 * @param {object} payload — { screen, label, app, sim?, feed? }
 */
export function writeSave(payload) {
  if (sessionSlotLocked()) return { bytes: 0, saveFailed: true, blocked: "foreign" }; // P0: never overwrite another account's unfinished game
  const data = {
    v: SAVE_VERSION,
    savedAt: Date.now(),
    screen: payload.screen || "home",
    label: payload.label || "进度",
    app: payload.app || null,
    sim: payload.sim || null,
    feed: payload.feed || [],
    // In-Match Events state of the live game (optional, additive: older saves simply lack it and
    // restore a fresh one; SAVE_VERSION unchanged). Without it a reload re-fired seen events.
    ...(payload.matchEvents ? { matchEvents: payload.matchEvents } : {}),
    // Which play flow wrote this slot (app.js state.flowId; optional, additive). The final buzzer only clears the slot
    // when it is the current flow's own save, never an older unfinished run the player left in "Continue progress".
    ...(payload.flowId ? { flowId: payload.flowId } : {}),
  };
  const text = JSON.stringify(data);
  const nextMode = modeOfPayload(data);
  // B230 A3: an unfinished save of ANOTHER mode is parked in its own slot instead of being overwritten. The same flow
  // moving on (a draft turning into a career) is not "another mode": that save is simply replaced, as before.
  const prevRaw = getItemSafe(SAVE_KEY);
  // autosaves rewrite the same flow all the time: don't parse a multi-MB save just to learn what this page wrote a moment ago
  const prev = prevRaw == null ? null : prevRaw === lastWritten?.text ? lastWritten.data : parse(prevRaw);
  const prevMode = prev && prev.v === SAVE_VERSION && !(prev.flowId && prev.flowId === data.flowId) ? modeOfPayload(prev) : null;
  const parking = prevMode && prevMode !== nextMode ? prevMode : null;
  // a parked save of THIS mode is the one this new flow replaces; another player's (or an unassociated) one is never replaced silently
  const staleParked = getItemSafe(slotKey(nextMode)) != null;
  if (staleParked && slotLockReason(parkedSlot(nextMode), true)) return { bytes: 0, ...data, saveFailed: true, blocked: "foreign" };
  if (parking && !parkRaw(localStorage, prevRaw, parking).ok) return { bytes: 0, ...data, saveFailed: true, blocked: "park" };
  try {
    localStorage.setItem(SAVE_KEY, text);
    if (parking) {
      moveSaveOwner("session", parkedSlot(parking), "session");
      clearSaveOwner("session"); // the new flow is a new instance, not a resumed one
    }
    if (staleParked) {
      localStorage.removeItem(slotKey(nextMode));
      clearSaveOwner(parkedSlot(nextMode));
    }
    recordSaveWrite("session", sessionSig(data));
    lastWritten = { text, data: { v: data.v, flowId: data.flowId, app: { career: data.app?.career ? 1 : null, tournament: data.app?.tournament ? { kind: data.app.tournament.kind } : null } } };
    return { bytes: text.length, ...data };
  } catch (err) {
    if (parking) localStorage.removeItem(slotKey(parking)); // the primary still holds the old save: undo the copy
    // Mid-session autosave is best-effort -- an unguarded throw here (e.g. quota exceeded) would
    // otherwise abort whatever UI action triggered this save, with no visible explanation.
    console.error("[savegame] writeSave failed (likely localStorage quota) -- progress was NOT saved", err);
    return { bytes: 0, ...data, saveFailed: true };
  }
}

export function readSave() {
  const data = peekSave();
  if (!data) return null;
  return data;
}

/** Draft: timers stripped, used → array for JSON. */
function serializeDraft(draft) {
  if (!draft) return null;
  const d = { ...draft };
  delete d._cpuTimer;
  d.picking = false;
  d.used = draft.used instanceof Set ? [...draft.used] : [...(draft.used || [])];
  d.pack = jsonClone(draft.pack || []);
  d.teams = jsonClone(draft.teams);
  d.picksDone = { ...(draft.picksDone || {}) };
  d.needCoach = { ...(draft.needCoach || {}) };
  d.needAssistant = { ...(draft.needAssistant || {}) };
  d.freeRefreshes = { ...(draft.freeRefreshes || {}) };
  return d;
}

export function reviveDraft(raw) {
  if (!raw) return null;
  const d = reviveSets(raw, []);
  d.used = new Set(raw.used || []);
  d._cpuTimer = null;
  d.picking = false;
  return d;
}

const TEAM_REF_TAG = "__teamRef";

/**
 * Bracket careers (金币晋级赛 / 自定义预算轮抽) reference the SAME team object from
 * `career.team`, every `alive[]` slot, every pod's `teams[]`, and every match's `a`/`b`/
 * `winner`/`loser` across all rounds — that's the whole point, it's how a roster change
 * on your team shows up everywhere it appears (see seedCareerStage's `c.team` aliasing).
 * Naively `JSON.stringify`-ing that graph loses the sharing and writes out N independent
 * full copies of a 12-player roster instead of 1 — for a fresh 32-team bracket that was
 * ~7.9MB and blew straight through the localStorage quota before a single match was
 * played. So: collect each distinct team ONCE by bracketId, store it in a side table,
 * and replace every other appearance with a cheap `{ __teamRef }` stub. Revive does the
 * reverse — and importantly hands back the literal same object for every stub with the
 * same id, restoring (not just preserving) the sharing a plain deep-clone would have lost.
 */
function collectCareerTeams(career) {
  const map = new Map();
  const visit = (t) => {
    if (!t || typeof t !== "object" || t.bracketId == null) return;
    if (!map.has(t.bracketId)) map.set(t.bracketId, t);
  };
  visit(career.team);
  for (const t of career.field || []) visit(t); // eliminated teams live only here once they leave alive[]
  for (const t of career.alive || []) visit(t);
  for (const pod of career.pods || []) {
    for (const t of pod.teams || []) visit(t);
    for (const m of [pod.openerA, pod.openerB, pod.winnersMatch, pod.revivalMatch, pod.deciderMatch]) {
      if (!m) continue;
      visit(m.a);
      visit(m.b);
      visit(m.winner);
      visit(m.loser);
    }
    for (const t of pod.advancers || []) visit(t);
    for (const t of pod.eliminated || []) visit(t);
  }
  for (const m of career.roundMatches || []) {
    visit(m.a);
    visit(m.b);
    visit(m.winner);
    visit(m.loser);
  }
  if (career.series?.opp) visit(career.series.opp);
  return map;
}

// B237: `career.roundMatches` is `listPodMatches(career.pods)` -- the SAME match objects the pods already hold -- but JSON wrote each of
// them out twice, startersA/B (ten full player records a match) included: ~530 KB of a 1.7 MB gold-challenge slot. A match that is
// found by identity in a pod slot is saved as a pointer instead. Anything not found that way (a legacy flat list, a filtered or copied
// entry) makes the whole list fall back to the old full write, so no entry can ever be lost or mis-pointed.
const POD_MATCH_SLOTS = ["openerA", "openerB", "winnersMatch", "revivalMatch", "deciderMatch"];
const POD_REF_TAG = "__podRef";

function roundMatchRefs(career) {
  const rm = career.roundMatches;
  if (!Array.isArray(rm) || !rm.length || !Array.isArray(career.pods)) return null;
  const where = new Map();
  career.pods.forEach((pod, i) => {
    for (const slot of POD_MATCH_SLOTS) if (pod?.[slot]) where.set(pod[slot], [i, slot]);
  });
  const refs = rm.map((m) => where.get(m));
  return refs.every(Boolean) ? refs : null;
}

function stubTeam(t) {
  if (!t || typeof t !== "object" || t.bracketId == null) return t ?? null;
  return { [TEAM_REF_TAG]: t.bracketId };
}

// B237 slice 3: a match's startersA/B are a snapshot of the on-court five, but nothing reads them back except the scout
// panel's starter line (app.js formatStarterLine: pos/playPos, name, season) -- slimMatchForLog already keeps exactly that
// much for bracketLog. Writing ten full player records per in-progress pod match cost ~0.5 MB of the gold slot, so the
// serialized copy keeps only the display fields. The live match is never touched, and reviveCareer needs no change:
// old saves holding full records load as they always did, and re-saving one writes the slim form (no re-inflation).
function slimStarters(list) {
  if (!Array.isArray(list)) return list; // null stays null; shape and order are preserved
  return list.map((p) => {
    if (!p || typeof p !== "object") return p;
    const out = {};
    for (const k of ["name", "pos", "playPos", "season"]) if (p[k] !== undefined) out[k] = p[k];
    return out;
  });
}

function slimMatchStarters(m) {
  if (!m || typeof m !== "object") return m;
  const out = { ...m };
  if ("startersA" in m) out.startersA = slimStarters(m.startersA);
  if ("startersB" in m) out.startersB = slimStarters(m.startersB);
  return out;
}

function stubMatch(m) {
  if (!m) return m;
  return { ...slimMatchStarters(m), a: stubTeam(m.a), b: stubTeam(m.b), winner: stubTeam(m.winner), loser: stubTeam(m.loser) };
}

function stubPod(pod) {
  if (!pod) return pod;
  return {
    ...pod,
    teams: (pod.teams || []).map(stubTeam),
    openerA: stubMatch(pod.openerA),
    openerB: stubMatch(pod.openerB),
    winnersMatch: stubMatch(pod.winnersMatch),
    revivalMatch: stubMatch(pod.revivalMatch),
    deciderMatch: stubMatch(pod.deciderMatch),
    advancers: (pod.advancers || []).map(stubTeam),
    eliminated: (pod.eliminated || []).map(stubTeam),
  };
}

function unstubTeam(v, teamsById) {
  if (!v || typeof v !== "object") return v ?? null;
  if (TEAM_REF_TAG in v) return teamsById.get(v[TEAM_REF_TAG]) ?? null;
  return v;
}

function unstubMatch(m, teamsById) {
  if (!m) return m;
  return {
    ...m,
    a: unstubTeam(m.a, teamsById),
    b: unstubTeam(m.b, teamsById),
    winner: unstubTeam(m.winner, teamsById),
    loser: unstubTeam(m.loser, teamsById),
  };
}

function unstubPod(pod, teamsById) {
  if (!pod) return pod;
  return {
    ...pod,
    teams: (pod.teams || []).map((t) => unstubTeam(t, teamsById)),
    openerA: unstubMatch(pod.openerA, teamsById),
    openerB: unstubMatch(pod.openerB, teamsById),
    winnersMatch: unstubMatch(pod.winnersMatch, teamsById),
    revivalMatch: unstubMatch(pod.revivalMatch, teamsById),
    deciderMatch: unstubMatch(pod.deciderMatch, teamsById),
    advancers: (pod.advancers || []).map((t) => unstubTeam(t, teamsById)),
    eliminated: (pod.eliminated || []).map((t) => unstubTeam(t, teamsById)),
  };
}

export function serializeCareer(career) {
  if (!career) return null;
  const teamMap = collectCareerTeams(career);
  const teamsById = {};
  for (const [id, t] of teamMap) teamsById[id] = jsonClone(t);

  const skeleton = { ...career };
  skeleton.team = stubTeam(career.team);
  skeleton.alive = (career.alive || []).map(stubTeam);
  // B237: `field` was written in full next to the side table (a 614 KB byte-for-byte duplicate of it in a 32-team run)
  if (Array.isArray(career.field)) skeleton.field = career.field.map(stubTeam);
  skeleton.pods = (career.pods || []).map(stubPod);
  // array shape kept on purpose: an older build reading this save sees odd entries, not a crash, and re-derives them on the next stage sync
  const refs = roundMatchRefs(career);
  skeleton.roundMatches = refs ? refs.map((r) => ({ [POD_REF_TAG]: r })) : (career.roundMatches || []).map(stubMatch);
  // bracketLog matches are written slim already (slimMatchForLog); slim again so an imported/legacy log cannot re-inflate the slot
  if (Array.isArray(career.bracketLog)) {
    skeleton.bracketLog = career.bracketLog.map((stage) =>
      stage && Array.isArray(stage.matches) ? { ...stage, matches: stage.matches.map(slimMatchStarters) } : stage
    );
  }
  if (career.series?.opp) skeleton.series = { ...career.series, opp: stubTeam(career.series.opp) };

  const c = jsonClone(skeleton);
  if (career.used instanceof Set) c.used = [...career.used];
  c.__teamsById = teamsById;
  return c;
}

export function reviveCareer(raw) {
  if (!raw) return null;
  const teamsById = new Map(Object.entries(raw.__teamsById || {}));
  const c = { ...raw };
  delete c.__teamsById;
  c.used = new Set(raw.used || []);
  if (!Array.isArray(c.skillInventory)) c.skillInventory = [];

  c.team = unstubTeam(raw.team, teamsById);
  c.alive = (raw.alive || []).map((t) => unstubTeam(t, teamsById));
  if (Array.isArray(raw.field)) c.field = raw.field.map((t) => unstubTeam(t, teamsById)); // old saves hold full copies: those pass through untouched
  c.pods = (raw.pods || []).map((pod) => unstubPod(pod, teamsById));
  // pointers resolve to the very match objects held by the revived pods (the sharing a live game has; a reload used to split them into two copies)
  c.roundMatches = [];
  for (const m of raw.roundMatches || []) {
    if (m && typeof m === "object" && POD_REF_TAG in m) {
      const [i, slot] = m[POD_REF_TAG];
      const target = c.pods[i]?.[slot];
      if (target) c.roundMatches.push(target); // a dead pointer is dropped; entries of an old-format save (even a null) are kept exactly as before
    } else {
      c.roundMatches.push(unstubMatch(m, teamsById));
    }
  }
  if (raw.series?.opp) c.series = { ...raw.series, opp: unstubTeam(raw.series.opp, teamsById) };
  return c;
}

function serializeLegend(legend) {
  if (!legend) return null;
  const L = jsonClone(legend);
  if (legend.usedIds instanceof Set) L.usedIds = [...legend.usedIds];
  if (legend.usedPlayerKeys instanceof Set) L.usedPlayerKeys = [...legend.usedPlayerKeys];
  return L;
}

export function reviveLegend(raw) {
  if (!raw) return null;
  const L = { ...raw };
  L.usedIds = new Set(raw.usedIds || []);
  L.usedPlayerKeys = new Set(raw.usedPlayerKeys || []);
  return L;
}

function serializeSetup(setup) {
  if (!setup) return null;
  return {
    selected: setup.selected instanceof Set ? [...setup.selected] : [...(setup.selected || [])],
    packPreview: setup.packPreview ?? null,
  };
}

export function serializeAppSlice(state) {
  return {
    mode: state.mode,
    lastMode: state.lastMode,
    speed: state.speed,
    autoOffense: !!state.autoOffense,
    autoDefense: !!state.autoDefense,
    autoRotation: !!state.autoRotation,
    timeoutTier: state.timeoutTier || "balanced",
    career: serializeCareer(state.career),
    draft: serializeDraft(state.draft),
    legend: serializeLegend(state.legend),
    tournament: state.tournament ? jsonClone(state.tournament) : null,
    pendingMatch: state.pendingMatch ? jsonClone(state.pendingMatch) : null,
    setup: serializeSetup(state.setup),
  };
}

export { jsonClone };
