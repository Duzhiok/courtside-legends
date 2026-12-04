# Academy AC1 — page ↔ 3D integration interface (Wibey → Code Puppy / UI Agent, 2026-12-01)

Scope approved by the user 2026-12-01: AC1 is the playable slice — enter the base, pick a player, schedule training, leave,
come back, claim. Keep the current 5-tab nav. Reuse Training Camp (`js/data/trainingCamp.js`), `bankXp`, skills, gold, account
storage, growth caps. No second training / growth / economy system. All numbers on the page come from real data.

Owners: **Code Puppy** — Academy page module, entry, actions (start / claim / cancel through the existing Training Camp
functions), refresh. **UI Agent** — page layout, header, facility / player cards, styling. **Wibey** — the 3D component
(`js/engine/academy3d/`), its fixes, camera, interaction.

## 1. One 3D instance per page

```js
import { mountAcademy3D } from "../engine/academy3d/academyScene.js";
import { residentsFromAccount, academyCounts } from "../engine/academy3d/academyActivities.js";

const room = await mountAcademy3D(hostEl, {
  residents: residentsFromAccount(getAccount()),
  lang: () => getLang(),                     // labels follow a language switch on their own
  onSelect: (r) => openPlayer(r),            // tap a player
  onFacility: (area) => openFacility(area),  // tap a facility (floor / props) with nobody under the finger
  onDue: () => refresh(),                    // a session reached its end time while the page is open
});
// null -> no WebGL / load failure: keep the 2D lists, the page still works.
```

- Mount once when the page opens; `room.dispose()` when it closes (My Home does it with a MutationObserver on `.active`;
  `js/ui/myHome/myHomeScreen.js` `startCourt` / `stopCourt` is the pattern).
- Facility cards and the 一键巡视 button drive the **same** instance: `room.focus(area)`, `room.tour({ onStep })`. Never mount a
  second scene per card. A tap on the view stops a tour.
- The component draws while visible only (hidden tab / scrolled away = no frames) and caps pixel ratio on phones.

## 2. Data in (real only)

`residentsFromAccount(account, now, { max = 8 })` — read-only, from what exists today:

| state | source | drawn as |
|---|---|---|
| `train` | a Training Camp session not yet at `completesAt` (`campId`, `completesAt`, `sessionId`) | the camp drill, label "投篮训练 · 剩 h:mm" |
| `ready` | a session past `completesAt`, not claimed | celebrating at the claim spot, "训练完成 · 待领取" |
| `idle` | an owned card with no session | on the sofa / standing in the dorm, "空闲 · 可安排训练" |

Order: training, ready, My Team starters, rest of the roster, other owned cards; one card per person (`bref`); at most 8 drawn
(the page lists everyone in 2D). Nobody is shown sleeping / resting: no life state is recorded yet (AC5).

`academyCounts(account, now)` → `{ training, ready, idle, slots, freeSlots }` — the header numbers (训练中 / 待领取 / 可安排) and the
real slot count (`slotCount()`; an unclaimed session still holds its slot, as in `startBlocker`).

Call `room.update(residentsFromAccount(getAccount()))` after: page open, `startTraining`, `claimTraining`, `cancelTraining`, `onDue`,
and an account switch (re-open). The scene never polls the account.

## 3. Events out

| event | payload | the page should |
|---|---|---|
| `onSelect(r)` | resident: `cardId`, `personId`, `name`, `activity`, `camp?`, `sessionId?`, `endsAt?` | open the player panel for `cardId`: `ready` → claim (`claimTraining(account, r.sessionId)`), `train` → progress / cancel, `idle` → schedule |
| `onFacility(area)` | `"shooting" \| "playmaking" \| "defense" \| "inside"` | open Training Camp with that `campId` preselected |
| | `"dorm"` | open the idle players list (who can be scheduled) |
| | `"ready"` | open the claim list |
| `onDue(r)` | the resident whose session just ended | re-read the account and `room.update(...)` (it becomes `ready`) |

Tap zones: `FACILITY_ZONES` / `facilityAt(x, z)` in `academyCamera.js`. Only facilities that exist are tappable.

**Needed from the page side (not done by Wibey — `trainingView.js` is not the 3D lane):** `createTrainingScreen().open()` takes no
arguments today. Opening it from the base needs an optional preselect, e.g. `open({ playerId, campId })`, which sets `sel` before
`paintAll()`; without arguments it behaves as now.

## 4. What the 3D component never does

Settle training, pay or charge gold, grant growth / skills, write the account, advance time, simulate offline. On return the page
passes the current residents and the scene shows them.

## 5. Not in AC1 (kept for later, not cancelled)

Base level / XP, facility upgrades and multipliers, room capacity, residency and room assignment (AC2), mood / load / fatigue
(AC5), 24 h schedules (AC3), assistant-coach chemistry (AC6), gym / recovery / tactics / mentor rooms (drawn only when their
mechanic exists), a new nav bar.

## 6. Check (for Muse)

`node scripts/qa/academy-3d.mjs <out> <baseUrl>` covers the component on a real account (real sessions, idle / train / ready, pick,
facility taps, onDue, focus, tour, dispose; desktop + mobile). The full loop (enter → schedule → leave → return → claim) is the
page's acceptance once it exists.

## 7. AC1b: look around (2026-12-04)

Wibey's scene already had `focus(area)` and `tour()`; the page never used them. Now: a facility tap still does the Training Center's one action (preselect the camp) AND brings the camera to that area, with one sentence from the REAL residents (`areaLine`: "Shooting camp: 2 training now", "Dorm: 1 resting. Tap one to schedule", "Nothing to claim"). Two buttons under the view: **Tour the base** (it is also its own stop: pressed while touring it ends the tour and returns) and **Back to overview** (shown only once the camera has left it). A tour only looks: it never calls the Training Center.

One thing the first browser pass got wrong and a screenshot caught: the facility tap also scrolled the page to the form (the AC1 behaviour), which on a phone pushed the 3D view completely off screen (0% visible; 41% on desktop) - the zoom was real in the DOM and invisible to the user. When the scene can zoom, the zoom is now the feedback and the page stays put; with no 3D (no WebGL) the old scroll stays. The QA now measures how much of the view is on screen after the tap, and was shown to fail on the old behaviour.

Not done, and not mine: the close-ups carry no in-scene sign of which area they show (the status line says it) and the defense framing sits low in the frame (`AREAS.defense` in `academyCamera.js`, Wibey's lane). A training-progress popover per resident is not built: the status line after a resident tap already says what he is doing and the time left.

