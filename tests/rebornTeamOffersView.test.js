/** The offers card: what it says in each state, in both languages, and that a click turns into the right call. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState } from "../js/reborn/identity.js";
import { nextSeasonCard } from "../js/reborn/contract.js";
import { EXP_KEY, experimentOn } from "../js/core/experiments.js";
import { acceptOffer, offerBlocker, offerCandidates } from "../js/reborn/teamOffers.js";
import { requestTrade, tradeCandidates } from "../js/reborn/teamchange.js";
import { offersClick, offersHtml } from "../js/ui/reborn/offersView.js";
import { tradeHtml } from "../js/ui/reborn/tradeView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;
const memory = (initial) => {
  const map = new Map(initial === undefined ? [] : [[EXP_KEY, initial]]);
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

/** A season log, game by game, for the year just played. */
const log = (year, games, per) => Array.from({ length: games }, (_, i) => ({
  year, game: i + 1, min: per.min, pts: per.pts, reb: per.reb ?? 0, ast: per.ast ?? 0, stl: 0, blk: 0, started: false, won: false,
}));
const SCORER = { min: 25, pts: 12, reb: 4, ast: 3 };

const hero = (seed, trust = 50, per = SCORER) => {
  const reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = trust;
  const year = reborn.player.seasonYear;
  if (per) reborn.player.seasonLog = log(year, 82, per);
  const card = nextSeasonCard(reborn, { year: year + 1, players: ROWS });
  return { reborn, year, card };
};
/**
 * A hero with at least two offers, one of which names who is in his way (a team with nobody near his position says so in another line, so a hero without such an
 * offer cannot show the "Most used at your position" fact). The roster varies by seed, so search for the premise: the assertions are on the hero found.
 */
function withOffers() {
  for (let i = 0; i < 40; i++) {
    const h = hero(`offers-view-${i}`);
    const list = offerCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card });
    if (list.length >= 2 && /Most used at your position:/.test(html({ ...h, list }))) return { ...h, list };
  }
  throw new Error("no hero with offers in 40 tries");
}
const press = (selector, dataset) => ({ target: { closest: (sel) => (sel.includes(selector) ? { dataset } : null) } });
const html = (h, lang = "en") => offersHtml({ reborn: h.reborn, year: h.year, rows: ROWS, card: h.card, lang });

test("1. the card says what an offer means, and when nobody offers it says so honestly instead of breaking", () => {
  const fresh = hero("offers-view-fresh", 50, null); // no season played, no proof: zero offers is a real outcome
  const en = html(fresh);
  assert.match(en, /Teams that want you/);
  assert.match(en, /no second roll/);
  assert.match(en, /One move an offseason/);
  assert.match(en, /No team came calling this offseason/);
  assert.doesNotMatch(en, /data-offer-accept|data-offer-decline/);
  assert.doesNotMatch(en, CJK, "no Chinese on the English card");
  assert.match(html(fresh, "zh"), /这个休赛期没有球队主动报价/);
});

test("2. with offers, every team shows the chance, the three fact lines and its own accept/decline", () => {
  const h = withOffers();
  const en = html(h);
  assert.equal((en.match(/data-offer-accept=/g) || []).length, h.list.length, "one accept per offer");
  assert.equal((en.match(/data-offer-decline=/g) || []).length, h.list.length, "one decline per offer");
  assert.match(en, /(good|fair|slim) chance/i, "the chance label");
  assert.match(en, /Most used at your position:/, "the minutes fact, in tradeView's wording");
  assert.match(en, /Their best at .* there is \d+; you are \d+/, "the fit fact, in tradeView's wording");
  assert.match(en, /Top eight average OVR/, "the contender fact, in tradeView's wording");
  assert.doesNotMatch(en, CJK);
  assert.match(html(h, "zh"), /接受报价/);
  assert.match(html(h, "zh"), /婉拒/);
});

