// B197 — full backup / restore in a real browser: export through the real button, import an OLDER backup over a Reborn career that is
// 3 games ahead, reload, and the restored career must be the backup's and playable. (This does not exercise the beforeunload gate - for a
// Reborn career the unload hook writes nothing; see backup-restore-career.mjs and the design doc "Known gap".)
//   1. play a Reborn career 1 game -> export a full backup through the real button (a real download)
//   2. play 2 more games (storage and memory are now "ahead" of the backup)
//   3. My World: choose the backup -> review shows the contents and what would be replaced; step 1 downloads the CURRENT data;
//      step 2 replaces; the page reloads
//   4. after the reload the career is back to 1 game (not 3), it is playable, and the before-import file holds the 3-game state
//   5. refusals: a damaged file and a non-backup change nothing; a forged file naming a cloud-token key is refused
// Usage: node scripts/qa/backup-restore.mjs [lang=en] [width=390] [height=844] [outDir] [baseUrl]
/* global localStorage, document, window */
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { EXE, CJK, playOne, startReborn, visible } from "./lib/reborn.mjs";
import { SEASON_HUB_BASE, homeActive, noOverflow, textContrast } from "./lib/page.mjs";

const LANG = process.argv[2] || "en";
const W = Number(process.argv[3] || 390);
const H = Number(process.argv[4] || 844);
const OUT = process.argv[5] || `/tmp/cls-qa/backup-${LANG}-${W}`;
const BASE = process.argv[6] || "http://127.0.0.1:5191/";
mkdirSync(OUT, { recursive: true });

const out = [];
const check = (label, ok, detail = "") => { out.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); };

/** Every key the page has, as a plain object. */
const dump = (page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
const games = (dumped) => JSON.parse(dumped.cls_root_v3 || "null")?.reborn?.player?.seasonLog?.length ?? null;
const openWorld = async (page) => {
  if (await visible(page, "#btn-reborn-back")) await page.click("#btn-reborn-back"); // the SPA keeps the career in memory
  await page.click('.home-tab[data-category="world"]');
  await page.waitForSelector("[data-backup-panel]", { timeout: 10000 });
};
const download = async (page, click) => {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), click()]);
  const path = `${OUT}/${dl.suggestedFilename()}`;
  await dl.saveAs(path);
  return { path, name: dl.suggestedFilename(), text: readFileSync(path, "utf8") };
};
const panelText = (page) => page.$eval("[data-backup-panel]", (el) => el.textContent.replace(/\s+/g, " ").trim());

const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width: W, height: H, seedName: `bk-${LANG}` });

// 1. one game, then export through the real button
await playOne(page);
const afterOne = await dump(page);
check("setup: one game is in storage", games(afterOne) === 1, `games=${games(afterOne)}`);
await openWorld(page);
const depth = await page.$eval("[data-backup-panel]", (el) => Math.round((el.getBoundingClientRect().top + window.scrollY) / window.innerHeight * 10) / 10);
console.log(`NOTE panel sits ${depth} screens down the My World page`);
await page.$eval("[data-backup-jump]", (el) => el.scrollIntoView({ block: "center" }));
const jumpTop = await page.$eval("[data-backup-jump]", (el) => Math.round(el.getBoundingClientRect().top + window.scrollY));
check("a 'Back up your progress' entry is near the TOP of My World", jumpTop < 900, `y=${jumpTop}px`);
await page.evaluate(() => window.scrollTo(0, 0));
check("clicking it brings the panel into view", await (async () => { await page.click("[data-backup-jump]"); await page.waitForTimeout(900); return page.$eval("[data-backup-panel]", (el) => { const r = el.getBoundingClientRect(); return r.top < window.innerHeight * 0.6 && r.bottom > 0; }); })());
const panelIdle = await panelText(page);
check("My World shows the Saves & data panel with this device's contents", /QA/.test(panelIdle) && /Reborn/.test(panelIdle), panelIdle.slice(0, 160));
const exported = await download(page, () => page.click('[data-backup-action="export"]'));
const backup = JSON.parse(exported.text);
check("export: a real file with the expected name", /^courtside-legends-backup-\d{4}-\d\d-\d\d-\d\d-\d\d-\d\d\.json$/.test(exported.name), exported.name);
check("export: holds the account store and the root save", "cls_accounts_v1" in backup.entries && "cls_root_v3" in backup.entries, Object.keys(backup.entries).join(","));
check("export: no preference, no cloud secret, no write-ahead copy", Object.keys(backup.entries).every((k) => !/cloud|courtside\.lang|cls_exp|_tmp|_backup$/.test(k)), Object.keys(backup.entries).join(","));
check("export: the saved career is the 1-game state", games({ cls_root_v3: backup.entries.cls_root_v3 }) === 1);
check("export: a confirmation is shown", /exported|导出/.test(await panelText(page)));

// 2. get ahead of the backup: two more games
await page.click('.home-tab[data-category="career"]');
await page.click('[data-career-identity="player"]');
await page.waitForSelector("[data-play]", { timeout: 20000 });
await playOne(page);
await playOne(page);
const ahead = await dump(page);
check("setup: storage is now 3 games ahead of the backup", games(ahead) === 3, `games=${games(ahead)}`);

