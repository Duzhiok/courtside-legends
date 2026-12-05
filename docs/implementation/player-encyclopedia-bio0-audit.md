# B198 BIO-0 — Player Encyclopedia Read-Only Audit

> Audit date: 2026-12-04 · Auditor: Lychee (subagent) · Scope: read-only, per
> `docs/implementation/player-encyclopedia-design.md` ("BIO-0 audit checklist")
> and BACKLOG row B198. No production code, test, data file, or save was
> modified. Counts below were measured by reading the code/data, not guessed.
> Historical claims in the design doc's examples (Kobe totals, Rodman titles,
> etc.) were **not** re-verified here — this audit maps what exists in the repo.
> Verified by parent 2026-12-04 20:37 (independent re-counts): roster.json
> 23,448 rows / 4,393 brefs / 21 fields / unique ids, nicknames 39 (audit
> draft said 40 — corrected), BIRTH_YEAR 39 (draft said 40 — corrected),
> skill packs 99, signature 84 / season 7 / aura 20 / duo 12, wiki photos
> 2,556 brefs, credited files 2,640, no `js/data/honors.js`, no player
> detail page, no biography text (only a bookshelf flavor line in
> shopCatalog.js), draw outcomes new/newVersion/starUp/soulConvert confirmed
> in accountGacha.js, all cited file line counts match `wc -l`.
> Two open items from the subagent could not be verified and remain open:
> My Team per-card recent-game log, and the 3 uncredited wiki brefs.

## Verdicts at a glance

| # | Checklist item | Verdict |
|---|---|---|
| 1 | Player database / roster.json | **EXISTS** |
| 2 | Person ID ↔ season-card ID mapping | **EXISTS** |
| 3 | Existing player detail page | **PARTIAL** — card face exists, no detail page |
| 4 | Draw result page | **PARTIAL** — first-pull is distinguished, no discovery blurb |
| 5 | Player photo resources | **PARTIAL** — pipeline exists, coverage ~58%, hotlink blocker open |
| 6 | Historical honors & season stats | **PARTIAL** — season stats derivable; historical honors **MISSING** |
| 7 | Skills database | **EXISTS** (narrow coverage: ~2% of persons have curated kits) |
| 8 | Player Game Highlights (B183) | **EXISTS** (hero-only, last 5 games, derived) |
| 9 | Reborn career & retirement archive | **EXISTS** |
| 10 | Existing bios / nicknames / story data | **PARTIAL** — nicknames + legacy badges only; no bios |

---

## 1. Existing player database and roster.json — EXISTS

**File:** `js/data/roster.json` (6.2 MB, 23,448 lines).

- Envelope: `{ version: 1, generated: "2026-10-15d", count: 23448, note, players: [...] }`.
  Note (verbatim): "Full NBA player-seasons since 1950 (GP>=5). BRef cell parse
  strips nested tags (league-lead stats)."
- **23,448 player-season records**, 4,393 distinct persons (`bref`), seasons
  1951–2025 (75 distinct seasons), 64 distinct team codes.
- Per-person seasons: median 4, max 22; 1,076 persons have exactly 1 season;
  917 have 10+.
- **21 fields per record:** `bref, name, season, team, pos, gp, mpg, ppg, rpg,
  apg, spg, bpg, tpg, fg, tp, ft, fga, tpa, src, id, slug`.
- `src` values: `talldata` 16,543 rows, `bref` 6,905 rows. No missing `name`,
  `bref`, or `slug` in any row.
- **What it carries:** per-season counting stats + shooting percentages,
  team, position. **What it does not carry:** no height/weight, no birth
  data, no draft data, no college, no honors, no career totals (those are
  derivable by summing rows — see §6).
- **Data-quality caveats (measured):**
  - 3,065 rows have `spg = 0 AND bpg = 0` and 3,920 rows have `tpg = 0` —
    mostly pre-1974 seasons where steals/blocks/turnovers were not recorded.
    `repairSeasonStats` (`js/data/players.js:1165`) does **not** distinguish
    "0 = not recorded" from "0 = real zero" except for a small hand patch
    table `WIPED_STAT_PATCH` (`js/data/players.js:334`). BIO-1 must treat
    pre-1974 `spg/bpg/tpg = 0` as unknown, not zero.
  - Multi-team seasons: 0 rows — a person-season is a single row even if the
    player was traded mid-season (which team the row attributes is not
    documented in the file; the `team` field is a single 3-letter code).
