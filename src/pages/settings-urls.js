// Settings is four pages, one per audience. Each section keeps its old id, so
// settingsUrl("tracking") is /settings/log#tracking; the client script sends
// an old /settings#tracking link (emails already sent) to the same place.
export const SETTINGS_TABS = [
  ["account", "/settings", "Account", "BattleTags, profile, sign-in"],
  ["log", "/settings/log", "Logging", "Check-ins, win/loss, queue break"],
  ["privacy", "/settings/privacy", "Privacy and notifications", "Visibility, suggestions, email"],
  ["coaching", "/settings/coaching", "Coaching", "Your coaches, your coach profile"],
];
const TAB_PATH = Object.fromEntries(SETTINGS_TABS.map(([k, path]) => [k, path]));
export const SECTION_TAB = { accounts: "account", profile: "account", account: "account", tracking: "log", "queue-break": "log", visibility: "privacy", suggestions: "privacy", notifications: "privacy", coaching: "coaching", "coach-profile": "coaching" };
export const settingsUrl = (section, saved) => `${TAB_PATH[SECTION_TAB[section]]}${saved ? `?saved=${saved}` : ""}#${section}`;
