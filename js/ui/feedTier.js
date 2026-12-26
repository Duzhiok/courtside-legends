/**
 * B1 — 播报三级视觉权重：normal（统一文字色 + 小队标）/ important（淡底色 + 加粗）/ legend（独立高光卡）。
 * 只有真正改变比赛走势的事件才升级，普通事件保持克制，否则"全是重点"等于没有重点。
 * 纯函数，只读事件自带的快照（比分是出手后的比分）与调用方传入的 run 里程碑，不依赖随机。
 * 连续得分（run）需要事件历史，所以由 feedRuns.js 的 tracker 在渲染层统计后传进来，
 * 这个函数本身仍然一次只看一个事件。
 */

export const CLUTCH_SECONDS = 24; // 第四节/加时最后 24 秒
export const BUZZER_SECONDS = 3;
const CLUTCH_BLOCK_MARGIN = 3; // 关键封盖：此时分差不超过 3 分

const BLOCK_RE = /盖帽|\bblocks?\b/i;

// B412: corrupt-input guards. Only real typed fields count: a coerced quarter/clock/score/pts,
// a truthy "false" made/milestone, or a toString block text must not fabricate a tier. A corrupt
// field drops only the tiers that depend on it (bad clock: no legend, a real Q4 lead still counts).
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const read = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const intAtLeast = (v, lo) => (Number.isInteger(v) && v >= lo ? v : null);

/** @returns {{ tier: "normal"|"important"|"legend", kind: string|null }} */
export function feedEventTier(ev, options = {}) {
  const normal = { tier: "normal", kind: null };
  if (!isRecord(ev)) return normal;
  const type = read(ev, "type");
  if (type === "coach") return normal;
  const runRaw = read(options, "run");
  const run = isRecord(runRaw) && read(runRaw, "milestone") === true
    ? { side: read(runRaw, "side") } : null;
  const possession = read(ev, "possession");
  const side = possession === "home" || possession === "away" ? possession : null;
  const quarter = intAtLeast(read(ev, "quarter"), 1);
  const clockRaw = read(ev, "clock");
  const clock = Number.isFinite(clockRaw) && clockRaw >= 0 ? clockRaw : null;
  const late = quarter !== null && quarter >= 4 && clock !== null && clock <= CLUTCH_SECONDS;
  const scoreRaw = read(ev, "score");
  const home = intAtLeast(read(scoreRaw, "home"), 0);
  const away = intAtLeast(read(scoreRaw, "away"), 0);
  const score = home !== null && away !== null ? { home, away } : null;
  const shotRaw = read(read(ev, "meta"), "shot");
  const pts = read(shotRaw, "pts");
  const shot = isRecord(shotRaw) && read(shotRaw, "made") === true && (pts === 2 || pts === 3) ? { pts } : null;
  if (type === "score" && shot && side && score && quarter !== null) {
    const opp = side === "home" ? "away" : "home";
    const after = score[side] - score[opp];
    const before = after - shot.pts;
    const goAhead = before <= 0 && after > 0; // 平局或落后 → 反超
    if (goAhead && late) return { tier: "legend", kind: clock <= BUZZER_SECONDS ? "buzzer" : "goahead" };
    if (run && run.side === side) return { tier: "legend", kind: "run" };
    if (goAhead && quarter >= 3) return { tier: "important", kind: "lead" };
    if (shot.pts === 3 && quarter >= 4 && Math.abs(after) <= 6) return { tier: "important", kind: "clutch3" };
    return normal;
  }
  // A run milestone can also land on a plain made shot without shot meta (e.g. free throws).
  if (type === "score" && run && side && run.side === side) return { tier: "legend", kind: "run" };

  const text = read(ev, "text");
  if (type === "miss" && typeof text === "string" && BLOCK_RE.test(text)) {
    const close = score !== null && Math.abs(score.home - score.away) <= CLUTCH_BLOCK_MARGIN;
    return late && close ? { tier: "legend", kind: "block" } : { tier: "important", kind: "block" };
  }
  return normal;
}

const HEADLINES = {
  buzzer: { zh: "压哨反超！", en: "Buzzer-beater!" },
  goahead: { zh: "关键反超！", en: "Go-ahead shot!" },
  block: { zh: "关键封盖！", en: "Clutch block!" },
};

/** Big title for a legend card (only legend kinds have one). `points` is the run length for kind "run". */
export function legendHeadline(kind, lang = "zh", options = {}) {
  const en = lang === "en";
  if (kind === "run") {
    const points = read(options, "points");
    if (!Number.isInteger(points) || points <= 0) return ""; // no real run length, no headline
    return en ? `${points}-0 run!` : `${points}-0 攻击波！`;
  }
  const h = typeof kind === "string" && Object.hasOwn(HEADLINES, kind) ? HEADLINES[kind] : null;
  return h ? h[en ? "en" : "zh"] : "";
}
