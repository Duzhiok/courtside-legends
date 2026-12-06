/**
 * The lab panel (js/ui/reborn/labView.js): the experiments a player can switch, and what the playtest books say the games asked him.
 * Pure rendering; the click helper reads a fake event.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { EXPERIMENTS } from "../js/core/experiments.js";
import { labClick, labHtml, optionTableHtml } from "../js/ui/reborn/labView.js";

const COUNTS = { games: 12, "exp.surge.games": 5, "h.asks": 9, "a.asks": 3, "h.offered.crash": 6, "a.offered.crash": 4, "h.taken.crash": 2, "a.taken.crash": 3, "h.offered.pass": 9, "h.taken.pass": 7 };
const reborn = (counts) => ({ playtest: { version: 1, counts } });

test("1. one row per experiment, the state of its switch, and how many games it was played with", () => {
  const html = labHtml({ reborn: reborn(COUNTS), lang: "en", on: new Set(["surge"]) });
  assert.equal((html.match(/data-testid="lab-exp"/g) || []).length, Object.keys(EXPERIMENTS).length, "every experiment has its row");
  assert.match(html, /data-exp="surge" data-on="1"/);
  assert.match(html, /data-exp="status" data-on="0"/);
  assert.match(html, /5 games played with it on/);
  assert.match(html, /not played with it on yet/);
  assert.match(html, /data-lab-toggle="surge" aria-pressed="true">On</);
  assert.match(html, /data-lab-toggle="status" aria-pressed="false">Off</);
});

test("2. the table: offered, taken and the share per option, human and autopilot together, most offered first", () => {
  const html = optionTableHtml({ counts: COUNTS, lang: "en" });
  const rows = [...html.matchAll(/data-option="(\w+)"><td>([^<]*)<\/td><td>(\d+)<\/td><td>(\d+)<\/td><td>([^<]*)<\/td>/g)].map((m) => m.slice(1));
  assert.deepEqual(rows, [["crash", "Crash the glass", "10", "5", "50%"], ["pass", "Play on", "9", "7", "78%"]]);
});

test("3. an empty book says so instead of showing an empty table, and an old save (no ledger) renders", () => {
  assert.match(optionTableHtml({ counts: {}, lang: "en" }), /data-testid="lab-empty"/);
  const html = labHtml({ reborn: {}, lang: "zh" });
  assert.match(html, /0 场记录/);
  assert.match(html, /data-testid="lab-empty"/);
});

test("4. an option nobody named is shown as its id (never blank), and the text is the player's language only", () => {
  const html = optionTableHtml({ counts: { "h.offered.newmove": 1 }, lang: "zh" });
  assert.match(html, /<td>newmove<\/td>/);
  const en = labHtml({ reborn: reborn(COUNTS), lang: "en" });
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/, "the English panel has no Chinese in it");
  assert.doesNotMatch(en, /[，。：（）]/, "and no full-width punctuation");
  assert.match(labHtml({ reborn: reborn(COUNTS), lang: "zh" }), /实验室/);
});

test("5. closed until opened, open when asked (the panel stays open under the finger that pressed a switch)", () => {
  assert.doesNotMatch(labHtml({ reborn: {}, lang: "en" }), /<details[^>]* open/);
  assert.match(labHtml({ reborn: {}, lang: "en", open: true }), /<details[^>]* open/);
});

test("6. a click on a switch says which experiment and which way; any other click says nothing", () => {
  const button = (name, pressed) => ({ dataset: { labToggle: name }, getAttribute: () => pressed });
  const event = (b) => ({ target: { closest: (sel) => (sel === "[data-lab-toggle]" ? b : null) } });
  assert.deepEqual(labClick(event(button("surge", "true"))), { name: "surge", on: false }, "pressed -> turn it off");
  assert.deepEqual(labClick(event(button("status", "false"))), { name: "status", on: true }, "not pressed -> turn it on");
  assert.equal(labClick(event(null)), null);
  assert.equal(labClick({}), null);
});
