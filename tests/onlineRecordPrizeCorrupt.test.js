// B301: B299 findings 5 and 7 — corrupt record / prizeNotice inputs must
// fall back to sane defaults instead of propagating Infinity/negatives/
// fractions, throwing on null, or falsely claiming the daily cap.
import test from "node:test";
import assert from "node:assert/strict";
import { loadRecord, saveRecord, recordGame, formatRecord } from "../js/online/record.js";
import { prizeNotice } from "../js/online/prizeNotice.js";

const storageWith = (raw) => ({ getItem: () => raw, setItem: () => {} });

test("loadRecord sanitizes Infinity/negative/fractional counts per field", () => {
  assert.deepEqual(loadRecord(storageWith('{"wins":1e999,"losses":2}')), { wins: 0, losses: 2 });
  assert.deepEqual(loadRecord(storageWith('{"wins":-3,"losses":1.9}')), { wins: 0, losses: 1 });
  assert.deepEqual(loadRecord(storageWith('{"wins":4,"losses":-1e999}')), { wins: 4, losses: 0 });
});

test("loadRecord survives null/array/scalar payloads and a missing storage", () => {
  for (const raw of ["null", "[1,2]", '"x"', "7", '{"wins":null,"losses":3}']) {
    const rec = loadRecord(storageWith(raw));
    assert.ok(Number.isInteger(rec.wins) && rec.wins >= 0, raw);
    assert.ok(Number.isInteger(rec.losses) && rec.losses >= 0, raw);
  }
  assert.deepEqual(loadRecord(null), { wins: 0, losses: 0 });
  assert.deepEqual(loadRecord(undefined), { wins: 0, losses: 0 });
});

test("recordGame never throws on missing/null arguments and sanitizes a corrupt record", () => {
  assert.deepEqual(recordGame(), { wins: 0, losses: 0 });
  assert.deepEqual(recordGame(null, { side: "home", winner: "home" }), { wins: 1, losses: 0 });
  assert.deepEqual(recordGame({ wins: 2, losses: 1 }), { wins: 2, losses: 1 });
  assert.deepEqual(recordGame({ wins: 2, losses: 1 }, null), { wins: 2, losses: 1 });
  assert.deepEqual(
    recordGame({ wins: Infinity, losses: -2 }, { side: "away", winner: "home" }),
    { wins: 0, losses: 1 },
  );
});

test("formatRecord never throws and sanitizes corrupt counts", () => {
  assert.equal(formatRecord(null), "0 胜 0 负");
  assert.equal(formatRecord(undefined), "0 胜 0 负");
  assert.equal(formatRecord({ wins: Infinity, losses: -1 }), "0 胜 0 负");
  assert.equal(formatRecord({ wins: 3.7, losses: 2 }), "3 胜 2 负");
  assert.equal(formatRecord({ wins: 3, losses: 2 }), "3 胜 2 负");
});

test("saveRecord persists a sanitized record, valid records byte-identical", () => {
  let saved = null;
  const storage = { getItem: () => saved, setItem: (_k, v) => { saved = v; } };
  saveRecord(storage, { wins: 3, losses: 2 });
  assert.equal(saved, '{"wins":3,"losses":2}');
  saveRecord(storage, { wins: Infinity, losses: -1 });
  assert.equal(saved, '{"wins":0,"losses":0}');
  saveRecord(storage, null);
  assert.equal(saved, '{"wins":0,"losses":0}');
});

test("prizeNotice sanitizes Infinity/negative/fractional prize and gold", () => {
  assert.equal(prizeNotice({ gold: Infinity, prize: Infinity, limited: null }), "现有金币 0");
  assert.equal(prizeNotice({ gold: -50, prize: -200, limited: null }), "现有金币 0");
  assert.equal(
    prizeNotice({ gold: 1200.9, prize: 200.5, limited: null }),
    "对局奖金 +200，现有金币 1200",
  );
});

test("prizeNotice does not claim the daily cap for unknown limited values", () => {
  for (const limited of ["weekly", 123, true, {}]) {
    const text = prizeNotice({ gold: 1200, prize: 200, limited });
    assert.equal(text, "对局奖金 +200，现有金币 1200", String(limited));
    assert.doesNotMatch(text, /已达今日上限/);
  }
  // Known values keep their exact wording.
  assert.match(prizeNotice({ gold: 1500, prize: 100, limited: "daily" }), /\+100.*已达今日上限/);
  assert.equal(prizeNotice({ gold: 1200, prize: 200, limited: null }), "对局奖金 +200，现有金币 1200");
});
