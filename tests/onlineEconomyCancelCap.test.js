import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { createEconomyStore, ROSTER_CAP } from "../server/online-economy.mjs";

// B249: listed cards sit in escrow outside the roster, so list -> buy up to
// the cap -> cancel used to push the roster past ROSTER_CAP (13 with one
// escrowed card, up to cap + MAX_LISTINGS_PER_PLAYER with five).
test("economy store: cancelling a listing cannot push the roster past the cap", () => {
  const file = join(
    tmpdir(),
    `courtside-eco-cancelcap-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
  );
  try {
    const pool = Array.from({ length: 20 }, (_, i) => `c${i + 1}`);
    const flatPrices = new Map(pool.map((id) => [id, 60])); // system price floor 100
    const store = createEconomyStore({ file, cardIds: pool, cardOvr: flatPrices });
    const escrowed = store.getPlayer("Alice").roster[0];
    assert.equal(store.listCard("Alice", escrowed, 300).ok, true);
    while (store.getPlayer("Alice").roster.length < ROSTER_CAP) {
      const sys = store.getBoard().find((l) => l.seller === null);
      assert.equal(store.buyListing("Alice", sys.id).ok, true);
    }
    const listing = store.getBoard().find((l) => l.seller === "Alice");
    const refused = store.cancelListing("Alice", listing.id);
    assert.equal(refused.ok, false);
    assert.match(refused.reason, /已满/);
    assert.equal(store.getPlayer("Alice").roster.length, ROSTER_CAP);
    assert.ok(
      store.getBoard().some((l) => l.id === listing.id),
      "the escrowed card stays listed, it is not deleted"
    );
    // Freeing a slot (listing another card) makes the cancel work again.
    const other = store.getPlayer("Alice").roster[0];
    assert.equal(store.listCard("Alice", other, 300).ok, true);
    assert.equal(store.cancelListing("Alice", listing.id).ok, true);
    assert.equal(store.getPlayer("Alice").roster.length, ROSTER_CAP);
    assert.ok(store.getPlayer("Alice").roster.includes(escrowed));
  } finally {
    rmSync(file, { force: true });
  }
});
