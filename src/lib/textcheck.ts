// Checks for the few free-text fields other people can read on a profile.
// Each returns { value } when it passes or { error } when it doesn't.
import {
	englishDataset,
	englishRecommendedTransformers,
	RegExpMatcher,
} from "obscenity";

let matcher: RegExpMatcher;
// Catches common swears and slurs, including look-alike spellings (sh1t).
// Built on first use so pages that never check text don't pay for it.
export function isProfane(text: string) {
	matcher ??= new RegExpMatcher({
		...englishDataset.build(),
		...englishRecommendedTransformers,
	});
	return matcher.hasMatch(text);
}

export const GOAL_MAX: number = 60;

// One plain line on the profile banner: no links, no @handles, no swears.
export function checkBannerGoal(rawBannerGoal: string) {
	const bannerGoal: string = String(rawBannerGoal ?? "")
		.replace(/\s+/g, " ")
		.trim();

	if (!bannerGoal) return { bannerGoal: null };

	if (bannerGoal.length > GOAL_MAX)
		return { error: `Goal must be at most ${GOAL_MAX} characters.` };

	if (
		/https?:|www\.|\b[a-z0-9-]+\.(com|gg|tv|net|org|io|me|co|ly|xyz)\b/i.test(
			bannerGoal,
		)
	)
		return {
			error:
				"Links aren't allowed in your banner goal. You can link a Twitch profile in its dedicated field.",
		};

	if (/(^|\s)@\w/.test(bannerGoal))
		return { error: "@handles aren't allowed in your banner goal." };

	if (isProfane(bannerGoal))
		return { error: "Banner goals can't contain profanity." };

	return { bannerGoal };
}

// A Twitch channel name. A pasted twitch.tv URL is cut down to the name.
export function checkTwitchName(rawTwitchName: string) {
	const twitchName: string = String(rawTwitchName ?? "")
		.trim()
		// eslint-disable-next-line security/detect-unsafe-regex -- linear: no nested or overlapping quantifiers
		.replace(/^(https?:\/\/)?(www\.|m\.)?twitch\.tv\//i, ""); // cut out twitch.tv URL elements

	if (!twitchName) return { value: null };

	if (!/^[A-Za-z0-9_]{4,25}$/.test(twitchName))
		return {
			error: "Twitch channels are 4 to 25 letters, numbers or underscores.",
		};

	return { twitchName };
}

// Names that would read as the site speaking.
const RESERVED: Set<string> = new Set([
	"admin",
	"administrator",
	"support",
	"help",
	"overlearn",
	"staff",
	"mod",
	"moderator",
	"coach",
	"system",
	"root",
	"official",
	"team",
	"settings",
	"login",
	"welcome",
	"profile",
	"null",
	"undefined",
]);

// The site username shown as @name under the BattleTag.
export function checkUsername(rawUsername: string) {
	const username: string = String(rawUsername ?? "")
		.trim()
		.replace(/^@/, "") // remove redundant @ characters
		.toLowerCase();

	if (!username) return { username: null };

	if (!/^[a-z0-9_]{3,20}$/.test(username))
		return {
			error:
				"Usernames must be 3 to 20 lowercase letters, numbers or underscores.",
		};

	if (isProfane(username))
		return { error: "Usernames can't contain profanity." };

	if (RESERVED.has(username)) return { error: "That username is reserved." };
	return { username };
}

// What @handle a profile shows when no username is set yet.
export const fallbackUsername = (user) =>
	(user?.display_name ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "") ||
	"player";
