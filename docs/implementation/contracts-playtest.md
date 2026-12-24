# Contracts playtest: does a contract running out feel like a decision? (script)

Companion to [human-playtest-round1.md](human-playtest-round1.md) (its session 7). B278 / Career GM 2.0 GM4-S1, behind `?exp=contracts`.
Written 2026-12-24 from the code (`js/career/contracts.js`, `js/ui/contractsHtml.js`), the B278 board notes and the era measurement
(`scripts/measure/contracts-leavers-by-era.mjs`). **No person has played this yet.** On 2026-12-24 I walked the steps below once with a throw-away browser script (real clicks, English, desktop, two clubs: a 2014
Grizzlies and a 1996 club; the script was not kept). That proves the path and the panel's place work; it says nothing about whether the panel is worth reading.
`scripts/qa/gm4-contracts-wizard.mjs` only proves the switch reaches the saved season.

## What it is, in one paragraph

Players on **your** club now have a contract with years on it. In the season a man's contract ends, the **Contracts** panel (development page, right under
the locker-room card) tells you his answer *before* the season ends: will he re-sign, what will it cost, and why. Men who will not re-sign leave for the
free-agent pool when the season ends. CPU clubs renew everyone as before. Nothing here changes an attribute or the game itself: it moves who is on the
roster and what he costs.

## Setup (2 minutes)

1. Open the game with **`?exp=contracts`** on the address. The switch is read **once, when a career is created**; an old career, or a new one made
   without the switch, never shows contracts (that is on purpose).
2. Start a **new** career: **Legend Career** tab (传奇生涯) -> pick a year in the drop-down (50 years; 2014 is there) -> interview -> take the job. The Franchise entry works too.
   **Then answer two more screens before the season opens**: a foresight decision, then two key events (in my walk: a 3-choice "The Owner Wants a Direction", then a
   2-choice one), each with a *Lock it in* button. Only then does **Enter Season Hub** appear. Do not read the missing button as a bug.
   (The *"Contract yr 1/5"* chip at the top is **your own coach contract**, not a player's. The panel below is about the players.)
3. Simulate weeks until you have played at least **20 team games** (6 weeks was 30 games in my walk): before that the panel says *"The season is young"* and gives no verdict (record and minutes are noise early).
4. Open the **development** tab. The **Contracts** panel is right under the locker-room card.
5. **It can be empty.** In my 1996 walk nobody on the club had a contract ending that season, and the panel just said *"Nobody's contract ends this season"* (about 1.6-1.7 men expire per club on average, so zero happens). Not a bug: start another career, or play on to the next season.

## Which year to pick (this matters)

The measurement below says walking out is **almost dormant in older eras**, so a 1990s career will mostly show you price tags, not departures.

| Era | Expiring men who would leave (worst case: you made no promises) | Team-seasons that lose at least one | Teams under .450 that lose at least one |
|---|---|---|---|
| 1996 | 2.7% | 4.3% | 10.4% (48 team-seasons) |
| 2004 | 2.6% | 3.4% | 9.1% (44) |
| **2014** | **10.3%** | **12.5%** | **30.6% (49)** |

Roughly 1.6-1.7 of your men expire per season. So: to *feel* a departure, **take a 2014 club, let it lose** (under .450), and look for a **title-minded**
man. In 1996 the visible effect is the price tag: 71 of 186 expiring men carried one (money-minded asks about 15% more, loyal takes about 10% less).
Do both runs if you have the time; the contrast is the question.

## What to look at

For reference, what the 2014 walk showed (an 18-12 club after 30 games): one man expiring, a 36-year-old Dirk Nowitzki, OVR 88, now 432, verdict *Willing to re-sign*,
expected new deal about 520 for 1 year. That club was winning, so no one had a reason to leave; you need a losing club to see a "no".

- **The verdict line per man**, one of: *Willing to re-sign*, *Willing to re-sign, asking about N% more (money-minded)*, *... about N% off (loyal)*,
  *Will not re-sign: he leaves for free agency when the season ends*, *Too early to tell*.
- **The reason and the remedy under a "no".** There are three reasons the rules know: a promise you **broke** to him, a **title-minded man on a club under
  .450**, a **young man who wants to grow and is not getting minutes**. Each comes with "What you can do" (keep a later promise to him; lift the team back
  to .450 or keep a reinforcement promise; play him more or keep a playing-time promise). Do the remedy, then re-read the panel: does his answer change?
- **The expected new deal** ("about X for N years", estimated on this year's play; priced after the season, when he is a year older).
- **After the season:** "Last offseason's deals" lists who re-signed (with the tag) and who left, with the price he would have asked. A man who left is in
  the free-agent pool **for that season only**; the next offseason the pool is rebuilt and he is gone (a known limit).
- **A man you trade for** arrives with a real contract that can expire on you.

## What the tooling cannot tell you (please answer these)

1. **Was the "no" fair?** When someone said he would leave, did the reason match what you had done to him? Could you point to the cause?
2. **Could you fix it?** Did the remedy line tell you something you could do, and did doing it change his answer?
3. **Did it change a choice?** Did you play someone more, make or keep a promise, or trade differently *because* of the panel? (If nothing changed,
   say so: that is the most useful answer.)
4. **Price tags:** did "asking N% more" / "N% off" mean anything, or is it noise on a number you do not look at?
5. **Too quiet or too loud?** In an old era, were departures missing? In 2014, were they too many for a losing club? (The thresholds are .450, +15%, -10%.
   They are a gameplay trade-off and were deliberately not tuned.)

## Known limits (so you do not report them as bugs)

- **The "not getting minutes" reason has never fired** in 360 team-seasons of measurement; only unit tests cover it. If you see it, that is news.
- **The "broke a promise" path is 0 in the measurement by definition** (no promises were made). It is only checked in unit tests and one injected fact in the
  browser.
- Thresholds are **not calibrated to feel**, only measured. The roster-minimum fallback (a man who would walk but the roster cannot spare stays, at +15%)
  fired 4 times, all in 2014.
- I found no negotiation screen in the code or the board notes: this slice only answers *does he stay, and at what price*. If you find a button to
  haggle or re-sign by hand, tell me; I did not look for one beyond the panel.
- The **"will not re-sign" card is already checked in a real browser** (`scripts/qa/gm4-contracts.mjs`, English and Chinese, desktop 1440 and phone 390; re-run 2026-12-24: 52 and 50 checks passed): it shows the real record as the reason, no price, the "What you can do" line, readable contrast, no overflow, and after the offseason the man is in the free-agent pool and off your roster. **The catch:** that man is *injected* as a title-minded player on an 8-22 club, so it proves the display and the settlement, not that you will meet such a man by playing. 320px is not covered.
- Old careers and careers without the switch are unchanged, by a fixed-seed test.

## Write down

Era and club record when you looked; the verdict lines you saw (copy them); each "no" with its reason; whether you did the remedy and what changed;
one line: *would you want this on by default?*
