# Academy D1: would training equipment amplify the gold -> growth economy?

Status: **read-only measurement, 2026-12-15, Code Puppy.** No game rule, price or constant was changed, and no equipment
exists in the game. The three equipment scenarios below are hypotheticals used to size the question that
`docs/design/ACADEMY-PHASE0-AUDIT.md` section 3 (D1) says must be answered before any equipment ships (AC2/AC3).

Reproduce: `node scripts/measure/academy-d1-equipment.mjs` (about 1 s, deterministic, two runs byte-identical).
It imports the real `trainingRules.js` and runs the real `settleHosted()` with a fake match result, so the real taper and
the real weekly paid-game cap decide the gold.

## Results

**A. Hosted-league gold income** (200 accounts x 8 weeks each, one settle window per week):

| win rate | gold / week | gold / day |
|---|---|---|
| 30% | 136 | 19.5 |
| 50% | 174 | 24.9 |
| 70% | 211 | 30.2 |
| 90% | 250 | 35.7 |

**B. Gold to spend one card's whole growth budget** (`TIER_BUDGETS`, real `xpRequired` ladder, cheapest attribute first,
typical pre-training rating per tier): 1,200-1,420 XP per card, i.e. about **1.6k-2.9k gold** depending on camp length
(elite camps are the cheapest per XP, warm-ups the dearest).

**C. Hypothetical equipment, a squad of 8 "good" cards on full-day camps:**

| scenario | burn / day | days to cap squad | gold to cap squad | hosted (50% win) covers |
|---|---|---|---|---|
| none (2 slots, shipped) | 300 | 53.8 | 16,128 | 8% of burn |
| +1 slot | 450 | 35.8 | 16,128 | 6% |
| +2 slots | 600 | 26.9 | 16,128 | 4% |
| sessions 25% shorter | 400 | 40.3 | 16,128 | 6% |
| +10% XP per session | 300 | 48.9 | 14,662 (91%) | 8% |

## What this says

1. **Slots and shorter sessions change the speed, not the total.** The whole-squad cost is fixed by the budgets and the XP
   ladder (16,128 gold either way); equipment only gets a player there sooner. Growth stays inside `TIER_BUDGETS`
   and `ATTR_CEILING`, so none of these raises a card's ceiling. D1's rule "equipment never bypasses the caps" holds by
   construction for them.
2. **Only an XP-efficiency item changes the exchange rate:** +10% XP makes the same budget 9% cheaper. It still cannot
   raise the cap. If equipment gets a budget-neutral multiplier, this is the one to cap hardest.
3. **Hosted gold cannot fund any of it.** Hosted income is 20-36 gold/day, 6-12% of what the two shipped slots burn on full-day camps (300/day), and less with more slots.
   So the worry in B47 ("offline play -> strength -> gold -> more training, a loop") is closed by the weekly cap, not by
   anything equipment does. Gold for training has to come from other modes.
4. **The older B47 numbers are out of date.** `b47-hosted-league-economy.md` says a hosted day pays 195 (50% win), 65% of
   two full-day camps, and ~279 for a strong squad (93%, "nearly self-funding"). That table ignores the weekly cap. The
   weekly counter counts every taper game that pays anything, XP-only games included, so the 25 paid games run out in
   about a day and a quarter, and hosted pays half of ranked (`PRICE_SHARE` 0.5). Shipped reality is about 25 gold/day at 50%
   win. This script is the current number; the B47 doc was left as written.

## Not measured (so this does not say equipment is safe)

- **Other gold sources** (ranked, My Team season, daily tasks, recycling cards). Point 3 only says hosted cannot fund
  equipment. If those sources pay enough, the faster rate is just faster, which is the only effect left (points 1-2).
- **The item prices.** No equipment has a price, so there is no gold-sink or payback figure. Point 1 says total cost does not change;
  a purchase price is extra gold out and would need its own number.
- **Real play.** Scenarios are arithmetic on the shipped constants, not player behaviour. The budget walk assumes the
  cheapest attribute first (a lower bound on cost) and typical ratings per tier, not measured card pools.
- **Equipment that raises a budget or ceiling.** Excluded on purpose; D1 already forbids it.

