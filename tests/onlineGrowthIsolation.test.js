// Owner decision 2026-12-15: standardised competition (the online ranked ladder and friendly online rooms) plays BASE ratings; an
// account's training, growth and stars never reach it. accountGrowthIsolation.test.js pins that structurally (the server source
// never mentions cardMods). This is the behaviour-level half, over a real WebSocket: two logged-in clients queue and open a
// room carrying every card-shaped field a cheater could invent, and the ratings the engine actually holds (`joined`) must be
// the server's own base cards, field for field.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { createOnlineServer } from "../server/online-server.mjs";
import { seasonToCard } from "../js/data/players.js";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";
import { resolvePlayers } from "../js/data/account.js";
import { tmpFile, loginClient, marketOf, sendJson, waitFor } from "./helpers/onlineWire.js";

const rows = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(rows);
const BASE = new Map(rows.filter((r) => r.season === 2020).map(seasonToCard).map((c) => [c.id, c]));
const RATINGS = ["scoring", "defense", "pass", "rebound", "steal", "block", "speed", "strength"];

/** What a cheating client would add to any message: forged training, forged cards, forged ratings. */
function forgery(ids) {
  const huge = Object.fromEntries(RATINGS.map((k) => [k, 99]));
  return {
    cardMods: Object.fromEntries(ids.map((id) => [id, { training: { attrs: huge }, growth: huge, stars: 5 }])),
    playerIds: ids,
    players: ids.map((id) => ({ id, ...huge })),
    cards: ids.map((id) => ({ id, ...huge })),
    ratings: huge,
    trained: true,
  };
}

const differs = (card, other) => RATINGS.some((k) => card[k] !== other[k]);

test("fixture: a forged 99 and real training really do change a card (so a leak would be visible below)", () => {
  const card = [...BASE.values()].find((c) => RATINGS.every((k) => c[k] < 90));
  const [trained] = resolvePlayers([card.id], { id: "x", cardMods: { [card.id]: { training: { attrs: { scoring: 9, defense: 9 } } } } }, [card]);
  assert.ok(differs(trained, card), "training changes at least one engine-facing rating");
});

async function startServer() {
  const acct = tmpFile("growth-acct");
  const eco = tmpFile("growth-eco");
  const server = createOnlineServer({ port: 0, accountsFile: acct, economyFile: eco });
  await new Promise((r) => server.wss.on("listening", r));
  return {
    server,
    url: `ws://localhost:${server.port()}`,
    cleanup: async () => {
      await server.close();
      rmSync(acct, { force: true });
      rmSync(eco, { force: true });
    },
  };
}

/** Every player the engine holds for a side must be the server's base card for that id. */
function assertBaseRatings(side, label) {
  assert.ok(side.roster.length >= 8, `${label}: a full roster reached the engine`);
  for (const p of side.roster) {
    const base = BASE.get(p.id);
    assert.ok(base, `${label}: ${p.id} is a card the server owns`);
    for (const k of RATINGS) assert.equal(p[k], base[k], `${label}: ${p.id} ${k} is the base rating (${p[k]} vs ${base[k]})`);
  }
}

test("ranked queue: forged card fields never reach the engine; both seats play base ratings", async () => {
  const { url, cleanup } = await startServer();
  const clients = [];
  try {
    const a = await loginClient(url, "Alice");
    const b = await loginClient(url, "Bob");
    clients.push(a, b);
    const idsA = (await marketOf(a)).roster.map((c) => c.id);
    const idsB = (await marketOf(b)).roster.map((c) => c.id);
    sendJson(a, { type: "queue", name: "Alice", roster: "online", token: a.token, ...forgery(idsA) });
    sendJson(b, { type: "queue", name: "Bob", roster: "online", token: b.token, ...forgery(idsB) });
    const joined = await waitFor(a.messages, (m) => m.type === "joined");
    assertBaseRatings(joined.home, "ranked home");
    assertBaseRatings(joined.away, "ranked away");
    assert.deepEqual(joined.home.roster.map((p) => p.id).sort(), [...idsA].sort(), "home is Alice's server-side roster, not a client list");
    assert.deepEqual(joined.away.roster.map((p) => p.id).sort(), [...idsB].sort());
  } finally {
    for (const c of clients) c.ws.close();
    await cleanup();
  }
});

test("friendly room (create + join): forged card fields are ignored as well", async () => {
  const { url, cleanup } = await startServer();
  const clients = [];
  try {
    const a = await loginClient(url, "Alice");
    const b = await loginClient(url, "Bob");
    clients.push(a, b);
    const idsA = (await marketOf(a)).roster.map((c) => c.id);
    const idsB = (await marketOf(b)).roster.map((c) => c.id);
    sendJson(a, { type: "create", name: "Alice", roster: "online", token: a.token, ...forgery(idsA) });
    const room = await waitFor(a.messages, (m) => m.type === "room" && m.code);
    sendJson(b, { type: "join", code: room.code, name: "Bob", roster: "online", token: b.token, ...forgery(idsB) });
    const joined = await waitFor(b.messages, (m) => m.type === "joined");
    assertBaseRatings(joined.home, "room home");
    assertBaseRatings(joined.away, "room away");
  } finally {
    for (const c of clients) c.ws.close();
    await cleanup();
  }
});

test("a forged start still runs a normal game: frames flow and the roster that started is the base one", async () => {
  const { url, cleanup } = await startServer();
  const clients = [];
  try {
    const a = await loginClient(url, "Alice");
    const b = await loginClient(url, "Bob");
    clients.push(a, b);
    const idsA = (await marketOf(a)).roster.map((c) => c.id);
    sendJson(a, { type: "queue", name: "Alice", roster: "online", token: a.token, ...forgery(idsA) });
    sendJson(b, { type: "queue", name: "Bob", roster: "online", token: b.token });
    await waitFor(a.messages, (m) => m.type === "frame", 8000);
    const joined = a.messages.find((m) => m.type === "joined");
    assertBaseRatings(joined.home, "after start");
    assertBaseRatings(joined.away, "after start (the unforged seat)");
  } finally {
    for (const c of clients) c.ws.close();
    await cleanup();
  }
});
