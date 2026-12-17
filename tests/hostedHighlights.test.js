/**
 * B183 slice 5: hosted-league game highlights. Settlement (settleSteps in hostedLeague.js) records each
 * squad member's last five type+facts rows (DNP included) into account.hosted.highlights, keyed by card
 * id — the squad is built from collection cards, so rows are never written onto a collection card or a
 * base-library object. playGame hands over the home squad's box lines; an older playGame without them
 * settles exactly as before. Information only: gold/XP/taper/cap/workload are untouched.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { seasonToCard, overall } = await import("../js/data/players.js");
const hosted = await import("../js/data/hostedLeague.js");
const play = await import("../js/data/hostedPlay.js");
const { cleanHighlights } = await import("../js/engine/highlights.js");
const { buildPlayerDetailModel, cardTabHtml } = await import("../js/ui/playerDetail.js");

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const cardFor = (bref, season) => seasonToCard(ROWS.find((r) => r.bref === bref && r.season === season));
const CURRY = cardFor("curryst01", 2016);
const DUNCAN = cardFor("duncati01", 2003);

const DAY = 86400000;
const T0 = Date.UTC(2026, 10, 23, 12, 0); // a Monday, noon UTC (same anchor as hostedLeague.test.js)
const noSave = () => {};
const line = (over = {}) => ({ min: 34, pts: 18, reb: 5, ast: 5, stl: 1, blk: 0, tov: 2, fgm: 7, fga: 15, fta: 2, ...over });

/** A three-man squad as hostedSquad would resolve it: star plays, bench sits (min 0), absent has no box line. */
function squad() {
  const star = structuredClone(CURRY);
  const bench = structuredClone(DUNCAN);
  const absent = { ...structuredClone(CURRY), id: "absent-1" };
  return { star, bench, absent, cards: [star, bench, absent] };
}
const accountOf = (cards) => ({ id: "acc-hl", playerIds: cards.map((c) => c.id), cardMods: {}, gold: 0 });
const start = (acc) => hosted.setHostedPlan(acc, { playerId: acc.playerIds[0], attr: "three" }, { now: T0, save: noSave });
/** A playGame with the slice-5 box: the star's points carry the game index, so row order is checkable. */
const boxedGame = (cards) => ({ index }) => ({
  won: index % 2 === 0,
  score: { me: 100, opponent: 90 },
  opponent: "CHI|1996",
  usage: [{ id: cards[0].id, min: 34, pts: 20 + index }],
  style: { poss: 100, tactics: {}, doubles: 0 },
  box: [
    { id: cards[0].id, card: cards[0], stats: line({ pts: 20 + index, fgm: 10, fga: 18 }) },
    { id: cards[1].id, card: cards[1], stats: line({ min: 0, pts: 0, reb: 0, ast: 0, stl: 0, fgm: 0, fga: 0, fta: 0 }) },
    { id: cards[2].id, card: cards[2], stats: null },
  ],
});
const settle = (acc, now, playGame, pool = [CURRY, DUNCAN]) => hosted.settleHosted(acc, { now, playGame, pool, save: noSave });

test("1. settle writes the squad's rows incl. DNP and absent-from-box; opponent, collection cards and base library untouched", () => {
  const { star, bench, absent, cards } = squad();
  const acc = accountOf(cards);
  const cardsBefore = cards.map((c) => JSON.stringify(c));
  const baseBefore = JSON.stringify(CURRY);
  start(acc);
  settle(acc, T0 + 2 * DAY, boxedGame(cards));
  const hl = acc.hosted.highlights;
  assert.deepEqual(Object.keys(hl).sort(), cards.map((c) => c.id).sort(), "only the user's squad is stored");
  const day = hosted.dayOf(T0) + 1;
  assert.equal(hl[star.id].length, 5, "20 games a day, last five kept");
  assert.deepEqual(hl[star.id].map((h) => h.gameId), [16, 17, 18, 19, 20].map((i) => `hosted:${day}:${i}`));
  assert.equal(hl[star.id].at(-1).opp, "CHI|1996", "the opponent key is stored, labelled at render");
  assert.equal(hl[star.id].at(-1).won, true);
  assert.deepEqual(hl[star.id].at(-1).facts.find((f) => f.k === "pts"), { k: "pts", v: 40 }, "game 20's line, facts first");
  assert.ok(hl[bench.id].every((h) => h.type === "dnp" && !h.played), "min 0 is a DNP row");
  assert.ok(hl[absent.id].every((h) => h.type === "dnp" && !h.played), "absent from the box is still a team game sat out");
  assert.deepEqual(cards.map((c) => JSON.stringify(c)), cardsBefore, "collection cards are never written");
  for (const c of cards) assert.equal("highlights" in c, false);
  assert.equal(JSON.stringify(CURRY), baseBefore, "the shared base-library card is never written");
  assert.equal("recentGames" in star, false, "form's input is not touched");
});

