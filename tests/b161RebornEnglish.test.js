/**
 * B161 remainder (2026-12-02): the English UI still mixed Chinese punctuation
 * and used different names for the same move in different places.
 * - the awakening banner / progress panel / timeline line put full-width
 *   punctuation (：（） ，) outside L(), so English showed it verbatim;
 * - the fragments honours button showed Title「Reborn」(−4) in English;
 * - the awakening rules named moves differently from the skill list
 *   (Fadeaway vs Fadeaway Killer, Stepback Specialist vs Step-Back,
 *   Dime Dropper vs Dime Magician, Thief vs Pickpocket Pro, and the
 *   Chinese 关键先生/篮板怪兽/组织大师/后撤步大师 vs the skill names);
 * - the honours "Needs 4 fragments" note broke mid-phrase on a phone;
 * - the participation-mode description sat in --muted grey on the dark
 *   green arena Reborn screen, below WCAG AA for small text.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AWAKENING_RULES,
  createAwakeningState,
  progressFor,
} from "../js/career/player/signatureAwakening.js";
import {
  awakeningBannerHtml,
  awakeningProgressHtml,
  awakeningTimelineLine,
} from "../js/ui/awakeningView.js";
import { fragmentsPanelHtml } from "../js/ui/reborn/fragmentsView.js";
import { createRebornState } from "../js/reborn/identity.js";
import { SKILL_PACKS } from "../js/data/skills.js";
import { skillNameL } from "../js/i18n.js";

const FULLWIDTH = /[\uFF1A\uFF08\uFF09\uFF0C\u3001\u3002\uFF01\uFF1F\u300C\u300D]/;
/** A shooter who meets the mid-range gate, so the fadeaway rule shows. */
const CARD = {
  id: "shooter1", bref: "shooter01", skills: [], paint: 70, mid: 70, three: 60,
  handle: 60, offDribble: 60, strength: 60, rebound: 65, pass: 65, block: 70,
  steal: 65, defense: 70, clutch: 60, speed: 60, stamina: 70, age: 22,
};
const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

/** Every awakening rule names the move exactly as the skill list does. */
test("awakening rules use the skill list's canonical names (B161 ③)", () => {
  for (const rule of AWAKENING_RULES) {
    const pack = SKILL_PACKS[rule.skillId];
    assert.ok(pack, `rule ${rule.id} names a real skill pack`);
    assert.equal(rule.name, pack.name, `${rule.skillId} zh name must match the skill list`);
    assert.equal(rule.nameEn, skillNameL(pack.name, "en"), `${rule.skillId} en name must match the skill list`);
  }
  const rows = progressFor(createAwakeningState(1997), CARD);
  assert.equal(rows.find((r) => r.skillId === "fadeaway").nameEn, "Fadeaway Killer");
  assert.equal(rows.find((r) => r.skillId === "stepback").nameEn, "Step-Back");
  assert.equal(rows.find((r) => r.skillId === "dime_dropper").nameEn, "Dime Magician");
});

test("awakening banner is half-width punctuation in English, full-width in Chinese (B161 ①)", () => {
  const awakened = [{ skillId: "fadeaway", evidence: { qualifying: 3, keyGame: 1 } }];
  const en = awakeningBannerHtml({ awakened, lang: "en" });
  assert.match(en, /Awakened: Fadeaway Killer/);
  assert.match(en, /\(Evidence: 3 qualifying games \+ the key performance in game 1\)/);
  assert.match(en, /Unlocks Fadeaway Killer:/);
  assert.ok(!FULLWIDTH.test(en), `en banner must not carry full-width punctuation: ${en}`);
  assert.ok(!/[\u4e00-\u9fff]/.test(en), "en banner must not carry Chinese");
  const zh = awakeningBannerHtml({ awakened, lang: "zh" });
  assert.match(zh, /领悟：后仰杀手/);
  assert.match(zh, /（证据：3 场达标 \+ 第 1 场的关键表现）/);
});