- Card construction: `js/data/players.js` — `seasonToCard(r)` (line 102) is
  the single row→card build path, memoized via `cardForRow` (line 76);
  `getSeasonCards(season)` (line 91) returns one season's cards.
  `PLAYERS` is the built pool; `playersReady()` gates full-pool reads.
- Card fields added at build time include 14 game attributes, `hiddenTier`
  (`water_cooler / bench / starter / star / allstar / superstar / hof /
  nba50`, `players.js:201-209`), `age`, `careerPhase`/`careerPhaseLabel`,
  `heightCm`/`weightKg` (see §1a), shot tendencies, `twilight` flag.

### 1a. Height / weight on cards is estimated, not sourced

`derivePhysique` (`js/data/players.js:1433`) returns real values only when a
`PHYS_OVERRIDES` entry or `heightIn/weightLb` fields exist on the row;
otherwise it falls back to **position means with jitter** (e.g. PG ≈ 188 cm /
88 kg). Roster rows carry no height/weight fields, so for most players the
card's height/weight is a plausible estimate, **not** real data. BIO-1 must
not present card height/weight as verified biography facts.

---

## 2. Person ID ↔ season-card ID mapping — EXISTS

- **Person ID = `bref`** (Basketball-Reference slug, e.g. `bryanko01`).
  One person → many season cards; the link is the shared `bref` value.
- **Card ID format:** `{bref}-{season}-{team-lowercase}`, e.g.
  `bryanko01-1997-lal`, `mikange01-1951-mnl`. All 23,448 ids are unique
  (verified). Season is the **ending year** convention (1995–96 season = 1996;
  documented in `js/data/playerLegacy.js` comments).
- **Lookup paths already in code:**
  - `js/data/cardSearch.js` — `searchPeople(pool, query)` groups cards by
    `bref` into one row per person with `count` and best card (used by the
    wishlist picker); `searchCards` filters by name/bref/nickname/season.
  - `js/data/careerArc.js` — `buildCareerSpanIndex(rows)` builds
    `bref → { first, last }` and a `${bref}:${season}` → row map
    (`SEASON_ROW`); `seasonLine(r)`, `previousSeasonLine(r)`,
    `isRookieSeason(r)`, `estimateAge(r)`.
  - `js/data/players.js` — `getSeasonCards(season)`; card cache keyed by row.
- **Age:** `BIRTH_YEAR` (`js/data/careerArc.js:11`) holds known birth years
  for only **39 brefs**; everyone else's age is estimated as
  "first NBA season ≈ 20". Career-phase labels (`PHASE_LABEL`,
  `careerArc.js:136`: 新秀成长期 / 上升期 / 巅峰期 / 老将期 / 生涯末期)
  are derived from that estimated age.
- **Gap for BIO-1:** no birth-date/place, draft, or college data anywhere in
  the roster pipeline. Birth years exist for 39/4,393 persons (~1%).

---

## 3. Existing player detail page — PARTIAL

- **There is no dedicated player detail page.** Verified by grep: no
  `playerDetail` / `showPlayerDetail` / `cardDetail` / card-click modal
  exists in `js/` (searched `playerCardHtml`, `modal`, `detail`,
  `openCardDetail` call sites).
- **What exists — the card face component** `js/ui/playerCard.js` (90 lines):
  `playerCardFaceHtml(p, { ovr, lang })` renders portrait + OVR badge +
  name + rarity tag + `season · team · pos`; `playerCardHtml(...)` adds an
  optional `.card-foot` (caller-supplied management UI). Pure HTML builders,
  no DOM. This is the documented hook point ("详情页扩展的起点").
- **Deepest existing player view — the collection wall** (`js/app.js:3288`,
  rendering `playerCardHtml` per card): foot shows age, career-phase label,
  sub-attribute chips, hidden-roll badges, skill chips, and action buttons
  (soul star-up, breakthrough, favorite, recycle). Cards are not clickable
  into a detail view.
- **Other existing detail-ish views (reuse candidates, not player detail):**
  - `js/ui/legacyMuseumView.js` (207 lines) — the Legacy Museum detail page
    for My World honours; built on `screenShell.js` (mount/title/back/focus).
    It is the closest existing pattern for a tabbed player detail screen,
    but it shows career-legacy records, not player cards.
  - `js/ui/myTeamHonoursView.js` (48 lines) — Honours Room (team season
    records, §6).
  - `js/ui/seasonAwardsView.js` (334 lines) — in-game season awards dashboard.
