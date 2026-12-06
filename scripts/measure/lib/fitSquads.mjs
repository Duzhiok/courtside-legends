// Six kinds of squad, drawn from real cards of nine seasons, for the coach-fit measurements (coach-fit-s0.mjs, coach-ablation-s0.mjs).
// STARS+WEAK BENCH (five 74-82s and the five worst real rotation players), DEEP (ten even players), VETERANS (30+), YOUNG (24-), SHOOTERS (best three-point rating),
// DEFENDERS (best defence + blocks). Callers set globalThis.localStorage before importing this file (the hosted modules read it). A person appears once; a trait squad takes two guards, two forwards and a centre first, then the best of the rest.
// Every trait squad comes from the same strength band, otherwise a squad of old Jordans wins 99% and win% cannot show anything. Mean overall does NOT set win%:
// composition (positions, how star-heavy) does (a ten of 69s won 35%, a ten of 65s 65%), so strength cannot be matched exactly; read a cell above 90% or below 10% as saturated.
import { readFileSync } from "node:fs";

const { seasonToCard, overall } = await import("../../../js/data/players.js");
const { createHostedPlayGame } = await import("../../../js/data/hostedPlay.js");
const { COACHES } = await import("../../../js/data/coaches.js");

const ROWS = JSON.parse(readFileSync(new URL("../../../js/data/roster.json", import.meta.url), "utf8")).players;
export const SEASONS = [1996, 2001, 2005, 2008, 2011, 2014, 2017, 2020, 2022];
export const POOL = ROWS.filter((r) => SEASONS.includes(r.season) && r.gp >= 20).map(seasonToCard);
export { overall };

const byOvr = [...POOL].sort((a, b) => overall(b) - overall(a));
const unique = (cards, n) => { const seen = new Set(), out = []; for (const c of cards) { if (seen.has(c.bref)) continue; seen.add(c.bref); out.push(c); if (out.length === n) break; } return out; };
const GROUP = { PG: "G", SG: "G", SF: "F", PF: "F", C: "C" };
const balanced = (cards) => {
  const by = (g) => cards.filter((c) => GROUP[c.pos] === g);
  const pick = [...by("G").slice(0, 3), ...by("F").slice(0, 3), ...by("C").slice(0, 2)];
  const ids = new Set(pick.map((c) => c.id));
  return unique([...pick, ...cards.filter((c) => !ids.has(c.id))], 10);
};
const band = (lo, hi) => byOvr.filter((c) => overall(c) >= lo && overall(c) <= hi);
const LO = Number(process.env.LO || 60), HI = Number(process.env.HI || 72);
const BAND = band(LO, HI);
const mid = Math.round((LO + HI) / 2);

export const SQUADS = {
  "stars+weak bench": () => [...unique(band(74, 82), 5), ...unique(band(42, 52), 5)],
  "deep, even": () => balanced(band(mid - 2, mid + 2)),
  "veterans (30+)": () => balanced(BAND.filter((c) => c.age >= 30)),
  // Young players are rarely rated 60-72 in this pool (the old stars are the ones with long careers), so this squad has its own, wider band.
  "young (24-)": () => balanced(band(LO - 6, HI + 6).filter((c) => c.age <= 24)),
  "shooters": () => balanced([...BAND].sort((a, b) => b.three - a.three)),
  "defenders": () => balanced([...BAND].sort((a, b) => (b.defense + b.block) - (a.defense + a.block))),
};

/** A copy of a coach under an id the style table does not know: the same ability (buffs, tactics), no personality at all. */
export const plainOf = (id) => {
  const plain = `${id}~plain`;
  if (!COACHES.some((c) => c.id === plain)) COACHES.push({ ...structuredClone(COACHES.find((c) => c.id === id)), id: plain });
  return plain;
};

/** `games` seeded hosted-league games for a squad under a coach: win%, the busiest man's minutes, men averaging 10+. Same seeds for every coach. */
export function playSquad(ids, coachId, games) {
  const play = createHostedPlayGame({ id: "fit", playerIds: ids, cardMods: {}, coachId }, { pool: POOL });
  let wins = 0, top = 0, deepSum = 0;
  for (let seed = 1; seed <= games; seed += 1) {
    const r = play({ seed });
    wins += r.won ? 1 : 0;
    const mins = r.usage.map((u) => u.min).sort((a, b) => b - a);
    top += mins[0]; deepSum += mins.filter((m) => m >= 10).length;
  }
  return { win: (100 * wins) / games, top1: top / games, deep: deepSum / games };
}
