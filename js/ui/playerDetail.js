/**
 * Player Encyclopedia — B198 BIO-3 first slice: the player detail page.
 *
 * Four tabs on one detail view (docs/implementation/player-encyclopedia-design.md):
 *   生涯简介 / 赛季履历 / 荣誉高光 / 我的卡片.
 *
 * History data comes ONLY from js/data/playerBiography.js (BIO-1, derived from
 * roster.json); My Card data comes ONLY from the account/card already in hand
 * (stars = card.mergeLevel / cardMods merges, souls = gacha.souls[bref],
 * skills = the card's own skill list). No GameSim change, no save writes, no
 * new localStorage keys, no invented honors / birthplaces / draft info /
 * height / weight / prose (BIO-2 owns prose; the honors dataset does not
 * exist yet, so the Honors tab says so honestly).
 *
 * Entry point (this slice): the collection screen only — tapping a card face
 * opens the detail view. The draw/discovery entry is a later slice.
 *
 * Pure HTML builders (playerDetailHtml + the four tab builders) plus a
 * controller (createPlayerDetailView) built on the shared Screen Shell
 * (screenShell.js), following the Legacy Museum pattern. Tab switching
 * re-renders the cached model — it never re-fetches the roster or mutates
 * anything. The biography index is built once (fetchRosterJson, the same
 * lazy pattern rebornView / careerInboxView use) and then reused.
 */
import { MAX_STARS } from "../data/gacha.js";
import {
  biographyFor,
  biographyIndexReady,
  buildBiographyIndex,
  seasonLinesFor,
} from "../data/playerBiography.js";
import { skillChipsHtml } from "../data/skills.js";
import { cleanHighlights } from "../engine/highlights.js";
import { highlightLineHtml } from "./reborn/highlightView.js";
import { opponentLabel } from "./opponentLabel.js";
import { esc } from "../core/html.js";
import { TL } from "../i18n.js";
import { careerPhaseLabelL, playerCardFaceHtml } from "./playerCard.js";
import { mountScreen } from "./screenShell.js";

/** "Label：value" in Chinese, "Label: value" in English (a full-width colon next to Latin text is wrong punctuation). */
const colon = (lang) => (lang === "en" ? ": " : "：");

/** Tab ids, in display order. */
export const PLAYER_DETAIL_TABS = Object.freeze(["bio", "seasons", "honors", "card"]);
export const PLAYER_DETAIL_TITLE = Object.freeze({ zh: "球员详情", en: "Player Detail" });

const TAB_LABEL = {
  bio: ["生涯简介", "Bio"],
  seasons: ["赛季履历", "Seasons"],
  honors: ["荣誉高光", "Honors"],
  card: ["我的卡片", "My Card"],
};

/** Localized labels for biographyFor's `unknown` keys — shown, never filled in. */
const UNKNOWN_LABEL = {
  honors: ["荣誉", "Honors"],
  birthplace: ["出生地", "Birthplace"],
  draft: ["选秀", "Draft"],
  height: ["身高", "Height"],
  weight: ["体重", "Weight"],
  birthYear: ["出生年份", "Birth year"],
  steals: ["抢断", "Steals"],
  blocks: ["盖帽", "Blocks"],
  turnovers: ["失误", "Turnovers"],
};

/** [careerTotals key, zh, en, careerAverages key] per stat row. */
const STAT_ROWS = [
  ["pts", "得分", "Points", "ppg"],
  ["reb", "篮板", "Rebounds", "rpg"],
  ["ast", "助攻", "Assists", "apg"],
  ["stl", "抢断", "Steals", "spg"],
  ["blk", "盖帽", "Blocks", "bpg"],
  ["tov", "失误", "Turnovers", "tpg"],
];

const fmtInt = (v) => Number(v).toLocaleString("en-US");
/** One stat cell: a real number, or an honest "unknown" — never 0 for unrecorded stats. */
const statCell = (value, lang, fmt = (v) => String(v)) =>
  value == null
    ? `<span class="pd-unknown-val">${TL(lang, "未知", "Unknown")}</span>`
    : esc(fmt(value));

/**
 * The detail model for one person. `card` is the owned season card (or null
 * when the player is not owned / the view was opened by bref only); `ovr`
 * is the already-computed OVR to display for that card. History fields come
 * from BIO-1 only; owned/stars/souls come from the account only.
 */
