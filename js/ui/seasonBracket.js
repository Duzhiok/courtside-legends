// My Team season playoffs -> the shared bracket views (bracketTree.js). Pure: a season state in, { rounds, steps, names } out.
//
// The season engine keeps only the CURRENT round of each conference in `po.east.series` / `po.west.series` (it replaces them as
// the round advances) and re-seeds each round by regular-season record. So the finished rounds come from `po.history` (kept by
// advancePlayoffs; a save made before that has none and the tree starts from the round it was in) and the joins are never assumed
// from position: a game is fed by the previous-round series whose winner is one of its two clubs. Only the two joins that are
// structural are known ahead (both semifinals -> the conference final, both conference finals -> the Finals).
import { PLAYOFF_ROUND_NAMES } from "../data/playoffRounds.js";
import { activeUserPlayoffSeries } from "../engine/season.js";

const CONFS = ["east", "west"];
const SLOTS = { 1: ["r1-0", "r1-1", "r1-2", "r1-3"], 2: ["sf-0", "sf-1"], 3: ["cf"] };
const roundName = (round, lang) => PLAYOFF_ROUND_NAMES[round - 1][lang === "en" ? "en" : "zh"];
const qid = (conf, id) => (conf ? `${conf}:${id}` : id);

/** Every series the season has played or is playing, tagged with its conference and a unique id. */
function collect(po) {
  const out = [];
  const add = (s, conf, round, index, live) => out.push({ s, conf, round, id: qid(conf, s.id ?? `${round}-${index}`), live });
  for (const [i, h] of (po.history || []).entries()) add(h, h.conf, h.round, i, false);
  for (const conf of CONFS) (po[conf]?.series || []).forEach((s, i) => add(s, conf, s.round ?? po[conf].round, i, true));
  if (po.finals) add(po.finals, null, po.finals.round ?? 4, 0, true);
  return out;
}

export function seasonBracketData(st, lang = "zh") {
  const po = st.playoffs;
  const userId = st.userTeamId;
  const all = collect(po);
  const names = {};
  for (const { s } of all) for (const t of [s.high, s.low]) if (t?.id) names[t.id] = t.name || st.teams[t.id]?.name || t.id;
  const bye = (t) => !!t?.bye;
  const active = activeUserPlayoffSeries(st);

  // The skeleton: 4 + 2 + 1 per conference, then the Finals. Slots without a series yet are empty (TBD vs TBD).
  const slots = [];
  for (let round = 1; round <= 3; round++) {
    for (const conf of CONFS) SLOTS[round].forEach((id) => slots.push({ round, conf, id: qid(conf, id), raw: id }));
  }
  slots.push({ round: 4, conf: null, id: "finals", raw: "finals" });
  const found = new Map(all.map((x) => [x.id, x]));

  const feedsOf = (slot, entry) => {
    if (slot.round === 4) return [qid("east", "cf"), qid("west", "cf")];
    if (slot.round === 3) return [qid(slot.conf, "sf-0"), qid(slot.conf, "sf-1")];
    if (slot.round === 2 && entry) {
      const sides = [entry.s.high?.id, entry.s.low?.id];
      return all.filter((x) => x.conf === slot.conf && x.round === 1 && sides.includes(x.s.winnerId)).map((x) => x.id);
    }
    return undefined;
  };

  const groupName = { east: lang === "en" ? "East" : "东部", west: lang === "en" ? "West" : "西部" };
  const rounds = PLAYOFF_ROUND_NAMES.map((_, i) => ({ round: i + 1, games: [] }));
  const lastRound = Math.max(0, ...all.map((x) => x.round));
  for (const slot of slots) {
    const entry = found.get(slot.id);
    const s = entry?.s;
    const real = !!(s && s.high && s.low);
    const a = real ? s.high.id : null;
    const b = real ? s.low.id : null;
    const byeSeries = real && (bye(s.high) || bye(s.low));
    rounds[slot.round - 1].games.push({
      id: slot.id,
      feeds: feedsOf(slot, entry),
      group: slot.conf ? groupName[slot.conf] : "",
      a, b,
      winner: s?.winnerId || null,
      score: real && !byeSeries && s.winsHigh + s.winsLow > 0 ? `${s.winsHigh}-${s.winsLow}` : null,
      yours: a === userId || b === userId,
      next: !!(active && s === active),
      _known: !!entry,
    });
  }
  // A round that was already played but was not recorded (a save from before `history`) has nothing to show: leave its column out.
  const shown = rounds.filter((r) => r.games.some((g) => g._known) || r.round > lastRound).map((r) => ({ name: roundName(r.round, lang), round: r.round, games: r.games.map(({ _known, ...g }) => g) }));

  // My road: my series round by round, then the rounds still to qualify for - none after a loss or a title.
  const mine = all.filter((x) => x.s.high?.id === userId || x.s.low?.id === userId).sort((x, y) => x.round - y.round);
  const steps = mine.map(({ s, round }) => {
    const wins = s.high.id === userId ? s.winsHigh : s.winsLow;
    const losses = s.high.id === userId ? s.winsLow : s.winsHigh;
    const state = !s.done ? "next" : s.winnerId === userId ? "won" : "lost";
    return { name: roundName(round, lang), state, score: `${wins}-${losses}` };
  });
  const last = steps.at(-1);
  if (last && last.state !== "lost") for (let r = mine.at(-1).round + 1; r <= 4; r++) steps.push({ name: roundName(r, lang), state: "todo" });
  return { rounds: shown, steps, names };
}
