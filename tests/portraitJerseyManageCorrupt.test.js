// B450: corrupt-input review of avatarPortraitArt / jerseySvg /
// collectionManageView. Corrupt input degrades to each module's existing
// default/empty shape; valid input is byte-identical.
import assert from "node:assert/strict";
import test from "node:test";
import { portraitSrc, presetPortraitSvg, presetPortraitUri } from "../js/ui/avatarPortraitArt.js";
import { jerseySvg } from "../js/ui/collectibles/jerseySvg.js";
import { manageBarHtml, recycleButtonHtml } from "../js/ui/collectionManageView.js";
import { PORTRAIT_PRESETS } from "../js/data/avatarPortrait.js";

const bar = (over = {}) => manageBarHtml({
  account: { playerIds: ["a", "b"], fragments: 12 },
  codex: { people: 30, total: 100, superstars: 4 },
  junk: { count: 3, gold: 45, fragments: 15 },
  ...over,
});

test("anchor: valid portrait/jersey/manage inputs are unchanged", () => {
  assert.equal(presetPortraitUri(PORTRAIT_PRESETS[1]), presetPortraitUri({ id: PORTRAIT_PRESETS[1].id }));
  assert.equal(portraitSrc({ kind: "photo", image: "data:image/webp;base64,UklGRg==" }), "data:image/webp;base64,UklGRg==");
  const svg = jerseySvg({ family: "retro_80s", colors: { primary: "#6A2C91" }, number: "23" }, { size: 88, label: "Neon" });
  assert.match(svg, /width="58\.666666666666664" height="88"/);
  assert.match(jerseySvg(null, { size: 96.5 }), /height="96\.5"/, "fractional CSS size still honoured");
  assert.match(bar(), /一键分解低价值卡（3 张 → ¤45 \+ 15 碎片）/);
  assert.match(recycleButtonHtml({ id: "card1", ratings: {} }, { isFavorite: false }), /data-recycle="card1"/);
});

test("avatarPortraitArt: spoofed preset fields and impersonating shapes never reach the SVG", () => {
  const def = presetPortraitUri(PORTRAIT_PRESETS[0]);
  // Only the id is read; corrupt bg/shirt/skin/hair/cut on the input are ignored.
  const spoof = { id: PORTRAIT_PRESETS[1].id, bg: 'red"/><script>x</script>', shirt: "url(evil)", skin: "constructor", hair: "__proto__", cut: "constructor" };
  assert.equal(presetPortraitUri(spoof), presetPortraitUri(PORTRAIT_PRESETS[1]));
  assert.doesNotMatch(presetPortraitSvg(spoof), /script|url\(evil\)/);
  for (const bad of [[], ["p2"], () => {}, 42, true, Symbol("s")]) {
    assert.equal(presetPortraitUri(bad), def, String(typeof bad));
  }
  const proxy = new Proxy({}, { get() { throw new Error("boom"); } });
  assert.equal(presetPortraitUri(proxy), def);
  assert.equal(portraitSrc(proxy), def);
  // kind is exact-match only; a corrupt image falls back to the named preset.
  assert.equal(portraitSrc({ kind: "Photo", image: "data:image/png;base64,AAAA", presetId: "p2" }), presetPortraitUri(PORTRAIT_PRESETS[1]));
  assert.equal(portraitSrc({ kind: "photo", image: "data:image/svg+xml;base64,PHN2Zz4=", presetId: "p2" }), presetPortraitUri(PORTRAIT_PRESETS[1]));
  assert.equal(portraitSrc({ kind: "photo", image: `data:image/png;base64,${"A".repeat(40000)}` }), def, "over-length image refused");
});

test("jerseySvg: negative/zero/huge size falls back to the default 96", () => {
  for (const size of [-96, -0.5, 0, 1025, 1e21]) {
    const svg = jerseySvg(null, { size });
    assert.match(svg, /width="64" height="96"/, `size ${size}`);
    assert.doesNotMatch(svg, /width="-/);
  }
  assert.match(jerseySvg(null, { size: 1024 }), /height="1024"/, "upper bound still honoured");
});

test("jerseySvg: only real CSS hex lengths pass; 5/7-digit colours fall back", () => {
  for (const c of ["#abc", "#abcd", "#abcdef", "#abcdef01"]) {
    assert.ok(jerseySvg({ colors: { primary: c } }).includes(`fill="${c}"`), c);
  }
  for (const c of ["#abcde", "#abcdef0", "#ab", "#abcdef012", "red", "#ggg"]) {
    const svg = jerseySvg({ colors: { primary: c } });
    assert.ok(!svg.includes(`fill="${c}"`), c);
    assert.ok(svg.includes('fill="#1A3A2A"'), `${c} falls back`);
  }
});

test("jerseySvg: label fallback chain only reads real strings", () => {
  assert.match(jerseySvg({ label: { zh: "球衣" }, playerName: "Ace" }, { label: "" }), /aria-label="球衣"/);
  assert.match(jerseySvg({ label: { zh: 42 }, playerName: "Ace" }), /aria-label="Ace"/);
  assert.match(jerseySvg({ label: "球衣", playerName: 42 }), /aria-label=""/, "string label record does not coerce");
  assert.match(jerseySvg(null, { label: 'x" onload="evil' }), /aria-label="x&quot; onload=&quot;evil"/);
});

test("manageBarHtml: fractional junk gold/fragments hide the junk line, never print", () => {
  for (const junk of [
    { count: 2, gold: 45.5, fragments: 15 },
    { count: 2, gold: 45, fragments: 0.5 },
    { count: 2, gold: -0.5, fragments: 15 },
  ]) {
    const html = bar({ junk });
    assert.match(html, /没有明显的低价值卡可分解/, JSON.stringify(junk));
    assert.doesNotMatch(html, /data-recycle-junk/);
  }
  assert.match(bar({ junk: { count: 1, gold: 0, fragments: 0 } }), /一键分解低价值卡（1 张 → ¤0 \+ 0 碎片）/);
});

test("collectionManageView: array impersonation and over-capacity degrade truthfully", () => {
  const arr = Object.assign([], { account: { playerIds: ["a"], fragments: 9 } });
  assert.match(manageBarHtml(arr), /卡库 <strong>0\/60<\/strong>/, "array input is not a record");
  assert.match(manageBarHtml(() => {}), /卡库 <strong>0\/60<\/strong>/);
  const over = bar({ account: { playerIds: Array.from({ length: 61 }, (_, i) => `c${i}`), fragments: 0 } });
  assert.match(over, /卡库 <strong>61\/60<\/strong> · 已满/, "over-capacity count stays truthful");
  assert.equal(recycleButtonHtml(Object.assign([], { id: "card1", ratings: {} }), {}), "", "array card renders nothing");
  assert.equal(recycleButtonHtml({ id: "card1", ratings: {} }, { isFavorite: "false" }).includes("data-recycle"), true);
});