export function buildPlayerDetailModel({ bref, card = null, ovr = null, account = null, highlights = null } = {}) {
  const key = String(card?.bref || bref || "").toLowerCase();
  const bio = key ? biographyFor(key) : null;
  const lines = key ? seasonLinesFor(key) : null;
  const owned = !!(card && account && Array.isArray(account.playerIds) && account.playerIds.includes(card.id));
  const stars = owned
    ? Math.min(MAX_STARS, Math.max(0, Math.floor(card.mergeLevel ?? account.cardMods?.[card.id]?.merges ?? 0) || 0))
    : 0;
  const souls = owned ? (account.gacha?.souls?.[key] || 0) : 0;
  // B183 slices 2–3 + 5: the last five games live with each mode, not on the collection card (the My
  // Team season copy, the gold-challenge run copy, the hosted league's own account state keyed by card
  // id) — the caller hands those rows in (`highlights`: one section per mode,
  // `{ source: "myteam" | "gold" | "hosted", rows }`; a bare row array is the slice-2 My Team shape).
  // A card that carries its own rows (opened from a mode roster) is read directly. Corrupt/foreign
  // rows are dropped, never shown; a mode with no rows gets no section.
  const sections = (Array.isArray(highlights) && highlights.some((s) => s && typeof s === "object" && "source" in s)
    ? highlights
    : [{ source: "myteam", rows: highlights ?? card?.highlights }])
    .map((s) => ({ source: s?.source === "gold" || s?.source === "hosted" ? s.source : "myteam", rows: cleanHighlights(s?.rows) }))
    .filter((s) => s.rows.length);
  return {
    bref: key, bio, lines, card: card || null, ovr: ovr ?? null, owned, stars, souls,
    highlights: sections[0]?.rows || [], highlightSections: sections,
  };
}

/** Tab 1 — 生涯简介: BIO-1 biography (span / teams / phase / nickname / birth year / gp-weighted totals & averages / unknown list). No prose (BIO-2). */
export function bioTabHtml(model, lang = "zh") {
  const bio = model?.bio;
  if (!bio) return `<p class="mw-empty">${TL(lang, "暂无该球员的生涯档案。", "No career profile for this player yet.")}</p>`;
  const face = model.card && model.ovr != null ? playerCardFaceHtml(model.card, { ovr: model.ovr, lang }) : "";
  const totals = bio.careerTotals || {};
  const avgs = bio.careerAverages || {};
  const rows = STAT_ROWS.map(([totalKey, zh, en, avgKey]) =>
    `<tr><th scope="row">${TL(lang, zh, en)}</th><td>${statCell(totals[totalKey], lang, fmtInt)}</td><td>${statCell(avgs[avgKey], lang)}</td></tr>`,
  ).join("");
  const unknown = (bio.unknown || [])
    .map((key) => {
      const label = UNKNOWN_LABEL[key];
      return `<span class="pd-chip pd-chip--muted">${esc(label ? TL(lang, label[0], label[1]) : key)}</span>`;
    })
    .join("");
  const span = TL(lang, `${bio.firstSeason}–${bio.lastSeason} · ${bio.seasonCount} 个赛季`, `${bio.firstSeason}–${bio.lastSeason} · ${bio.seasonCount} season(s)`);
  const teams = (bio.teams || []).join(" · ");
  const phase = bio.careerPhaseLabel ? careerPhaseLabelL(bio.careerPhaseLabel, lang) : "";
  const nickname = bio.nickname ? ` <span class="pd-nickname">${esc(bio.nickname)}</span>` : "";
  const birth = bio.birthYear != null
    ? `<p class="pd-line">${TL(lang, `出生于 ${bio.birthYear} 年`, `Born ${bio.birthYear}`)}</p>`
    : "";
  return `<div class="pd-bio">
    ${face ? `<div class="pd-face">${face}</div>` : ""}
    <h3 class="pd-name">${esc(bio.name)}${nickname}</h3>
    <p class="pd-line">${esc(span)}</p>
    ${teams ? `<p class="pd-line">${TL(lang, "效力球队", "Teams")}${colon(lang)}${esc(teams)}</p>` : ""}
    ${phase ? `<p class="pd-line">${TL(lang, "生涯阶段", "Career phase")}${colon(lang)}${esc(phase)}</p>` : ""}
    ${birth}
    <table class="pd-stats">
      <thead><tr><th scope="col"></th><th scope="col">${TL(lang, "生涯总计", "Career total")}</th><th scope="col">${TL(lang, "场均", "Per game")}</th></tr></thead>
      <tbody>
        <tr><th scope="row">${TL(lang, "出场", "Games")}</th><td>${statCell(totals.gp, lang, fmtInt)}</td><td>—</td></tr>
        ${rows}
      </tbody>
    </table>
    ${unknown ? `<p class="pd-line">${TL(lang, "未知", "Unknown")}${colon(lang)}</p><p class="pd-chips">${unknown}</p>` : ""}
    <p class="pd-note">${TL(lang, "生涯总计按 roster.json 赛季数据加权求和；场均数据保留 1 位小数，合计与现实生涯总计或有几分出入。", "Career totals are gp-weighted sums of the roster.json season rows; per-game figures are rounded to 1 decimal, so totals may differ slightly from real-world career totals.")}</p>
  </div>`;
}

