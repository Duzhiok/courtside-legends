/**
 * Training Center screen (My Team). Pure HTML builders + a thin mount that owns
 * the form state and a 1-second tick for the countdowns. All rules live in
 * js/data/trainingCamp.js / trainingRules.js; this file only presents them.
 */
import { photoImg } from "../data/photo.js";
import { overall } from "../data/players.js";
import { esc } from "./myTeamViewKit.js";
import { SKILL_PACKS } from "../data/skills.js";
import { skillNameL } from "../i18n.js";
import {
  bestAttr, cancelTraining, claimTraining, previewGain, sessionProgress, sessionStatus, slotCount, startBlocker,
  startTraining, studyTargets, trainingInfo, trainingState,
} from "../data/trainingCamp.js";
import { ATTR_LABELS, CAMPS, DURATIONS, EQUIPMENT, MAX_EXTRA_SLOTS, MAX_TIME_CUT, STUDY_NEED, refundShare } from "../data/trainingRules.js";
import { buyBlocker, buyEquipment, equipmentEffect, ownedEquipment, sessionMs } from "../data/trainingEquipment.js";

const pick = (lang, zh, en) => (lang === "en" ? en : zh);
const skillName = (id, lang) => skillNameL(SKILL_PACKS[id]?.name || id, lang === "en" ? "en" : "zh");
const attrName = (key, lang) => (ATTR_LABELS[key] || [key, key])[lang === "en" ? 1 : 0];

export function fmtDuration(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}

const cardOf = (pool, id) => pool.find((p) => p.id === id);

function sessionHtml(session, { now, pool, lang }) {
  const card = cardOf(pool, session.playerId);
  const camp = CAMPS[session.campId];
  const dur = DURATIONS[session.durationId];
  const ready = sessionStatus(session, now) === "ready";
  const progress = sessionProgress(session, now);
  const refund = Math.floor(session.cost * refundShare(progress));
  const head = `<div class="tc-slot-head">
      <div class="tc-portrait">${card ? photoImg(card, "headshot") : ""}</div>
      <div class="tc-slot-who"><strong>${esc(card?.name || session.playerId)}</strong>
        <small>${esc(card?.season || "")} · ${esc(pick(lang, camp.label, camp.labelEn))} · ${esc(session.skill ? skillName(session.skill, lang) : attrName(session.attr, lang))}</small>
        <small>${esc(pick(lang, dur.label, dur.labelEn))} · ${session.skill ? `✦ ${pick(lang, "学习进度", "study")} +${session.skillXp}` : `+${session.xp} XP`}</small></div></div>`;
  if (ready) {
    return `<div class="tc-slot ready" data-session="${esc(session.id)}">${head}
      <div class="tc-bar"><i style="width:100%"></i></div>
      <p class="tc-ready">${pick(lang, "训练完成 · 奖励一直为你保留", "Training complete · your reward waits for you")}</p>
      <button type="button" class="btn primary" data-tc-claim="${esc(session.id)}">${pick(lang, "领取奖励", "Claim reward")}</button></div>`;
  }
  return `<div class="tc-slot active" data-session="${esc(session.id)}">${head}
    <div class="tc-bar"><i style="width:${Math.round(progress * 100)}%"></i></div>
    <p class="tc-eta">${Math.floor(progress * 100)}% · ${pick(lang, "剩余", "left")} ${fmtDuration(session.completesAt - now)}</p>
    <button type="button" class="btn ghost" data-tc-cancel="${esc(session.id)}">${pick(lang, `取消训练（退 ¤${refund}）`, `Cancel (refund ¤${refund})`)}</button></div>`;
}

export function slotsHtml(account, { now, pool, lang }) {
  const sessions = trainingState(account).sessions;
  const total = slotCount(account);
  const cells = sessions.map((s) => sessionHtml(s, { now, pool, lang }));
  for (let i = sessions.length; i < total; i += 1) {
    cells.push(`<div class="tc-slot empty"><strong>${pick(lang, "空闲训练位", "Free slot")}</strong>
      <small>${pick(lang, "在下方选择球员和训练项目", "Pick a player and a camp below")}</small></div>`);
  }
  return cells.join("");
}

