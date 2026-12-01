# Academy hub mockup ("LAKERS ELITE CAMP / COURTSIDE ACADEMY") — triage (2026-12-01, Wibey)

Source: a phone mockup the user pasted on 2026-12-01 (kept local only, `.rvqa/out/academy-hub-mockup.png`: AI art with real
player names, so it does not go into the repo). Governing rules: ACADEMY-PHASE0-AUDIT.md §3 (12-01 ruling) — the UI shows
only data the game really computes; unbuilt mechanics never enter the product; furniture is cosmetic in v1; life states affect
training only; no offline simulation.

## Real today (can be shown as drawn)

| mockup | real source |
|---|---|
| gold `142,500 G` | `account.gold` |
| player name, position, OVR (`SG · 97`) | card `name` / `pos` / `overall(card)` |
| a player in a camp with time left (`剩余 1h 42m`) | Training Camp session: `campId`, `completesAt` (`sessionStatus`, `sessionProgress`) |
| "what this session will add" | `previewGain(account, playerId, attr, earned)` — a total for the session, **not** a per-hour rate |
| finished session waiting | `sessionStatus === "ready"` → claim through `claimTraining` |
| "离线运行中" | true only in the sense that session timers are timestamps and finish while away; nothing else runs offline |

## Not real — must not be shown until the logic exists (Code Puppy decides if/when)

- Base level `LV.4`, base XP `4,250 / 6,000`, "基地升级进度", "升级设施器材" — no base progression exists.
- Capacity `8/12`, "入住球员 5/12", room numbers ("201室") — residency is AC1 logic, not built.
- `训练倍率 +18%`, `体力恢复 +25%`, `专注触发 14%` — equipment / life effects; v1 rule: furniture cosmetic, equipment may only speed
  training inside the budget caps (D1), and nothing may bypass `bankXp` / budgets / caps.
- Stamina / mood / focus / load (`体力 84%`, `心情 92`, `负荷 74/100`, `中度疲劳`, `+12 体力/小时`) — no life-state model.
- `+45 三分熟练/h` — no per-hour proficiency; the real number is the session's `previewGain`.
- Assistant coach + chemistry (`J. Vance (新秀) 默契 +8`) — no such link to Training Camp.
- Strength room, cryo pod, tactics room / film session — facilities that do not exist; only the four camps do
  (shooting, playmaking, defense, inside).
- `24h 日程模板` — no schedule model (sleep / free time are not recorded anywhere yet).
- Jersey numbers `24 / 30 / 34` — blocked on a real number source (BACKLOG B56).
- Bottom nav 基地 / 球员 / 日程 / 设施 — conflicts with the user's earlier decision to keep the current 5-tab nav.

## The 3D part (Wibey) — done

The mockup's "设施实景交互" cards are room close-ups, and "一键巡视" is a walk through them. Both are now camera moves on the
**one** Academy 3D view (a second WebGL scene per card would not hold on phones):

```js
room.focus("dorm" | "shooting" | "playmaking" | "defense" | "inside" | "ready" | "overview");
room.tour({ dwellMs, onStep(area), onEnd });   // overview -> only the areas someone is in -> overview; a tap stops it
room.area; room.touring; room.stopTour();
```

Areas and framing: `js/engine/academy3d/academyCamera.js` (`AREAS`, `areaOf`, `viewFor`, `tourStops`). Labels stay readable in a
small card (26–44 px). Only the four real camps + dorm + "ready" have a close-up; no strength / cryo / tactics rooms are drawn.

How a page could use it (owner: Code Puppy / UI Agent): one 3D view at the top; tapping a facility card calls `room.focus(area)`
and scrolls the view into sight; the card text comes from the real sources in the first table.