- **Hook for the four tabs:** add a tabbed container around/after
  `playerCardFaceHtml` in `playerCard.js` (or a new detail view reusing
  `screenShell.js`); entry points would be the collection wall, wishlist,
  Academy, Reborn, Career GM — none of which currently open a player detail
  view, so each entry point is new wiring, not a modification of an existing
  detail page.

---

## 4. Draw result page — PARTIAL

- **File:** `js/ui/gachaView.js` (308 lines). `drawRevealHtml(result, view)`
  renders the pull result: photo, name + rarity tag, `season · pos · OVR ·
  banner`, pool-band / wish-hit / ticket / gold flags, outcome line,
  hidden badges, skill chips, sub-attribute chips, roll-choice buttons.
  Called from `js/app.js:3720` (`$("#draw-stage").innerHTML =
  drawRevealHtml(result, drawView())`).
- **First vs repeat IS already distinguished in data** (`js/data/accountGacha.js:115-146`,
  `applyPlayerPull`): outcome is one of
  - `new` — first card of this **person** (no owned version of that `bref`),
  - `newVersion` — same person, new season card (+1 soul),
  - `starUp` — same card duplicate, merges up,
  - `soulConvert` — max-star duplicate → souls.
  The outcome is stored in pull history (`pushHistory`, `accountGacha.js:176`).
  So the "first-pull" signal BIO-3 needs already exists as
  `result.outcome === "new"`.
- **Missing:** the reveal renders only the outcome line
  (`OUTCOME_TEXT.new = "新卡入账"`, `gachaView.js:16`) — there is **no
  discovery blurb, no "NEW PLAYER DISCOVERED" block, and no link to a player
  detail/encyclopedia**. The hook point is `drawRevealHtml` + the
  `outcome === "new"` branch; the blurb content (biography text) does not
  exist yet (§10).

---

## 5. Player photo resources — PARTIAL

Pipeline (single decision point `js/data/photo.js`, 156 lines), in priority
order — `photoUrl(player)` / `photoImg(player, cls)`:

1. **Local illustration** — `assets/avatars/<bref>.*` via `LOCAL_AVATARS`
   (`js/data/avatars.local.js`). **Coverage: 0 entries**; `assets/avatars/`
   is empty.
2. **Credited Wikimedia photo** — era-aware (`eraPhoto`, decade ±10y):
   `PHOTO_BY_BREF_WIKI` (`js/data/photos.wiki.js`, 2,556 brefs) filtered by
   `isCreditedPhoto` against `CREDITED_FILES`
   (`js/data/photoCreditedFiles.js`, 2,640 files). **Measured: 2,553 of the
   2,556 wiki brefs have a credited file** (3 uncredited). Plus
   `PHOTO_BY_BREF` scraped (75 brefs) and `CURATED_PHOTOS` (10 entries).
3. **Hot-linked Basketball-Reference headshot** — `bbrefHeadshotUrl(bref)`
   (`https://www.basketball-reference.com/req/202106291/images/headshots/<bref>.jpg`).
   Gated by `HOTLINK_HEADSHOTS = true` (`photo.js:31`).
4. **Generated avatar** — `avatarDataUri(player)` (depicts nobody, offline-safe).
   Fallback on `<img>` error is handled by `js/core/imgErrorFallback.js`.

- **Coverage estimate:** credited era photos cover ~2,553 of 4,393 persons
  (**≈58%**). The remaining ~42% fall through to the hot-linked BRef
  headshot (tier 3) or the generated avatar (tier 4, when hotlink is off or
  the bref has no headshot).
- **Limits / blockers for BIO-7 (photos):**
  - `HOTLINK_HEADSHOTS = true` is explicitly a **public-release blocker**
    (file header + MEMORY.md): live network fetch with no attribution.
    Flip to `false` before any public release; the encyclopedia must not
    depend on tier 3.
  - No per-season photos: `eraPhoto` is decade-granular, so a player's 1996
    and 2010 cards can share one photo.
  - Photo licensing is handled only for the Wikimedia tier (credits page via
    `photoCredits.js`); BRef headshots have no attribution.

---

## 6. Historical honors and season stats — PARTIAL (honors MISSING)

### Season stats — EXISTS / derivable

- Every roster row carries that season's stats (§1). **Career totals are
  derivable** by summing a person's rows (gp-weighted: `ppg*gp` etc.);
  no precomputed career-totals table exists in the repo.
- Season-trend data: `seasonLine` / `previousSeasonLine`
  (`js/data/careerArc.js:87-93`) already expose adjacent-season rows.
