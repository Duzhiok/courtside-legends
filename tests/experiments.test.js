import test from "node:test";
import assert from "node:assert/strict";
import { EXP_KEY, EXPERIMENTS, activeExperiments, experimentOn, experimentOptions } from "../js/core/experiments.js";

const memory = (initial) => {
  const map = new Map(initial === undefined ? [] : [[EXP_KEY, initial]]);
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

test("1. everything is off by default, with or without a page", () => {
  assert.equal(experimentOn("takeover", { search: "", storage: memory() }), false);
  assert.deepEqual(experimentOptions({ search: "", storage: memory() }), {}, "no experiments = the default game's empty options");
  assert.equal(experimentOn("takeover"), false, "no browser (node): off, no throw");
});

test("2. ?exp= turns a known experiment on and remembers it for the next load", () => {
  const storage = memory();
  assert.equal(experimentOn("takeover", { search: "?exp=takeover", storage }), true);
  assert.equal(storage.getItem(EXP_KEY), '["takeover"]');
  assert.equal(experimentOn("takeover", { search: "", storage }), true, "the reload without the URL still has it");
  assert.deepEqual(experimentOptions({ search: "", storage }), { takeover: true });
});

test("3. a typo or an unknown name switches nothing on, and does not poison what is stored", () => {
  const storage = memory();
  assert.deepEqual([...activeExperiments({ search: "?exp=takeovr,__proto__,constructor", storage })], []);
  assert.equal(storage.getItem(EXP_KEY), null, "nothing worth remembering");
  assert.deepEqual([...activeExperiments({ search: "?exp=takeover,nope", storage })], ["takeover"]);
  assert.deepEqual([...activeExperiments({ search: "", storage: memory('["nope","takeover","takeover"]') })], ["takeover"], "stored junk is dropped, duplicates collapse");
});

test("4. ?exp=off clears everything, and clears what was remembered", () => {
  const storage = memory('["takeover"]');
  assert.equal(experimentOn("takeover", { search: "", storage }), true);
  assert.equal(experimentOn("takeover", { search: "?exp=OFF", storage }), false);
  assert.equal(storage.getItem(EXP_KEY), null);
  assert.equal(experimentOn("takeover", { search: "", storage }), false);
});

test("5. broken or blocked storage is never a crash: off, and the URL still works for the page", () => {
  assert.equal(experimentOn("takeover", { search: "", storage: memory("{not json") }), false);
  assert.equal(experimentOn("takeover", { search: "", storage: memory('{"a":1}') }), false, "not a list: off");
  const blocked = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); } };
  assert.equal(experimentOn("takeover", { search: "?exp=takeover", storage: blocked }), true);
  assert.equal(experimentOn("takeover", { search: "", storage: blocked }), false);
  assert.equal(experimentOn("takeover", { search: "?exp=takeover", storage: undefined }), true);
});

test("6. every registered experiment has a name in both languages", () => {
  for (const [name, label] of Object.entries(EXPERIMENTS)) {
    assert.ok(label.zh && label.en && label.zh !== label.en, name);
  }
});
