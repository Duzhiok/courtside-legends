import test from "node:test";
import assert from "node:assert/strict";
import { contractsHtml } from "../js/ui/contractsHtml.js";

const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;
const stance = (over = {}) => ({ stays: true, early: false, markup: 1, years: 3, tags: [], reasons: [], ...over });
const entry = (over = {}) => ({ bref: "a", id: "a", name: "Ann <b>", overall: 71, age: 27, salary: 120, ask: 138, years: 3, focus: ["championship"], stance: stance(), ...over });
const board = (expiring, over = {}) => ({ year: 1996, games: 30, ready: true, needGames: 20, expiring, last: null, ...over });
const html = (b, lang = "en") => contractsHtml(b, { lang });
const state = (out, bref) => out.match(new RegExp(`data-contract-card="${bref}" data-contract-state="([a-z]+)"`))?.[1];

test("a career that does not play by the rule gets no panel at all", () => {
  assert.equal(contractsHtml(null, { lang: "en" }), "");
  assert.equal(contractsHtml(undefined, { lang: "zh" }), "");
});

test("a man who will stay: his state, the expected price and length, his character as an inference, and escaped names", () => {
  const en = html(board([entry()]));
  assert.equal(state(en, "a"), "stays");
  assert.match(en, /Willing to re-sign/);
  assert.match(en, /about <b class="nowrap">¤138 for 3 years<\/b>/);
  assert.match(en, /priced when the season ends/, "the number is an estimate and says so");
  assert.match(en, /Character \(game inference\)/);
  assert.doesNotMatch(en, /Ann <b>/, "the name is escaped");
  const zh = html(board([entry()]), "zh");
  assert.match(zh, /愿意续约/);
  assert.match(zh, /预计新合同约 <b class="nowrap">¤138 × 3 年<\/b>/);
  assert.match(zh, /合同本赛季到期/);
  assert.doesNotMatch(html(board([entry({ years: 1 })])), /for 1 years/, "one year is singular");
  assert.match(html(board([entry({ years: 1 })])), /for 1 year</);
});

test("price-moving characters are said in words with the real percentage: money-minded asks more, loyal gives a discount", () => {
  const out = html(board([
    entry({ bref: "m", stance: stance({ tags: ["financial"], markup: 1.15 }) }),
    entry({ bref: "l", stance: stance({ tags: ["loyal"], markup: 0.9 }) }),
  ]));
  assert.equal(state(out, "m"), "costly");
  assert.match(out, /asking about 15% more \(money-minded\)/);
  assert.equal(state(out, "l"), "cheap");
  assert.match(out, /about 10% off \(loyal\)/);
});

test("a man who will walk says why with the real numbers, and what you can do about each reason; no price is quoted for him", () => {
  const out = html(board([entry({
    stance: stance({ stays: false, reasons: [{ code: "broken", kind: "minutes" }, { code: "losing", w: 15, l: 40 }, { code: "benched", actual: 6.04, wanted: 22.35 }] }),
  })]));
  assert.equal(state(out, "a"), "leaves");
  assert.match(out, /Will not re-sign: he leaves for free agency/);
  assert.match(out, /You broke your promise to him \(playing time\)/);
  assert.match(out, /the team is <b class="nowrap">15-40<\/b> \(under \.450\)/);
  assert.match(out, /averages only <b class="nowrap">6\.0 min<\/b> \(men at his rank average about 22\)/);
  assert.match(out, /Keeping a later promise to him makes it good/);
  assert.match(out, /Lift the team back to \.450/);
  assert.match(out, /Play him more/);
  assert.doesNotMatch(out, /Expected new deal/);
  const zh = html(board([entry({ stance: stance({ stays: false, reasons: [{ code: "losing", w: 15, l: 40 }] }) })]), "zh");
  assert.match(zh, /15 胜 40 负<\/b>（胜率低于 45%）/);
  assert.match(zh, /你能做的：/);
});

test("the roster-minimum man is shown as staying reluctantly, at the higher price, with the reason he wanted to go", () => {
  const out = html(board([entry({ stance: stance({ tags: ["reluctant"], markup: 1.15, reasons: [{ code: "losing", w: 15, l: 40 }] }) })]));
  assert.equal(state(out, "a"), "reluctant");
  assert.match(out, /the roster is at its minimum, so he stays reluctantly \(asking about 15% more\)/);
  assert.match(out, /He is here to win titles/);
  assert.doesNotMatch(out, /What you can do/, "he stays, so no remedy is needed");
  assert.match(out, /Expected new deal/);
});

test("early in the season nobody is judged: the panel says so and shows no verdict or reasons", () => {
  const out = html(board([entry({ stance: stance({ early: true }) })], { ready: false, games: 5 }));
  assert.match(out, /The season is young \(attitudes only read after 20 games\)/);
  assert.equal(state(out, "a"), "early");
  assert.match(out, /Too early to tell/);
  assert.doesNotMatch(out, /Expected new deal|Will not re-sign|Willing to re-sign/);
});

