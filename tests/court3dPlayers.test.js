import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseClip, figureScale, hashId, players3dEnabled, RUN_OFF_MPS, RUN_ON_MPS } from "../js/engine/court3dPlayers.js";

test("players3d flag: off by default, ?players3d=1 or localStorage turns it on, the URL wins", () => {
  const empty = { getItem: () => null };
  assert.equal(players3dEnabled("", empty), false);
  assert.equal(players3dEnabled("?players3d=1", empty), true);
  assert.equal(players3dEnabled("?a=1&players3d=true", empty), true);
  assert.equal(players3dEnabled("?players3d=0", { getItem: () => "1" }), false);
  assert.equal(players3dEnabled("", { getItem: (k) => (k === "cls.players3d" ? "1" : null) }), true);
  assert.equal(players3dEnabled("", { getItem: () => { throw new Error("blocked"); } }), false);
});

test("chooseClip: run/idle by speed with hysteresis; one-shots hold until their timer ends", () => {
  assert.equal(chooseClip("idle", RUN_ON_MPS + 0.1), "run");
  assert.equal(chooseClip("idle", (RUN_ON_MPS + RUN_OFF_MPS) / 2), "idle"); // not fast enough to start
  assert.equal(chooseClip("run", (RUN_ON_MPS + RUN_OFF_MPS) / 2), "run"); // fast enough to keep going
  assert.equal(chooseClip("run", RUN_OFF_MPS - 0.1), "idle");
  assert.equal(chooseClip("jump", 5, 0.4), "jump");
  assert.equal(chooseClip("celebrate", 0, 0.4), "celebrate");
  assert.equal(chooseClip("jump", 5, 0), "run");
  assert.equal(chooseClip("celebrate", 0, 0), "idle");
  assert.equal(chooseClip("pass", 5, 0.2), "pass");
  assert.equal(chooseClip("dunk", 5, 0.2), "dunk");
  assert.equal(chooseClip("pass", 5, 0), "run");
});

test("figureScale: real height / weight make a centre taller and broader than a guard; clamped; position fallback", () => {
  const guard = figureScale({ heightCm: 185, weightKg: 82 });
  const centre = figureScale({ heightCm: 216, weightKg: 147 });
  assert.ok(centre.h > guard.h && centre.w > guard.w);
  assert.equal(figureScale({ heightCm: 200, weightKg: 98 }).h, 1);
  assert.equal(figureScale({ heightCm: 260, weightKg: 300 }).h, 1.12);
  assert.equal(figureScale({ heightCm: 260, weightKg: 300 }).w, 1.14);
  assert.equal(figureScale({ heightCm: 140 }).h, 1); // nonsense height -> reference
  assert.ok(figureScale({ pos: "C" }).h > figureScale({ pos: "PG" }).h);
  assert.equal(figureScale({ pos: "C" }).w, 1); // no weight -> no width guess
  assert.deepEqual(figureScale(), { h: 1, w: 1 });
});

test("hashId is stable and spreads ids", () => {
  assert.equal(hashId("p1"), hashId("p1"));
  assert.notEqual(hashId("p1"), hashId("p2"));
  assert.ok(Number.isInteger(hashId(undefined)));
});
