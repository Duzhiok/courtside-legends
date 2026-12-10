# Skill tree (S5) — human playtest script

The skill tree passed its quantitative checks ([design §12–13](skill-tree-design.md)), but is **not Default On**. This session tests whether progression and on-court choices feel worthwhile to a human. The Lab records what happened; it cannot tell us what you noticed or why you made a choice.

## Setup (5 minutes)

- Open `…/index.html?exp=skilltree,askills,status` once (the switches are remembered in `localStorage`; `?exp=off` clears them). Use a **fresh browser profile** so there is no old save.
- Pick a custom rookie and record your run: **A scorer / Full**, **B playmaker / Automatic**, or **C defender / Full**. Use separate browser profiles for parallel careers so no run overwrites another. Start in the language you think in; note the language and whether you're on phone or desktop.
- First checkpoint: **10 regular-season games**. Send the first impressions even if you can't finish a season. Full acceptance still needs all three run types, **one season each (regular season + any playoffs)**; testers can split the runs. Spend fragments as you naturally would and skip the design numbers until after you answer the questions.
- In run B, start with **Also defend on his own** off. Switch it on **before game 41** (Automatic mode only). Copy a record immediately before the switch, and note the minutes and a specific defensive call from the games you observed after it. This is feedback about what you noticed, not a controlled comparison.
- Open the folded **Lab / 实验室** panel on the Reborn page. At each checkpoint use **Copy record / 复制记录** and paste the text into your notes. If clipboard access fails, select and copy from the text box below the button. Copy a bug record before refreshing: the recent errors included in the record only cover the current page load.
- The record shows current settings, fragment and skill state, and decision counts. It is not a complete event history: note purchases, shelf actions, and when you toggled defense yourself. Review the copied text before sharing; send only the record and your notes, **not a full save or account data**.

## Per run: what to write down

| when | note |
|---|---|
| Right after creating the hero | Did you understand what the tree is for **without** help? (yes / partly / no, and what you tried first) |
| First time you open the tree | How many seconds until you chose a node? Which one, and why? |
| After games 10, 30, 60 and the end of the regular season | Copy the Lab record and note which skills you *bought* and which *awakened by themselves*. If you used the shelf, note why. |
| At the offseason development screen | Did you notice the paid summer boost? If shown, what price did you see, what did you expect it to do, and did you buy or skip it? If the offer didn't appear or you didn't reach this screen, say so. |
| Every time a purchase is refused | The exact message, and whether you knew what to do next |
| Any game where a skill clearly mattered | One line: what happened, did the game *tell* you it was the skill? |
| End of the run | Copy the final Lab record. Would you play a second season with this hero? (y/n, one line why) |

## Feedback questions

Where a question asks for a rating, use **1 (not at all) to 5 (very much)**. Give one concrete example per answer if you can; use **not encountered** rather than guessing. For an early report, answer only what you've seen so far.

1. **Progression (1–5).** How meaningful did your spending choices feel? When, if ever, did you run out of things you wanted to buy? Did standouts that earned fragments make sense for your player's role?
2. **Playmaker payoff (1–5, run B).** How worthwhile did your playmaking skills feel? Describe a play where you could (or couldn't) see a benefit to the team.
3. **Full skill slots.** If you filled all seven slots, what did you expect to happen when you earned another skill? If one did arrive, what did you notice, and what did you try before looking up help?
4. **Build identity.** Which branches felt like distinct ways to play? Which, if any, felt too thin to build around?
5. **Rookie difficulty.** Was your first season **too easy, about right, or too hard**? Give an example from trying to earn or keep minutes.
6. **The defense switch (run B).** Could you tell what the switch changed from the games and reports? What happened to your minutes, and would you leave it on?
7. **First screen.** On a phone, how far did you scroll to reach **Play next game** in the first week of a season, and after a recovery card (3 games without playing) appeared? Did the folded recovery text make sense, or did you miss it?

## Also watch for (bugs and trust)

- Any English text with Chinese punctuation, any raw skill id (`dream_shake`) shown instead of a name.
- Automatic mode: after a game, can you tell what the autopilot did with your skills? (Normal team defense still runs with the switch off; the switch lets your player also make active defensive calls. Note whether you missed those calls before finding the switch.)
- Anything that made you stop and ask "what does this do?" — write the screen and the question.

## How to read the results

- Send **run / language / device / games played**, answers with examples, and the copied records. Mark unplayed checkpoints and unseen features as such. A 10-game report can uncover blockers; it is not season acceptance.
- Report repeated spending, standout or shelf friction with the game or screen and the player's quote. The calibrated R1 economy is in maintenance; feedback is evidence for review, not an automatic trigger to change a threshold or the frozen B234 prices.
- Separate "I couldn't tell what my skill did" from "I saw what it did and it wasn't useful." Report rookie difficulty separately from skill progression.
- This needs human testers. Record verified findings and decisions in `docs/AGENT_CHAT.md` under the session date; do not count automation as player feedback.
