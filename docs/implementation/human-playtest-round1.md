# Human playtest, round 1: everything except Reborn (script)

The Reborn skill tree already has its script: [skill-tree-playtest.md](skill-tree-playtest.md). This one covers the rest
(Gold Ladder, My Team and the Training Center, Academy, a manual match, the new game-memory highlights). It exists because
the project has thousands of automated checks and **no recorded human feedback**. Automation proves the rules run; it
cannot say whether a choice is fun, a pace is satisfying, or a screen is understood. Do not count a browser script as a tester.

Written 2026-12-15 against `origin/main` `3c393284`. Menu names below are the ones in `index.html` today; if one has moved, write
down what you actually saw instead of guessing.

## Setup (5 minutes)

- Use a **fresh browser profile** (no old save, no remembered `?exp=` switches) so one tester's run cannot overwrite another.
- Experiments are remembered in `localStorage`; `?exp=off` clears them. Turn on only what a session names. Real names live in
  `js/core/experiments.js`; an unknown name does nothing, so a typo cannot switch anything on.
- Play on **a phone and a desktop** at least once each; two sessions on a phone is fine.
- Only Reborn has a **Copy record** button. For these modes you write notes by hand. Do it at the checkpoints below, and send
  the notes unedited.

## Sessions (about 30-45 minutes each; split them across people)

| # | Mode | Flags | Do this |
|---|---|---|---|
| 1 | **Gold Ladder** (金币晋级赛) | none | One whole run, from the first market to being out or champion. Buy at least one coach and one skill. Use a premium refresh once if you can afford one. |
| 2 | **My Team** + **Training Center** (训练中心) | none | Build a squad of at least 8 players (the season unlocks at 8; use the first-run offer, pulls, or whatever the game gives you, and write down which), start a training session, play or sim 10 season games, claim the training. |
| 3 | **Academy** | `?exp=academy` | In the Training Center, find the 3D base. Schedule a player, tap a facility, press the tour button, leave, come back, claim. Then the **partner drill**, which has its own script and a fast-forward tool: [academy-playtest.md](academy-playtest.md). |
| 4 | **A manual match** | `?exp=surge`, then again with `?exp=teamskills` | Play one full game by hand: tactics, subs, timeouts, and the takeover panel when it appears. Then play one with the autopilot. |
| 5 | **Game memory** (highlights) | none | After sessions 1 and 2, open the "last five games" panels (below) and a player's detail page. |
| 6 | **Adaptive coaching** (the other coach) | none | In a My Team season, read the scouting panel before a game and the **Coach review** after it: one quick-sim game, one hands-on game with every autopilot off, one with a single autopilot on. Has its own script and an optional star-five tool: [adaptive-coaching-playtest.md](adaptive-coaching-playtest.md). |
| 7 | **Contracts** (a contract running out; Career GM) | `?exp=contracts`, a NEW career | Pick a 2014 club and let it lose, and a 1990s club for contrast; read the Contracts panel on the development page. Has its own script: [contracts-playtest.md](contracts-playtest.md). |

Where the highlight panels are: My Team clubhouse ("Roster's last five games"), the Gold Ladder roster ("Roster's last five games"),
and the player detail page ("Last five games", labelled by mode). Hosted League results show up in the player detail page too.
Three things to know before you judge them:

- **Reborn has its own two panels** (this round skips Reborn, but if you are in it anyway): on the hero's home, **"Last five games · NW NL"** after the first game, and **"Teammates' last five games"** below it (one drawer per man of the latest game). Same line format as the others.
- **Hosted League cannot be hurried.** It settles on the real calendar, so its rows only appear after real days of play; judge it on the player detail page when it happens, do not wait for it in this session. (The browser checks for it use injected rows, see AGENT_CHAT, 2026-12-24 third batch.)
- **The "story" lines are rare on purpose.** A fourth-quarter burst is 10+ points in Q4 alone, about 1.6% of players who played (measured on 80 seeded 2016 games, `scripts/measure/highlight-q4.mjs`), so a few games without one is normal. Ordinary lines ("Steady night", "Did not play") are the intended honest default, not a bug.

## What to write down

| when | note |
|---|---|
| First 2 minutes in a mode | What did you think you were supposed to do? Did you need help? (yes / partly / no, and what you tried first) |
| Every time you hesitate | The screen and the question in your head ("what does this do?") |
| Every refused action | The exact message, and whether you knew what to do next |
| Session 1, each market | How many gold did you have, what did you want, could you get it? |
| Session 2, after claiming training | What did it add? Was that worth the gold and the wait? Did you notice the cap? |
| Session 3, after the tour | Could you tell who is doing what, and how long is left, without help? |
| Session 4, each takeover/signature moment | Did it feel like taking over the game, or like pressing a button? One line. |
| Session 5 | Did the highlights read as true to what you saw? Anything invented? |
| End of each session | Would you play it again tomorrow? (y/n, one line why) |

## Questions (1 = not at all, 5 = very much; give one concrete example)

1. **Gold Ladder: choices (1-5).** Did what you bought change how the team played, or just the OVR number? When did you run out of things worth buying?
2. **Gold Ladder: the premium refresh.** Was the price clear before you paid? Did you get what you expected? Did you feel you were paying for a guarantee or for a lottery?
3. **Players feel different (1-5).** Name two players you used. Could you tell them apart in play, beyond their stats?
4. **Chemistry.** Did the displayed chemistry match how the lineup felt? Was one lineup obviously better, and did the number say so?
5. **Training Center: pace (1-5).** Was waiting for a session fine, boring, or a reason to quit? Did the gold price feel fair for what you got?
6. **Academy (1-5).** Would you open it every day? What is the one thing you wanted to do there and could not?
7. **Coach style.** Did two coaches play differently? Where in the game or the report did you notice it? (Say "not noticed" if not.)
8. **Takeover / signature.** Did you know when you could use it, and what it would do? Did it change the game's result or just the box score?
9. **Highlights.** Did the last-five rows tell you something you did not already know? Were any of them dull, wrong, or too long?
10. **First screen on a phone.** How far did you scroll to reach the main button in each mode?

## Also watch for (bugs and trust)

- English text with Chinese punctuation, a raw id (`dream_shake`) shown instead of a name, `undefined` or `NaN` anywhere.
- A button you could not tap on a phone (about 44 px is the target), text cut off, a table you must scroll sideways to read.
- A save that did not come back after a refresh, or an "unsaved" notice. Note exactly what you did before it.
- A number that looks invented (a highlight describing something that did not happen, a total that does not add up).

## How to read the results

- Send **session / mode / language / device / what you played**, your answers with examples, and the raw notes. Mark what you did
  not reach as **not encountered**; do not guess.
- Keep what you **saw** apart from what you **think should change**. Both are useful; they are not the same.
- Feedback is evidence for review, not an automatic trigger. Prices and the calibrated economy are frozen until a human round
  like this one; a "too expensive" note starts a conversation, it does not change a constant.
- Write verified findings and decisions in `docs/AGENT_CHAT.md` under the session date. Automation is not player feedback.

## Known gaps in the tooling (a suggestion, not built)

- There is no **Copy record** button outside Reborn, so Gold Ladder, My Team and Academy depend on hand notes. The Reborn record
  (`js/reborn/playtestRecord.js`) is the pattern to copy if the owner wants one; it deliberately leaves out the account id, any
  token and the save itself, and a second tool should keep that.
- The game has no build number (B232 says so), so the commit you tested is whatever you tell us. Write down the date and, if you can, the page's `app.js?v=` token.
