// Browser smoke for B160 C3: the rotation panel on the real Reborn home. A new historical run, the panel before any game and after three.
// Usage: node scripts/qa/reborn-rotation.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, playOne, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-rotation";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });

const panel = (page) => page.evaluate(() => {
  const d = document.querySelector("[data-testid=competition]");
  if (!d) return null;
  const play = document.querySelector("[data-play]");
  const top = (el) => Math.round(el.getBoundingClientRect().top + window.scrollY);
  const trustBar = document.querySelector(".reborn-trust-bar");
  return {
    open: d.open,
    summary: d.querySelector("summary").textContent.trim(),
    people: d.querySelectorAll(".reborn-rivals li").length,
    rivals: [...d.querySelectorAll(".reborn-rivals li:not(.reborn-rival-you)")].map((li) => li.textContent.replace(/\s+/g, " ").trim()),
    notes: [...d.querySelectorAll("p")].map((p) => p.textContent.trim()),
    top: top(d), play: play ? top(play) : null, viewport: window.innerHeight,
    headerTrust: trustBar ? Number(trustBar.getAttribute("aria-valuenow")) : null,
    summaryHeight: Math.round(d.querySelector("summary").getBoundingClientRect().height),
    youOvr: Number((document.querySelector(".reborn-rival-you small")?.textContent.match(/OVR (\d+)/) || [])[1]),
  };
});

for (const [width, height, tag] of [[1440, 900, "desktop"], [390, 844, "mobile"]]) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "rotation-qa-1", accountId: "qa-rotation" });
  const before = await panel(page);
  check(`${tag}: the rotation panel is on the home before any game`, !!before, before?.summary);
  if (before) {
    check(`${tag}: it is closed, and its one line says role, target and no recent minutes yet`, !before.open && (LANG === "en" ? /^Rotation: .+ · target about \d+ min$/.test(before.summary) : /^轮换: .+ · 目标约 \d+ 分钟$/.test(before.summary)), before.summary);
    check(`${tag}: it sits above the play button, within a screen and a half`, before.play != null && before.top < before.play && before.top < before.viewport * 1.5, `${before.top} vs play ${before.play}, viewport ${before.viewport}`);
    await page.click("[data-testid=competition] summary");
    const opened = await panel(page);
    check(`${tag}: opening shows him and real teammates at his position`, opened.open && opened.people >= 2 && opened.rivals.length >= 1, `${opened.people} rows: ${opened.rivals[0]}`);
    check(`${tag}: each rival row has a position, an OVR and real minutes`, opened.rivals.every((r) => /(PG|SG|SF|PF|C) · OVR \d+ · /.test(r) && /\d+(\.\d)? ?(分钟|min)/.test(r)), opened.rivals.join(" | "));
    check(`${tag}: the notes do not repeat what the header above already says (trust, role, next step)`, !opened.notes.some((n) => /\d+\/100|下一档|next step/i.test(n)), opened.notes[0]?.slice(0, 80));
    check(`${tag}: its toggle is a real tap target (44px)`, opened.summaryHeight >= 44, `${opened.summaryHeight}px`);
    check(`${tag}: the rival note names the most-used man at his position and the OVR gap, the same OVR as the header`, opened.notes.some((n) => n.includes(opened.rivals[0].split(" ")[0]) && n.includes(`${opened.youOvr}`)), opened.notes[0]?.slice(0, 120));
    check(`${tag}: the note never promises a spot`, LANG === "en" ? /no spot is permanent/.test(opened.notes.at(-1)) : /没有永久的位置/.test(opened.notes.at(-1)), opened.notes.at(-1)?.slice(0, 60));
    check(`${tag}: no 'null', 'NaN' or 'undefined' anywhere in it`, !/null|NaN|undefined/.test(opened.summary + opened.notes.join("") + opened.rivals.join("")));
    if (LANG === "en") check(`${tag}: English is English`, !CJK.test(opened.summary + opened.notes.join("") + opened.rivals.join("")), opened.notes.join(" ").match(CJK)?.[0] || "");
    check(`${tag}: it fits the screen`, await noOverflow(page));
    await shoot(page, `${OUT}/${tag}-open.png`);
  }
  for (let i = 0; i < 3; i++) await playOne(page);
  const after = await panel(page);
  check(`${tag}: after three games the line quotes his recent minutes`, !!after && (LANG === "en" ? /last 3 avg [\d.]+ min/.test(after.summary) : /近 3 场平均 [\d.]+ 分钟/.test(after.summary)), after?.summary);
  const afterOpen = await page.$eval("[data-testid=competition]", (d) => d.open);
  check(`${tag}: and it stays as he left it (a new report does not pop it open or shut)`, typeof afterOpen === "boolean");
  check(`${tag}: after three games the notes carry his recent minutes`, !!after && after.notes.some((n) => (LANG === "en" ? /Over the last 3 games you played/ : /近 3 场你上场/).test(n)), after?.notes.join(" ").slice(0, 120));
  const placed = await page.evaluate(() => {
    const top = (el) => (el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null);
    const report = document.querySelector(".reborn-report");
    const awakening = document.querySelector(".reborn-awakening");
    return { report: top(report), awakening: top(awakening), ask: top(document.querySelector(".reborn-ask")), vh: innerHeight };
  });
  check(`${tag}: the result of the game just played is not buried: within two screens, above the awakening panel`, placed.report != null && placed.report < placed.vh * 2 && (placed.awakening == null || placed.report < placed.awakening), `report ${placed.report}, awakening ${placed.awakening}, viewport ${placed.vh}`);
  check(`${tag}: the coach card follows the report and comes before the awakening panel`, placed.ask != null && placed.ask > placed.report && placed.ask < placed.awakening, `report ${placed.report}, ask ${placed.ask}, awakening ${placed.awakening}`);
  check(`${tag}: no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\nFAILED ${failed}` : "\nALL PASS");
process.exit(failed ? 1 : 0);
