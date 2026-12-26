// B385: corrupt-input guards for js/reborn/reputation.js +
// js/reborn/reputationPoints.js. Corrupt saves/readouts must fall back to
// the existing default/empty/no-record shapes — never fabricate a role,
// honour, rival, level, legacy tier or title count, and never throw.
// Valid inputs stay byte-identical (anchor test first).
import test from "node:test";
import assert from "node:assert/strict";
import { reputationLine, reputationReadout } from "../js/reborn/reputation.js";
import { rpLine, rpReadout } from "../js/reborn/reputationPoints.js";

const base = (extra = {}) => ({
  player: { coachTrust: 25, seasonYear: 1997, seasonLog: [] },
  timeline: { events: [] },
  ...extra,
});
const NO_RECORD_LINE = "殿堂积分读数：账号等级：无记录 · 教练生涯：无记录 · 金币挑战赛夺冠：无记录 · Reborn 生涯终结：无记录";

test("anchor: valid reputation + RP inputs are unchanged", () => {
  const reborn = base({
    player: { coachTrust: 25, seasonYear: 1997, seasonLog: [{ year: 1997, game: 1, gameId: "g1", min: 20, pts: 12, reb: 3, ast: 2, stl: 1, blk: 0, started: true, won: true, opp: "LAL" }] },
    honors: [{ type: "champion", year: 2024, teamId: "LAL" }],
    rivalries: { version: 1, watch: {}, rivals: [{ name: "宿敌甲", nameEn: "Rival A", since: { year: 1997 }, games: [{ year: 1997, won: true }, { year: 1997, won: false }] }] },
  });
  const r = reputationReadout(reborn);
  assert.equal(r.role, "garbage");
  assert.deepEqual(r.championships, [{ year: 2024, teamId: "LAL" }]);
  assert.deepEqual(r.totals, { games: 1, pts: 12, reb: 3, ast: 2, stl: 1, blk: 0 });
  assert.deepEqual(r.rivals, [{ name: "宿敌甲", nameEn: "Rival A", meetings: 2, wins: 1, losses: 1 }]);
  assert.equal(reputationLine(reborn, "zh"), "声望：垃圾时间 · 总冠军 ×1（2024） · 生涯 1 场 12 分 · 宿敌宿敌甲（1胜1负）");
  const rp = rpReadout({
    level: { level: 50, title: "名人堂候选", titleEn: "Hall of Fame Candidate" },
    account: { rebornLegends: [{ id: "a" }] },
    archive: [{ kind: "career", outcome: "champion" }, { kind: "career", outcome: "eliminated" }],
    coach: { reputation: 100, stints: [{ seasons: 30, wins: 574, losses: 246, championships: 7, startYear: 1995, teamId: "CHI" }] },
  });
  assert.deepEqual(rp.level, { level: 50, title: "名人堂候选", titleEn: "Hall of Fame Candidate" });
  assert.deepEqual(rp.coachLegacy, { score: 144, tier: "hall-of-fame" });
  assert.equal(rp.goldTitles, 1);
  assert.equal(rp.rebornEnds, 1);
  assert.equal(rpLine(rp, "zh"), "殿堂积分读数：Lv.50 名人堂候选 · 教练生涯：名人堂级教头 · 金币挑战赛夺冠 ×1 · Reborn 生涯终结 ×1");
});

test("reputation: array reborn/player/honour/log entries fabricate nothing", () => {
  const arr = [];
  arr.player = { coachTrust: 99, seasonYear: 1997, seasonLog: [] };
  arr.honors = [{ type: "champion", year: 2024, teamId: "LAL" }];
  assert.equal(reputationReadout(arr).role, "garbage");
  assert.deepEqual(reputationReadout(arr).championships, []);
  const p = [];
  p.coachTrust = 99; p.seasonYear = 1997; p.seasonLog = [];
  assert.equal(reputationReadout(base({ player: p })).role, "garbage");
  const h = [];
  h.type = "champion"; h.year = 2024; h.teamId = "LAL";
  assert.deepEqual(reputationReadout(base({ honors: [h] })).championships, []);
  const e = [];
  e.min = 20; e.pts = 99;
  const r = reputationReadout(base({ player: { coachTrust: 25, seasonYear: 1997, seasonLog: [e] } }));
  assert.deepEqual(r.totals, { games: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 });
  assert.deepEqual(r.firsts, []);
});

test("reputation: corrupt honour years read as no year, never a fabricated one", () => {
  for (const year of [2024.5, -5, 0, "2024", Infinity, NaN, true]) {
    const reborn = base({ honors: [{ type: "champion", year, teamId: "LAL" }] });
    assert.deepEqual(reputationReadout(reborn).championships, [{ year: null, teamId: "LAL" }], `year=${String(year)}`);
    assert.equal(reputationLine(reborn, "zh"), "声望：垃圾时间 · 总冠军 ×1", `year=${String(year)}`);
  }
  assert.deepEqual(
    reputationReadout(base({ honors: [{ type: "finalist", year: 2024, teamId: "" }] })).finalsLosses,
    [{ year: 2024, teamId: null }],
  );
});

