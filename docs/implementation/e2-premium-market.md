# E2 — Gold League premium market (owner-approved 2026-12-05) — slice 1: the mechanism

Status: **slice 1 (pure logic + tests) shipped; UI wiring (slice 2) not started; fees and band edges are STARTING VALUES.**
Owner decision: six premium refreshes (all-star / legend players, famous / legend coaches, premium / legend skills), each with a
real guarantee; directed position/type search is P1; game rewards are NOT cut; price spread at the top is an approved direction
awaiting calibration; skills and coaches are neither buffed nor discounted across the board.

## What exists (`js/career/premiumMarket.js`, `tests/premiumMarket.test.js`, 13 tests)
Pure state functions; nothing imports the module yet, so shipped behaviour is unchanged.

| kind | band | shows | fee (start) |
|---|---|---|---|
| `player_allstar` | OVR 85-91 (188 people at 85-90 alone) | 2 | ¤50 |
| `player_legend` | OVR >= 92 (about 80 people at 90+, 25 at 95+) | 2 | ¤100 |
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
   an item bought through any route drops out of the stored offer.
4. No two seasons of one man; never a man already on the roster; never a card already bought this run; never the current
   coach or a skill the roster already has. Deterministic given a seeded `rng`.
5. The ordinary cabinet and its refresh are untouched.

## Finding that changed the design
`isLegendCoach` is true for **every** named coach in the data (Doc, Nurse and Bud included), so it cannot separate "famous" from
"legend". The split is the hidden tier (legend = `hof` / `nba50`). Consequence: the legend-coach band has only 3 people, so
after they are hired `coach_legend` is refused as `band-exhausted`. If the owner wants a deeper legend-coach shelf that needs data
(more coaches), not code.

## Not done / next
- **Slice 2 (UI)**: one "premium" panel in the gold-league market (`js/app.js` market view, a shared file: claim on the board
  first). Show the six kinds, fee, what the guarantee means, `short` / `band-exhausted` as plain reasons, unaffordable cards
  flagged. Buying reuses the existing buy/hire/learn handlers, then calls `takePremium`.
- Save: `c.premium` is an additive optional field (old saves have none; `storedPremium` returns null).
- Calibration of fees and the OVR edges waits for independent verification of E1 slices 3-5 (E1 numbers: a cheap guarantee is
  worth +7..+10 starting-five OVR; 2 cards are as good as 4; ¤0-100 is gentle, ¤200 is not).
- Not covered: directed position/type search (P1), top-of-market price spread, how premium skills/coaches interact with the
  coach-personality rollout (do not buff coaches before that wiring is finished: owner ruling).
