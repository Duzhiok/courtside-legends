// B204 Task 5 experiment: what does the AUTOPILOT's `autoStyle` change? Production automatic mode (no hook, nothing forced), one custom hero per archetype and seed, four settings:
//   off · defense (asked the defense at the Full pace) · extras (the hero's own moves are not crowded out of his question) · both.
// Per archetype and setting, per game: the professional moves he actually RAN (report.defense, report.offense), the box score, the team margin, and the trust and autonomy the
// game's own grading moved (trust is reset to 60 before every game, so the change is the grade alone: a larger move means more graded decisions pay out).
// Usage: AP_ARCH=rebounder AP_OUT=/tmp/aps node scripts/measure/autopilot-style.mjs [heroes=12] [games=60]   one archetype (all four settings), rows to AP_OUT/<arch>.json
//        AP_LOAD=/tmp/aps node scripts/measure/autopilot-style.mjs                                         report
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { ARCHETYPES } from "../../js/reborn/customPlayer.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { AUTONOMY_START } from "../../js/reborn/agency.js";
import { ROWS, equipNode } from "./lib/s5Hero.mjs";

const HEROES = Number(process.argv[2]) || 12;
const GAMES = Number(process.argv[3]) || 60;
const TRUST = 60;
const HEIGHT = { playmaker: 188, scorer: 193, sniper: 198, defender: 200, rimProtector: 211, rebounder: 205, inside: 205, allround: 198 };
const SKILLS = { playmaker: ["clean_dime", "screen_master"], scorer: ["lean_in_jumper"], sniper: ["splash_spot"], defender: ["glove"], rimProtector: ["not_in_my_house"], rebounder: ["board_man"], inside: ["bully_step", "screen_master"], allround: [] };
const SETTINGS = { off: null, defense: { defense: true }, extras: { extras: true }, both: { defense: true, extras: true } };
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const se = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length)); };

async function playHero(archetype, k, setting, withSkills) {
  const spec = { ...newSpec({ archetype, origin: "topProspect", heightCm: HEIGHT[archetype] }), name: `AP-${archetype}-${k}`, age: 20 };
  let reborn = createRebornFromChoice({ seed: `ap-${archetype}-${k}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
  const year = reborn.identity.season;
  if (withSkills && SKILLS[archetype].length) {
    reborn.player.skillTree = { version: 1, unlocked: SKILLS[archetype].map((skillId) => ({ skillId, source: "tree" })) };
    for (const id of SKILLS[archetype]) equipNode(reborn, year, id);
  }
  const base = { ...buildSeason(reborn, ROWS), league: false };
  const rows = [];
  for (let g = 0; g < GAMES; g++) {
    reborn.player.coachTrust = TRUST;
    const auto0 = reborn.player.autonomy ?? AUTONOMY_START;
    const out = await playGame(reborn, { ...base, index: g }, ROWS, { trainingDone: false, skillTree: true, activeSkills: true, autoStyle: SETTINGS[setting], participation: { getMode: () => "auto" } });
    if (!out) break;
    reborn = out.reborn;
    const l = out.report.line;
    if (l.min <= 0) continue;
    const count = (list, moves) => (list || []).filter((o) => o.used !== false && (!moves || moves.includes(o.move))).length;
    rows.push({
      min: l.min, pts: l.pts, reb: l.reb, oreb: l.oreb ?? 0, ast: l.ast, stl: l.stl, blk: l.blk, tov: l.tov, margin: out.report.margin,
      box: count(out.report.defense, ["box"]), press: count(out.report.defense, ["press"]), rim: count(out.report.defense, ["rim"]), gamble: count(out.report.defense, ["gamble"]),
      crash: count(out.report.offense, ["crash"]), setscreen: count(out.report.offense, ["setscreen"]), cut: count(out.report.offense, ["cut"]), space: count(out.report.offense, ["space"]), organize: count(out.report.offense, ["organize"]),
      dTrust: reborn.player.coachTrust - TRUST, dAuto: (reborn.player.autonomy ?? AUTONOMY_START) - auto0,
    });
  }
  return rows;
}

const COLS = ["box", "press", "rim", "gamble", "crash", "setscreen", "cut", "space", "organize"];
function report(data, label) {
  console.log(`== autopilot style, production automatic mode, ${label}: moves RUN per game; box score; trust / autonomy moved by the grading per game`);
  console.log(["archetype".padEnd(13), "setting".padEnd(8), "n".padStart(5), ...COLS.map((c) => c.padStart(8)), "pts".padStart(5), "reb".padStart(5), "ast".padStart(5), "stl".padStart(5), "blk".padStart(5), "marg".padStart(6), "dTrust".padStart(8), "dAuto".padStart(7)].join(" "));
  for (const [arch, bySetting] of Object.entries(data)) {
    for (const [setting, rows] of Object.entries(bySetting)) {
      const m = (k, d = 2, w = 8) => mean(rows.map((r) => r[k])).toFixed(d).padStart(w);
      console.log([arch.padEnd(13), setting.padEnd(8), String(rows.length).padStart(5), ...COLS.map((c) => m(c)), m("pts", 1, 5), m("reb", 1, 5), m("ast", 1, 5), m("stl", 1, 5), m("blk", 1, 5), m("margin", 1, 6), m("dTrust", 2, 8), m("dAuto", 2, 7)].join(" "));
    }
  }
  const all = (setting, k) => Object.values(data).flatMap((s) => (s[setting] || []).map((r) => r[k]));
  console.log("\nall archetypes, each setting vs off (mean ± SE of the difference is not paired by game; the games differ once a decision differs):");
  for (const setting of ["defense", "extras", "both"]) {
    for (const k of ["dTrust", "dAuto", "margin"]) {
      const a = all(setting, k), b = all("off", k);
      if (!a.length || !b.length) continue;
      console.log(`  ${setting.padEnd(8)} ${k.padEnd(7)} ${(mean(a) - mean(b)).toFixed(3)} ±${Math.sqrt(se(a) ** 2 + se(b) ** 2).toFixed(3)}  (off ${mean(b).toFixed(3)})`);
    }
  }
}

if (process.env.AP_LOAD) {
  const data = {};
  for (const f of readdirSync(process.env.AP_LOAD).filter((n) => n.endsWith(".json"))) data[f.replace(".json", "")] = JSON.parse(readFileSync(`${process.env.AP_LOAD}/${f}`, "utf8"));
  report(data, process.env.AP_SKILLS ? "with head-node skills" : "no tree skills");
} else {
  const archetypes = process.env.AP_ARCH ? [process.env.AP_ARCH] : Object.keys(ARCHETYPES);
  const data = {};
  for (const archetype of archetypes) {
    data[archetype] = {};
    for (const setting of Object.keys(SETTINGS)) {
      data[archetype][setting] = [];
      for (let k = 0; k < HEROES; k++) data[archetype][setting].push(...(await playHero(archetype, k, setting, !!process.env.AP_SKILLS)));
    }
  }
  if (process.env.AP_OUT) for (const [arch, v] of Object.entries(data)) writeFileSync(`${process.env.AP_OUT}/${arch}.json`, JSON.stringify(v));
  else report(data, process.env.AP_SKILLS ? "with head-node skills" : "no tree skills");
}
