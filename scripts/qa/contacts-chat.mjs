// B400-R2 (after-game chats with followed men, and the contact network) in a real browser, on a real 1995 managed career WITH the contract rule, through the real buttons:
//  - nothing is offered until the user's club has REALLY played his (the real sim button, no injected schedule or stats);
//  - then his card shows the chat: four real buttons (role is disabled with its reason while the league has too few games to say anything), and skipping writes nothing;
//  - a reload keeps the open chat (it is read off the schedule), taking one uses the night: the block turns into "last chat", the saved career holds exactly ONE chat
//    record, a second click / a reload cannot take it again, and the save has the bond event it gave (read back from the save, not the DOM);
//  - stopping to follow him keeps the bond and puts him in the contacts panel; "Follow again" brings the card back with the same bond;
//  - a later game against his club opens a new chat; asking about his goals either names ONE need (and the card then reads it) or says he kept it to himself;
//  - real text (no NaN/undefined/raw ids), AA contrast, no sideways overflow, chat tap targets measured (>= 44px), desktop and phone, zh and en.
// Nothing here edits the career: the opponent is just read off the saved schedule.
// Usage: node scripts/qa/contacts-chat.mjs [outDir] [baseUrl] [zh|en]   (baseUrl: a port serving THIS worktree: python3 scripts/serve_nocache.py <port>)
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, overflowers, SEASON_HUB_BASE, shoot, textContrast } from "./lib/page.mjs";
import { createContractsCareer, resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/contacts-chat";
const BASE = process.argv[3] || "http://127.0.0.1:5691/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const panel = "#season-development [data-recruiting]";
const textOf = (page, sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, " ").trim());
const openDev = async (page) => {
  await page.click('[data-season-tab="development"]');
  await page.waitForSelector(panel, { timeout: 20000 });
};
const simOne = async (page) => {
  await page.evaluate(() => document.querySelector("#btn-season-sim-one")?.click());
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector("dialog[open] [data-confirm-ok], dialog[open] .btn.primary")?.click());
  await page.waitForTimeout(600);
  await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
  await page.waitForFunction(() => document.querySelector("#season-hub-panel:not([hidden])"), null, { timeout: 20000 });
};

/** Runs IN the page: the saved career's facts this script needs (never written back). */
async function facts() {
  const sr = await import("/js/data/saveRoot.js");
  const players = await import("/js/data/players.js");
  const career = sr.readRootSave(localStorage).leagueCareer;
  const season = career.season;
  const userId = season.userTeamId;
  const next = season.schedule.flat().find((game) => !game.played && (game.homeId === userId || game.awayId === userId));
  const oppId = next ? (next.homeId === userId ? next.awayId : next.homeId) : null;
  const best = oppId ? [...season.teams[oppId].players].sort((a, b) => players.overall(b) - players.overall(a))[0] : null;
  const playedOpp = (id) => season.schedule.flat().filter((game) => game.played && ((game.homeId === userId && game.awayId === id) || (game.awayId === userId && game.homeId === id))).length;
  const rec = career.management?.recruiting;
  return {
    userId, oppId, man: best ? { bref: best.bref, name: best.name } : null, playedOpp: oppId ? playedOpp(oppId) : 0,
    watch: rec?.watch?.map((entry) => entry.bref) ?? null,
    chats: rec?.chats ?? [], known: rec?.known ?? {}, people: rec?.people ?? {},
    bonds: rec?.bonds ?? {},
    manGp: best ? Object.values(season.playerSeason).filter((row) => row.bref === best.bref).reduce((n, row) => n + (row.stats?.gp || 0), 0) : 0,
  };
}

