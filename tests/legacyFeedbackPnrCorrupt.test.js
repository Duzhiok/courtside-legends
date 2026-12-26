// B411: corrupt-input guards for legacyUnlocksView + feedbackContext + pnrBoardView.
// Valid input renders byte-identical; corrupt input falls back to the existing
// hidden / empty / "game" / no-panel shapes and never fabricates an unlock,
// a feedback module, a label, a selected state or a badge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { legacyUnlocksHtml } from "../js/ui/collectibles/legacyUnlocksView.js";
import { LEGACY_UNLOCKS, ownedUnlocks } from "../js/collectibles/legacyCosmetics.js";
import { moduleForScreen } from "../js/data/feedbackContext.js";
import { pnrPanelHtml } from "../js/ui/tactics/pnrBoardView.js";

const title = LEGACY_UNLOCKS.find((u) => u.id === "title:reborn");
const frame = LEGACY_UNLOCKS.find((u) => u.id === "frame:reborn");

const validPnr = () => ({
  handlerName: "Handler",
  screener: [
    { id: "p1", short: "Big", pos: "C", selected: true, recommended: true, changed: false },
    { id: "p2", short: "Wing", pos: "SF", selected: false, recommended: false, changed: false },
  ],
  afterScreen: [
    { id: "roll", label: "Roll", hint: "Rolls to the rim.", selected: true, recommended: true, changed: false },
    { id: "pop", label: "Pop", hint: "Pops out.", selected: false, recommended: false, changed: false },
  ],
  offBall: [
    {
      id: "p3", short: "Guard", pos: "PG", changed: false,
      choices: [
        { id: "spot", label: "Spot up", selected: true, recommended: true },
        { id: "cut", label: "Cut", selected: false, recommended: false },
      ],
    },
  ],
  finish: [
    { id: "drive", label: "Drive", hint: "Attacks the rim.", selected: true, recommended: true, changed: false },
  ],
  anyChanged: false,
});

test("anchor: valid honours, feedback mapping and pnr panel render as before", () => {
  const account = { cosmetics: { unlocks: ["title:reborn", "frame:reborn"], title: "title:reborn" } };
  const html = legacyUnlocksHtml(ownedUnlocks(account, "frame:reborn"), "en");
  assert.match(html, /「Reborn」/);
  assert.match(html, /data-unlock="title:reborn"/);
  assert.match(html, /data-item="frame:reborn"/);
  assert.equal((html.match(/✓ In use/g) || []).length, 2);
  assert.equal(legacyUnlocksHtml(null), "", "guest: hidden");
  assert.match(legacyUnlocksHtml([], "en"), /No career honours yet/);
  assert.equal(moduleForScreen("screen-home", "world"), "world");
  assert.equal(moduleForScreen("screen-season", "myTeam"), "myteam");
  assert.equal(moduleForScreen("screen-season", "league"), "career");
  assert.equal(moduleForScreen("screen-game"), "gameplay");
  assert.equal(moduleForScreen("screen-unknown"), "game");
  const panel = pnrPanelHtml(validPnr(), "en");
  assert.match(panel, /Handler has the ball/);
  assert.match(panel, /data-tb="pnr-screener" data-id="p1" aria-pressed="true"/);
  assert.match(panel, /Rolls to the rim\./);
  assert.equal(panel.includes("pnr-reset"), false);
  assert.equal(pnrPanelHtml(null), "");
  assert.equal(pnrPanelHtml(Object.freeze(validPnr()), "en"), panel, "frozen valid input renders the same");
});

test("legacyUnlocks: a non-array list is hidden, never an empty honours section or a throw", () => {
  for (const bad of ["title:reborn", 42, true, {}, { length: 1 }, Symbol("x")]) {
    assert.equal(legacyUnlocksHtml(bad, "en"), "", String(typeof bad));
  }
});

test("legacyUnlocks: corrupt and invented entries are dropped, not rendered as honours", () => {
  const html = legacyUnlocksHtml([
    null,
    "title:reborn",
    { unlock: null, worn: true },
    { unlock: { id: "title:fake", kind: "title", zh: "假称号", en: "Fake Title" }, worn: true },
    { unlock: { id: 42, kind: "title", zh: "x", en: "x" }, worn: true },
    { unlock: { kind: "title", zh: "x", en: "x" }, worn: true },
  ], "en");
  assert.match(html, /No career honours yet/, "no valid honour reads as the existing empty state");
  assert.equal(html.includes("Fake Title"), false);
  assert.equal(html.includes("mw-owned-row"), false);
});

test("legacyUnlocks: label and kind come from the catalog, worn only counts when really true, duplicates collapse", () => {
  const html = legacyUnlocksHtml([
    { unlock: { id: "title:reborn", kind: "frame", zh: "假", en: "Fake" }, worn: "false" },
    { unlock: title, worn: true },
    { unlock: frame, worn: 1 },
  ], "en");
  assert.match(html, /「Reborn」/, "catalog label, not the supplied one");
  assert.equal(html.includes("Fake"), false);
  assert.equal((html.match(/data-unlock="title:reborn"/g) || []).length, 1, "duplicate honour renders once");
  assert.match(html, /data-mw-action="equip-title"/, "worn \"false\" does not fabricate the worn state");
  assert.equal(html.includes("✓ In use"), false);
  assert.match(html, /data-item="frame:reborn"/);
  assert.equal(html.includes("unequip-owned"), false, "worn 1 does not fabricate an equipped frame");
  const champion = LEGACY_UNLOCKS.find((u) => u.id === "title:champion");
  const twoWorn = legacyUnlocksHtml([{ unlock: title, worn: true }, { unlock: champion, worn: true }], "en");
  assert.equal((twoWorn.match(/✓ In use/g) || []).length, 1, "only one title can be worn");
});

