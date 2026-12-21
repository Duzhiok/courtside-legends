// Academy AC5-B parameter measurement (read-only): what do the anti-farm rules cost a real player, and what do they stop a farmer from doing?
//
// A co-training event = BOTH partners claim a paired session (two slots, two payments, real time). The ledger moves one `teammate`
// relationship per event. The unknowns are the rules around that event; this script prices each candidate with the REAL session table
// (DURATIONS), the real equipment time cut and the real slot rule, and only assumes the gain curve and the rhythm, printed below.
//
//   Policy N  naive      every completed pair counts, any duration                     (what happens with no rule)
//   Policy G  gated      only sessions >= MIN_HOURS count, at most one count per pair per COOLDOWN_H   (first proposal: REJECTED, see below)
//   Policy T  time       a completed pair session is worth (its hours / 24) units, however many sessions it took (the proposal)
//
// Gain curve (assumption, one parameter): gain(s) = max(1, round(BASE_GAIN * (1 - s / 100))): early events move more, close pairs less.
// Thresholds (assumption): acquaintance < 40 <= friends < 70 <= close.  A pair starts at START (a first meeting is not a friendship).
//
// Usage: node scripts/measure/ac5-cotraining-farm.mjs
import { DURATIONS } from "../../js/data/trainingRules.js";

const HOUR = 3600_000;
const START = 20, FRIENDS = 40, CLOSE = 70;
const BASE_GAIN = 6;
const MIN_HOURS = 8; // proposal: "regular" or longer
const COOLDOWN_H = 24; // proposal: one counted event per pair per day
const gain = (s) => Math.max(1, Math.round(BASE_GAIN * (1 - s / 100)));

/** One pair, one rhythm (the player comes back every R hours and restarts the pair on duration `id`), a policy, N days. */
function simulate({ durationId, R, policy, days = 400, cut = 0 }) {
  const d = DURATIONS[durationId];
  const ms = Math.round(d.ms * (1 - cut));
  const cycleH = Math.ceil(ms / (R * HOUR)) * R;
  let s = START, t = 0, lastCount = -Infinity, events = 0, gold = 0, hitFriends = null, hitClose = null;
  while (t + cycleH <= days * 24) {
    t += cycleH;
    gold += 2 * d.cost; // two payments per pair
    if (policy === "time") {
      let u = ms / HOUR / 24;
      while (u > 1e-9) { const step = Math.min(1, u); s = Math.min(100, s + step * Math.max(1, BASE_GAIN * (1 - s / 100))); u -= step; events += step; }
      if (hitFriends === null && s >= FRIENDS) hitFriends = { day: t / 24, events: +events.toFixed(1), gold };
      if (hitClose === null && s >= CLOSE) hitClose = { day: t / 24, events: +events.toFixed(1), gold };
      continue;
    }
    const counts = policy === "naive" || (ms / HOUR >= MIN_HOURS && t - lastCount >= COOLDOWN_H);
    if (!counts) continue;
    lastCount = t;
    events += 1;
    s = Math.min(100, s + gain(s));
    if (hitFriends === null && s >= FRIENDS) hitFriends = { day: t / 24, events, gold };
    if (hitClose === null && s >= CLOSE) hitClose = { day: t / 24, events, gold };
  }
  return { cycleH, events, hitFriends, hitClose, finalS: s };
}

