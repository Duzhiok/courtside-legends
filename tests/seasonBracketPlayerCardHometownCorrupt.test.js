// B444: corrupt-input guards for seasonBracket + playerCard + hometownView.
// Valid input must render byte-identically; corrupt input falls back to the
// existing empty/TBD/plain shapes and never fabricates a series, card or legend.
import test from "node:test";
import assert from "node:assert/strict";
import { seasonBracketData } from "../js/ui/seasonBracket.js";
import { careerPhaseLabelL, playerCardFaceHtml, playerCardHtml, rarityFrameClass, rarityLabel } from "../js/ui/playerCard.js";
import { hometownHtml } from "../js/ui/hometownView.js";

const series = (over = {}) => ({ id: "r1-0", conf: "east", round: 1, high: { id: "E1", name: "East 1" }, low: { id: "E8", name: "East 8" }, winsHigh: 4, winsLow: 1, done: true, winnerId: "E1", ...over });
const bracketState = (history, over = {}) => ({
  phase: "playoffs", userTeamId: "E1", teams: { E1: { name: "East 1" } },
  playoffs: { history, east: { round: 2, series: [] }, west: { round: 1, series: [] }, finals: null },
  ...over,
});

test("anchor: valid bracket, card and hometown empty state render as before", () => {
  const data = seasonBracketData(bracketState([series()]), "zh");
  assert.equal(data.rounds[0].games[0].score, "4-1");
  assert.equal(data.rounds[0].games[0].winner, "E1");
  assert.equal(data.names.E1, "East 1");
  assert.deepEqual(data.steps[0], { name: "首轮", state: "won", score: "4-1" });
  const card = playerCardHtml({ bref: "jordami01", name: "Michael Jordan", season: 1996, team: "CHI", teamLabel: "Chicago Bulls", pos: "SG", hiddenTier: "hof" }, { ovr: 97, lang: "en", tag: "button", attrs: 'type="button"', selected: true });
  assert.match(card, /^<button class="player-card card-v2 rarity-legend legend-season selected"/);
  assert.match(card, /1996 · Chicago Bulls · SG/);
  assert.match(hometownHtml({ identity: {}, state: null }), /还没有填写出生地/);
});

test("seasonBracket: non-record state/playoffs and throwing getters give the empty skeleton, never throw", () => {
  for (const st of [null, undefined, "x", 42, {}, { playoffs: "x" }, { playoffs: { history: "abc", east: { series: "xy" }, west: null, finals: "f" } }]) {
    const data = seasonBracketData(st);
    assert.equal(data.rounds.length, 4);
    assert.ok(data.rounds.every((r) => r.games.every((g) => g.a === null && g.winner === null && g.score === null && g.yours === false)));
    assert.deepEqual(data.steps, []);
    assert.deepEqual(data.names, {});
  }
  assert.doesNotThrow(() => seasonBracketData({ get playoffs() { throw new Error("x"); } }));
  assert.doesNotThrow(() => seasonBracketData(bracketState([null, "x", { get conf() { throw new Error("x"); } }])));
});

test("seasonBracket: coerced wins/winner/done/bye never fabricate a score, winner or result", () => {
  const data = seasonBracketData(bracketState([
    series({ winsHigh: 4, winsLow: "1", winnerId: 123, done: "false", high: { id: "E1", bye: "false" } }),
  ]));
  const game = data.rounds[0].games[0];
  assert.equal(game.score, null, "string wins are not a played score");
  assert.equal(game.winner, null);
  assert.equal(data.steps[0].state, "next", '"false" done is not a finished series');
  assert.doesNotMatch(data.steps[0].score, /NaN|undefined/);
  const frac = seasonBracketData(bracketState([series({ winsHigh: 4.5, winsLow: -1 })]));
  assert.equal(frac.rounds[0].games[0].score, null, "fractional/negative wins are not a score");
});

