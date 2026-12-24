// Experiment flags (docs/implementation/GAMEPLAY-EXPLORATION-PLAN.md §6). An experimental mechanic is off until someone turns it on, and with it off the
// default path must be bit-for-bit what it was (each slice proves that with a fixed-seed fingerprint). Turn one on with `?exp=takeover` (it is remembered
// in localStorage so a reload keeps it) and everything off again with `?exp=off`. Unknown names are ignored, so a typo can never switch anything on.
// Experimental rules never read this themselves: the view asks here once and hands the answer down as an option (`{ experiments: { takeover: true } }`),
// so the engine and the pure rule modules stay free of globals and testable.
export const EXP_KEY = "cls_exp_v1";

/** The experiments that exist. A slice adds its own name here when it starts, not before. */
export const EXPERIMENTS = Object.freeze({
  surge: { zh: "球星爆发能量槽", en: "Star Surge meter" },
  askills: { zh: "主动技能：持球压迫 / 补防篮下", en: "Active skills: press the ball / rim help" },
  teamskills: { zh: "球队主动招牌（My Team / 金币挑战）", en: "Team signature moves (My Team / Gold Challenge)" },
  skilltree: { zh: "技能树与打法", en: "Skill tree and Build" },
  milestones: { zh: "里程碑", en: "Milestones" },
  status: { zh: "战术地位", en: "Tactical status" },
  glue: { zh: "更衣室化学", en: "Locker-room chemistry" },
  offers: { zh: "球队报价", en: "Team offers" },
  negotiate: { zh: "合同谈判", en: "Contract negotiation" },
  mentor: { zh: "师徒传承", en: "Mentorship" },
  rivalry: { zh: "宿敌深化", en: "Rivalry deepening" },
  rep: { zh: "声望", en: "Reputation" },
  endorse: { zh: "代言", en: "Endorsement" },
  rp: { zh: "殿堂积分", en: "Hall Points" },
  estate: { zh: "置业中心", en: "Estate" },
  breakthrough: { zh: "球魂突破", en: "Soul breakthrough" },
  academy: { zh: "球员基地（3D 训练中心）", en: "Player Academy (3D Training Center)" },
  contracts: { zh: "合同到期与续约（仅对新开的经理生涯生效）", en: "Contract expiry and re-signing (new manager careers only)" },
});

const known = (names) => [...new Set(names.map((n) => String(n).trim()).filter((n) => Object.hasOwn(EXPERIMENTS, n)))];

function stored(storage) {
  try {
    const list = JSON.parse(storage?.getItem(EXP_KEY) || "[]");
    return Array.isArray(list) ? known(list) : [];
  } catch {
    return []; // broken or blocked storage: everything off, never a crash
  }
}

function save(storage, names) {
  try {
    if (names.length) storage?.setItem(EXP_KEY, JSON.stringify(names));
    else storage?.removeItem(EXP_KEY);
  } catch {
    /* a full or blocked storage only costs the "remember": the URL still works for this page */
  }
}

/**
 * The experiments that are on. A URL with `exp=` changes what is remembered (names are added, `off` clears) and that is the only thing this writes.
 * @param {{ search?: string, storage?: Storage }} [env] defaults to the page; pass your own in tests.
 * @returns {Set<string>}
 */
export function activeExperiments(env) {
  const { search = globalThis.location?.search ?? "", storage = globalThis.localStorage } =
    env && typeof env === "object" ? env : {};
  const asked = new URLSearchParams(search).get("exp");
  let names = stored(storage);
  if (asked !== null) {
    names = asked.trim().toLowerCase() === "off" ? [] : known([...names, ...asked.split(",")]);
    save(storage, names);
  }
  return new Set(names);
}

export const experimentOn = (name, env) => activeExperiments(env).has(name);

/**
 * Switch ONE experiment on or off and remember it (the lab page's button; the URL can only add names or clear them all). An unknown name changes
 * nothing. Returns the set that is on afterwards.
 */
export function setExperiment(name, on, env) {
  const { storage = globalThis.localStorage } = env && typeof env === "object" ? env : {};
  const names = new Set(stored(storage));
  if (!Object.hasOwn(EXPERIMENTS, name)) return names; // unknown name: changes nothing, storage untouched
  if (on) names.add(name); else names.delete(name);
  save(storage, [...names]);
  return names;
}

/** `{ takeover: true }` for the options a game is played with: only what is on, so an empty object means the default game. */
export function experimentOptions(env) {
  return Object.fromEntries([...activeExperiments(env)].map((n) => [n, true]));
}
