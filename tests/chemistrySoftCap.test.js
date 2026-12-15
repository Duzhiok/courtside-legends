// B174 V4: chemistry gets diminishing returns above a knee instead of a hard 95 wall (js/engine/chemistry.js CHEM_SOFT / softChem).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHEM_SOFT, softChem, teamChemistry } from "../js/engine/chemistry.js";
import { seasonToCard } from "../js/data/players.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

// Every real team-season's best five by overall: the population the old 95 wall flattened.
const starts = [];
{
  const byTeam = new Map();
  for (const r of ROWS) { const k = `${r.team}|${r.season}`; if (!byTeam.has(k)) byTeam.set(k, []); byTeam.get(k).push(seasonToCard(r)); }
  for (const cards of byTeam.values()) if (cards.length >= 5) starts.push(cards.sort((a, b) => (b.ovr || 0) - (a.ovr || 0)).slice(0, 5));
}
const chems = starts.map((five) => teamChemistry(five));

test("softChem: untouched at or below the knee, `slope` per point above it, continuous and strictly rising", () => {
  const { knee, slope } = CHEM_SOFT;
  for (const x of [0, 15, 50, 83, knee]) assert.equal(softChem(x), x);
  assert.equal(softChem(knee + 10), knee + 10 * slope);
  assert.equal(softChem(knee + 25.5), knee + 25.5 * slope);
  let prev = -Infinity;
  for (let x = 40; x <= 130; x += 0.5) { const y = softChem(x); assert.ok(y > prev, `rising at ${x}`); prev = y; }
});

test("softChem pins the owner's table shape: the curve bends at the knee and not before", () => {
  assert.ok(softChem(CHEM_SOFT.knee + 1) - softChem(CHEM_SOFT.knee) < 1);
  assert.ok(softChem(CHEM_SOFT.knee) - softChem(CHEM_SOFT.knee - 1) === 1);
});

test("the visible number stays a sane 15..100", () => {
  assert.ok(chems.length > 1000);
  assert.ok(Math.min(...chems) >= 15);
  assert.ok(Math.max(...chems) <= CHEM_SOFT.cap);
  assert.equal(CHEM_SOFT.cap, 100);
});

test("the old wall is gone: real fives no longer pile up on one number", () => {
  const atWall = chems.filter((c) => c >= CHEM_SOFT.cap).length / chems.length;
  // measured over all 1659 real team-seasons' best five: before 60.2% on the max (95) and 16 distinct values; now 0.7% on the max (100) and 21
  assert.ok(atWall < 0.02, `${(atWall * 100).toFixed(1)}% of real fives sit on the cap`);
  assert.ok(new Set(chems).size >= 20, `${new Set(chems).size} distinct values`);
});

test("the level is kept: the average real starting five stays near where it was (league does not drift)", () => {
  // before B174 V4 (V1 only) this was 93.0; knee 75 would have made it 86.5 (-1% league points)
  const m = avg(chems);
  assert.ok(m > 91 && m < 94.5, `mean real start-five chemistry ${m.toFixed(1)}`);
});

test("no lineup is ever worse off than before at or under the knee, and none better off than the raw sum", () => {
  // the transform only ever takes away above the knee: a lineup's chemistry can only equal or sit under its raw sum
  for (const x of [20, 60, 80, 87.5, 90, 99, 110]) assert.ok(softChem(x) <= x);
});