// 3. import the OLD backup while the 3-game career is still in memory
// no reload here: the page still holds the 3-game career in memory, which is exactly what must not be written back
await openWorld(page);
await page.setInputFiles("[data-backup-file]", exported.path);
await page.waitForSelector('[data-backup-stage="review"]', { timeout: 10000 });
const review = await panelText(page);
check("review: names the backup contents", /Reborn/.test(review) && /exported|导出于/.test(review), review.slice(0, 200));
check("review: says what will be replaced", /gone|消失|replaces|替换/.test(review), review.slice(0, 260));
check("review: no way to overwrite before saving current data", !(await visible(page, '[data-backup-action="confirm"]')) && (await visible(page, '[data-backup-action="save-first"]')));
check("review: nothing written yet (still the 3-game career)", games(await dump(page)) === 3);
if (LANG === "en") check("English review panel has no CJK", !CJK.test(review), review.match(CJK)?.[0] || "");
await page.$eval("[data-backup-panel]", (el) => el.scrollIntoView({ block: "start" }));
await page.screenshot({ path: `${OUT}/review.png` });
check("no horizontal overflow on the review", await noOverflow(page));
const low = await textContrast(page, "[data-backup-panel]", { under: SEASON_HUB_BASE });
check("every visible word in the review panel has AA contrast", low.length === 0, low.join(" | "));
const tapHeights = await page.$$eval("[data-backup-panel] .btn", (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
check("buttons are at least 44px tall", tapHeights.length > 0 && tapHeights.every((h) => h >= 44), tapHeights.join(","));

const before = await download(page, () => page.click('[data-backup-action="save-first"]'));
check("step 1 downloads the CURRENT data under a before-import name", /before-import/.test(before.name), before.name);
check("the before-import file holds the 3-game state (nothing was lost)", games({ cls_root_v3: JSON.parse(before.text).entries.cls_root_v3 }) === 3);
await page.waitForSelector('[data-backup-stage="saved"]');
check("step 2 now offers the confirmation", await visible(page, '[data-backup-action="confirm"]'));
await page.$eval("[data-backup-panel]", (el) => el.scrollIntoView({ block: "start" }));
await page.screenshot({ path: `${OUT}/saved.png` });

await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 20000 }), page.click('[data-backup-action="confirm"]')]);
await homeActive(page);
await page.waitForTimeout(2500); // let boot-time and unload-time writers have their say
const restored = await dump(page);
check("AFTER RELOAD the career is the backup's 1 game, not the 3 that were in memory", games(restored) === 1, `games=${games(restored)}`);
check("the account store is the backup's", JSON.parse(restored.cls_accounts_v1).accounts.length === JSON.parse(backup.entries.cls_accounts_v1).accounts.length);
check("preferences survived the import", restored["courtside.lang"] === LANG);
check("no stale write-ahead copy remains", !("cls_root_v3_tmp" in restored) && !("cls_root_v3_backup" in restored));

// 4. the restored career is a real, playable career
await page.click('.home-tab[data-category="career"]');
await page.click('[data-career-identity="player"]');
await page.waitForSelector("[data-play]", { timeout: 20000 });
await playOne(page);
check("the restored career plays on: game 2 is logged", games(await dump(page)) === 2, `games=${games(await dump(page))}`);

// 5. refusals change nothing
await openWorld(page);
const snapshot = JSON.stringify(await dump(page));
const damaged = JSON.parse(exported.text);
damaged.entries.cls_active_account = "someone-else";
writeFileSync(`${OUT}/damaged.json`, JSON.stringify(damaged));
writeFileSync(`${OUT}/not-a-backup.json`, "{\"hello\":\"world\"}");
const forged = JSON.parse(exported.text);
forged.entries.cls_cloud_session_v1 = "{\"access_token\":\"x\"}";
writeFileSync(`${OUT}/forged.json`, JSON.stringify(forged));
for (const [file, pattern, label] of [["damaged.json", /damaged|损坏/, "a damaged file"], ["not-a-backup.json", /not a Courtside|不是本游戏/, "a file that is not a backup"], ["forged.json", /damaged|损坏|may not be imported|不允许/, "a forged file naming a cloud token"]]) {
  await page.setInputFiles("[data-backup-file]", `${OUT}/${file}`);
  // the previous refusal's message is still on screen: wait for THIS file's message, not just for any message
  await page.waitForFunction((src) => new RegExp(src).test(document.querySelector("[data-backup-panel]")?.textContent || ""), pattern.source, { timeout: 8000 }).catch(() => {});
  const msg = await panelText(page);
  check(`refused: ${label}, with a reason`, pattern.test(msg), msg.slice(0, 160));
  check(`refused: ${label} changed nothing`, JSON.stringify(await dump(page)) === snapshot);
  check(`refused: ${label} offers no confirm button`, !(await visible(page, '[data-backup-action="confirm"]')));
}
await page.$eval("[data-backup-panel]", (el) => el.scrollIntoView({ block: "start" }));
await page.screenshot({ path: `${OUT}/refused.png` });
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();

console.log(out.join("\n"));
const failed = out.filter((l) => l.startsWith("FAIL")).length;
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
