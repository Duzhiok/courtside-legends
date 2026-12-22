# Academy playtest: the partner drill (script)

Companion to [human-playtest-round1.md](human-playtest-round1.md) (its session 3). Written 2026-12-22 against `origin/main` `3e1f06bb`.
**Read this before judging anything:** the automated checks prove the drill's rules run (price, claim-once, no XP, the ledger record). They cannot say
whether it is worth doing. That is the one question this session exists to answer, and only a person can.

## What is there to try (everything is behind `?exp=academy`)

- **Training Center -> "Partner drill".** Pick two players and a length. Two players train together, take two of the base's slots, pay gold, and get
  **no XP**. The only thing it produces is a **bond** between the two people (Acquaintances -> Friends -> Close).
- The 3D base has a spot for it (two pairs facing each other, above the shooting camp); tapping it opens its panel.
- The price is linear in time: **¤30 per player per day**, so a full day for a pair is ¤60. Bond also follows real time: **about one "unit" per day per pair**,
  however many times you tap. Friends takes about 5 days of drilling, Close about 16.
- These numbers are **unapproved starting values**. The point of the session is to find out whether they feel right, not to confirm them.

## 10-minute path

1. Open `?exp=academy` in a fresh profile. Go to the Training Center and find the 3D base.
2. Before you press anything: read the "Partner drill" section. Say out loud what you think it does and what you would get for ¤60.
3. Pick two players, a **Full day**, start it. Note the gold you had and have now.
4. Tap the drill spot on the 3D floor. Did you find it without help? Does the pair look like they are training together?
5. Cancel it right away (full refund while it is young) and start it again, so you have felt both buttons.
6. **Fast-forward** (below), claim it, and look at what you got. Then ask yourself the question at the bottom.

## Dev tools (testing only; paste in the browser console on the game page)

**Fast-forward:** pretends every running session started 25 hours earlier, so a full-day drill is ready. It does what an actual day away would do.
It is for this test only: it changes only the clock of your running sessions and nothing else.

```js
(async () => {
  const { getAccount, saveAccount } = await import("/js/data/account.js");
  const hours = 25;
  const a = getAccount();
  a.training.sessions = a.training.sessions.map((s) => ({ ...s, startedAt: s.startedAt - hours * 3600e3, completesAt: s.completesAt - hours * 3600e3 }));
  saveAccount(a);
  location.reload();
})();
```

**State dump (read only):** prints what the drill really recorded, so you can paste it with your notes.

```js
(async () => {
  const { getAccount } = await import("/js/data/account.js");
  const { relationshipsOf } = await import("/js/career/careerRelationships.js");
  const a = getAccount();
  console.log(JSON.stringify({
    gold: a.gold,
    runningSessions: (a.training?.sessions || []).length,
    pairs: a.academy?.pairs || {},
    bonds: relationshipsOf(a).filter((r) => r.source === "academy").map((r) => ({ a: r.aId, b: r.bId, strength: r.strength })),
  }, null, 1));
})();
```

## What to write down

| when | note |
|---|---|
| Step 2 | What you thought a partner drill was, in your own words, **before** you used it |
| Step 3 | Did the price feel like a lot, a little, or nothing? What would you have paid? |
| Step 4 | Whether you found the spot without help; whether the pair looked like a pair |
| Every hesitation or refused action | The screen, the exact message, what you tried next |
| After the first claim | The bond you got (for a full day it is Acquaintances 24). **Was it worth ¤60?** Would you press it again? |
| End | Did anything make you feel you had to come back tomorrow? (This must be "no": the design forbids a daily chore.) |

## The questions that decide what gets built next

1. **After the first claim, what did you expect the bond to be for?** Do not look at the docs first. Mentor lessons, social events, a match effect,
   nothing? The bond currently does nothing but exist, and the next slice (mood, mentor lessons) is a guess until a person says what they wanted.
2. Is "no XP" a feature (veterans can still train together) or a dealbreaker (why would I pay for nothing)?
3. At the price shown, how many drills would you do in a week? At what price would you do more?
4. Was anything in the screen wrong, missing, or confusing? Anything in English that read like Chinese, or the reverse?

## What not to conclude

- A bond that only reads "Acquaintances 24" after a ¤60 day is **the real current state**, not a bug. If it feels hollow, that is the finding.
- If you used fast-forward, you did not test the waiting. Do one drill without it, close the game, come back later, and write down how that felt.