/** Tab 2 — 赛季履历: seasonLinesFor rows, ascending; pre-1974 spg/bpg and pre-1978 tpg render as unknown, never 0. */
export function seasonsTabHtml(model, lang = "zh") {
  const lines = model?.lines;
  if (!lines || !lines.length) return `<p class="mw-empty">${TL(lang, "暂无该球员的赛季履历。", "No season record for this player yet.")}</p>`;
  const blocks = lines.map((line) => {
    const age = line.age != null
      ? TL(lang, `${line.age}岁${line.ageEstimated ? "（估算）" : ""}`, `${line.age} yrs${line.ageEstimated ? " (est.)" : ""}`)
      : null;
    const head = [line.season, line.team, line.pos, age].filter((v) => v != null && v !== "").join(" · ");
    const rookie = line.isRookieSeason === true
      ? ` <span class="pd-chip">${TL(lang, "新秀赛季", "Rookie season")}</span>`
      : "";
    const stats = [
      [TL(lang, "出场", "GP"), line.gp],
      [TL(lang, "场均分钟", "MPG"), line.mpg],
      [TL(lang, "得分", "PTS"), line.ppg],
      [TL(lang, "篮板", "REB"), line.rpg],
      [TL(lang, "助攻", "AST"), line.apg],
      [TL(lang, "抢断", "STL"), line.spg],
      [TL(lang, "盖帽", "BLK"), line.bpg],
      [TL(lang, "失误", "TOV"), line.tpg],
    ].map(([label, value]) =>
      `<span class="pd-stat"><b>${value == null ? TL(lang, "未知", "Unknown") : esc(String(value))}</b><span>${esc(label)}</span></span>`,
    ).join("");
    const pct = (v) => (v == null ? null : `${Math.round(v * 1000) / 10}%`);
    const shooting = [line.fg, line.tp, line.ft].map(pct);
    const shootingLine = shooting.every((v) => v == null)
      ? ""
      : `<p class="pd-line pd-shooting">${TL(lang, "命中率", "FG")} ${shooting[0] ?? TL(lang, "未知", "Unknown")} · ${TL(lang, "三分", "3P")} ${shooting[1] ?? TL(lang, "未知", "Unknown")} · ${TL(lang, "罚球", "FT")} ${shooting[2] ?? TL(lang, "未知", "Unknown")}</p>`;
    return `<section class="pd-season" data-pd-season="${esc(String(line.season))}">
      <div class="pd-season-head"><strong>${esc(head)}</strong>${rookie}</div>
      <div class="pd-stat-grid">${stats}</div>
      ${shootingLine}
    </section>`;
  }).join("");
  return `<div class="pd-seasons">${blocks}</div>`;
}

