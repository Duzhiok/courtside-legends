// B428: corrupt-input guards for reborn jerseyOfferView + galleryLegends +
// hometown locations. Valid input is unchanged; corrupt input falls back to
// the existing empty section / dropped card / default evidence, never
// fabricating an offer, a reason, a scoreline, or a catalog entry.
import test from "node:test";
import assert from "node:assert/strict";
import { jerseyOffersHtml } from "../js/ui/reborn/jerseyOfferView.js";
import { GALLERY_LEGENDS } from "../js/data/galleryLegends.js";
import { LOCATIONS } from "../js/data/hometown/locations.js";

const boom = () => { throw new Error("boom"); };
const offer = (patch = {}) => ({
  id: "jersey-offer:g1:rivalxx01", status: "pending",
  fromName: "对手", fromNameEn: "Rival",
  template: { id: "tpl1", family: "classic_short", number: "7" },
  reasons: ["MUTUAL_RESPECT", "RIVALRY"],
  evidence: { meetings: 3, you: { pts: 21 }, rival: { pts: 18 }, won: true, margin: 3 },
  ...patch,
});
const html = (offers, lang = "zh") => jerseyOffersHtml({ reborn: { jerseys: { offers } }, lang });

test("anchor: a valid pending offer renders name, reasons, evidence and actions", () => {
  const out = html([offer()]);
  assert.match(out, /对手 想和你交换球衣/);
  assert.match(out, /彼此欣赏 · 宿敌/);
  assert.match(out, /交手 3 次 · 那一晚你 21 分，他 18 分 · 赢 3 分/);
  assert.match(out, /data-jersey-accept="jersey-offer:g1:rivalxx01"/);
  assert.match(html([offer()], "en"), /Rival wants to swap jerseys/);
  assert.equal(jerseyOffersHtml({ reborn: {}, lang: "zh" }), "");
});

test("jerseyOffersHtml: corrupt argument/reborn/offers fall back to the empty section", () => {
  for (const arg of [null, undefined, 42, "x", [], Symbol("s")]) {
    assert.equal(jerseyOffersHtml(arg), "", String(typeof arg));
  }
  const evil = {};
  Object.defineProperty(evil, "reborn", { get: boom });
  assert.equal(jerseyOffersHtml(evil), "");
  assert.equal(html("pending"), "");
  assert.equal(html([null, 42, "x", { status: "pending" }]), "", "no usable offer, no empty section shell");
});

test("jerseyOffersHtml: non-string offer id drops the card instead of coercing an action target", () => {
  for (const id of [123, true, ["a"], { toString: () => "x" }, Symbol("s"), ""]) {
    assert.equal(html([offer({ id })]), "", typeof id);
  }
  const mixed = html([offer({ id: 123 }), offer({ id: "ok:1" })]);
  assert.match(mixed, /data-jersey-accept="ok:1"/);
  assert.doesNotMatch(mixed, /123/);
});

test("jerseyOffersHtml: corrupt name/reasons never throw or fabricate a reason", () => {
  for (const fromName of [Symbol("s"), { toString: boom }, 42, null, ["对手"]]) {
    const out = html([offer({ fromName })]);
    assert.doesNotMatch(out, /42|Symbol/, typeof fromName);
  }
  // Prototype keys and non-strings are not reasons; unknown real strings keep the existing fallback.
  const out = html([offer({ reasons: ["constructor", "__proto__", "toString", 42, null, Symbol("s"), { toString: boom }, "CUSTOM"] })]);
  assert.doesNotMatch(out, /undefined|function|42/);
  assert.match(out, /CUSTOM/);
  assert.doesNotMatch(html([offer({ reasons: "RIVALRY" })]), /宿敌/, "bare string is not a reason list");
  const evil = offer();
  Object.defineProperty(evil, "reasons", { get: boom });
  assert.match(html([evil]), /对手 想和你交换球衣/);
});

test("jerseyOffersHtml: corrupt evidence falls back to defaults, never a fabricated scoreline", () => {
  const out = html([offer({ evidence: { meetings: "3", you: { pts: "<b>21</b>" }, rival: { pts: true }, won: "false", margin: "3" } })]);
  assert.match(out, /交手 0 次/);
  assert.doesNotMatch(out, /那一晚|赢|输/);
  const inf = html([offer({ evidence: { meetings: Infinity, you: "x", rival: null, won: true, margin: Infinity } })]);
  assert.match(inf, /交手 0 次/);
  assert.doesNotMatch(inf, /Infinity|那一晚|赢/);
  const neg = html([offer({ evidence: { meetings: -2, won: false, margin: -3 } })]);
  assert.match(neg, /交手 0 次/);
  assert.doesNotMatch(neg, /输 -3/);
  const evil = offer();
  Object.defineProperty(evil, "evidence", { get: boom });
  assert.match(html([evil]), /交手 0 次/);
});

test("jerseyOffersHtml: a huge corrupt offer list is capped, not rendered whole", () => {
  const many = Array.from({ length: 5000 }, (_, i) => offer({ id: `o:${i}` }));
  const out = html(many);
  assert.ok((out.match(/reborn-jersey-offer"/g) || []).length <= 100);
});

test("galleryLegends + locations: catalog tables are deep-frozen against mutation", () => {
  assert.ok(Object.isFrozen(GALLERY_LEGENDS));
  assert.ok(GALLERY_LEGENDS.every((l) => Object.isFrozen(l)));
  assert.equal(GALLERY_LEGENDS.length, 40);
  assert.ok(Object.isFrozen(LOCATIONS));
  assert.ok(LOCATIONS.every((l) => Object.isFrozen(l) && Object.isFrozen(l.names) && Object.isFrozen(l.aliases)));
});
