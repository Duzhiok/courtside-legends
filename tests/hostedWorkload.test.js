// Hosted league, B210: the coach becomes visible (who played how long) and the squad carries its minutes from game to game (the league's own legs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { seasonToCard, overall } = await import("../js/data/players.js");
const play = await import("../js/data/hostedPlay.js");
const hosted = await import("../js/data/hostedLeague.js");
const { loadAt } = await import("../js/engine/workload.js");
const view = await import("../js/ui/hostedView.js");

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const POOL = ROWS.filter((r) => [1996, 2001, 2008, 2014, 2022].includes(r.season) && r.gp >= 20).map(seasonToCard);
const IDS = POOL.filter((c) => c.team === "LAL" && c.season === 2001).sort((a, b) => overall(b) - overall(a)).slice(0, 10).map((c) => c.id);
const account = (extra = {}) => ({ id: "acc-wl", playerIds: IDS, cardMods: {}, gold: 0, ...extra });
const DAY = 86400000;
const T0 = Date.UTC(2026, 10, 23, 12, 0);
const noSave = () => {};

test("a hosted game reports who played how long: only the squad, minutes add up to a game, points add up to the score", () => {
  const result = play.createHostedPlayGame(account(), { pool: POOL })({ seed: 11 });
  assert.ok(result.usage.length >= 8, "a real rotation, not a sketch");
  assert.ok(result.usage.every((u) => IDS.includes(u.id) && u.min > 0), "only men from the squad, only men who played");
  const minutes = result.usage.reduce((s, u) => s + u.min, 0);
  // the engine adds minutes per possession, so a regulation game lands within a few minutes of 240 (12 seeds: 237-243); an overtime would be 25 more
  assert.ok(Math.abs(minutes - 240) < 6, `five men for 48 minutes (${minutes})`);
  assert.equal(result.usage.reduce((s, u) => s + u.pts, 0), result.score.me, "the box score is the score");
});

test("tired legs are the league's own: a heavy load shortens the star's night, and the collection card is never touched", () => {
  const pool = POOL.map((c) => ({ ...c }));
  const squad = new Set(IDS);
  const playGame = play.createHostedPlayGame(account(), { pool });
  const star = IDS[0];
  // 32 nights, not 8: the load effect on minutes is real but small (measured 2026-12-18 over
  // 64 paired seeds: fresh plays ~0.44 min/night more, sd 2.81 — fouls and the rotation cap
  // dominate any single night). The old 8-seed sample read 2.1 min/night by luck and inverted
  // when adaptive coaching (B240) moved the trajectories (32.4 fresh vs 33.5 tired, CI
  // 50413804615). Over 32 seeds the same fixture reads 34.3 vs 33.9; assert the direction on
  // the larger sample rather than a per-night magnitude the engine does not promise.
  let fresh = 0, tired = 0;
  for (let seed = 1; seed <= 32; seed += 1) {
    fresh += playGame({ seed }).usage.find((u) => u.id === star)?.min ?? 0;
    tired += playGame({ seed, gameDay: 100, workload: { [star]: { load: 130, day: 100 } } }).usage.find((u) => u.id === star)?.min ?? 0;
  }
  assert.ok(tired < fresh, `the same man with 130 minutes of load plays less over 32 nights (${(fresh / 32).toFixed(1)} fresh vs ${(tired / 32).toFixed(1)})`);
  for (const c of pool) if (squad.has(c.id)) assert.equal(c.startFatigue, undefined, `${c.id}: legs live in the league state, not on the card`);
  assert.equal(JSON.stringify(pool), JSON.stringify(pool.map((c) => ({ ...c }))), "and no field of any card changed");
});

test("the squad's game days are one unbroken count at the league's average gap, a back-to-back and a day off alternating, across days", () => {
  const days = Array.from({ length: hosted.DAILY_GAMES * 3 }, (_, n) => hosted.hostedGameDay(5 + Math.floor(n / hosted.DAILY_GAMES), (n % hosted.DAILY_GAMES) + 1));
  const gaps = days.slice(1).map((d, i) => d - days[i]);
  assert.ok(gaps.every((g) => g === 1 || g === 2), "a back-to-back or a day off, never a longer gap inside a run of days");
  assert.ok(Math.abs(gaps.reduce((s, g) => s + g, 0) / gaps.length - hosted.HOSTED_GAME_GAP) < 0.02, "averaging the configured gap, across the day boundary too");
  assert.ok(loadAt({ load: 100, day: 0 }, 3 * hosted.DAILY_GAMES * hosted.HOSTED_GAME_GAP) < 0.5, "three days away: whatever he carried is gone");
});

