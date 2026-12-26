import test from "node:test";
import assert from "node:assert/strict";
import { prewarmWhenIdle } from "../js/audio/prewarm.js";
import { createAccountLinks } from "../js/cloud/accountLink.js";
import { portraitSrc, presetPortraitSvg, presetPortraitUri } from "../js/ui/avatarPortraitArt.js";
import { PORTRAIT_PRESETS } from "../js/data/avatarPortrait.js";

const throwing = (key, rest = {}) => Object.defineProperty({ ...rest }, key, { enumerable: true, get() { throw new Error("boom"); } });
function fakeTime() {
  let t = 0; const q = [];
  return { now: () => t, wait: (fn, ms) => q.push({ at: t + ms, fn }), pending: () => q.length,
    tick(ms) { const end = t + ms; for (;;) { q.sort((a, b) => a.at - b.at); if (!q.length || q[0].at > end) break; const j = q.shift(); t = Math.max(t, j.at); j.fn(); } t = end; } };
}
const mem = (init) => { let v = init; return { getItem: () => v, setItem: (k, x) => { v = x; }, raw: () => v }; };

test("anchor: valid prewarm/link/art inputs are unchanged", () => {
  const time = fakeTime(); let built = 0;
  prewarmWhenIdle(() => { built += 1; }, { ...time, lastInput: () => -1e9 });
  time.tick(10000); assert.equal(built, 1); assert.equal(time.pending(), 0);
  const links = createAccountLinks(mem(null));
  assert.deepEqual(links.link("acc-1", "u1", { confirmed: true }), { ok: true });
  assert.equal(links.userOf("acc-1"), "u1"); assert.equal(links.localOf("u1"), "acc-1");
  assert.equal(links.allows("acc-1", "u1"), true);
  links.unlink("acc-1"); assert.equal(links.userOf("acc-1"), null);
  assert.match(presetPortraitSvg(PORTRAIT_PRESETS[1]), /#e85d04/);
  assert.equal(portraitSrc({ kind: "photo", image: "data:image/png;base64,iVBORw0KGgo=" }), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(portraitSrc({ kind: "preset", presetId: "p2" }), presetPortraitUri(PORTRAIT_PRESETS[1]));
});

test("prewarm: corrupt opts/fns/timings fall back to defaults, never throw or poll forever", () => {
  // null / throwing-getter opts: defaults (real timers would leak, so only assert no sync throw via corrupt wait capture below)
  const time = fakeTime(); let built = 0;
  prewarmWhenIdle(() => { built += 1; }, { ...time, lastInput: () => -1e9, minAgeMs: "0", quietMs: false, pollMs: "1", giveUpMs: Infinity });
  time.tick(2000); assert.equal(built, 0, "string/boolean timings do not fabricate an immediate build");
  time.tick(1000); assert.equal(built, 1, "defaults apply");
  const t2 = fakeTime(); let b2 = 0;
  prewarmWhenIdle(() => { b2 += 1; }, { ...t2, lastInput: () => -1e9, minAgeMs: NaN, quietMs: Symbol("q"), pollMs: 0, giveUpMs: "x" });
  t2.tick(10000); assert.equal(b2, 1); assert.equal(t2.pending(), 0, "NaN timing does not poll forever");
  assert.doesNotThrow(() => prewarmWhenIdle(null, { ...fakeTime(), lastInput: () => -1e9 }));
  const t3 = fakeTime();
  assert.doesNotThrow(() => { prewarmWhenIdle(() => { throw new Error("ctx"); }, { ...t3, lastInput: () => -1e9 }); t3.tick(10000); });
  const t4 = fakeTime(); let b4 = 0;
  prewarmWhenIdle(() => { b4 += 1; }, throwing("now", { wait: t4.wait, lastInput: () => -1e9, done: () => { throw new Error("d"); } }));
  assert.doesNotThrow(() => t4.tick(10000)); assert.equal(b4, 0, "throwing now getter fabricates no build");
  const t5 = fakeTime(); let b5 = 0;
  prewarmWhenIdle(() => { b5 += 1; }, { ...t5, now: () => "99999", lastInput: () => "0", done: () => "false" });
  t5.tick(10000); assert.equal(b5, 0, "corrupt clock/done fabricates no build"); assert.equal(t5.pending(), 0, "and does not poll forever");
});

test("accountLink: only real string ids + real true confirmation link; prototype keys are ordinary", () => {
  const store = mem(null); const links = createAccountLinks(store);
  for (const [a, u] of [[123, "u1"], ["acc", 42], [{ toString: () => "acc" }, "u1"], ["acc", ["u1"]], [Symbol("a"), "u1"], ["acc", 1n], [true, "u1"]]) {
    assert.deepEqual(links.link(a, u, { confirmed: true }), { ok: false, reason: "missing-id" });
  }
  assert.equal(store.raw(), null, "nothing written for corrupt ids");
  assert.deepEqual(links.link("acc-1", "u1", { confirmed: "false" }), { ok: false, reason: "needs-confirmation" });
  assert.deepEqual(links.link("acc-1", "u1", null), { ok: false, reason: "needs-confirmation" });
  assert.deepEqual(links.link("acc-1", "u1", throwing("confirmed")), { ok: false, reason: "needs-confirmation" });
  assert.equal(links.userOf("constructor"), null); assert.equal(links.userOf("__proto__"), null); assert.equal(links.userOf("toString"), null);
  assert.equal(links.allows("constructor", "u1"), false); assert.equal(links.localOf(42), null); assert.equal(links.userOf(42), null);
  assert.deepEqual(links.link("__proto__", "u9", { confirmed: true }), { ok: true });
  assert.equal(links.userOf("__proto__"), "u9"); assert.equal(links.localOf("u9"), "__proto__");
  links.unlink("__proto__"); assert.equal(links.userOf("__proto__"), null);
  links.unlink(Symbol("x")); links.unlink(42);
});

test("accountLink: corrupt stored map is sanitized; storage failure is reported, not thrown/fabricated", () => {
  const links = createAccountLinks(mem(JSON.stringify({ "acc-1": 42, "acc-2": { x: 1 }, "acc-3": "u3", "acc-4": "", "acc-5": null })));
  assert.equal(links.userOf("acc-1"), null); assert.equal(links.userOf("acc-2"), null);
  assert.equal(links.userOf("acc-3"), "u3"); assert.equal(links.localOf(42), null);
  assert.deepEqual(links.link("acc-1", "u1", { confirmed: true }), { ok: true }, "corrupt entry does not block a real link");
  const nonString = createAccountLinks({ getItem: () => ({ toString: () => '{"acc-1":"u1"}' }), setItem() {} });
  assert.equal(nonString.userOf("acc-1"), null, "non-string storage value is not coerced");
  const broken = createAccountLinks({ getItem: () => null, setItem() { throw new Error("quota"); } });
  assert.deepEqual(broken.link("acc-1", "u1", { confirmed: true }), { ok: false, reason: "storage-unavailable" });
  assert.doesNotThrow(() => broken.unlink("acc-1"));
  const noStore = createAccountLinks(null);
  assert.equal(noStore.userOf("acc-1"), null);
  assert.deepEqual(noStore.link("acc-1", "u1", { confirmed: true }), { ok: false, reason: "storage-unavailable" });
});

test("avatarPortraitArt: corrupt preset/resolved falls back to default preset, image is whitelist-only", () => {
  const def = presetPortraitUri(PORTRAIT_PRESETS[0]);
  assert.equal(presetPortraitUri(null), def);
  assert.equal(presetPortraitUri(throwing("id")), def);
  assert.equal(presetPortraitUri({ id: ["p2"] }), def);
  assert.equal(presetPortraitUri("p2"), def);
  for (const bad of [null, undefined, 42, "photo", throwing("kind"), throwing("image", { kind: "photo" })]) {
    assert.equal(portraitSrc(bad), def);
  }
  for (const img of [42, {}, ["data:image/png;base64,AAAA"], "javascript:alert(1)", "https://evil.example/x.png",
    'x" onerror="alert(1)', "data:image/svg+xml;base64,PHN2Zz4=", `data:image/png;base64,${"A".repeat(40001)}`]) {
    assert.equal(portraitSrc({ kind: "photo", image: img }), def, `corrupt image ${String(img).slice(0, 30)}`);
    assert.equal(portraitSrc({ kind: "3d", image: img }), def);
  }
  assert.equal(portraitSrc({ kind: "preset", presetId: "constructor" }), def);
  assert.equal(portraitSrc({ kind: "preset", presetId: throwing("x") && "p3" }), presetPortraitUri(PORTRAIT_PRESETS[2]));
});