## Suggested limits if D1 is approved (an opinion, not a decision; the owner decides)

Prefer slots and session time (speed only). Put a single combined cap on all equipment ("capacity and equipment stack
under one ceiling", the audit's P1) and keep any XP multiplier small, since it is the only lever on cost per point.

## Slice 1 built (local, 2026-12-15): buy -> install -> faster training -> restored from the save

Owner ruling the same day: base 2 slots, at most +2; sessions at most 20% shorter; no XP multiplier, no price discount,
no growth-budget or ceiling change, no match effect; furniture stays decoration; one unified cap; the price is set from the
whole-account economy, not hosted income alone.

- `js/data/trainingRules.js`: `EQUIPMENT` (4 items: two bays, two time items, each owned once, tier II needs tier I),
  `MAX_EXTRA_SLOTS = 2`, `MAX_TIME_CUT = 0.2`.
- `js/data/trainingEquipment.js`: `equipmentEffect` is the only place the caps are applied (unknown ids ignored, repeats
  ignored, clamped), `slotsFor`, `sessionMs`, `buyBlocker`, `buyEquipment`. State is `account.academy.equipment` (ids).
  Buying is installing; there is no remove, so there is no swap-for-free trick to guard.
- `js/data/trainingCamp.js`: `slotCount(account)` and the session's `completesAt` come from it. **A session freezes its own
  end time (and already froze cost and XP) when it starts**; buying later never moves a running one.
- UI: shop section in the Training Center, only with `?exp=academy`; duration buttons show the real shortened time.
- Prices 800 / 1600 / 600 / 1200: checked against the whole account economy (next section) and kept.

Verified: `tests/trainingEquipment.test.js` 11 tests, 8 of 8 mutants caught (both caps, repeat purchase, charge, freeze-at-start,
slot limit, reading owned items, prerequisite; the first run left the two cap mutants alive because the shipped table never
reaches the caps, so a test now injects a third bay and a 30% item); `scripts/qa/training-equipment.mjs` real-click browser run on
desktop 1440 and mobile 390, zh and en, all pass, and the screenshots were looked at (the shop had no CSS on the first run, fixed).
Not done: the 3D base does not draw the equipment (step 6); no human has played it.

## Step 4/5: whole-account gold economy and the price (2026-12-15)

`node scripts/measure/academy-d1-account-economy.mjs` (deterministic, run twice, identical). Real constants/functions only:
real `recordRankedResult`, the My Team season table, the milestone constants, the real `settleHosted` (200 accounts x 8 weeks),
`recycleValue` over the sample roster. **Assumed, not measured:** how many ranked games a day people play (3 / 10 / 25) and a 50%
win rate. No human has told us either number.

Findings:
- **Daily tasks pay no gold** (XP and a free card). The only gold sources are ranked (¤40/¤12, no daily cap in code), a ¤50
  milestone per 10 ranked wins (about ¤2.5 a game), My Team seasons, and hosted. Recycling is a one-time stock: a card under 80 OVR
  pays ¤15 median. Ranked is by far the best gold per game: ¤28.5 vs ¤4.8-14.3 for My Team seasons.
- Gold per day: casual (3 games) ¤110, regular (10) ¤310, heavy (25) ¤737 (each includes ¤24.9 hosted).
- **Gold is what limits training for casual players, not slots.** Two base slots on full-day camps burn ¤300/day: casual funds 37%,
  regular 103%, heavy 246%. A bay adds ¤150/day of running cost on top of its price, so a casual player gains nothing from a third
  slot, and a heavy player is the one who can use all four. Nothing here changes the total gold to reach a card's cap (D1
  deliberately has no XP or discount effect), so equipment never lets anyone grow past what the budget allows.
- Days of gross income per item at 800/1600/600/1200: first item 7.2 (bay) / 5.4 (film) days casual, 2.6 / 1.9 regular, about 1 heavy; the whole
  ¤4200 set 38 / 13.6 / 5.7 days.

