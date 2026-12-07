import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLAYERS, cardForRow, overall } from "../js/data/players.js";
import { COACHES } from "../js/data/coaches.js";
import { listBuyableSkillPacks, skillRarity } from "../js/data/skills.js";
import { PREMIUM_KINDS, refreshPremium } from "../js/career/premiumMarket.js";
import { premiumPanelHtml, blockerText, BAND_NOTE } from "../js/ui/premiumMarketView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
if (!PLAYERS.length) PLAYERS.push(...ROWS.map(cardForRow));
const lcg = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); };
const career = (gold, extra = {}) => ({ kind: "career", gold, team: { players: [] }, used: new Set(), ...extra });
const CJK = /[\u3400-\u9fff]/;
const buttons = (html, attr) => [...html.matchAll(new RegExp(`<button[^>]*${attr}="([^"]+)"([^>]*)>`, "g"))].map((m) => ({ id: m[1], disabled: /\bdisabled\b/.test(m[2]) }));

test("outside the Gold League market there is no panel", () => {
  assert.equal(premiumPanelHtml({ kind: "duel", gold: 999 }, "zh"), "");
  assert.equal(premiumPanelHtml(null, "zh"), "");
});

test("all six kinds are listed with their fee and what is left after paying; players live in the featured section", () => {
  const html = premiumPanelHtml(career(2000), "zh");
  for (const [kind, k] of Object.entries(PREMIUM_KINDS)) {
    assert.ok(html.includes(`data-prem-refresh="${kind}"`), kind);
    assert.ok(html.includes(`刷新 ¤${k.fee}`) && html.includes(`刷新后剩余 ¤${2000 - k.fee}`), kind);
    assert.ok(html.includes(BAND_NOTE[kind].zh) && html.includes(`保底 ${k.count} 张`), kind);
  }
  assert.ok(html.includes("不代表这个人真实获得过全明星、名人堂"), "the band is a game class, not a real honour");
  assert.ok(html.includes("特别招募") && html.includes("普通刷新"), "a premium refresh is an ordinary refresh plus one featured card");
  assert.ok(buttons(html, "data-prem-refresh").every((b) => !b.disabled));
});

test("the featured section: player refreshes live in 特别招募, one card each, above the coach/skill panel", () => {
  const c = career(5000);
  refreshPremium(c, "player_allstar", { rng: lcg(2) });
  refreshPremium(c, "player_legend", { rng: lcg(2) });
  const html = premiumPanelHtml(c, "zh");
  assert.ok(html.includes("特别招募") && html.includes("本次高级刷新额外提供"));
  const featured = html.split('data-prem-group="featured"')[1].split('data-prem-group=')[0];
  assert.ok(featured.includes('data-prem-refresh="player_allstar"') && featured.includes('data-prem-refresh="player_legend"'));
  assert.equal(buttons(featured, "data-prem-buy").length, 2, "one featured card per player kind");
  assert.ok(!html.includes('data-prem-group="player"'), "players left the panel groups");
  assert.ok(html.indexOf("特别招募") < html.indexOf("教练"), "featured sits above the coach/skill panel");
});

test("no gold: every refresh is off and says why; the panel does not pretend", () => {
  const html = premiumPanelHtml(career(10), "zh");
  const b = buttons(html, "data-prem-refresh");
  assert.equal(b.length, 6);
  assert.ok(b.every((x) => x.disabled));
  assert.ok(html.includes("金币不足：这次刷新要 ¤50"));
});

test("the fee is payable but nothing in the band is: the refresh is off and the message names the cheapest and what you would have", () => {
  const fee = PREMIUM_KINDS.player_legend.fee;
  const html = premiumPanelHtml(career(fee + 10), "zh");
  const row = html.split('data-prem-kind="player_legend"')[1].split('data-prem-kind=')[0];
  assert.ok(/disabled/.test(row.split("</button>")[0]));
  assert.ok(row.includes("所以不收费") && row.includes(`刷新后只剩 ¤10`) && /最便宜 ¤\d+/.test(row));
});

test("band exhausted is said plainly, and charged nothing", () => {
  const html = premiumPanelHtml(career(5000), "zh", { pool: [] });
  assert.ok(html.includes("这一档已经没有可招募的人选，不收费"));
});

test("a stored offer shows real cards with price; unaffordable ones are flagged and cannot be bought", () => {
  const c = career(1500);
  const r = refreshPremium(c, "player_legend", { rng: lcg(4) });
  assert.ok(r.ok);
  c.gold = 5; // the cards are now out of reach
  const html = premiumPanelHtml(c, "zh");
  const buys = buttons(html, "data-prem-buy");
  assert.equal(buys.length, PREMIUM_KINDS.player_legend.count);
  assert.ok(buys.every((b) => b.disabled) && html.includes("买不起"));
  for (const x of r.offer.items) assert.ok(html.includes(`¤${x.price}`) && html.includes(`OVR ${overall(x.item)}`));
  c.gold = 5000;
  assert.ok(buttons(premiumPanelHtml(c, "zh"), "data-prem-buy").every((b) => !b.disabled));
});

test("a full roster turns player buys off with the reason (coaches and skills are unaffected)", () => {
  const c = career(3000);
  refreshPremium(c, "player_allstar", { rng: lcg(2) });
  refreshPremium(c, "skill_premium", { rng: lcg(2) });
  const html = premiumPanelHtml(c, "zh", { rosterFull: true });
  const buys = buttons(html, "data-prem-buy");
  assert.ok(buys.filter((b) => b.id.startsWith("player_allstar:")).every((b) => b.disabled));
  assert.ok(buys.filter((b) => b.id.startsWith("skill_premium:")).every((b) => !b.disabled));
  assert.ok(html.includes("名单已满 12 人"));
});

