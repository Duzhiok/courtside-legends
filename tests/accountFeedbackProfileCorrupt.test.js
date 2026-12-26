// B446: corrupt-input guards for accountProgress + feedbackAttachments + customProfile.
// Valid input must stay byte-identical; corrupt input falls back to the
// existing default/empty/hidden shapes and never fabricates XP, an
// attachment, or a player fact.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import { clearAttachments, memoryBackend, normalizeAttachments, readAttachments, writeAttachments } from "../js/data/feedbackAttachments.js";
import { createAvatarSlot, customProfileHtml, potentialOvr } from "../js/ui/reborn/customProfile.js";
import { overall } from "../js/data/players.js";
import { GROWTH_OVR_HEADROOM } from "../js/data/growthPaths.js";

globalThis.localStorage = createMemoryStorage();
const { applyRankedGame, gameXp, growthCap, progressNoteText, setFavorite } = await import("../js/data/accountProgress.js");

const card = (id, attrs = {}) => ({
  id, bref: id.split("-")[0], season: 2015, name: "Liv", team: "GSW", pos: "PG", heightCm: 201, age: 29,
  scoring: 60, three: 55, mid: 60, paint: 60, pass: 70, iq: 70, clutch: 60,
  defense: 65, steal: 55, block: 40, rebound: 50, speed: 60, strength: 55, stamina: 70,
  skills: [], ...attrs,
});
const LIV = card("liv-2015");
const quiet = { min: 30, pts: 6, reb: 3, ast: 4, stl: 1, blk: 0, fgm: 3, tpm: 0 };
const blob = (size) => ({ size, slice: () => ({}) });
const att = (id, over = {}) => ({ id, type: "image/png", name: `${id}.png`, width: 800, height: 600, blob: blob(100), ...over });
const ATTRS = ["scoring", "three", "mid", "paint", "defense", "rebound", "pass", "speed", "strength", "stamina", "iq", "clutch", "steal", "block"];
const heroCard = (over = {}) => ({
  pos: "PG", pos2: "SG", heightCm: 188, weightKg: 80, age: 20, archetypeId: "scorer",
  ...Object.fromEntries(ATTRS.map((k) => [k, 60])),
  ceilings: Object.fromEntries(ATTRS.map((k) => [k, 80])),
  ...over,
});
const hero = (identity = {}, cardOver = {}) => ({
  reborn: { identity: { custom: true, originId: "rookie", ...identity } },
  card: heroCard(cardOver),
  lang: "en",
});

test("anchor: valid progression, attachments and profile render as before", async () => {
  assert.equal(gameXp(quiet, true), 25);
  assert.equal(growthCap("liv", [LIV, card("liv-2016", { pass: 74 })], (p) => p.pass), 74 + GROWTH_OVR_HEADROOM);
  const account = { id: "a", playerIds: ["liv-2015"], cardMods: {} };
  setFavorite(account, "liv-2015", "playmaker");
  const notes = applyRankedGame(account, [{ ...LIV, stats: quiet }], { won: true, rng: () => 0.99, pool: [LIV] });
  assert.equal(notes.length, 1);
  assert.match(progressNoteText(notes[0]), /\+25 经验（Lv\.0）/);
  assert.deepEqual(normalizeAttachments([att("a")]).map((x) => [x.id, x.kind, x.width, x.size]), [["a", "image", 800, 100]]);
  const backend = memoryBackend();
  assert.equal(await writeAttachments("owner-1", [att("a")], backend), true);
  assert.deepEqual((await readAttachments("owner-1", backend)).map((x) => x.id), ["a"]);
  assert.equal(await clearAttachments("owner-1", backend), true);
  assert.deepEqual(await readAttachments("owner-1", backend), []);
  const html = customProfileHtml(hero());
  assert.ok(html.includes("188 cm") && html.includes("60 / 80") && !html.includes("sandbox-badge"));
  assert.ok(potentialOvr(heroCard()) > overall(heroCard()));
  const slot = createAvatarSlot({ mount: async () => ({ dispose() {} }) });
  assert.equal(await slot.mountInto({ querySelector: () => ({ isConnected: true }) }, { skin: "warm" }), true);
});

