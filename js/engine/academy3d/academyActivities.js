/**
 * Academy 3D — the render contract (AC1). Pure: no THREE, no DOM, no storage writes.
 *
 * The rooms only DRAW what the Academy logic says each resident is doing; they never settle training, never move time, never
 * invent a state. The logic side (Code Puppy) owns who lives here and what they do; until its model lands, `residentsFromAccount`
 * reads the one real activity source that already exists — the Training Camp sessions on the account — and shows everyone else
 * simply resting.
 *
 * Resident (input):
 *   { cardId, personId?, name, heightCm?, weightKg?, pos?, activity, camp?, startedAt?, endsAt? }
 *   activity: "idle" | "train" | "ready"                       (AC1: the real states — not in a session / in one / finished, unclaimed)
 *           | "sleep" | "rest" | "free"                       (later life states: drawn, but nothing records them yet)
 *   camp:     "shooting" | "playmaking" | "defense" | "inside" (only for train / ready)
 */
import { resolveSavedLineup, ownedCards } from "../../myteam/lineup.js";
import { trainingState, sessionStatus, slotCount } from "../../data/trainingCamp.js";

export const ACTIVITIES = Object.freeze(["idle", "sleep", "rest", "free", "train", "ready", "drill"]);
export const CAMPS = Object.freeze(["shooting", "playmaking", "defense", "inside"]);

/** How each activity is drawn: which held clip, which one-shot repeats (and how often), and which room it happens in. */
export const ACTIVITY_LOOK = Object.freeze({
  idle: { room: "dorm", hold: "sit" }, // free to be scheduled: on the sofa, then standing about the rug (a spot may override the clip)
  sleep: { room: "dorm", hold: "idle", lying: true, timeScale: 0.25 },
  rest: { room: "dorm", hold: "sit" },
  free: { room: "dorm", hold: "walk", path: true },
  ready: { room: "training", hold: "idle", repeat: "celebrate", everyS: 3.2 },
  drill: { room: "training", hold: "idle", repeat: "pass", everyS: 1.8 }, // a partner drill (AC5-B): two people passing to each other, no camp, no XP
  shooting: { room: "training", hold: "idle", repeat: "jump", everyS: 2.4, ball: "shot" },
  playmaking: { room: "training", hold: "walk", path: true, ball: "dribble" },
  defense: { room: "training", hold: "idle", stance: "defense", slide: true },
  inside: { room: "training", hold: "idle", repeat: "pass", everyS: 1.6 }, // power drill on the pad (the punch clip)
});

/** Pure: the look key for a resident ("shooting" … for a training session, else the activity itself). */
export function lookKey(r) {
  if (r?.activity === "train") return CAMPS.includes(r.camp) ? r.camp : "shooting";
  return ACTIVITIES.includes(r?.activity) ? r.activity : "idle";
}

/**
 * Every training look and `ready` has a spot for each Training Camp slot that can exist (INITIAL_SLOTS + MAX_EXTRA_SLOTS = 4, so even
 * four people in one camp stand on the floor, clear of the furniture, the equipment and each other: tests/academyLayoutSlots.test.js).
 * Only the dorm looks may still overflow. Spots per look, in room metres (x right, z toward the camera; dorm x < 0, training x > 0). yaw: facing (0 = +z).
 * A look with more residents than spots keeps placing them on a small offset grid next to the last spot.
 */
