/**
 * The seed audit (AS5d follow-up): `seededStream("label")` used to be seed 0 for EVERY label. The helper hashes now; this keeps the callers honest too:
 * production code names a game by `hashSeed(...)` or a number, never by a bare string literal, so a reader can see the seed is a real one.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { hashSeed, seededStream } from "../js/core/seededRandom.js";

const ROOT = new URL("../js/", import.meta.url).pathname;
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n.endsWith(".js") ? [join(dir, n)] : []));

test("no production file hands a bare string literal to seededStream", () => {
  const bad = [];
  for (const file of walk(ROOT)) {
    if (file.endsWith("core/seededRandom.js")) continue;
    readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      if (/seededStream\(\s*(`|"|')/.test(line)) bad.push(`${file.replace(ROOT, "js/")}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, [], "wrap it: seededStream(hashSeed(label))");
});

test("two labels are two games, one label is one game, and a label is hashed exactly like hashSeed does", () => {
  assert.notEqual(seededStream("a")(), seededStream("b")());
  assert.equal(seededStream("a")(), seededStream("a")());
  assert.equal(seededStream("a")(), seededStream(hashSeed("a"))());
  assert.equal(seededStream(7)(), seededStream(7)(), "a number is untouched");
});