/** Tab 3 — 荣誉高光: no honors dataset exists yet — honest unknown, never invented. Career honors and current-card-season honors are kept separate. */
export function honorsTabHtml(model, lang = "zh") {
  const cardLine = model?.card
    ? `<p class="pd-line">${TL(lang, "本卡", "This card")}${colon(lang)}${esc([model.card.season, model.card.teamLabel || model.card.team, model.card.pos].filter(Boolean).join(" · "))}</p>`
    : "";
  return `<div class="pd-honors">
    <section class="pd-section">
      <h3>${TL(lang, "生涯荣誉", "Career honors")}</h3>
      <p class="mw-empty">${TL(lang, "暂无已核实的历史荣誉数据。", "No verified historical honors data yet.")}</p>
      <p class="pd-note">${TL(lang, "历史荣誉数据集尚未入库，需外部收集核实后才能展示；这里不会凭印象补写。", "The historical honors dataset has not been collected and verified yet, so nothing is shown here rather than guessed.")}</p>
    </section>
    <section class="pd-section">
      <h3>${TL(lang, "本赛季卡片荣誉", "This card's season honors")}</h3>
      ${cardLine}
      <p class="mw-empty">${TL(lang, "本卡暂无游戏内荣誉记录。", "No in-game honor record for this card.")}</p>
      <p class="pd-note">${TL(lang, "游戏内荣誉记在各自模式里（赛季奖项、Reborn 季后赛荣誉），不记在收藏卡上；生涯荣誉与当季荣誉分开存放，互不混淆。", "In-game honors live in their own modes (season awards, Reborn playoff honors), not on a collection card; career honors and season honors are kept separate.")}</p>
    </section>
  </div>`;
}

/** Tab 4 — 我的卡片: the owned card's stars / souls / skills from account data; not-owned players say so honestly. */
export function cardTabHtml(model, lang = "zh") {
  const card = model?.card;
  if (!model?.owned || !card) {
    return `<div class="pd-card">
      <p class="mw-empty">${TL(lang, "尚未拥有该球员的卡片。", "You don't own a card of this player yet.")}</p>
      <p class="pd-note">${TL(lang, "抽到该球员的卡后，这里会显示星级、球魂与技能。", "Once you pull a card of this player, its stars, souls and skills will show here.")}</p>
    </div>`;
  }
  const stars = "★".repeat(model.stars) + "☆".repeat(Math.max(0, MAX_STARS - model.stars));
  const chips = skillChipsHtml(card, lang);
  const identity = [card.season, card.teamLabel || card.team, card.pos].filter(Boolean).join(" · ");
  // B183 slices 2–3 + 5 reader: facts first, the type's name second, never a grade — the Reborn panel's
  // own line renderer, fed the stored rows, one section per mode that has any (My Team season, gold
  // challenge, hosted league). Hosted rows store the opponent key ("CHI|1996"); it is labelled per
  // language at render, like the hosted panel does. Steady and DNP rows are shown as they are; no
  // games yet in any mode says so.
  const sections = model.highlightSections?.length
    ? model.highlightSections
    : model.highlights?.length ? [{ source: "myteam", rows: model.highlights }] : [];
  const recentHtml = sections.length
    ? sections.map((s) => `
    <section class="pd-section" data-testid="pd-highlights" data-source="${s.source}">
      <h3>${s.source === "gold"
        ? TL(lang, "最近五场（金币晋级赛）", "Last five games (Gold Ladder)")
        : s.source === "hosted"
          ? TL(lang, "最近五场（托管联赛）", "Last five games (Hosted League)")
          : TL(lang, "最近五场（我的赛季）", "Last five games (My Team season)")}</h3>
      <ul class="pd-highlights">${s.rows.map((h) => highlightLineHtml(s.source === "hosted" ? { ...h, opp: opponentLabel(h.opp, lang) } : h, lang)).join("")}</ul>
    </section>`).join("")
    : `
    <section class="pd-section" data-testid="pd-highlights">
      <h3>${TL(lang, "最近五场", "Last five games")}</h3>
      <p class="mw-empty">${TL(lang, "还没有最近五场记录——在「我的赛季」、金币晋级赛或托管联赛里打完比赛后会出现在这里。", "No last-five record yet — it appears here once this card plays My Team season, Gold Ladder or Hosted League games.")}</p>
    </section>`;
  return `<div class="pd-card">
    <p class="pd-line"><strong>${esc(card.name)}</strong>${identity ? ` · ${esc(identity)}` : ""}${model.ovr != null ? ` · OVR ${esc(String(model.ovr))}` : ""}</p>
    <p class="pd-line">${TL(lang, "星级", "Stars")}${colon(lang)}<span class="pd-stars" aria-label="${model.stars}/${MAX_STARS}">${stars}</span> ${model.stars}/${MAX_STARS}</p>
    <p class="pd-line">${TL(lang, "球魂", "Souls")}${colon(lang)}${esc(String(model.souls))}</p>
    <div class="pd-skills">${chips || `<span class="pd-unknown-val">${TL(lang, "暂无技能", "No skills yet")}</span>`}</div>${recentHtml}
  </div>`;
}

