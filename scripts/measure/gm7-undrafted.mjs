// B277: how many real prospects does a league-career draft throw away, and are any of them worth signing?
//   node scripts/measure/gm7-undrafted.mjs
// Deterministic. The draft takes PICKS (2 rounds x 30 teams) out of the class and the rest is discarded:
// leagueDraft.advanceDraftRoundIfNeeded never moves a left-over prospect into the free-agent pool.
// The CPU drafts on the public board (B271), so "who is left" is approximated as everyone outside the top PICKS by the public
// consensus value, current * 10 + potential * 2 (cpuScore's weights; its positional-need term is ignored, so this is an estimate).
// "Truth potential" is the best real card a historical prospect ever had (draftScouting.prospectTruth): what signing him would
// really get. Only historical classes can have left-overs: a generated class is exactly as big as the picks and is drafted out.
import { readFileSync } from "node:fs";
import { PLAYERS, seasonToCard } from "../../js/data/players.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { rookieClassForYear } from "../../js/engine/leagueDraft.js";
import { consensusView, prospectTruth } from "../../js/engine/draftScouting.js";

const PICKS = 60;
const BARS = [60, 65, 70, 75, 80];
const ERAS = [
  ["classic (1990-2004)", 1990, 2004],
  ["middle  (2005-2015)", 2005, 2015],
  ["modern  (2016-2022)", 2016, 2022],
];

const rows = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(rows);
PLAYERS.push(...rows.map(seasonToCard));

const byYear = [];
for (let year = 1990; year <= 2022; year++) {
  const seed = `gm7:${year}:draft`;
  const historical = rookieClassForYear(year, { seed, minimumSize: 0 }).filter((p) => p.source === "historical-debut");
  if (!historical.length) continue;
  const ranked = historical
    .map((p) => {
      const known = consensusView(p, { seed });
      return { value: known.current * 10 + known.potential * 2, potential: prospectTruth(p).potential };
    })
    .sort((a, b) => b.value - a.value);
  const left = ranked.slice(PICKS);
  byYear.push({
    year,
    class: historical.length,
    left: left.length,
    atLeast: BARS.map((bar) => left.filter((e) => e.potential >= bar).length),
    best: left.length ? Math.max(...left.map((e) => e.potential)) : null,
  });
}

const pad = (value, width) => String(value).padStart(width);
console.log(`year  class  left   left-over with truth potential >= ${BARS.join(" / ")}   best`);
for (const y of byYear) {
  console.log(`${y.year}  ${pad(y.class, 5)}  ${pad(y.left, 4)}   ${y.atLeast.map((n) => pad(n, 3)).join(" / ")}                         ${y.best ?? "-"}`);
}
const mean = (list, pick) => list.reduce((sum, item) => sum + pick(item), 0) / Math.max(1, list.length);
console.log("\nper year, by era (mean over the years of the era):");
console.log("era                  left   " + BARS.map((bar) => `>=${bar}`.padStart(5)).join(" "));
for (const [name, from, to] of ERAS) {
  const years = byYear.filter((y) => y.year >= from && y.year <= to);
  console.log(`${name}  ${mean(years, (y) => y.left).toFixed(1).padStart(5)}  ${BARS.map((_, i) => mean(years, (y) => y.atLeast[i]).toFixed(1).padStart(5)).join(" ")}`);
}
