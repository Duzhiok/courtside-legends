/**
 * Which historical eras a Reborn career can start in.
 *
 * Adding an era is adding a row here AFTER it has been verified (scripts/qa/reborn-era.mjs <startYear>): one era is opened as it passes, never
 * on a guess. A start year maps to the roster season that ends the following spring (startYear 2001 = the 2001-02 season = roster season 2002).
 *
 * Everything else an era needs already lives in one place each, and is data-driven by the season:
 *   teams, conferences, expansion  -> reborn/franchises.js (leagueLayout)
 *   renames and moves              -> reborn/teamCodes.js (FRANCHISE_CODES)
 *   series lengths                 -> reborn/playoffs.js (playoffFormat)
 *   the player pools               -> roster.json, drawn by season
 * so an era row only carries the words players read and the honest limits of the era.
 */

/** @type {Readonly<Record<number, { background: {zh: string, en: string}, limits?: {zh: string, en: string} }>>} */
export const ERAS = Object.freeze({
  1995: {
    background: {
      zh: "1995–96 赛季：公牛 72 胜 10 负，乔丹归来后的第一个完整赛季，联盟的替补席上藏着下一个故事。",
      en: "1995–96: the Bulls go 72–10 in Jordan's first full season back — and the next story is hiding on a bench somewhere.",
    },
  },
  1996: {
    background: {
      zh: "1996–97 赛季：公牛卫冕，爵士双煞逼近总冠军，联盟的替补席上藏着下一个故事。",
      en: "1996–97: the Bulls defend their title while Stockton and Malone close in — and the next story is hiding on a bench somewhere.",
    },
  },
  2001: {
    background: {
      zh: "2001–02 赛季：湖人三连冠在身后，科比与奥尼尔仍是联盟最大的阴影，艾弗森、邓肯、加内特各守一方，替补席上藏着下一个故事。",
      en: "2001–02: the Lakers are chasing a third straight title with Kobe and Shaq, while Iverson, Duncan and Garnett each hold a corner of the league — and the next story is hiding on a bench somewhere.",
    },
    limits: {
      zh: "赛制按统一规则：82 场常规赛，16 队季后赛，首轮五场制（到 2002 年），没有复刻当年的分区赛程。球队简称沿用球队的固定编号：灰熊显示 VAN，奇才显示 WSB。",
      en: "Uniform rules: an 82-game season and 16-team playoffs with a best-of-5 first round (through 2002); that year's division schedule is not reproduced. Club abbreviations are each franchise's fixed id: the Grizzlies show as VAN, the Wizards as WSB.",
    },
  },
});

export const REBORN_START_YEARS = Object.freeze(Object.keys(ERAS).map(Number).sort((a, b) => a - b));
