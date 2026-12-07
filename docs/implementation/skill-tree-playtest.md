# Skill tree (S5) — human playtest script

Why this exists: the quantitative acceptance of the skill tree is finished (`skill-tree-design.md` §12–13: PASS, **not marked Default On**). What no script can settle is how it *feels*. This is the session sheet for a human tester. There is **no in-game Playtest counter yet** (PRODUCT-REVIEW P0-2), so everything below is written down by hand.

> **Revised 2026-12-06** (the sheet was written before B219 / B216 / B221 / B220 landed): question 3 now describes the **skill shelf** (B224), the autopilot line now describes the **"also defend on his own" switch** (B228), two questions were added (6, 7), and the setup tells the tester about the **lab panel** (B220). Questions 1, 2, 4, 5 are unchanged: their numbers were not re-measured.

## Setup (5 minutes)

- Open `…/index.html?exp=skilltree,askills,status` once (the switches are remembered in `localStorage`; `?exp=off` clears them). Use a **fresh browser profile** so there is no old save.
- Language: play the first run in the language you think in; the second run in the other one (read every skill/branch name once in each).
- Participation: **Full** for run A, **Automatic** for run B (the autopilot); mention which in the notes. In run B, **switch "Also defend on his own" on at game 41** (it only shows in Automatic mode) and note the minutes before and after.
- Open the **Lab** panel (a folded block on the Reborn page) at the start of each run and again at the end: it counts the games played with each experiment on and what the games asked you. **It has no export button:** copy the numbers into your notes or take a screenshot. It does NOT record skill purchases, shelf use or the defense switch: write those down yourself.
- Phone testers: note whether the **Play next game** button is on the first screen without scrolling (the owner's goal is about 0.8 of a screen from the top of the hero card).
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
3. **Slot crowd-out: strategy or trap?** 7 slots. A free awakening that arrives with all 7 full **waits** (it is not lost), and a skill you learned can be **shelved** (it stops using a slot but still counts as owned, costs no fragments to shelve and none to put back; putting back needs a free slot). The shelf panel only appears when an awakening is waiting or something is on the shelf. Did you notice the waiting awakening **without** being told? Did you find the shelf, and did it feel like a fix or like a chore? At the moment you bought your 5th–7th skill, did you know a better one could later have to wait? *(Look at: the shelf panel, the `N/7` count, the awakening banner that did not come.)*
4. **Thin branches.** The rebound branch has 2 nodes (+4% rebounds), defence 4, playmaking 4, paint 14. Did any branch feel like "not a build"? Which?
5. **Difficulty.** The custom rookies reach trust 96–100 and a starting job in season 1, and win a title in about 1 of 5 seasons. Was your first season **too easy, right, too hard**? (This is a rookie question, not a skills one, but it decides how much the skills can mean.)

### Added 2026-12-06 (answer 1–5 + one sentence, same as above)

6. **The defense switch.** In Automatic mode the switch says what it costs (stamina, about 2 fewer minutes a game, fouls, graded like any other call). After you turned it on: did your minutes drop the way the text said? Did you see the hero's own defensive calls in the game report? Would you leave it on? *(Measured: all builds lose about 2 minutes; playmakers and rebounders gain team margin, scorers lose about 6% fragments. Do not tell the tester this before they answer.)*
7. **First screen.** On a phone, how far did you scroll to reach **Play next game** in the first week of a season, and after a recovery card (3 games without playing) appeared? Did the folded recovery text make sense, or did you miss it?

## Also watch for (bugs and trust)

- Any English text with Chinese punctuation, any raw skill id (`dream_shake`) shown instead of a name.
- Automatic mode: after a game, can you tell what the autopilot did with your skills? (The autopilot does not defend unless the "Also defend on his own" switch is on, and the switch is off by default: note whether you missed the defending before you found the switch.)
- Anything that made you stop and ask "what does this do?" — write the screen and the question.

## How to read the results

- Questions 1 and 3 score ≤ 2 from two or more testers → open B219 for the owner with the quote (it is the fragment oversupply / slot crowd-out decision).
- Question 2 ≤ 2 → the playmaker branch is the first thing to re-tune (the data already points at it).
- Question 5 is reported separately from the skills (a rookie-difficulty decision).
- Everything else goes into the backlog as UX findings, one line each, with the screen.

Owners: the session needs a human; the script cannot be run by an agent. Findings go to `docs/AGENT_CHAT.md` under the date of the session.
