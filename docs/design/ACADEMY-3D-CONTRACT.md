# Academy 3D — render contract (AC1, Wibey → Code Puppy)

> Page integration (events, data, owners): **ACADEMY-AC1-INTEGRATION.md**.

The 3D rooms only **draw** what the Academy logic says. They never settle training, never advance time, never write the account.

## Mount

```js
import { mountAcademy3D } from "./js/engine/academy3d/academyScene.js";
const room = await mountAcademy3D(hostEl, { residents, lang: () => getLang(), onSelect: (r) => openPlayer(r), onFacility: (area) => openFacility(area), onDue: () => refresh() });
// null = no WebGL / load failure -> keep a 2D view
room.update(residents);   // call whenever residency / activity changes (start, claim, cancel, move-in, move-out)
room.focus("shooting");   // facility close-up on the same view: dorm | shooting | playmaking | defense | inside | ready | overview
room.tour({ onStep });    // 一键巡视: overview -> occupied areas -> overview; any tap stops it
room.dispose();           // when the screen is left (frees the GPU; nothing runs offline)
```

`mountAcademy3D(host, { focus: "dorm" })` starts on a close-up. Areas: `academyCamera.js`. Mockup triage: ACADEMY-HUB-MOCKUP-TRIAGE.md.

`hostEl` needs a height (the scene fills it). Players are the GLB figures, scaled from each card's real height / weight.
The loop stops drawing while the tab is hidden or the host is scrolled out of view, and resumes on its own; phones (host < 600 px wide) render at ≤ 1.5× pixel ratio.

## Resident (input, one per card in the base)

| field | type | notes |
|---|---|---|
| `cardId` | string | the card instance (training, skills, residency live on the card) |
| `personId` | string | `card.bref`; the base shows one card per person |
| `name` | string | shown as the label (surname when long) |
| `heightCm`, `weightKg`, `pos` | number / string | figure build; from the card |
| `activity` | `"idle" \| "train" \| "ready"` (AC1); `"sleep" \| "rest" \| "free"` later | `idle` = no session; `ready` = finished, unclaimed |
| `camp` | `"shooting" \| "playmaking" \| "defense" \| "inside"` | only for `train` / `ready` (= Training Camp `campId`) |
| `endsAt` | ms epoch | for `train`: the label shows the real time left |

How each is drawn (`ACTIVITY_LOOK` in `academyActivities.js`): idle = on the sofa, then standing about the rug · sleep = tucked into a bed, head on the pillow · rest = sitting on the sofa · free = walking a loop on the dorm rug · shooting = jump shots at the hoop · playmaking = dribbling along the cones · defense = defensive slides on the mat · inside = power drill at the post pad · ready = celebrating (a real event: the session is done). Overlapping labels: the more important one shows (ready > train > idle / free > rest > sleep); everyone stays clickable.

## Adapter

`residentsFromAccount(account, now)`: Training Camp sessions (`train` / `ready`, real camp + end time + `sessionId`) + every other owned
card as `idle` (starters first), max 8, one per person. `academyCounts(account, now)`: header numbers. Replace / extend when
residency (AC2) lands; the scene does not care where residents come from.

## Not done here (logic side)

Residency / capacity, sleep / free scheduling, buying and placing equipment, claiming. The scene has fixed spots per activity (`SPOTS`), so equipment placement in 3D is a later step (AC2) once the room layout data exists.

QA: `node scripts/qa/academy-3d.mjs <out> <baseUrl>` (real account, real `startTraining` sessions, desktop + mobile).
