// B279: B266 leftover findings 2/3/5. Stale/corrupt references must refuse
// cleanly, never throw a raw TypeError or write garbage state:
//  2. starUpWithSouls on an owned card id no longer in the pool.
//  5. setWishlist with no account (neighbors throw Error("无账号")).
//  3. resolvePendingRoll with a pending card no longer owned, or an
//     invalid seed — clear the corrupt pending (it otherwise blocks the
//     daily draw forever) without touching any card's roll.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { pendingRollChoice, resolvePendingRoll, setWishlist, starUpWithSouls } =
  await import("../js/data/accountGacha.js");
const { canClaimDailyDraw } = await import("../js/data/dailyTasks.js");

function card(id, ovr) {
  const [bref, season] = id.split("-");
  return { id, bref, season: Number(season), team: "DEN", ovr2k: ovr, ratingSource: "anchor", skills: [], intangibles: { winningImpact: 70, ceiling: 60, systemAdapt: 60, composure: 55, chemistryMagnet: 55 } };
}
const JOKIC_2021 = card("jokic-2021", 95);
const account = (extra = {}) => ({ id: "acc-test", playerIds: [], cardMods: {}, gold: 0, ...extra });

test("starUpWithSouls refuses an owned card no longer in the pool, state untouched", () => {
  const acc = account({
    playerIds: ["jokic-2019"],
    cardMods: { "jokic-2019": { merges: 1, skills: [], roll: 7 } },
    gacha: { souls: { jokic: 9 } },
  });
  const before = structuredClone(acc);
  assert.throws(
    () => starUpWithSouls(acc, "jokic-2019", { pool: [JOKIC_2021] }),
    (err) => err instanceof Error && !(err instanceof TypeError) && /不在当前卡池/.test(err.message) && /no longer in the current pool/.test(err.message),
  );
  assert.deepEqual(acc, before);
});

test("setWishlist with no account refuses like its neighbors, not a TypeError", () => {
  for (const missing of [null, undefined]) {
    assert.throws(
      () => setWishlist(missing, "jokic"),
      (err) => err instanceof Error && !(err instanceof TypeError) && err.message === "无账号",
    );
  }
});

test("resolvePendingRoll clears a pending roll for a card no longer owned", () => {
  const acc = account({
    playerIds: ["jokic-2021"],
    cardMods: { "jokic-2021": { merges: 1, skills: [], roll: 77 } },
    pendingRoll: { playerId: "jokic-2019", seed: 88 },
  });
  assert.equal(resolvePendingRoll(acc, true), null);
  assert.equal(acc.pendingRoll, null);
  assert.deepEqual(acc.cardMods, { "jokic-2021": { merges: 1, skills: [], roll: 77 } });
});

test("resolvePendingRoll clears a pending roll with an invalid seed, roll untouched", () => {
  for (const seed of [undefined, null, "abc", NaN, 0, -3, 1.5]) {
    const acc = account({
      playerIds: ["jokic-2021"],
      cardMods: { "jokic-2021": { merges: 1, skills: [], roll: 77 } },
      pendingRoll: { playerId: "jokic-2021", seed },
    });
    assert.equal(resolvePendingRoll(acc, true), null, `seed ${String(seed)}`);
    assert.equal(acc.pendingRoll, null);
    assert.equal(acc.cardMods["jokic-2021"].roll, 77);
  }
});

test("valid pending roll still resolves exactly as before", () => {
  const acc = account({
    playerIds: ["jokic-2021"],
    cardMods: { "jokic-2021": { merges: 1, skills: [], roll: 77 } },
    pendingRoll: { playerId: "jokic-2021", seed: 88 },
  });
  assert.equal(resolvePendingRoll(acc, true), 88);
  assert.equal(acc.cardMods["jokic-2021"].roll, 88);
  assert.equal(acc.pendingRoll, null);
});

// B281: the draw screen only calls resolvePendingRoll from the rendered
// roll-choice buttons. A pending roll pendingRollChoice cannot render
// (card out of pool) therefore never settled, yet pendingRoll blocks the
// daily draw — a permanent soft-lock. The preview entry must clear a
// corrupt/unrenderable pending itself (B279 precedent), keeping the
// current roll, so opening the draw screen unblocks the daily draw.
test("pendingRollChoice clears a pending roll whose card left the pool, unblocking the daily draw", () => {
  const acc = account({
    playerIds: ["jokic-2019"],
    cardMods: { "jokic-2019": { merges: 1, skills: [], roll: 77 } },
    tickets: 1,
    pendingRoll: { playerId: "jokic-2019", seed: 88 },
  });
  assert.equal(canClaimDailyDraw(acc), false, "pending blocks the slot before the draw screen opens");
  assert.equal(pendingRollChoice(acc, [JOKIC_2021]), null);
  assert.equal(acc.pendingRoll, null, "unrenderable pending is cleared, not left to soft-lock");
  assert.equal(acc.cardMods["jokic-2019"].roll, 77, "current roll kept");
  assert.equal(canClaimDailyDraw(acc), true, "daily draw unblocked");
});

test("pendingRollChoice clears a pending roll for a card no longer owned", () => {
  const acc = account({
    playerIds: [],
    pendingRoll: { playerId: "jokic-2021", seed: 88 },
  });
  assert.equal(pendingRollChoice(acc, [JOKIC_2021]), null);
  assert.equal(acc.pendingRoll, null);
  assert.deepEqual(acc.cardMods, {}, "no mod entry created for an unowned card");
});

test("pendingRollChoice clears a pending roll with an invalid seed", () => {
  for (const seed of [undefined, null, "abc", NaN, 0, -3, 1.5]) {
    const acc = account({
      playerIds: ["jokic-2021"],
      cardMods: { "jokic-2021": { merges: 1, skills: [], roll: 77 } },
      pendingRoll: { playerId: "jokic-2021", seed },
    });
    assert.equal(pendingRollChoice(acc, [JOKIC_2021]), null, `seed ${String(seed)}`);
    assert.equal(acc.pendingRoll, null, `seed ${String(seed)}`);
    assert.equal(acc.cardMods["jokic-2021"].roll, 77);
  }
});

test("valid pending roll still previews and stays pending", () => {
  const acc = account({
    playerIds: ["jokic-2021"],
    cardMods: { "jokic-2021": { merges: 1, skills: [], roll: 77 } },
    pendingRoll: { playerId: "jokic-2021", seed: 88 },
  });
  assert.ok(pendingRollChoice(acc, [JOKIC_2021]));
  assert.deepEqual(acc.pendingRoll, { playerId: "jokic-2021", seed: 88 });
});