/** D1 equipment shop: what you own, what each item does, what it costs, and why a buy is refused. Gold, XP and prices of training never change. */
export function equipmentHtml(account, { lang }) {
  const owned = new Set(ownedEquipment(account));
  const fx = equipmentEffect(account);
  const rows = Object.entries(EQUIPMENT).map(([id, item]) => {
    const blocker = owned.has(id) ? null : buyBlocker(account, id);
    const state = owned.has(id)
      ? `<span class="tc-owned">${pick(lang, "已安装", "Installed")}</span>`
      : `<button type="button" class="btn ${blocker ? "ghost" : "primary"}" data-tc-buy="${id}"${blocker ? " disabled" : ""}>${pick(lang, `购买 ¤${item.price}`, `Buy ¤${item.price}`)}</button>`;
    return `<li class="tc-equip" data-equip="${id}"><div><strong>${esc(pick(lang, item.label, item.labelEn))}</strong>
      <small>${esc(pick(lang, item.desc, item.descEn))}</small>${blocker ? `<small class="tc-why">${esc(pick(lang, blocker.message, blocker.en))}</small>` : ""}</div>${state}</li>`;
  }).join("");
  return `<h3>${pick(lang, "训练器材", "Equipment")}</h3>
    <p class="tiny">${pick(lang, `器材只让训练更快、更方便，不增加经验、不降低费用、不抬高成长上限，也没有任何比赛加成。当前：训练位 +${fx.extraSlots}/${MAX_EXTRA_SLOTS}，时间 −${Math.round(fx.timeCut * 100)}%/${Math.round(MAX_TIME_CUT * 100)}%。已在训练的不受影响。`, `Equipment makes training faster and easier, nothing more: no extra XP, no discount, no higher growth ceiling, no match bonus. Now: slots +${fx.extraSlots}/${MAX_EXTRA_SLOTS}, time -${Math.round(fx.timeCut * 100)}%/${Math.round(MAX_TIME_CUT * 100)}%. Sessions already running are unaffected.`)}</p>
    <ul class="tc-equip-list">${rows}</ul>`;
}

export function logHtml(account, { pool, lang }) {
  const log = trainingState(account).log;
  if (!log.length) return `<p class="tiny">${pick(lang, "还没有领取过训练奖励。", "No rewards claimed yet.")}</p>`;
  return `<ul class="tc-log">${log.map((r) => {
    const card = cardOf(pool, r.playerId);
    const skill = r.skillName ? ` · <b class="tc-skill">✦ ${esc(r.skillName)}</b>` : "";
    if (r.studied) {
      const done = r.studied.learned ? pick(lang, "已学会", "learned") : `${r.studied.progress}/${r.studied.need}`;
      return `<li>${esc(card?.name || r.playerId)} — ✦ ${esc(skillName(r.studied.skillId, lang))} ${esc(done)} (+${r.skillXp} ${pick(lang, "学习进度", "study")})${r.studied.insight ? ` · ${pick(lang, "顿悟！", "insight!")}` : ""}</li>`;
    }
    const gain = r.gained ? `${attrName(r.attr, lang)} +${r.gained}` : pick(lang, "经验已积累", "XP banked");
    return `<li>${esc(card?.name || r.playerId)} — ${esc(gain)} (+${r.xp} XP)${skill}</li>`;
  }).join("")}</ul>`;
}