test("settling hands the playGame the league's loads, carries each man's minutes forward, saves them on the hosted state and nowhere else", () => {
  const acc = account();
  hosted.setHostedPlan(acc, { playerId: null, attr: null }, { now: T0, save: noSave });
  const seen = [];
  const playGame = ({ workload, gameDay }) => { seen.push({ gameDay, load: workload.s?.load ?? 0 }); return { won: true, usage: [{ id: "s", min: 40, pts: 20 }] }; };
  const settled = hosted.settleHosted(acc, { now: T0 + 2 * DAY, playGame, pool: POOL, save: noSave });
  assert.deepEqual(settled.days[0].use, { s: [40 * hosted.DAILY_GAMES, 20 * hosted.DAILY_GAMES] }, "the day row carries what each man played and scored that day");
  assert.deepEqual(acc.hosted.log[0].use, settled.days[0].use, "and so does the saved log");
  assert.equal(seen.length, hosted.DAILY_GAMES);
  assert.equal(seen[0].load, 0, "the first game: fresh");
  assert.ok(seen[1].load > 0 && seen[5].load > seen[1].load, "and it builds");
  assert.ok(seen.slice(1).every((s, i) => s.gameDay > seen[i].gameDay), "game days only move forward");
  const saved = hosted.hostedState(acc).workload;
  assert.ok(saved.s.load > 40 && saved.s.day === seen.at(-1).gameDay, "saved: the last game day and what is left after it");
  assert.deepEqual(acc.cardMods, {}, "nothing on the cards");
  // the next visit starts from it
  const next = [];
  hosted.settleHosted(acc, { now: T0 + 3 * DAY, playGame: ({ workload }) => { next.push(workload.s?.load ?? 0); return { won: true }; }, pool: POOL, save: noSave });
  assert.ok(next[0] > 30, `the next day does not start fresh (${next[0]})`);
});

test("minutes are not owed after a long absence: loads below the keep line are dropped from the save, and a missing field reads as no load", () => {
  const acc = account();
  hosted.setHostedPlan(acc, {}, { now: T0, save: noSave });
  hosted.settleHosted(acc, { now: T0 + 2 * DAY, playGame: () => ({ won: true, usage: [{ id: "s", min: 40, pts: 1 }, { id: "t", min: 0.1, pts: 0 }] }), pool: POOL, save: noSave });
  assert.ok(acc.hosted.workload.s, "a loaded man is kept");
  assert.equal(acc.hosted.workload.t, undefined, "a man with a negligible load is not stored");
  assert.deepEqual(hosted.hostedState({ hosted: { plan: {}, settledDay: 1 } }).workload, {}, "an old save has no workload and reads as empty");
});

test("the same state and the same days settle to the same days and the same loads (a reload cannot change what happened)", () => {
  const mk = () => { const a = account(); hosted.setHostedPlan(a, {}, { now: T0, save: noSave }); return a; };
  const [a, b] = [mk(), mk()];
  const playGame = play.createHostedPlayGame(a, { pool: POOL });
  const ra = hosted.settleHosted(a, { now: T0 + 3 * DAY, playGame, pool: POOL, save: noSave });
  const rb = hosted.settleHosted(b, { now: T0 + 3 * DAY, playGame: play.createHostedPlayGame(b, { pool: POOL }), pool: POOL, save: noSave });
  assert.deepEqual(ra.days, rb.days);
  assert.deepEqual(a.hosted.workload, b.hosted.workload);
});

test("the coach shows in the log: minutes per game per day, summed as figures a player reads, and old days without usage are left out", () => {
  const days = [
    { day: 1, games: 2, use: { a: [76, 40], b: [44, 10] } },
    { day: 2, games: 2, use: { a: [80, 44], b: [40, 12] } },
    { day: 0, games: 20, wins: 10 }, // saved before usage existed
  ];
  const s = hosted.usageSummary(days);
  assert.equal(s.games, 4, "only the days that recorded usage count");
  assert.equal(s.rows[0].id, "a");
  assert.equal(s.rows[0].mpg, 39);
  assert.equal(s.rows[1].mpg, 21);
  assert.equal(s.deep, 2);
  assert.deepEqual(hosted.usageSummary([{ games: 20 }]).rows, []);
  const coach = { name: "汤姆·锡伯杜", nameEn: "Tom Thibodeau" };
  const pool = [{ id: "a", name: "Kobe" }];
  const zh = view.usageLineHtml(days, { pool, lang: "zh", coach });
  assert.match(zh, /汤姆·锡伯杜的用人/);
  assert.match(zh, /Kobe 39\.0/);
  assert.match(zh, /b 21\.0/, "a man not in the pool shows by his id rather than vanishing");
  assert.match(view.usageLineHtml(days, { pool, lang: "en", coach }), /Tom Thibodeau's rotation.*Kobe 39\.0/);
  assert.equal(view.usageLineHtml([{ games: 20 }], { pool, lang: "zh", coach }), "", "no usage recorded: no line");
  // the log's short form: the core man and the rotation size, without the coach's name or the top three
  assert.equal(view.usageShortHtml(days, { pool, lang: "zh" }), "核心 Kobe 39.0 分钟 · 2 人轮换");
  assert.equal(view.usageShortHtml(days, { pool, lang: "en" }), "Core Kobe 39.0 min · 2-man rotation");
  assert.equal(view.usageShortHtml([{ games: 20 }], { pool, lang: "zh" }), "");
  const acc = { id: "x", coachId: "thibs-2011-chi", hosted: { log: [{ day: 3, games: 2, wins: 1, paid: 0, gold: 0, xp: 0, use: days[0].use }] } };
  const log = view.hostedLogHtml(acc, { pool, lang: "zh" });
  assert.match(log, /核心 Kobe 38\.0 分钟/);
  assert.doesNotMatch(log, /锡伯杜|用人/, "a day's row does not repeat the coach introduction");
  assert.match(log, /本周奖励已领满，比赛战绩仍正常累计/, "a day with no paid games says the record still counts");
  const report = view.hostedReportHtml({ days: days.slice(0, 2).map((d) => ({ ...d, wins: 1, gold: 0, xp: 0, paid: 0 })), gold: 0, xp: 0, gained: 0 }, null, { pool, lang: "en", coach });
  assert.match(report, /data-hosted-usage/);
});