test("reputation: corrupt season-log entries never throw or fabricate totals/firsts", () => {
  const log = [
    null, "x", 42,
    { year: { toString: () => "1997" }, game: "1", opp: 123, min: "20", pts: 10, started: "yes", won: 1, po: "x" },
    { year: 1997, game: 2, min: 20, pts: -50, reb: Infinity, ast: NaN, stl: true, blk: "3" },
  ];
  const reborn = base({ player: { coachTrust: 25, seasonYear: 1997, seasonLog: log } });
  const r = reputationReadout(reborn);
  // The real integer pts:10 survives (totals sum the whole log); only the
  // corrupt fields (string min/flags, negative/Infinity/NaN/boolean stats) drop.
  assert.deepEqual(r.totals, { games: 1, pts: 10, reb: 0, ast: 0, stl: 0, blk: 0 });
  assert.ok(r.firsts.every((m) => m.year == null || Number.isInteger(m.year)));
  assert.ok(!r.firsts.some((m) => m.id === "first-start" || m.id === "first-win" || m.id === "first-playoff-game"));
  assert.equal(reputationLine(reborn, "zh"), "声望：垃圾时间 · 生涯 1 场 10 分");
  // Corrupt playoffs shape must not throw through milestonesFor.
  assert.doesNotThrow(() => reputationReadout(base({
    player: { coachTrust: 25, seasonYear: 1997, seasonLog: [{ year: 1997, game: 1, min: 20, pts: 10 }] },
    playoffs: { series: "abc", userId: "LAL" },
  })));
});

test("reputation: corrupt rivals never throw or fabricate a rival line", () => {
  const reborn = base({
    rivalries: {
      version: 1, watch: {},
      rivals: [
        null, "x", 42,
        { name: 123, nameEn: {}, since: { year: 1997 }, games: [{ year: 1997, won: true }] },
        { name: "宿敌乙", nameEn: "Rival B", since: { year: 1997 }, games: [{ year: 1997, won: "yes" }, { year: 1997, won: 1 }, null, { year: 1997, won: true }] },
      ],
    },
  });
  const r = reputationReadout(reborn);
  assert.deepEqual(r.rivals, [{ name: "宿敌乙", nameEn: "Rival B", meetings: 1, wins: 1, losses: 0 }]);
  assert.equal(reputationLine(reborn, "zh"), "声望：垃圾时间 · 宿敌宿敌乙（1胜0负）");
});

test("rpReadout: non-record input/level/coach/account fabricate nothing, never throw", () => {
  for (const input of [null, "x", 42, true]) {
    assert.deepEqual(rpReadout(input), { level: null, coachLegacy: null, goldTitles: null, rebornEnds: null });
  }
  const arr = [];
  arr.level = { level: 50, title: "T" };
  assert.equal(rpReadout(arr).level, null);
  const lvl = [];
  lvl.level = 50; lvl.title = "T";
  assert.equal(rpReadout({ level: lvl }).level, null);
  const coach = [];
  coach.reputation = 100;
  coach.stints = [{ seasons: 30, wins: 574, losses: 246, championships: 7 }];
  assert.equal(rpReadout({ coach }).coachLegacy, null);
  const account = [];
  account.rebornLegends = [{ id: "a" }];
  assert.equal(rpReadout({ account }).rebornEnds, null);
  const entry = [];
  entry.kind = "career"; entry.outcome = "champion";
  assert.equal(rpReadout({ archive: [entry] }).goldTitles, 0, "array archive entry is a finished run on record, not a title");
});

test("rpReadout: corrupt level/title/coach numbers fabricate no level or legacy", () => {
  for (const level of [2.5, -3, 0, "50", Infinity, NaN, true]) {
    assert.equal(rpReadout({ level: { level, title: "T" } }).level, null, `level=${String(level)}`);
  }
  assert.deepEqual(
    rpReadout({ level: { level: 5, title: { toString: () => "Fake" }, titleEn: 123 } }).level,
    { level: 5, title: null, titleEn: null },
  );
  // String stint/reputation numbers must not coerce into a hall-of-fame legacy.
  assert.equal(rpReadout({ coach: { reputation: "100", stints: [{ seasons: "30", wins: "574", losses: "246", championships: "7" }] } }).coachLegacy, null);
  assert.equal(rpReadout({ coach: { reputation: NaN, stints: [{ seasons: 10, wins: NaN, losses: 0, championships: 0 }] } }).coachLegacy?.score, 5);
  assert.equal(rpReadout({ coach: { reputation: Infinity, stints: [{ seasons: Infinity, wins: 10, losses: 0, championships: 0 }] } }).coachLegacy, null);
});

test("rpLine: corrupt readout fields read as no record, never fabricated counts/tiers", () => {
  for (const r of [
    null, "x", 42,
    { level: { level: "50", title: "T" }, coachLegacy: null, goldTitles: null, rebornEnds: null },
    { level: { level: { toString: () => "99" }, title: { toString: () => "Fake" } }, coachLegacy: null, goldTitles: null, rebornEnds: null },
    { level: "x", coachLegacy: "y", goldTitles: null, rebornEnds: null },
    { level: null, coachLegacy: { score: 10, tier: "__proto__" }, goldTitles: null, rebornEnds: null },
    { level: null, coachLegacy: { score: 10, tier: { toString: () => "FakeTier" } }, goldTitles: null, rebornEnds: null },
    { level: null, coachLegacy: null, goldTitles: "5", rebornEnds: Infinity },
    { level: null, coachLegacy: null, goldTitles: -2, rebornEnds: 2.5 },
    { level: null, coachLegacy: null, goldTitles: NaN, rebornEnds: true },
  ]) {
    assert.equal(rpLine(r, "zh"), NO_RECORD_LINE, JSON.stringify(r));
  }
  const arr = [];
  arr.goldTitles = 7;
  assert.equal(rpLine(arr, "zh"), NO_RECORD_LINE);
  // A real zero is still an honest zero.
  assert.match(rpLine({ level: null, coachLegacy: null, goldTitles: 0, rebornEnds: 0 }, "zh"), /金币挑战赛夺冠 ×0 · Reborn 生涯终结 ×0/);
});
