/**
 * B97 ② + B98 ③ — first-time-player next steps (2026-11-27, Lychee).
 *
 * ② The home first screen had no one-line explanation of what the game is:
 * desktop only had the small grey topbar tagline "选人 · 模拟 · 临场指挥"
 * (hidden on phones, home.css max-width 560px), and the hero's own paragraph
 * is hidden by the compact-header CSS on every non-career tab — the default
 * tab is "world", so a new player never saw it. Fix: a dedicated one-line
 * intro as a direct child of .hero, outside .home-banner-copy.
 *
 * ③ The result page only offered "再来一局 / 回主页". Fix: two next-step
 * buttons in the sticky .actions bar — 组建自己的阵容 (My Team tab) and
 * 金币挑战 (gold ladder, mode "career") — wired to the same destinations
 * as the home screen entries.
 *
 * Technique mirrors tests/homeTabs.test.js: regex over raw index.html, no
 * DOM/jsdom dependency. Copy is bilingual via PHRASES + applyStaticLang.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setLang, translateStatic } from "../js/i18n.js";
import { PHRASES } from "../js/i18n-phrases.js";
import { HOME_CATEGORIES } from "../js/ui/homeTabs.js";
import { modeById } from "../js/data/modeCatalog.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const appSource = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const homeCss = readFileSync(new URL("../css/home.css", import.meta.url), "utf8");
const ZH = /[\u4e00-\u9fff]/;

const INTRO_ZH = "篮球卡牌经理游戏：抽历史球星卡，组队打比赛，临场指挥争冠军。";
const INTRO_EN = "A basketball card-manager game: draft historic star cards, build your team, and coach live for the title.";

function phraseEn(zh) {
  const found = PHRASES.find(([z]) => z === zh);
  assert.ok(found, `PHRASES is missing an entry for ${zh}`);
  return found[1];
}

test("B97 ②: home first screen has a one-line 'what is this game' intro", () => {
  const introHtml = `<p class="home-intro" id="home-intro">${INTRO_ZH}</p>`;
  // Exactly one, and a direct child of <section class="hero"> right after the
  // banner closes — NOT inside .home-banner-copy (whose > p the compact-header
  // CSS hides on every non-career tab, including the default "world" tab).
  assert.equal(html.split(introHtml).length - 1, 1, "home-intro must appear exactly once");
  const heroStart = html.indexOf('<section class="hero">', html.indexOf('id="screen-home"'));
  const heroEnd = html.indexOf("</section>", heroStart);
  const introAt = html.indexOf(introHtml);
  assert.ok(introAt > heroStart && introAt < heroEnd, "home-intro must sit inside the home hero");
  const bannerCopyAt = html.indexOf('<div class="home-banner-copy">');
  const bannerCloseAt = html.indexOf('<div class="account-home-bar save-home-bar" id="save-home-bar"');
  assert.ok(bannerCopyAt < introAt && introAt < bannerCloseAt, "home-intro must come after the banner, before the save bars");
  // The banner-copy paragraph is hidden by the compact rule; the intro must not
  // be swept up by that rule or any other display:none in home.css.
  const compactRule = homeCss.match(/#screen-home\[data-home-tab\]:not\(\[data-home-tab="career"\]\) :is\(([^)]*)\)/);
  assert.ok(compactRule, "compact-header rule must still exist in home.css");
  assert.ok(!compactRule[1].includes("home-intro"), "compact-header rule must not hide .home-intro");
  assert.ok(/\.home-intro\s*\{/.test(homeCss), "home.css must style .home-intro");
});

test("B97 ②: home intro is bilingual via PHRASES", () => {
  assert.equal(phraseEn(INTRO_ZH), INTRO_EN);
  setLang("en");
  const en = translateStatic(INTRO_ZH);
  assert.equal(en, INTRO_EN);
  assert.ok(!ZH.test(en), "English intro must contain no Chinese");
  setLang("zh");
  assert.equal(translateStatic(INTRO_ZH), INTRO_ZH);
});

test("B98 ③: result page offers two next steps inside the sticky actions bar", () => {
  const resultStart = html.indexOf('<main id="screen-result"');
  const resultEnd = html.indexOf("</main>", resultStart);
  const result = html.slice(resultStart, resultEnd);
  const actionsStart = result.indexOf('<div class="actions">');
  const actionsEnd = result.indexOf("</div>", result.indexOf('id="btn-home"'));
  assert.ok(actionsStart >= 0 && actionsEnd > actionsStart, "result .actions must exist");
  const actions = result.slice(actionsStart, actionsEnd);
  assert.ok(actions.includes('<span class="tiny result-next-label" id="result-next-label">下一步可以：</span>'), "result must label the next steps");
  assert.ok(actions.includes('<button class="btn ghost" id="btn-result-my-team">组建自己的阵容</button>'), "result must offer 组建自己的阵容");
  assert.ok(actions.includes('<button class="btn ghost" id="btn-result-gold">金币挑战</button>'), "result must offer 金币挑战");
  // The old buttons stay exactly as they were.
  assert.ok(actions.includes('id="btn-again">再来一局</button>'), "再来一局 must stay");
  assert.ok(actions.includes('id="btn-home">回主页</button>'), "回主页 must stay");
});

test("B98 ③: next-step labels are bilingual via PHRASES", () => {
  for (const [zh, en] of [
    ["下一步可以：", "Next up:"],
    ["组建自己的阵容", "Build your own roster"],
    ["金币挑战", "Gold Challenge"],
  ]) {
    assert.equal(phraseEn(zh), en);
    setLang("en");
    const out = translateStatic(zh);
    assert.equal(out, en);
    assert.ok(!ZH.test(out), `English for ${zh} must contain no Chinese`);
    setLang("zh");
  }
});

test("B98 ③: next-step buttons are wired to the real destinations", () => {
  // My Team: home screen, players tab — the same tab the home "我的球队" tab opens.
  const myTeam = appSource.match(/\$\("#btn-result-my-team"\)\.onclick = \(\) => \{([\s\S]*?)\};/);
  assert.ok(myTeam, "btn-result-my-team must have an onclick in app.js");
  assert.ok(myTeam[1].includes('show("home")'), "my-team button must show home");
  assert.ok(myTeam[1].includes('activateHomeTab?.("players")'), "my-team button must activate the players tab");
  assert.ok(HOME_CATEGORIES.some((c) => c.id === "players"), "home tabs must still include players");
  // Gold challenge: the gold ladder, mode "career" — the same entry as the home mode card.
  const gold = appSource.match(/\$\("#btn-result-gold"\)\.onclick = \(\) => (.*?);/);
  assert.ok(gold, "btn-result-gold must have an onclick in app.js");
  assert.ok(gold[1].includes('startMode("career")'), "gold button must start the career (gold ladder) mode");
  const career = modeById("career");
  assert.ok(career, "modeCatalog must still have the career mode");
  assert.equal(career.title, "金币晋级赛");
});

test("B98 ③: season sim disables the new buttons mid-run", () => {
  // simRestOfSeason disables every result button while it runs, so a tap
  // mid-sim cannot start a new flow under the running one.
  const list = appSource.match(/const buttons = \[([^\]]*)\]\s*\n\s*\.map\(\(sel\) => \$\(sel\)\)/);
  assert.ok(list, "simRestOfSeason button list must exist");
  assert.ok(list[1].includes('"#btn-result-my-team"'), "sim must disable the my-team button");
  assert.ok(list[1].includes('"#btn-result-gold"'), "sim must disable the gold button");
});

// B98 ④ — the result summary is jargon, and a lie, for one-off games.
// Quick-play / sandbox teams are clonePlayer() copies drawn fresh per game
// and thrown away at the buzzer, so "本场表现已写入自信/战术地位：信心
// 50→36" promises a carry-over that never happens, and the lead sentence
// "化学反应 / 适配度 / 暗属性影响了回合效率" is unexplained jargon to a
// first-time player. One-off games get one plain sentence instead; the
// persistent-mode summary is untouched.
const ONEOFF_ZH = "这是一场一次性比赛：球员是临时凑的，表现不会带入下一场。";
const ONEOFF_EN = "A one-off game: these players were put together just for this game, and nothing carries over.";

test("B98 ④: one-off result summary is plain language, no jargon, no form notes", () => {
  const show = appSource.match(/function showResult\(snap, \{ formNotes = \[\] \} = \{\}\) \{([\s\S]*?)\n  renderResultExplain\(snap\);/);
  assert.ok(show, "showResult must exist");
  const body = show[1];
  // The one-off branch keys off the same quick/sandbox predicate the
  // rewards code uses (app.js ~9203), and writes the plain sentence.
  assert.ok(body.includes('state.mode === "quick"'), "one-off branch must check quick mode");
  assert.ok(body.includes('state.mode === "sandbox"'), "one-off branch must check sandbox mode");
  assert.ok(body.includes(ONEOFF_ZH), "one-off summary must use the plain Chinese sentence");
  assert.ok(body.includes(ONEOFF_EN), "one-off summary must use the plain English sentence");
  assert.ok(!ZH.test(ONEOFF_EN), "English one-off summary must contain no Chinese");
  // The plain sentence must not carry the jargon or the form-carryover claim.
  for (const jargon of ["化学反应", "适配度", "暗属性", "自信", "战术地位", "信心"]) {
    assert.ok(!ONEOFF_ZH.includes(jargon), `one-off summary must not say ${jargon}`);
  }
});

test("B98 ④: persistent-mode result summary is unchanged", () => {
  // Season / career / ranked games still get the chemistry sentence plus
  // the form carry-over note — those teams persist, so the claim is true.
  assert.ok(appSource.includes('L("化学反应 / 适配度 / 暗属性影响了回合效率。", "Chemistry, fit and hidden traits shaped every possession. ")'), "persistent summary lead sentence must stay");
  assert.ok(appSource.includes("本场表现已写入自信/战术地位："), "persistent summary form note must stay");
  assert.ok(appSource.includes("本场表现会带入下一场：打得好更敢投、队友更愿意喂球。"), "persistent summary no-notes fallback must stay");
});

// B98 ⑤ — auto-rotation is invisible to a first-time player. In a live
// game with autopilot off the player's side never auto-subs:
// maybeManagedCoach() returns early when no switch is on, and the light
// auto-coach (cpuAutoSub on your side) only runs in _quiet fast-sim —
// while the CPU rotates every possession (garbageTimeSubs + cpuAutoSub).
// But the three switches AND the #managed-hint explainer were all
// adv-only, hidden in default simple coach mode, so a newcomer could
// neither see a sub happen nor find the switch. Fix (visibility only —
// no default or engine change): the hint is no longer adv-only, and in
// simple mode it states the consequence (starters play the whole game)
// and points at Coach's Bench → Advanced. The switches stay advanced.
const SIMPLE_OFF_ZH = "托管全关：进攻、防守、换人全由你指挥——首发会打满全场，不会自动换人。去「教练席」→「高级」可开「自动轮换」（只换人不改战术）。";
const SIMPLE_OFF_EN = "All autopilots off: offense, defense and subs are all yours — your starters will play the whole game with no auto subs. Open Coach's Bench → Advanced to turn on Auto-Rotation (subs only, tactics untouched).";
const SIMPLE_ON_ZH_TAIL = "想改托管，去「教练席」→「高级」。";
const SIMPLE_ON_EN_TAIL = "To change autopilot, open Coach's Bench → Advanced.";

test("B98 ⑤: the managed hint is visible in simple coach mode", () => {
  const i = html.indexOf('id="managed-hint"');
  assert.ok(i > 0, "#managed-hint exists");
  const tag = html.slice(html.lastIndexOf("<", i), html.indexOf(">", i) + 1);
  assert.ok(!/class="[^"]*\badv-only\b/.test(tag), "#managed-hint must not be advanced-only");
  // The three switches themselves stay advanced-only (B22 structure kept).
  for (const id of ["btn-auto-offense", "btn-auto-defense", "btn-auto-rotation"]) {
    const j = html.indexOf(`id="${id}"`);
    assert.ok(j > 0, `#${id} exists`);
    const t = html.slice(html.lastIndexOf("<", j), html.indexOf(">", j) + 1);
    assert.ok(/class="[^"]*\badv-only\b/.test(t), `#${id} must stay advanced-only`);
  }
});

test("B98 ⑤: simple-mode hint says starters play the whole game and points at Advanced", () => {
  const fn = appSource.match(/function syncManagedUI\(\) \{([\s\S]*?)\n\}/);
  assert.ok(fn, "syncManagedUI must exist");
  const body = fn[1];
  // The simple branch keys off the coach-mode object (null-safe: before
  // the drawer is created the advanced strings are kept).
  assert.ok(body.includes("coachMode?.isSimple()"), "hint must branch on simple coach mode");
  assert.ok(body.includes(SIMPLE_OFF_ZH), "simple-mode all-off hint must state the no-subs consequence");
  assert.ok(body.includes(SIMPLE_OFF_EN), "simple-mode all-off hint must have the English version");
  assert.ok(!ZH.test(SIMPLE_OFF_EN), "English simple-mode hint must contain no Chinese");
  assert.ok(body.includes(SIMPLE_ON_ZH_TAIL), "simple-mode autopilot-on hint must point at Advanced");
  assert.ok(body.includes(SIMPLE_ON_EN_TAIL), "simple-mode autopilot-on hint must point at Advanced in English");
  assert.ok(!ZH.test(SIMPLE_ON_EN_TAIL), "English Advanced pointer must contain no Chinese");
  for (const plain of ["打满全场", "不会自动换人", "教练席", "高级", "自动轮换"]) {
    assert.ok(SIMPLE_OFF_ZH.includes(plain), `simple-mode hint must say ${plain}`);
  }
});

test("B98 ⑤: advanced-mode hint is unchanged", () => {
  // With the switches visible right above the hint, the old copy is
  // accurate in advanced mode — it must stay byte-for-byte.
  assert.ok(appSource.includes("三个托管均关：进攻、防守、换人均由你亲自指挥。可单独或组合开启，其中「自动轮换」只换人不改战术。"), "advanced all-off hint must stay");
  assert.ok(appSource.includes("已开：${onLabels.join(\" / \")} · 节间中场自动继续 · 你点「叫暂停」会停住并由你指挥`"), "advanced autopilot-on hint must stay");
});

test("B98 ⑤: engine — live game with autopilot off never auto-subs your side", () => {
  // Documents why the hint matters, pinned against sim.js so a future
  // engine change that adds live auto-subs fails loudly here first.
  const simSource = readFileSync(new URL("../js/engine/sim.js", import.meta.url), "utf8");
  const managed = simSource.match(/maybeManagedCoach\(\) \{([\s\S]*?)\n  \}/);
  assert.ok(managed, "maybeManagedCoach must exist");
  assert.ok(managed[1].includes("if (!this.isAutopilotOn() || this.paused) return;"), "managed coach must be a no-op with autopilot off");
  assert.ok(managed[1].includes("if (this.autoRotation) this.autoSubsByFatigue();"), "fatigue subs must be gated on autoRotation");
  const quiet = simSource.match(/Instant full-game \/ unmanaged quiet: light auto-coach your side([\s\S]*?)\n    \}/);
  assert.ok(quiet, "quiet light auto-coach block must exist");
  assert.ok(quiet[0].includes("if (this._quiet && !this.isAutopilotOn())"), "light auto-coach must only run in quiet fast-sim");
});