- In-game season stats (separate system, not historical): `seasonAwardsView.js`
  derives per-game metrics from the sim's own box scores.

### Historical honors — MISSING (no real-NBA honors data)

- **No `js/data/honors.js`, no honors table, no MVP / All-Star /
  championship / DPOY dataset** anywhere in `js/data/`. Verified by grep
  for `honor(s)`, `MVP`, `All-Star` data tables.
- **Closest existing data (all proxies, not honors):**
  - `LEGENDARY_SEASONS` (`js/data/playerLegacy.js`, 23 brefs, hand-curated
    iconic seasons with one-line English comments, e.g. Jordan 1991/1996/1998)
    and `CAREER_SUPERSTAR_BREFS` (24 brefs) — reputation tiers for card
    badges, not honors records.
  - `NBA_TOP10_BREF` / `NBA_TOP50_BREF` (`js/data/customPool.js`) — the
    1996 NBA 50 Greatest Players list reused as a legend check. (Note in
    `playerLegacy.js`: `NBA_75_EXTRA_BREF` is a pricing floor, **not** an
    accurate NBA 75 list — do not reuse it as honors data.)
  - `hiddenTier` (`players.js:201-209`) — production tier derived from stats,
    not awards.
- **In-game honors (game-internal, NOT historical — must not be confused
  with real honors):**
  - `js/reborn/honors.js` (134 lines) — Reborn playoff honors:
    `champion:<year>` / `finalist:<year>` entries on `reborn.honors`, with
    Finals games/minutes/points actually played.
  - `js/ui/seasonAwardsView.js` — awards the **sim itself** computes
    (`js/engine/season.js computeAwards`) from simulated box scores.
  - `js/ui/myTeamHonoursView.js` — the account's own My Team season records
    (champion rows expand to the starting five).
- **BIO-1 consequence:** the "荣誉高光" tab has no data source. Career
  honors (titles, MVPs, All-Star selections, DPOY, scoring titles…) must be
  collected from external sources and verified before BIO-2; the design's
  rule stands — career honors vs current-season honors must be stored
  separately, and unverified honors show as unknown, not invented.

---

## 7. Skills database — EXISTS (narrow coverage)

**File:** `js/data/skills.js` (3,412 lines).

- **99 skill packs** in `SKILL_PACKS` (line 14), each `{ id, name, desc,
  descEn, tone }` — bilingual descriptions exist.
- **Player→skill mapping tables:**
  - `SIGNATURE_SKILLS` (line 1011): **84 brefs** → signature skill id lists
    (e.g. `jordami01: [god_mode, fadeaway, clutch_killer, ankle_breaker,
    mid_maestro]`).
  - `SEASON_SIGNATURE_SKILLS` (line 1153): **7 `bref:season` keys** (e.g.
    `halibty01:2025`).
  - `AURA_HOLDERS` (line 1460): **20 brefs** → aura skill ids.
  - `TRAIT_SKILLS` (line 1550, module-private, read via `traitSkillsOf(bref)`,
    line 1645): **31 bref entries** (line-pattern count).
  - `DUO_COMBOS` (line 1384): **12** duo combos.
  - Union of signature + season + aura brefs: **90 persons** of 4,393
    (**≈2%**). `MAX_SKILL_SLOTS = 7` (line 2570).
- **How skills map to players:** `assignSkillPacks(player)`
  (line 1787) merges signature + season + trait + aura for a card;
  `skillChipsHtml(player, lang)` (line 2497) renders them;
  `signatureBrefForName` (line 2173) maps display names → bref (also reused
  by `nicknames.js`).
- **Gaps worth noting for BIO-2's role-player stories:** the design's
  representative role players are unevenly covered — Rodman has 3 signature
  skills + `enforcer` trait; Ben Wallace 1 signature + `crash_board`;
  Horry 3 signature; Rose 4 signature; but **Ginóbili has 0 signature skills
  and 0 trait skills** (`ginouma01` verified). A "招牌打法" (signature style)
  display for Ginóbili currently has no skill data behind it.
- Skills are game systems (they affect sim/play); the encyclopedia should
  *reference* them as "招牌打法", not duplicate the tables.

---

## 8. Player Game Highlights (B183) — EXISTS

- **Engine:** `js/engine/highlights.js` (53 lines). `highlightOf(card, row)`
  classifies one game from a box-score row into a type
  (`scoring_hot / lockdown / glass / dnp / …`, 18 types) with facts
  (`pts/reb/ast/stl/blk/fg/min`); `recentHighlights(card, log, n = 5)`
  returns the last `HIGHLIGHT_GAMES = 5` games, oldest first, DNP included.
  **Derived, not stored** — computed when read from the existing `seasonLog`.