test("seasonBracket: prototype team ids do not pollute names; corrupt rounds/conf are dropped, scans capped", () => {
  const data = seasonBracketData(bracketState([
    series({ high: { id: "__proto__", name: { polluted: 1 } }, low: { id: "constructor", name: 123 } }),
    series({ id: "r1-1", round: 99 }),
    series({ id: "r1-2", conf: "north" }),
  ]));
  assert.equal(Object.getPrototypeOf(data.names), Object.prototype);
  assert.equal({}.polluted, undefined);
  assert.equal(data.names.constructor, "constructor", "non-string name falls back to the id, not a prototype value");
  assert.equal(data.rounds[0].games[1].a, null, "round 99 is not placed");
  assert.doesNotThrow(() => seasonBracketData(bracketState(Array(5000).fill(series()))));
});

test("playerCard: badge/phase helpers only accept real strings and own keys", () => {
  assert.equal(rarityFrameClass({ cls: 'x" onclick="evil' }), "");
  assert.equal(rarityFrameClass({ cls: 123 }), "");
  assert.equal(rarityFrameClass({ get cls() { throw new Error("x"); } }), "");
  assert.equal(rarityLabel({ label: 123, labelEn: { toString: () => "L" } }, "en"), "");
  assert.equal(careerPhaseLabelL("constructor", "en"), "constructor");
  assert.equal(careerPhaseLabelL(123, "zh"), "");
  assert.equal(careerPhaseLabelL({ toString: () => "巅峰期" }, "en"), "");
});

test("playerCard: corrupt player/opts/ovr render a plain card, never coerced text or a fabricated tier", () => {
  assert.doesNotThrow(() => playerCardFaceHtml(null, null));
  assert.doesNotThrow(() => playerCardHtml(null, { ovr: 90 }));
  assert.doesNotThrow(() => playerCardHtml({ get breakthroughSkill() { throw new Error("x"); } }, { ovr: 90 }));
  const html = playerCardFaceHtml(
    { name: 123, season: { toString: () => "2024" }, teamLabel: ["LAL"], pos: true, twilight: "false" },
    { ovr: "100" },
  );
  assert.doesNotMatch(html, />123<|2024|LAL|>true<|生涯末期|满值|<strong>100<\/strong>/);
  assert.match(playerCardFaceHtml({ name: "A" }, { ovr: Infinity }), /<strong><\/strong>/);
});

test("playerCard: tag whitelist and real-true flags only", () => {
  const html = playerCardHtml(
    { name: "A", breakthroughSkill: "false" },
    { ovr: 90, tag: 'div onclick="x', selected: "false", viewOnly: 1, extra: 123, attrs: 456 },
  );
  assert.match(html, /^<div class="player-card card-v2 rarity-super">/);
  assert.doesNotMatch(html, /onclick|breakthrough-card|selected|view-only|card-foot|456/);
});

test("hometownView: corrupt opts/identity/names give the empty state, never throw or print coerced text", () => {
  assert.doesNotThrow(() => hometownHtml(null));
  assert.doesNotThrow(() => hometownHtml({ get identity() { throw new Error("x"); } }));
  assert.match(hometownHtml({ identity: "Chicago", state: {} }), /还没有填写出生地/);
  const idol = hometownHtml({ identity: {}, state: { idolBref: "constructor" }, names: {} });
  assert.doesNotMatch(idol, /function Object|native code/, "prototype names lookup must not print the constructor");
  assert.match(idol, /童年偶像 · constructor/);
  assert.doesNotThrow(() => hometownHtml({ identity: {}, state: { idolBref: "jordami01" }, names: { get jordami01() { throw new Error("x"); } } }));
  const coerced = hometownHtml({ identity: { identityPlaces: { birthplace: { toString: () => "Chicago" } } }, state: {} });
  assert.match(coerced, /还没有填写出生地/, "a toString place is not a filled birthplace");
});

test("hometownView: challengeAvailable only on real true; corrupt injected tables fall back empty", () => {
  const base = { identity: { identityPlaces: { representedCity: "Chicago" } }, state: {} };
  assert.doesNotMatch(hometownHtml({ ...base, challengeAvailable: "false" }), /play-hometown-challenge/);
  assert.doesNotThrow(() => hometownHtml({ ...base, records: "x", locations: 123 }));
  assert.doesNotThrow(() => hometownHtml({
    identity: { identityPlaces: { birthplace: "Chicago" } }, state: {},
    records: [null, { bref: 123, relation: "constructor", place: "Chicago" }],
    locations: [{ name: "Chicago", level: "city" }],
  }));
});
