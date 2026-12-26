// B439: corrupt-input review of js/ui/teamIntelligenceController.js +
// js/ui/timeTravel/introCard.js + js/ui/reborn/highlightView.js. Valid input
// stays byte-identical; corrupt input falls back to each module's existing
// empty/default shape and never fabricates a tactic, coach, choice, or line.
import test from "node:test";
import assert from "node:assert/strict";
import { realCards } from "./helpers/realGame.js";
import { createTeamIntelligence } from "../js/ui/teamIntelligenceController.js";
import { highlightLineHtml, highlightsHtml, teammateHighlightsHtml } from "../js/ui/reborn/highlightView.js";

const throwing = (key, rest = {}) => Object.defineProperty({ ...rest }, key, { enumerable: true, get() { throw new Error("boom"); } });
const trapArray = () => new Proxy([], { get() { throw new Error("trap"); } });
const pick = (b, y) => realCards(b).find((c) => c.season === y) || realCards(b).at(-1);
const FIVE = ["doncilu01", "hardati02", "dragigo01", "millspa01", "mutomdi01"].map((b) => pick(b, 2024));
const summary = () => ({ guest: false, starters: FIVE, bench: [], cards: FIVE, validation: { roster: FIVE }, draft: { rosterIds: FIVE.map((c) => c.id) } });
const account = () => ({ id: "a1", coachId: "overseas-hc-2020", coachIds: ["overseas-hc-2020"], tacticId: "balanced" });
const controller = (acct, over = {}) => createTeamIntelligence({ getLang: () => "en", getAccount: () => acct, saveLineup: () => ({ ok: true }), ...over });
const line = { opp: "Lakers", won: true, played: true, type: "steady", facts: [{ k: "pts", v: 18 }, { k: "fg", v: "7/12" }], secondary: ["glass"] };

test("anchor: valid controller, highlight line, and panels behave exactly as before", () => {
  const acct = account();
  const ctl = controller(acct);
  const html = ctl.html(summary());
  assert.match(html, /Team Intelligence/);
  assert.match(html, /Overseas Returnee Zhao/);
  assert.equal(ctl.onClick({ dataset: { act: "intel-tactic", tactic: "balanced" } }, summary()), true);
  assert.equal(ctl.onClick({ dataset: { act: "intel-set-tactic" } }, summary()), true);
  assert.equal(acct.tacticId, "balanced");
  assert.equal(ctl.onRoleChange({ dataset: { roleFor: FIVE[0].id }, value: "creator" }), true);
  assert.equal(highlightLineHtml(line, "en"),
    '<li data-testid="highlight" data-type="steady" data-played="1"><b>W</b> vs Lakers — 18 pts · 7/12 FG <small>Steady night · also: Glass work</small></li>');
  const reborn = { player: { seasonLog: [{ opp: "BOS", won: true, min: 20, pts: 9, reb: 3, ast: 1 }] } };
  assert.match(highlightsHtml({ reborn, card: FIVE[0], lang: "en" }), /Last five games · 1W 0L/);
  assert.match(teammateHighlightsHtml({ reborn: { player: { seasonLog: [{}] } }, lang: "en" }), /No teammate games recorded yet/);
});

test("teamIntelligenceController: corrupt summary/account/deps render the existing empty shape", () => {
  const ctl = controller(account());
  for (const bad of [null, undefined, 42, "x", []]) assert.equal(ctl.html(bad), "");
  assert.equal(ctl.html({ starters: "12345", validation: { roster: FIVE } }), "");
  assert.equal(ctl.html({ starters: FIVE }), "", "no validation record, no panel");
  assert.equal(ctl.html({ starters: FIVE, validation: { roster: "x" } }), "");
  assert.equal(ctl.html({ guest: "false", starters: FIVE, bench: [], cards: FIVE, validation: { roster: FIVE } }).includes("Team Intelligence"), true,
    "a string guest flag does not hide the panel");
  assert.equal(controller("string-acct").html(summary()), "");
  assert.equal(controller(null).html(summary()), "");
  assert.doesNotThrow(() => createTeamIntelligence(null).html(summary()));
  assert.equal(createTeamIntelligence(null).html(summary()), "");
  assert.doesNotThrow(() => controller(account(), { getLang: "en" }).html(summary()));
  assert.doesNotThrow(() => ctl.html(throwing("starters", { validation: { roster: FIVE } })));
  assert.equal(ctl.html({ starters: trapArray(), validation: { roster: FIVE } }), "");
});

