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
 *   activity: "sleep" | "rest" | "free" | "train" | "ready"   (ready = a finished session waiting to be claimed)
 *   camp:     "shooting" | "playmaking" | "defense" | "inside" (only for train / ready)
 */
import { resolveSavedLineup, ownedCards } from "../../myteam/lineup.js";
import { trainingState, sessionStatus } from "../../data/trainingCamp.js";

export const ACTIVITIES = Object.freeze(["sleep", "rest", "free", "train", "ready"]);
export const CAMPS = Object.freeze(["shooting", "playmaking", "defense", "inside"]);

/** How each activity is drawn: which held clip, which one-shot repeats (and how often), and which room it happens in. */
export const ACTIVITY_LOOK = Object.freeze({
  sleep: { room: "dorm", hold: "idle", lying: true, timeScale: 0.25 },
  rest: { room: "dorm", hold: "sit" },
  free: { room: "dorm", hold: "walk", path: true },
  ready: { room: "training", hold: "idle", repeat: "celebrate", everyS: 3.2 },
  shooting: { room: "training", hold: "idle", repeat: "jump", everyS: 2.4, ball: "shot" },
  playmaking: { room: "training", hold: "walk", path: true, ball: "dribble" },
  defense: { room: "training", hold: "idle", stance: "defense", slide: true },
  inside: { room: "training", hold: "idle", repeat: "pass", everyS: 1.6 }, // power drill on the pad (the punch clip)
});

/** Pure: the look key for a resident ("shooting" … for a training session, else the activity itself). */
export function lookKey(r) {
  if (r?.activity === "train") return CAMPS.includes(r.camp) ? r.camp : "shooting";
  return ACTIVITIES.includes(r?.activity) ? r.activity : "rest";
}

/**
 * Spots per look, in room metres (x right, z toward the camera; dorm x < 0, training x > 0). yaw: facing (0 = +z).
 * A look with more residents than spots keeps placing them on a small offset grid next to the last spot.
 */
export const SPOTS = Object.freeze({
  sleep: [{ x: -6.4, z: -2.9, yaw: 0 }, { x: -4.6, z: -2.9, yaw: 0 }, { x: -2.8, z: -2.9, yaw: 0 }],
  rest: [{ x: -6.9, z: 0.4, yaw: Math.PI / 2 }, { x: -6.9, z: 1.5, yaw: Math.PI / 2 }, { x: -6.9, z: 2.6, yaw: Math.PI / 2 }],
  free: [{ x: -4.2, z: 1.2, yaw: 0, path: [[-4.6, 0.4], [-2.2, 0.4], [-2.2, 2.8], [-4.6, 2.8]] }, { x: -3.0, z: 2.0, yaw: 0, path: [[-2.0, 2.6], [-4.2, 2.6], [-4.2, 0.8], [-2.0, 0.8]] }],
  ready: [{ x: 6.6, z: 3.2, yaw: 0 }, { x: 7.3, z: 3.9, yaw: 0 }, { x: 5.9, z: 3.9, yaw: 0 }],
  shooting: [{ x: 4.6, z: -0.9, yaw: Math.PI }, { x: 3.2, z: -1.5, yaw: Math.PI * 0.8 }, { x: 6.0, z: -1.5, yaw: -Math.PI * 0.8 }], // facing the hoop on the back wall
  playmaking: [{ x: 3.6, z: 3.2, yaw: 0, path: [[2.4, 3.2], [5.4, 3.2]] }, { x: 3.6, z: 2.5, yaw: 0, path: [[5.4, 2.5], [2.4, 2.5]] }],
  defense: [{ x: 2.0, z: 0.6, yaw: 0, path: [[1.2, 0.6], [2.8, 0.6]] }, { x: 2.0, z: 1.6, yaw: 0, path: [[2.8, 1.6], [1.2, 1.6]] }],
  inside: [{ x: 6.6, z: 0.7, yaw: Math.PI / 2 }, { x: 6.6, z: 1.6, yaw: Math.PI / 2 }], // facing the post pad
});

/** Pure: where every resident stands. Deterministic: same residents in the same order -> same spots. */
export function layoutResidents(residents) {
  const used = {};
  return (residents || []).map((r) => {
    const key = lookKey(r);
    const list = SPOTS[key] || SPOTS.rest;
    const i = (used[key] = (used[key] ?? -1) + 1);
    const base = list[Math.min(i, list.length - 1)];
    const extra = Math.max(0, i - (list.length - 1)); // overflow: step aside on a small grid
    const spot = extra ? { ...base, x: base.x + 0.9 * (extra % 3), z: base.z + 0.9 * Math.floor(extra / 3) + 0.9, path: null } : base;
    return { resident: r, key, look: ACTIVITY_LOOK[key], spot, lift: (i % 3) * 0.75 }; // neighbours' labels step up, so they never stack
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
const ACT_TEXT = { sleep: ["睡觉", "Sleeping"], rest: ["休息", "Resting"], free: ["自由活动", "Free time"], ready: ["训练完成 · 待领取", "Done · claim it"] };

/** Pure: the line under a resident's name. Only real facts: the camp and its real time left, or the plain activity. */
export function activityLine(r, now, lang = "zh") {
  const k = lang === "en" ? 1 : 0;
  if (r?.activity === "train") {
    const left = timeLeft(r.endsAt, now);
    const camp = (CAMP_TEXT[r.camp] || CAMP_TEXT.shooting)[k];
    return left ? `${camp} · ${k ? "" : "剩 "}${left}${k ? " left" : ""}` : camp;
  }
  return (ACT_TEXT[r?.activity] || ACT_TEXT.rest)[k];
}

/**
 * Interim adapter (until the Academy logic owns residency): residents = the cards in Training Camp sessions (training / ready,
 * with their real camp and end time) + the rest of the My Team starting five, resting. Read-only.
 */
export function residentsFromAccount(account, now = Date.now(), { max = 8 } = {}) {
  if (!account) return [];
  const owned = new Map(ownedCards(account).map((c) => [c.id, c]));
  const out = [];
  const seen = new Set();
  const people = new Set();
  const add = (card, extra) => {
    if (!card || seen.has(card.id) || out.length >= max) return;
    const person = card.bref || card.id;
    if (people.has(person)) return; // one card per person in the base (user rule 2026-12-01)
    seen.add(card.id);
    people.add(person);
    out.push({ cardId: card.id, personId: person, name: card.name, heightCm: card.heightCm, weightKg: card.weightKg, pos: card.pos, ...extra });
  };
  for (const s of trainingState(account).sessions) {
    const ready = sessionStatus(s, now) === "ready";
    add(owned.get(s.playerId), { activity: ready ? "ready" : "train", camp: s.campId, startedAt: s.startedAt, endsAt: s.completesAt });
  }
  let starters = [];
  try {
    starters = resolveSavedLineup(account).draft.starterIds;
  } catch {
    starters = [];
  }
  for (const id of starters) add(owned.get(id), { activity: "rest" });
  return out;
}
