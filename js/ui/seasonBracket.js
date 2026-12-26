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
// Corrupt-input guards (B444): only real records/strings/counts are read; a
// corrupt series is dropped or shown as the existing TBD slot, never coerced
// into a team, score or result. Valid saves render byte-identically.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (o, k) => { try { return isRecord(o) ? o[k] : undefined; } catch { return undefined; } };
const str = (v) => (typeof v === "string" && v ? v : null);
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
const roundOf = (v) => (Number.isInteger(v) && v >= 1 && v <= 4 ? v : null);
const capped = (v, n) => { try { return Array.isArray(v) ? v.slice(0, n) : []; } catch { return []; } };
const SLOTS = { 1: ["r1-0", "r1-1", "r1-2", "r1-3"], 2: ["sf-0", "sf-1"], 3: ["cf"] };
const roundName = (round, lang) => PLAYOFF_ROUND_NAMES[round - 1][lang === "en" ? "en" : "zh"];
const qid = (conf, id) => (conf ? `${conf}:${id}` : id);

/** Every series the season has played or is playing, tagged with its conference and a unique id. */
function collect(po) {
  const out = [];
  const add = (s, conf, round, index, live) => {
    if (!isRecord(s) || !roundOf(round)) return;
    out.push({ s, conf, round, id: qid(conf, str(field(s, "id")) ?? `${round}-${index}`), live });
  };
  capped(field(po, "history"), 64).forEach((h, i) => {
    const conf = field(h, "conf");
    if (conf === "east" || conf === "west") add(h, conf, field(h, "round"), i, false);
  });
  for (const conf of CONFS) {
    const block = field(po, conf);
    capped(field(block, "series"), 64).forEach((s, i) => add(s, conf, roundOf(field(s, "round")) ?? field(block, "round"), i, true));
  }
  const finals = field(po, "finals");
  if (isRecord(finals)) add(finals, null, roundOf(field(finals, "round")) ?? 4, 0, true);
  return out;
}

export function seasonBracketData(st, lang = "zh") {
  const po = field(st, "playoffs");
  const userId = str(field(st, "userTeamId"));
  const all = collect(po);
  const names = {};
  const teams = field(st, "teams");
  for (const { s } of all) for (const t of [field(s, "high"), field(s, "low")]) {
    const id = str(field(t, "id"));
    if (!id) continue;
    const teamName = isRecord(teams) && Object.prototype.hasOwnProperty.call(teams, id) ? str(field(field(teams, id), "name")) : null;
    // defineProperty so a "__proto__" team id is an own name, not a prototype write.
    Object.defineProperty(names, id, { value: str(field(t, "name")) || teamName || id, enumerable: true, writable: true, configurable: true });
  }
  const bye = (t) => field(t, "bye") === true;
  let active = null;
  try { active = activeUserPlayoffSeries(isRecord(st) ? st : {}); } catch { active = null; }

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
      const sides = [str(field(field(entry.s, "high"), "id")), str(field(field(entry.s, "low"), "id"))];
      return all.filter((x) => x.conf === slot.conf && x.round === 1 && sides.includes(str(field(x.s, "winnerId")))).map((x) => x.id);
    }
    return undefined;
  };

  const groupName = { east: lang === "en" ? "East" : "东部", west: lang === "en" ? "West" : "西部" };
  const rounds = PLAYOFF_ROUND_NAMES.map((_, i) => ({ round: i + 1, games: [] }));
  const lastRound = Math.max(0, ...all.map((x) => x.round));
  for (const slot of slots) {
    const entry = found.get(slot.id);
    const s = entry?.s;
    const a = str(field(field(s, "high"), "id"));
    const b = str(field(field(s, "low"), "id"));
    const real = !!(a && b);
    const byeSeries = real && (bye(field(s, "high")) || bye(field(s, "low")));
    const winsHigh = count(field(s, "winsHigh"));
    const winsLow = count(field(s, "winsLow"));
    rounds[slot.round - 1].games.push({
      id: slot.id,
      feeds: feedsOf(slot, entry),
      group: slot.conf ? groupName[slot.conf] : "",
      a: real ? a : null, b: real ? b : null,
      winner: str(field(s, "winnerId")),
      score: real && !byeSeries && winsHigh !== null && winsLow !== null && winsHigh + winsLow > 0 ? `${winsHigh}-${winsLow}` : null,
      yours: real && !!userId && (a === userId || b === userId),
      next: !!(active && s === active),
      _known: !!entry,
    });
  }
  // A round that was already played but was not recorded (a save from before `history`) has nothing to show: leave its column out.
  const shown = rounds.filter((r) => r.games.some((g) => g._known) || r.round > lastRound).map((r) => ({ name: roundName(r.round, lang), round: r.round, games: r.games.map(({ _known, ...g }) => g) }));

  // My road: my series round by round, then the rounds still to qualify for - none after a loss or a title.
  const mine = userId ? all.filter((x) => str(field(field(x.s, "high"), "id")) === userId || str(field(field(x.s, "low"), "id")) === userId).sort((x, y) => x.round - y.round) : [];
  const steps = mine.map(({ s, round }) => {
    const mineHigh = str(field(field(s, "high"), "id")) === userId;
    const wins = count(field(s, mineHigh ? "winsHigh" : "winsLow")) ?? 0;
    const losses = count(field(s, mineHigh ? "winsLow" : "winsHigh")) ?? 0;
    const state = field(s, "done") !== true ? "next" : str(field(s, "winnerId")) === userId ? "won" : "lost";
    return { name: roundName(round, lang), state, score: `${wins}-${losses}` };
  });
  const last = steps.at(-1);
  if (last && last.state !== "lost") for (let r = mine.at(-1).round + 1; r <= 4; r++) steps.push({ name: roundName(r, lang), state: "todo" });
  return { rounds: shown, steps, names };
}
