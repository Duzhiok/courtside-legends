// Hosted league, B212 slice 1: the coach report shows what the squad actually did (pace, the offence it ran, the doubles it sent), from the engine's own counts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { seasonToCard, overall } = await import("../js/data/players.js");
const play = await import("../js/data/hostedPlay.js");
const hosted = await import("../js/data/hostedLeague.js");
const view = await import("../js/ui/hostedView.js");

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const POOL = ROWS.filter((r) => [1996, 2001, 2008, 2014, 2022].includes(r.season) && r.gp >= 20).map(seasonToCard);
const IDS = POOL.filter((c) => c.team === "LAL" && c.season === 2001).sort((a, b) => overall(b) - overall(a)).slice(0, 10).map((c) => c.id);
const account = (extra = {}) => ({ id: "acc-style", playerIds: IDS, cardMods: {}, gold: 0, ...extra });
const DAY = 86400000;
const T0 = Date.UTC(2026, 10, 23, 12, 0);
const noSave = () => {};
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

test("a hosted game reports what the squad did, and different coaches leave visibly different counts on the same squad", () => {
  const styleOf = (coachId) => play.createHostedPlayGame(account({ coachId }), { pool: POOL })({ seed: 5 }).style;
  const dominant = (st) => Object.entries(st.tactics).sort((a, b) => b[1] - a[1])[0][0];
  const none = styleOf(undefined), thibs = styleOf("thibs-2011-chi"), dantonio = styleOf("dantonio-2018-hou");
  for (const st of [none, thibs, dantonio]) {
    assert.ok(st.poss > 70 && st.poss < 140, `a believable pace (${st.poss})`);
    assert.equal(sum(st.tactics), st.poss, "every possession ran exactly one tactic");
    assert.ok(st.doubles >= 0 && st.doubles <= st.poss);
  }
  assert.deepEqual(Object.keys(none.tactics), ["balanced"], "no coach: the default offence all night");
  assert.deepEqual(Object.keys(thibs.tactics), ["grind"], "Thibodeau: his grind-it-out offence all night");
  // a Shaq-and-Kobe squad is not one a spacing system fits: D'Antoni's coach-managed offence follows the lineup (A5's fit gates), and the report says so
  assert.ok(dantonio.doubles > 0, "his managed defence sent doubles, and they are the squad's own (the CPU side never sends any in this game)");
  assert.equal(dominant(dantonio), "iso_heavy");
  assert.ok(Object.keys(dantonio.tactics).length >= 2, "and switched during the game");
});

test("the day row adds the games' counts up, the log keeps them, and a game without them adds nothing", () => {
  const acc = account();
  hosted.setHostedPlan(acc, { playerId: null, attr: null }, { now: T0, save: noSave });
  const playGame = () => ({ won: true, style: { poss: 100, tactics: { pace_space: 60, iso_heavy: 40 }, doubles: 2 } });
  const settled = hosted.settleHosted(acc, { now: T0 + 2 * DAY, playGame, pool: POOL, save: noSave });
  const n = hosted.DAILY_GAMES;
  assert.deepEqual(settled.days[0].sty, { g: n, poss: 100 * n, dbl: 2 * n, tac: { pace_space: 60 * n, iso_heavy: 40 * n } });
  assert.deepEqual(acc.hosted.log[0].sty, settled.days[0].sty, "the saved log carries it too");

  const old = account({ id: "acc-old" });
  hosted.setHostedPlan(old, { playerId: null, attr: null }, { now: T0, save: noSave });
  const settledOld = hosted.settleHosted(old, { now: T0 + 2 * DAY, playGame: () => ({ won: true }), pool: POOL, save: noSave });
  assert.equal(settledOld.days[0].sty, undefined, "an older playGame: no style recorded, none invented");
});

test("the summary is per game over the days that have it, the most-used tactic first, and old days are left out", () => {
  const days = [
    { day: 1, games: 2, sty: { g: 2, poss: 200, dbl: 3, tac: { pace_space: 150, iso_heavy: 50 } } },
    { day: 2, games: 2, sty: { g: 2, poss: 190, dbl: 5, tac: { pace_space: 90, iso_heavy: 100 } } },
    { day: 0, games: 20, wins: 10 }, // saved before style was counted
  ];
  const s = hosted.styleSummary(days);
  assert.equal(s.games, 4);
  assert.equal(s.pace, 97.5);
  assert.equal(s.doubles, 2);
  assert.deepEqual(s.tactics.map((t) => t.id), ["pace_space", "iso_heavy"]);
  assert.ok(Math.abs(s.tactics[0].share - 240 / 390) < 1e-9);
  assert.equal(hosted.styleSummary([{ games: 20 }]).games, 0);
  assert.deepEqual(hosted.styleSummary(undefined).tactics, []);
});

test("the report line names the pace, the main offence and the doubles in the player's language, leaves out a one-off tactic and a handful of doubles, and says nothing without data", () => {
  const days = [{ day: 1, games: 4, sty: { g: 4, poss: 400, dbl: 10, tac: { pace_space: 250, iso_heavy: 110, balanced: 40 } } }];
  const zh = view.styleLineHtml(days, { lang: "zh" });
  assert.match(zh, /^节奏 100 回合\/场 · 主要进攻：.+ 63%、.+ 28% · 包夹 2\.5 次\/场$/);
  const habit = view.styleLineHtml([{ day: 1, games: 4, sty: { g: 4, poss: 400, dbl: 0, tac: { pace_space: 360, iso_heavy: 40 } } }], { lang: "zh" });
  assert.match(habit, /主要进攻：[^、]+ 90%/);
  assert.doesNotMatch(habit, /、|10%/, "a tactic under 15% of the possessions is not a habit, and is left out");
  const en = view.styleLineHtml(days, { lang: "en" });
  assert.match(en, /^pace 100 possessions a game · main offence: .+ 63%, .+ 28% · 2\.5 doubles a game$/);
  const quiet = view.styleLineHtml([{ day: 1, games: 4, sty: { g: 4, poss: 400, dbl: 1, tac: { balanced: 400 } } }], { lang: "en" });
  assert.doesNotMatch(quiet, /doubles/, "a quarter of a double a game is not worth a sentence");
  assert.equal(view.styleLineHtml([{ games: 20 }], { lang: "zh" }), "");
  const report = view.hostedReportHtml({ days: days.map((d) => ({ ...d, wins: 3, gold: 0, xp: 0, paid: 0 })), gold: 0, xp: 0, gained: 0 }, null, { pool: POOL, lang: "en", coach: null });
  assert.match(report, /data-hosted-style/);
});
