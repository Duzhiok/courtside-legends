// A live GameSim whose home side is `you` and runs the managed offence: for tests that call managedOffensePlan directly.
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { GameSim } from "../../js/engine/sim.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;

export function planSim(coach, home, away, { autoOffense = true, awayCoach = { id: "t", specialTactics: [], preferred: [], buffs: {} } } = {}) {
  const cards = (list) => list.map(([b, y]) => seasonToCard(ROWS.find((r) => r.bref === b && r.season === y)));
  const h = cards(home);
  const a = cards(away);
  const sim = new GameSim({
    home: { players: h, starterIds: h.slice(0, 5).map((p) => p.id), coach },
    away: { players: a, starterIds: a.slice(0, 5).map((p) => p.id), coach: awayCoach },
    youSide: "home", injuries: false, speed: 3, onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.autoOffense = autoOffense;
  return sim;
}

export const OPP = [["curryst01", 2016], ["thompkl01", 2016], ["duranke01", 2017], ["greendr01", 2017], ["jordade01", 2016]];
// Shaq, Duncan, Rodman, Garnett, Gobert: no corner shooter on it.
export const BIGS = [["onealsh01", 2001], ["duncati01", 2003], ["rodmade01", 1996], ["garneke01", 2004], ["goberru01", 2019]];
export const SPACED = [["curryst01", 2016], ["thompkl01", 2016], ["allenra02", 2008], ["nashst01", 2007], ["piercpa01", 2008]];
export const coachWith = (...tactics) => ({ id: `plan:${tactics.join("-")}`, name: "T", specialTactics: tactics, preferred: [], buffs: {} });