test("awakening timeline line is half-width punctuation in English (B161 ①)", () => {
  const event = { event: "awakening", skillId: "fadeaway", year: 1996, game: 12, evidence: { qualifying: 3 } };
  const en = awakeningTimelineLine({ event, lang: "en" });
  assert.equal(en, "<p>1996 season: Awakened Fadeaway Killer (game 12, 3 qualifying games)</p>");
  const zh = awakeningTimelineLine({ event, lang: "zh" });
  assert.equal(zh, "<p>1996 赛季：领悟 后仰杀手（第12场，3 场达标）</p>");
});

test("awakening progress panel: English has no full-width punctuation anywhere (B161 ①③)", () => {
  const state = {
    ...createAwakeningState(1997),
    awakened: [{ skillId: "fadeaway", source: "awakened", game: 1, season: 1997, evidence: {} }],
  };
  const card = { ...CARD, skills: ["fadeaway", "dream_shake"] };
  const en = awakeningProgressHtml({ awakening: state, card, lang: "en" });
  assert.ok(!FULLWIDTH.test(en), `en progress panel must not carry full-width punctuation: ${en.slice(0, 400)}`);
  assert.ok(!/[\u4e00-\u9fff]/.test(en), "en progress panel must not carry Chinese");
  assert.match(en, /Fadeaway Killer/);
  assert.match(en, /Skills held: /);
  assert.match(en, /Fadeaway Killer \(awakened\)/);
  const zh = awakeningProgressHtml({ awakening: state, card, lang: "zh" });
  assert.match(zh, /后仰杀手（觉醒）/);
  assert.match(zh, /已有技能：/);
});

test("fragments honours button uses the language's own quotes and parens (B161 ②)", () => {
  const reborn = createRebornState("b161-1", ROWS); // balance 0: title:reborn is earned but short
  const en = fragmentsPanelHtml({ reborn, week: 1, card: null, year: 1997, lang: "en" });
  assert.match(en, /Title &quot;Reborn&quot; \(\u22124\)/);
  assert.match(en, /Needs 4 fragments/);
  assert.match(en, /Frame &quot;Reborn ring&quot; \(\u22128\)/);
  assert.ok(!FULLWIDTH.test(en), "en fragments panel must not carry full-width punctuation");
  const zh = fragmentsPanelHtml({ reborn, week: 1, card: null, year: 1997, lang: "zh" });
  assert.match(zh, /称号「重生者」（−4）/);
  assert.match(zh, /需要 4 个碎片/);
});

/** WCAG contrast of a foreground over a background, both as [r, g, b] 0-255. */
const relLum = ([r, g, b]) => {
  const f = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (fg, bg) => {
  const [a, b] = [relLum(fg), relLum(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));

test("honours note never breaks mid-phrase, and the mode desc passes AA on arena dark green (B161 ④⑤)", () => {
  const rebornCss = readFileSync(new URL("../css/reborn.css", import.meta.url), "utf8");
  assert.match(rebornCss, /\.reborn-honours small \{ white-space: nowrap; \}/);
  const arenaCss = readFileSync(new URL("../css/arena.css", import.meta.url), "utf8");
  assert.match(
    arenaCss,
    /#screen-reborn\.arena :is\([^)]*\.reborn-mode-desc[^)]*\) \{ color: var\(--text-low\); \}/,
    "the mode description on the Reborn screen uses the arena small-text colour",
  );
  // The tokens the rule relies on: --text-low is a translucent warm white over --arena-page.
  const tokens = readFileSync(new URL("../css/tokens.css", import.meta.url), "utf8");
  const page = hex(tokens.match(/--arena-page: (#[0-9a-f]{6})/)[1]);
  const low = tokens.match(/--text-low: rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/).slice(1).map(Number);
  const blend = low.slice(0, 3).map((v, i) => Math.round(v * low[3] + page[i] * (1 - low[3])));
  assert.ok(ratio(blend, page) >= 4.5, `text-low over arena-page must pass AA, got ${ratio(blend, page).toFixed(2)}:1`);
  const muted = hex(tokens.match(/--muted: (#[0-9a-f]{6})/)[1]);
  assert.ok(ratio(muted, page) < 4.5, `the old --muted colour fails AA on arena-page (${ratio(muted, page).toFixed(2)}:1), so the override is load-bearing`);
});