**Decision: keep the four prices.** Rule used: the first item within about a week of a daily-task player's income, the whole set within
about two weeks of a 10-games-a-day player, and every price below a legend craft (¤1600) so it never outranks what a card costs. This is
a judgement against an assumed play pattern, not evidence that players will find it fair or fun; Playtest should watch whether anyone
buys a bay and then cannot fund the slot. If real ranked pace differs by 2x either way, revisit.

Open: the flag stays. It was never only about price: the Academy screen is `?exp=academy`, and the 3D base does not draw equipment yet.

## Step 6: the 3D base draws the equipment (2026-12-15)

`js/engine/academy3d/equipmentProps.js` (new, because `academyScene.js` is already 592 lines): one station per owned item, from
`ownedEquipment(account)` only. Two bays (mat + ball rack + balls), the film room (desk + lit screen), the recovery suite (padded
table + foam rollers). `academyScene.js` got `setEquipment(ids)` (redraws only when the owned set changes, disposes the old props)
and an `equipment` getter; `academyView.js` passes `ownedEquipment(account)` at mount and on every `refresh()`, which the Training
Center already calls after any account change (so buying redraws the base at once). No other shared 3D logic was touched.

Placement is pinned by `tests/academyEquipmentProps.test.js` (5 tests, real three.js in Node): inside the floor, no two stations
overlap, and **no station is within 0.35 m of any resident spot or walking path in `SPOTS`**. That last test found two real
mistakes in my first layout (the bay sat on the "ready to claim" waiting spots; the recovery table clipped a walking path) that
I had not seen in the first screenshot. 6 of 6 mutants caught (refresh not telling the scene, mount not passing equipment,
repeats drawn twice, unknown id, station off the floor, two bays on one spot).

Browser (`scripts/qa/training-equipment.mjs`, reduced motion so the scene only redraws on change; desktop + mobile, zh + en):
two shots with nothing bought are pixel-identical (control); buying the bay changes the picture; buying the film room changes it
again; a base that owns the set at load differs from the empty one; and the full-set screenshot was looked at.

Known: the two bays look identical (the tier is not visible), and one of the two foam rollers is hidden behind the table from the
default camera. Art, not function. Still behind `?exp=academy`; still no human has played any of it.

## B269 slice 1 (D3): audit, and the one real gap (2026-12-15)

Owner's first slice: real training task -> the resident goes to the matching facility -> plays the matching action -> done = waits at the claim spot.
**AC1 (B179) already built that chain**, so it was not rebuilt. `residentsFromAccount` reads only the Training Camp sessions on the account;
`train` puts the card in its camp's area with that camp's action (shooting: jump + shot ball; playmaking: dribble along a line; defense: lateral
slide; inside: post drill), `ready` (finished, unclaimed) stands at the claim spot and celebrates, everyone else idles in the dorm.

What the owner's table lists that has **no real task behind it**: film study and recovery training. The Training Camp has four camps and no such
session, so nobody is drawn at the film screen or the recovery table. Not invented (a figure there would imply XP that no rule grants). The two
stations are visible as owned equipment only. A real film/recovery task would be a new training rule and needs its own owner decision.

The real gap D1 created: equipment raises the camp to 4 slots (INITIAL_SLOTS 2 + MAX_EXTRA_SLOTS 2), but every look had 2-3 spots, and the overflow
grid put the 4th inside trainee at x 8.4 and the 4th claim-spot resident at z 4.8 (both outside the floor) and stood the 3rd/4th playmaker on the
2nd one's running line. Every training look and `ready` now has four listed spots. `tests/academyLayoutSlots.test.js` (5 tests): four residents
in one place use listed spots only, all on the floor, none inside the four equipment stations (real station boxes), no two bodies closer than
0.55 m along their running lines; 4 mutations beyond the old table (off the floor, two runners on one line, on a bay, old table) all caught.
Browser: `scripts/qa/training-equipment.mjs` now seeds real sessions (four in Post, four finished, four in Playmaking) with the full equipment set,
desktop + mobile, zh + en; the screenshots were looked at.

Tap zones (`FACILITY_ZONES`): two of the new rows first fell in another facility's zone (defense row z -0.4 in the shooting zone, dribble lines z 1.1/1.8 in the post zone), so tapping those residents would have opened the wrong camp; found by the existing `academyCamera` test, fixed by moving the zones, and the layout test now also checks every spot AND running line maps to its own facility.

