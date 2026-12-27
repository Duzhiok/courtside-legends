// B451 corrupt-input review: timeTravel icons + avatarFace + bestCardIndex.
// Valid input byte-identical; corrupt input falls back to the existing
// default size / empty cls / null face / null card, never fabricates.
import test from "node:test";
import assert from "node:assert/strict";
import { icon } from "../js/ui/timeTravel/icons.js";
import { sanitizeFace, withFacePart } from "../js/data/avatarFace.js";
import { createBestCardIndex } from "../js/data/bestCardIndex.js";

test("anchor: valid icon/face/best-card unchanged", () => {
  assert.match(icon("trophy", { size: 26, cls: "big gold" }), /class="tt-ico big gold" width="26" height="26"/);
  assert.match(icon("star"), /width="18" height="18"/);
  assert.deepEqual(sanitizeFace({ eyes: "sharp", nose: "default", junk: "x" }), { eyes: "sharp" });
  assert.deepEqual(withFacePart({ eyes: "sharp" }, "mouth", "grin"), { eyes: "sharp", mouth: "grin" });
  const a = { bref: "x01", r: 70 };
  const b = { bref: "x01", r: 80 };
  assert.equal(createBestCardIndex(() => [a, b], (p) => p.r)("x01"), b);
});

test("icon: unbounded size falls back to 18, no exponent/absurd dimensions", () => {
  for (const size of [1e21, 99999, 1025, Number.MAX_VALUE]) {
    const html = icon("star", { size });
    assert.match(html, /width="18" height="18"/, String(size));
    assert.doesNotMatch(html, /e\+|99999/);
  }
  assert.match(icon("star", { size: 1024 }), /width="1024"/, "boundary size still honoured");
});

test("icon: unbounded cls is dropped, bounded cls kept", () => {
  assert.match(icon("star", { cls: "a".repeat(100000) }), /class="tt-ico "/);
  assert.equal(icon("star", { cls: "a".repeat(100000) }).length < 400, true);
  assert.match(icon("star", { cls: "a".repeat(64) }), new RegExp(`class="tt-ico ${"a".repeat(64)}"`));
});

test("avatarFace anchor: prototype/inherited/coercible input fabricates no face", () => {
  assert.deepEqual(sanitizeFace(JSON.parse('{"__proto__":{"x":1},"eyes":"sharp"}')), { eyes: "sharp" });
  assert.equal({}.x, undefined, "no prototype pollution");
  assert.equal(sanitizeFace(Object.create({ eyes: "sharp" })), null, "inherited part not read");
  for (const raw of [null, 42, "eyes", [], () => {}, { eyes: ["sharp"] }, { eyes: { toString: () => "sharp" } }, { eyes: "Sharp" }, { eyes: "../sharp" }])
    assert.equal(sanitizeFace(raw), null, String(typeof raw));
  assert.equal(withFacePart(null, "__proto__", "sharp"), null);
  assert.deepEqual(withFacePart({ eyes: "sharp" }, "constructor", "x"), { eyes: "sharp" });
  const throwing = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error("boom"); } });
  assert.equal(sanitizeFace(throwing), null);
});

test("bestCardIndex: throwing Proxy library reads as empty, then recovers", () => {
  const proxyLen = new Proxy([{ bref: "x01", r: 1 }], {
    get(t, k) { if (k === "length") throw new Error("len"); return t[k]; },
  });
  assert.equal(createBestCardIndex(() => proxyLen, (p) => p.r)("x01"), null);
  const proxyIdx = new Proxy([{ bref: "x01", r: 1 }, { bref: "x02", r: 2 }], {
    get(t, k) { if (k === "1") throw new Error("idx"); return t[k]; },
  });
  assert.equal(createBestCardIndex(() => proxyIdx, (p) => p.r)("x01"), null);
  let list = proxyLen;
  const get = createBestCardIndex(() => list, (p) => p.r);
  assert.equal(get("x01"), null);
  const real = { bref: "x01", r: 70 };
  list = [real];
  assert.equal(get("x01"), real, "a later real library is picked up, no poisoned cache");
});
