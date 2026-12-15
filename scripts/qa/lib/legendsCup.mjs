// Shared QA steps for the Legends Cup: a clean first-run browser state, and "start a 4-team cup".
export async function freshHome(page, base) {
  await page.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen"));
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 120000 });
  await page.evaluate(() => { const g = localStorage.getItem("cls_guide_first_run_v1"); localStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", g); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#screen-home.active");
}
export async function startFourTeamCup(page) {
  await page.evaluate(() => document.querySelector('.mode-card[data-mode="tournament"]').click());
  await page.waitForSelector("#legends-body .lc-card");
  await page.click('[data-lc-team="2001-LAL"]');
  await page.click('[data-lc-size="4"]');
  await page.click("[data-lc-start]");
  await page.waitForSelector("[data-lc-play]");
}
export async function playCupGameToTheCourt(page) {
  await page.click("[data-lc-play]");
  await page.waitForSelector("#screen-setup.active");
  await page.click("#btn-setup-confirm");
  await page.waitForSelector("#screen-game.active", { timeout: 30000 });
}
