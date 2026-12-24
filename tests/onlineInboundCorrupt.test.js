import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isInboundMessage, gameOverScore } from "../js/online/inbound.js";

// B300 (B299 findings 1 and 4): a JSON-valid `null` (or any non-object)
// message crashed handleMessage reading msg.type, and a game_over missing
// its score threw before recordGame/XP, silently losing the local record
// and XP; a duplicate game_over had no guard and double-counted. The pure
// guards live in js/online/inbound.js so they run under plain node (the
// client module touches the DOM at import). Valid paths stay identical.

test("only plain objects are inbound messages", () => {
  assert.equal(isInboundMessage({ type: "frame" }), true);
  assert.equal(isInboundMessage({}), true);
  for (const bad of [null, undefined, 42, "frame", true, ["frame"]]) {
    assert.equal(isInboundMessage(bad), false, String(bad));
  }
});

test("valid game_over score passes through exactly", () => {
  assert.deepEqual(gameOverScore({ type: "game_over", score: { home: 98, away: 90 } }), {
    home: 98,
    away: 90,
  });
  assert.deepEqual(gameOverScore({ score: { home: 0, away: 0 } }), { home: 0, away: 0 });
});

test("missing or malformed score yields null, never a fabricated result", () => {
  for (const bad of [
    { type: "game_over", winner: "home" },
    { score: null },
    { score: "98-90" },
    { score: { home: 98 } },
    { score: { away: 90 } },
    { score: { home: "98", away: 90 } },
    { score: { home: NaN, away: 90 } },
    { score: { home: Infinity, away: 90 } },
    null,
    undefined,
  ]) {
    assert.equal(gameOverScore(bad), null, JSON.stringify(bad));
  }
});

test("client wires the guards: entry check, joined reset, once-only game_over", () => {
  const src = readFileSync(new URL("../js/online/client.js", import.meta.url), "utf8");
  assert.match(src, /from "\.\/inbound\.js"/, "client imports the pure guards");
  assert.match(src, /if \(!isInboundMessage\(msg\)\) return;/, "handleMessage ignores non-objects");
  assert.match(src, /state\.gameOverHandled = false;/, "joined resets the once-only flag");
  assert.match(src, /if \(state\.gameOverHandled\) break;/, "duplicate game_over is ignored");
  assert.match(src, /const score = gameOverScore\(msg\);/, "game_over validates its score");
  assert.match(src, /if \(score\) state\.gameOverHandled = true;/, "only a valid score latches the flag");
});
