/**
 * GM4-S1 (B278): with the contract rule OFF the offseason is exactly what it was. This pins one fixed league's whole development step (every
 * card, every salary, every contract, the user's log) to a fingerprint taken BEFORE the contract rule existed. Nothing in that step may read the
 * rule unless a caller hands it in, so a save that never turned `?exp=contracts` on can never feel it.
 *
 * If this fails after a change to develop.js, the change touched the default path: fix the change, do not re-pin the number.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { developLeagueRosters } from "../js/engine/develop.js";
import { hashSeed, seededStream } from "../js/core/seededRandom.js";

const STAT = ["scoring", "three", "mid", "paint", "pass", "defense", "rebound", "steal", "block", "speed", "strength", "stamina", "iq", "clutch"];

function card(bref, overrides = {}) {
  return {
    id: `${bref}-2030`, bref, name: bref, season: 2030, age: 27, pos: "SF", overall: 70, salary: 120,
    ...Object.fromEntries(STAT.map((key) => [key, 70])),
    ...overrides,
  };
}

/** A user club and a CPU club: a man with no contract, a rookie-scale deal in its last year, a mid-contract man, and one just signed this year. */
function league() {
  return {
    year: 2030,
    userTeamId: "USER",
    teams: {
      USER: {
        players: [
          card("nocontract"),
          card("rookie", { age: 22, salary: 80, contract: { kind: "rookie-scale", signedYear: 2026, salary: 80, yearsRemaining: 1, rookieScale: true } }),
          card("midway", { salary: 150, contract: { kind: "standard", signedYear: 2028, salary: 150, yearsRemaining: 3 } }),
          card("justsigned", { salary: 90, contract: { kind: "standard", signedYear: 2030, salary: 90, yearsRemaining: 1 } }),
        ],
      },
      CPU: {
        players: [
          card("cpuexpiring", { overall: 78, salary: 200, contract: { kind: "standard", signedYear: 2027, salary: 200, yearsRemaining: 1 } }),
          card("cpufree", { age: 31 }),
        ],
      },
    },
    playerSeason: {
      "USER:rookie-2030": { stats: { gp: 70, min: 70 * 24, pts: 70 * 14, reb: 70 * 4, ast: 70 * 3 } },
      "USER:nocontract-2030": { stats: { gp: 80, min: 80 * 30, pts: 80 * 22, reb: 80 * 6, ast: 80 * 5 } },
      "CPU:cpuexpiring-2030": { stats: { gp: 82, min: 82 * 34, pts: 82 * 26, reb: 82 * 7, ast: 82 * 6 } },
    },
  };
}

test("the default offseason is bit-for-bit what it was before contracts could expire", () => {
  const season = league();
  const log = developLeagueRosters(season, { rng: seededStream(7) });
  const fingerprint = hashSeed(JSON.stringify({ teams: season.teams, log }));
  assert.equal(fingerprint, PINNED, `the default development step changed (fingerprint ${fingerprint})`);
});

test("handing in no contract rule is the same as the default", () => {
  const a = league();
  const b = league();
  const logA = developLeagueRosters(a, { rng: seededStream(7) });
  const logB = developLeagueRosters(b, { rng: seededStream(7), contracts: undefined });
  assert.deepEqual(a.teams, b.teams);
  assert.deepEqual(logA, logB);
});

// Taken from develop.js as it was before B278 (run twice, the same). The fixture walks all three contract paths: a rookie deal that expires and is
// repriced (80 -> 147, years stuck at 0), a mid-contract man whose salary stays put, and a man signed this very year whose first step is skipped.
const PINNED = 1124359633;
