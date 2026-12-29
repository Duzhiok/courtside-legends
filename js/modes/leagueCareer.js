import { settleLockerRoom } from "./careerLockerRoom.js";
import { settleRecruiting } from "./careerRecruiting.js";
import { contractsOn, enableContracts, finishRollover, startRollover } from "./careerContracts.js";
import { openFreeAgency } from "./careerFreeAgency.js";
import { advanceLeagueOffseason, computeFinalsMvp } from "../engine/season.js";
import { withPickLedger } from "../engine/pickLedger.js";
import { SALARY_POLICY_ERA } from "../engine/salaryRules.js";
import {
  advanceDraftToUserPick,
  applyPickOwnership,
  buildNaturalPicks,
  createDraftState,
  forfeitDraftPick,
  frontOfficePick,
  selectDraftProspect,
} from "../engine/leagueDraft.js";
import { SCOUTING_RULE } from "../engine/draftScouting.js";
import { careerDraftSeed } from "./careerScouting.js";
import { CAREER_ROLES, CAREER_CAPABILITIES } from "../career/careerIdentity.js";
import { snapshotIdentityPlaces } from "../career/careerIdentitySnapshot.js";
import {
  canDo,
  capabilityForOverrideCategory,
  requireCapability,
} from "../career/careerGuards.js";
import {
  pruneDevelopmentPlans,
  reconcileDevelopmentPlans,
  validateDevelopmentPlans,
  validateExecutableDevelopmentPlans,
} from "./playerDevelopment.js";
import { rolloverEpiphany } from "../career/seasonEpiphany.js";

const CAREER_KINDS = new Set(["franchise", "timeTravel"]);
const SEASON_PROGRESS_MODES = new Set(["season", "franchise", "timeTravel"]);

export function isSeasonProgressMode(mode) {
  return SEASON_PROGRESS_MODES.has(mode);
}

export function hasExistingCareerRoot(root) {
  return Boolean(root?.leagueCareer);
}

export function resolveRootLiveGame(mode, includedLiveGame, cachedLiveGame) {
  if (mode === "include") return includedLiveGame ?? null;
  if (mode === "clear") return null;
  if (mode === "preserve") return cachedLiveGame ?? null;
  throw new TypeError("live game mode must be include, clear, or preserve");
}

function requireCareer(career) {
  if (!career || typeof career !== "object") {
    throw new TypeError("career must be an object");
  }
  return career;
}

function requireSeason(season) {
  if (!season || typeof season !== "object" || Array.isArray(season)) {
    throw new TypeError("season must be a non-null object");
  }
  return season;
}

