// B435: corrupt-input review of js/ui/reborn/labView.js + js/ui/timeTravel/format.js + js/ui/careerResultCopy.js.
// Valid input stays byte-identical; corrupt input falls back to each module's existing
// empty/default shape and never fabricates text, labels, numbers, or state.
import test from "node:test";
import assert from "node:assert/strict";
import { experimentRowHtml, labClick, labCopyClick, labCopyMessage, labHtml, optionTableHtml } from "../js/ui/reborn/labView.js";
import { clampPct, effectChipsHtml, gaugeTone, magnitudeTier, readableInk } from "../js/ui/timeTravel/format.js";
import { advanceCopy, anotherGameCopy, championCopy, eliminatedCopy, seriesGameCopy } from "../js/ui/careerResultCopy.js";

const labels = {
  finalsSeriesLabel: (series, lang) => `SERIES ${series.wins}-${series.losses}${lang ? ` (${lang})` : ""}`,
  careerRoundLabel: (round) => `ROUND ${round}`,
};
const evil = { toString: () => "<img src=x onerror=alert(1)>" };
const thrower = (key) => Object.defineProperty({}, key, { get() { throw new Error("boom"); } });

test("anchor: valid input renders exactly as before", () => {
  assert.match(experimentRowHtml({ name: "surge", on: true, games: 3, lang: "en" }), /data-on="1".*Star Surge meter.*3 games played with it on.*aria-pressed="true">On</);
  const counts = { games: 2, "h.asks": 4, "a.asks": 1, "h.offered.pass": 5, "h.taken.pass": 2, "exp.surge.games": 3 };
  assert.match(optionTableHtml({ counts, lang: "en" }), /data-option="pass"><td>Play on<\/td><td>5<\/td><td>2<\/td><td>40%<\/td>/);
  assert.match(labHtml({ reborn: { playtest: { counts } }, lang: "en", on: new Set(["surge"]), open: true }), /<details class="reborn-lab" data-testid="lab" open>.*2 games booked.*5 asks/s);
  assert.equal(clampPct("80"), 80, "pinned Number-coercion semantics (clampDedupe)");
  assert.equal(gaugeTone(80), "good");
  assert.equal(gaugeTone(80, false), "bad");
  assert.equal(readableInk("#ffffff"), "#0b1610");
  assert.equal(magnitudeTier(-8), 3);
  assert.match(effectChipsHtml({ trust: 8 }, "en"), /Trust sharply up/);
  const champ = championCopy({ tierId: "gold", nextTier: "playoff15", tier: { nextLabel: "季后赛挑战", nextLabelEn: "Playoff Challenge" }, reward: 600, gold: 1600, injLine: "全员健康。", challengeNote: "", wasFinals: false, series: null, lang: "zh" }, labels);
  assert.match(champ.summary, /可继续季后赛挑战/);
  assert.equal(champ.continueLabel, "季后赛挑战");
  assert.equal(seriesGameCopy({ youWin: true, series: { wins: 2, losses: 1 }, gameNo: 4, reward: 100, gold: 900, injLine: "" }, labels).continueLabel, "备战总决赛 G4（先进市场）");
});

test("labView: corrupt experiment rows render nothing instead of throwing or fabricating state", () => {
  assert.equal(experimentRowHtml(null), "");
  assert.equal(experimentRowHtml({ name: "nope", on: true, games: 1 }), "", "unknown experiment");
  assert.equal(experimentRowHtml({ name: "constructor", on: true, games: 1 }), "", "prototype key is not an experiment");
  assert.equal(experimentRowHtml({ name: "__proto__" }), "");
  const off = experimentRowHtml({ name: "surge", on: "false", games: "5" });
  assert.match(off, /data-on="0"/, '"false" does not switch it on');
  assert.match(off, /还没开着打过/, "string games do not fabricate a played count");
  const inj = experimentRowHtml({ name: "surge", on: true, games: evil });
  assert.equal(inj.includes("<img"), false, "games object cannot inject HTML");
  assert.match(experimentRowHtml({ name: "surge", on: true, games: Infinity }), /还没开着打过/);
});

test("labView: corrupt counts degrade to the empty table, never fabricated offered/taken/rate", () => {
  for (const counts of [null, "x", 42, [1, 2]]) assert.match(optionTableHtml({ counts }), /data-testid="lab-empty"/);
  assert.match(optionTableHtml(null), /data-testid="lab-empty"/);
  const strung = optionTableHtml({ counts: { "h.offered.pass": "5", "h.taken.pass": "2" } });
  assert.equal(strung.includes("50"), false, 'string counts do not concatenate into "50"');
  assert.match(strung, /data-testid="lab-empty"/);
  const proto = optionTableHtml({ counts: { "h.offered.constructor": 3, "h.taken.constructor": 1 }, lang: "en" });
  assert.match(proto, /<td>constructor<\/td><td>3<\/td><td>1<\/td><td>33%<\/td>/, "prototype option id shows as itself, not undefined");
  const neg = optionTableHtml({ counts: { "h.offered.pass": -5, "h.taken.pass": Infinity } });
  assert.match(neg, /data-testid="lab-empty"/, "negative/Infinity counts are dropped");
  assert.match(optionTableHtml({ counts: { "h.offered.pass": 5 }, limit: -1 }), /data-option="pass"/, "corrupt limit falls back to the default");
});