test("gameXp and growthCap: coerced/non-finite input fabricates no XP or cap", () => {
  assert.equal(gameXp({ min: "99999" }, "false"), 10);
  assert.equal(gameXp({ min: Infinity }, true), 15);
  assert.equal(gameXp({ min: -90 }, false), 10);
  assert.equal(gameXp({ min: Symbol("m") }, false), 10);
  assert.equal(gameXp(null, true), 15);
  assert.equal(gameXp({ get min() { throw new Error("g"); } }, false), 10);
  assert.equal(growthCap("liv", null), GROWTH_OVR_HEADROOM);
  assert.equal(growthCap("liv", [null, "x", { bref: "liv" }, LIV], () => "99"), GROWTH_OVR_HEADROOM);
  assert.equal(growthCap("liv", [LIV], () => NaN), GROWTH_OVR_HEADROOM);
  assert.equal(growthCap(Symbol("b"), [LIV]), GROWTH_OVR_HEADROOM);
  assert.equal(growthCap("liv", [LIV], "not-a-function"), overall(LIV) + GROWTH_OVR_HEADROOM);
});

test("setFavorite: prototype keys are not paths or card ids, corrupt growth never throws raw", () => {
  const account = { playerIds: ["liv-2015"], cardMods: {} };
  assert.throws(() => setFavorite(account, "liv-2015", "constructor"), /未知成长路线/);
  assert.throws(() => setFavorite(account, "liv-2015", "__proto__"), /未知成长路线/);
  assert.throws(() => setFavorite({ playerIds: ["__proto__"], cardMods: {} }, "__proto__", "shooter"), /未拥有该卡/);
  assert.throws(() => setFavorite(null, "liv-2015", "shooter"), /未拥有该卡/);
  assert.throws(() => setFavorite({ playerIds: "liv-2015", cardMods: {} }, "liv-2015", "shooter"), /未拥有该卡/);
  const locked = { playerIds: ["liv-2015"], cardMods: { "liv-2015": { growth: { levels: 1, xp: 0, path: "bogus" } } } };
  assert.throws(() => setFavorite(locked, "liv-2015", "shooter"), /不能换路线/);
  const corrupt = { playerIds: ["liv-2015"], cardMods: "junk" };
  setFavorite(corrupt, "liv-2015", "shooter");
  assert.equal(corrupt.cardMods["liv-2015"].growth.path, "shooter");
  assert.equal({}.polluted, undefined);
});

test("applyRankedGame: corrupt roots/roster/opts settle nothing and never pollute prototypes", () => {
  assert.deepEqual(applyRankedGame(null, [{ ...LIV, stats: quiet }]), []);
  const account = { playerIds: ["liv-2015", "__proto__"], cardMods: {} };
  setFavorite(account, "liv-2015", "playmaker");
  const notes = applyRankedGame(account, [null, "x", { id: "__proto__", stats: quiet }, { ...LIV, stats: quiet }], { pool: [LIV], rng: () => 0.99 });
  assert.equal(notes.length, 1, "the one valid card still settles");
  assert.equal(notes[0].xpGain, 20, "no fabricated win bonus");
  assert.ok(Array.isArray(applyRankedGame(account, [{ ...LIV, stats: quiet }], null)), "null opts never throws");
  assert.equal({}.growth, undefined);
  const strung = { playerIds: ["liv-2015"], cardMods: {} };
  setFavorite(strung, "liv-2015", "playmaker");
  const [note] = applyRankedGame(strung, [{ ...LIV, stats: { ...quiet, min: "99999" } }], { won: "false", rng: "x", pool: [null, LIV] });
  assert.equal(note.xpGain, 10);
  assert.deepEqual(applyRankedGame({ playerIds: [], cardMods: {} }, "roster"), []);
  const huge = applyRankedGame({ playerIds: [], cardMods: {} }, Array.from({ length: 5000 }, () => null), { pool: [] });
  assert.deepEqual(huge, []);
});

test("progressNoteText: corrupt notes print nothing instead of fabricated levels/XP", () => {
  assert.equal(progressNoteText(null), "");
  assert.equal(progressNoteText({ player: "Liv", leveled: "false", levels: Infinity, xpGain: "99999" }), "");
  assert.equal(progressNoteText({ kind: "epiphany", player: "Liv" }), "");
  assert.equal(progressNoteText({ player: 42, xpGain: 25, levels: 0 }), "");
  assert.match(progressNoteText({ player: "Liv", leveled: 1, levels: 2, xpGain: 25 }), /Lv\.2（\+25 经验）/);
  assert.match(progressNoteText({ player: "Liv", capped: true, levels: 3, xpGain: 25 }), /成长天花板/);
  assert.equal(progressNoteText({ player: "Liv", capped: "false", levels: 3, xpGain: 25 }), "本命 Liv +25 经验（Lv.3）");
});

