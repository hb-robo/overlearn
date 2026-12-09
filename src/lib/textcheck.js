// Checks for the few free-text fields other people can read on a profile.
// Each returns { value } when it passes or { error } when it doesn't.
import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";

let matcher;
// Catches common swears and slurs, including look-alike spellings (sh1t).
// Built on first use so pages that never check text don't pay for it.
export function isProfane(s) {
  matcher ??= new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
  return matcher.hasMatch(s);
}

export const GOAL_MAX = 60;

// One plain line on the profile banner: no links, no @handles, no swears.
export function checkBannerGoal(raw) {
  const value = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!value) return { value: null };
  if (value.length > GOAL_MAX) return { error: `Keep the goal to ${GOAL_MAX} characters.` };
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|gg|tv|net|org|io|me|co|ly|xyz)\b/i.test(value)) return { error: "Links aren't allowed in the goal. Twitch has its own field." };
  if (/(^|\s)@\w/.test(value)) return { error: "@handles aren't allowed in the goal." };
  if (isProfane(value)) return { error: "That goal has a word we don't allow on profiles." };
  return { value };
}

// A Twitch channel name. A pasted twitch.tv URL is cut down to the name.
export function checkTwitch(raw) {
  const value = String(raw ?? "")
    .trim()
// eslint-disable-next-line security/detect-unsafe-regex -- linear: no nested or overlapping quantifiers
    .replace(/^(https?:\/\/)?(www\.|m\.)?twitch\.tv\//i, "")
    .replace(/[/?#].*$/, "");
  if (!value) return { value: null };
  if (!/^[A-Za-z0-9_]{4,25}$/.test(value)) return { error: "A Twitch channel name is 4 to 25 letters, numbers or underscores." };
  return { value };
}

// Names that would read as the site speaking.
const RESERVED = new Set(["admin", "administrator", "support", "help", "overlearn", "staff", "mod", "moderator", "coach", "system", "root", "official", "team", "settings", "login", "welcome", "profile", "null", "undefined"]);

// The site username shown as @name under the BattleTag.
export function checkUsername(raw) {
  const value = String(raw ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!value) return { value: null };
  if (!/^[a-z0-9_]{3,20}$/.test(value)) return { error: "A username is 3 to 20 lowercase letters, numbers or underscores." };
  if (isProfane(value)) return { error: "That username has a word we don't allow." };
  if (RESERVED.has(value)) return { error: "That username is reserved." };
  return { value };
}

// What @handle a profile shows when no username is set yet.
export const fallbackUsername = (user) => (user?.display_name ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "") || "player";