function requireName(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${label} must be a non-empty string`);
  }
}

// Corrupt-save guards (B332): a non-array list / non-object map from a
// damaged save reads as empty instead of spreading string characters or
// throwing; valid shapes pass through untouched.
function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asPlainMap(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function setOwn(map, key, value) {
  // Plain assignment with key "__proto__" swaps the map's prototype and
  // the value silently vanishes from JSON; define it as data instead.
  Object.defineProperty(map, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

// B333: only finite-number years count — a string/NaN year from a
// damaged save never coerces into a real season year.
function isFiniteYear(value) {
  return Number.isFinite(value);
}

function stringOrNull(value) {
  return typeof value === "string" && value ? value : null;
}

function cloneCategoryMap(groups, category) {
  const clean = asPlainMap(groups);
  return {
    ...clean,
    [category]: {
      ...asPlainMap(Object.hasOwn(clean, category) ? clean[category] : undefined),
    },
  };
}

export function createLeagueCareer({ kind, season, storyId, careerId, role, identityPlaces, grants, contracts } = {}) {
  if (!CAREER_KINDS.has(kind)) {
    throw new TypeError('kind must be either "franchise" or "timeTravel"');
  }
  requireSeason(season);
  // The role this career plays as (ADR-006 R4). An explicit unknown role
  // fails closed at creation; an omitted role reads as the Classic GM +
  // Coach, so every career built before roles existed keeps full control
  // with no migration.
  if (role !== undefined && !CAREER_ROLES.includes(role)) {
    throw new TypeError("role must be one of CAREER_ROLES");
  }
  // ADR-006 R6: the current contract's grants (capability ids the signed
  // offer conferred). Omitted entirely when the caller passes none — a
  // career built before grants existed carries no field, and the guard
  // reads it as "no grants", so old saves need no migration. Unknown
  // ids are dropped here, matching the guard's ignore-unknown rule.
  const cleanGrants = Array.isArray(grants)
    ? [...new Set(grants.filter((capability) => CAREER_CAPABILITIES.includes(capability)))]
    : undefined;
  // M4-C: freeze the account's identity places as they are at creation
  // (ADR-004 D1). Absent when the account has none — old saves and
  // place-less accounts read through the live-account fallback instead.
  const identitySnapshot = snapshotIdentityPlaces(identityPlaces);
  const id = typeof careerId === "string" && careerId ? careerId : `career-${Date.now()}`;
  // GM4-S1 (?exp=contracts): this career's league plays by contracts that really expire. Decided once, here; a save without it never reads the rule.
  if (contracts) enableContracts(season, id);
  // B459 slice 6: a franchise (Career GM) league plays by the era salary cap. Stamped once, here; a season without the stamp (My Team, the plain season, a time-travel
  // career, any save made before this) keeps the shipped constants, so nothing else moves.
  if (kind === "franchise") season.salaryPolicy = SALARY_POLICY_ERA;

  return {
    careerId: id,
    kind,
    role: role ?? "GM_COACH",
    ...(cleanGrants !== undefined ? { grants: cleanGrants } : {}),
    storyId: typeof storyId === "string" && storyId ? storyId : null,
    ...(identitySnapshot ? { identitySnapshot } : {}),
    phase: season.phase,
    season,
    history: [],
    manualOverrides: {},
    recommendations: {},
    management: {
      draft: null,
      draftHistory: [],
      seasonHistory: [],
      developmentPlans: {},
    },
  };
}

export function upgradeLeagueCareerManagement(career) {
  requireCareer(career);
  requireSeason(career.season);
  const upgraded = {
    ...career,
    phase: career.season.phase,
    history: [...asArray(career.history)],
    manualOverrides: { ...asPlainMap(career.manualOverrides) },
    recommendations: { ...asPlainMap(career.recommendations) },
    management: careerManagement(career),
  };
  return recoverCareerPhase(upgraded);
}

export function setManualOverride(career, category, key, value) {
  requireCareer(career);
  requireName(category, "category");
  requireName(key, "key");
  // A coaching category is a coaching operation: the override refuses
  // for roles that lack the capability, exactly like the direct
  // operation would. Ungated categories pass through (see
  // OVERRIDE_CAPABILITIES — a new coaching category must add its
  // mapping there).
  const capability = capabilityForOverrideCategory(category);
  if (capability) requireCapability(career, capability);

  const manualOverrides = cloneCategoryMap(career.manualOverrides, category);
  const recommendations = cloneCategoryMap(career.recommendations, category);
  setOwn(manualOverrides[category], key, value);
  setOwn(recommendations[category], key, value);

  return { ...career, manualOverrides, recommendations };
}

export function clearManualOverride(career, category, key) {
  requireCareer(career);
  requireName(category, "category");
  requireName(key, "key");
  // Clearing a coaching override is the same operation as setting one.
  const capability = capabilityForOverrideCategory(category);
  if (capability) requireCapability(career, capability);

  const manualOverrides = cloneCategoryMap(career.manualOverrides, category);
  const recommendations = cloneCategoryMap(career.recommendations, category);
  delete manualOverrides[category][key];

  return { ...career, manualOverrides, recommendations };
}

export function applyRecommendation(career, category, recommendations) {
  requireCareer(career);
  requireName(category, "category");
  const capability = capabilityForOverrideCategory(category);
  if (capability) requireCapability(career, capability);
  if (
    !recommendations ||
    typeof recommendations !== "object" ||
    Array.isArray(recommendations)
  ) {
    throw new TypeError("recommendations must be a non-null object");
  }

  const manualOverrides = cloneCategoryMap(career.manualOverrides, category);
  const nextRecommendations = cloneCategoryMap(career.recommendations, category);
  setOwn(nextRecommendations, category, {
    ...nextRecommendations[category],
    ...recommendations,
    ...manualOverrides[category],
  });

  return {
    ...career,
    manualOverrides,
    recommendations: nextRecommendations,
  };
}

export function recordCareerEvent(career, event, at = Date.now()) {
  requireCareer(career);
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new TypeError("event must be a non-null object");
  }

  return {
    ...career,
    history: [...asArray(career.history), { ...event, at }],
  };
}

export function syncCareerPhase(career) {
  requireCareer(career);
  requireSeason(career.season);
  return { ...career, phase: career.season.phase };
}

export function recoverCareerPhase(career) {
  if (!career?.management || career.season?.phase !== "done") return career;
  const draft = career.management.draft;
  if (
    !draft ||
    !isFiniteYear(draft.year) ||
    draft.year !== career.season.year ||
    !["in_progress", "complete"].includes(draft.status)
  ) {
    return career;
  }
  const offseasonCompleted = asArray(career.history).some(
    (event) =>
      event?.type === "offseason-completed" &&
      isFiniteYear(event.year) &&
      event.year >= draft.year,
  );
  if (draft.status === "complete" && offseasonCompleted) return career;
  if (career.phase === "draft") return career;
  return { ...career, phase: "draft" };
}

/**
 * Advances the contained season and synchronizes the immutable career wrapper.
 * advanceLeagueOffseason mutates the nested season object for backward compatibility.
 */
export function advanceCareerOffseason(career) {
  if (!career?.season) {
    throw new TypeError("career with a season is required");
  }
  if (career.management !== undefined) {
    return {
      career,
      result: {
        ok: false,
        reason: "managed careers use staged prepareCareerOffseason and completeCareerOffseason",
      },
    };
  }

  const result = advanceLeagueOffseason(career.season);
  return { career: syncCareerPhase(career), result };
}

function compactCompletedDraft(draft) {
  if (!draft || draft.status !== "complete") return draft || null;
  return {
    year: draft.year,
    seed: draft.seed,
    order: [...asArray(draft.order)],
    currentPick: draft.currentPick,
    selections: structuredClone(asArray(draft.selections)),
    status: draft.status,
    prospects: [],
  };
}

function careerManagement(career) {
  return {
    ...asPlainMap(career.management),
    draft: compactCompletedDraft(career.management?.draft),
    draftHistory: asArray(career.management?.draftHistory).map(
      compactCompletedDraft,
    ),
    seasonHistory: [...asArray(career.management?.seasonHistory)],
    developmentPlans: { ...asPlainMap(career.management?.developmentPlans) },
  };
}

function compactAward(entry) {
  // B333: a corrupt award (non-object, or no real name) reads as no
  // award — the existing null fallback — never a fabricated winner;
  // corrupt id fields drop to null while a real name is kept.
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const name = stringOrNull(entry.name);
  if (!name) return null;
  return {
    playerId: stringOrNull(entry.playerId),
    name,
    teamId: stringOrNull(entry.teamId),
  };
}

function compactFinalsMvp(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const name = stringOrNull(entry.name);
  if (!name) return null;
  return {
    playerId: stringOrNull(entry.id),
    name,
    teamId: stringOrNull(entry.teamId),
  };
}

function userReachedPlayoffs(season, teamId) {
  // Finished rounds live only in playoffs.history once a conference reseeds (see madePlayoffs
  // in data/accountLevel.js, B251): without it an R1/R2 exit summarized as "lottery".
  const conferences = [season.playoffs?.east, season.playoffs?.west, { series: season.playoffs?.history }];
  return conferences.some((conference) =>
    asArray(conference?.series).some(
      (series) => series?.high?.id === teamId || series?.low?.id === teamId,
    ),
  );
}

/**
 * Career timeline prose. Descriptions are computed at season-completion
 * time and stored, so both languages are stored side by side (old histories
 * without descriptionEn fall back to the Chinese text at render time).
 */
export function transactionDescription(entry, lang = "zh") {
  const en = lang === "en";
  if (!entry || typeof entry !== "object") {
    return en ? "Unknown staff" : "未知职员";
  }
  if (entry.type === "sign" || entry.type === "cut") {
    return String(entry.name || entry.playerId || (en ? "Unknown player" : "未知球员"));
  }
  if (entry.type === "trade") {
    const outgoing = asArray(entry.give).map((player) => player?.name).filter(Boolean).join(en ? ", " : "、") || "—";
    const incoming = asArray(entry.get).map((player) => player?.name).filter(Boolean).join(en ? ", " : "、") || "—";
    return en
      ? `${entry.withName || entry.with || "Opponent"}: sent ${outgoing}, got ${incoming}`
      : `${entry.withName || entry.with || "对手球队"}：送出 ${outgoing}，得到 ${incoming}`;
  }
  if (entry.type === "trade_3team") {
    const outgoing = asArray(entry.give).map((player) => player?.name).filter(Boolean).join(en ? ", " : "、") || "—";
    const incoming = asArray(entry.get).map((player) => player?.name).filter(Boolean).join(en ? ", " : "、") || "—";
    const via = entry.withName || entry.with || (en ? "a third team" : "第二支球队");
    return en
      ? `3-team deal via ${via}: sent ${outgoing}, got ${incoming}`
      : `三方交易（经 ${via}）：送出 ${outgoing}，得到 ${incoming}`;
  }
  if (entry.type === "trade_declined") {
    const from = entry.target || entry.from || (en ? "a team" : "对方球队");
    return en ? `Declined an offer from ${from}` : `拒绝了 ${from} 的交易报价`;
  }
  if (entry.type === "trade_countered") {
    const target = entry.target || entry.from || (en ? "a team" : "对方球队");
    return en ? `Countered an offer for ${target}` : `就 ${target} 的交易报价还价`;
  }
  if (entry.type === "hire_coach" || entry.type === "hire_assistant") {
    return entry.replaced
      ? en
        ? `${entry.name || "Unknown staff"} (replacing ${entry.replaced})`
        : `${entry.name || "未知职员"}（替换 ${entry.replaced}）`
      : String(entry.name || (en ? "Unknown staff" : "未知职员"));
  }
  return String(entry.name || (en ? "Unknown staff" : "未知职员"));
}

function compactTransactions(season, includeLegacy) {
  if (!isFiniteYear(season.year)) return [];
  return asArray(season.tradeLog)
    .filter(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        (entry.year === season.year ||
          (includeLegacy && entry.year === undefined)),
    )
    .slice(-20)
    .map((entry) => {
      const description = transactionDescription(entry).slice(0, 200);
      const descriptionEn = transactionDescription(entry, "en").slice(0, 200);
      return {
        type: String(entry.type),
        year: season.year,
        day: Number.isInteger(entry.day) && entry.day >= 0 ? entry.day : 0,
        description,
        descriptionEn,
      };
    });
}

function compactTrophyPlayer(player) {
  return {
    bref: player?.bref || null,
    season: Number.isInteger(player?.season) ? player.season : null,
    name: String(player?.name || ""),
    pos: String(player?.pos || ""),
  };
}

/**
 * v1 冠军墙：只有本队夺冠才记录。决赛对手 + 冠军视角的比分 + 夺冠阵容快照。
 * 决赛数据不全时宁可不记——旧存档本就没有这项，视图遇到缺失直接跳过，不会炸。
 */
function buildChampionshipTrophy(season, teamId) {
  const finals = season.playoffs?.finals;
  if (!finals || finals.winnerId !== teamId) return null;
  const championIsHigh = finals.high?.id === teamId;
  const championIsLow = finals.low?.id === teamId;
  if (!championIsHigh && !championIsLow) return null;
  const opponentId = championIsHigh ? finals.low?.id : finals.high?.id;
  if (!stringOrNull(opponentId)) return null;
  const cleanWins = (wins) =>
    Number.isInteger(wins) && wins >= 0 ? wins : 0;
  const winsHigh = cleanWins(finals.winsHigh);
  const winsLow = cleanWins(finals.winsLow);
  const championWins = championIsHigh ? winsHigh : winsLow;
  const championLosses = championIsHigh ? winsLow : winsHigh;
  const opponentName =
    stringOrNull(season.teams?.[opponentId]?.name)
    || stringOrNull(season.league?.labels?.[opponentId])
    || opponentId;
  const roster = asArray(season.teams?.[teamId]?.players)
    .filter((player) => player && typeof player.name === "string" && player.name)
    .map(compactTrophyPlayer);
  return {
    opponentId,
    opponentName,
    seriesScore: `${championWins}-${championLosses}`,
    roster,
  };
}

export function annualSummary(season, { includeLegacyTransactions = false } = {}) {
  const teamId = season?.userTeamId;
  const record =
    typeof teamId === "string" && teamId ? season.standings?.[teamId] : undefined;
  if (
    !record ||
    !Number.isInteger(record.w) ||
    !Number.isInteger(record.l) ||
    record.w < 0 ||
    record.l < 0
  ) {
    throw new TypeError("completed season requires a valid user-team record");
  }
  const championId = stringOrNull(season.playoffs?.championId);
  const finals = season.playoffs?.finals;
  const finalist =
    finals?.high?.id === teamId || finals?.low?.id === teamId;
  const finish =
    championId === teamId
      ? "champion"
      : finalist
        ? "finals"
        : userReachedPlayoffs(season, teamId)
          ? "playoffs"
          : "lottery";
  const summary = {
    year: isFiniteYear(season.year) ? season.year : null,
    teamId,
    teamName:
      stringOrNull(season.teams?.[teamId]?.name)
      || stringOrNull(season.league?.labels?.[teamId])
      || teamId,
    record: { w: record.w, l: record.l },
    championId,
    finish,
    awards: {
      mvp: compactAward(season.awards?.mvp),
      dpoy: compactAward(season.awards?.dpoy),
      roy: compactAward(season.awards?.roy),
      finalsMvp: compactFinalsMvp(season.finalsMvp),
    },
    transactions: compactTransactions(season, includeLegacyTransactions),
  };
  // 只有本队夺冠的赛季才长出 trophy 键；其余赛季形状与旧版完全一致。
  const trophy = buildChampionshipTrophy(season, teamId);
  if (trophy) summary.trophy = trophy;
  return summary;
}

function appendSeasonCompletedEvent(history, year) {
  const cleanHistory = asArray(history);
  const existing = cleanHistory.find(
    (event) => event?.type === "season-completed" && event.year === year,
  );
  const events = cleanHistory.filter(
    (event) => !(event?.type === "season-completed" && event.year === year),
  );
  const event = {
    ...(existing || {}),
    type: "season-completed",
    year,
    at: isFiniteYear(year) ? year * 10000 - 1 : 0,
  };
  const draftIndex = events.findIndex(
    (entry) =>
      entry?.year === year &&
      (entry.type === "draft-opened" || entry.type === "draft-completed"),
  );
  if (draftIndex < 0) return [...events, event];
  return [
    ...events.slice(0, draftIndex),
    event,
    ...events.slice(draftIndex),
  ];
}

export function prepareCareerOffseason(career) {
  requireCareer(career);
  requireSeason(career.season);
  if (career.season.phase !== "done") {
    throw new Error("career season must be done before preparing the offseason");
  }
  if (!career.management || typeof career.management !== "object") {
    throw new Error("managed career data is required for staged offseason preparation");
  }
  const year = career.season.year;
  if (!isFiniteYear(year)) {
    throw new TypeError("season year must be a finite number");
  }
  if (
    asArray(career.management.seasonHistory).some(
      (summary) => summary?.year === year,
    )
  ) {
    throw new Error(`season summary for ${year} already exists`);
  }

  const working = structuredClone(career);
  // R89: make sure the season carries its Finals MVP before the summary is taken,
  // so old saves (Finals played before the Finals board existed) still record one
  // via the Finals All-Team fallback.
  if (!working.season.finalsMvp) working.season.finalsMvp = computeFinalsMvp(working.season);
  const summary = annualSummary(working.season, {
    includeLegacyTransactions:
      asArray(working.management?.seasonHistory).length === 0,
  });
  working.management = careerManagement(working);
  working.management.seasonHistory.push(summary);
  working.history = appendSeasonCompletedEvent(working.history, year);
  if (
    working.management.draft?.status === "complete" &&
    working.management.draft.year === year
  ) {
    return {
      ...working,
      phase: "draft",
    };
  }
  const drafted = beginCareerDraft(working);
  return {
    ...drafted,
    phase: "draft",
  };
}

export function completeCareerOffseason(career) {
  requireCareer(career);
  requireSeason(career.season);
  const draft = career.management?.draft;
  const year = career.season.year;
  if (career.phase !== "draft") {
    throw new Error("career must be in the draft phase before completing the offseason");
  }
  if (!draft || draft.status !== "complete" || draft.year !== year) {
    throw new Error("current-year draft must be complete before completing the offseason");
  }
  if (
    !asArray(career.management?.seasonHistory).some(
      (summary) => summary?.year === year,
    )
  ) {
    throw new Error("current-year season summary is required");
  }
  // B330: reject an invalid executable stored plan before reconcile drops
  // it (B328) and before anything mutates; non-rostered and manual-shadowed
  // stored plans stay prune/override cases, not errors.
  validateExecutableDevelopmentPlans(career);
  // B274: promises are judged on this season's minutes BEFORE the growth rules read morale, and before the stat rows reset.
  const reconciled = reconcileDevelopmentPlans(settleRecruiting(settleLockerRoom(career)));
  validateDevelopmentPlans(reconciled);

  const working = structuredClone(reconciled);
  // GM4-S1: who answers what is decided from this season's real numbers NOW, before anything ages or resets (a career without the rule gets nothing).
  const rollover = contractsOn(working) ? startRollover(working) : null;
  const result = advanceLeagueOffseason(working.season, {
    developmentPlans: working.management.developmentPlans || {},
    growth: working.management.growth || {},
    contracts: rollover ?? undefined,
  });
  if (!result.ok) {
    throw new Error(result.reason || "failed to complete offseason");
  }
  if (rollover) {
    finishRollover(working, rollover, year);
    // B400: the men who walked (from any club) are the market; the window settles before the first game of the new season.
    openFreeAgency(working, rollover);
  }
  // This season's growth is now baked into next year's cards (the carried share); start clean.
  working.management.growth = {};
  // What a player LEARNED stays on his card (advancePlayerOneYear carries skills over); every streak starts over.
  working.management.epiphany = rolloverEpiphany(working.management.epiphany);
  // Team games start from zero again: last year's "last talked at game N" must not silence this year's talks.
  if (working.management.lockerRoom) working.management.lockerRoom = { ...working.management.lockerRoom, talks: {} };
  const pruned = pruneDevelopmentPlans(working);
  return {
    result,
    career: {
      ...pruned,
      phase: "regular",
      history: [
        ...asArray(pruned.history),
        {
          type: "offseason-completed",
          year,
          nextYear: working.season.year,
          at: year * 10000 + 2,
        },
      ],
    },
  };
}

function withCompletedDraft(career, draft, management, history) {
  if (
    draft.status !== "complete" ||
    asArray(management.draftHistory).some(
      (entry) => entry?.year === draft.year && entry.seed === draft.seed,
    )
  ) {
    return { ...career, management: { ...management, draft }, history };
  }
  const compactDraft = compactCompletedDraft(draft);
  return {
    ...career,
    management: {
      ...management,
      draft: compactDraft,
      draftHistory: [...asArray(management.draftHistory), structuredClone(compactDraft)],
    },
    history: [
      ...history,
      {
        type: "draft-completed",
        year: draft.year,
        selections: asArray(draft.selections).length,
        at: draft.year * 10000 + 1,
      },
    ],
  };
}

/**
 * Career wrappers are immutable. Draft selections intentionally mutate the
 * nested season rosters for compatibility with the existing season engines.
 */
export function beginCareerDraft(input) {
  requireCareer(input);
  requireSeason(input.season);
  // Taking part in the draft is the GM's pick or the coach's suggestion:
  // the GM executes, the coach suggests and the front office executes
  // (suggestCareerDraftPick). A role with neither cannot open the draft.
  if (!canDo(input, "draft") && !canDo(input, "suggestDraft")) {
    requireCapability(input, "draft");
  }
  // An older save may have traded picks as per-club tokens; bring its ledger up to date first so the
  // draft sees those trades even if the trade market was never opened. The result is carried in the
  // returned career, so this happens once.
  const career = { ...input, season: withPickLedger(input.season) };
  if (career.season.phase !== "done") {
    throw new Error("career season must be done before beginning the draft");
  }
  if (career.management?.draft?.status === "in_progress") {
    throw new Error("career already has an active incomplete draft");
  }
  if (
    career.management?.draft?.status === "complete" &&
    career.management.draft.year === career.season.year
  ) {
    throw new Error("career draft for this season is already completed");
  }

  const seed = careerDraftSeed(career);
  // Traded picks change who owns which slot: build the pick list from the
  // season's ownership map (set by pick swaps during the season).
  const picks = applyPickOwnership(
    buildNaturalPicks(career.season),
    career.season?.pickOwnership?.[career.season.year],
  );
  // Career drafts are two rounds: round 2 extends the same draft state
  // (same year, same ownership map) when round 1 completes. B271: career drafts are scouted (the board shows the front
  // office's bands and the CPU drafts on the public read, js/engine/draftScouting.js).
  const created = createDraftState({ season: career.season, seed, picks, rounds: 2, scouting: SCOUTING_RULE });
  const draft = advanceDraftToUserPick(created, career.season);
  const management = careerManagement(career);
  const history = [
    ...asArray(career.history),
    {
      type: "draft-opened",
      year: draft.year,
      order: [...draft.order],
      at: draft.year * 10000,
    },
  ];
  return withCompletedDraft(career, draft, management, history);
}

export function makeCareerDraftPick(career, prospectId, options = {}) {
  requireCareer(career);
  requireSeason(career.season);
  // Executing a pick is the GM's job — a coach's attempt refuses here,
  // at the operation, not at the button (suggestCareerDraftPick is the
  // coach's path).
  requireCapability(career, "draft");
  const draft = career.management?.draft;
  if (!draft || draft.status !== "in_progress") {
    throw new Error("career requires an active draft in progress");
  }
  if (!Array.isArray(draft.order) || draft.order[draft.currentPick] !== career.season.userTeamId) {
    throw new Error("draft pick is not the user's turn");
  }

  const selected = selectDraftProspect(
    draft,
    career.season,
    prospectId,
    options,
  );
  const advanced = advanceDraftToUserPick(selected, career.season);
  const management = careerManagement(career);
  return withCompletedDraft(
    career,
    advanced,
    management,
    [...asArray(career.history)],
  );
}

/** R89: give up the user's current pick (see forfeitDraftPick). Mirrors makeCareerDraftPick. */
export function forfeitCareerDraftPick(career) {
  requireCareer(career);
  requireSeason(career.season);
  requireCapability(career, "draft");
  const draft = career.management?.draft;
  if (!draft || draft.status !== "in_progress") {
    throw new Error("career requires an active draft in progress");
  }
  if (!Array.isArray(draft.order) || draft.order[draft.currentPick] !== career.season.userTeamId) {
    throw new Error("draft pick is not the user's turn");
  }
  const forfeited = forfeitDraftPick(draft, career.season);
  const advanced = advanceDraftToUserPick(forfeited, career.season);
  const management = careerManagement(career);
  return withCompletedDraft(
    career,
    advanced,
    management,
    [...asArray(career.history)],
  );
}

/**
 * Coach suggest-only draft (ADR-006): record the suggestion, then let
 * the front office execute this slot — the suggested prospect when it is
 * still on the board, else the engine's cpuScore-best (frontOfficePick).
 * The draft advances exactly as a manual pick would, so the coach can
 * suggest again at the next user slot and the offseason can complete
 * without the coach ever executing a pick. `prospectId` null means "no
 * suggestion — front office decides". Suggestions live in the additive
 * optional `management.draftSuggestions` list ({prospectId, pick, year}).
 */
export function suggestCareerDraftPick(career, prospectId = null) {
  requireCareer(career);
  requireSeason(career.season);
  requireCapability(career, "suggestDraft");
  const draft = career.management?.draft;
  if (!draft || draft.status !== "in_progress") {
    throw new Error("career requires an active draft in progress");
  }
  if (!Array.isArray(draft.order) || draft.order[draft.currentPick] !== career.season.userTeamId) {
    throw new Error("draft pick is not the user's turn");
  }
  if (prospectId !== null && typeof prospectId !== "string") {
    throw new TypeError("prospectId must be a string or null");
  }
  const suggestions = [...asArray(career.management?.draftSuggestions)];
  if (prospectId) {
    if (!asArray(draft.prospects).some((p) => p?.prospectId === prospectId)) {
      throw new Error(`prospect "${prospectId}" is not available`);
    }
    suggestions.push({ prospectId, pick: draft.currentPick, year: draft.year });
  }
  const picked = frontOfficePick(draft, career.season, prospectId);
  const selected = selectDraftProspect(draft, career.season, picked);
  const advanced = advanceDraftToUserPick(selected, career.season);
  const management = careerManagement(career);
  management.draftSuggestions = suggestions;
  return withCompletedDraft(
    career,
    advanced,
    management,
    [...asArray(career.history)],
  );
}