export const SPOTS = Object.freeze({
  idle: [
    { x: -6.9, z: 0.4, yaw: Math.PI / 2 }, { x: -6.9, z: 1.5, yaw: Math.PI / 2 }, { x: -6.9, z: 2.6, yaw: Math.PI / 2 },
    { x: -4.8, z: 1.0, yaw: 0.5, hold: "idle" }, { x: -3.4, z: 1.3, yaw: -0.4, hold: "idle" }, { x: -2.1, z: 0.9, yaw: -0.8, hold: "idle" },
    { x: -4.1, z: 2.5, yaw: 0.3, hold: "idle" }, { x: -2.7, z: 2.6, yaw: -0.3, hold: "idle" },
  ],
  sleep: [{ x: -6.4, z: -2.9, yaw: 0 }, { x: -4.6, z: -2.9, yaw: 0 }, { x: -2.8, z: -2.9, yaw: 0 }],
  rest: [{ x: -6.9, z: 0.4, yaw: Math.PI / 2 }, { x: -6.9, z: 1.5, yaw: Math.PI / 2 }, { x: -6.9, z: 2.6, yaw: Math.PI / 2 }],
  free: [{ x: -4.2, z: 1.2, yaw: 0, path: [[-4.6, 0.4], [-2.2, 0.4], [-2.2, 2.8], [-4.6, 2.8]] }, { x: -3.0, z: 2.0, yaw: 0, path: [[-2.0, 2.6], [-4.2, 2.6], [-4.2, 0.8], [-2.0, 0.8]] }],
  // Partner drill: halves of one pair are consecutive and face each other (yaw 0 = +z; +PI/2 faces +x). Two pairs fit: the most a 4-slot base can run.
  drill: [{ x: 2.85, z: -3.6, yaw: Math.PI / 2 }, { x: 3.55, z: -3.6, yaw: -Math.PI / 2 }, { x: 2.85, z: -2.8, yaw: Math.PI / 2 }, { x: 3.55, z: -2.8, yaw: -Math.PI / 2 }],
  ready: [{ x: 6.6, z: 3.2, yaw: 0 }, { x: 7.3, z: 3.9, yaw: 0 }, { x: 5.9, z: 3.9, yaw: 0 }, { x: 7.6, z: 3.0, yaw: 0 }],
  shooting: [{ x: 4.6, z: -0.9, yaw: Math.PI }, { x: 3.2, z: -1.5, yaw: Math.PI * 0.8 }, { x: 6.0, z: -1.5, yaw: -Math.PI * 0.8 }, { x: 5.4, z: -0.2, yaw: Math.PI * 0.9 }], // facing the hoop on the back wall
  playmaking: [{ x: 3.6, z: 3.2, yaw: 0, path: [[2.4, 3.2], [5.4, 3.2]] }, { x: 3.6, z: 2.5, yaw: 0, path: [[5.4, 2.5], [2.4, 2.5]] },
    { x: 4.4, z: 1.8, yaw: 0, path: [[3.4, 1.8], [5.6, 1.8]] }, { x: 4.4, z: 1.1, yaw: 0, path: [[5.6, 1.1], [3.4, 1.1]] }],
  defense: [{ x: 2.0, z: 0.6, yaw: 0, path: [[1.2, 0.6], [2.8, 0.6]] }, { x: 2.0, z: 1.6, yaw: 0, path: [[2.8, 1.6], [1.2, 1.6]] },
    { x: 2.0, z: -0.4, yaw: 0, path: [[1.2, -0.4], [2.8, -0.4]] }, { x: 2.0, z: 2.2, yaw: 0, path: [[2.8, 2.2], [1.2, 2.2]] }],
  inside: [{ x: 6.6, z: 0.7, yaw: Math.PI / 2 }, { x: 6.6, z: 1.6, yaw: Math.PI / 2 }, { x: 6.6, z: -0.2, yaw: Math.PI / 2 }, { x: 6.6, z: 2.5, yaw: Math.PI / 2 }], // facing the post pad
});

/** Pure: where every resident stands. Deterministic: same residents in the same order -> same spots. */
export function layoutResidents(residents) {
  const used = {};
  return (residents || []).map((r) => {
    const key = lookKey(r);
    const list = SPOTS[key] || SPOTS.idle;
    const i = (used[key] = (used[key] ?? -1) + 1);
    const base = list[Math.min(i, list.length - 1)];
    const extra = Math.max(0, i - (list.length - 1)); // overflow: step aside on a small grid
    const spot = extra ? { ...base, x: base.x + 0.9 * (extra % 3), z: base.z + 0.9 * Math.floor(extra / 3) + 0.9, path: null } : base;
    return { resident: r, key, look: ACTIVITY_LOOK[key], spot, lift: (i % 3) * 0.75 }; // neighbours' labels step up; any that still overlap on screen are hidden by the scene (visibleLabels), by design
  });
}

/** Pure: a name that fits a room label: the full name when short, else the surname ("Shai Gilgeous-Alexander" -> "Gilgeous-Alexander"). */
export function labelName(name) {
  const n = String(name || "").trim();
  if (n.length <= 14) return n;
  const parts = n.split(/\s+/).filter((t) => !/^(jr|sr|ii|iii|iv)\.?$/i.test(t));
  return parts[parts.length - 1] || n;
}

