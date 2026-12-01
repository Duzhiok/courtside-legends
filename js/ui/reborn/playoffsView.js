/**
 * Player Reborn — standings and playoffs panels (Playoffs v1). Pure HTML builders: the state comes in, markup comes out; the buttons
 * (`data-po-enter`, `data-po-play`) are wired by rebornView.js. Teams are shown by their code, like the rest of the Reborn screen.
 */
import { esc } from "../../core/html.js";
import { bracketTreeHtml, pathHtml } from "../bracketTree.js";
import { clubCode } from "../../reborn/clubLabel.js";
import { leagueStandings } from "../../reborn/league.js";
import { ROUND_NAMES, involves, nextUserGame, userRun } from "../../reborn/playoffs.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const roundName = (round, lang) => ROUND_NAMES[round - 1]?.[lang === "en" ? "en" : "zh"] || "";

/** The league table: each conference's top eight (the playoff field), the player's club always shown. Empty when the league was never simulated. */
export function standingsHtml({ reborn, year, lang = "zh" } = {}) {
  if (!reborn?.league || reborn.league.year !== year) return "";
  const st = leagueStandings(reborn, year);
  const me = reborn.player.teamId;
  const conf = (key, label) => {
    const ids = st[key];
    const shown = ids.slice(0, 8);
    if (ids.indexOf(me) >= 8) shown.push(me);
    const rows = shown.map((id) => {
      const r = st.rows[id];
      return `<tr class="${id === me ? "reborn-standing-me" : ""}${r.confRank === 8 ? " reborn-standing-cut" : ""}"><td>${r.confRank}</td><td>${esc(clubCode(id, year))}</td><td>${r.w}-${r.l}</td></tr>`;
    });
    return `<div class="reborn-standing-conf"><h4>${label}</h4><table class="reborn-standing-table"><tbody>${rows.join("")}</tbody></table></div>`;
  };
  const pace = st.complete ? "" : ` <span class="tiny">(${L("进行中", "in progress", lang)})</span>`;
  return `<details class="reborn-standings"><summary>${L("联盟积分榜", "League standings", lang)}${pace}</summary>${conf("east", L("东部", "East", lang))}${conf("west", L("西部", "West", lang))}<p class="tiny">${L("每个分区前 8 名进入季后赛（无附加赛）。", "The top 8 of each conference make the playoffs (no Play-In).", lang)}</p></details>`;
}

const seedText = (po, id) => `${po.seedOf[id] ? `(${po.seedOf[id]}) ` : ""}${clubCode(id, po.year)}`;
const seedLabel = (po, id) => esc(seedText(po, id));

/**
 * The playoff state as the shared bracket views want it (js/ui/bracketTree.js): one column per round, a series is one
 * "game" whose score is the running series score, and the player's own road. Pure: reads the state, invents nothing.
 */
export function playoffsBracketData(po, lang = "zh") {
  const next = nextUserGame(po)?.seriesId ?? null;
  const byId = new Map(po.series.map((s) => [s.id, s]));
  // A series whose teams are not both set yet still has the winners of the feeders that are decided: show them (CHI vs TBD).
  const sides = (s) => {
    if (s.high && s.low) return [s.high, s.low];
    const known = (s.feeds || []).map((f) => byId.get(f)?.winner).filter(Boolean);
    return [known[0] || null, known[1] || null];
  };
  const confName = { east: lang === "en" ? "East" : "东部", west: lang === "en" ? "West" : "西部" };
  const rounds = ROUND_NAMES.map((_, i) => ({
    name: roundName(i + 1, lang),
    games: po.series.filter((s) => s.round === i + 1).map((s) => {
      const [a, b] = sides(s);
      return {
        id: s.id, feeds: s.feeds, group: confName[s.conf] || "", a, b, winner: s.winner || null,
        score: s.winsHigh + s.winsLow > 0 ? `${s.winsHigh}-${s.winsLow}` : null,
        yours: a === po.userId || b === po.userId, next: s.id === next,
      };
    }),
  })).filter((r) => r.games.length);
  const run = userRun(po)?.series || [];
  const steps = run.map((r) => ({ name: roundName(r.round, lang), state: r.won === true ? "won" : r.won === false ? "lost" : "next", score: `${r.wins}-${r.losses}` }));
  if (po.status === "active") for (let r = (run.at(-1)?.round || 0) + 1; r <= ROUND_NAMES.length; r++) steps.push({ name: roundName(r, lang), state: "todo" });
  return { rounds, steps };
}

const roundExit = (po) => userRun(po)?.series.at(-1)?.round || 0;