test("names and text from data are escaped (a crafted card cannot inject markup)", () => {
  const evil = { ...PLAYERS.find(PREMIUM_KINDS.player_legend.inBand), id: "evil-1", bref: "evil01", name: '<img src=x onerror="alert(1)">' };
  const c = career(5000);
  refreshPremium(c, "player_legend", { rng: lcg(1), pool: [evil] });
  const html = premiumPanelHtml(c, "zh", { pool: [evil] });
  assert.ok(!html.includes("<img") && html.includes("&lt;img"));
});

test("English is English: no Chinese in the panel, the reasons or the cards", () => {
  const c = career(3000);
  for (const k of ["player_allstar", "coach_famous", "skill_premium", "skill_legend"]) refreshPremium(c, k, { rng: lcg(9) });
  const html = premiumPanelHtml(c, "en");
  const hit = html.match(CJK);
  assert.equal(hit, null, `Chinese left in the English panel near: ${hit && html.slice(Math.max(0, hit.index - 40), hit.index + 40)}`);
  assert.equal(blockerText("short", { fee: 50, cheapest: 400, left: 10 }, "en").match(CJK), null);
  for (const code of ["fee", "band-exhausted", "not-career"]) assert.equal(blockerText(code, { fee: 1 }, "en").match(CJK), null, code);
  assert.equal(blockerText(null, {}, "zh"), null);
});

test("coach and skill cards carry the right facts (tier band, rarity)", () => {
  const c = career(4000);
  refreshPremium(c, "coach_legend", { rng: lcg(1) });
  refreshPremium(c, "skill_legend", { rng: lcg(1) });
  const html = premiumPanelHtml(c, "zh");
  assert.equal(buttons(html, "data-prem-buy").length, 1 + PREMIUM_KINDS.skill_legend.count);
  assert.ok(COACHES.some((x) => html.includes(x.name)), "a coach name is shown");
  assert.ok(listBuyableSkillPacks().some((p) => ["legendary", "mythic"].includes(skillRarity(p))));
});

test("no card of any kind ever prints a JS accident (object / undefined / NaN), in either language", () => {
  for (const lang of ["zh", "en"]) {
    const c = career(9000);
    for (const kind of Object.keys(PREMIUM_KINDS)) refreshPremium(c, kind, { rng: lcg(3) });
    const html = premiumPanelHtml(c, lang);
    assert.ok(!/\[object|undefined|NaN|null/.test(html), `${lang}: ${html.match(/.{30}(\[object|undefined|NaN|null).{20}/)?.[0]}`);
  }
});

test("a coach card says season, team, record and style, not just a name", () => {
  const c = career(4000);
  const r = refreshPremium(c, "coach_famous", { rng: lcg(1) });
  const co = r.offer.items[0].item;
  const html = premiumPanelHtml(c, "zh");
  assert.ok(html.includes(`${co.record.wins}-${co.record.losses}`) && html.includes(String(co.season)) && html.includes(co.style));
  assert.ok(premiumPanelHtml(c, "en").includes(co.styleEn));
});

test("B213: a premium coach card shows his style and a compare toggle; players and skills have none; without a selection set there is no toggle", () => {
  const c = career(3000);
  refreshPremium(c, "player_allstar", { rng: lcg(5), pool: PLAYERS }); // the pool option is the player library: coaches and skills have their own
  for (const kind of ["coach_famous", "coach_legend", "skill_premium"]) refreshPremium(c, kind, { rng: lcg(5) });
  const coachIds = ["coach_famous", "coach_legend"].map((k) => c.premium?.[k]?.items?.[0]?.id ?? null).filter(Boolean);
  assert.equal(coachIds.length, 2, "both coach shelves hold a coach");
  const html = premiumPanelHtml(c, "zh", { compared: new Set([coachIds[0]]) });
  const section = (kind) => html.split(`data-prem-kind="${kind}"`)[1].split("data-prem-kind=")[0];
  for (const kind of ["coach_famous", "coach_legend"]) {
    const s = section(kind);
    assert.ok(s.includes("data-coach-style"), `${kind}: the style block`);
    assert.ok(/data-compare-coach="[^"]+"/.test(s), `${kind}: the compare toggle`);
  }
  assert.match(section("coach_famous"), new RegExp(`data-compare-coach="${coachIds[0]}"[^>]*aria-pressed="true"`), "the picked coach reads pressed");
  assert.match(section("coach_legend"), new RegExp(`data-compare-coach="${coachIds[1]}"[^>]*aria-pressed="false"`));
  for (const kind of ["player_allstar", "skill_premium"]) assert.ok(!section(kind).includes("data-compare-coach") && !section(kind).includes("data-coach-style"), `${kind}: nothing coach-shaped`);
  assert.ok(!premiumPanelHtml(c, "zh").includes("data-compare-coach"), "no selection set given: no toggle (callers that do not compare are unchanged)");
  const en = premiumPanelHtml(c, "en", { compared: new Set() });
  const blocks = en.match(/data-coach-style[\s\S]*?<\/small>/g) || [];
  assert.equal(blocks.length, 2, "one style block per premium coach");
  assert.ok(blocks.every((b) => !CJK.test(b.replace(/<[^>]+>/g, " "))), "English style block has no Chinese left");
  assert.match(en, /aria-pressed="false"><span class="ct-on">✓ In comparison<\/span><span class="ct-off">Compare<\/span>/, "an unpicked coach reads Compare");
});
