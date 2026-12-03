// #7 师徒 / 传奇传承, first playable slice (?exp=mentor): the offseason mentorship card (shown with the
// contract, beside the offers and negotiation cards) and the mentor-study group inside the weekly study panel.
// The rules live in js/reborn/mentorship.js; this file only draws them and turns clicks into calls.
import { esc } from "../../core/html.js";
import { SKILL_PACKS } from "../../data/skills.js";
import { skillNameL } from "../../i18n.js";
import {
  buyMentorStudy, changeMentor, currentMentorBref, mentorCandidates,
  mentorStatus, mentorshipRecord, mentorStudyBlocker, nextTeamId, pickMentor, teachableSkills,
} from "../../reborn/mentorship.js";
import { rosterCards } from "../../reborn/rosters.js";
import { STUDY_COST } from "../../reborn/study.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const skillName = (id, lang) => skillNameL(SKILL_PACKS[id]?.name || id, lang === "en" ? "en" : "zh");
const personName = (card, lang) => (lang === "en" ? card?.nameEn || card?.name || card?.bref : card?.name || card?.nameEn || card?.bref);

/** The mates a mentorship would start with: next season's roster of the team he will be on. */
function nextSeasonMates(reborn, rows, year) {
  const team = nextTeamId(reborn);
  if (!team || !rows) return [];
  return rosterCards(rows, team, year + 1).filter((c) => c.bref !== reborn?.identity?.bref);
}

