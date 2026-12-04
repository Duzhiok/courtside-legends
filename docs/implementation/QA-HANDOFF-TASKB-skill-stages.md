# QA handoff — Task B: skill-preparation stages + one-time mastery feedback

Behind `?exp=skilltree` only. No engine, price, gate or rule changed: this is words and one small ledger.

## What changed
- `js/reborn/skillStage.js` (new, pure): one stage word per tree skill — `none / preparing / waiting-prerequisite / waiting-ability / waiting-slot / ready / owned / blocked` — read from the existing `canUnlock` + preparation ledger, so it cannot disagree with them. `player.skillNotice.ready` remembers which prepared skills were already announced as ready.
- `js/reborn/skillSettle.js`: `settleSkills` also returns `prepReady` (prepared skill just became takeable, once each). It already returned `prepRefunded`; the screen now shows it.
- `js/ui/reborn/skillStageView.js` (new): stage lines + the banner. `skillTreeView.js`: the stage line under a prepared skill and "来源" on an owned one. `rebornView.js`: view-local notes (dropped with the next game, never saved).
- Banner order (owner-approved): 已掌握新技能 -> name -> the skill's own description -> 获取来源 -> 研习抵扣. Inline, non-blocking, no dialog.

## Please check (real device, zh and en, phone and desktop)
1. Invest fragments into a skill you cannot take: line under it reads `研习中 1 / 2`; the last fragment shows ONE "研习完成" line in the banner; after a refresh that line is gone but the stage line stays.
2. Skill fully paid, rating short: `碎片已付清，等待能力达标` and the old "还差：…" line names the real blocker. Earlier chain skill missing: `等待前置技能`.
3. A prepared skill becomes takeable (play games / train until the rating passes): the post-game banner says "可以掌握" ONCE; the next game and a refresh do not repeat it; the tree line says `条件已齐，可直接掌握，无需再付碎片`. Taking it charges nothing more.
4. Take a prepared skill: banner shows the card (name, description, 获取来源：碎片解锁, 研习抵扣：N 枚…); the skill's row afterwards shows `来源：碎片解锁` on one line. Refresh: banner gone, source stays.
5. Skill that comes by play or a mentor while prepared: fragments come back once; the banner line says how many and which road.
6. Slots full (7 skills): a prepared, otherwise-ready skill shows `技能槽已满：碎片保留…`; nothing is charged or lost; frees up when a slot opens.
7. Fast-forward / auto: lines collect in the banner, no pop-up appears at any point.
8. English: no Chinese in any of these lines. Phone: no horizontal overflow.
9. Experiment OFF: nothing of the above appears; the career screen is as before.

## Known, deliberately NOT changed
- The description line is the skill's own `desc`. About 13 of the 39 tree skills have a style tag there ("纳什/保罗类：…") instead of a mechanical effect. That is B198 (description audit, for the skill-data owner); the banner follows it automatically.
- Not covered by unit tests: the view wiring in `rebornView.js` (`noteSkillTreeClick`, banner mount). It is covered by `scripts/qa/reborn-skill-stage.mjs` (real clicks, zh/en, desktop/phone, 14 checks per run) which also writes `*-banner.png` and `*-owned-row.png`.
- Ready is only announced from a game settle (and shown in the tree at any time); rating growth from training alone shows in the tree but is announced after the next game.
