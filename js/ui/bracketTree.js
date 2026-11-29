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

/** The whole tree, one column per round. Wrap it in a <details> (or not): it is only the picture. */
export function bracketTreeHtml({ rounds, youId = null, label = String, lang = "zh" }) {
  const cols = rounds
    .map((r) => {
      const games = r.games
        .map((g) => {
          const [pa, pb] = split(g.score);
          const cls = ["bt-game", g.yours ? "is-yours" : "", g.next ? "is-next" : ""].filter(Boolean).join(" ");
          return `<li class="${cls}"${g.next ? ' aria-current="step"' : ""}>${teamRow(g.a, pa, g, youId, label, lang)}${teamRow(g.b, pb, g, youId, label, lang)}</li>`;
        })
        .join("");
      return `<div class="bt-round"><h5>${esc(r.name)}</h5><ol class="bt-games">${games}</ol></div>`;
    })
    .join("");
  return `<div class="bt" role="group" aria-label="${T(lang, "完整对阵树", "Full bracket")}">${cols}</div>`;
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
