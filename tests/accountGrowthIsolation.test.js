// Account card growth (training camp, Academy, stars, growth points) lives in
// account.cardMods and is applied by applyCardMods. Four places are isolated
// from it BY CONSTRUCTION: Gold Challenge / Career GM (js/career), Reborn,
// the coaching modes, and the online server. They build their own rosters and
// never read an account's owned cards, so Academy gains cannot leak into them.
//
// That isolation was never pinned (only the breakthrough skill had a test), so
// a single future import could break it silently. This test pins the contract
// without deciding the open product question of whether trained cards should
// count in duels / hosted league (they do today; see ACADEMY-PHASE0-AUDIT.md).
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname;
const ISOLATED_DIRS = ["js/career", "js/reborn", "js/coaching", "js/modes", "server"];

// Anything that reads or applies an account's card growth.
const FORBIDDEN = [
  "cardMods",
  "resolvePlayers",
  "accountToTeam",
  "applyCardMods",
  "applyTrainingBonus",
  "trainingCamp",
  "accountProgress",
];

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(m?js)$/.test(name) ? [path] : [];
  });
}

/** Every [file, forbidden word] pair found in the given files. */
function leaks(files, read = (f) => readFileSync(f, "utf8")) {
  return files.flatMap((file) => {
    const text = read(file);
    return FORBIDDEN.filter((word) => text.includes(word)).map((word) => `${relative(ROOT, file)}: ${word}`);
  });
}

test("the scanner really sees the isolated modes (it cannot pass by scanning nothing)", () => {
  for (const dir of ISOLATED_DIRS) {
    const files = sourceFiles(join(ROOT, dir));
    assert.ok(files.length >= 3, `${dir} should contain source files, found ${files.length}`);
  }
});

test("the scanner catches a leak (mutation control)", () => {
  const fake = { "a.js": "import { resolvePlayers } from '../data/account.js';", "b.js": "const x = 1;" };
  assert.deepEqual(
    leaks(Object.keys(fake), (f) => fake[f]).map((s) => s.split(": ")[1]),
    ["resolvePlayers"],
  );
});

for (const dir of ISOLATED_DIRS) {
  test(`${dir} never reads or applies an account's card growth`, () => {
    const found = leaks(sourceFiles(join(ROOT, dir)));
    assert.deepEqual(found, [], `Academy / training growth could leak into ${dir}:\n${found.join("\n")}`);
  });
}
