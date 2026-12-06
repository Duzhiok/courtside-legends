// B213: the coach style block. It describes style with its source, never strength or "fit".
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { COACHES } = await import("../js/data/coaches.js");
const { STYLE_ENTRIES } = await import("../js/data/coachStyle.js");
const { coachStyleHtml, styleFacts } = await import("../js/ui/coachStyleView.js");
const { coachMarketCardHtml } = await import("../js/ui/careerMarketCards.js");
const { coachSection } = await import("../js/ui/teamIntelligenceView.js");

const coach = (id) => COACHES.find((c) => c.id === id);
const strip = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("a measured coach shows his real team-season numbers beside the league's, and the dials the data stands behind carry the measured tag", () => {
  const f = styleFacts(coach("thibs-2011-chi"));
  assert.deepEqual(f.history, { season: 2011, team: "CHI", top1Mpg: 39.1, leagueTop1Mpg: 36.6, deepMen: 9, leagueDeepMen: 9.8 });
  const by = Object.fromEntries(f.traits.map((t) => [t.key, t]));
  assert.deepEqual([by.coreLoad.level, by.coreLoad.source], ["high", "measured"], "first man 2.5 minutes above the league: a measured lean");
  assert.deepEqual([by.depth.level, by.depth.source], ["low", "measured+style"], "short, with the designed offset marked as such");
  assert.deepEqual([by.defenseAggression.level, by.defenseAggression.source], ["high", "designed"]);
  assert.equal(by.fatigueTolerance.source, "inferred", "no data behind it, so it does not say historical");
  const zh = strip(coachStyleHtml(coach("thibs-2011-chi"), "zh"));
  assert.match(zh, /2011 CHI 实测：第一核心场均 39\.1 分钟（联盟 36\.6），9 人打满 10 分钟（联盟 9\.8）/);
  assert.match(zh, /主力打得多 历史实测/);
  assert.match(zh, /轮换短 历史实测\+设计/);
  assert.match(zh, /防守激进（多包夹） 设计/);
  assert.match(strip(coachStyleHtml(coach("thibs-2011-chi"), "en")), /2011 CHI, measured: first man 39\.1 min a game \(league 36\.6\), 9 men at 10\+ \(league 9\.8\)/);
});

test("every coach reads honestly: a measured tag only where roster data exists for that dial, tempo from his tactics, aggression as designed", () => {
  for (const c of COACHES) {
    const f = styleFacts(c);
    if (!f) continue;
    for (const t of f.traits) {
      if (t.source === "measured" || t.source === "measured+style") {
        assert.ok(["coreLoad", "depth"].includes(t.key) && STYLE_ENTRIES.get(c.id)?.measured, `${c.id}.${t.key} claims measured without roster data`);
      }
      if (t.key === "tempoLean") assert.equal(t.source, "tactics");
      if (t.key === "defenseAggression") assert.equal(t.source, "designed");
      if (t.source === "inferred") assert.ok(!["tempoLean", "defenseAggression"].includes(t.key));
    }
    assert.ok(f.traits.length <= 5);
  }
});

test("no wording says a coach suits a roster or is stronger: style only, in both languages, and every card carries the note", () => {
  const banned = /适合|适配|更强|最强|推荐|最佳|克制|suits?\b|fits?\b|stronger|strongest|best|recommend/i;
  for (const c of COACHES) {
    for (const lang of ["zh", "en"]) {
      const text = strip(coachStyleHtml(c, lang));
      assert.doesNotMatch(text, banned, `${c.id} ${lang}: ${text}`);
      assert.match(text, lang === "zh" ? /风格只改变用人和节奏，不代表强弱|没有明显倾向/ : /not how strong the team is|no strong lean/);
    }
  }
});

test("a coach with no lean says so instead of leaving the card without the line, even one with a history and nothing to say, or no coach at all", () => {
  assert.match(strip(coachStyleHtml(coach("asst-promoted-2021"), "zh")), /风格：没有明显倾向/);
  const spo = coachStyleHtml(coach("spo-2020-mia"), "zh");
  assert.match(strip(spo), /2020 MIA 实测.*没有明显倾向/, "history shown, and an honest 'no strong lean' rather than an empty row");
  assert.doesNotMatch(spo, /data-trait/);
  for (const nothing of [null, undefined, {}, { id: "nobody" }]) assert.match(coachStyleHtml(nothing, "en"), /data-coach-style/);
});

test("the market card shows the block under the coach's style line, in Chinese like the rest of the card", () => {
  const offer = { ...coach("thibs-2011-chi"), hireCost: 100 };
  const html = coachMarketCardHtml(offer, 500, null);
  assert.match(html, /data-coach-style/);
  assert.match(strip(html), /实测：第一核心场均 39\.1 分钟/);
  assert.ok(html.indexOf("data-coach-style") > html.indexOf("擅长"), "after the specialty, before the tactic book");
  assert.ok(html.indexOf("data-coach-style") < html.indexOf("战术板"));
});

test("the My Team coaching seat shows the same block, in the player's language, under the coach's name and specialty", () => {
  const card = coach("pop-2003-sas");
  const seat = (lang) => coachSection({ coach: { card, profile: { philosophy: "balanced" } }, owned: [card], lang });
  assert.match(seat("zh"), /data-coach-style/);
  assert.match(strip(seat("zh")), /2003 SAS 实测：第一核心场均 39\.3 分钟.*轮换深 历史实测\+设计.*风格只改变用人和节奏/);
  assert.match(strip(seat("en")), /2003 SAS, measured: first man 39\.3 min a game.*deep rotation measured \+ designed.*not how strong the team is/);
});
