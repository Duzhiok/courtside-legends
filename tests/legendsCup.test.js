// Tournament T4: the Legends Cup (one player, a real historical team, the cup core, GameSim for every game).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";
import { PLAYERS, seasonToCard } from "../js/data/players.js";
import { realGame } from "./helpers/realGame.js";
import {
  POOL, SIZES, defOf, teamLabel, seasonLabel, teamOf, starsOf, newLegendsCup, pendingMatch, applyGame, statusOf, finished, championId,
  outRoundName, resultsByRound, exportLegendsCup, restoreLegendsCup, restoreAnyCup, isLegends, roundsFor,
} from "../js/modes/legendsCup.js";
import { newCup, exportCup } from "../js/modes/tournamentFlow.js";
import { pickerHtml, hubHtml } from "../js/ui/legendsCupView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
for (const year of new Set(POOL.map((d) => d.year))) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
}

const USER = "1996-CHI";
const win = (m, youWin) => ({ score: { home: m.youSide === "home" === youWin ? 100 : 90, away: m.youSide === "home" === youWin ? 90 : 100 } });
const exp = (t) => JSON.parse(JSON.stringify(exportLegendsCup(t)));

test("the pool is the 22 teams of the Gold ladder, each with a name in both languages", () => {
  assert.equal(POOL.length, 22);
  assert.equal(new Set(POOL.map((d) => d.id)).size, 22);
  assert.equal(POOL.filter((d) => d.champion).length, 7);
  for (const d of POOL) {
    assert.ok(teamLabel(d, "zh").includes(d.name), d.id);
    assert.ok(!/[一-鿿]/.test(teamLabel(d, "en")), `${d.id} has an untranslated English label: ${teamLabel(d, "en")}`);
  }
  assert.equal(seasonLabel(1996), "1995–96");
  assert.equal(seasonLabel(2001), "2000–01");
});

test("every pool team builds into a playable roster with its own year's stars", () => {
  for (const d of POOL) {
    const team = teamOf(d.id);
    assert.ok(team.players.length >= 8, `${d.id}: ${team.players.length} players`);
    assert.ok(team.coach?.id, `${d.id} has a coach`);
  }
  assert.equal(starsOf(USER).length, 3);
  assert.equal(teamOf(USER, "en").name, "1995–96 Bulls");
  assert.equal(teamOf(USER, "zh").name, "1995–96 公牛");
});

test("the field: you + (size-1) distinct other teams, only you are human, same seed = same cup", () => {
  for (const size of SIZES) {
    const t = newLegendsCup({ userId: USER, size, seed: "f1" });
    const ids = t.cup.entrants.map((e) => e.id);
    assert.equal(ids.length, size);
    assert.equal(new Set(ids).size, size);
    assert.ok(ids.includes(USER));
    assert.deepEqual(t.cup.entrants.filter((e) => e.kind === "human").map((e) => e.id), [USER]);
    assert.equal(roundsFor(size), t.cup.rounds.length);
  }
  const a = newLegendsCup({ userId: USER, size: 8, seed: "same" });
  const b = newLegendsCup({ userId: USER, size: 8, seed: "same" });
  assert.deepEqual(exp(a), exp(b), "the draw and every CPU game follow the seed");
  assert.notDeepEqual(a.cup.entrants.map((e) => e.id).sort(), newLegendsCup({ userId: USER, size: 8, seed: "other-9" }).cup.entrants.map((e) => e.id).sort());
  assert.throws(() => newLegendsCup({ userId: "nope", size: 8, seed: "x" }), /unknown team/);
  assert.throws(() => newLegendsCup({ userId: USER, size: 6, seed: "x" }), /unsupported size/);
});

test("at the start the engine has played every game that is not yours; your game is next", () => {
  const t = newLegendsCup({ userId: USER, size: 8, seed: "start" });
  const m = pendingMatch(t);
  assert.equal(m.round, 1);
  assert.ok([m.homeId, m.awayId].includes(USER) && [m.homeId, m.awayId].includes(m.oppId));
  assert.equal(statusOf(t), "playing");
  const round1 = t.cup.rounds[0];
  assert.equal(round1.filter((g) => g.winner).length, round1.length - 1, "3 of the 4 quarter-finals are already played");
  assert.equal(finished(t), false);
});

test("winning every game: one game per round, then you are the champion", () => {
  for (const size of [4, 16]) {
    let t = newLegendsCup({ userId: USER, size, seed: `champ-${size}` });
    let games = 0;
    for (let m = pendingMatch(t); m; m = pendingMatch(t)) {
      const r = applyGame(t, m.id, win(m, true));
      assert.equal(r.settled, true);
      // the same finished game never counts twice
      const again = applyGame(r.t, m.id, win(m, false));
      assert.equal(again.settled, false);
      assert.deepEqual(exp(again.t), exp(r.t));
      t = r.t;
      games += 1;
    }
    assert.equal(games, roundsFor(size));
    assert.equal(finished(t), true);
    assert.equal(statusOf(t), "champion");
    assert.equal(championId(t), USER);
  }
});

