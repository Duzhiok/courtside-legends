// B422: corrupt-input guards for soundEffects + feedbackVideo + myTeamHonoursView.
// Valid input is unchanged; corrupt input falls back to the existing silent /
// refused / empty shape and never fabricates a sting, a video, or a season.
import test from "node:test";
import assert from "node:assert/strict";
import { checkVideoFile, setVideo, sniffVideoType } from "../js/data/feedbackVideo.js";
import { honoursHtml } from "../js/ui/myTeamHonoursView.js";

// A recording fake AudioContext so sfx calls are observable in Node.
const calls = { osc: 0, noise: 0, peaks: [], targets: [] };
class FakeParam {
  constructor() { this.value = 0; }
  setValueAtTime(v) { calls.peaks.push(v); }
  exponentialRampToValueAtTime(v) { calls.peaks.push(v); }
  linearRampToValueAtTime(v) { calls.peaks.push(v); }
  setTargetAtTime(v, t) { calls.targets.push([v, t]); }
  cancelScheduledValues() {}
}
const fakeNode = () => ({ connect: (x) => x, start() {}, stop() {}, type: "", frequency: new FakeParam(), gain: new FakeParam() });
class FakeCtx {
  constructor() { this.currentTime = 10; this.sampleRate = 8000; this.destination = {}; this.state = "running"; }
  createGain() { return fakeNode(); }
  createOscillator() { calls.osc += 1; return fakeNode(); }
  createBufferSource() { calls.noise += 1; return fakeNode(); }
  createBiquadFilter() { return fakeNode(); }
  createDynamicsCompressor() { return { connect: (x) => x }; }
  createBuffer(_ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  resume() { return Promise.resolve(); }
}
globalThis.AudioContext = FakeCtx;
const { prewarm, updateSettings } = await import("../js/audio/audioManager.js");
const { sfx } = await import("../js/audio/soundEffects.js");
prewarm();
updateSettings({ mode: "dynamic" }); // so duck() actually schedules on the music bus
const reset = () => { calls.osc = 0; calls.noise = 0; calls.peaks = []; calls.targets = []; };

const MP4 = [0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d];
const media = (name, size = 1000) => ({ name, size, slice: (a, b) => ({ arrayBuffer: async () => new Uint8Array(MP4).slice(a, b).buffer }) });
const five = ["PG", "SG", "SF", "PF", "C"].map((pos, i) => ({ id: `p${i}`, bref: "", name: `Star${i}`, pos, ovr: 90 + i, season: "2025", team: "LAL" }));
const champion = { seasonId: "s1", variant: "quick", w: 18, l: 2, champion: true, finish: "champion", finishedAt: Date.UTC(2026, 0, 15), lineup: five };

test("anchor: valid sting, roar, video and honours inputs are unchanged", async () => {
  reset();
  sfx.reveal("legend");
  assert.ok(calls.osc > 0, "a real band plays its sting");
  assert.ok(calls.targets.every(([, t]) => Number.isFinite(t)));
  reset();
  sfx.roar(1.3);
  assert.equal(calls.noise, 3);
  assert.ok(Math.abs(Math.max(...calls.peaks) - 0.12 * 1.3) < 1e-9);
  assert.equal(sniffVideoType(MP4), "video/mp4");
  assert.equal(sniffVideoType(new Uint8Array(MP4)), "video/mp4");
  const out = {};
  assert.equal(await checkVideoFile(media("clip.mp4"), out), null);
  assert.equal(out.type, "video/mp4");
  const set = await setVideo([{ id: "i1", type: "image/png" }], media("clip.mp4", 500));
  assert.deepEqual(set.list.map((a) => a.type), ["image/png", "video/mp4"]);
  assert.equal(set.list[1].name, "clip.mp4");
  assert.equal(set.list[1].size, 500);
  const html = honoursHtml({ seasons: [champion], playoffs: 1, finals: 1, played: 1 }, "en");
  assert.match(html, /🏆/);
  assert.match(html, /Star0/);
  assert.match(html, /OVR 94/);
  assert.match(html, /1 playoff runs · 1 Finals · 1 seasons played/);
  assert.match(html, /2026/);
});

test("soundEffects: prototype/array/toString bands play nothing, corrupt roar level is the default", () => {
  for (const band of ["constructor", "__proto__", "toString", ["legend"], { toString: () => "legend" }, 42, null, Symbol("legend")]) {
    reset();
    sfx.reveal(band);
    assert.deepEqual([calls.osc, calls.noise, calls.targets.length], [0, 0, 0], `band ${String(band)} must stay silent`);
  }
  reset();
  assert.doesNotThrow(() => sfx.reveal({ toString() { throw new Error("boom"); } }));
  assert.equal(calls.osc, 0);
  for (const level of ["2", true, Infinity, NaN, null, { valueOf: () => 5 }]) {
    reset();
    sfx.roar(level);
    assert.equal(calls.noise, 3, `level ${String(level)} still roars`);
    assert.ok(Math.abs(Math.max(...calls.peaks) - 0.12) < 1e-9, `level ${String(level)} reads as the default 1`);
  }
  reset();
  sfx.roar(Symbol());
  assert.equal(calls.noise, 3, "a Symbol level is the default roar, not a swallowed throw");
});

test("feedbackVideo: only real bytes sniff, only a real integer size passes, nothing throws", async () => {
  assert.equal(sniffVideoType({ length: 12, 4: 0x66, 5: 0x74, 6: 0x79, 7: 0x70, 8: 0x69, 9: 0x73, 10: 0x6f, 11: 0x6d }), null, "an array-like is not bytes");
  assert.equal(sniffVideoType("....ftypisom"), null);
  assert.equal(sniffVideoType([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x10071, 0x10074, 0x10020, 0x10020]), null, "out-of-byte brand values never wrap into a type");
  assert.equal(sniffVideoType(Object.defineProperty([0, 0, 0, 0], "0", { get() { throw new Error("boom"); } })), null);
  for (const size of ["1000", true, 1000n, Symbol(), 1000.5, NaN, -5]) {
    assert.equal(await checkVideoFile(media("a.mp4", size)), "empty", `size ${String(size)} is not a file size`);
  }
  assert.equal(await checkVideoFile({ get size() { throw new Error("boom"); } }), "empty");
  assert.equal(await checkVideoFile(media("a.mp4"), null), null, "a corrupt out bag cannot throw");
  assert.equal(await checkVideoFile(media("a.mp4"), Object.freeze({})), null);
});

test("setVideo: corrupt list/name entries fall back, the one-video shape holds", async () => {
  const img = { id: "i1", type: "image/png" };
  assert.deepEqual((await setVideo(null, media("a.mp4"))).list.map((a) => a.type), ["video/mp4"]);
  assert.deepEqual((await setVideo("nope", media("a.mp4"))).list.map((a) => a.type), ["video/mp4"]);
  const mixed = await setVideo([null, img, { type: 42 }, Object.defineProperty({}, "type", { get() { throw new Error("boom"); } })], media("a.mp4"));
  assert.deepEqual(mixed.list.map((a) => a.type), ["image/png", "video/mp4"]);
  assert.equal((await setVideo([], media({ toString: () => "clip" }))).list[0].name, "video.mp4", "a toString name fabricates nothing");
  assert.equal((await setVideo([], media(Object.defineProperty({}, "x", { get() { throw new Error("boom"); } })))).list[0].name, "video.mp4");
  const bad = await setVideo([img], { name: { x: 1 }, size: 0 });
  assert.deepEqual(bad.rejected, [{ name: "", reason: "empty" }]);
  assert.equal(bad.list[0], img, "failure still returns the untouched list");
});

test("myTeamHonoursView: corrupt state renders the empty/real shape, never injects or throws", () => {
  for (const s of [null, undefined, 42, {}, { seasons: "abc" }, { seasons: [null, "x", []] }]) {
    assert.match(honoursHtml(s, "zh"), /还没有赛季记录/, `state ${String(s)} reads as no seasons`);
  }
  const html = honoursHtml({ seasons: [{ seasonId: "s1", variant: "quick", w: 1, l: 2 }], playoffs: "<img src=x onerror=alert(1)>", finals: "2", played: true }, "zh");
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /季后赛 0 次 · 总决赛 0 次 · 共打了 0 个赛季/);
  for (const finishedAt of ["junk", true, {}, NaN, Infinity, 1e20]) {
    const row = honoursHtml({ seasons: [{ seasonId: "s1", variant: "quick", w: 1, l: 2, finishedAt }], playoffs: 0, finals: 0, played: 1 }, "en");
    assert.doesNotMatch(row, /Invalid Date|1970/, `finishedAt ${String(finishedAt)} shows no date`);
  }
  for (const champ of ["yes", 1]) {
    assert.doesNotMatch(honoursHtml({ seasons: [{ seasonId: "s1", variant: "quick", w: 1, l: 2, champion: champ }], playoffs: 0, finals: 0, played: 1 }, "zh"), /🏆/);
  }
  const throwing = Object.defineProperty({ seasonId: "s1", variant: "quick", w: 1, l: 2 }, "finishedAt", { get() { throw new Error("boom"); } });
  assert.doesNotThrow(() => honoursHtml({ seasons: [throwing, champion], playoffs: 1, finals: 1, played: 2 }, "zh"));
  const badFive = { ...champion, lineup: five.map((e, i) => (i === 0 ? Object.defineProperty({ ...e }, "id", { get() { throw new Error("boom"); } }) : e)) };
  const noFive = honoursHtml({ seasons: [badFive], playoffs: 1, finals: 1, played: 1 }, "zh");
  assert.match(noFive, /🏆/, "the title still shows when its lineup is damaged");
  assert.doesNotMatch(noFive, /Star1/, "a damaged lineup is not rebuilt");
});