/** The full detail view: tab bar + the active tab's panel. Unknown tab ids fall back to bio. */
export function playerDetailHtml(model, lang = "zh", activeTab = "bio") {
  if (!model?.bio && !model?.card) return `<p class="mw-empty">${TL(lang, "找不到该球员的档案。", "No profile found for this player.")}</p>`;
  const tab = PLAYER_DETAIL_TABS.includes(activeTab) ? activeTab : "bio";
  const tabs = PLAYER_DETAIL_TABS.map((t) => {
    const label = TAB_LABEL[t];
    return `<button type="button" class="pd-tab${t === tab ? " is-active" : ""}" data-pd-tab="${t}" role="tab" aria-selected="${t === tab}">${esc(TL(lang, label[0], label[1]))}</button>`;
  }).join("");
  const body = tab === "bio" ? bioTabHtml(model, lang)
    : tab === "seasons" ? seasonsTabHtml(model, lang)
    : tab === "honors" ? honorsTabHtml(model, lang)
    : cardTabHtml(model, lang);
  return `<div class="pd-detail"><div class="pd-tabs" role="tablist">${tabs}</div><div class="pd-panel" role="tabpanel">${body}</div></div>`;
}

export function createPlayerDetailView({ getLang, getAccount, getHighlights, show, goBack, ensureBiographyIndex } = {}) {
  const lang = () => (typeof getLang === "function" ? getLang() : "zh");
  let shell = null;
  let tabListenerBound = false;
  let current = null;
  let activeTab = "bio";
  let model = null;
  let indexPromise = null;

  /** Build the BIO-1 index once; later opens and tab switches reuse it. */
  async function ensureIndexReady() {
    if (biographyIndexReady()) return;
    if (typeof ensureBiographyIndex === "function") {
      await ensureBiographyIndex();
      return;
    }
    if (!indexPromise) {
      indexPromise = (async () => {
        const { fetchRosterJson } = await import("../data/rosterCache.js");
        const { data } = await fetchRosterJson("./js/data/roster.json");
        buildBiographyIndex(data?.players || []);
      })();
    }
    await indexPromise;
  }

  function render() {
    if (!shell || !model) return;
    shell.body.innerHTML = playerDetailHtml(model, lang(), activeTab);
  }

  /** Mount once (boot) so the screen registry has the element; open() only renders. */
  function mount() {
    shell ||= mountScreen({ id: "player-detail", title: PLAYER_DETAIL_TITLE, getLang: lang, onBack: () => goBack?.(), onRelocalize: render });
    if (!tabListenerBound) {
      tabListenerBound = true;
      shell.body.addEventListener("click", (event) => {
        const btn = event.target?.closest?.("[data-pd-tab]");
        if (!btn) return;
        selectTab(btn.dataset?.pdTab);
      });
    }
    return shell.el;
  }

  /** Switch tabs on the cached model — no re-fetch, no mutation of anything. */
  function selectTab(tab) {
    if (!PLAYER_DETAIL_TABS.includes(tab) || tab === activeTab || !model) return false;
    activeTab = tab;
    render();
    return true;
  }

  /** Open the detail page for one owned card (or a bref when no card is in hand). A new player resets to the bio tab. */
  async function open({ bref, card, ovr } = {}) {
    mount();
    const account = typeof getAccount === "function" ? getAccount() : null;
    const key = String(card?.bref || bref || "").toLowerCase();
    if (!current || current.bref !== key) activeTab = "bio";
    current = { bref: key, card: card || null, ovr: ovr ?? null, account, highlights: card && typeof getHighlights === "function" ? getHighlights(card) : null };
    await ensureIndexReady();
    model = buildPlayerDetailModel(current);
    render();
    show?.("playerDetail");
  }

  return { mount, open, render, selectTab };
}