- **View:** `js/ui/reborn/highlightView.js` (40 lines). `highlightsHtml({ reborn,
  card, lang })` renders a `<details>` "最近五场" list with W/L record;
  `highlightLineHtml` renders one line (result, opponent, facts, type name,
  up to 2 secondary stories), bilingual.
- **Scope (verified): hero-only.** The view reads `reborn.player.seasonLog`
  — the Reborn hero's own log. It is rendered on the Reborn home screen.
  There is no equivalent for My Team cards or arbitrary collection cards:
  My Card History's "近五场" would need a per-card game log source in My
  Team mode (whether My Team keeps per-card recent-game rows was **not**
  verified in this audit — see §"Could not verify").
- **Reuse for BIO-5:** `highlightOf` / `recentHighlights` are pure and
  mode-agnostic (they take `(card, log)`), so any mode that can supply a
  per-card `seasonLog`-shaped array can reuse them unchanged. The view is
  Reborn-specific (reads `reborn.player.seasonLog` directly) and would need
  a small generalization.

---

## 9. Reborn career archive and retirement archive — EXISTS

- **Retirement record:** `js/reborn/retirement.js` (200 lines),
  `legacyRecord(reborn, card, year)` — the frozen career record computed once
  at retirement: `id: "retired:<seed>"`, `version: 1`, seasons played,
  identity (name/pos/height/weight/archetype, `bref` when the hero is a real
  player), `teams[]`, per-season lines (`seasonLines`: year/team/gp/gs/w/l/
  min/pts/reb/ast/stl/blk + playoff bucket), career `totals`, OVR
  (retire/peak/peakYear + `unknownSeasons` for pre-snapshot years), season
  rating snapshots, `skills[]`, awakened skills, `honors[]`
  (`{type, year, teamId}`), `milestones[]`, `rivals[]`, `mentor`, and an
  explicit `unknown` list (e.g. `["awards"]` — Reborn has no award system;
  never invented). `retireCareer` / `isRetired` / `legendsOf(account)` /
  `mirrorRetirementToAccount` (deduped by id into `account.rebornLegends`).
- **Career building blocks (all exist, all game-internal):**
  - `js/reborn/milestones.js` — `careerTotals(reborn)` (line 54),
    `milestonesFor` (line 142), `settleMilestones`, `milestoneName/Text`
    (thresholds: points 5–50, rebounds 5–20, assists 3–15, steals 2–5,
    blocks 2–5, games 10–1000, career points 100–20000).
  - `js/reborn/honors.js` — playoff honors (§6).
  - `js/reborn/rivalry.js` — `rivalryLedger`; `js/reborn/mentorship.js` —
    `mentorshipRecord`; `js/career/careerRelationships.js` —
    `appendLegacyEvent` / `legacyOf` (the legacy event log).
  - `js/career/careerTimeline.js`, `js/career/careerHistory.js` —
    `describeHistoryEntry`, `historyFor`, `choiceTrail`, `promiseRecord`,
    `careerSummary` (Career 2.0 timeline/history, not Reborn-specific).
  - `js/career/legacyMuseum.js` — `legacyMuseumFor(account)` feeds the
    museum view (§3).
- **Scope limit:** all of this is for **created/Reborn heroes** (and
  `account.rebornLegends` retired heroes). There is no equivalent career
  archive for historical roster players — their "career" is the roster rows
  (§1/§6). BIO-6 (created-player dynamic biography) can build directly on
  `legacyRecord` + `seasonLines` + milestones + honors + timeline; nothing
  new needs to be recorded, only rendered.

---

## 10. Existing bios / nicknames / story data — PARTIAL

- **Nicknames — EXISTS, tiny coverage.** `js/data/nicknames.js` (81 lines):
  `NICKNAMES` maps **39 brefs** → one nickname each (e.g. `bryanko01: 黑曼巴`,
  `rodmade01: 大虫`, `rosede01` is **not** in the table — no 风城玫瑰 entry;
  `ginouma01`, `wallabe01`, `horryro01` also absent). Lookup order:
  bref exact → season-limited (`SEASON_NICKNAMES`, currently **empty**) →
  name fallback via `signatureBrefForName`. Used by `js/data/cardSearch.js`
  (nickname search) and rendered as a badge (`nicknameBadgeHtml`).
  **39 / 4,393 persons ≈ 0.9%.**
