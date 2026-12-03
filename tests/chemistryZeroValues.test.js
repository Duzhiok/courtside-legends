/**
 * B175: `teamChemistry()` read `p.intangibles?.chemistryMagnet || 50` /
 * `leadership || 50`, so a legitimate 0 would silently read as 50.
 * Verification (scripts/measure/b175-verify.mjs): no real 0 exists today —
 * all 23,448 roster cards build intangibles in [15, 99] (min chemistryMagnet
 * 42, min leadership 32) and generated prospects carry no intangibles at all
 * (undefined reads 50 either way). So this fix is defensive-only: the three
 * reads become `?? 50`, and these tests pin that a 0 is honoured if one ever
 * arrives, while a missing value still defaults to 50.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { teamChemistry } from "../js/engine/chemistry.js";

// Minimal floor: five distinct positions / teams / same era, so the only
// thing that differs between lineups is the intangibles under test.
// pass 50 keeps the PG-organizer branch (pass >= 72) out of the way.
const POS = ["PG", "SG", "SF", "PF", "C"];
function player(i, intangibles) {
  return {
    id: `p${i}`,
    bref: `p${i}`,
    name: `p${i}`,
    pos: POS[i],
    playPos: POS[i],
    season: 2000,
    team: `T${i}`,
    pass: 50,
    iq: 50,
    personality: { ego: 50, team: 50, fiery: 50 },
    ...(intangibles === undefined ? {} : { intangibles }),
  };
}
const lineup = (intangibles) => POS.map((_, i) => player(i, intangibles));

test("B175: chemistryMagnet/leadership 0 is honoured, not read as 50", () => {
  const fifties = lineup({ chemistryMagnet: 50, leadership: 50 });
  const zeros = lineup({ chemistryMagnet: 0, leadership: 0 });
  const chemFifty = teamChemistry(fifties);
  const chemZero = teamChemistry(zeros);
  // Magnets avg 0 vs 50: (0-50)*0.22 = -11; leaders avg 0 vs 50: (0-50)*0.1 = -5.
  assert.ok(chemZero < chemFifty, `0-valued intangibles must lower chemistry (${chemZero} vs ${chemFifty})`);
  const diff = chemFifty - chemZero;
  assert.ok(diff >= 15 && diff <= 17, `expected a ~16 point drop, got ${diff}`);
});

test("B175: missing intangibles still default to 50", () => {
  const fifties = lineup({ chemistryMagnet: 50, leadership: 50 });
  const missing = lineup(undefined);
  assert.equal(teamChemistry(missing), teamChemistry(fifties));
});

test("B175: the point-guard read also honours 0 (chemistry.js:67)", () => {
  // PG with pass 80 triggers the organizer branch; only his magnet differs.
  const pgFifty = lineup({ chemistryMagnet: 50, leadership: 50 });
  const pgZero = lineup({ chemistryMagnet: 50, leadership: 50 });
  pgFifty[0].pass = 80;
  pgZero[0].pass = 80;
  pgZero[0].intangibles = { chemistryMagnet: 0, leadership: 50 };
  const chemFifty = teamChemistry(pgFifty);
  const chemZero = teamChemistry(pgZero);
  // Avg term: (0-50)/5*0.22 = -2.2; PG branch: (0-50)*0.08 = -4; total ~-6.2.
  assert.ok(chemZero < chemFifty, `PG magnet 0 must lower chemistry (${chemZero} vs ${chemFifty})`);
  const diff = chemFifty - chemZero;
  assert.ok(diff >= 5 && diff <= 7, `expected a ~6 point drop, got ${diff}`);
});
