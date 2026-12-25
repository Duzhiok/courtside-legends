// B366: js/preview3dMatch.js is a top-level DOM module (no exports, canned
// feed is internal), so its guards are pinned as source patterns, the same
// style cspReadiness.test.js already uses for this file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "js/preview3dMatch.js"), "utf8");
const html = readFileSync(join(root, "preview-3d-match.html"), "utf8");

test("B366: paused playback stops the RAF loop instead of spinning", () => {
  // scheduler.pause() makes tick() a no-op but pendingCount stays > 0, so
  // without an isPaused guard loop() reschedules itself every frame forever
  // (busy RAF + highlight DOM writes) while supposedly frozen.
  const loop = src.slice(src.indexOf("function loop()"), src.indexOf("function playFromStart()"));
  assert.match(loop, /isPaused\(\)\) return;/, "loop() must stop scheduling while paused, not fall into the finished branch");
  // Resume restarts exactly one loop: cancel the stale id before scheduling.
  const pauseHandler = src.slice(src.indexOf('$("btn-pause")'), src.indexOf('$("btn-interrupt")'));
  assert.match(pauseHandler, /cancelAnimationFrame\(rafId\);\s*rafId = requestAnimationFrame\(loop\);/);
});

test("B366: WebGL failure disables every control and does not rethrow", () => {
  const fail = src.slice(src.indexOf("catch (err)"), src.indexOf("view = createMatchPresentationView"));
  for (const id of ["btn-play", "btn-pause", "btn-interrupt", "btn-1x", "btn-2x", "btn-3x"]) {
    assert.match(fail, new RegExp(`"${id}"`), `${id} must be disabled when WebGL is unavailable`);
  }
  assert.match(fail, /\$\(id\)\.disabled = true/);
  // The status line already explains the fallback (beat list still shows);
  // rethrowing only adds an unhandled module rejection on top of it.
  assert.doesNotMatch(fail, /throw err/);
});

test("B366 anchor: every $() id exists in the preview page; restart paths cancel first", () => {
  const ids = [...src.matchAll(/\$\("([a-z0-9-]+)"\)/g)].map((m) => m[1]);
  assert.ok(ids.length > 0);
  for (const id of new Set(ids)) {
    assert.match(html, new RegExp(`id="${id}"`), `#${id} used by preview3dMatch.js is missing from preview-3d-match.html`);
  }
  // playFromStart / interrupt cancel the pending frame before any new loop,
  // so two loops can never run at once.
  const play = src.slice(src.indexOf("function playFromStart()"), src.indexOf('$("btn-play")'));
  assert.match(play, /cancelAnimationFrame\(rafId\);\s*rafId = requestAnimationFrame\(loop\);/);
  const interruptAt = src.indexOf('$("btn-interrupt").addEventListener');
  const interrupt = src.slice(interruptAt, src.indexOf("for (const m of [1, 2, 3])", interruptAt));
  assert.match(interrupt, /cancelAnimationFrame\(rafId\)/);
  // Beat data is rendered via textContent, never interpolated into innerHTML.
  assert.doesNotMatch(src, /innerHTML\s*=\s*`/);
});
