// Browser smoke for Task B (skill-preparation stages + one-time mastery feedback) on the real Reborn screen behind ?exp=skilltree, with REAL clicks:
// the stage line follows each fragment, the last prepared fragment says "preparation complete" once, taking a prepared skill quotes what the preparation covered and
// charges only the rest, the banner is not a dialog (nothing blocks), a reload does not repeat it while the source stays on the skill, English has no Chinese, no overflow.
// Usage: node scripts/qa/reborn-skill-stage.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/skill-stage";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const HAN = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
let failed = 0;
const check = (label, ok, detail = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); };
const browser = await chromium.launch({ executablePath: EXE });
const balance = (page) => page.$eval("[data-testid=skill-tree] [data-fragment-balance]", (el) => Number(el.textContent)).catch(() => null);
const stageOf = (page, id) => page.$eval(`[data-skill="${id}"] [data-testid=skill-stage]`, (el) => ({ stage: el.dataset.stage, text: el.textContent.trim() })).catch(() => null);
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3"))?.reborn?.player || {});
const resume = async (page) => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-testid=skill-tree]", { timeout: 20000 });
};

async function session(width, height, tag) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  let dialogs = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { dialogs += 1; d.accept(); });
  await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`${BASE}${BASE.includes("?") ? "&" : "?"}exp=skilltree&reborn-seed=stage-${tag}`, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("courtside.lang", l);
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    const account = { id: "qa-stage", name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [] };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
    localStorage.setItem("cls_active_account", "qa-stage");
  }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector(".reborn-create", { timeout: 20000 });
  await page.click('[data-reborn-destiny="historical"]');
  await page.waitForSelector(".reborn-create-pick", { timeout: 10000 });
  await page.click(".reborn-create-pick");
  await page.click(".reborn-create-confirm");
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("cls_root_v3"));
    root.reborn.player.fragments = { balance: 9, history: [] };
    localStorage.setItem("cls_root_v3", JSON.stringify(root));
  });
  await resume(page);

  // 1. a skill he cannot take yet: real clicks, the stage line follows
  const target = await page.$eval("[data-prep-tree]", (el) => el.dataset.prepTree).catch(() => null);
  check(`${tag} a locked skill offers an invest button`, !!target, target);
  await page.locator(`[data-skill="${target}"]`).scrollIntoViewIfNeeded();
  await page.click(`[data-prep-tree="${target}"]`);
  const first = await stageOf(page, target);
  check(`${tag} after one fragment the stage is "preparing"`, first?.stage === "preparing", JSON.stringify(first));
  if (LANG === "en") check(`${tag} the stage line is English`, !HAN.test(first?.text || ""), first?.text);
  const cost = await page.$eval(`[data-skill="${target}"] [data-testid=skill-prep]`, (el) => Number(el.dataset.cost));
  for (let i = 1; i < cost; i += 1) await page.click(`[data-prep-tree="${target}"]`);
  const done = await stageOf(page, target);
  check(`${tag} the whole price in: waiting for the rating / the earlier skill`, ["waiting-ability", "waiting-prerequisite", "ready"].includes(done?.stage), JSON.stringify(done));
  const completed = await page.$$eval(`[data-testid=skill-prep-completed][data-skill="${target}"]`, (els) => els.length);
  check(`${tag} the last fragment says "preparation complete" once`, completed === 1, String(completed));
  check(`${tag} no dialog opened: the feedback is a line, not a pop-up`, dialogs === 0, String(dialogs));
  const bannerText = await page.$eval("[data-testid=skill-mastery-banner]", (el) => el.textContent);
  if (LANG === "en") check(`${tag} the banner has no Chinese`, !HAN.test(bannerText), bannerText.slice(0, 90));

  // 2. a skill he can take, with part of its price already prepared: taking it quotes the preparation and charges only the rest
  const takeable = await page.$eval('[data-state="available"]', (el) => el.dataset.skill).catch(() => null);
  if (takeable) {
    const tier = await page.$eval(`[data-skill="${takeable}"]`, (el) => Number(el.dataset.tier));
    await page.evaluate(([id]) => {
      const root = JSON.parse(localStorage.getItem("cls_root_v3"));
      const p = root.reborn.player;
      p.skillPrep = { version: 1, byId: { ...(p.skillPrep?.byId || {}), [id]: { paid: 1 } } };
      p.fragments = { ...p.fragments, balance: p.fragments.balance - 1 };
      localStorage.setItem("cls_root_v3", JSON.stringify(root));
    }, [takeable]);
    await resume(page);
    const before = await balance(page);
    await page.locator(`[data-skill="${takeable}"]`).scrollIntoViewIfNeeded();
    await page.click(`[data-unlock-tree="${takeable}"]`);
    const after = await balance(page);
    const price = [0, 2, 4, 8][tier] ?? null;
    check(`${tag} taking the prepared skill charges only what was left`, price === null || before - after === price - 1, `${before} -> ${after}, tier ${tier}`);
    const mastered = await page.$eval(`[data-testid=skill-mastered][data-skill="${takeable}"]`, (el) => el.textContent).catch(() => null);
    check(`${tag} the mastery line shows up: name, effect, source, what the preparation covered`, !!mastered && /1/.test(mastered) && (LANG === "en" ? /unlocked with fragments/.test(mastered) : /碎片解锁/.test(mastered)), mastered);
    if (LANG === "en") check(`${tag} the mastery line has no Chinese`, !HAN.test(mastered || ""), mastered);
    const source = await page.$eval(`[data-skill="${takeable}"] [data-testid=skill-source]`, (el) => el.textContent).catch(() => null);
    check(`${tag} the owned skill carries its source`, !!source, source);
    const ledger = (await saved(page)).skillTree?.unlocked?.filter((u) => u.skillId === takeable) || [];
    check(`${tag} the skill is in the ledger exactly once, source tree`, ledger.length === 1 && ledger[0].source === "tree", JSON.stringify(ledger));
    await page.screenshot({ path: `${OUT}/${tag}-mastered.png` });
    // the two things this feature adds, captured on their own (the full-page frame above scrolls past the banner)
    await page.locator("[data-testid=skill-mastery-banner]").scrollIntoViewIfNeeded().catch(() => {});
    await page.locator("[data-testid=skill-mastery-banner]").screenshot({ path: `${OUT}/${tag}-banner.png` }).catch(() => {});
    await page.locator(`[data-testid=skill-tree] li[data-skill="${takeable}"]`).screenshot({ path: `${OUT}/${tag}-owned-row.png` }).catch((e) => console.log("owned-row screenshot:", String(e.message).split("\n")[0]));
    await resume(page);
    const again = await page.$$eval("[data-testid=skill-mastered]", (els) => els.length);
    check(`${tag} a refresh does not repeat the mastery line`, again === 0, String(again));
    const source2 = await page.$eval(`[data-skill="${takeable}"] [data-testid=skill-source]`, (el) => el.textContent).catch(() => null);
    check(`${tag} but the source stays on the skill after the refresh`, !!source2, source2);
    check(`${tag} the balance survived the refresh`, (await balance(page)) === (await saved(page)).fragments.balance);
  } else {
    console.log(`SKIP ${tag} no takeable skill for this hero (mastery path covered by the unit tests)`);
  }
  check(`${tag} no horizontal overflow`, await noOverflow(page));
  check(`${tag} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await page.close();
}

await session(1440, 900, `${LANG}-desktop`);
await session(390, 844, `${LANG}-mobile`);
await browser.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