Name tags: with four people in one camp the scene hides the lower-priority tag of any two that overlap on screen (`visibleLabels`), by design. I first
treated that as a bug and widened the lift to four tiers; it did not make the tags show and pushed a dorm tag off the top of the canvas, so it was reverted.

Next (D4): clicking a facility today only preselects the camp, moves the camera and says one line of real head counts (`areaLine`, B192). It does not
yet show who is using it, the camp, the time left, the expected gain, the equipment effect or the free slots.

## D4 slice 1: the facility detail panel (2026-12-15)

Tapping a facility (or a resident) on the 3D floor now opens a detail panel under the scene (`js/ui/academyFacility.js`, a pure `facilityDetail` + `facilityHtml` +
a countdown `tickFacility`). It is a VIEW of the real Training Camp: the running sessions of that camp (who, camp, attribute or move, duration, progress,
time left, the session's own XP and `previewGain`'s real rating gain), the **base-wide** slots ("2/2, shared by all four camps": the camp has `slotCount`
slots in total, never a capacity per camp), and the installed equipment with the effect it really has (none installed: it says so, no numbers).
The claim spot lists exactly the finished sessions; the dorm lists the idle residents (the base draws at most 8 people) with their season.
Buttons only call the Training Center's own `claim(id)` / `open({campId | playerId})`; the module imports no start/claim/cancel/save/gold function (test 10 pins it).
Not done (D4 slice 2): film room / recovery suite have no real task, so they only appear as the base-wide equipment line, they are not tappable yet.

Tests: `tests/academyFacility.test.js` (10; 4 mutations caught: camp filter, ready filter, base-wide slots, claim on running rows; a 5th, the unknown-equipment
filter, survived because `ownedEquipment` already does it, so my duplicate filter was deleted). Browser: `scripts/qa/academy-facility.mjs` (real mouse taps on the
3D floor, real panel clicks, double-click claim = one claim, schedule preselects camp / player; zh + en, desktop + mobile, all pass; screenshots looked at).
Found on the way: the 1 s countdown timer kept `node --test` alive for two older tests that open the view without disposing it (hung 7+ min); fixed with `unref`.
The "Free · can train" line under the panel is the page's older status line (`activityLine`), not the panel.

## D4 slice 2: the film room and the recovery suite are tappable (2026-12-21)

The two equipment rooms (`pace1` film room, `pace2` recovery suite; their props already stood at `STATION_SPOTS`) now have a camera view (`AREAS.film / recovery`),
a small tap zone each (before the wide shooting / dorm zones; not tour stops, nobody lives there) and a panel. They are equipment, not camps: the panel shows
installed (the catalog's own effect, "every camp in the base") or not installed (the catalog's real price and, for the suite, the missing prerequisite by name),
never a session, a slot count or an invented effect. The shop button only scrolls to the Training Center's own equipment section, where the purchase happens;
the open panel and the 3D props update through the existing `refresh()`.
Tests: `tests/academyEquipmentRooms.test.js` (8): zones pinned on the real prop positions (`STATION_SPOTS`, newly exported), no resident spot is stolen, views fit,
panels in every ownership state, an English-has-no-CJK guard over every facility x equipment state. 7 mutations caught (zone off the desk, dorm steals the zone,
zone swallows shooters, no prerequisite, owned item re-offered, full-width colon, full-width parentheses).
Real bugs found on the way (not by the first round of tests): (1) slice 1 had shipped English panels with full-width parentheses around installed equipment
(`Film room（Sessions 10% shorter）`): fixed, guarded by the new English test; (2) my shop button was `data-fac-equipment` with no value, so `dataset` was `""`,
falsy, and the click did nothing: only the real-browser run (scrollY never moved) caught it.
Browser: `scripts/qa/academy-facility.mjs` now taps the film desk and the recovery table spots on the 3D floor, buys the film room through the Training Center's
button (charged once, 600), and checks the panel, the suite's unlocked purchase and the camp panels' equipment line. zh + en, desktop + mobile, all pass.