test("labView: labHtml isolates corrupt on/open/reborn and never fabricates totals", () => {
  const html = labHtml({ reborn: { playtest: { counts: { games: "9", "h.asks": evil, "a.asks": Infinity } } }, on: ["surge"], open: "false" });
  assert.equal(html.includes(" open>"), false, '"false" does not open the panel');
  assert.match(html, /\(0 场记录\)/, "string games total does not fabricate");
  assert.match(html, /\(0 次提问\)/);
  assert.equal(html.includes("<img"), false);
  assert.match(labHtml({ reborn: thrower("playtest"), on: null }), /data-testid="lab"/, "throwing getter / null on set still render the panel");
  assert.match(labHtml(null), /data-testid="lab"/);
  assert.match(labHtml({ on: { has() { throw new Error("boom"); } } }), /data-testid="lab"/, "a non-Set on falls back to all-off");
});

test("labView: click helpers and copy message only trust real shapes", () => {
  assert.equal(labCopyMessage("false"), "复制失败：请长按下面文字框全选复制。");
  assert.equal(labCopyMessage(true, "en"), "Copied.");
  assert.equal(labCopyClick(null), false);
  assert.equal(labCopyClick({ target: { closest() { throw new Error("boom"); } } }), false);
  assert.equal(labCopyClick(thrower("target")), false);
  assert.equal(labClick(null), null);
  assert.equal(labClick({ target: { closest: () => ({ dataset: { labToggle: "nope" }, getAttribute: () => "false" }) } }), null, "unknown experiment toggle is ignored");
  assert.equal(labClick({ target: { closest: () => ({ dataset: thrower("labToggle"), getAttribute: () => "false" }) } }), null);
  assert.deepEqual(
    labClick({ target: { closest: () => ({ dataset: { labToggle: "surge" }, getAttribute: () => "true" }) } }),
    { name: "surge", on: false },
  );
});

test("format: corrupt values fall back to existing defaults, no fabricated tones/tiers/chips", () => {
  assert.equal(clampPct(Symbol("x")), 0, "Symbol does not throw");
  assert.equal(clampPct({ valueOf() { throw new Error("boom"); } }), 0);
  assert.equal(clampPct(50, NaN, undefined), 50, "corrupt bounds fall back to 0-100");
  assert.equal(gaugeTone(80, "false"), "good", '"false" does not flip the gauge');
  assert.equal(readableInk(evil), "#ffffff");
  assert.equal(readableInk(Symbol("x")), "#ffffff");
  assert.equal(magnitudeTier("6"), 0, "string size does not fabricate a tier");
  assert.equal(magnitudeTier(Infinity), 0);
  assert.equal(magnitudeTier(true), 0);
  assert.equal(effectChipsHtml({ trust: "8" }), "", "string effect renders no chip");
  assert.equal(effectChipsHtml({ trust: Infinity }), "");
  assert.equal(effectChipsHtml("trust"), "");
  assert.match(effectChipsHtml({ ...thrower("trust"), mediaPressure: 5 }, "en"), /Pressure/, "one throwing meter does not kill the rest");
  assert.match(effectChipsHtml({ mediaPressure: "x", pressure: -6 }, "en"), /Pressure sharply down/, "legacy alt key still counts when the primary is corrupt");
});

test("careerResultCopy: corrupt fields fall back, never fabricated wins/losses/money", () => {
  const champ = championCopy(
    { tierId: "gold", nextTier: true, tier: null, reward: "600", gold: Infinity, injLine: evil, challengeNote: null, wasFinals: "false", series: { wins: 4, losses: 2 }, lang: "zh" },
    labels,
  );
  assert.equal(champ.title, "总冠军！");
  assert.match(champ.summary, /挑战预算 \+¤0（预算余额 ¤0）。$/);
  assert.equal(champ.summary.includes("SERIES"), false, '"false" wasFinals does not prefix a Finals series');
  assert.equal(champ.continueLabel, "捧杯回主页");
  assert.equal(championCopy(null, null).title, "总冠军！", "null input/deps still produce the default copy");
  const elim = eliminatedCopy({ wasFinals: "false", losses: "2", series: null, round: 3, kind: "半决赛", injLine: "" }, labels);
  assert.equal(elim.title, "淘汰出局", 'string losses "2" does not fabricate a two-loss exit');
  assert.match(elim.summary, /^ROUND 3 · 半决赛失利后出局（负场 0）/);
  const sg = seriesGameCopy({ youWin: "false", series: { wins: "2", losses: "1" }, gameNo: evil, reward: NaN, gold: "900", injLine: null }, labels);
  assert.equal(sg.title, "总决赛 G 惜败", '"false" youWin is not a win; corrupt gameNo prints nothing');
  assert.equal(sg.continueLabel, "备战总决赛 G1（先进市场）", "string wins/losses do not concatenate into a game number");
  const ag = anotherGameCopy({ youWin: 1, kind: null, reward: "100", nextKind: undefined, nextOppName: 42, losses: "1", injLine: undefined });
  assert.equal(ag.title, "失利 · 还有机会");
  assert.match(ag.summary, /进入 下一场 争取晋级。负场 0\/2/);
  assert.equal(ag.continueLabel, "备战下一场");
  const adv = advanceCopy({ youWin: true, kind: "小组赛", reward: 100, gold: 900, nextLabel: evil, losses: 1, injLine: "", stageSize: "2" });
  assert.equal(adv.summary.includes("<img"), false);
  assert.equal(adv.continueLabel, "备战下一轮", 'string stageSize "2" is not the Finals');
  const noDeps = eliminatedCopy({ wasFinals: true, losses: 1, series: { wins: 1, losses: 4 }, round: 5, kind: "总决赛", injLine: "" }, { finalsSeriesLabel: () => { throw new Error("boom"); } });
  assert.match(noDeps.summary, /^系列赛失利出局/, "throwing label dep degrades to no prefix");
});