test("normalizeAttachments: corrupt rows drop one by one, scan is capped", () => {
  const raw = [
    att("nan", { blob: blob(NaN) }),
    att("inf", { blob: blob(Infinity) }),
    att("sym", { width: Symbol("w") }),
    { id: "getter", type: "image/png", get blob() { throw new Error("g"); } },
    att("dup"),
    att("dup"),
    att("strdim", { width: "99999", height: Infinity }),
    att(""),
    att("ok", { type: "video/mp4" }),
  ];
  const out = normalizeAttachments(raw);
  assert.deepEqual(out.map((x) => x.id), ["sym", "dup", "strdim", "ok"]);
  assert.equal(out[0].width, 0);
  assert.deepEqual([out[2].width, out[2].height], [0, 0]);
  const buried = [...Array.from({ length: 2000 }, () => null), att("late")];
  assert.deepEqual(normalizeAttachments(buried), [], "scan cap: a valid row past the cap is not reached");
  assert.deepEqual(normalizeAttachments(new Array(100000)), []);
});

test("read/writeAttachments: corrupt owner or backend falls back, never throws", async () => {
  const backend = memoryBackend();
  assert.equal(await writeAttachments(Symbol("o"), [att("a")], backend), true);
  assert.deepEqual((await readAttachments(null, backend)).map((x) => x.id), ["a"], "corrupt owner reads the guest draft");
  assert.deepEqual(await readAttachments("x", "not-a-backend"), []);
  assert.deepEqual(await readAttachments("x", { get: "nope" }), []);
  assert.equal(await writeAttachments("x", [att("a")], null), false);
  assert.equal(await writeAttachments("x", [], { set: async () => {} }), false);
  assert.deepEqual(await readAttachments("x", { get: async () => { throw new Error("db"); } }), []);
});

test("customProfileHtml: corrupt identity/card hides or omits, never fabricates facts", () => {
  assert.equal(customProfileHtml(null), "");
  assert.equal(customProfileHtml(hero({ custom: "false" })), "");
  assert.equal(customProfileHtml(hero({}, { scoring: "99" })), "");
  assert.equal(customProfileHtml(hero({}, { three: Symbol("t") })), "");
  assert.equal(customProfileHtml(hero({}, { heightCm: Infinity })), "");
  assert.equal(customProfileHtml(hero({}, { pos: 42 })), "");
  const proto = customProfileHtml(hero({ originId: "constructor" }, { archetypeId: "__proto__", age: "20", pos2: 7 }));
  assert.ok(proto.includes("188 cm") && !proto.includes("Object") && !proto.includes("age 20") && !proto.includes(" / 7"));
  const injected = customProfileHtml(hero({}, { pos: '<img src=x onerror=alert(1)>' }));
  assert.ok(!injected.includes("<img") && injected.includes("&lt;img"));
  const getter = hero();
  Object.defineProperty(getter.card, "scoring", { get() { throw new Error("g"); } });
  assert.equal(customProfileHtml(getter), "");
});

test("potentialOvr and avatar slot: corrupt ceilings/mount resolve to null/false", async () => {
  assert.equal(potentialOvr(null), null);
  assert.equal(potentialOvr({ ceilings: "abc", scoring: 50 }), null);
  assert.equal(potentialOvr(heroCard({ ceilings: { scoring: "99" } })), null);
  assert.equal(potentialOvr(heroCard({ ceilings: { scoring: Symbol("s") } })), null);
  const partial = potentialOvr(heroCard({ ceilings: { scoring: 99 } }));
  assert.ok(Number.isFinite(partial) && partial >= overall(heroCard()));
  assert.equal(await createAvatarSlot(null).mountInto(null, {}), false);
  assert.equal(await createAvatarSlot({ mount: "x" }).mountInto({ querySelector: () => ({ isConnected: true }) }, {}), false);
  const slot = createAvatarSlot({ mount: async () => ({ dispose() { throw new Error("d"); } }) });
  const root = { querySelector: () => ({ isConnected: true }) };
  assert.equal(await slot.mountInto(root, { skin: "warm" }), true);
  assert.equal(await slot.mountInto(root, { skin: "dark" }), true, "throwing dispose never blocks the next mount");
  assert.equal(await slot.mountInto({ querySelector() { throw new Error("q"); } }, {}), false);
  assert.equal(await slot.mountInto(root, "look"), false);
});
