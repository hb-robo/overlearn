// A user's settings (user_settings, one row each) and one-time flags
// (user_flags: things they have seen or answered). Identity stays on users.
// ctx.settings and ctx.flags are loaded for a signed-in request in index.js.
import { nowIso } from "../../lib/time.js";

export const SETTING_DEFAULTS = {
  track_results: 0, track_checkins: 1, cue_grading: "both", notify_email: 1, suggest_from: "following",
  queue_break_reviews: 5, queue_break_tilt: 1, log_hints_left: 3,
};

// { settings, flags } where flags maps a key to when it happened.
export async function loadSettings(db, userId) {
  const [s, f] = await db.batch([
    db.prepare("SELECT * FROM user_settings WHERE user_id = ?").bind(userId),
    db.prepare("SELECT key, at FROM user_flags WHERE user_id = ?").bind(userId),
  ]);
  return {
    settings: { ...SETTING_DEFAULTS, ...s.results[0] },
    flags: Object.fromEntries(f.results.map((r) => [r.key, r.at])),
  };
}

// Change settings: fields is { column: value } of columns in user_settings.
export function updateSettings(db, userId, fields) {
  const cols = Object.keys(fields);
  return db.prepare(`UPDATE user_settings SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE user_id = ?`).bind(...cols.map((c) => fields[c]), userId);
}

// Note a one-time thing, keeping the first time it happened.
export const setFlag = (db, userId, key, at = nowIso()) =>
  db.prepare("INSERT OR IGNORE INTO user_flags (user_id, key, at) VALUES (?, ?, ?)").bind(userId, key, at);