const browser = await chromium.launch({ executablePath: EXE });
const ONLY = process.argv[5]; // optional: "mobile" or "desktop"
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]].filter(([n]) => !ONLY || n === ONLY)) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
  page.setDefaultNavigationTimeout(90000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => { errors.push(`alert: ${d.message()}`); d.accept(); });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.evaluate(createContractsCareer, { contracts: true });
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openDev(page);

  // --- follow the best man of the club the user plays next; nothing to talk about yet ---------------------------------------------------------
  const before = await page.evaluate(facts);
  check("an opponent and a man to follow were found", Boolean(before.man), before.man?.name ?? "");
  await page.selectOption(`${panel} .recruit-pick`, before.man.bref);
  await page.click(`${panel} [data-action="recruit-follow"]`);
  const card = `${panel} [data-recruit-card="${before.man.bref}"]`;
  const chatBox = `${card} [data-chat-open="${before.man.bref}"]`;
  await page.waitForSelector(card, { timeout: 20000 });
  check("no game played yet: no chat is offered", !(await page.$(chatBox)));

  // --- really play his club ---------------------------------------------------------------------------------------------------------------------
  let played = 0;
  for (let i = 0; i < 40 && !played; i += 1) {
    await simOne(page);
    played = (await page.evaluate(facts)).playedOpp;
  }
  const after = await page.evaluate(facts);
  check("the user really played the club of the man he follows (the real sim button)", played > 0 && after.manGp > 0, `games ${played}, his gp ${after.manGp}`);
  await openDev(page);
  check("the chat is offered on his card", Boolean(await page.$(chatBox)));
  check("skipping wrote nothing: the save has no chat record", after.chats.length === 0);
  const opened = await textOf(page, chatBox);
  const choices = await page.$$eval(`${chatBox} [data-action="recruit-chat"]`, (els) => els.map((el) => ({ choice: el.dataset.choice, disabled: el.disabled, h: Math.round(el.getBoundingClientRect().height) })));
  check("four real choices: game, role, future, touch", choices.map((c) => c.choice).join() === "game,role,future,touch", JSON.stringify(choices));
  check("the role choice is disabled with a reason while the league has too few games for a baseline (or is offered when it does)", choices.find((c) => c.choice === "role").disabled ? /没有足够的出场数据|Not enough real games/.test(opened) : true);
  check("the chat buttons are at least 44px tall", Math.min(...choices.map((c) => c.h)) >= 44, `${Math.min(...choices.map((c) => c.h))}px`);
  check("it says skipping is fine and what a chat does not promise", /不聊也行|may skip it/.test(opened) && /不保证|does not always/.test(opened));
  await shoot(page, `${OUT}/${name}-${LANG}-chat-open.png`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openDev(page);
  const spill = await page.evaluate((sel) => {
    const root = document.querySelector(sel).getBoundingClientRect();
    return [...document.querySelectorAll(`${sel} [data-recruit-card], ${sel} .chat-block, ${sel} .chat-choice`)]
      .map((el) => ({ cls: el.className || el.tagName, w: Math.round(el.getBoundingClientRect().width), over: Math.round(el.getBoundingClientRect().right - root.right),
        rootW: Math.round(root.width), cols: getComputedStyle(document.querySelector(sel)).gridTemplateColumns,
        kids: [...document.querySelector(sel).children].map((k) => `${k.tagName}.${k.className}:${Math.round(k.getBoundingClientRect().width)}`),
        parent: `${document.querySelector(sel).parentElement.id}:${getComputedStyle(document.querySelector(sel).parentElement).display}:${Math.round(document.querySelector(sel).parentElement.getBoundingClientRect().width)}` })).filter((x) => x.over > 0).slice(0, 1);
  }, panel);
  check("the cards and the chat block stay inside the panel (no poking out of its right edge)", spill.length === 0, JSON.stringify(spill));
  check("a reload keeps the open chat (it is read off the schedule)", Boolean(await page.$(chatBox)));

  // --- take it: ask about his goals (an acquaintance has read ONE need, so there is one left to tell); the night is used ----------------------
  await page.click(`${chatBox} [data-choice="future"]`);
  await page.waitForFunction((sel) => !document.querySelector(sel), chatBox, { timeout: 20000 });
  const taken = await page.evaluate(facts);
  check("the save holds exactly ONE chat record, for this man and the choice made", taken.chats.length === 1 && taken.chats[0].bref === before.man.bref && taken.chats[0].choice === "future", JSON.stringify(taken.chats));
  const record = taken.chats[0];
  check("asking about goals gives no bond point, and names ONE need only if he opened up (read back from the save)", (taken.bonds[before.man.bref] ?? []).every((e) => e.source !== "chat") && (record.open ? record.needs.length === 1 && (taken.known[before.man.bref]?.needs ?? []).join() === record.needs.join() : record.needs.length === 0 && !taken.known[before.man.bref]), JSON.stringify(record));
  const last = await textOf(page, card);
  check("the card now says what the last chat did", /上次交流|Last chat/.test(last) && (record.open ? /他愿意谈他想要的|told you what he wants/.test(last) : /没有多说|did not say much/.test(last)), last.slice(-220));
  check("the seasons you met are listed once each (a chat is not a second meeting)", !/1995、1995|1995, 1995/.test(last));
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openDev(page);
  check("after a reload the same night cannot be taken again: no open chat, still one record", !(await page.$(chatBox)) && (await page.evaluate(facts)).chats.length === 1);
  await shoot(page, `${OUT}/${name}-${LANG}-chat-done.png`);

  // --- layout, text, contrast -----------------------------------------------------------------------------------------------------------------------
  const all = await textOf(page, panel);
  check("no NaN / undefined / [object / raw ids in the panel", !/NaN|undefined|\[object|null|nothing-new|no-data/.test(all), all.match(/NaN|undefined|\[object|null/)?.[0] ?? "");
  check("the page does not overflow sideways", await noOverflow(page), (await overflowers(page)).join(" | "));
  const low = await textContrast(page, panel, { under: SEASON_HUB_BASE });
  check("text contrast AA in the panel", low.length === 0, JSON.stringify(low.slice(0, 3)));

  // --- stop following: the bond stays, he is a contact -----------------------------------------------------------------------------------------
  await page.click(`${card} [data-action="recruit-unfollow"]`);
  await page.waitForFunction((sel) => !document.querySelector(sel), card, { timeout: 20000 });
  const stopped = await page.evaluate(facts);
  const contact = `#season-development [data-contact="${before.man.bref}"]`;
  check("the watch-list is empty but the bond and his name are still in the save", stopped.watch.length === 0 && (stopped.bonds[before.man.bref] ?? []).length >= 1 && Boolean(stopped.people[before.man.bref]), JSON.stringify(stopped.people));
  check("he is in the contacts panel, which says it is not the watch-list", Boolean(await page.$(contact)) && /不占 8 人的名额|does not use its 8 places/.test(await textOf(page, "#season-development [data-contacts]")));
  check("no chat can be taken with a man you no longer follow", !(await page.$(`#season-development [data-action="recruit-chat"]`)));
  await shoot(page, `${OUT}/${name}-${LANG}-contact.png`);
  await page.click(`${contact} [data-action="recruit-follow-contact"]`);
  await page.waitForSelector(card, { timeout: 20000 });
  const again = await page.evaluate(facts);
  check("following him again brings the card back with the same bond", (again.bonds[before.man.bref] ?? []).length === (stopped.bonds[before.man.bref] ?? []).length && again.watch.includes(before.man.bref));
  check("and he is no longer listed twice", !(await page.$(contact)));

  // --- a later game against his club opens a new chat; ask about his goals -------------------------------------------------------------------
  let reopened = false;
  for (let i = 0; i < 60 && !reopened; i += 1) {
    await simOne(page);
    await openDev(page);
    reopened = Boolean(await page.$(chatBox));
  }
  check("a later real game against his club opens a new chat", reopened);
  if (reopened) {
    const f0 = await page.evaluate(facts);
    const futureBox = await page.$eval(`${chatBox} [data-choice="future"]`, (el) => el.disabled);
    console.log(`INFO second chat: goals ${futureBox ? "disabled (nothing left to tell)" : "offered"}`);
    await page.click(`${chatBox} [data-choice="touch"]`);
    await page.waitForFunction((sel) => !document.querySelector(sel), chatBox, { timeout: 20000 });
    const f = await page.evaluate(facts);
    const second = f.chats.at(-1);
    const events = (f.bonds[before.man.bref] ?? []).filter((e) => e.source === "chat").length;
    check("asking to stay in touch: a yes wrote ONE bond event, a no none (read back from the save)", f.chats.length === 2 && second.choice === "touch" && events === (second.gain === 1 ? 1 : 0) && (f0.bonds[before.man.bref] ?? []).length + second.gain === (f.bonds[before.man.bref] ?? []).length, JSON.stringify(second));
    check("the card says how it went", /答应保持联系|不太想|agreed to stay in touch|not ready/.test(await textOf(page, card)));
    await shoot(page, `${OUT}/${name}-${LANG}-chat-2.png`);
  }
  check("the page does not overflow sideways at the end", await noOverflow(page), (await overflowers(page)).join(" | "));
  check("no page errors or alerts", errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
