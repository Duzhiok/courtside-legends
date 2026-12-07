// B234 A: what does AIMING a week's training at a skill he does not have yet do, over one real season?
//   node scripts/measure/aim-effect.mjs <arch> [heroes=8]      (AIM_OUT=dir writes <arch>.json, AIM_LOAD=dir summarises what is there)
// The same rookie (same seed, age 20) plays the same 82 real games twice: `control` chooses the free weekly focus a diligent player would (defense for the big men,
// playmaking for the playmaker, shooting for the rest), `aim` chooses the same focus AND, every week, pays the specialisation to aim at the skill he is nearest to
// (js/reborn/aim.js). Both start with plenty of fragments, so this isolates the EFFECT of the aim, not what a real income can afford (that is the spend table).
// Read: where the season's levels went (growth deltas per rating), and how many tree skills a hero could buy (state NOW) at the end of the season, and by which week.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { aimable, buyAim } from "../../js/reborn/aim.js";
import { ACCESS, skillAccess } from "../../js/reborn/skillTree.js";
import { SKILL_TREE } from "../../js/data/skillTree.js";
import { ROWS, cardFor } from "./lib/s5Hero.mjs";

const ARCH = process.argv[2];
const HEROES = Number(process.argv[3]) || 8;
const HEIGHT = { playmaker: 188, scorer: 193, defender: 200, rebounder: 205, allround: 198, sniper: 196, rimProtector: 210, inside: 208 };
const FOCUS = { inside: "defense", rebounder: "defense", rimProtector: "defense", defender: "defense", playmaker: "playmaking", scorer: "shooting", sniper: "shooting", allround: "shooting" };
const OPTS = { skillTree: true, activeSkills: true, participation: { getMode: () => "auto" } };

const nowCount = (cur, year) => {
  const card = cardFor(cur, year);
  return SKILL_TREE.filter((n) => skillAccess(cur, card, n.id)?.state === ACCESS.NOW).length;
};

async function playOne(k, arm) {
  const spec = { ...newSpec({ archetype: ARCH, origin: "rookie", heightCm: HEIGHT[ARCH] }), name: `AIM-${ARCH}-${k}`, age: 20 };
  let cur = createRebornFromChoice({ seed: `aim-${ARCH}-${k}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
  cur.player.fragments = { ...(cur.player.fragments || {}), balance: 999, history: [] };
  const season = { ...buildSeason(cur, ROWS), league: false };
  const year = season.year;
  const start = { now: nowCount(cur, year), aimable: aimable(cur, cardFor(cur, year)).length, skills: (cardFor(cur, year).skills || []).length };
  const firstNow = {}; // week -> how many skills were NOW at the end of that week
  let bought = 0;
  let lastWeek = 0;
  while (season.index < season.games.length) {
    const week = Math.floor(season.index / 4) + 1;
    if (cur.player.training?.week !== week) {
      cur = chooseFocus(cur, FOCUS[ARCH], week);
      if (arm === "aim") {
        const target = aimable(cur, cardFor(cur, year))[0];
        if (target) { cur = buyAim(cur, week, cardFor(cur, year), target.skillId); bought += 1; }
      }
    }
    const g = await playGame(cur, season, ROWS, OPTS);
    if (!g) break;
    cur = g.reborn;
    if (week !== lastWeek && week % 4 === 0) { lastWeek = week; firstNow[week] = nowCount(cur, year); }
  }
  const deltas = cur.player.growth?.[cur.identity.bref]?.deltas || {};
  return { arm, k, start, bought, levels: Object.values(deltas).reduce((a, b) => a + b, 0), deltas, end: { now: nowCount(cur, year), aimable: aimable(cur, cardFor(cur, year)).length }, nowByWeek: firstNow };
}

function summarise(rows) {
  const by = (arm) => rows.filter((r) => r.arm === arm);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const out = {};
  for (const arm of ["control", "aim"]) {
    const rs = by(arm);
    const attr = {};
    for (const r of rs) for (const [a, v] of Object.entries(r.deltas)) attr[a] = (attr[a] || 0) + v / rs.length;
    out[arm] = { n: rs.length, levels: mean(rs.map((r) => r.levels)), startNow: mean(rs.map((r) => r.start.now)), endNow: mean(rs.map((r) => r.end.now)), aimableEnd: mean(rs.map((r) => r.end.aimable)), bought: mean(rs.map((r) => r.bought)), attr };
  }
  return out;
}

if (process.env.AIM_LOAD) {
  const all = {};
  for (const f of readdirSync(process.env.AIM_LOAD).filter((x) => x.endsWith(".json"))) all[f.replace(".json", "")] = JSON.parse(readFileSync(`${process.env.AIM_LOAD}/${f}`, "utf8"));
  for (const [arch, rows] of Object.entries(all)) {
    const s = summarise(rows);
    const fmt = (a) => Object.entries(s[a].attr).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", ");
    console.log(`\n== ${arch} (${s.control.n} heroes per arm; ${s.aim.bought.toFixed(1)} aims bought per season)`);
    for (const a of ["control", "aim"]) console.log(`  ${a.padEnd(8)} levels ${s[a].levels.toFixed(2)} | buyable skills ${s[a].startNow.toFixed(1)} -> ${s[a].endNow.toFixed(1)} | still aimable ${s[a].aimableEnd.toFixed(1)} | ${fmt(a)}`);
  }
} else {
  const rows = [];
  for (let k = 0; k < HEROES; k++) for (const arm of ["control", "aim"]) rows.push(await playOne(k, arm));
  if (process.env.AIM_OUT) { mkdirSync(process.env.AIM_OUT, { recursive: true }); writeFileSync(`${process.env.AIM_OUT}/${ARCH}.json`, JSON.stringify(rows)); }
  console.log(JSON.stringify(summarise(rows)));
}
