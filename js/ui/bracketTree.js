/**
 * Bracket views: PURE html builders, mode-agnostic. They draw a knockout; they know nothing about how a mode
 * seeds, plays or advances it, so the Legends Cup, Gold, My Team, Reborn and the local multi-player cup can all
 * feed them. Everything shown (teams, scores, winners, "next") is read from the data the caller passes in.
 *
 * rounds: [{ name, games: [{ id, a, b, winner, score, yours, next }] }]
 *   a / b    team ids, or null while that slot is still waiting for an earlier game
 *   winner   a team id or null; score "a-b" (a first) or null
 *   yours    one of the two sides is the viewer's team;  next  this is the viewer's next game
 * steps (the viewer's own road): [{ name, state: "won" | "lost" | "next" | "todo", score }]  (score viewer-first)
 */
import { esc } from "../core/html.js";

const T = (lang, zh, en) => (lang === "en" ? en : zh);

const split = (score) => {
  const m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(score || "");
  return m ? [m[1], m[2]] : [null, null];
};

function teamRow(id, pts, game, youId, label, lang) {
  if (id == null) return `<div class="bt-team bt-tbd"><span class="bt-name">${T(lang, "待定", "TBD")}</span></div>`;
  const cls = ["bt-team", game.winner === id ? "is-winner" : "", game.winner && game.winner !== id ? "is-loser" : "", id === youId ? "is-you" : ""]
    .filter(Boolean)
    .join(" ");
  return `<div class="${cls}"><span class="bt-name">${esc(label(id))}</span>${pts == null ? "" : `<b class="bt-pts">${esc(pts)}</b>`}</div>`;
}

const gameHtml = (g, youId, label, lang) => {
  const [pa, pb] = split(g.score);
  const cls = ["bt-game", g.yours ? "is-yours" : "", g.next ? "is-next" : ""].filter(Boolean).join(" ");
  const ids = g.id != null ? ` data-id="${esc(g.id)}"${g.feeds?.length ? ` data-feeds="${esc(g.feeds.join(","))}"` : ""}` : "";
  return `<li class="${cls}"${ids}${g.next ? ' aria-current="step"' : ""}>${teamRow(g.a, pa, g, youId, label, lang)}${teamRow(g.b, pb, g, youId, label, lang)}</li>`;
};

/** A round's games; when they carry a `group` (a conference) each group is its own labelled block, so every column splits the same way. */
function gamesHtml(games, youId, label, lang) {
  const list = (gs) => `<ol class="bt-games">${gs.map((g) => gameHtml(g, youId, label, lang)).join("")}</ol>`;
  if (!games.some((g) => g.group)) return list(games);
  const groups = [];
  for (const g of games) {
    const key = g.group || "";
    (groups.find((x) => x.key === key) || groups[groups.push({ key, games: [] }) - 1]).games.push(g);
  }
  return `<div class="bt-grouped">${groups.map((x) => `<section class="bt-group">${x.key ? `<h6>${esc(x.key)}</h6>` : ""}${list(x.games)}</section>`).join("")}</div>`;
}

/**
 * The whole tree, one column per round. Wrap it in a <details> (or not): it is only the picture.
 * A game may also carry `id`, `feeds` (the ids of the two games whose winners meet in it: bracketLinks.js draws those joins) and `group`.
 */
export function bracketTreeHtml({ rounds, youId = null, label = String, lang = "zh" }) {
  const cols = rounds
    .map((r) => `<div class="bt-round"><h5>${esc(r.name)}</h5>${gamesHtml(r.games, youId, label, lang)}</div>`)
    .join("");
  const linked = rounds.some((r) => r.games.some((g) => g.feeds?.length)); // joins are drawn: the columns need room for them
  return `<div class="bt${linked ? " bt-linked" : ""}" role="group" aria-label="${T(lang, "完整对阵树", "Full bracket")}">${cols}</div>`;
}

const STEP_TEXT = {
  next: (lang) => T(lang, "待出战", "Up next"),
  todo: (lang) => T(lang, "待晋级", "To qualify"),
  won: (lang, score) => `${T(lang, "胜", "W")} ${score || ""}`.trim(),
  lost: (lang, score) => `${T(lang, "负", "L")} ${score || ""}`.trim(),
};

/** "My road": one chip per round the viewer plays (or would play): its name and where it stands. */
export function pathHtml({ steps, lang = "zh" }) {
  if (!steps?.length) return "";
  const items = steps
    .map((s) => `<li class="bt-step is-${esc(s.state)}"${s.state === "next" ? ' aria-current="step"' : ""}><small>${esc(s.name)}</small><b>${esc(STEP_TEXT[s.state](lang, s.score))}</b></li>`)
    .join("");
  return `<div class="bt-path-wrap"><p class="bt-path-title">${T(lang, "我的晋级之路", "My road")}</p><ol class="bt-path">${items}</ol></div>`;
}