/** The playoffs of the season: the way in, the series the player is in, his next game, or where his run ended. */
export function playoffsPanelHtml({ reborn, year, lang = "zh", busy = false, progress = false } = {}) {
  const po = reborn?.playoffs?.year === year ? reborn.playoffs : null;
  if (!po) {
    const note = progress ? `<p class="reborn-ff-progress">${L("正在补算联盟赛程……", "Catching up the league schedule…", lang)}</p>` : "";
    return `<section class="reborn-playoffs"><h3>${L("常规赛结束", "Regular season over", lang)}</h3><p>${L("82 场打完，联盟战绩已定。进入季后赛。", "All 82 games are in and the league table is set. On to the playoffs.", lang)}</p>${note}<button type="button" class="btn" data-po-enter="1" ${busy ? "disabled" : ""}>${L("进入季后赛", "Enter the playoffs", lang)}</button></section>`;
  }
  if (po.status === "unavailable") {
    return `<section class="reborn-playoffs"><h3>${L("季后赛", "Playoffs", lang)}</h3><p>${L("这个赛季没有完整的联盟数据，无法进行季后赛。", "This season has no complete league data, so there are no playoffs.", lang)}</p></section>`;
  }
  const mine = po.series.filter((s) => s.high && involves(s, po.userId));
  const data = playoffsBracketData(po, lang);
  const bracket = bracketTreeHtml({ rounds: data.rounds, youId: po.userId, label: (id) => seedText(po, id), lang });
  const road = pathHtml({ steps: data.steps, lang });
  const champ = po.championId ? `<p>${L("本季总冠军", "Champions", lang)}：<strong>${esc(clubCode(po.championId, po.year))}</strong></p>` : "";
  if (po.status === "missed") {
    return `<section class="reborn-playoffs"><h3>${L("季后赛", "Playoffs", lang)}</h3><p>${L("你的球队没有进入季后赛，赛季到此结束。", "Your team missed the playoffs. The season ends here.", lang)}</p>${champ}${road}<details><summary>${L("季后赛对阵", "Bracket", lang)}</summary>${bracket}</details></section>`;
  }
  if (po.status === "eliminated") {
    const out = roundName(roundExit(po), lang);
    return `<section class="reborn-playoffs"><h3>${L("季后赛", "Playoffs", lang)}</h3><p>${L(`你的球队在${out}被淘汰。`, `Your team was eliminated in the ${out}.`, lang)}</p>${champ}${road}<details><summary>${L("季后赛对阵", "Bracket", lang)}</summary>${bracket}</details></section>`;
  }
  if (po.status === "champion") {
    const h = (reborn.honors || []).find((x) => x.id === `champion:${year}`);
    const f = h?.contribution.finals;
    const you = f
      ? (f.min > 0
        ? L(`总决赛 ${h.finals.wins}–${h.finals.losses} ${esc(clubCode(h.finals.oppId, h.year))} · 你出场 ${f.played} 场，共 ${f.min} 分钟，${f.pts} 分`, `Finals ${h.finals.wins}–${h.finals.losses} vs ${esc(clubCode(h.finals.oppId, h.year))} · you played ${f.played} games, ${f.min} minutes, ${f.pts} points`, lang)
        : L(`总决赛 ${h.finals.wins}–${h.finals.losses} ${esc(clubCode(h.finals.oppId, h.year))} · 你一分钟都没打上：球队的冠军，不是你打出来的。`, `Finals ${h.finals.wins}–${h.finals.losses} vs ${esc(clubCode(h.finals.oppId, h.year))} · you did not play a minute: the team's title, not one you played for.`, lang))
      : "";
    return `<section class="reborn-playoffs reborn-champion"><h3>${L("总冠军！", "NBA champions!", lang)}</h3><p>${L("你的球队拿下了总冠军。", "Your team won the title.", lang)}</p>${you ? `<p>${you}</p>` : ""}${road}<details open><summary>${L("季后赛对阵", "Bracket", lang)}</summary>${bracket}</details></section>`;
  }
  const g = nextUserGame(po);
  const cur = mine.at(-1);
  const where = g ? (g.homeId === po.userId ? L("主场", "Home", lang) : L("客场", "Away", lang)) : "";
  const head = g
    ? `<p>${roundName(g.round, lang)} · ${seedLabel(po, po.userId)} ${g.userWins}–${g.oppWins} ${seedLabel(po, g.oppId)}${g.titleGame ? ` · <strong>${L("夺冠战！", "Title game!", lang)}</strong>` : ""}</p>`
    : `<p>${cur ? roundName(cur.round, lang) : ""}</p>`;
  const btn = g ? `<button type="button" class="btn" data-po-play="1" ${busy ? "disabled" : ""}>${L(`打季后赛第 ${g.n} 场`, `Play playoff game ${g.n}`, lang)} (${where})</button>` : "";
  return `<section class="reborn-playoffs"><h3>${L("季后赛", "Playoffs", lang)}</h3>${head}${btn}${road}<details><summary>${L("季后赛对阵", "Bracket", lang)}</summary>${bracket}</details></section>`;
}

/** The heading line of a playoff game's report ("Playoffs · First round · game 2 · series 2–1"). Empty for a regular-season report. */
export function playoffReportLine(report, lang = "zh") {
  const po = report?.po, s = report?.playoffs;
  if (!po) return "";
  const score = s ? ` · ${L("系列赛", "series", lang)} ${s.userWins}–${s.oppWins}${s.seriesOver ? (s.seriesWon ? L("，晋级", ", advance", lang) : L("，出局", ", out", lang)) : ""}` : "";
  return `${L("季后赛", "Playoffs", lang)} · ${roundName(po.round, lang)} · ${L(`第 ${po.n} 场`, `game ${po.n}`, lang)}${score}`;
}

const OUTCOME_LABEL = {
  champion: ["夺得总冠军", "won the title"],
  finalist: ["打进总决赛，惜败", "reached the Finals and lost"],
  eliminated: ["季后赛出局", "out in the playoffs"],
  missed: ["未进季后赛", "missed the playoffs"],
};

/** The career-timeline line of a settled playoff season. */
export function playoffsTimelineLine({ event, lang = "zh" } = {}) {
  const label = OUTCOME_LABEL[event?.outcome]?.[lang === "en" ? 1 : 0];
  if (!label) return "";
  const round = event.outcome === "eliminated" || event.outcome === "finalist" ? ` (${roundName(event.round, lang)})` : "";
  const played = event.gp ? L(`，季后赛出战 ${event.gp} 场 ${event.min} 分钟`, `, ${event.gp} playoff games, ${event.min} min`, lang) : "";
  return `<p>${event.year} ${L("赛季", "season", lang)}：${label}${round}${played}</p>`;
}
