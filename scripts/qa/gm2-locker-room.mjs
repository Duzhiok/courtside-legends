// B274 (GM2-S1) in a real browser: a real 1995 managed career is played for real weeks, then ONE injected fact (his season minutes are cut: a
// neglected star) makes the best player ask for a talk. A REAL click promises him minutes; the promise survives a reload; real simulated weeks
// follow; the promise is then judged on the real minutes (kept or broken, whichever the engine's rotation delivers) and shows up settled.
// B275 (GM2-S2), same run: the second-best player's character is turned title-minded (age, winning impact, team spirit) and the club's record is cut to 8 wins (injected facts); he asks
// "what is the plan", a real click promises a reinforcement, a reload keeps it, and 12 real games with no signing break it on the real log.
// B276 (GM2-S3), same run: a healthy man from the end of the bench is made 20 and his minutes are cut to 3 a game (injected facts; his character is NOT injected); he asks for a chance,
// a real click promises 8 minutes, a reload keeps it, and 12 real games judge it on his real minutes.
// Usage: node scripts/qa/gm2-locker-room.mjs [outDir] [baseUrl] [zh|en]
// baseUrl: use a port that serves THIS worktree (python3 scripts/serve_nocache.py <port>); another worktree's server may already hold 127.0.0.1:5191.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, SEASON_HUB_BASE, shoot, textContrast } from "./lib/page.mjs";
import { createCareerInPage, resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/gm2-locker";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
// QA_CHROME: a browser binary under another name, so another session's blanket `pkill -f chrome-headless-shell` cannot close this run mid-test.
const EXE = process.env.QA_CHROME || `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const panel = "#season-development [data-locker-room]";
const confirmDialog = (page) => page.evaluate(() => document.querySelector("dialog[open] [data-confirm-ok], dialog[open] .btn.primary")?.click());
const simWeek = async (page) => {
  await page.evaluate(() => document.querySelector("#btn-season-sim-week")?.click());
  await page.waitForTimeout(500);
  await confirmDialog(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
};
const open = async (page) => {
  await page.click('[data-season-tab="development"]');
  await page.waitForSelector(panel, { timeout: 20000 });
};
const textOf = (page, sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, " ").trim());

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }], ["narrow", { width: 320, height: 640 }], ["wide-phone", { width: 430, height: 932 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
  // Nothing but this server: a headshot request to an outside host that hangs must not hold the boot screen (same line as home-four-spaces.mjs).
  await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => { errors.push(`alert: ${d.message()}`); d.accept(); });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.evaluate(createCareerInPage, {});
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);

  for (let i = 0; i < 6; i += 1) await simWeek(page); // 24 real games: the league's rank baseline needs 20
  await open(page);
  // With real minutes nobody is MADE to ask. A real league has the odd man whose coach slots him lower (about 1-2% of men over a season), so a card may
  // exist; what must hold is that every card is a real shortfall stated in real minutes, never a made-up one.
  const natural = await page.$$eval(`${panel} [data-locker-asked]`, (els) => els.map((el) => el.textContent.replace(/\s+/g, " ")));
  check("with normal real minutes the panel shows only real shortfalls (usually none)", natural.every((t) => (LANG === "zh" ? /场均只打 \d+\.\d 分钟/ : /averages only \d+\.\d min/).test(t) || /胜.*负|W-L|\d+-\d+/.test(t)), `${natural.length} card(s)`);

  // The one injected fact: the best player's season minutes are cut to 6 a game. Everything else is the real season.
  const star = await page.evaluate(async () => {
    const sr = await import("/js/data/saveRoot.js");
    const pl = await import("/js/data/players.js");
    const root = sr.readRootSave(localStorage);
    const season = root.leagueCareer.season;
    const roster = [...season.teams[season.userTeamId].players].sort((a, b) => pl.overall(b) - pl.overall(a));
    const best = roster[0];
    const row = season.playerSeason[`${season.userTeamId}:${best.id}`];
    row.stats.min = Math.round(row.stats.gp * 6);
    // The man who will be EXPLAINED to: the fourth best, also cut to 6 a game. Not the 2nd or 3rd: the plan talk below picks its title-minded asker from those two.
    const fourth = roster[3];
    const fourthRow = season.playerSeason[`${season.userTeamId}:${fourth.id}`];
    fourthRow.stats.min = Math.round(fourthRow.stats.gp * 6);
    sr.writeRootSave(root, localStorage);
    return { bref: best.bref, name: best.name, gp: row.stats.gp, explainBref: fourth.bref, explainName: fourth.name };
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);
  const asked = await page.$(`${panel} [data-locker-asked="${star.bref}"]`);
  check("the neglected star asks for a talk", !!asked, `${star.name}, ${star.gp} games`);
  const card = asked ? await textOf(page, `${panel} [data-locker-asked="${star.bref}"]`) : "";
  check("the card states his real minutes, what the league's men at his rank get, his character (as an inference)", LANG === "zh" ? /场均只打 6\.0 分钟；联盟里和他同排名的球员平均 \d+\.\d 分钟.*性格倾向（游戏推断）/.test(card) : /averages only 6\.0 min; the league's men at his rank average \d+\.\d min.*Character \(game inference\)/.test(card), card.slice(0, 160));
  check("no NaN / undefined / raw ids", !/NaN|undefined|\[object|roleAmbition/.test(card));
  check("every answer on a minutes talk is a real button (promise, explain, turn down), at least 44px tall", await page.$$eval(`${panel} [data-locker-asked][data-locker-kind="minutes"]`, (cards) => cards.length > 0 && cards.every((card) => card.querySelectorAll(".btn").length === 3 && [...card.querySelectorAll(".btn")].every((el) => el.getBoundingClientRect().height >= 43.5))));
  const lowAsked = await textContrast(page, panel, { under: SEASON_HUB_BASE });
  check("every piece of text in the panel is at least 4.5:1 against what is really behind it (minutes talk)", lowAsked.length === 0, lowAsked.join(" | "));
  // B401 P2 layout, measured on real geometry (not "scrollWidth fits"): the promise sentence owns its row, the short answers sit under it, nothing pokes out of the card or is clipped.
  const layout = await page.$$eval(`${panel} [data-locker-asked]`, (cards) => cards.map((card) => {
    const box = card.getBoundingClientRect();
    const style = getComputedStyle(card);
    const innerW = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 2;
    const buttons = [...card.querySelectorAll(".btn-row .btn")];
    const primary = buttons.find((b) => b.classList.contains("primary"));
    const others = buttons.filter((b) => b !== primary).map((b) => b.getBoundingClientRect());
    const pr = primary?.getBoundingClientRect();
    return {
      primaryFull: !!pr && pr.width >= innerW * 0.97,
      belowPrimary: !!pr && others.every((o) => o.top >= pr.bottom - 1),
      sideBySide: others.length < 2 || (Math.abs(others[0].top - others[1].top) < 1 && Math.abs(others[0].height - others[1].height) < 1),
      inside: buttons.every((b) => { const r = b.getBoundingClientRect(); return r.left >= box.left - 0.5 && r.right <= box.right + 0.5; }),
      clipped: buttons.some((b) => b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1),
      paragraphMargins: [...card.querySelectorAll(":scope > p")].every((q) => parseFloat(getComputedStyle(q).marginTop) === 0 && parseFloat(getComputedStyle(q).marginBottom) === 0),
      nowrapOneLine: [...card.querySelectorAll(".nowrap")].every((n) => n.getClientRects().length === 1),
      n: buttons.length, rows: new Set([pr?.top, ...others.map((o) => o.top)].map((t) => Math.round(t))).size,
    };
  }));
  const all = (key) => layout.length > 0 && layout.every((c) => c[key]);
  check("P2: the promise button owns a full-width row and the other answers sit below it", all("primaryFull") && all("belowPrimary"), `${layout.length} cards, ${layout.map((c) => `${c.n} buttons in ${c.rows} rows`).join("; ")}`);
  check("P2: no button pokes out of its card or is clipped", all("inside") && !layout.some((c) => c.clipped));
  check("P2: the card's paragraphs carry no margin of their own, and the two-word labels stay on one line", all("paragraphMargins") && all("nowrapOneLine"));
  check("P2: the two short answers share one row, at the same height, at every width (320 to 1440, zh and en)", all("sideBySide"));
  check("P2: the page itself does not scroll sideways", await noOverflow(page));
  await shoot(page, `${OUT}/${name}-${LANG}-asked.png`);

  await page.click(`${panel} [data-action="locker-promise"][data-bref="${star.bref}"]`);
  await page.waitForSelector(`${panel} [data-locker-open="${star.bref}"]`, { timeout: 15000 });
  const openText = await textOf(page, `${panel} [data-locker-open="${star.bref}"]`);
  check("a real click records an open promise, 0 of 8 games in", LANG === "zh" ? /承诺每场至少 \d+ 分钟.*进行中 0\/8 场 · 目前每场 —/.test(openText) : /promised \d+\+ min a game.*In progress 0\/8 games/.test(openText), openText);
  check("he is off the board while the promise is open", !(await page.$(`${panel} [data-locker-asked="${star.bref}"]`)));

  // --- B401: the third answer, a real click on "explain his role honestly" ----------------------------------------------------------------------
  const explainCard = `${panel} [data-locker-asked="${star.explainBref}"]`;
  check("the other neglected man is asking too, with an explain button", !!(await page.$(`${explainCard} [data-action="locker-explain"]`)), star.explainName);
  await page.click(`${explainCard} [data-action="locker-explain"]`);
  await page.waitForSelector(`${panel} [data-locker-answer="explain"]`, { timeout: 15000 });
  const answerText = await textOf(page, `${panel} [data-locker-answer="explain"]`);
  check("a real click explains his role: he takes it or he does not (his character decides), and it says which", LANG === "zh" ? /解释了他的角色，(他接受了（会安静更久）|他不满意（士气 −3）)/.test(answerText) : /explained his role; (he took it \(he will stay quiet longer\)|he was not satisfied \(morale −3\))/.test(answerText), answerText);
  check("he is off the board after the talk, and the explanation promised nothing", !(await page.$(explainCard)) && !(await page.$(`${panel} [data-locker-open="${star.explainBref}"]`)));
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);
  check("a reload keeps how he was answered, and he is still off the board", !!(await page.$(`${panel} [data-locker-answer="explain"]`)) && !(await page.$(explainCard)));
  const lowAnswers = await textContrast(page, panel, { under: SEASON_HUB_BASE });
  check("the answers list and the slipping list are at least 4.5:1 too", lowAnswers.length === 0, lowAnswers.join(" | "));
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);
  check("a reload keeps the promise", !!(await page.$(`${panel} [data-locker-open="${star.bref}"]`)));
  await shoot(page, `${OUT}/${name}-${LANG}-open.png`);

  for (let i = 0; i < 3; i += 1) await simWeek(page); // 12 real games: the 8-game window is over
  await open(page);
  const gone = !(await page.$(`${panel} [data-locker-open="${star.bref}"]`));
  const record = await textOf(page, panel);
  check("after the window the promise is judged on real minutes and is no longer open", gone, record.slice(0, 220));
  check("the outcome is one of kept / broken, counted once in the record", LANG === "zh" ? /(已兑现 · 士气 \+4|已违约 · 士气 −8)/.test(record) && /守约 [01] · 违约 [01]/.test(record) : /(Kept · morale \+4|Broken · morale −8)/.test(record) && /kept [01] · broken [01]/.test(record), record.match(/(已兑现|已违约|Kept|Broken)[^·]*· [^ ]+ [^ ]+/)?.[0]);
  // --- GM2-S2: the plan talk -----------------------------------------------------------------------------------------------------------------
  const plan = await page.evaluate(async () => {
    const sr = await import("/js/data/saveRoot.js");
    const pl = await import("/js/data/players.js");
    const needs = await import("/js/engine/playerNeeds.js");
    const market = await import("/js/engine/seasonMarket.js");
    const root = sr.readRootSave(localStorage);
    const season = root.leagueCareer.season;
    const ranked = [...season.teams[season.userTeamId].players].sort((a, b) => pl.overall(b) - pl.overall(a) || String(a.bref).localeCompare(String(b.bref)));
    // The best man is still cooling down from his minutes talk. Take a REAL title-minded man among the next two if there is one;
    // otherwise turn the second-best's character that way (age, winning impact, team spirit, composure) and say so.
    const focusOf = (p) => needs.playerNeeds(p, { overall: pl.overall(p) }).focus;
    let man = ranked.slice(1, 3).find((p) => focusOf(p).includes("championship"));
    const real = Boolean(man);
    if (!man) {
      man = ranked[1];
      man.age = 33;
      man.intangibles = { ...(man.intangibles || {}), winningImpact: 100, leadership: 20, composure: 20, shotCreation: 20 };
      man.personality = { ...(man.personality || {}), team: 10, ego: 30, fiery: 30, calm: 50 };
    }
    const rec = season.standings[season.userTeamId];
    const games = rec.w + rec.l;
    rec.w = Math.min(rec.w, Math.floor(games * 0.3));
    rec.l = games - rec.w;
    sr.writeRootSave(root, localStorage);
    const focus = needs.playerNeeds(man, { overall: pl.overall(man) }).focus.join("+");
    const overCap = market.payrollSummary(season.teams[season.userTeamId]).space <= 0;
    return { bref: man.bref, name: man.name, w: rec.w, l: rec.l, focus, injured: man.injuredGames, age: man.age, real, overCap };
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);
  const planCard = `${panel} [data-locker-asked="${plan.bref}"][data-locker-kind="reinforce"]`;
  check("the title-minded star asks what the plan is", !!(await page.$(planCard)), `${plan.name}, ${plan.w}-${plan.l}, focus ${plan.focus}${plan.real ? " (real)" : " (injected)"}, injured ${plan.injured}, age ${plan.age}; panel: ${(await textOf(page, panel)).slice(0, 260)}`);
  const planText = (await page.$(planCard)) ? await textOf(page, planCard) : "";
  check("it states the real record, the bar, how it is judged, and his character as an inference", LANG === "zh" ? new RegExp(`${plan.w} 胜 ${plan.l} 负.*游戏推断.*补强.*\\d+\\+.*窗口前完成的交易不算`).test(planText) : new RegExp(`${plan.w}-${plan.l}.*game inference.*reinforcement.*\\d+\\+.*before the promise does not count`).test(planText), planText.slice(0, 200));
  check("no NaN / undefined", !/NaN|undefined|\[object/.test(planText));
  check(`the over-the-cap hint is there exactly when the real payroll is over the soft cap (it is ${plan.overCap ? "over" : "under"})`, /软工资帽|soft cap/.test(planText) === plan.overCap, planText.slice(-160));
  const hintColor = plan.overCap ? await page.$eval(`${planCard} .locker-reason`, (el) => getComputedStyle(el).color) : null;
  check("the warning is really drawn in the warning colour (the hub's own .tiny colour rule must not swallow it)", !plan.overCap || hintColor === "rgb(154, 52, 18)", String(hintColor));
  const lowPlan = await textContrast(page, panel, { under: SEASON_HUB_BASE });
  check("same for the plan talk (card, rule text, record line, settled list)", lowPlan.length === 0, lowPlan.join(" | "));
  await shoot(page, `${OUT}/${name}-${LANG}-plan-asked.png`);
  await page.click(`${panel} [data-action="locker-promise"][data-bref="${plan.bref}"]`);
  await page.waitForSelector(`${panel} [data-locker-open="${plan.bref}"]`, { timeout: 15000 });
  const planOpen = await textOf(page, `${panel} [data-locker-open="${plan.bref}"]`);
  check("a real click records an open reinforcement promise, 0 of 12 games in", LANG === "zh" ? /承诺补强.*进行中 0\/12 场.*尚未有合格的引援/.test(planOpen) : /promised a reinforcement.*In progress 0\/12 games.*no qualifying arrival yet/.test(planOpen), planOpen);
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);
  check("a reload keeps it", !!(await page.$(`${panel} [data-locker-open="${plan.bref}"]`)));
  for (let i = 0; i < 3; i += 1) await simWeek(page); // 12 real games, no signing, no trade
  await open(page);
  const after = await textOf(page, panel);
  check("with no deal in the window the promise is broken, counted once", !(await page.$(`${panel} [data-locker-open="${plan.bref}"]`)) && (LANG === "zh" ? new RegExp(`${plan.name}: 已违约 · 士气 −8`).test(after) : new RegExp(`${plan.name}: Broken · morale −8`).test(after)), after.slice(0, 300));
  await shoot(page, `${OUT}/${name}-${LANG}-plan-settled.png`);

  // --- GM2-S3: a young man who wants to grow, buried at the end of the bench --------------------------------------------------------------------
  // Injected facts: a healthy man from the end of the bench is made 20 and his season minutes are cut to 3 a game. His CHARACTER is not injected: the rule
  // lets him ask only when growth really leads his own focus, so the card must show it (a man the rule does not suit is skipped, and the check says so).
  const kid = await page.evaluate(async () => {
    const sr = await import("/js/data/saveRoot.js");
    const pl = await import("/js/data/players.js");
    const needs = await import("/js/engine/playerNeeds.js");
    const root = sr.readRootSave(localStorage);
    const season = root.leagueCareer.season;
    const ranked = [...season.teams[season.userTeamId].players].sort((a, b) => pl.overall(b) - pl.overall(a) || String(a.bref).localeCompare(String(b.bref)));
    const growsAt20 = (p) => needs.playerNeeds({ ...p, age: 20 }, { overall: pl.overall(p) }).focus.includes("development");
    const man = ranked.slice(8).find((p) => !(p.injuredGames > 0) && growsAt20(p));
    if (!man) return null;
    man.age = 20;
    const row = season.playerSeason[`${season.userTeamId}:${man.id}`];
    if (row?.stats?.gp) row.stats.min = Math.round(row.stats.gp * 3);
    sr.writeRootSave(root, localStorage);
    const gp = row?.stats?.gp || 0;
    return { bref: man.bref, name: man.name, rank: ranked.indexOf(man), gp, mpg: (gp ? row.stats.min / gp : 0).toFixed(1) };
  });
  check("there is a healthy man at the end of the bench who, at 20, would be growth-minded (the test subject)", !!kid, kid ? `${kid.name}, ranked ${kid.rank + 1}th, ${kid.gp} games` : "none on this roster");
  if (kid) {
    await page.reload({ waitUntil: "domcontentloaded" });
    await resumeToHub(page);
    await open(page);
    const kidCard = `${panel} [data-locker-asked="${kid.bref}"][data-locker-kind="minutes"]`;
    check("the young man asks for a chance although the base minutes talk never looks beyond the top 8", !!(await page.$(kidCard)), `${kid.name}, rank ${kid.rank + 1}, ${kid.mpg} a game; panel: ${(await textOf(page, panel)).slice(0, 200)}`);
    const kidText = (await page.$(kidCard)) ? await textOf(page, kidCard) : "";
    const mpgRe = kid.mpg.replace(".", "\\.");
    check("it says he is young and wants to grow, states his real minutes and what he hopes for, shows his growth character, and offers a floor from what his rank gets", LANG === "zh" ? new RegExp(`他还年轻、想成长，却场均只打 ${mpgRe} 分钟；联盟里和他同排名的球员平均 \\d+\\.\\d 分钟.*性格倾向（游戏推断）.*渴望成长.*承诺未来 8 场每场至少 \\d+ 分钟`).test(kidText) : new RegExp(`he is young and wants to grow, yet averages only ${mpgRe} min; the league's men at his rank average \\d+\\.\\d min.*Character \\(game inference\\).*Wants to grow.*Promise \\d+\\+ min a game for the next 8`).test(kidText), kidText.slice(0, 220));
    check("no NaN / undefined / raw ids", !/NaN|undefined|\[object|\bdevelopment\b/.test(kidText));
    check("the growth-minded man is told on the card that an explanation will not land, and the button points at that note", await page.$eval(kidCard, (el) => { const hint = el.querySelector("[data-locker-explain-hint]"); const btn = el.querySelector('[data-action="locker-explain"]'); return !!hint && btn.getAttribute("aria-describedby") === hint.id; }));
  check("all three answers are real buttons, at least 44px tall", await page.$$eval(`${kidCard} .btn`, (els) => els.length === 3 && els.every((el) => el.getBoundingClientRect().height >= 43.5)));
    // Found by looking at the phone screenshot: "Wants to | grow", "金钱 | 导向" and "10 | 场" were split across lines. Only a real layout can say whether they still are.
    check("on this screen every phrase that must stay whole (his minutes, the character labels, the cooldown) is nowrap and sits on ONE line", await page.$$eval(`${kidCard} .nowrap`, (els) => els.length >= 4 && els.every((el) => getComputedStyle(el).whiteSpace === "nowrap" && el.getClientRects().length === 1)), `${await page.$$eval(`${kidCard} .nowrap`, (els) => els.map((el) => `${el.textContent}:${el.getClientRects().length}`).join(" | "))}`);
    check("the development list prints its character labels the same way (the shared line, with its own nowrap rule)", await page.$$eval(".development-needs .nowrap", (els) => els.length > 0 && els.every((el) => getComputedStyle(el).whiteSpace === "nowrap" && el.getClientRects().length === 1)));
    const lowKid = await textContrast(page, panel, { under: SEASON_HUB_BASE });
    check("every piece of text in the panel is at least 4.5:1 against what is really behind it (young man's talk)", lowKid.length === 0, lowKid.join(" | "));
    await shoot(page, `${OUT}/${name}-${LANG}-kid-asked.png`);
    await (await page.$(kidCard)).screenshot({ path: `${OUT}/${name}-${LANG}-kid-card.png` }); // the card alone, full resolution: a full-page shot is too small to review on a phone
    await page.click(`${panel} [data-action="locker-promise"][data-bref="${kid.bref}"]`);
    await page.waitForSelector(`${panel} [data-locker-open="${kid.bref}"]`, { timeout: 15000 });
    const kidOpen = await textOf(page, `${panel} [data-locker-open="${kid.bref}"]`);
    check("a real click records an open minutes promise, 0 of 8 games in", LANG === "zh" ? /承诺每场至少 \d+ 分钟.*进行中 0\/8 场/.test(kidOpen) : /promised \d+\+ min a game.*In progress 0\/8 games/.test(kidOpen), kidOpen);
    await page.reload({ waitUntil: "domcontentloaded" });
    await resumeToHub(page);
    await open(page);
    check("a reload keeps it", !!(await page.$(`${panel} [data-locker-open="${kid.bref}"]`)));
    for (let i = 0; i < 3; i += 1) await simWeek(page); // 12 real games: the 8-game window is over
    await open(page);
    const kidAfter = await textOf(page, panel);
    const kidName = kid.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    check("after the window it is judged on his real minutes (whichever way the engine's rotation went) and is no longer open", !(await page.$(`${panel} [data-locker-open="${kid.bref}"]`)) && (LANG === "zh" ? new RegExp(`${kidName}: (已兑现 · 士气 \\+4|已违约 · 士气 −8)`) : new RegExp(`${kidName}: (Kept · morale \\+4|Broken · morale −8)`)).test(kidAfter), kidAfter.match(new RegExp(`${kidName}: [^(]*`))?.[0]);
    const counted = kidAfter.match(LANG === "zh" ? /守约 (\d+) · 违约 (\d+)/ : /kept (\d+) · broken (\d+)/);
    check("all three promises (minutes, plan, young man) are counted exactly once in the record", !!counted && Number(counted[1]) + Number(counted[2]) === 3, counted?.[0]);
    await shoot(page, `${OUT}/${name}-${LANG}-kid-settled.png`);
  }

  check("no horizontal overflow", await noOverflow(page));
  check("no page errors or alerts", errors.length === 0, errors.slice(0, 3).join(" | "));
  await shoot(page, `${OUT}/${name}-${LANG}-settled.png`);
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