test("teamIntelligenceController: corrupt clicks never write a tactic/coach or claim the click", () => {
  const acct = account();
  const ctl = controller(acct);
  for (const bad of [null, undefined, 42, {}, { dataset: null }, { dataset: { act: 42 } }, { dataset: { act: "other" } }, { dataset: { act: "intel-bogus" } }]) {
    assert.equal(ctl.onClick(bad, summary()), false, JSON.stringify(bad));
  }
  ctl.onClick({ dataset: { act: "intel-tactic", tactic: "<bogus>" } }, summary());
  ctl.onClick({ dataset: { act: "intel-set-tactic" } }, summary());
  assert.equal(acct.tacticId, "balanced", "a forged tactic id is never written");
  ctl.onClick({ dataset: { act: "intel-tactic", tactic: "constructor" } }, summary());
  ctl.onClick({ dataset: { act: "intel-set-tactic" } }, summary());
  assert.equal(acct.tacticId, "balanced", "a prototype key is not a tactic");
  acct.tacticId = "pack_paint";
  ctl.onClick({ dataset: { act: "intel-coach", coach: "nope" } }, summary());
  assert.equal(acct.coachId, "overseas-hc-2020");
  assert.equal(acct.tacticId, "pack_paint", "a bogus coach click rewrites nothing");
  assert.doesNotThrow(() => ctl.onClick({ dataset: { act: "intel-apply" } }, null));
  assert.doesNotThrow(() => ctl.onClick({ dataset: { act: "intel-apply" } }, { validation: {}, starters: "x", draft: null }));
  assert.equal(controller(acct, { saveLineup: () => null }).onClick({ dataset: { act: "intel-apply" } }, summary()), true);
});

test("teamIntelligenceController: corrupt role changes are ignored", () => {
  const ctl = controller(account());
  for (const bad of [null, undefined, {}, { dataset: null }, { dataset: {} }, { dataset: { roleFor: 42 }, value: "creator" },
    { dataset: { roleFor: FIVE[0].id }, value: { toString: () => "creator" } }, { dataset: { roleFor: "x".repeat(500) }, value: "creator" }]) {
    assert.equal(ctl.onRoleChange(bad), false, JSON.stringify(bad)?.slice(0, 60));
  }
});

test("highlightView: corrupt rows/facts/secondary never throw, inject, or fabricate", () => {
  for (const bad of [null, undefined, 42, "x", []]) assert.equal(highlightLineHtml(bad, "en"), "");
  const html = highlightLineHtml({
    opp: { toString: () => "FakeTeam" }, won: "false", played: "false", type: ["steady"],
    facts: [null, { k: "zzz", v: 1 }, { k: "pts", v: "<img src=x onerror=1>" }, { k: "reb", v: NaN },
      { k: "ast", v: Infinity }, { k: "stl", v: -3 }, { k: "blk", v: "4" }, { k: "tov", v: Symbol("x") }, { k: "fg", v: "7/12" }],
    secondary: ["<img src=x onerror=1>", "constructor", 42, "glass"],
  }, "en");
  assert.doesNotMatch(html, /<img|FakeTeam|NaN|Infinity|-3|Steady night/);
  assert.match(html, /<b>L<\/b> vs \?/);
  assert.match(html, /data-type="legacy" data-played="0"/);
  assert.match(html, /7\/12 FG/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /also: ,|also: <\/small>/, "no empty secondary segments");
  assert.doesNotThrow(() => highlightLineHtml({ ...line, facts: "x", secondary: "glass" }, "en"));
  assert.doesNotThrow(() => highlightLineHtml(throwing("won", { ...line }), "en"));
  const many = highlightLineHtml({ ...line, facts: Array.from({ length: 5000 }, () => ({ k: "pts", v: 1 })),
    secondary: Array.from({ length: 5000 }, () => "glass") }, "en");
  assert.ok(many.length < 20000, "facts/secondary scans are capped");
});

