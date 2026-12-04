/* global document, window -- they are used inside page.evaluate(), which runs in the browser */
// How much page does a Reborn player scroll through? (product review 2026-12-04, read-only: it changes nothing)
// For a fresh career, after 3 games and after N games, on a phone and a desktop: how many blocks the career column holds, how many screens tall it is, and where the
// primary action ("play next game") sits - in blocks above it, and in screens down from the top.
// Usage: node scripts/measure/reborn-page-density.mjs [games=15] [baseUrl=http://127.0.0.1:5191/]   (needs the static server running)
import { chromium } from "playwright-core";
import { EXE, startReborn, playOne } from "../qa/lib/reborn.mjs";

const GAMES = Number(process.argv[2] || 15);
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const SIZES = { phone: [390, 844], desktop: [1440, 900] };

async function measure(page, label, vh) {
  const m = await page.evaluate(() => {
    const body = document.querySelector("#reborn-body");
    const kids = [...body.children];
    const top = (el) => el.getBoundingClientRect().top + window.scrollY;
    const play = body.querySelector("[data-play]");
    const retire = body.querySelector("[data-retire]");
    const idx = (el) => kids.findIndex((k) => k === el || k.contains(el));
    return {
      blocks: kids.length,
      headings: body.querySelectorAll("h3").length,
      height: Math.round(body.getBoundingClientRect().height),
      playIndex: play ? idx(play) + 1 : null,
      playY: play ? Math.round(top(play) - top(body)) : null,
      retireIndex: retire ? idx(retire) + 1 : null,
      details: body.querySelectorAll("details").length,
    };
  });
  console.log(`${label.padEnd(24)} blocks ${String(m.blocks).padStart(2)} · h3 ${String(m.headings).padStart(2)} · ${(m.height / vh).toFixed(1)} screens tall · play button is block #${m.playIndex} at ${(m.playY / vh).toFixed(1)} screens down · ${m.details} collapsible`);
  return m;
}

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, [w, h]] of Object.entries(SIZES)) {
  const { page } = await startReborn(browser, { base: BASE, lang: "en", width: w, height: h, seedName: `density-${name}` });
  await measure(page, `${name} · fresh`, h);
  for (let i = 0; i < 3; i++) await playOne(page);
  await measure(page, `${name} · after 3 games`, h);
  for (let i = 3; i < GAMES; i++) await playOne(page);
  await measure(page, `${name} · after ${GAMES} games`, h);
  await page.close();
}
await browser.close();