test("3. clicks: accept records the offer and the move, decline records history and closes only that team", () => {
  const h = withOffers();
  const ctx = { reborn: h.reborn, year: h.year, rows: ROWS, card: h.card };
  assert.equal(offersClick({ target: { closest: () => null } }, ctx), null, "a click that is not ours is left alone");
  const [first, second] = h.list;
  const accepted = offersClick(press("data-offer-accept", { offerAccept: first.teamId }), ctx);
  assert.deepEqual(accepted.reborn.player.teamOffer, { year: h.year, to: first.teamId, p: first.p });
  assert.deepEqual(accepted.reborn.player.transfer, { year: h.year, from: h.reborn.player.teamId, to: first.teamId, motive: "offer" });
  assert.equal(accepted.reborn.timeline.events.at(-1).event, "offer_accepted");

  const declined = offersClick(press("data-offer-decline", { offerDecline: first.teamId }), ctx);
  assert.equal(declined.reborn.timeline.events.at(-1).event, "offer_declined");
  assert.equal(declined.reborn.player.teamOffer, undefined);
  assert.equal(offerBlocker(declined.reborn, { year: h.year }), null, "declining does not use the slot");
  const after = html({ ...h, reborn: declined.reborn });
  assert.match(after, /Declined/, "the declined team says so on the card");
  assert.doesNotMatch(after, new RegExp(`data-offer-accept="${first.teamId}"`), "and its accept button is gone");
  assert.match(after, new RegExp(`data-offer-accept="${second.teamId}"`), "the other offer is still open");
});

test("4. the slot locks the card both ways: after a trade request, and after accepting an offer", () => {
  const h = withOffers();
  const [pick] = tradeCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes" });
  const asked = requestTrade(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes", to: pick.teamId });
  const askedHtml = html({ ...h, reborn: asked.reborn });
  assert.match(askedHtml, /data-testid="offers-result"/);
  assert.match(askedHtml, /cannot accept an offer this offseason/);
  assert.doesNotMatch(askedHtml, /data-offer-accept/);

  const accepted = acceptOffer(h.reborn, { players: ROWS, year: h.year, card: h.card, to: h.list[0].teamId });
  const acceptedHtml = html({ ...h, reborn: accepted.reborn });
  assert.match(acceptedHtml, /data-testid="offers-result"/);
  assert.match(acceptedHtml, /you accepted/);
  assert.doesNotMatch(acceptedHtml, /data-offer-accept/);
  // And the trade card locks the same way (Q5, both directions).
  const lockedTrade = tradeHtml({ reborn: accepted.reborn, year: h.year, rows: ROWS, card: h.card, ui: { motive: null, pick: null }, lang: "en" });
  assert.match(lockedTrade, /data-testid="trade-result"/);
  assert.match(lockedTrade, /offered, and you accepted/);
  assert.doesNotMatch(lockedTrade, /data-trade-motive/);
});

test("5. old saves show nothing: no offer field, no accepted line; a last-year offer is history", () => {
  const h = withOffers();
  assert.equal(h.reborn.player.teamOffer, undefined);
  assert.doesNotMatch(html(h), /offers-result/);
  const stale = structuredClone(h.reborn);
  stale.player.teamOffer = { year: h.year - 1, to: h.list[0].teamId, p: 0.5 };
  assert.doesNotMatch(html({ ...h, reborn: stale }), /offers-result/);
});

test("6. the experiment registers: ?exp=offers turns it on, ?exp=off clears it, an unknown name never does, default is off", () => {
  assert.equal(experimentOn("offers", { search: "", storage: memory() }), false, "default path: off");
  assert.equal(experimentOn("offers", { search: "?exp=offers", storage: memory() }), true);
  assert.equal(experimentOn("offers", { search: "?exp=off", storage: memory('["offers"]') }), false);
  assert.equal(experimentOn("offers", { search: "?exp=typo", storage: memory() }), false);
});
