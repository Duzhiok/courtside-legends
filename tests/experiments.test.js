import test from "node:test";
import assert from "node:assert/strict";
import { EXP_KEY, EXPERIMENTS, activeExperiments, experimentOn, experimentOptions, setExperiment } from "../js/core/experiments.js";

const memory = (initial) => {
  const map = new Map(initial === undefined ? [] : [[EXP_KEY, initial]]);
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

test("1. everything is off by default, with or without a page", () => {
  assert.equal(experimentOn("surge", { search: "", storage: memory() }), false);
  assert.deepEqual(experimentOptions({ search: "", storage: memory() }), {}, "no experiments = the default game's empty options");
  assert.equal(experimentOn("surge"), false, "no browser (node): off, no throw");
});

test("2. ?exp= turns a known experiment on and remembers it for the next load", () => {
  const storage = memory();
  assert.equal(experimentOn("surge", { search: "?exp=surge", storage }), true);
  assert.equal(storage.getItem(EXP_KEY), '["surge"]');
  assert.equal(experimentOn("surge", { search: "", storage }), true, "the reload without the URL still has it");
  assert.deepEqual(experimentOptions({ search: "", storage }), { surge: true });
});

test("3. a typo or an unknown name switches nothing on, and does not poison what is stored", () => {
  const storage = memory();
  assert.deepEqual([...activeExperiments({ search: "?exp=takeovr,__proto__,constructor", storage })], []);
  assert.equal(storage.getItem(EXP_KEY), null, "nothing worth remembering");
  assert.deepEqual([...activeExperiments({ search: "?exp=surge,nope", storage })], ["surge"]);
  assert.deepEqual([...activeExperiments({ search: "", storage: memory('["nope","surge","surge"]') })], ["surge"], "stored junk is dropped, duplicates collapse");
});

test("4. ?exp=off clears everything, and clears what was remembered", () => {
  const storage = memory('["surge"]');
  assert.equal(experimentOn("surge", { search: "", storage }), true);
  assert.equal(experimentOn("surge", { search: "?exp=OFF", storage }), false);
  assert.equal(storage.getItem(EXP_KEY), null);
  assert.equal(experimentOn("surge", { search: "", storage }), false);
});

test("5. broken or blocked storage is never a crash: off, and the URL still works for the page", () => {
  assert.equal(experimentOn("surge", { search: "", storage: memory("{not json") }), false);
  assert.equal(experimentOn("surge", { search: "", storage: memory('{"a":1}') }), false, "not a list: off");
  const blocked = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); } };
  assert.equal(experimentOn("surge", { search: "?exp=surge", storage: blocked }), true);
  assert.equal(experimentOn("surge", { search: "", storage: blocked }), false);
  assert.equal(experimentOn("surge", { search: "?exp=surge", storage: undefined }), true);
});

test("6. every registered experiment has a name in both languages", () => {
  for (const [name, label] of Object.entries(EXPERIMENTS)) {
    assert.ok(label.zh && label.en && label.zh !== label.en, name);
  }
});

test("7. setExperiment turns ONE on or off and remembers it; the others stay; a name nobody knows changes nothing", () => {
  const storage = memory('["surge","status"]');
  assert.deepEqual([...setExperiment("surge", false, { storage })], ["status"], "off removes just that one");
  assert.equal(storage.getItem(EXP_KEY), '["status"]');
  assert.deepEqual([...setExperiment("glue", true, { storage })].sort(), ["glue", "status"]);
  assert.deepEqual([...setExperiment("typo", true, { storage })].sort(), ["glue", "status"], "an unknown name is ignored");
  setExperiment("glue", false, { storage });
  setExperiment("status", false, { storage });
  assert.equal(storage.map.has(EXP_KEY), false, "the last switch off clears the key rather than storing []");
  assert.deepEqual([...setExperiment("surge", false, { storage: null })], [], "no storage: nothing to remember, no throw");
});

test("8. null / non-object env is treated as the default env, never a throw (B296, B295 finding 6)", () => {
  assert.deepEqual([...activeExperiments(null)], []);
  assert.deepEqual([...activeExperiments("junk")], []);
  assert.equal(experimentOn("surge", null), false);
  assert.deepEqual(experimentOptions(null), {});
  assert.deepEqual([...setExperiment("surge", true, null)], ["surge"], "no storage to remember in, still returns the set");
});

test("9. setExperiment with an unknown name changes nothing — including not writing storage (B296, B295 finding 6)", () => {
  const corrupt = '["nope","surge","surge"]';
  const storage = memory(corrupt);
  assert.deepEqual([...setExperiment("typo", true, { storage })], ["surge"], "returns the current (cleaned) set");
  assert.equal(storage.getItem(EXP_KEY), corrupt, "storage byte-identical: corrupt value not silently normalized");
  const empty = memory();
  assert.deepEqual([...setExperiment("typo", false, { storage: empty })], []);
  assert.equal(empty.map.has(EXP_KEY), false, "no key created for an unknown name");
});
