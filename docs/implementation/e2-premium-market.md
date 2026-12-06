# E2 — Gold League premium market (owner-approved 2026-12-05) — slice 1: the mechanism

Status: **slice 1 (pure logic + tests) shipped; slice 2 (UI wiring) shipped (B218); fees are OWNER-CALIBRATED 2026-12-06 (see below).**
Owner decision: six premium refreshes (all-star / legend players, famous / legend coaches, premium / legend skills), each with a
real guarantee; directed position/type search is P1; game rewards are NOT cut; price spread at the top is an approved direction
awaiting calibration; skills and coaches are neither buffed nor discounted across the board.

**Owner calibration 2026-12-06:** the legend-player refresh was too cheap — legend fee ¤100 → **¤300**, all-star fee ¤50 → **¤100**;
and a player refresh now swaps **ONE card only** (first look still shows the full guarantee; later refreshes keep the last shown
card and roll one fresh one — coaches already swap one, skill packs still re-roll the whole shelf). The panel says so on player rows.

## What exists (`js/career/premiumMarket.js`, `tests/premiumMarket.test.js`, 13 tests)
Pure state functions; nothing imports the module yet, so shipped behaviour is unchanged.

| kind | band | shows | fee (owner-calibrated 2026-12-06) |
|---|---|---|---|
| `player_allstar` | OVR 85-91 (188 people at 85-90 alone) | 2 | ¤100 |
| `player_legend` | OVR >= 92 (about 80 people at 90+, 25 at 95+) | 2 | ¤300 |
| `coach_famous` | named coach below hall of fame (8 today) | 1 | ¤30 |
| `coach_legend` | named coach, tier `hof` / `nba50` (3 today: Jackson x2, Popovich) | 1 | ¤60 |
| `skill_premium` | pack rarity `epic` | 2 | ¤25 |
| `skill_legend` | pack rarity `legendary` | 2 | ¤50 |

Contract:
1. **Guarantee, not odds.** Pay the fee, get `count` items of the band whenever the band still has them (tested over 150 seeds).
   If the band itself runs out the offer says `band-exhausted` instead of faking cards.
2. **Buying power is part of the contract.** A refresh that could show nothing you can afford after the fee is refused BEFORE
   it charges (`short`). When only some are affordable the rest are shown at their real price with `affordable:false` (the
   cheapest of the rest, so the player sees what to save for).
3. Fee charged **once**; the offer is stored on the career (`c.premium[kind]`), so a reload shows the same cards (no free re-roll);
   an item bought through any route drops out of the stored offer. **Players (owner 2026-12-06): one refresh swaps ONE card
   only** — the first look shows the full guarantee; a later refresh keeps the last shown card and rolls one fresh card
   (after buying one card the refresh refills the offer to the guarantee with one new card; when the band has no fresh
   card left the refresh is refused without charging). Coaches (count 1) already swap one; skill packs re-roll whole.
4. No two seasons of one man; never a man already on the roster; never a card already bought this run; never the current
   coach or a skill the roster already has. Deterministic given a seeded `rng`.
5. The ordinary cabinet and its refresh are untouched.

## Finding that changed the design
`isLegendCoach` is true for **every** named coach in the data (Doc, Nurse and Bud included), so it cannot separate "famous" from
"legend". The split is the hidden tier (legend = `hof` / `nba50`). Consequence: the legend-coach band has only 3 people, so
after they are hired `coach_legend` is refused as `band-exhausted`. If the owner wants a deeper legend-coach shelf that needs data
(more coaches), not code.

## Not done / next
- **Slice 2 (UI): DONE, see below.**
- Save: `c.premium` is an additive optional field (old saves have none; `storedPremium` returns null).
- Calibration of fees: **player tiers calibrated by the owner 2026-12-06** (legend ¤300, all-star ¤100, one-card player
  refresh); coach/skill fees and the OVR edges are still starting values.
- Not covered: directed position/type search (P1), top-of-market price spread, how premium skills/coaches interact with the
  coach-personality rollout (do not buff coaches before that wiring is finished: owner ruling).

## Slice 2 — the panel, wired (2026-12-06)
Where: `#premium-market` in the Gold League market (between the coach panel and the scout board; hidden for duel). Markup is
`js/ui/premiumMarketView.js` (pure string, `premiumPanelHtml(c, lang, {rosterFull})`); `js/app.js` only mounts it
(`paintPremiumMarket`, also called from `refreshMarketGoldUi` because its buy buttons depend on gold) and wires
`data-prem-refresh` / `data-prem-buy`. Styles: `css/premiumMarket.css`.

What the player sees: three groups (players / coaches / skill packs), two tiers each; per row the band meaning, "N guaranteed", the
fee, "left after the fee", and a plain reason when the button is off (no gold; fee payable but nothing in the band affordable, with
the cheapest price and what you would have left; band exhausted). Stored cards show price, "can't afford" and, for players, "roster
full". A note says the tier is an in-game rating class, not a real honour, and that fees are provisional.

Behaviour decisions:
- **Buying reuses the existing rules**: `buyPlayer(id, kind)`, `hireCareerCoach(id, kind)`, `buyCareerSkillPack(id, kind)` take an
  optional premium kind, then `takePremium` + autosave. `buySkillOffer` got an optional explicit `offer` (same price, library, gates).
- **Double click never charges twice.** Refresh is locked per kind for 450 ms (the old button is on screen while `openMarket`
  redraws); buy is locked globally for 450 ms because the shelf slides up and the NEXT card lands under the second click. This was a
  real bug found by the browser run (a double click bought two players for 782 instead of 368).
- A refresh or buy autosaves, so a reload shows the same cards and the same gold (no free re-roll, no second charge).
- Ordinary / coach-only / skill-only refreshes leave the premium offers alone.
- **Fixes found on the way**: `skill_legend` is now legendary **+ mythic** (mythic packs were in no band, so the top rarity could never
  be guaranteed); a skill already in the skill library is no longer offered again; `offerFromPack` is exported; the English panel no
  longer leaks the Chinese rarity label; a coach card used `[object Object]` for its record (it is `{wins,losses,note}`).
- Dark-theme trap: the market screen redefines `--ink` and `.tiny` / `.btn` as light-on-dark, so a white card inherited white text
  (contrast 1.06). The panel spells out its colours with an id selector; the QA now measures AA contrast in three states.

Evidence: `tests/premiumMarket.test.js` + `tests/premiumMarketView.test.js` (28; mutations for the coach record, mythic band, library
dedupe caught); `scripts/qa/premium-market.mjs` 92/92 on desktop 1280 and mobile 390 in zh and en (refresh charge, double click, reload,
other refreshes, real buy of player / coach / skill, blockers, 44x44 targets, no overflow, English has no Chinese, no JS-accident text,
AA contrast). Screenshots: `/tmp/cls-qa/premium-market/`.

Not done: coach/skill fee calibration (player tiers calibrated by the owner 2026-12-06: legend ¤300, all-star ¤100, one-card
player refresh), the headline-slot count (ADR-007 Q3), directed
position/type search, and **no coach is buffed** (owner ruling until the coach-personality wiring is finished).