const fmt = (h) => (h ? `${h.day.toFixed(1)}d / ${h.events} ev / ¤${h.gold}` : "never in 400d");
const rows = [
  ["TIME  farmer: warm-up every 2h", { durationId: "warmup", R: 2, policy: "time" }],
  ["TIME  farmer: regular 8h every 8h", { durationId: "regular", R: 8, policy: "time" }],
  ["TIME  player: regular, daily visit", { durationId: "regular", R: 24, policy: "time" }],
  ["TIME  player: full-day, daily visit", { durationId: "fullDay", R: 24, policy: "time" }],
  ["TIME  player: intensive, every 3 days", { durationId: "intensive", R: 72, policy: "time" }],
  ["TIME  player: elite, weekly visit", { durationId: "elite", R: 168, policy: "time" }],
  ["TIME  player: elite weekly + both time items", { durationId: "elite", R: 168, policy: "time", cut: 0.2 }],
  ["farmer: warm-up every 2h, no rule", { durationId: "warmup", R: 2, policy: "naive" }],
  ["farmer: warm-up every 2h, gated", { durationId: "warmup", R: 2, policy: "gated" }],
  ["farmer: regular 8h every 8h, no rule", { durationId: "regular", R: 8, policy: "naive" }],
  ["farmer: regular 8h every 8h, gated", { durationId: "regular", R: 8, policy: "gated" }],
  ["player: full-day, comes back daily, gated", { durationId: "fullDay", R: 24, policy: "gated" }],
  ["player: elite, comes back weekly, gated", { durationId: "elite", R: 168, policy: "gated" }],
  ["player: intensive, every 3 days, gated", { durationId: "intensive", R: 72, policy: "gated" }],
  ["player: elite weekly, both time items, gated", { durationId: "elite", R: 168, policy: "gated", cut: 0.2 }],
];
console.log(`gain curve: max(1, round(${BASE_GAIN} * (1 - s/100)));  start ${START}, friends >= ${FRIENDS}, close >= ${CLOSE};  gate: >= ${MIN_HOURS}h and one count per pair per ${COOLDOWN_H}h`);
console.log("events needed by the curve alone: friends", (() => { let s = START, n = 0; while (s < FRIENDS) { s += gain(s); n++; } return n; })(), " close", (() => { let s = START, n = 0; while (s < CLOSE) { s += gain(s); n++; } return n; })());
console.log("\nscenario".padEnd(46), "cycle   events/400d   -> friends (days / events / gold)      -> close");
for (const [name, cfg] of rows) {
  const r = simulate(cfg);
  console.log(name.padEnd(45), String(r.cycleH).padStart(4) + "h", String(r.events).padStart(9), "     ", fmt(r.hitFriends).padEnd(34), fmt(r.hitClose));
}

console.log("\n=== how many pairs can a base run at once? (slots are the real cap) ===");
for (const slots of [2, 3, 4]) console.log(`${slots} slots -> ${Math.floor(slots / 2)} co-training pair(s) at a time; the other ${slots % 2} slot(s) stay free for solo work`);
console.log("\nNote: a pair costs TWO sessions (2x gold) and two slots, so co-training is strictly more expensive than solo training for the same XP.");
console.log("Its return is the relationship and what it unlocks (mentor lessons, social events), never XP.");

// ---- D. pricing a no-XP "partner drill" session (the proposal for the XP-budget problem) -----------------------------------
// A drill is linear in time on purpose: price per slot-day P, so a pair pays 2*P per unit (24h) whatever session length it picked. With
// time-weighted scoring, the cost of a friendship is then identical for every rhythm: no length is a trap, no login frequency pays.
// Incomes are the real figures printed by academy-d1-account-economy.mjs (section 2): casual ¤110/day, regular ¤310/day.
const INCOME = { casual: 110, regular: 310 };
const SOLO_FULLDAY = DURATIONS.fullDay.cost; // what one slot burns per day on the cheapest solo session
const unitsTo = (target) => { let s = START, u = 0; while (s < target) { s += Math.max(1, BASE_GAIN * (1 - s / 100)); u += 1; } return u; };
const toFriends = unitsTo(FRIENDS), toClose = unitsTo(CLOSE);
console.log(`\n=== D. price of a no-XP partner drill (units to friends ${toFriends.toFixed(0)}, to close ${toClose.toFixed(0)}; solo full-day burns ¤${SOLO_FULLDAY}/slot/day) ===`);
console.log("price/slot-day  pair/day  friends    close     one pair running nonstop = share of income (casual / regular)   vs solo full-day price");
for (const P of [15, 30, 45, 60, 150]) {
  const pairDay = 2 * P;
  console.log(`   ¤${String(P).padStart(3)}          ¤${String(pairDay).padStart(3)}     ¤${String(Math.round(pairDay * toFriends)).padStart(5)}    ¤${String(Math.round(pairDay * toClose)).padStart(5)}      ${(pairDay / INCOME.casual * 100).toFixed(0).padStart(4)}% / ${(pairDay / INCOME.regular * 100).toFixed(0).padStart(3)}%                          ${(P / SOLO_FULLDAY * 100).toFixed(0)}%`);
}
console.log("(P = ¤150 is the price of a solo full-day session: the 'drill costs the same as training' reading.)");
