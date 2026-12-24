// Game patches and the replay deadlines they set (docs/plans/04-data-plan.md,
// "Replay deadlines"). Under the patch_wipe policy a game's replay can be
// watched until the first patch after it that wipes replays; ttl_days games
// get a fixed number of days. The table is small (a few rows a month), so
// pages load it whole and work deadlines out in JS.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { keepEdited } from "./fact-edits.js";

export async function listPatches(db, gameId) {
  const { results } = await db
    .prepare("SELECT * FROM game_patches WHERE game_id = ? ORDER BY released_at DESC")
    .bind(gameId)
    .all();
  return results;
}

export async function getPatch(db, gameId, id) {
  return db.prepare("SELECT * FROM game_patches WHERE id = ? AND game_id = ?").bind(id, gameId).first();
}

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
    .prepare(`SELECT COUNT(*) AS n FROM ow_match_log m WHERE m.user_id = ? AND m.game_id = ? AND m.played_at > ? AND ${toReviewSql}`)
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

// Matches point at the latest patch out when they were played. After a
// patch is added, moved or removed, repoint every match of that game.
function repoint(db, gameId) {
  return db
    .prepare(
      `UPDATE ow_matches SET patch_id = (
         SELECT p.id FROM game_patches p JOIN matches m ON m.id = ow_matches.match_id
         WHERE p.game_id = m.game_id AND p.released_at <= m.played_at
         ORDER BY p.released_at DESC LIMIT 1)
       WHERE match_id IN (SELECT id FROM matches WHERE game_id = ?)`,
    )
    .bind(gameId);
}

// A patch belongs to the latest season that had started when it came out, and
// a season starts with the patch titled "Season N" (the watcher, or an admin
// moving that patch, moves the season). Patch titles carry no year, so "Season
// N" means the newest era's season N. Run after any patch change.
export function seasons(db, gameId) {
  return [
    db
      .prepare(
        `UPDATE ow_seasons SET starts_at = ${keepEdited("ow_seasons", "starts_at", { fresh: "(SELECT min(p.released_at) FROM ow_game_patches p WHERE p.game_id = ow_seasons.game_id AND p.title = 'Season ' || ow_seasons.number)" })}
         WHERE game_id = ?1
           AND era = (SELECT x.era FROM ow_seasons x WHERE x.game_id = ow_seasons.game_id ORDER BY x.starts_at DESC LIMIT 1)
           AND EXISTS (SELECT 1 FROM ow_game_patches p WHERE p.game_id = ow_seasons.game_id AND p.title = 'Season ' || ow_seasons.number)`,
      )
      .bind(gameId),
    db
      .prepare(
        `UPDATE ow_game_patches SET season_id = (
           SELECT s.id FROM ow_seasons s WHERE s.game_id = ow_game_patches.game_id AND s.starts_at <= ow_game_patches.released_at
           ORDER BY s.starts_at DESC LIMIT 1)
         WHERE game_id = ?1`,
      )
      .bind(gameId),
  ];
}

const FIELDS = ["released_at", "version", "title", "wipes_replays", "confirmed", "replay_note", "source_url"];

// Insert or update one patch (by id), then repoint matches.
export async function savePatch(db, gameId, p, id = null) {
  const vals = FIELDS.map((k) => p[k] ?? null);
  const stmt = id
    ? db
        .prepare(`UPDATE ow_game_patches SET ${FIELDS.map((k, i) => `${k} = ?${i + 1}`).join(", ")} WHERE id = ?${FIELDS.length + 1} AND game_id = ?${FIELDS.length + 2}`)
        .bind(...vals, id, gameId)
    : db
        .prepare(`INSERT INTO ow_game_patches (id, game_id, ${FIELDS.join(", ")}) VALUES (?, ?, ${FIELDS.map(() => "?").join(", ")})`)
        .bind(ulid(Date.parse(p.released_at) || Date.now()), gameId, ...vals);
  await db.batch([stmt, ...seasons(db, gameId), repoint(db, gameId)]);
}

export async function confirmPatch(db, gameId, id) {
  await db.prepare("UPDATE ow_game_patches SET confirmed = 1 WHERE id = ? AND game_id = ?").bind(id, gameId).run();
}

export async function deletePatch(db, gameId, id) {
  await db.batch([
    db.prepare("UPDATE ow_matches SET patch_id = NULL WHERE patch_id = ? AND match_id IN (SELECT id FROM matches WHERE game_id = ?)").bind(id, gameId),
    db.prepare("DELETE FROM ow_game_patches WHERE id = ? AND game_id = ?").bind(id, gameId),
    ...seasons(db, gameId),
    repoint(db, gameId),
  ]);
}

// Patches the watcher read off the patch notes: [{ version, released_at,
// title, wipes_replays, explicit, replay_note, source_url }]. New versions
// are added; an unconfirmed row (an expected patch, or one found earlier)
// takes the notes' word. When the notes say outright whether replays were
// wiped, the row counts as confirmed; when the watcher had to infer it (no
// replay line at all), an admin confirms it. Confirmed rows are never
// touched. Returns what changed, for the logs.
export async function recordDetected(db, gameId, found) {
  const known = new Map((await listPatches(db, gameId)).map((p) => [p.version, p]));
  const changes = [];
  for (const f of found) {
    const row = {
      released_at: f.released_at,
      version: f.version,
      title: f.title,
      wipes_replays: f.wipes_replays ? 1 : 0,
      confirmed: f.explicit ? 1 : 0,
      replay_note: f.replay_note,
      source_url: f.source_url,
    };
    const had = known.get(f.version);
    // A "Season N" patch we have no season for starts it, in the newest era
    // (Season 1 opens a new era named for the year, as 2026 Season 1 did).
    const season = /^Season (\d+)$/.exec(f.title ?? "");
    if (!had && season) {
      await db
        .prepare(
          `INSERT INTO ow_seasons (id, game_id, era, number, seq, starts_at)
           SELECT ?1, ?2, CASE WHEN ?3 = 1 THEN ?4 ELSE COALESCE((SELECT x.era FROM ow_seasons x WHERE x.game_id = ?2 ORDER BY x.starts_at DESC LIMIT 1), ?4) END,
             ?3, COALESCE((SELECT max(x.seq) FROM ow_seasons x WHERE x.game_id = ?2), 0) + 1, ?5
           ON CONFLICT DO NOTHING`,
        )
        .bind(ulid(Date.parse(f.released_at) || Date.now()), gameId, Number(season[1]), f.released_at.slice(0, 4), f.released_at)
        .run();
    }
    if (!had) {
      await savePatch(db, gameId, row);
      changes.push(`added ${f.version} (wipes ${row.wipes_replays}, confirmed ${row.confirmed})`);
    } else if (!had.confirmed) {
      // Keep the expected time of day when the notes only give a date.
      const keepTime = had.released_at.slice(0, 10) === f.version ? had.released_at : row.released_at;
      const same = had.wipes_replays === row.wipes_replays && had.replay_note === row.replay_note && had.confirmed === row.confirmed;
      if (!same) {
        await savePatch(db, gameId, { ...row, released_at: keepTime, title: had.title || row.title }, had.id);
        changes.push(`updated ${f.version} (wipes ${row.wipes_replays}, confirmed ${row.confirmed})`);
      }
    }
  }
  return changes;
}