- **Chinese name aliases — EXISTS, small.** `js/data/nameAliases.js`:
  `CN_ALIASES` covers **80 brefs** (e.g. `johnsma02: [魔术师·约翰逊, 魔术师, 约翰逊]`).
- **Legacy badges — EXISTS, small curated core.** `js/data/playerLegacy.js`:
  `LEGENDARY_SEASONS` 23 brefs, `CAREER_SUPERSTAR_BREFS` 24 brefs (§6).
- **Career-phase labels — EXISTS.** `js/data/careerArc.js` `PHASE_LABEL`
  (5 phases) + `BIRTH_YEAR` 39 brefs (§2).
- **Biographies / story text — MISSING.** No `biography` module, no bio
  table, no story/intro text for any player exists in `js/` or
  `docs/implementation/` (grep for `biograph`, `bioData`, `playerBio`,
  `简介`, `传记` across both trees returns only the encyclopedia design doc
  itself, BACKLOG, and AGENT_CHAT). The design doc's example blurbs (Kobe
  2005–06 etc.) are explicitly marked unverified and are **not** in the repo
  as data.
- **Created-player profile text — EXISTS but unrelated.** `js/data/profile.js`
  holds the *user's* created-player profile (birthplace/grewUpIn/
  representedCity, user-entered) — not historical-player data.
- **What BIO-2 can reuse as seeds:** the 39 nicknames + 80 CN aliases +
  23 legendary-season one-liners + 24 superstar brefs overlap heavily on the
  same famous players; they are display labels, not biography content.

---

## BIO-1 readiness verdict

**BIO-1 can build directly on:**

1. **roster.json as the Season Profile source** — 23,448 rows, stable card
   ids, `bref` person key; per-season stats + team + position are already
   there, and career totals are a summation away. (Mind the pre-1974
   zeros-as-unknown caveat and the single-team-per-season limitation.)
2. **Person→cards mapping** — `bref` key, `cardSearch.searchPeople`,
   `careerArc` span/season indexes, `seasonToCard` build path.
3. **Skills as "招牌打法"** — 99 bilingual packs; 90 persons have curated
   kits. (Ginóbili gap noted.)
4. **Photo pipeline** — credited Wikimedia photos for ~58% of persons;
   generated-avatar fallback guarantees every card has *something*.
5. **B183 Highlights engine** — pure, reusable for any per-card log.
6. **Reborn/retirement archive** — complete frozen career records for
   created players; BIO-6 needs rendering, not new recording.

**Top gaps BIO-1 must close (in order):**

1. **Historical honors dataset — the biggest gap.** No MVP/All-Star/title
   data exists. Needs external collection + verification before the 荣誉高光
   tab can show anything real. (Career honors vs season honors must be
   stored separately per the design.)
2. **No biography content at all** — 0 bios for 4,393 persons. BIO-1's
   "全体球员基础档案" can be *generated from roster data* (name, teams,
   seasons, stats, career phase, nickname where present) without any
   external prose; real prose bios are BIO-2 work and need verified sources.
3. **No player detail page** — the four tabs need a new detail view (the
   card-face component + `screenShell.js` are the starting points); every
   entry point (collection, wishlist, Academy, Reborn, Career GM) is new
   wiring.
4. **Identity data missing** — birth date/place, draft year/round/pick,
   college, height/weight (real, not estimated) exist for ~0–1% of persons.
   Card height/weight is estimated; do not surface it as fact.
5. **Photo coverage + hotlink blocker** — ~42% of persons have no credited
   photo; `HOTLINK_HEADSHOTS = true` must be resolved before public release.
6. **First-pull discovery needs content, not plumbing** — `outcome === "new"`
   already fires; the blurb text comes from gap (2).

## Could not verify

- Whether My Team mode keeps a per-card recent-game log usable by B183
  `recentHighlights` (the Reborn hero log exists; a My Team equivalent was
  not traced in this audit).
- Exact `TRAIT_SKILLS` coverage beyond the 31-entry line-pattern count
  (the table is module-private; count via `traitSkillsOf` probes was not
  run exhaustively).
- The `WIPED_STAT_PATCH` entry count (small hand table; exact size not
  counted) and which team a traded player's single season row attributes.
- Photo-credit completeness beyond the Wikimedia tier (the 3 uncredited
  wiki brefs were not individually identified).
- Whether `assets/avatars/` is intentionally empty or has git-ignored
  content (directory lists 0 files in this checkout).
