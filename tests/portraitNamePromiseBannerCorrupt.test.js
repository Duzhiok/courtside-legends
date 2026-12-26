// B404: corrupt-input review of js/ui/portraitFor.js, js/ui/myTeamViewKit.js,
// js/ui/promiseBannerView.js. Valid inputs must stay byte-identical; corrupt
// inputs must not fabricate names/reasons/readings/settlement state or let
// throwing getters/toString penetrate.
import test from "node:test";
import assert from "node:assert/strict";
import { portraitFor } from "../js/ui/portraitFor.js";
import { displayName } from "../js/ui/myTeamViewKit.js";
import { promiseBannerHtml } from "../js/ui/promiseBannerView.js";

const store = { getItem: () => null, setItem: () => {} };
const boom = (msg) => { throw new Error(msg); };

test("portraitFor: valid account/guest unchanged (anchor)", () => {
  const a = { id: "acc-7", avatar: { hair: "red" } };
  const first = portraitFor(a, { store });
  assert.equal(first.kind, "preset");
  assert.equal(portraitFor(a, { store }).src, first.src, "deterministic");
  const guest = portraitFor(null, { store });
  assert.equal(guest.presetId, "p4");
  assert.equal(guest.chosen, false);
  assert.match(guest.src, /^data:image\/svg\+xml/);
});

test("portraitFor: throwing opts/account getters fall back, never penetrate", () => {
  assert.equal(portraitFor(null, { get store() { boom("store"); } }).presetId, "p4");
  const noPortrait = portraitFor({ id: "acc-7", get avatarPortrait() { boom("ap"); } }, { store });
  assert.equal(noPortrait.presetId, portraitFor({ id: "acc-7" }, { store }).presetId);
  const noLook = portraitFor({ id: "acc-7", get avatar() { boom("av"); } }, { store });
  assert.equal(noLook.kind, "preset");
  assert.equal(portraitFor({ get id() { boom("id"); } }, { store }).presetId, "p4", "unreadable id seeds as guest");
});

test("portraitFor: non-string id never coerces into a seed", () => {
  for (const id of [Symbol("x"), 123, true, ["acc-7"], { toString: () => "acc-7" }, { toString() { boom("ts"); } }]) {
    assert.equal(portraitFor({ id }, { store }).presetId, "p4", `id ${typeof id} seeds as guest`);
  }
  assert.equal(portraitFor("acc", { store }).presetId, "p4");
  assert.equal(portraitFor(null, Symbol("o")).presetId, "p4");
});

test("displayName: valid names unchanged, NFC + en fallback (anchor)", () => {
  assert.equal(displayName({ name: "Jokic\u0301" }, "zh"), "Joki\u0107");
  assert.equal(displayName({ name: "x", nameEn: "Joki\u0107" }, "en"), "Joki\u0107");
  assert.equal(displayName({ name: "x", nameEn: "" }, "en"), "x");
  assert.equal(displayName(null, "en"), "");
  assert.equal(displayName(undefined, "zh"), "");
});

test("displayName: non-string names render empty, never fabricated text", () => {
  for (const junk of [123, true, {}, ["Fake"], Symbol("n"), { toString: () => "Fake" }]) {
    assert.equal(displayName({ name: junk }, "zh"), "", `name ${typeof junk}`);
  }
  assert.equal(displayName({ name: "Real", nameEn: 123 }, "en"), "Real", "corrupt nameEn falls back to name");
  assert.equal(displayName({ name: "Real", nameEn: { toString: () => "Fake" } }, "en"), "Real");
});

test("displayName: throwing getters/toString do not penetrate", () => {
  assert.equal(displayName({ name: { toString() { boom("ts"); } } }, "zh"), "");
  assert.equal(displayName({ get name() { boom("g"); } }, "zh"), "");
  assert.equal(displayName({ name: "Real", get nameEn() { boom("g"); } }, "en"), "Real");
});

const VALID = '<section class="reborn-promise-banner"><h3>承诺结算</h3>'
  + '<p class="promise-line kept">✓ 好 （信任 +2 · 关系 -1）</p></section>';

test("promiseBannerHtml: valid settled list unchanged (anchor)", () => {
  assert.equal(promiseBannerHtml({ settled: [] }), "");
  assert.equal(promiseBannerHtml(), "");
  assert.equal(
    promiseBannerHtml({ settled: [{ status: "fulfilled", reason: "好", reasonEn: "ok", effects: { trust: 2, relationship: -1 } }], lang: "zh" }),
    VALID,
  );
  assert.ok(promiseBannerHtml({ settled: [{ status: "broken", reason: "<b>x</b>", effects: {} }] }).includes("&lt;b&gt;"), "reason stays escaped");
});

test("promiseBannerHtml: corrupt args/settled render empty, never throw", () => {
  for (const junk of [null, "x", 42, Symbol("a")]) assert.equal(promiseBannerHtml(junk), "", `args ${typeof junk}`);
  for (const junk of ["x", 42, { length: 1 }, null, Symbol("s")]) {
    assert.equal(promiseBannerHtml({ settled: junk }), "", `settled ${typeof junk}`);
  }
  assert.equal(promiseBannerHtml({ get settled() { boom("g"); } }), "");
  const evil = new Proxy([], { get(t, p) { if (p === Symbol.iterator) boom("it"); return t[p]; } });
  assert.equal(promiseBannerHtml({ settled: evil }), "");
});

test("promiseBannerHtml: corrupt entries dropped, unknown status never fabricates broken", () => {
  assert.equal(promiseBannerHtml({ settled: [null, "x", 42] }), "");
  assert.equal(promiseBannerHtml({ settled: [{ status: "open", reason: "r", effects: { trust: 1 } }] }), "");
  assert.equal(promiseBannerHtml({ settled: [{ status: "kept", reason: "r", effects: {} }] }), "");
  assert.equal(promiseBannerHtml({ settled: [{ get status() { boom("g"); } }] }), "");
  const mixed = promiseBannerHtml({ settled: [null, { status: "fulfilled", reason: "好", effects: { trust: 2, relationship: -1 } }] });
  assert.equal(mixed, VALID, "valid entry survives corrupt siblings");
});

test("promiseBannerHtml: corrupt effects/reason never fabricate readings or text", () => {
  const html = promiseBannerHtml({
    settled: [{ status: "broken", reason: { toString: () => "Fake" }, effects: { trust: "5", relationship: true } }],
  });
  assert.ok(html.includes("✗  （信任 0 · 关系 0）"), html);
  for (const trust of [Infinity, NaN, Symbol("t"), { valueOf: () => 9 }, [5]]) {
    const out = promiseBannerHtml({ settled: [{ status: "broken", reason: "r", effects: { trust } }] });
    assert.ok(out.includes("信任 0"), `trust ${typeof trust}: ${out}`);
  }
  const getterFx = promiseBannerHtml({
    settled: [{ status: "broken", reason: "r", effects: { get trust() { boom("g"); }, relationship: -3 } }],
  });
  assert.ok(getterFx.includes("信任 0 · 关系 -3"), getterFx);
  const noFx = promiseBannerHtml({ settled: [{ status: "broken", reason: "r", get effects() { boom("g"); } }] });
  assert.ok(noFx.includes("信任 0 · 关系 0"), noFx);
  const noReason = promiseBannerHtml({ settled: [{ status: "broken", get reason() { boom("g"); }, effects: { trust: 1 } }] });
  assert.ok(noReason.includes("✗  （信任 +1"), noReason);
});
