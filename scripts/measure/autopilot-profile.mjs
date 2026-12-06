// B204 Task 5 evidence: what does the AUTOPILOT do for each kind of player? One custom hero per archetype and seed (the Builds of customPlayer.js), trust pinned,
// every question answered by the product's own autoAnswer (the same hook as screen-master.mjs, proven identical to the real "auto" mode), nothing forced.
// Per archetype: how many questions a game, what he chose (share of questions), how often each professional move was on the table at all (share of questions), and the box-score line,
// so "the Rodman type crashes the glass, the Stockton type runs the offence" is either visible here or it is not.
// AP_CADENCE=full|high asks at that mode's pace instead of the autopilot's own (key), to see what a hero WOULD choose if he were asked more.
// AP_SKILLS=1 gives each archetype the tree skills a player building that way would own first (the head nodes of his branches).
// Usage: node scripts/measure/autopilot-profile.mjs [heroes=6] [games=40]           one process, every archetype
//        AP_ARCH=rebounder AP_OUT=/tmp/ap node scripts/measure/autopilot-profile.mjs 6 40   one archetype (parallel), rows to /tmp/ap/rebounder.json
//        AP_LOAD=/tmp/ap node scripts/measure/autopilot-profile.mjs                     report on what was written
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { ARCHETYPES } from "../../js/reborn/customPlayer.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { autoAnswer } from "../../js/reborn/agency.js";
import { ROWS, equipNode } from "./lib/s5Hero.mjs";

const HEROES = Number(process.argv[2]) || 6;
const GAMES = Number(process.argv[3]) || 40;
const TRUST = 60;
const CADENCE = process.env.AP_CADENCE || "key";
const HEIGHT = { playmaker: 188, scorer: 193, sniper: 198, defender: 200, rimProtector: 211, rebounder: 205, inside: 205, allround: 198 };
const SKILLS = { playmaker: ["clean_dime", "screen_master"], scorer: ["lean_in_jumper"], sniper: ["splash_spot"], defender: ["glove"], rimProtector: ["not_in_my_house"], rebounder: ["board_man"], inside: ["bully_step", "screen_master"], allround: [] };
const MOVES = ["drive", "pullup", "pass", "screen", "screenAlt", "spot", "feed", "setup", "signature", "setscreen", "crash", "cut", "space", "organize", "gamble", "stay", "press", "rim", "surge"];
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

async function playHero(archetype, k) {
  const spec = { ...newSpec({ archetype, origin: "topProspect", heightCm: HEIGHT[archetype] }), name: `AP-${archetype}-${k}`, age: 20 };
  let reborn = createRebornFromChoice({ seed: `ap-${archetype}-${k}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
  const year = reborn.identity.season;
  if (process.env.AP_SKILLS && SKILLS[archetype].length) {
    reborn.player.skillTree = { version: 1, unlocked: SKILLS[archetype].map((skillId) => ({ skillId, source: "tree" })) };
    for (const id of SKILLS[archetype]) equipNode(reborn, year, id);
  }
  const base = { ...buildSeason(reborn, ROWS), league: false };
  const rows = [];
  for (let g = 0; g < GAMES; g++) {
    reborn.player.coachTrust = TRUST;
    const log = { asks: 0, chose: {}, onTable: {} };
    const hook = ({ context }) => {
      log.asks++;
      for (const o of context.options) log.onTable[o] = (log.onTable[o] || 0) + 1;
      const choiceId = autoAnswer(context, context.playerState?.iq).choiceId;
      log.chose[choiceId] = (log.chose[choiceId] || 0) + 1;
      return { choiceId };
    };
    const out = await playGame(reborn, { ...base, index: g }, ROWS, { trainingDone: false, skillTree: true, activeSkills: true, participation: { getMode: () => CADENCE }, onTakeover: hook });
    if (!out) break;
    reborn = out.reborn;
    const l = out.report.line;
    if (l.min <= 0) continue;
    rows.push({ asks: log.asks, chose: log.chose, onTable: log.onTable, min: l.min, pts: l.pts, reb: l.reb, oreb: l.oreb ?? 0, ast: l.ast, stl: l.stl, blk: l.blk, tov: l.tov, margin: out.report.margin });
  }
  return rows;
}

function report(byArch) {
  console.log(`== autopilot profile (${process.env.AP_SKILLS ? "with head-node skills" : "no tree skills"}, asked at the ${CADENCE} pace): share of QUESTIONS answered with each move  |  [on the table at all]`);
  const header = ["archetype".padEnd(13), "n".padStart(5), "asks/g".padStart(6), ...MOVES.map((m) => m.slice(0, 6).padStart(6))].join(" ");
  console.log(header);
  for (const [name, rows] of Object.entries(byArch)) {
    const asks = rows.reduce((t, r) => t + r.asks, 0) || 1;
    const sum = (k, m) => rows.reduce((t, r) => t + (r[k][m] || 0), 0);
    const chose = MOVES.map((m) => `${Math.round((100 * sum("chose", m)) / asks)}`.padStart(6));
    const table = MOVES.map((m) => `${Math.round((100 * sum("onTable", m)) / asks)}`.padStart(6));
    console.log([name.padEnd(13), String(rows.length).padStart(5), (asks / rows.length).toFixed(1).padStart(6), ...chose].join(" "));
    console.log([`  [on table]`.padEnd(13), "".padStart(5), "".padStart(6), ...table].join(" "));
  }
  console.log("\nbox score per game (trust 60):");
  console.log(["archetype".padEnd(13), "min", "pts", "reb", "oreb", "ast", "stl", "blk", "tov", "margin"].map((s, i) => (i ? s.padStart(6) : s)).join(" "));
  for (const [name, rows] of Object.entries(byArch)) {
    const m = (k) => mean(rows.map((r) => r[k])).toFixed(1).padStart(6);
    console.log([name.padEnd(13), m("min"), m("pts"), m("reb"), m("oreb"), m("ast"), m("stl"), m("blk"), m("tov"), mean(rows.map((r) => r.margin)).toFixed(1).padStart(6)].join(" "));
  }
}

if (process.env.AP_LOAD) {
  const byArch = {};
  for (const f of readdirSync(process.env.AP_LOAD).filter((n) => n.endsWith(".json"))) byArch[f.replace(".json", "")] = JSON.parse(readFileSync(`${process.env.AP_LOAD}/${f}`, "utf8"));
  report(byArch);
} else {
  const archetypes = process.env.AP_ARCH ? [process.env.AP_ARCH] : Object.keys(ARCHETYPES);
  const byArch = {};
  for (const archetype of archetypes) {
    byArch[archetype] = [];
    for (let k = 0; k < HEROES; k++) byArch[archetype].push(...(await playHero(archetype, k)));
  }
  if (process.env.AP_OUT) for (const [name, rows] of Object.entries(byArch)) writeFileSync(`${process.env.AP_OUT}/${name}.json`, JSON.stringify(rows));
  else report(byArch);
}