test("2. the next day appends and still keeps five; re-settling the same days does not duplicate", () => {
  const { star, cards } = squad();
  const acc = accountOf(cards);
  start(acc);
  settle(acc, T0 + 2 * DAY, boxedGame(cards));
  settle(acc, T0 + 3 * DAY, boxedGame(cards));
  const day2 = hosted.dayOf(T0) + 2;
  assert.deepEqual(acc.hosted.highlights[star.id].map((h) => h.gameId), [16, 17, 18, 19, 20].map((i) => `hosted:${day2}:${i}`), "second day's last five replace the first day's");
  // A rewound settledDay (foreign save, half-finished settle) replays the same (day, index) games.
  // The seed is hash(account, day, index), so the replayed box is the same box, and the deterministic
  // gameId dedupes in appendHighlight: the rows come out identical, none duplicated. (A whole day is
  // 20 games against a cap of five, so the replay also rebuilds the same last five by construction;
  // the dedupe guard itself is pinned directly in highlights.test.js.)
  const before = structuredClone(acc.hosted.highlights);
  acc.hosted.settledDay = hosted.dayOf(T0) + 1;
  settle(acc, T0 + 3 * DAY, boxedGame(cards));
  assert.deepEqual(acc.hosted.highlights, before, "re-settling the same day is a no-op for the rows");
});

test("3. an older playGame without box settles exactly as before: gold, XP and log unchanged, no rows", () => {
  const { cards } = squad();
  const withBox = accountOf(cards);
  const withoutBox = accountOf(cards);
  start(withBox);
  start(withoutBox);
  const boxed = boxedGame(cards);
  const a = settle(withBox, T0 + 3 * DAY, boxed);
  const b = settle(withoutBox, T0 + 3 * DAY, (g) => { const { box: _box, ...rest } = boxed(g); return rest; });
  assert.equal(b.gold, a.gold);
  assert.equal(b.xp, a.xp);
  assert.deepEqual(b.days, a.days, "the day log (key game, usage, style) is identical");
  assert.deepEqual(withoutBox.hosted.log, withBox.hosted.log);
  assert.deepEqual(withoutBox.hosted.highlights, {}, "no box, no rows — and nothing else changes");
  assert.ok(Object.keys(withBox.hosted.highlights).length > 0);
});

test("4. old accounts read empty; corrupt rows are dropped, never thrown on; plan on/off keeps the rows", () => {
  const { star, cards } = squad();
  const acc = accountOf(cards);
  assert.deepEqual(hosted.hostedState(acc).highlights, {}, "no field yet reads as empty");
  const valid = { gameId: "hosted:1:1", opp: "CHI|1996", won: true, played: true, min: 30, type: "steady", facts: [{ k: "pts", v: 12 }], secondary: [] };
  acc.hosted = {
    highlights: {
      [star.id]: [valid, null, 42, { gameId: "bad", type: "mvp_forever", min: 30, facts: [] },
        { gameId: "prose", type: "steady", min: 30, facts: [{ k: "note", v: "great" }] },
        { gameId: "dnp-with-min", type: "dnp", min: 12, facts: [] }],
      ghost: [{ gameId: "x", type: "nope", min: 1, facts: [] }],
      junk: "not rows",
    },
  };
  assert.deepEqual(hosted.hostedState(acc).highlights, { [star.id]: [valid] }, "corrupt rows and empty keys dropped on read");
  start(acc);
  settle(acc, T0 + 2 * DAY, boxedGame(cards));
  const ids = acc.hosted.highlights[star.id].map((h) => h.gameId);
  assert.ok(!ids.some((id) => ["bad", "prose", "dnp-with-min"].includes(id)), "the settle cleans as it appends");
  assert.equal(acc.hosted.highlights.ghost, undefined);
  // Turning the plan off and back on keeps the history, like the log and workload.
  const kept = structuredClone(acc.hosted.highlights);
  hosted.clearHostedPlan(acc, { save: noSave });
  assert.deepEqual(acc.hosted.highlights, kept, "plan off keeps the rows");
  hosted.setHostedPlan(acc, { playerId: star.id, attr: "pass" }, { now: T0 + 5 * DAY, save: noSave });
  assert.deepEqual(acc.hosted.highlights, kept, "plan back on does not drop or resurrect anything");
});