/** Pure: "3:24" style time left (h:mm, or m:ss under an hour); "" without an end time. */
export function timeLeft(endsAt, now) {
  if (!Number.isFinite(endsAt)) return "";
  const s = Math.max(0, Math.round((endsAt - now) / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const CAMP_TEXT = { shooting: ["投篮训练", "Shooting"], playmaking: ["组织训练", "Playmaking"], defense: ["防守训练", "Defense"], inside: ["内线训练", "Post work"] };
const DRILL_TEXT = ["搭档练习", "Partner drill"];
const ACT_TEXT = { idle: ["空闲 · 可安排训练", "Free · can train"], sleep: ["睡觉", "Sleeping"], rest: ["休息", "Resting"], free: ["自由活动", "Free time"], ready: ["训练完成 · 待领取", "Done · claim it"] };

/** Pure: the line under a resident's name. Only real facts: the camp and its real time left, or the plain activity. */
export function activityLine(r, now, lang = "zh") {
  const k = lang === "en" ? 1 : 0;
  if (r?.activity === "train") {
    const left = timeLeft(r.endsAt, now);
    const camp = (CAMP_TEXT[r.camp] || CAMP_TEXT.shooting)[k];
    return left ? `${camp} · ${k ? "" : "剩 "}${left}${k ? " left" : ""}` : camp;
  }
  if (r?.activity === "drill") {
    const left = timeLeft(r.endsAt, now);
    return left ? `${DRILL_TEXT[k]} · ${k ? "" : "剩 "}${left}${k ? " left" : ""}` : DRILL_TEXT[k];
  }
  return (ACT_TEXT[r?.activity] || ACT_TEXT.idle)[k];
}

/** Pure: the session for a card, if any (one session per card in Training Camp). */
function sessionsByCard(account) {
  const m = new Map();
  for (const s of trainingState(account).sessions) m.set(s.playerId, s);
  return m;
}

function lineupOrder(account) {
  try {
    const { draft } = resolveSavedLineup(account);
    return [...draft.starterIds, ...draft.rosterIds.filter((id) => !draft.starterIds.includes(id))];
  } catch {
    return [];
  }
}

/**
 * AC1 adapter (read-only): who the base shows and what each is really doing, from the account as it is.
 *   train / ready = the card's Training Camp session (real camp, real end time; ready = done, not claimed)
 *   idle          = an owned card with no session (free to be scheduled)
 * Order: training, ready, then the My Team starters, the rest of the roster, the other owned cards; one card per person; at most
 * `max` drawn (the page lists everyone in 2D). Residency / life states are not recorded yet, so nobody sleeps or rests here.
 */
export function residentsFromAccount(account, now = Date.now(), { max = 8 } = {}) {
  if (!account) return [];
  const cards = ownedCards(account);
  const owned = new Map(cards.map((c) => [c.id, c]));
  const sessions = sessionsByCard(account);
  const out = [];
  const people = new Set();
  const add = (card) => {
    if (!card || out.length >= max) return;
    const person = card.bref || card.id;
    if (people.has(person)) return; // one card per person in the base (user rule 2026-12-01)
    people.add(person);
    const s = sessions.get(card.id);
    const ready = s && sessionStatus(s, now) === "ready";
    const state = !s ? { activity: "idle" }
      : s.kind === "drill" ? { activity: ready ? "ready" : "drill", pairId: s.pairId, startedAt: s.startedAt, endsAt: s.completesAt, sessionId: s.id } // a drill claims nothing of a camp: it has its own place
      : { activity: ready ? "ready" : "train", camp: s.campId, startedAt: s.startedAt, endsAt: s.completesAt, sessionId: s.id };
    out.push({ cardId: card.id, personId: person, name: card.name, heightCm: card.heightCm, weightKg: card.weightKg, pos: card.pos, ...state });
  };
  for (const s of sessions.values()) add(owned.get(s.playerId));
  for (const id of lineupOrder(account)) add(owned.get(id));
  for (const c of cards) add(c);
  return out;
}

/**
 * AC1 header numbers (read-only, real): sessions running, sessions done and unclaimed, owned cards with no session, and the
 * Training Camp slots (total / free). Counts cards, not people (the page's own list decides how to group).
 */
export function academyCounts(account, now = Date.now()) {
  if (!account) return { training: 0, ready: 0, idle: 0, slots: 0, freeSlots: 0 };
  const sessions = trainingState(account).sessions;
  const ready = sessions.filter((s) => sessionStatus(s, now) === "ready").length;
  const busy = new Set(sessions.map((s) => s.playerId));
  const slots = slotCount(account);
  return { training: sessions.length - ready, ready, idle: ownedCards(account).filter((c) => !busy.has(c.id)).length, slots, freeSlots: Math.max(0, slots - sessions.length) };
}
