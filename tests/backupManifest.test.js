// B197 — the backup manifest must classify EVERY storage key the game uses. A feature that adds a key and forgets the manifest
// would silently fall out of the player's backup (or, worse, leak a token into one); this test is what makes that impossible.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { EXACT_KEYS, NOT_LOCAL_STORAGE, PREFIXES, RESTORE_CLEARS, classifyKey } from "../js/data/backupManifest.js";

const ROOT = new URL("../js", import.meta.url).pathname;
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith(".js") ? [p] : [];
});

const START = "(?:cls|courtside|cl-network)";
const PATTERNS = [
  // const SOMETHING_KEY = "cls_..." (B245: LEGACY_* read-only migration keys and DB_NAME/CACHE_NAME/DB store names
  // hid behind constant names without KEY/PREFIX in them, so the scan never saw them — include those shapes too)
  new RegExp(`\\b[A-Za-z0-9_]*(?:KEY|Key|PREFIX|LEGACY_[A-Z0-9_]+|DB_NAME|CACHE_NAME)[A-Za-z0-9_]*\\s*=\\s*["'\`](${START}[^"'\`$]*)["'\`]`, "g"),
  new RegExp(`\\bDB\\s*=\\s*["'\`](${START}[^"'\`$]*)["'\`]`, "g"),
  // getItem("cls_...") / setItem(...) / removeItem(...) — B245: ANY literal key, not only cls/courtside ones, so a
  // sessionStorage flag like "architect-just-unlocked" cannot slip past the registry either
  new RegExp(`(?:getItem|setItem|removeItem)\\(\\s*["'\`]([a-z][a-z0-9_.\\-:]*)["'\`]`, "g"),
  // const KEY = (profile) => `cls_audio_v1:${profile}`
  new RegExp(`\\b[A-Za-z0-9_]*KEY\\s*=\\s*\\([^)]*\\)\\s*=>\\s*\`(${START}[^\`$]*)`, "g"),
  // B280: an inline template key anywhere - getItem(`cls_x:${id}`), a builder with no KEY in its name, a return value.
  // The literal prefix right after the backtick is the tell; HTML templates never start with a storage-key prefix.
  new RegExp(`\`(${START}[a-zA-Z0-9_.:\\-]*)(?:\\$\\{|\`)`, "g"),
  // B280: bracket access - localStorage["cls_x"] / sessionStorage['cls_x'] bypasses the getItem-literal pattern
  new RegExp(`(?:localStorage|sessionStorage)\\s*\\[\\s*["'\`]([a-z][a-z0-9_.\\-:]*)["'\`]\\s*\\]`, "g"),
];

/** @returns {Map<string, string>} storage key (or key prefix) → first file that uses it */
function keysInSource() {
  const found = new Map();
  for (const file of walk(ROOT)) {
    const text = readFileSync(file, "utf8");
    for (const re of PATTERNS) {
      for (const m of text.matchAll(re)) if (!found.has(m[1])) found.set(m[1], file.slice(ROOT.length + 1));
    }
  }
  return found;
}

const classified = (key) => classifyKey(key) ?? classifyKey(`${key}:`); // a bare prefix such as "cl-network-v1"

test("every storage key in the source is classified in the backup manifest", () => {
  const found = keysInSource();
  assert.ok(found.size >= 30, `the scan found only ${found.size} keys - the patterns are broken, not the game`);
  const unknown = [...found].filter(([k]) => !NOT_LOCAL_STORAGE.includes(k) && !classified(k));
  assert.deepEqual(unknown, [], "classify these in js/data/backupManifest.js: progress (backed up), preference, secret or internal");
});

test("the manifest has no dead entries: every listed key is still used somewhere", () => {
  const used = new Set(keysInSource().keys());
  const usedAsPrefix = (p) => [...used].some((k) => `${k}:` === p || k === p || p.startsWith(k));
  const dead = [
    ...Object.keys(EXACT_KEYS).filter((k) => !used.has(k)),
    ...PREFIXES.map((p) => p.prefix).filter((p) => !usedAsPrefix(p)),
  ];
  assert.deepEqual(dead, [], "remove keys the game no longer writes");
});

test("the non-localStorage registry is live and disjoint: every entry is a real store name, none is also a classified key", () => {
  const used = keysInSource();
  for (const name of NOT_LOCAL_STORAGE) {
    assert.ok(used.has(name), `${name} is registered as non-localStorage but no longer appears in js/ - drop the stale entry`);
    assert.equal(classifyKey(name), null, `${name} is both a classified localStorage key and a non-localStorage name`);
  }
});

test("anything cloud is a secret: a token or sync state must never travel in a backup file", () => {
  const cloud = [...keysInSource().keys()].filter((k) => k.startsWith("cls_cloud_"));
  assert.ok(cloud.length >= 5);
  for (const k of cloud) assert.equal(classifyKey(k).kind, "secret", k);
});

test("the keys a restore clears are internal, so they are never exported and never confused with progress", () => {
  for (const k of RESTORE_CLEARS) assert.equal(classifyKey(k).kind, "internal", k);
});

test("classification is total and sane", () => {
  assert.equal(classifyKey("cls_accounts_v1").kind, "progress");
  assert.equal(classifyKey("cl-network-v1:film:acc-9").group, "network");
  assert.equal(classifyKey("cls_audio_v1:acc-9").kind, "preference");
  assert.equal(classifyKey("totally-unknown"), null);
  assert.equal(classifyKey(42), null);
  for (const [k, v] of Object.entries(EXACT_KEYS)) {
    assert.ok(["progress", "preference", "secret", "internal"].includes(v.kind), k);
    if (v.kind === "progress") assert.ok(v.group, `${k} needs a summary group`);
  }
});