/** The start form. `sel` = { playerId, campId, attr, durationId, skill } (skill = a move to study, or ""/null to train an attribute). */
export function formHtml(account, sel, { pool, lang }) {
  const owned = (account.playerIds || []).map((id) => cardOf(pool, id)).filter(Boolean).sort((a, b) => overall(b) - overall(a));
  const busy = new Set(trainingState(account).sessions.map((s) => s.playerId));
  const options = owned.map((p) => {
    const info = trainingInfo(account, p.id, pool);
    const label = `${p.name} ${p.season} · ${overall(p)} · ${pick(lang, info.budget.label, info.budget.labelEn)}${busy.has(p.id) ? pick(lang, "（训练中）", " (training)") : ""}`;
    return `<option value="${esc(p.id)}"${p.id === sel.playerId ? " selected" : ""}${busy.has(p.id) ? " disabled" : ""}>${esc(label)}</option>`;
  }).join("");
  const camp = CAMPS[sel.campId];
  const info = sel.playerId ? trainingInfo(account, sel.playerId, pool) : null;
  const campBtns = Object.entries(CAMPS).map(([id, c]) => `<button type="button" class="tc-chip${id === sel.campId ? " on" : ""}" data-tc-camp="${id}">${esc(pick(lang, c.label, c.labelEn))}</button>`).join("");
  const attrBtns = camp.attrs.map((key) => {
    const a = info?.attrs[key];
    const note = a ? ` ${a.value}${a.bonus ? ` (+${a.bonus})` : ""}${a.capped ? " ✓" : ""}` : "";
    return `<button type="button" class="tc-chip${key === sel.attr ? " on" : ""}" data-tc-attr="${key}">${esc(attrName(key, lang))}${note}</button>`;
  }).join("");
  // M3b: study a move instead of an attribute (the session's XP goes into the move; an attribute gets none)
  const targets = sel.playerId ? studyTargets(account, sel.playerId, sel.campId, pool) : [];
  const studying = targets.includes(sel.skill) ? sel.skill : "";
  const learned = info?.progress || {};
  const studyRow = targets.length
    ? `<div class="tc-study" data-tc-study><p class="tiny">${pick(lang, `学习一个动作：这次训练的经验全部变成学习进度（满 ${STUDY_NEED} 学会），不再加属性。时长卡上的 ✦ 百分比是顿悟概率：有机会直接学会。`, `Study a move: this session's XP all goes into it (${STUDY_NEED} to learn it), none into an attribute. The ✦ % on a duration is the insight chance: it may click at once.`)}</p>
      <div class="tc-row"><button type="button" class="tc-chip${studying ? "" : " on"}" data-tc-skill="">${pick(lang, "练属性", "Train an attribute")}</button>${targets.map((id) => `<button type="button" class="tc-chip${id === studying ? " on" : ""}" data-tc-skill="${esc(id)}">✦ ${esc(skillName(id, lang))} ${learned[id] || 0}/${STUDY_NEED}</button>`).join("")}</div>${studying ? `<p class="tiny" data-tc-skill-desc>✦ ${esc(skillName(studying, lang))}${pick(lang, "：", ": ")}${esc(pick(lang, SKILL_PACKS[studying]?.desc, SKILL_PACKS[studying]?.descEn) || "")}</p>` : ""}</div>`
    : "";
  const durBtns = Object.entries(DURATIONS).map(([id, d]) => `<button type="button" class="tc-dur${id === sel.durationId ? " on" : ""}" data-tc-dur="${id}">
      <strong>${esc(pick(lang, d.label, d.labelEn))}</strong><small>${fmtDuration(sessionMs(account, id))} · ¤${d.cost}</small><small>${studying ? `${pick(lang, "学习", "study")} +${d.xp}/${STUDY_NEED}` : `+${d.xp} XP${sel.playerId ? ` · ≈+${previewGain(account, sel.playerId, sel.attr, d.xp, pool)}` : ""}`}${d.skillChance ? ` · ✦${Math.round(d.skillChance * 1000) / 10}%` : ""}</small></button>`).join("");
  const budget = info ? `<p class="tiny">${pick(lang, "成长预算", "Growth budget")}: ${info.used}/${info.budget.total} · ${pick(lang, "单项上限", "per attribute")} +${info.budget.perAttr} · ${pick(lang, "可领悟技能", "skills")} ≤ ${info.budget.skills}</p>` : "";
  const blocker = sel.playerId ? startBlocker(account, { ...sel, skill: studying || null }, { pool }) : null;
  const why = blocker ? pick(lang, blocker.message, blocker.en) : "";
  return `<label class="tc-field"><span>${pick(lang, "球员", "Player")}</span>
      <select data-tc-player><option value="">${pick(lang, "选择一名球员…", "Choose a player…")}</option>${options}</select></label>
    ${budget}
    <div class="tc-row">${campBtns}</div>
    ${studyRow}
    ${studying ? "" : `<div class="tc-row">${attrBtns}</div>`}
    <div class="tc-durs">${durBtns}</div>
    <p class="tc-why" role="status">${esc(why)}</p>
    <button type="button" class="btn primary" data-tc-start${!sel.playerId || blocker ? " disabled" : ""}>${pick(lang, "开始训练", "Start training")}</button>`;
}

export function createTrainingScreen({ root, getAccount, pool, getLang = () => "zh", now = () => Date.now(), save, onAccountChange = null, equipment = false }) {
  let sel = { playerId: "", campId: "shooting", attr: "three", durationId: "fullDay", skill: "" };
  let timer = null;
  const $ = (s) => root.querySelector(s);
  const ctx = () => ({ now: now(), pool: pool(), lang: getLang() });
  const opts = () => ({ now: now(), pool: pool(), ...(save ? { save } : {}) });

  function paintSlots() {
    const acc = getAccount();
    if (!acc || !$("[data-tc-slots]")) return;
    $("[data-tc-slots]").innerHTML = slotsHtml(acc, ctx());
    readyCount = trainingState(acc).sessions.filter((x) => sessionStatus(x, now()) === "ready").length;
    $("[data-tc-gold]").textContent = `¤${acc.gold || 0}`;
    onAccountChange?.(); // the academy page (js/ui/academyView.js) redraws its residents from the same account
  }
  /** 1 Hz: update countdown text/bars in place (a full repaint would eat clicks); repaint only when a session finishes. */
  let readyCount = 0;
  function tick() {
    // B135 follow-up (4): the timer is only disposed on the back button, so
    // leaving via any other path (Escape / top-left back go through
    // handleBack -> goBack with no training case) used to leave it ticking
    // forever — screens are hidden by dropping .active, never removed from
    // the DOM, so the [data-tc-slots] guard below never fires off-screen.
    // Stop ourselves on the first tick after the screen went inactive.
    if (!root.classList.contains("active")) {
      clearInterval(timer);
      timer = null;
      return;
    }
    const acc = getAccount();
    if (!acc || !$("[data-tc-slots]")) return;
    const { now: at, lang } = ctx();
    const sessions = trainingState(acc).sessions;
    const ready = sessions.filter((x) => sessionStatus(x, at) === "ready").length;
    if (ready !== readyCount) {
      readyCount = ready;
      paintSlots();
      return;
    }
    for (const x of sessions) {
      if (sessionStatus(x, at) === "ready") continue;
      const el = root.querySelector(`[data-session="${CSS.escape(x.id)}"]`);
      if (!el) continue;
      const progress = sessionProgress(x, at);
      el.querySelector(".tc-bar i").style.width = `${Math.round(progress * 100)}%`;
      el.querySelector(".tc-eta").textContent = `${Math.floor(progress * 100)}% · ${pick(lang, "剩余", "left")} ${fmtDuration(x.completesAt - at)}`;
    }
  }
  function paintForm() {
    const acc = getAccount();
    if (acc) $("[data-tc-form]").innerHTML = formHtml(acc, sel, ctx());
  }
  function paintAll() {
    const acc = getAccount();
    $("[data-tc-log]").innerHTML = acc ? logHtml(acc, ctx()) : "";
    paintSlots();
    paintForm();
    paintEquipment();
  }
  /** Only when the screen was created with `equipment` (?exp=academy: prices are provisional until the account economy is measured). */
  function paintEquipment() {
    const acc = getAccount();
    const el = equipment && $("[data-tc-equip]");
    if (!el) return;
    el.hidden = !acc;
    el.innerHTML = acc ? equipmentHtml(acc, ctx()) : "";
  }
  function toast(zh, en) {
    const el = $("[data-tc-toast]");
    if (el) el.textContent = pick(getLang(), zh, en);
  }
  function attempt(fn) {
    try {
      return fn();
    } catch (error) {
      toast(error.message, error.en || error.message);
      return null;
    }
  }

  /** Claim a finished session (the button below, and the academy page's tap on a celebrating player: one rule). */
  function claimNow(acc, id) {
    const r = attempt(() => claimTraining(acc, id, opts()));
    if (r && r.studied) {
      const s = r.studied;
      const name = (lang) => skillName(s.skillId, lang);
      toast(
        s.learned ? `${s.insight ? "顿悟！" : "学会了！"}「${name("zh")}」` : `「${name("zh")}」学习进度 ${s.progress}/${s.need}`,
        s.learned ? `${s.insight ? "Insight! " : "Learned "}"${name("en")}"` : `"${name("en")}" study ${s.progress}/${s.need}`,
      );
      paintAll();
    } else if (r) {
      toast(r.skillName ? `训练突破！领悟「${r.skillName}」` : r.gained ? `${attrName(r.attr, "zh")} +${r.gained}` : "经验已积累，继续训练就会突破", r.skillName ? `Breakthrough! Learned "${r.skillName}"` : r.gained ? `${attrName(r.attr, "en")} +${r.gained}` : "XP banked — keep training to break through");
      paintAll();
    }
  }

  function onClick(event) {
    const t = event.target.closest("button");
    if (!t || !root.contains(t)) return;
    const acc = getAccount();
    if (!acc) return;
    if (t.dataset.tcCamp) {
      sel = { ...sel, campId: t.dataset.tcCamp, skill: "", attr: sel.playerId ? bestAttr(acc, sel.playerId, t.dataset.tcCamp, pool()) : CAMPS[t.dataset.tcCamp].attrs[0] };
      paintForm();
    } else if (t.hasAttribute("data-tc-skill")) {
      sel = { ...sel, skill: t.dataset.tcSkill || "" };
      paintForm();
    } else if (t.dataset.tcAttr) {
      sel = { ...sel, attr: t.dataset.tcAttr };
      paintForm();
    } else if (t.dataset.tcDur) {
      sel = { ...sel, durationId: t.dataset.tcDur };
      paintForm();
    } else if (t.hasAttribute("data-tc-start")) {
      const studyingNow = studyTargets(acc, sel.playerId, sel.campId, pool()).includes(sel.skill) ? sel.skill : null;
      if (attempt(() => startTraining(acc, { ...sel, skill: studyingNow }, opts()))) {
        toast("训练开始！关掉游戏也会继续。", "Training started — it keeps going while you're away.");
        sel = { ...sel, playerId: "", skill: "" };
        paintAll();
      }
    } else if (t.dataset.tcBuy) {
      const bought = attempt(() => buyEquipment(acc, t.dataset.tcBuy, save ? { save } : {}));
      if (bought) {
        const item = EQUIPMENT[bought.id];
        toast(`已安装「${item.label}」`, `Installed "${item.labelEn}"`);
        paintAll();
      }
    } else if (t.dataset.tcClaim) {
      claimNow(acc, t.dataset.tcClaim);
    } else if (t.dataset.tcCancel) {
      const r = attempt(() => cancelTraining(acc, t.dataset.tcCancel, opts()));
      if (r) {
        toast(`已取消，退还 ¤${r.refund}`, `Cancelled, refunded ¤${r.refund}`);
        paintAll();
      }
    }
  }
  function onChange(event) {
    if (event.target.matches("[data-tc-player]")) {
      const acc = getAccount();
      const playerId = event.target.value;
      sel = { ...sel, playerId, skill: "", attr: playerId && acc ? bestAttr(acc, playerId, sel.campId, pool()) : sel.attr };
      paintForm();
    }
  }
  root.addEventListener("click", onClick);
  root.addEventListener("change", onChange);

  return {
    /** Optional preselect (the academy page): a player and / or a camp. No argument: as it always was (nobody selected). A camp alone keeps the player already picked (tap a free player, then a facility). */
    open(pre) {
      const acc = getAccount();
      const campId = pre?.campId || "";
      const playerId = pre ? ("playerId" in pre ? pre.playerId || "" : sel.playerId) : "";
      const camp = CAMPS[campId] ? campId : sel.campId;
      sel = { ...sel, playerId, campId: camp, skill: "", ...(playerId && acc ? { attr: bestAttr(acc, playerId, camp, pool()) } : campId && CAMPS[campId] ? { attr: CAMPS[campId].attrs[0] } : {}) };
      toast("", "");
      paintAll();
      clearInterval(timer);
      timer = setInterval(tick, 1000);
    },
    /** Claim a finished session by id (see claimNow). */
    claim(id) {
      const acc = getAccount();
      if (acc) claimNow(acc, id);
    },
    dispose() {
      clearInterval(timer);
      timer = null;
    },
  };
}
