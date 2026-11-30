# Custom Player (Reborn "Create my player") — design and status

Status: **A1 playable slice shipped on 1996**. Owner rulings 2026-11-30 are the source of truth; this file records how they were built.

## What it is

A fourth Reborn destiny. The player sets name, body, positions, archetype, 14 current ratings and 14 potential ceilings, picks a career start, and enters the normal Reborn pipeline. **No second player system**: the identity is `kind:"fictional"` + `custom:true`, carrying a `generated`-shaped card built by `js/reborn/customPlayer.js`. Camp, trust, games, training, awakening, loadout, rollover and saves are the existing code.

## Rules (all in `js/reborn/customPlayer.js`, pure)

- **Current ratings** are paid from the origin's `budget`; one point costs 1 up to 70, 2 to 85, 3 to 95, 4 above. Floor 35.
- **Potential** is a separate `ceilings` map, paid from `potentialBudget` (1 / 2 / 3 per point by band). A ceiling is only a cap: growth is still earned (XP, age, minutes) and is slow (`career/balance.js`), so no build reaches 99 everywhere. `attributeCeiling` reads `card.ceilings` first; cards without it (real players, ordinary fictional rookies) behave exactly as before.
- **Body**: `heightCm`/`weightKg` are the engine's truth. Height only shifts how high an attribute can be taken (`BODY_SHIFT_PER_CM`), it forbids nothing: a 211 cm point guard and a shooting centre are legal. Positions and archetypes are recommendations (templates).
- **Second position** (`pos2`): `engine/lineupSlots.js` treats it as a second natural spot (uses the better `positionFitScore`). Only cards that have one are affected.
- **Career starts** are a data table (`ORIGINS`): undrafted / rookie / top prospect / generational / sandbox, each with budget, potential budget, current cap, ceiling cap, opening trust. Adding a start is adding a row. Opening trust goes through `createRebornState({startTrust})` and `roleForTrust`.
- **Age** advances with the seasons for custom players (`buildPlayerCard`). Ordinary fictional rookies keep their draw age (pre-existing behaviour, deliberately not touched).

## Budget numbers (measured: `scripts/measure/custom-budget.mjs`)

1996 bench pool OVR median 43; generated rookie class OVR median 65, attribute sum median 890. Rookie 400 points buys an all-rounder of OVR 65 (class median); tiers are strictly ordered in OVR and in potential room. Specialists have lower OVR than all-rounders (OVR undervalues bigs; that is the engine's own formula, not changed here).

## Appearance (A6)

The account look is the default. At confirm, a **snapshot** (`identity.look`) is frozen onto the career with `build.height = heightCm`, so later My World avatar edits never rewrite an existing career's player. The Reborn screens do not draw the snapshot yet. Female art is still `art:false` in `avatarLook.js`; not touched.

## Not done (registered)

- **A5 Era expansion — independent task, must not stay limited to 1995/96.** `REBORN_START_YEARS = [1995, 1996]` because each start year needs its team alignment, bench pool, schedule, playoffs and cross-season growth verified. Verify one representative year at a time and open each as it passes: **1986, 2001, 2008, 2016, 2023** first. The custom player works at any opened year (`startYear` is a parameter; 1995 is tested).
- Decline: custom players stop growing after 32 (age table) but nothing lowers their ratings yet.
- Potential does not yet have a UI on the career screen (what he may become); builder only.
- Archetype-specific starts for contract / expectation beyond opening trust.
- Sandbox is selectable (no budget, 99 wall) but has no "custom rules" marker on saves yet.
- Real height rendering (avatar has `HEIGHT_CM` 150-220; heights above 220 clamp visually, the engine keeps the real value).
- Showing the second position on the Reborn card.

## Verification

`tests/customPlayer.test.js` (12 tests: rules, reducer, pipeline, ceilings, ageing, real games), `scripts/qa/custom-player.mjs` (desktop + mobile browser, real engine). The browser run caught a real bug the unit tests could not: a field's `change` re-rendering the whole panel swallowed the next click; fixed by refreshing only the numbers (`refreshBuilder`).