test("legacyUnlocks: a throwing entry is skipped and the real honour still renders", () => {
  const list = [{ unlock: title, worn: false }];
  Object.defineProperty(list, "1", { enumerable: true, get() { throw new Error("boom"); } });
  list.length = 2;
  const evil = {};
  Object.defineProperty(evil, "unlock", { enumerable: true, get() { throw new Error("boom"); } });
  const html = legacyUnlocksHtml([...list.slice(0, 1), evil], "zh");
  assert.match(html, /「重生者」/);
  assert.doesNotThrow(() => legacyUnlocksHtml(list, "zh"));
  assert.match(legacyUnlocksHtml(list, "zh"), /「重生者」/);
});

test("feedbackContext: prototype keys are not modules", () => {
  for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
    assert.equal(moduleForScreen(key), "game", key);
    assert.equal(moduleForScreen("screen-home", key), "game", `home hint ${key}`);
  }
});

test("feedbackContext: only real strings name a screen or hint, coercion fabricates nothing", () => {
  const fake = { toString: () => "screen-game" };
  const throwing = { toString() { throw new Error("boom"); } };
  for (const bad of [["screen-game"], fake, throwing, Symbol("screen-game"), 42, true, Infinity, NaN, null, undefined]) {
    assert.equal(moduleForScreen(bad), "game", String(typeof bad));
  }
  assert.equal(moduleForScreen("screen-home", ["world"]), "game");
  assert.equal(moduleForScreen("screen-home", { toString: () => "world" }), "game");
  assert.equal(moduleForScreen("screen-season", ["myteam"]), "career");
  assert.equal(moduleForScreen("screen-season", { toString: () => "myteam" }), "career");
  assert.equal(moduleForScreen("screen-season", Symbol("myteam")), "career");
  assert.equal(moduleForScreen("screen-season", null), "career");
});

test("pnrPanel: a corrupt panel shape renders nothing instead of throwing or half a panel", () => {
  const base = validPnr();
  for (const bad of ["pnr", 42, true, [], {}, { ...base, screener: "p1" }, { ...base, afterScreen: null },
    { ...base, offBall: {} }, { ...base, finish: undefined }, { ...base, handlerName: 42 },
    { ...base, handlerName: { toString: () => "Fake" } }, { ...base, handlerName: "" }]) {
    assert.equal(pnrPanelHtml(bad, "en"), "", JSON.stringify(Object.keys(bad || {})));
  }
  const evil = validPnr();
  Object.defineProperty(evil, "handlerName", { enumerable: true, get() { throw new Error("boom"); } });
  assert.equal(pnrPanelHtml(evil, "en"), "");
});

test("pnrPanel: corrupt entries and flags fabricate no label, selection, badge or attribute", () => {
  const pnr = validPnr();
  pnr.anyChanged = "false";
  pnr.screener = [
    null,
    { id: 42, short: "Ghost", pos: "C", selected: true },
    { id: "p9", short: { toString: () => "Fake" }, pos: "C", selected: true },
    { id: 'p2" onmouseover="x', short: "<b>Wing</b>", pos: "SF", selected: '"><svg', recommended: "false", changed: "false" },
  ];
  pnr.afterScreen = [
    { id: "roll", label: "Roll", hint: { toString: () => "Fake hint" }, selected: true, recommended: "false", changed: 1 },
    { id: "pop", label: Symbol("Pop"), selected: false },
  ];
  pnr.offBall = [
    { id: "p3", short: "Guard", pos: "PG", changed: "false", choices: "spot" },
    {
      id: "p4", short: "Forward", pos: "PF", changed: "false",
      choices: [{ id: "spot", label: "Spot up", selected: "false", recommended: "false" }],
    },
  ];
  const html = pnrPanelHtml(pnr, "en");
  assert.equal(html.includes("Ghost"), false);
  assert.equal(html.includes("Fake"), false);
  assert.equal(html.includes("<svg"), false, "selected cannot break out of aria-pressed");
  assert.equal(html.includes('onmouseover="x"'), false, "id stays inside its attribute");
  assert.match(html, /&lt;b&gt;Wing&lt;\/b&gt;/);
  assert.equal((html.match(/is-active/g) || []).length, 2, "only the real roll and drive selections are active");
  assert.equal((html.match(/tb-badge-(rec|set)/g) || []).length, 1, "string flags earn no badge; only the real finish recommendation keeps its badge");
  assert.equal(html.includes("pnr-reset"), false, "anyChanged \"false\" earns no reset");
  assert.equal(html.includes("Guard"), false, "a man without real choices is dropped");
  assert.match(html, /Forward/);
});

test("pnrPanel: duplicates collapse, one selection per group, throwing entries are skipped", () => {
  const pnr = validPnr();
  const evil = {};
  Object.defineProperty(evil, "id", { enumerable: true, get() { throw new Error("boom"); } });
  pnr.screener = [
    { id: "p1", short: "Big", pos: "C", selected: true, recommended: true, changed: false },
    { id: "p1", short: "Big", pos: "C", selected: true, recommended: true, changed: false },
    { id: "p2", short: "Wing", pos: "SF", selected: true, recommended: false, changed: false },
    evil,
  ];
  const html = pnrPanelHtml(pnr, "en");
  assert.equal((html.match(/data-tb="pnr-screener"/g) || []).length, 2, "duplicate screener renders once");
  const screenerGroup = html.split("After the screen")[0];
  assert.equal((screenerGroup.match(/is-active/g) || []).length, 1, "first selection wins");
  assert.match(screenerGroup, /data-id="p1" aria-pressed="true"/);
  assert.match(screenerGroup, /data-id="p2" aria-pressed="false"/);
});