/** The offseason card: who can mentor him next season, who does now, and what the mentor can teach. */
export function mentorshipHtml({ reborn, year, rows, card, lang = "zh" } = {}) {
  const head = `<section class="reborn-ask reborn-mentorship" data-testid="mentorship"><h3>${esc(L("师徒传承", "Mentorship", lang))}</h3>`;
  const record = mentorshipRecord(reborn);
  const mates = nextSeasonMates(reborn, rows, year);
  const status = mentorStatus(reborn, { mates });
  const candidates = mentorCandidates({ reborn, card, mates, players: rows, year: year + 1 });
  const current = record
    ? `<p data-testid="mentorship-current">${esc(L(
      `现在的师傅：${record.nameEn && lang === "en" ? record.nameEn : record.name}（${record.sinceYear} 赛季起）${status.paused ? "——他下赛季不在队里，教学暂停，师徒关系还在。" : ""}`,
      `Your mentor: ${record.nameEn || record.name} (since the ${record.sinceYear} season)${status.paused ? " — he is not on next season's team, so teaching pauses; the mentorship stays on the record." : ""}`,
      lang,
    ))}</p>`
    : "";
  const teachable = record && status.mentorCard ? teachableSkills(reborn, card, status.mentorCard) : [];
  const teachableLine = record && !status.paused
    ? `<p><small>${esc(teachable.length
      ? L(`他现在能教你：${teachable.map((s) => skillName(s, lang)).join("、")}。跟师傅学占每周一次的专项训练名额，${STUDY_COST} 碎片，门槛不变。`, `He can teach you now: ${teachable.map((s) => skillName(s, lang)).join(", ")}. Learning from your mentor takes the week's one study slot, ${STUDY_COST} fragments, gates unchanged.`, lang)
      : L("他会的招牌你暂时还学不了——先把能力门槛打上去，师徒关系还在。", "None of his signatures is studyable for you yet — raise the rating gates first; the mentorship stays.", lang))}</small></p>`
    : "";
  const intro = `<p><small>${esc(L(
    "一位同队老将可以当你的师傅：真实职业生涯够长、球商够高、自己有招牌、又合你的发展方向。一季一位，只能在休赛期换；师傅离队后教学暂停，关系保留。",
    "A veteran teammate can mentor you: a long real career, high IQ, signatures of his own, and a fit with how you develop. One mentor at a time, changeable only in the offseason; if he leaves the team, teaching pauses and the mentorship stays on the record.",
    lang,
  ))}</small></p>`;
  const list = candidates.length
    ? `<div class="reborn-ask-buttons" data-testid="mentorship-candidates">${candidates.map((c) => {
      const isCurrent = c.card.bref === record?.mentorBref;
      const teach = c.teachable.map((s) => skillName(s, lang)).join(lang === "en" ? ", " : "、");
      return `<div class="reborn-mentor"><b>${esc(personName(c.card, lang))}</b> · ${esc(L(`职业生涯 ${c.careerSeasons} 季`, `${c.careerSeasons} seasons in the league`, lang))} · ${esc(L(`球商 ${c.card.iq}`, `IQ ${c.card.iq}`, lang))}${teach ? `<br><small>${esc(L(`能教：${teach}`, `Can teach: ${teach}`, lang))}</small>` : ""}<br>${isCurrent
        ? `<small>${esc(L("现在的师傅", "Your current mentor", lang))}</small>`
        : `<button type="button" class="btn" data-mentor-pick="${esc(c.card.bref)}">${esc(L(record ? "换成这位师傅" : "拜这位为师", record ? "Make him my mentor" : "Ask him to mentor me", lang))}</button>`}</div>`;
    }).join("")}</div>`
    : `<p><small>${esc(L("下赛季的队里没有符合条件的老将——要么职业生涯不够长，要么球商不够高，要么没有能教你的招牌。", "No veteran on next season's team qualifies — too short a real career, too low an IQ, or no signature he could teach you.", lang))}</small></p>`;
  return `${head}${intro}${current}${teachableLine}${list}</section>`;
}

/**
 * What the in-season study panel needs: the mentor's card (null when he left the team), the skills he can
 * teach this week, and whether teaching is paused. Null when there is no mentor at all.
 */
export function mentorStudyProps({ reborn, rows, year, card } = {}) {
  const record = mentorshipRecord(reborn);
  if (!record || !rows || !Number.isInteger(year)) return null;
  const mates = rosterCards(rows, reborn?.player?.teamId, year).filter((c) => c.bref !== reborn?.identity?.bref);
  const { mentorCard, paused } = mentorStatus(reborn, { mates });
  return { mentorCard, paused, teachable: paused ? [] : teachableSkills(reborn, card, mentorCard) };
}

/** A click on the offseason card: pick a first mentor, or change the current one. Returns { reborn } or null. */
export function mentorshipClick(event, { reborn, year, rows, card } = {}) {
  const button = event?.target?.closest?.("[data-mentor-pick]");
  if (!button) return null;
  try {
    const mates = nextSeasonMates(reborn, rows, year);
    const opts = { offseason: true, card, mates, players: rows, year: year + 1 };
    const next = currentMentorBref(reborn) ? changeMentor(reborn, button.dataset.mentorPick, opts) : pickMentor(reborn, button.dataset.mentorPick, opts);
    return { reborn: next };
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** A click on a "learn from the mentor" button in the study panel. Returns the new reborn state, or null. */
export function mentorStudyClick(event, reborn, week, card, mentorCard) {
  const button = event?.target?.closest?.("[data-mentor-study]");
  if (!button) return null;
  try {
    return buyMentorStudy(reborn, week, card, mentorCard, button.dataset.mentorStudy);
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** The study panel's mentor group, or "" — called from fragmentsView's study block. */
export function mentorStudyHtml({ reborn, week, card, mentor, lang = "zh" } = {}) {
  if (!mentor) return "";
  const name = mentor.mentorCard ? personName(mentor.mentorCard, lang) : null;
  if (mentor.paused) {
    return `<p><small>${esc(L(`师傅${name ? ` ${name} ` : ""}已不在队里，教学暂停——师徒关系还在，下赛季换队或换师傅时再续。`, `Your mentor${name ? ` ${name} ` : ""}is no longer on the team, so teaching pauses — the mentorship stays on the record, to resume when the team or the mentor changes.`, lang))}</small></p>`;
  }
  if (!mentor.teachable.length) return "";
  const buttons = mentor.teachable.map((id) => {
    const blocker = mentorStudyBlocker(reborn, week, card, mentor.mentorCard, id);
    const why = blocker === "short" ? L(`需要 ${STUDY_COST} 个碎片`, `Needs ${STUDY_COST} fragments`, lang)
      : blocker === "already" ? L("本周已经在专项训练", "Already studying this week", lang)
      : blocker ? String(blocker) : "";
    return `<button type="button" class="btn small" data-mentor-study="${esc(id)}" ${blocker ? "disabled" : ""} title="${esc(why)}">${esc(skillName(id, lang))}</button>`;
  }).join(" ");
  return `<p><small>${esc(L(`跟师傅 ${name} 学`, `Learn from your mentor ${name}`, lang))}</small></p><div class="reborn-specialize">${buttons}</div>`;
}