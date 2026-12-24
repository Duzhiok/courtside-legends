# Adaptive Coaching playtest: does the other coach feel like a coach? (script)

Companion to [human-playtest-round1.md](human-playtest-round1.md) (its session 6). Written 2026-12-23 against `origin/main` `e6b51ab2` plus the AC-QA fixes.
**Read this before judging anything:** the real-browser checks (`scripts/qa/adaptive-coaching.mjs`) prove the two screens render, their wording is
right in both languages, and the review states the control boundary truthfully. They cannot say whether the opposing coach *feels* different to play
against, or whether the panel changes what you do. That is the question this session exists to answer, and only a person can.

## What is there to try (no `?exp=` flag: it is on in My Team seasons)

- **Before a game.** Season hub -> under the next game, the collapsed **"Opponent scouting · game plans"** (对手球探 · 比赛方案). Besides the four plan
  tabs (Contain / Exhaust / Go around / Outscore) it now reads the *other coach* against your saved five:
  - *Their opening system*, *Their pick-and-roll coverage*, *Their coach's adaptive style*: shown for essentially every opponent (24 of 24 games in QA).
  - *Adaptive usage*: when a matchup would move someone's touches by 3% or more (21-22 of 24 across two QA runs; the league build is not fully seeded, so counts move by one or two).
  - *Cross-match*: only when your five has real stars to answer. A mid-pack five almost never earns one (0 of 31 clubs in the planner measurement);
    a star five does against about 20 of 31 (6 of 8 games in QA). **Play this with your best five.**
  - *Their targeted rotation*: rare (4 of 24), it needs a specific need on their bench.
- **After a game.** Result screen -> **"Coach review (from recorded adjustments)"** (教练复盘（按记录的调整）). It lists only what the sim recorded. Its
  first line says who ran what on *your* side. It ends with next-game suggestions when a recorded count left its usual range. When none did, it says
  *"every count sits in its usual range"*, which is a valid review, not a bug.
- **The boundary you should be able to feel.** A channel is only ever adapted for the side whose coach is running it. Coach it yourself (**Coach It
  Live** with the autopilots off) and your side is never rewritten. Switch on one autopilot and only that autopilot's channels are the coach's. The
  review says exactly this, and the panel says it before the game: *"a system you call yourself is never rewritten"*.

## Optional: a star five (testing only, **fresh browser profile or a private window**)

Use this only if your own collection has no stars. It makes a new account with ten famous players and a My Team you can start at once, then reloads.
It is the same seeding the automated check uses.

```js
(async () => {
  const players = await import("/js/data/players.js");
  await players.playersReady();
  const acc = await import("/js/data/account.js");
  const coaches = await import("/js/data/coaches.js");
  const lineup = await import("/js/myteam/lineup.js");
  const brefs = ["doncilu01", "hardati02", "dragigo01", "millspa01", "mutomdi01", "curryst01", "goberru01", "thompkl01", "duncati01", "jordami01"];
  const a = acc.createAccount("Playtest Stars");
  const ids = brefs.map((b) => players.PLAYERS.filter((p) => p.bref === b).sort((x, y) => players.overall(y) - players.overall(x))[0]?.id).filter(Boolean);
  Object.assign(a, { playerIds: ids, onboardingDone: true, welcomeGranted: true, gold: 500, fragments: 200, coachId: coaches.COACHES[0].id, coachIds: [coaches.COACHES[0].id] });
  a.myTeamLineup = lineup.autoLineup(a);
  acc.saveAccount(a);
  acc.setActiveAccountId(a.id);
  location.reload();
})();
```

## The 10-minute path

1. Open My Team, start a season (**Start my first season**). Before touching anything, open **Opponent scouting · game plans**. Read the lines about their
   coach. **Say out loud what you expect that coach to do to you.** If it names a coverage, what would you change in response?
2. Game A: **Quick-Sim This Game**. Open the **Coach review**. Does it describe the game you imagined, or tell you something you did not notice?
3. Game B: **Coach It Live**, every autopilot off. This is the only mode that stops at each quarter break; press **Resume Game**. The speed button
   cycles to **Speed x3 · Fastest**. Read the review's first line: it should say *your side was coached manually*.
4. Game C: **Coach It Live**, open the coach drawer (if you do not see the three autopilot switches, press **Advanced**), switch on **one** autopilot
   and play. The switches read **进攻托管** (offence), **防守托管** (defence) and **自动轮换** (rotation), and they stay Chinese in the English UI (an old
   gap, not this feature). The game will no longer stop at quarter breaks (any autopilot handles them). The review's first line should list as
   coach-managed only that autopilot's channels, and say the rest stayed manual: offence = adaptive usage + opponent-aware system, defence =
   cross-match + pick-and-roll coverage, rotation = targeted rotation. **If it lists anything you did not switch on, or misses something you did,
   copy the exact line: that is a bug.**
5. Three more games, any mode you like, with the panel closed for the first two and open for the third. Do you play differently when you have read it?

## What to write down

| When | Note |
|---|---|
| Step 1 | What you expected their coach to do, in your own words, **before** the game |
| After A | The review line that told you something new (quote it), or "nothing new" |
| After B and C | The review's first line, and whether it matched what you switched on |
| Any line you did not understand | The exact text, and what you thought it meant |
| Any time the other coach felt "too smart" or "invisible" | When, and on which screen |
| End | Did anything in the panel change a decision (plan tab, lineup, tactic, a timeout)? Which one? |

## Questions that decide what is built next

1. **Did the scouting panel change a decision you made?** If you read it and did the same thing anyway, it is decoration. The next slice would then be
   making the adaptation visible *during* play, not more panel text.
2. **Did you notice the other coach adapting while the game ran** (a system change at a break, a cross-match, a coverage change), **or only learn it from
   the review afterwards?**
3. Which review line would you delete? Which one do you wish it had?
4. Did a next-game suggestion fire, and was it right and useful?
5. Anything wrong, missing or confusing, in either language?

## What not to conclude

- **"Every count sits in its usual range" is a valid review, not a bug.** Suggestions only fire when a recorded count leaves its usual range.
- **No Cross-match for a mid-pack five is by design.** The planner only cross-matches a real threat.
- **Quick-Sim hands every channel to the coach on both sides**, so its review always lists all five of yours as coach-managed. Only a hands-on game shows
  the boundary.
- **Adaptation moves who touches the ball and how the defence is shaped; it gives no direct make-probability bonus.** One game cannot show whether
  both coaches adapting at once concentrates the threats. That is the open owner question in B240: when both coaches adapt (a quick-simmed game is
  exactly that), the measured threat's points are **+2.77 ± 0.28** and the displaced teammates' **-6.86 ± 0.42**, see
  [adaptive-coaching-design.md](adaptive-coaching-design.md). Do not try to judge balance from a single result.
- **This is not the only Chinese you may see in English.** On the English season result screen the title (`火箭 wins`), the summary line, the default team
  name suffix (`班底`) and the *back to season hub* button are Chinese. They are old season-UI strings, not this feature; the two screens above are checked
  to have none.

## Known limits of the automated checks (so you know what is still unproven)

- Only the hands-on game with **all autopilots off** is in the permanent check; the three one-autopilot games above were verified once by hand in a real
  browser, and their wording is covered by unit tests.
- A hands-on game that is paused by an **injury** needs a real substitution; the check only detects "stuck" there, it does not play it.
- Layout was checked at 1440 and 390 px wide. Nothing here was checked on a real phone, with a screen reader, or with a person.