test("losing the first game: you are out, the engine plays the rest at once and the champion is known", () => {
  let t = newLegendsCup({ userId: USER, size: 8, seed: "out" });
  const m = pendingMatch(t);
  t = applyGame(t, m.id, win(m, false)).t;
  assert.equal(statusOf(t), "out");
  assert.equal(finished(t), true);
  assert.equal(pendingMatch(t), null);
  assert.ok(championId(t) && championId(t) !== USER);
  assert.equal(outRoundName(t, "en"), "Quarter-final");
  assert.equal(resultsByRound(t).reduce((n, r) => n + r.games.length, 0), 7, "every game of an 8-team cup has a result");
  assert.ok(resultsByRound(t).flatMap((r) => r.games).some((g) => g.yours));
});

test("a real GameSim game decides your match", () => {
  let t = newLegendsCup({ userId: USER, size: 4, seed: "real" });
  const m = pendingMatch(t);
  const snap = realGame(teamOf(m.homeId), teamOf(m.awayId), m.youSide);
  const r = applyGame(t, m.id, snap);
  assert.equal(r.settled, true);
  const youWon = snap.score[m.youSide] > snap.score[m.youSide === "home" ? "away" : "home"];
  assert.equal(statusOf(r.t) === "out", !youWon);
});

test("save: a cup restores exactly (mid-cup and finished); damaged or foreign saves are refused", () => {
  const t = newLegendsCup({ userId: USER, size: 8, seed: "save" });
  const mid = applyGame(t, pendingMatch(t).id, win(pendingMatch(t), true)).t;
  for (const cup of [t, mid]) {
    const back = restoreAnyCup(exp(cup));
    assert.ok(back && isLegends(back));
    assert.deepEqual(exp(back), exp(cup));
    assert.deepEqual(pendingMatch(back), pendingMatch(cup));
  }
  const bad = (f) => { const raw = exp(t); f(raw); return restoreLegendsCup(raw); };
  assert.equal(restoreLegendsCup(null), null);
  assert.equal(restoreLegendsCup({}), null);
  assert.equal(bad((r) => { r.v = 2; }), null);
  assert.equal(bad((r) => { r.userId = "1900-XXX"; }), null);
  assert.equal(bad((r) => { r.userId = t.cup.entrants.find((e) => e.id !== USER).id; }), null, "the human must be the user");
  assert.equal(bad((r) => { r.cup.entrants[1].id = "1900-XXX"; }), null);
  assert.equal(bad((r) => { r.kind = "other"; }), null);
  // the multi-player cup still restores through the same door
  const multi = restoreAnyCup(JSON.parse(JSON.stringify(exportCup(newCup(3, "m")))));
  assert.ok(multi && !isLegends(multi) && multi.v === 2);
  assert.equal(restoreAnyCup({ v: 1, players: [] }), null, "an old-format cup is not guessed at");
});

test("views: picker and cup page in both languages; the other results are folded", () => {
  for (const lang of ["zh", "en"]) {
    const p = pickerHtml({ teamId: USER, size: 8 }, lang);
    assert.equal((p.match(/data-lc-team=/g) || []).length, 22);
    assert.equal((p.match(/data-lc-size=/g) || []).length, 3);
    assert.equal((p.match(/aria-checked="true"/g) || []).length, 2, "one team and one size are selected");
    assert.ok(p.includes("data-lc-start"));
    assert.ok(p.includes("BO1"));
    if (lang === "en") assert.ok(!/[一-鿿]/.test(p), "no Chinese left in the English picker");
  }
  let t = newLegendsCup({ userId: USER, size: 8, seed: "view" });
  const ctx = (c) => ({ m: pendingMatch(c), status: statusOf(c), finished: finished(c), champId: championId(c), outRound: outRoundName(c, "en") });
  const hub = hubHtml(t, ctx(t), "en");
  assert.ok(hub.includes("Your next game") && hub.includes("VS") && hub.includes("data-lc-play"));
  assert.ok(hub.includes(teamLabel(defOf(USER), "en")) && hub.includes(teamLabel(defOf(pendingMatch(t).oppId), "en")));
  assert.ok(/<details class="lc-others">/.test(hub) && !/<details[^>]* open/.test(hub), "results are collapsed by default");
  assert.ok(!/[一-鿿]/.test(hub.replace(/<span class="tiny">[^<]*<\/span>/g, "")), "no Chinese in the English page (player names aside)");
  t = applyGame(t, pendingMatch(t).id, win(pendingMatch(t), false)).t;
  const out = hubHtml(t, ctx(t), "en");
  assert.ok(out.includes("Knocked out in the Quarter-final") && out.includes("data-lc-quit") && !out.includes("data-lc-play"));
  assert.ok(hubHtml(t, ctx(t), "zh").includes("止步于"));
});
