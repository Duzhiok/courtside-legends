// B219 C browser check: a free awakening waiting behind a full card, the shelf that frees the slot, and the awakening firing in a REAL game.
//   fresh run          no shelf panel at all (the panel exists only when something waits or is shelved)
//   injected state     seven learned skills fill the card + one finished awakening waits  ->  the panel names it, lists what can be shelved, and says the card is 7/7
//   REAL click         shelve one  ->  it moves to the shelf (still mastered), the card is 6/7, the save and a reload keep it
//   REAL game          one game with real minutes  ->  the waiting awakening FIRES (a slot was free), the card is 7/7 again, "bring back" is disabled with the reason
// Usage: node scripts/qa/reborn-shelf.mjs [out=/tmp/cls-qa/shelf] [base=http://127.0.0.1:5191/] [lang=en|zh] [viewport=desktop|mobile]
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { CJK, EXE, playOne, startReborn } from "./lib/reborn.mjs";
import { AWAKENING_RULES } from "../../js/career/player/signatureAwakening.js";
import { SKILL_PACKS, canRetainSkill, isLearnableSkill, nonDuoSkillCount, skillSlotsFull } from "../../js/data/skills.js";
import { buildPlayerCard } from "../../js/reborn/identity.js";

const OUT = process.argv[2] || "/tmp/cls-qa/shelf";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] || "en";
const VIEW = process.argv[5] || "desktop";
const [width, height] = VIEW === "mobile" ? [390, 844] : [1440, 900];
const tag = `${LANG}-${VIEW}`;
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
let fails = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${tag}: ${name}${ok ? "" : ` — ${detail}`}`); if (!ok) fails += 1; };
const root = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3")).reborn);
const resume = async (page) => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('.home-tab[data-category="career"]', { timeout: 20000 });
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
};
const panel = (page) => page.evaluate(() => {
  const el = document.querySelector("[data-testid=shelf]");
  if (!el) return null;
  const q = (s) => [...el.querySelectorAll(s)];
  return {
    text: el.textContent, heading: el.querySelector("h3")?.textContent || "", waiting: el.querySelector("[data-testid=shelf-waiting]")?.textContent || "",
    candidates: q("[data-testid=shelf-candidates] li").map((li) => li.dataset.skill), shelved: q("[data-testid=shelf-list] li").map((li) => li.dataset.skill),
    unshelve: q("[data-shelf=unshelve]").map((b) => ({ disabled: b.disabled, title: b.title, text: b.textContent.trim(), h: b.getBoundingClientRect().height })),
    shelveH: q("[data-shelf=shelve]").map((b) => b.getBoundingClientRect().height),
  };
});

const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "shelf-qa", accountId: "qa-shelf" });

check("a fresh run has no shelf panel", (await panel(page)) === null);

// The injected state, computed on THIS hero's real body (his ratings decide which skills he can hold and which awakening is only missing a slot).
const r0 = await root(page);
const year = r0.season?.year || 1997;
const body = buildPlayerCard(r0.identity, ROWS, { growth: r0.player.growth, season: year });
const innate = new Set(body.skills || []);
const holdable = Object.keys(SKILL_PACKS).filter((id) => !innate.has(id) && isLearnableSkill(id) && canRetainSkill(body, id));
const target = AWAKENING_RULES.find((rule) => holdable.includes(rule.skillId) && rule.abilityMet(body))?.skillId;
const seven = holdable.filter((id) => id !== target).slice(0, 7 - innate.size);
check("fixture: this hero can hold a full card and the awakening", !!target && seven.length === 7 - innate.size, `target ${target}, seven ${seven.length}`);
await page.evaluate(([ids, tgt, y]) => {
  const rootSave = JSON.parse(localStorage.getItem("cls_root_v3"));
  const r = rootSave.reborn;
  r.player.awakening = { version: 1, season: y, form: [], ready: [{ skillId: tgt, evidence: {} }], awakened: ids.map((skillId, i) => ({ skillId, source: "awakened", game: i + 1, season: y - 1, evidence: {} })) };
  r.player.coachTrust = 85; // a starter: the next game has real minutes (the evidence needs 8)
  localStorage.setItem("cls_root_v3", JSON.stringify(rootSave));
}, [seven, target, year]);
await resume(page);

const start = await panel(page);
check("the panel appears: a free awakening is waiting behind a full card", !!start && start.waiting.length > 0, start?.text.slice(0, 120));
check("it says 7 of 7 slots", /7\/7/.test(start?.heading || ""), start?.heading);
check("it lists exactly what he can shelve (the learned skills on the card)", JSON.stringify(start?.candidates.sort()) === JSON.stringify([...seven].sort()), `${start?.candidates} vs ${seven}`);
if (LANG === "en") check("English is English", !CJK.test(start?.text || ""), start?.text.match(CJK)?.[0]);
check("the shelve buttons are real tap targets (44px)", (start?.shelveH.length || 0) > 0 && start.shelveH.every((h) => h >= 44), `${start?.shelveH}`);
await page.locator("[data-testid=shelf]").scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/${tag}-waiting.png` });
check("the page fits the screen", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

const victim = start.candidates[0];
await page.click(`[data-shelf="shelve"][data-skill="${victim}"]`);
const after = await panel(page);
const saved = await root(page);
check("shelved: it moves to the shelf, the card is 6/7, and it is no longer offered for shelving", after.shelved.join() === victim && /6\/7/.test(after.heading) && !after.candidates.includes(victim), `${after.shelved} ${after.heading}`);
check("shelved: the save holds it and no fragment moved", (saved.player.skillShelf?.ids || []).join() === victim && saved.player.fragments?.balance === r0.player.fragments?.balance, JSON.stringify(saved.player.skillShelf));
check("shelved: it is still in the awakening record (mastered, not forgotten)", saved.player.awakening.awakened.some((a) => a.skillId === victim));
await resume(page);
const reloaded = await panel(page);
check("a reload keeps the shelf", reloaded?.shelved.join() === victim, `${reloaded?.shelved}`);
await page.locator("[data-testid=shelf]").scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/${tag}-shelved.png` });

// One REAL game with real minutes: the waiting awakening must fire into the slot that is free.
let fired = false;
for (let g = 0; g < 6 && !fired; g++) {
  await playOne(page);
  const now = await root(page);
  fired = now.player.awakening.awakened.some((a) => a.skillId === target);
}
const end = await root(page);
check("the waiting awakening FIRED in a real game", fired, `awakened ${end.player.awakening.awakened.map((a) => a.skillId)}`);
check("it left the waiting list", !end.player.awakening.ready.some((x) => x.skillId === target));
const last = await panel(page);
check("the card is 7/7 again and the shelved skill is still on the shelf", /7\/7/.test(last?.heading || "") && last.shelved.join() === victim, `${last?.heading} ${last?.shelved}`);
check("bringing it back is disabled, with the reason", last?.unshelve[0]?.disabled === true && last.unshelve[0].title.length > 5 && last.unshelve[0].h >= 44, JSON.stringify(last?.unshelve));
if (LANG === "en") check("English is English after the game", !CJK.test(last?.text || ""), last?.text.match(CJK)?.[0]);
await page.locator("[data-testid=shelf]").scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/${tag}-after-game.png` });
check("no page errors", errors.length === 0, errors.join(" | "));
check("(fixture sanity) the injected skills really filled the card", nonDuoSkillCount({ skills: [...innate, ...seven] }) === 7 && skillSlotsFull({ skills: [...innate, ...seven] }));
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);
