import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import * as tuning from "../js/core/tuning.js";
import * as balance from "../js/career/balance.js";
import * as library from "../js/audio/playlistStore.js";
import { DEFAULTS, getSettings, updateSettings, useProfile } from "../js/audio/audioManager.js";

test("B354 anchor: tuning tables re-exported via balance are the same frozen objects (B297), values unchanged", () => {
  for (const name of ["HIGHLIGHT_SCORING", "HIGHLIGHT_BLOCKS", "HIGHLIGHT_THREES", "HIGHLIGHT_TRIPLE_DOUBLE"]) {
    assert.equal(balance[name], tuning[name], name);
    assert.equal(Object.isFrozen(balance[name]), true, name);
  }
  for (const tier of tuning.HIGHLIGHT_SCORING) assert.equal(Object.isFrozen(tier), true);
  assert.equal(balance.GOAL_STAR_POINTS, 30);
  assert.equal(DEFAULTS.mode, "off", "music default stays off");
});

test("B354 addFiles: null / non-file entries are rejected, not thrown on", async () => {
  library._resetForTests();
  const good = { name: "a.mp3", size: 10, type: "audio/mpeg" };
  const r = await library.addFiles("p354", [null, undefined, 42, "x.mp3", good]);
  assert.deepEqual(r.added.map((t) => t.name), ["a"]);
  assert.deepEqual(r.rejected.map((x) => x.reason), ["not-audio", "not-audio", "not-audio", "not-audio"]);
  assert.deepEqual(r.rejected.map((x) => x.name), [undefined, undefined, undefined, undefined]);
});

test("B354 updateSettings: invalid mode/repeat fall back like readSettings, valid values unchanged", () => {
  globalThis.localStorage = createMemoryStorage();
  useProfile("b354");
  updateSettings({ mode: "playlist", repeat: "one" });
  assert.deepEqual([getSettings().mode, getSettings().lastMode, getSettings().repeat], ["playlist", "playlist", "one"]);
  updateSettings({ mode: "loud", repeat: "sometimes" });
  assert.deepEqual([getSettings().mode, getSettings().repeat], [DEFAULTS.mode, DEFAULTS.repeat]);
  assert.equal(getSettings().lastMode, "playlist", "invalid mode must not clobber lastMode");
  const stored = JSON.parse(globalThis.localStorage.getItem("cls_audio_v1:b354"));
  assert.deepEqual([stored.mode, stored.repeat], [DEFAULTS.mode, DEFAULTS.repeat], "persisted settings are sanitised too");
  updateSettings({ mode: "dynamic", repeat: "off" });
  assert.deepEqual([getSettings().mode, getSettings().lastMode, getSettings().repeat], ["dynamic", "dynamic", "off"]);
  delete globalThis.localStorage;
});