test("highlightView: corrupt panel params/log fall back to the existing empty shape", () => {
  for (const bad of [null, undefined, 42, "x", []]) {
    assert.equal(highlightsHtml(bad), "");
    assert.equal(teammateHighlightsHtml(bad), "");
  }
  assert.equal(teammateHighlightsHtml({ reborn: { player: { seasonLog: "abc" } }, lang: "en" }), "",
    "a string log does not fabricate the empty-state panel");
  assert.equal(highlightsHtml({ reborn: { player: { seasonLog: "abcde" } }, card: FIVE[0], lang: "en" }), "");
  assert.equal(highlightsHtml({ reborn: { player: { seasonLog: [null, "x", 42] } }, card: FIVE[0], lang: "en" }), "",
    "corrupt log rows fabricate no legacy/DNP lines");
  assert.equal(highlightsHtml({ reborn: { player: { seasonLog: [{ opp: "BOS", won: true, min: 20, pts: 9, reb: 3, ast: 1 }] } }, card: "x", lang: "en" }), "");
  assert.doesNotThrow(() => highlightsHtml({ reborn: throwing("player"), card: FIVE[0], lang: "en" }));
  assert.doesNotThrow(() => teammateHighlightsHtml({ reborn: { player: { seasonLog: trapArray() } }, lang: "en" }));
});

test("introCard: corrupt deps/state/DOM render nothing instead of throwing; valid intro still renders", async () => {
  const el = () => ({ hidden: true, innerHTML: "", dataset: {}, querySelector: () => el(), querySelectorAll: () => [],
    classList: { toggle() {} }, setAttribute() {} });
  let els = {};
  globalThis.document = { querySelector: (s) => els[s] ?? null };
  try {
    const { createIntroCard } = await import("../js/ui/timeTravel/introCard.js");
    const deps = (over = {}) => ({ state: { story: { pendingDecision: "other" } }, lang: () => "en",
      setStatus: () => {}, commit: () => {}, currentRootState: () => ({}), renderScreen: () => {}, focusDecision: () => {}, ...over });
    assert.doesNotThrow(() => createIntroCard(null).render());
    els = {};
    assert.doesNotThrow(() => createIntroCard(deps()).render(), "missing DOM pieces drop the render");
    els = { "#tt-prophecy-pick": el() };
    assert.doesNotThrow(() => createIntroCard(deps({ state: null })).render());
    assert.doesNotThrow(() => createIntroCard(deps({ lang: "en" })).render());
    assert.doesNotThrow(() => createIntroCard(deps({ lang: () => { throw new Error("boom"); } })).render());
    assert.doesNotThrow(() => createIntroCard(deps({ state: throwing("story") })).render());
    els = { "#tt-prophecy-pick": el(), "#time-travel-decision": el(),
      "#time-travel-decision-choices": el(), "#time-travel-decision > .tt-confirm-slot": el() };
    els["#time-travel-decision"].querySelector = (s) => (s === ".tt-deck" ? els["#time-travel-decision-choices"] : el());
    createIntroCard(deps({ state: { story: { pendingDecision: "future-knowledge-intro" } } })).render();
    assert.equal(els["#time-travel-decision"].hidden, false);
    assert.match(els["#time-travel-decision-choices"].innerHTML, /data-story-choice="share-draft-sleeper"/);
    assert.match(els["#time-travel-decision-choices"].innerHTML, /Share a draft sleeper/);
  } finally {
    delete globalThis.document;
  }
});
