# Skill tree (S5) — human playtest script

Why this exists: the quantitative acceptance of the skill tree is finished (`skill-tree-design.md` §12–13: PASS, **not marked Default On**). What no script can settle is how it *feels*. This is the session sheet for a human tester. There is **no in-game Playtest counter yet** (PRODUCT-REVIEW P0-2), so everything below is written down by hand.

## Setup (5 minutes)

- Open `…/index.html?exp=skilltree,askills,status` once (the switches are remembered in `localStorage`; `?exp=off` clears them). Use a **fresh browser profile** so there is no old save.
- Language: play the first run in the language you think in; the second run in the other one (read every skill/branch name once in each).
- Participation: **Full** for run A, **Automatic** for run B (the autopilot); mention which in the notes.
- Three careers, **one season each (82 games + playoffs)**, custom rookie, different archetype: **A scorer**, **B playmaker**, **C defender**. Spend fragments the way you would if nobody was watching; do not read the design doc first.

## Per run: what to write down

| when | note |
|---|---|
| Right after creating the hero | Did you understand what the tree is for **without** help? (yes / partly / no, and what you tried first) |
| First time you open the tree | How many seconds until you chose a node? Which one, and why? |
| After game 10, 30, 60, 82 | Fragments in the purse; skills owned; which skills you *bought* and which *awakened by themselves* |
| Every time a purchase is refused | The exact message, and whether you knew what to do next |
| Any game where a skill clearly mattered | One line: what happened, did the game *tell* you it was the skill? |
| End of the season | Would you play a second season with this hero? (y/n, one line why) |

## The five questions (the reason for the session)

Answer each with a **number 1–5** (1 = no, 5 = yes) and one sentence.

1. **Too easy to fill?** The measurements say a spender owns 7 skills after season 1 and ends the season with 100+ unused fragments. Did the tree feel like a progression, or like a shop you emptied in a week? *(Look at: the fragment purse at game 30; whether you ever had nothing to buy.)*
2. **Playmaker payoff.** The playmaker's skills raise his assists 12% but his win rate does not rise (−1.5 to −2.2 pp). In run B, did the skills feel worth it? Did you notice any game where they *helped the team*? *(Only counts in the playmaker run.)*
3. **Slot crowd-out: strategy or trap?** 7 slots, free awakenings are refused when full, skills cannot be given back. At the moment you bought your 5th–7th skill, did you know that a better skill could later be refused? If it happened to you, how did it feel? *(Look at: the `slots-full` note and any awakening banner that did not come.)*
4. **Thin branches.** The rebound branch has 2 nodes (+4% rebounds), defence 4, playmaking 4, paint 14. Did any branch feel like "not a build"? Which?
5. **Difficulty.** The custom rookies reach trust 96–100 and a starting job in season 1, and win a title in about 1 of 5 seasons. Was your first season **too easy, right, too hard**? (This is a rookie question, not a skills one, but it decides how much the skills can mean.)

## Also watch for (bugs and trust)

- Any English text with Chinese punctuation, any raw skill id (`dream_shake`) shown instead of a name.
- Automatic mode: after a game, can you tell what the autopilot did with your skills? (The autopilot never defends unless B216 is switched on: note whether you missed it.)
- Anything that made you stop and ask "what does this do?" — write the screen and the question.

## How to read the results

- Questions 1 and 3 score ≤ 2 from two or more testers → open B219 for the owner with the quote (it is the fragment oversupply / slot crowd-out decision).
- Question 2 ≤ 2 → the playmaker branch is the first thing to re-tune (the data already points at it).
- Question 5 is reported separately from the skills (a rookie-difficulty decision).
- Everything else goes into the backlog as UX findings, one line each, with the screen.

Owners: the session needs a human; the script cannot be run by an agent. Findings go to `docs/AGENT_CHAT.md` under the date of the session.
