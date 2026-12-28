/**
 * B400-R2: the rules of ONE chat with a man on another club -- pure numbers in, a result out, no season, no DOM.
 *
 * After a real game against his club the manager may talk to him, choosing HOW. Each choice has a different use and a different risk, and the man's own
 * character decides how open he is (he is never a coin flip on a screen number): a man who feels buried talks about his role even to a stranger, a young
 * man who wants to grow talks about the future, a loyal professional agrees to stay in touch. The result is rolled from a fixed seed of (career, night, man,
 * choice), so reloading, going back or pressing again can never reroll it.
 *   game  -- talk about the game: the safe way to build a bond; he tells you nothing new.
 *   role  -- ask about his role: if he opens up, you learn how his role really is (read off his real minutes), never a made-up mood.
 *   future-- ask about his career goals: if he opens up, he tells you ONE thing he wants that you did not know.
 *   touch -- ask to stay in touch: builds the bond when he agrees, and he rarely does with a stranger.
 * A bond only decides what you may KNOW about him; nothing here touches a contract, a rating or a signing.
 */
import { hash32 } from "../engine/draftRandom.js";

export const CHAT_CHOICES = Object.freeze(["game", "role", "future", "touch"]);

/** UNMEASURED first values (scripts/measure/b400-r2-contacts.mjs reports what they do). [chance at a stranger, extra chance per bond level]. */
export const CHAT = Object.freeze({
  open: Object.freeze({ game: [0.6, 0.1], role: [0.15, 0.15], future: [0.2, 0.15], touch: [0.1, 0.2] }),
  /** Most bond points chats can give one man in one season: a second and third talk are still worth having, a tenth would not be. */
  gainPerSeason: 2,
  /** A man who has far fewer minutes than his rank gets opens up about his role this much more readily. */
  ventBonus: 0.3,
});

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** A stable number in [0, 1) for a key (murmur-finalised, so neighbouring keys do not correlate). */
export function roll(key) {
  let h = hash32(String(key));
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * How ready he is to say yes to this choice, 0.05..0.95. `traits` are numbers read off the man (playerNeeds dims and personality): {team, ego,
 * development, loyalty, professionalism}, and `short` is true when his real minutes are well under his rank's.
 */
export function openness(choice, level, traits = {}, short = false) {
  const [base, perLevel] = CHAT.open[choice] ?? [0, 0];
  const t = (id, fallback) => (Number.isFinite(Number(traits[id])) ? Number(traits[id]) : fallback);
  const lift = {
    game: (t("team", 50) - 50) / 250,
    role: (t("ego", 50) - 50) / 200 + (short ? CHAT.ventBonus : 0),
    future: (t("development", 50) - 50) / 250,
    touch: (t("loyalty", 40) - 40) / 250 + (t("professionalism", 56) - 56) / 400,
  }[choice] ?? 0;
  return clamp(base + perLevel * level + lift, 0.05, 0.95);
}

/** One night, one man: the key that stops the same chat being taken twice. */
export const chatKey = (year, night, bref) => `${year}:${night}:${bref}`;

/**
 * The result of a chat. `told` is the need he names (or null: nothing new to learn), `role` the real role state he describes (or null).
 * Returns {open, gain, needs, role}: whether he opened up, the bond points it gave (0 or 1), what he told you.
 */
export function resolveChat({ choice, level, traits, short = false, seed, told = null, role = null }) {
  if (!CHAT_CHOICES.includes(choice)) throw new Error(`unknown chat choice: ${choice}`);
  const open = roll(`${seed}|${choice}`) < openness(choice, level, traits, short);
  return {
    open,
    gain: open && (choice === "game" || choice === "touch") ? 1 : 0,
    needs: open && choice === "future" && told ? [told] : [],
    role: open && choice === "role" && role ? role : null,
  };
}
