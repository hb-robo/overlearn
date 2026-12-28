// Replay deadlines (docs/plans/04-data-plan.md, "Replay deadlines"). Under the
// patch_wipe policy a game's replay can be watched until the first patch after
// it that wipes replays; ttl_days games get a fixed number of days. Works on
// the patch list that patches.js loads whole.
import { nowIso } from "../../lib/time.js";
import { MATCH_FROM } from "../log/match-sql.js";

// Oldest first, wiping patches only.
const wipes = (patches) => patches.filter((p) => p.wipes_replays).sort((a, b) => (a.released_at < b.released_at ? -1 : 1));

// The next wiping patch after now (announced or expected), or null.
export function nextWipe(patches, nowMs = Date.now()) {
  const now = nowIso(nowMs);
  return wipes(patches).find((p) => p.released_at > now) ?? null;
}

// The most recent wiping patch that is out, or null. Games played before it
// can't be watched any more.
function lastWipe(patches, nowMs = Date.now()) {
  const now = nowIso(nowMs);
  return wipes(patches).filter((p) => p.released_at <= now).at(-1) ?? null;
}

// Whether a game's replay can still be watched, and until when.
//   null: the game has no replay rule (policy none).
//   { state: "wiped", at, patch }: a patch wiped it (or its TTL ran out).
//   { state: "due", at, patch }: a wipe is known; review before `at`.
//     patch.confirmed = 0 means the date is expected, not announced.
//   { state: "live", at: null }: no wipe known yet.
// This is about the replay itself, code or not: before a code is saved, the
// game sits in the in-game replay list, which a wipe empties too.
export function replayState(game, patches, m, nowMs = Date.now()) {
  if (game.replay_policy === "ttl_days") {
    const at = nowIso(Date.parse(m.played_at) + game.replay_ttl_days * 86400000);
    return { state: Date.parse(at) <= nowMs ? "wiped" : "due", at, patch: null };
  }
  if (game.replay_policy !== "patch_wipe") return null;
  const p = wipes(patches).find((x) => x.released_at > m.played_at);
  if (!p) return { state: "live", at: null, patch: null };
  return { state: Date.parse(p.released_at) <= nowMs ? "wiped" : "due", at: p.released_at, patch: p };
}

// Games played before this have lost their replay ("" = none have).
export function replaySince(game, patches, nowMs = Date.now()) {
  if (game.replay_policy === "ttl_days") return nowIso(nowMs - game.replay_ttl_days * 86400000);
  return lastWipe(patches, nowMs)?.released_at ?? "";
}

// Games to review whose replay still plays: played after the last wipe.
export async function liveToReviewCount(db, game, userId, patches, toReviewSql, nowMs = Date.now()) {
  if (game.replay_policy === "none") return 0;
  const since = replaySince(game, patches, nowMs);
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM ${MATCH_FROM} WHERE m.user_id = ? AND m.game_id = ? AND m.played_at > ? AND ${toReviewSql}`)
    .bind(userId, game.id, since)
    .first();
  return row?.n ?? 0;
}

// Games logged after this one: the in-game replay list keeps only the most
// recent matches (about 50 for Overwatch), so an old game without a saved
// code may have dropped off it even before a wipe.
export async function newerGames(db, m) {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM matches WHERE user_id = ? AND game_id = ? AND played_at > ?")
    .bind(m.user_id, m.game_id, m.played_at)
    .first();
  return row?.n ?? 0;
}