test("nobody up: it says so; last offseason's deals are listed with price and the reasons of the men who left", () => {
  assert.match(html(board([])), /Nobody's contract ends this season/);
  const last = {
    year: 1995,
    notes: [
      { bref: "r", name: "Rae", outcome: "resigned", salary: 160, years: 2, tags: ["financial"], reasons: [] },
      { bref: "x", name: "Xan", outcome: "left", salary: 210, years: 0, tags: [], reasons: [{ code: "losing", w: 20, l: 50 }] },
    ],
  };
  const out = html(board([], { last }));
  assert.match(out, /Last offseason's deals \(1995\)/);
  assert.match(out, /Rae<\/strong>: re-signed at ¤160 for 2 years \(money-minded, asked more\)/);
  assert.match(out, /Xan<\/strong>: left for free agency \(he would have asked about ¤210\)/);
  assert.match(out, /the team is <b class="nowrap">20-50<\/b>/);
  assert.match(html(board([], { last }), "zh"), /上个休赛期的合同结果（1995）/);
});

test("the English panel never leaks Chinese or full-width punctuation, in any state", () => {
  const every = board([
    entry({ bref: "a" }),
    entry({ bref: "b", stance: stance({ tags: ["financial"], markup: 1.15 }) }),
    entry({ bref: "c", stance: stance({ tags: ["loyal"], markup: 0.9 }) }),
    entry({ bref: "d", stance: stance({ tags: ["reluctant"], markup: 1.15, reasons: [{ code: "benched", actual: 5, wanted: 20 }] }) }),
    entry({ bref: "e", stance: stance({ stays: false, reasons: [{ code: "broken", kind: "reinforce" }, { code: "losing", w: 1, l: 2 }, { code: "benched", actual: 1, wanted: 2 }] }) }),
    entry({ bref: "f", stance: stance({ early: true }) }),
  ], { last: { year: 1995, notes: [{ bref: "r", name: "Rae", outcome: "resigned", salary: 1, years: 1, tags: ["loyal"], reasons: [] }, { bref: "x", name: "Xan", outcome: "left", salary: 2, years: 0, tags: [], reasons: [{ code: "broken", kind: "minutes" }] }] } });
  assert.doesNotMatch(html(every), CJK);
  assert.doesNotMatch(html(board([]), "en"), CJK);
});

test("the long explanation is folded away by default, in a native details with a labelled summary, and still says there is no button that buys his answer", () => {
  const en = html(board([entry()]));
  assert.match(en, /<details class="folded-note"><summary class="tiny">How this is decided<\/summary>/);
  assert.doesNotMatch(en, /<details[^>]* open/, "closed until the player opens it");
  assert.match(en, /There is no button that buys his answer/);
  assert.match(html(board([entry()]), "zh"), /<summary class="tiny">这是怎么判断的<\/summary>/);
});

test("GM8: the club's name for keeping its word is said on the card and in last offseason's line, in both languages, with the real percentage", () => {
  const named = entry({ stance: stance({ markup: 0.97, tags: ["reputed"] }) });
  const last = { year: 1995, notes: [{ bref: "r", name: "Rae", outcome: "resigned", salary: 1, years: 1, tags: ["reputed"], reasons: [] }] };
  const en = html(board([named], { last }), "en");
  const zh = html(board([named], { last }), "zh");
  assert.match(en, /included: your club's name for keeping its word, about 3% off/);
  assert.match(en, /the club's name for keeping its word, discount/);
  assert.match(zh, /已含：你球队言出必行的名声，约 3% 的折扣/);
  assert.match(zh, /球队言出必行的名声，折扣/);
  assert.doesNotMatch(en + zh, /NaN|undefined|\[object/);
  assert.doesNotMatch(html(board([entry()]), "en"), /name for keeping its word/, "no tag, no line");
});

test("every price nudge of your word says it is already INCLUDED in the ask, so a 12% ask plus a 3% discount is never read as 'then 3% off'", () => {
  const wary = html(board([entry({ stance: stance({ markup: 1.1, tags: ["wary"] }) })]), "en");
  const trusting = html(board([entry({ stance: stance({ markup: 0.95, tags: ["trusting"] }) })]), "en");
  const named = html(board([entry({ stance: stance({ markup: 0.97, tags: ["reputed"] }) })]), "en");
  assert.match(wary, /included: he still holds your broken promises against you, about 10% more/);
  assert.match(trusting, /included: he trusts your word, about 5% off/);
  assert.match(named, /included: your club's name for keeping its word, about 3% off/);
  const zh = html(board([entry({ stance: stance({ markup: 1.1, tags: ["wary"] }) }), entry({ bref: "b", stance: stance({ markup: 0.95, tags: ["trusting"] }) })]), "zh");
  assert.match(zh, /已含：他还记着你的违约，约 \+10%/);
  assert.match(zh, /已含：信得过你，约 5% 的折扣/);
});

test("B459 slice 4: a man the hard cap does not allow says so first (even before the season has shown his mood), with the cap, and what the user can do", () => {
  const walking = entry({ bref: "p", stance: stance({ stays: false, early: true, tags: ["payroll"] }) });
  const en = html(board([walking], { hardCap: 3220 }));
  assert.equal(state(en, "p"), "payroll");
  assert.match(en, /past the hard cap \(¤3220\)/);
  assert.match(en, /clear payroll room by trading or waiving someone, and he stays/);
  assert.doesNotMatch(en, /Too early to tell/, "a fact about the payroll is not held back by a young season");
  assert.doesNotMatch(en, /Expected new deal/, "no price is quoted for a man who cannot be re-signed");
  const zh = html(board([walking], { hardCap: 3220 }), "zh");
  assert.match(zh, /超过硬工资帽（¤3220）/);
  assert.match(zh, /交易或裁人腾出工资空间/);
});

test("B459 slice 4: last offseason's line says the hard cap was why he left, in both languages", () => {
  const note = { bref: "p", name: "Pat", outcome: "left", salary: 150, years: 0, tags: ["payroll"], reasons: [] };
  assert.match(html(board([], { last: { year: 1995, notes: [note] } })), /Re-signing him would have passed the hard cap/);
  assert.match(html(board([], { last: { year: 1995, notes: [note] } }), "zh"), /续约会超过硬工资帽。/);
});
