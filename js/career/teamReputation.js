/**
 * B401 follow-up (GM8, first slice): what the league can SAY about the club you run, read off what it really did. Pure: no season, no DOM, no save.
 *
 * A reputation is never picked and never a number you click up. It is a label earned from a long run of real behaviour, and it is silent until there is
 * enough of that behaviour to say anything (RULE.min*): one season or two promises never make a club anything.
 * Two kinds of behaviour are recorded truthfully today, so only these two are read:
 *  - your word: the locker-room book (js/career/lockerRoom.js): promises kept and broken, less the broken ones real minutes have since made up for;
 *  - your results: how the club's last seasons ended (management.seasonHistory[].finish, js/modes/leagueCareer.js annualSummary).
 * Not read on purpose: trading a lot, changing coaches, playing the young or the old. The season summary keeps the league-wide transaction log, not which club made a
 * deal, so those could not be told apart from other clubs' deals; a reputation built on them would be invented. They join when they are recorded for your club.
 * A reputation moves no rating, no contract and no result: it is what can be said, and the evidence behind it is always shown with it.
 */

export const RULE = Object.freeze({
  /** Promises settled (kept or broken) before the club's word is judged at all. */
  minPromises: 4,
  /** Share of settled promises kept (broken ones made up for with real minutes do not count against you) for the word to be good, or bad. */
  keepsWordAt: 0.75,
  breaksWordAt: 0.4,
  /** Only this many of the latest recorded seasons are read, and at least `minSeasons` of them must exist. */
  seasonWindow: 5,
  minSeasons: 3,
  /** Share of those seasons that reached the postseason: a contender at or above, shut out at or below. */
  contenderAt: 0.8,
  outsideAt: 0.2,
  /** A title club needs a title in the window AND this share of postseasons (a fluke title alone is not a tradition). */
  championAt: 0.6,
});

const FINISHES = Object.freeze(["champion", "finals", "playoffs", "lottery"]);
const whole = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.floor(Number(value)) : 0);

/** Your word so far: promises kept, broken, and broken-but-made-up-for. `forgiven` (per man) can never exceed `broken`. */
export function wordRecord({ kept, broken, forgiven } = {}) {
  const map = forgiven && typeof forgiven === "object" && !Array.isArray(forgiven) ? Object.values(forgiven) : [];
  const b = whole(broken);
  return { kept: whole(kept), broken: b, forgiven: Math.min(b, map.reduce((sum, n) => sum + whole(n), 0)) };
}

/** The recent seasons that have a real finish, newest last, at most the window. */
export function recentSeasons(seasonHistory) {
  const list = (Array.isArray(seasonHistory) ? seasonHistory : []).filter((s) => s && typeof s === "object" && FINISHES.includes(s.finish) && Number.isFinite(Number(s.year)));
  return list.sort((a, b) => Number(a.year) - Number(b.year)).slice(-RULE.seasonWindow);
}

/**
 * The reputations the club has earned: [{id, evidence}], most notable first; [] when there is not enough behaviour to say anything.
 * ids: keepsWord | breaksWord (your word), champion | contender | outside (your results). `evidence` is the real numbers behind it.
 */
export function teamReputation({ word, seasonHistory } = {}) {
  const found = [];
  const record = wordRecord(word);
  const owed = Math.max(0, record.broken - record.forgiven);
  const settled = record.kept + owed;
  if (record.kept + record.broken >= RULE.minPromises && settled > 0) {
    const share = record.kept / settled;
    if (share >= RULE.keepsWordAt) found.push({ id: "keepsWord", evidence: { kept: record.kept, broken: record.broken, forgiven: record.forgiven } });
    else if (share <= RULE.breaksWordAt) found.push({ id: "breaksWord", evidence: { kept: record.kept, broken: record.broken, forgiven: record.forgiven } });
  }
  const seasons = recentSeasons(seasonHistory);
  if (seasons.length >= RULE.minSeasons) {
    const postseason = seasons.filter((s) => s.finish !== "lottery").length;
    const titles = seasons.filter((s) => s.finish === "champion").length;
    const rate = postseason / seasons.length;
    const evidence = { seasons: seasons.length, postseason, titles };
    if (titles >= 1 && rate >= RULE.championAt) found.unshift({ id: "champion", evidence });
    else if (rate >= RULE.contenderAt) found.unshift({ id: "contender", evidence });
    else if (rate <= RULE.outsideAt) found.unshift({ id: "outside", evidence });
  }
  return found;
}