test("5. if the account is switched away while settling, no rows are written either", async () => {
  const { cards } = squad();
  const mine = accountOf(cards);
  start(mine);
  const other = { ...accountOf(cards), id: "someone-else" };
  let calls = 0;
  const out = await hosted.settleHostedAsync(() => (calls++ === 0 ? mine : other), {
    now: T0 + 4 * DAY, playGame: boxedGame(cards), pool: [CURRY, DUNCAN], save: noSave,
  });
  assert.deepEqual(out.days, []);
  assert.deepEqual(mine.hosted.highlights, {}, "the abort covers highlights: nothing written");
  assert.equal(hosted.hostedState(mine).settledDay, hosted.dayOf(T0), "still owed: the next visit settles it");
});

test("6. reader: hosted section beside My Team and gold, opponent labelled per language, honest empty state", () => {
  const { star, cards } = squad();
  const acc = accountOf(cards);
  start(acc);
  settle(acc, T0 + 2 * DAY, boxedGame(cards));
  const rows = acc.hosted.highlights[star.id];
  const account = { playerIds: [CURRY.id], cardMods: {}, gacha: { souls: {} } };
  const model = buildPlayerDetailModel({ card: CURRY, ovr: 95, account, highlights: [{ source: "hosted", rows }] });
  const zh = cardTabHtml(model, "zh");
  const en = cardTabHtml(model, "en");
  assert.match(zh, /最近五场（托管联赛）/);
  assert.match(zh, /对 1996 公牛/, "the stored key is labelled in Chinese");
  assert.match(en, /Last five games \(Hosted League\)/);
  assert.match(en, /vs 1996 Bulls/, "and in English — no raw CHI|1996");
  assert.doesNotMatch(en.split('data-source="hosted"')[1], /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/, "no Chinese in the English hosted section");
  assert.match(en, /40 pts · 10\/18 FG <small>/, "facts before the type name");
  // all three modes have rows: three labelled sections, none overwriting another
  const all = buildPlayerDetailModel({
    card: CURRY, ovr: 95, account,
    highlights: [{ source: "myteam", rows }, { source: "gold", rows }, { source: "hosted", rows }],
  });
  const allHtml = cardTabHtml(all, "zh");
  assert.match(allHtml, /最近五场（我的赛季）/);
  assert.match(allHtml, /最近五场（金币晋级赛）/);
  assert.match(allHtml, /最近五场（托管联赛）/);
  assert.equal((allHtml.match(/data-testid="pd-highlights"/g) || []).length, 3);
  // a mode with no rows gets no section; no rows anywhere is the honest empty state
  const empty = cardTabHtml(buildPlayerDetailModel({ card: CURRY, ovr: 95, account, highlights: [{ source: "hosted", rows: null }] }), "en");
  assert.match(empty, /No last-five record yet/);
  assert.equal((empty.match(/data-testid="highlight"/g) || []).length, 0);
});

test("7. end to end with the real game: a settled day leaves every squad member five clean rows", () => {
  const POOL = ROWS.filter((r) => [1996, 2001, 2008, 2014, 2022].includes(r.season) && r.gp >= 20).map(seasonToCard);
  const ids = POOL.filter((c) => c.team === "LAL" && c.season === 2001).sort((a, b) => overall(b) - overall(a)).slice(0, 10).map((c) => c.id);
  const acc = { id: "acc-hl-real", playerIds: ids, cardMods: {}, gold: 0 };
  hosted.setHostedPlan(acc, { playerId: ids[0], attr: "three" }, { now: T0, save: noSave });
  const game = play.createHostedPlayGame(acc, { pool: POOL });
  const one = game({ seed: 12345 });
  assert.equal(one.box.length, 10, "the box is the whole squad, bench included");
  assert.deepEqual(one.box.map((b) => b.id).sort(), [...ids].sort());
  assert.ok(one.box.every((b) => b.stats && Number.isFinite(b.stats.min)), "every squad member has a line in a real game");
  const r = hosted.settleHosted(acc, { now: T0 + 2 * DAY, playGame: game, pool: POOL, save: noSave });
  assert.equal(r.days.length, 1);
  const hl = acc.hosted.highlights;
  assert.deepEqual(Object.keys(hl).sort(), [...ids].sort(), "rows for the squad only, never the opponent");
  const day = hosted.dayOf(T0) + 1;
  for (const id of ids) {
    assert.equal(hl[id].length, 5);
    assert.deepEqual(hl[id].map((h) => h.gameId), [16, 17, 18, 19, 20].map((i) => `hosted:${day}:${i}`));
    assert.deepEqual(cleanHighlights(hl[id]), hl[id], "stored rows are already clean");
    // 240 since slice 12: a main story carrying two richer figures (here scoring_hot + a 9-streak
    // + signature) measures 226 bytes with hosted ids; the fact cap itself is still five.
    for (const row of hl[id]) assert.ok(JSON.stringify(row).length <= 240, `row stays small (${JSON.stringify(row).length} bytes)`);
  }
  assert.ok(POOL.every((c) => !("highlights" in c)), "no pool/base card was written");
});
