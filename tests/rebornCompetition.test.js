/**
 * B160 C3: the rotation picture. A read-only view of real facts (who plays his position on the real roster, what his own log says of the
 * last games, what trust.js already owns). It decides nothing: his role is still the one thing trust sets, so each test also holds the
 * line that nothing here moves it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MAX_RIVALS, MIN_RECENT, MIN_RIVAL_MPG, RECENT_GAMES, SLIP_NEAR,
  competitionNotes, competitionSummary, competitionView, recentOf, rivalsFor,
} from "../js/reborn/competition.js";
import { ROLE_MINUTES, roleForTrust, tierFloor } from "../js/reborn/trust.js";
import { competitionHtml } from "../js/ui/reborn/competitionView.js";
import { shiftFor } from "../js/reborn/competition.js";
import { createRebornState } from "../js/reborn/identity.js";
import { rosterRows } from "../js/reborn/rosters.js";
import { buildSeason, playGame } from "../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;

// Real rows carry overall through the card: give a synthetic one enough to rate.
const row = (id, pos, mpg, gp = 70) => ({ id, name: `N-${id}`, pos, mpg, gp, season: 1997, team: "CHH", bref: id, fg: 0.45, tp: 0.35, ft: 0.75, ppg: 10, rpg: 4, apg: 2, spg: 1, bpg: 0.5, tpg: 1.5, fga: 9, tpa: 2 });
const TEAM = [row("a", "SF", 33), row("b", "SF", 25), row("c", "SG", 31), row("d", "PF", 28), row("e", "C", 30), row("f", "PG", 29), row("g", "SF", 6), row("h", "SF", 14)];

test("1. rivals are the men he really competes with: his position or a neighbour, real minutes, not himself, same position first", () => {
  const r = rivalsFor(TEAM, { id: "me", pos: "SF" });
  assert.deepEqual(r.map((x) => x.id), ["a", "b", "h"], "the SFs by minutes (a 33, b 25, h 14), capped at three");
  assert.ok(r.every((x) => x.same), "three same-position men fill the list; neighbours only when there is room");
  const wide = rivalsFor([row("a", "SF", 33), row("c", "SG", 31), row("d", "PF", 28), row("e", "C", 30)], { id: "me", pos: "SF" });
  assert.deepEqual(wide.map((x) => [x.id, x.same]), [["a", true], ["c", false], ["d", false]], "a neighbour (SG, PF) after the same position, by minutes; a C is two away and out");
  assert.ok(!rivalsFor(TEAM, { id: "a", pos: "SF" }).some((x) => x.id === "a"), "never himself");
  assert.ok(!rivalsFor(TEAM, { id: "me", pos: "SF" }).some((x) => x.id === "g"), `under ${MIN_RIVAL_MPG} minutes a game is not a rival`);
  assert.ok(!rivalsFor(TEAM, { id: "me", pos: "PG" }).some((x) => ["e", "d"].includes(x.id)), "a PG does not compete with a C");
  assert.deepEqual(rivalsFor([row("a", "SF", 33), row("g", "SF", 6), row("z", "SF", MIN_RIVAL_MPG - 0.1), row("y", "SF", MIN_RIVAL_MPG)], { id: "me", pos: "SF" }).map((x) => x.id), ["a", "y"], "a man under the bar is out even when the list has room");
  assert.equal(MAX_RIVALS, 3);
  assert.deepEqual(rivalsFor(null, { id: "me", pos: "SF" }), []);
  assert.deepEqual(rivalsFor(TEAM, { id: "me", pos: "G" }), [], "a position label the data does not use matches nobody");
});

test("2. recent form is his own log for THIS season: the last five, with what the old log never kept left unknown, not zero", () => {
  const g = (n, extra = {}) => ({ year: 1997, game: n, min: 10 + n, ...extra });
  const log = [{ year: 1996, game: 80, min: 40, gs: 30, trust: 90, tgt: 30 }, ...[1, 2, 3, 4, 5, 6, 7].map((n) => g(n, { gs: n, trust: 30 + n, tgt: 10 }))];
  const r = recentOf(log, 1997);
  assert.equal(r.games, RECENT_GAMES);
  assert.deepEqual(r.minutes, [13, 14, 15, 16, 17], "games 3-7 of this season; last year's game is not in it");
  assert.equal(r.avgMin, 15);
  assert.equal(r.avgTarget, 10);
  assert.equal(r.avgGs, 5, "mean of 3..7");
  assert.equal(r.trustChange, 37 - 32, "trust after game 7 minus trust after game 2 (the game before the window)");
  const old = recentOf([1, 2, 3, 4, 5].map((n) => g(n)), 1997);
  assert.equal(old.avgGs, null, "an old log has no line: unknown, not 0");
  assert.equal(old.avgTarget, null);
  assert.equal(old.trustChange, null);
  assert.equal(old.avgMin, 13, "minutes it always had");
  assert.equal(recentOf([g(1, { trust: 40 }), g(2, { trust: 42 })], 1997).trustChange, null, "no game before the window to compare with");
  const mixed = recentOf([1, 2, 3, 4, 5].map((n) => g(n, n === 5 ? {} : { tgt: 10 })), 1997);
  assert.equal(mixed.avgTarget, null, "one game without a target: do not average the rest as if they were all");
  assert.equal(recentOf([g(1, { gs: 5 }), g(2, { gs: 6 })], 1997).avgGs, null, `fewer than ${MIN_RECENT} lines is no trend`);
  const newYear = recentOf([1, 2, 3].map((n) => ({ year: 1996, game: n, min: 20, gs: 5, trust: 50 })).concat([1, 2].map((n) => ({ year: 1997, game: n, min: 8, gs: 3, trust: 40 }))), 1997);
  assert.equal(newYear.games, 2, "two games into a new season is two games, not last year's five");
  assert.equal(newYear.trustChange, null, "and nothing of last year's trust to compare with");
  assert.equal(recentOf([], 1997).games, 0);
  assert.equal(recentOf(undefined, 1997).avgMin, null);
});

const mk = (trust, log = []) => ({ player: { coachTrust: trust, seasonLog: log } });
const card = { id: "me", pos: "SF", ovr: 70 };

test("3. the view reads role, target and next step from trust.js, and warns of a drop only when he is near the floor AND falling", () => {
  const v = competitionView({ reborn: mk(31), rows: TEAM, year: 1997, card });
  assert.equal(v.role, roleForTrust(31));
  assert.equal(v.target, ROLE_MINUTES[v.role]);
  assert.equal(v.trust, 31);
  const log = (end, start) => [1, 2, 3, 4, 5, 6].map((n) => ({ year: 1997, game: n, min: 8, trust: n === 6 ? end : start }));
  assert.equal(tierFloor("bench"), 30);
  assert.equal(tierFloor("dnp"), 0, "DNP has no floor");
  assert.ok(competitionView({ reborn: mk(32, log(32, 36)), rows: TEAM, year: 1997, card }).slip, "2 above the bench floor and down 4: warned");
  assert.equal(competitionView({ reborn: mk(32, log(32, 28)), rows: TEAM, year: 1997, card }).slip, null, "near the floor but rising: no warning");
  assert.equal(competitionView({ reborn: mk(31 + SLIP_NEAR + 5, log(42, 46)), rows: TEAM, year: 1997, card }).slip, null, "falling but far above the floor: no warning");
  assert.equal(competitionView({ reborn: mk(4, log(4, 8)), rows: TEAM, year: 1997, card }).slip, null, "DNP is already at the bottom: nothing to drop through, however low and falling");
  assert.equal(competitionView({ reborn: mk(32), rows: TEAM, year: 1997, card }).slip, null, "no log: not guessed");
});

test("4. the coach's notes: one line per fact it can back, none invented, and always that no spot is permanent", () => {
  const log = [1, 2, 3, 4, 5, 6].map((n) => ({ year: 1997, game: n, min: 6 + n, gs: n === 6 ? 2 : 3, trust: n === 6 ? 32 : 36, tgt: 10 }));
  const v = competitionView({ reborn: mk(32, log), rows: TEAM, year: 1997, card });
  const zh = competitionNotes(v, "zh");
  assert.ok(!zh.some((n) => /\d+\/100|下一档/.test(n)), "his trust, role and next step are the page header's job, not repeated in the panel");
  assert.ok(!competitionNotes(v, "en").some((n) => /\d+\/100|next step/i.test(n)));
  const rival = v.rivals[0];
  const gap = v.you.ovr - rival.ovr;
  assert.ok(zh.includes(`你这个位置上最常上场的是 N-a（SF，OVR ${rival.ovr}，场均 33 分钟）；你的 OVR ${v.you.ovr}，${gap > 0 ? `高 ${gap}` : gap < 0 ? `低 ${-gap}` : "和他相同"}。`), zh[2]);
  assert.ok(Number.isFinite(rival.ovr) && Number.isFinite(v.you.ovr), "real ratings, not NaN");
  assert.ok(zh.some((n) => /近 5 场你上场 8、9、10、11、12 分钟，平均 10（那几场的目标平均 10）/.test(n)));
  assert.ok(zh.some((n) => /这几场平均表现 2\.8，「轮换末端」的预期是 4：低了 1\.2；信任 -4/.test(n)));
  assert.ok(zh.some((n) => /提醒：信任离「轮换末端」的底线只剩 2/.test(n)));
  assert.match(zh.at(-1), /没有永久的位置/);
  const en = competitionNotes(v, "en").join(" ");
  assert.ok(!CJK.test(en), `English is English: ${en.match(CJK)}`);
  assert.match(en, /no spot is permanent/);
  const bare = competitionNotes(competitionView({ reborn: mk(80), rows: [], year: 1997, card }), "zh");
  assert.ok(bare.some((n) => /没有和你位置相近/.test(n)), "an empty roster says so, rather than inventing a rival");
  assert.ok(!bare.some((n) => /近 \d 场/.test(n)), "no log, no recent-minutes line");
  assert.ok(!bare.some((n) => /提醒/.test(n)));
  const oldLog = [1, 2, 3, 4, 5].map((n) => ({ year: 1997, game: n, min: 8 }));
  const oldNotes = competitionNotes(competitionView({ reborn: mk(32, oldLog), rows: TEAM, year: 1997, card }), "zh").join("|") + competitionNotes(competitionView({ reborn: mk(32, oldLog), rows: TEAM, year: 1997, card }), "en").join("|");
  assert.ok(/近 5 场你上场 8、8、8、8、8 分钟，平均 8。/.test(oldNotes), "the minutes an old log has are still told");
  assert.ok(!/平均表现|average line|null|NaN|undefined/.test(oldNotes), "no form line, and no 'null', from a log that kept no line");
  assert.match(competitionSummary(v, "zh"), /^轮换: 轮换末端 · 目标约 10 分钟 · 近 5 场平均 10 分钟$/);
  assert.equal(competitionSummary(competitionView({ reborn: mk(32), rows: TEAM, year: 1997, card }), "en"), "Rotation: End of bench · target about 10 min");
});

test("5. the view decides nothing: the run is untouched, and a stronger rival does not move his role", () => {
  const reborn = mk(32, [1, 2, 3].map((n) => ({ year: 1997, game: n, min: 5, trust: 32 })));
  const before = JSON.stringify(reborn);
  const weak = competitionView({ reborn, rows: TEAM, year: 1997, card });
  const stacked = competitionView({ reborn, rows: [...TEAM, row("star", "SF", 40)], year: 1997, card });
  assert.equal(JSON.stringify(reborn), before, "reading does not write");
  assert.equal(stacked.role, weak.role, "a superstar at his position changes the picture he sees, not the role trust gives him");
  assert.equal(stacked.target, weak.target);
  assert.equal(stacked.rivals[0].id, "star", "but he is shown");
});

test("6. the panel: closed to one line, the names escaped, and nothing without a run", () => {
  const evil = [row("x", "SF", 33)];
  evil[0].name = "Ray <img src=x onerror=alert(1)>";
  const reborn = { player: { ...mk(32).player, teamId: "CHH" } };
  const html = competitionHtml({ reborn, rows: evil, year: 1997, card: { ...card }, lang: "zh" });
  assert.ok(html.includes("Ray &lt;img src=x onerror=alert(1)&gt;"), "his name is on the page, escaped (not an empty roster passing by default)");
  assert.equal(competitionHtml({}), "");
  assert.equal(competitionHtml({ reborn: null, card }), "");
  assert.match(competitionHtml({ reborn: { ...mk(32), player: { ...mk(32).player, teamId: "CHH" } }, rows: [], year: 1997, card, lang: "en" }), /<details class="reborn-competition" data-testid="competition"><summary>Rotation: End of bench/);
  assert.ok(!/<details[^>]* open/.test(html), "closed until he opens it");
  assert.ok(!html.includes("<img src=x"), "a name from the data is escaped");
});

test("7. a real Reborn season writes what the coach saw into the log, and the view reads it back exactly", async () => {
  let reborn = createRebornState("c3-real-1", ROWS);
  const season = { ...buildSeason(reborn, ROWS), league: false };
  const reports = [];
  for (let i = 0; i < 7; i++) {
    const out = await playGame(reborn, season, ROWS, {});
    reborn = out.reborn;
    reports.push(out.report);
  }
  const log = reborn.player.seasonLog;
  assert.equal(log.length, 7);
  log.forEach((g, i) => {
    assert.equal(g.gs, reports[i].gameScore, `game ${i + 1}: the line the coach judged`);
    assert.equal(g.trust, reports[i].trustAfter, `game ${i + 1}: the trust it left`);
    assert.ok(Object.values(ROLE_MINUTES).includes(g.tgt), `game ${i + 1}: the minutes he was aiming for (${g.tgt})`);
  });
  const year = log[0].year;
  const r = recentOf(log, year);
  assert.equal(r.games, 5);
  assert.equal(r.trustChange, log[6].trust - log[1].trust);
  assert.equal(r.avgMin, Math.round((log.slice(2).reduce((a, g) => a + g.min, 0) / 5) * 10) / 10);
  assert.ok(Number.isFinite(r.avgGs));
  const mine = rosterRows(ROWS, reborn.player.teamId, year);
  assert.ok(mine.length > 5, "the hero's real roster is there to be read");
  const html = competitionHtml({ reborn, rows: ROWS, year, card: { ...mine[0], id: "nobody" }, lang: "en" });
  assert.match(html, /last 5 avg/);
});

test("8. the panel tells who is out tonight and where his minutes come from, from the same cards the game will use", () => {
  const out = new Set(["a"]);
  const r = rivalsFor(TEAM, { id: "me", pos: "SF" }, { out });
  assert.deepEqual(r.map((x) => [x.id, x.out]), [["a", true], ["b", false], ["h", false]], "an absent man is still listed, and marked");
  const cards = [{ id: "me", name: "Me", pos: "SF", targetMinutes: 30 }, { id: "b", name: "Bee", pos: "SF", targetMinutes: 30, stamina: 85 }, { id: "d", name: "Dee", pos: "PF", targetMinutes: 24, stamina: 85 }, { id: "c", name: "Cee", pos: "C", targetMinutes: 24, stamina: 85 }];
  const sh = shiftFor(cards, cards[0], 30);
  assert.ok(sh.delta > 0 && sh.moved > 0 && sh.top.length >= 1);
  assert.ok(sh.top.every((m) => m.id !== "c" && m.id !== "me"), "a C is two positions from a SF: it does not pay, and he does not pay himself");
  const v = competitionView({ reborn: mk(80), rows: TEAM, year: 1997, card, out, cards }); // a starter: his target is far above the roster's
  const zh = competitionNotes(v, "zh");
  assert.ok(zh.some((n) => /N-a.*今晚缺阵/.test(n)), "the most-used man is out: said");
  const low = competitionNotes(competitionView({ reborn: mk(32), rows: TEAM, year: 1997, card, out, cards }), "zh").join("|");
  assert.ok(!/分钟从你位置上|给了你位置上/.test(low), "a role below the roster's own minutes takes nothing from anyone, and hands nothing back: no claim");
  assert.ok(zh.some((n) => /分钟从你位置上今晚上场的队友那里出：Bee/.test(n)), zh.join(" | "));
  const en = competitionNotes(v, "en").join(" ");
  assert.match(en, /out tonight/);
  assert.match(en, /come out of the men at your position who are dressed tonight: Bee/);
  assert.ok(!CJK.test(en), "English is English");
  const none = competitionNotes(competitionView({ reborn: mk(32), rows: TEAM, year: 1997, card, cards: null }), "zh").join("|");
  assert.ok(!/分钟从你位置上/.test(none), "no cards, no claim about where minutes come from");
});
