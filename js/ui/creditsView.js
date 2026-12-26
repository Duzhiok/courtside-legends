/**
 * The credits page: who took each photo we show, and under which licence. Pure HTML builders —
 * app.js owns the DOM. The data is photoCredits.js (generated from the Wikimedia Commons API), ~900 KB: it is NOT imported here,
 * so nobody pays for it until the credits page is opened (app.js loads it with import() on click).
 *
 * B434 corrupt-input guards: only real strings are ever rendered or linked, corrupt rows /
 * counts fall back to the existing empty shape, and a missing/throwing escaper falls back to
 * the shared core escaper instead of emitting raw HTML. Valid input is byte-identical.
 */
import { esc as coreEsc } from "../core/html.js";

const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const field = (obj, key) => {
  try {
    return isRecord(obj) ? obj[key] : undefined;
  } catch {
    return undefined;
  }
};
const realString = (v) => (typeof v === "string" ? v : null);

/** Escape through the caller's escaper; a missing/throwing/non-string-returning one
 * falls back to the shared core escaper, never to raw interpolation. */
const safeEsc = (escFn, text) => {
  const value = realString(text) ?? "";
  if (typeof escFn === "function") {
    try {
      const out = escFn(value);
      if (typeof out === "string") return out;
    } catch {
      // fall through to the core escaper
    }
  }
  return coreEsc(value);
};

/** Only http(s) links are ever rendered as links; anything else (javascript:, data:) becomes plain text. */
const link = (href, text, escFn) =>
  realString(href) !== null && /^https?:\/\//i.test(href)
    ? `<a href="${safeEsc(escFn, href)}" target="_blank" rel="noopener noreferrer">${safeEsc(escFn, text)}</a>`
    : safeEsc(escFn, text);
const titleOf = (file) => (realString(file) ?? "").replace(/\.(jpe?g|png|webp)$/i, "");

/** S-P2-2: the credits data is static, so a sort is cached per (credits, nameOf)
 * pair — the default nameOf is a module-level function so repeat opens share
 * one identity and hit the cache. Callers passing a fresh closure each time
 * still get a correct (recomputed) result. */
const identityNameOf = (bref) => bref;
const rowsCache = new WeakMap();

/** One row per photo, sorted by the first player it shows. */
export function creditRows(credits, nameOf = identityNameOf) {
  if (!isRecord(credits)) throw new TypeError("creditRows needs the PHOTO_CREDITS object");
  const nameFn = typeof nameOf === "function" ? nameOf : identityNameOf;
  const cached = rowsCache.get(credits);
  if (cached && cached.nameOf === nameFn) return cached.rows;
  const rows = Object.entries(credits)
    .map(([file, credit]) => {
      const record = isRecord(credit) ? credit : {};
      const rawBrefs = field(record, "brefs");
      const brefs = (Array.isArray(rawBrefs) ? rawBrefs.slice(0, 64) : []).filter((bref) => typeof bref === "string");
      const players = brefs.map((bref) => {
        let name;
        try {
          name = nameFn(bref);
        } catch {
          name = undefined;
        }
        // Unknown players fall back to their id rather than disappearing.
        return typeof name === "string" ? name : bref;
      });
      return {
        ...record,
        file,
        artist: realString(field(record, "artist")) ?? "",
        artistUrl: realString(field(record, "artistUrl")),
        license: realString(field(record, "license")) ?? "",
        licenseUrl: realString(field(record, "licenseUrl")),
        page: realString(field(record, "page")),
        players,
      };
    })
    .sort((a, b) => (a.players[0] ?? "").localeCompare(b.players[0] ?? "") || a.file.localeCompare(b.file));
  rowsCache.set(credits, { nameOf: nameFn, rows });
  return rows;
}

function licenseSummary(rows) {
  const counts = new Map();
  for (const row of rows) {
    const license = realString(field(row, "license"));
    if (license) counts.set(license, (counts.get(license) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([license, count]) => `${license} ×${count}`)
    .join(" · ");
}

function rowHtml(row, escFn) {
  const artistUrl = realString(field(row, "artistUrl"));
  const licenseUrl = realString(field(row, "licenseUrl"));
  const artist = artistUrl ? link(artistUrl, field(row, "artist"), escFn) : safeEsc(escFn, field(row, "artist"));
  const license = licenseUrl ? link(licenseUrl, field(row, "license"), escFn) : safeEsc(escFn, field(row, "license"));
  const rawPlayers = field(row, "players");
  const players = (Array.isArray(rawPlayers) ? rawPlayers.slice(0, 64) : []).filter((name) => typeof name === "string");
  return `<li class="credit-row">
    <strong class="credit-players">${safeEsc(escFn, players.join("、"))}</strong>
    <span class="credit-file">${link(field(row, "page"), `“${titleOf(field(row, "file"))}”`, escFn)}</span>
    <span class="credit-meta">作者：${artist} · 许可：${license}</span>
  </li>`;
}

/** S-P2-2: only the first `shown` rows are rendered (default: all, so callers
 * that want the whole list keep the old behaviour); a "load more" button
 * covers the rest instead of one 2640-row innerHTML. */
export function creditsHtml(input, escFn) {
  const rawRows = field(input, "rows");
  const rows = (Array.isArray(rawRows) ? rawRows.slice(0, 100000) : []).filter(isRecord);
  const rawLocal = field(input, "localCount");
  const localCount = Number.isInteger(rawLocal) && rawLocal > 0 ? rawLocal : 0;
  const rawShown = field(input, "shown");
  const shown = Number.isInteger(rawShown) && rawShown >= 0 ? rawShown : rows.length;
  const rest = rows.length - shown;
  return `<div class="credits-intro">
      <p>球员照片来自 <strong>Wikimedia Commons</strong>，各按其许可证使用，作者与许可见下表。为适配界面，照片经过<strong>缩放和裁剪</strong>。</p>
      <p>没有照片的球员显示的是<strong>按球队配色生成的剪影</strong>，上面是姓名缩写，并不是本人照片。${
        localCount ? `另有 ${localCount} 位球员使用本项目自制的插画。` : ""
      }</p>
      <p>本项目是非官方的爱好作品，与 NBA、各球队、球员及 Wikimedia 基金会均无隶属关系。</p>
      <p class="tiny">共 ${rows.length} 张照片 · ${safeEsc(escFn, licenseSummary(rows))}</p>
    </div>
    <ul class="credits-list">${rows.slice(0, shown).map((row) => rowHtml(row, escFn)).join("")}</ul>${
      rest > 0
        ? `<p class="credits-more"><button type="button" class="btn" data-credits-more>加载更多（还剩 ${rest} 张）</button></p>`
        : ""
    }`;
}
