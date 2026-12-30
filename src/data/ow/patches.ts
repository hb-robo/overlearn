// Reads and saves game patches. The replay deadlines (log/replay.js) and the cron
// watcher (blizzard/sync-patches.ts) work from this table. It is small (a few rows
// a month), so pages load it whole.
import { selectRows } from "../../lib/db.ts";
import { ulid } from "../../lib/ulid.js";
import { keepEdited } from "../hand-edits.ts";
import type { Flag } from "../rows.d.ts";
import type { OwGamePatchRow } from "./rows.d.ts";

/**
 * One patch's details as the watcher read them off the patch notes
 */
export interface DetectedPatch {
  version: string; // Date in post's title (YYYY-MM-DD), identifies patch
  title: string; // Generated label e.g. "Season 6", "Hotfix", "Bug fix update"
  source_url: string; // URL of the patch notes monthly archive page
  released_at: string; // UTC ISO 8601 timestamp of patch release date, 11:00 AM Pacific Time assumed
  wipes_replays: Flag; // 1 if the patch wipes replays, 0 if it keeps them
  // 1 if the patch notes explicitly mention replays being wiped or kept,
  // or if a later patch explicitly mentions that this patch's replays are still available
  confirmed: Flag;
  replay_note: string; // Quoted sentence or reason for the replay status
}

export async function listPatches(db: D1Database) {
  return selectRows<OwGamePatchRow>(db, "SELECT * FROM ow_game_patches ORDER BY released_at DESC");
}

export async function getPatch(db: D1Database, id: string) {
  return db.prepare("SELECT * FROM ow_game_patches WHERE id = ?").bind(id).first<OwGamePatchRow>();
}

// Points every match at the latest patch out at the time of the game. Run after
// adding, moving or removing a patch.
function repoint(db: D1Database) {
  return db
    .prepare(
      `UPDATE ow_matches SET patch_id = (
         SELECT p.id FROM ow_game_patches p JOIN matches m ON m.id = ow_matches.match_id
         WHERE p.released_at <= m.played_at
         ORDER BY p.released_at DESC LIMIT 1)`,
    );
}

// A patch belongs to the latest season that had started when it came out, and
// a season starts with the patch titled "Season N" (the watcher, or an admin
// moving that patch, moves the season). Patch titles carry no year, so "Season
// N" means the newest era's season N. Run after any patch change.
export function seasonStmts(db: D1Database) {
  return [
    db
      .prepare(
        `UPDATE ow_seasons SET starts_at = ${keepEdited("ow_seasons", "starts_at", { fresh: "(SELECT min(p.released_at) FROM ow_game_patches p WHERE p.title = 'Season ' || ow_seasons.number)" })}
         WHERE era = (SELECT x.era FROM ow_seasons x ORDER BY x.starts_at DESC LIMIT 1)
           AND EXISTS (SELECT 1 FROM ow_game_patches p WHERE p.title = 'Season ' || ow_seasons.number)`,
      ),
    db
      .prepare(
        `UPDATE ow_game_patches SET season_id = (
           SELECT s.id FROM ow_seasons s WHERE s.starts_at <= ow_game_patches.released_at
           ORDER BY s.starts_at DESC LIMIT 1)`,
      ),
  ];
}

const FIELDS = ["released_at", "version", "title", "wipes_replays", "confirmed", "replay_note", "source_url"] as const;

/** The fields the patch form or the watcher saves; savePatch stores a missing one as null */
type PatchFields = Pick<OwGamePatchRow, "released_at"> & Partial<Pick<OwGamePatchRow, (typeof FIELDS)[number]>>;

// Insert or update one patch (by id), then repoint matches.
export async function savePatch(db: D1Database, p: PatchFields, id: string | null = null) {
  const vals = FIELDS.map((k) => p[k] ?? null);
  const stmt = id
    ? db
        .prepare(`UPDATE ow_game_patches SET ${FIELDS.map((k, i) => `${k} = ?${i + 1}`).join(", ")} WHERE id = ?${FIELDS.length + 1}`)
        .bind(...vals, id)
    : db
        .prepare(`INSERT INTO ow_game_patches (id, ${FIELDS.join(", ")}) VALUES (?, ${FIELDS.map(() => "?").join(", ")})`)
        .bind(ulid(Date.parse(p.released_at) || Date.now()), ...vals);
  await db.batch([stmt, ...seasonStmts(db), repoint(db)]);
}

export async function confirmPatch(db: D1Database, id: string) {
  await db.prepare("UPDATE ow_game_patches SET confirmed = 1 WHERE id = ?").bind(id).run();
}

export async function deletePatch(db: D1Database, id: string) {
  await db.batch([
    db.prepare("UPDATE ow_matches SET patch_id = NULL WHERE patch_id = ?").bind(id),
    db.prepare("DELETE FROM ow_game_patches WHERE id = ?").bind(id),
    ...seasonStmts(db),
    repoint(db),
  ]);
}

// Saves the patches the watcher read off the patch notes: [{ version, released_at,
// title, wipes_replays, confirmed, replay_note, source_url }]. Adds new versions,
// and updates an unconfirmed row (an expected patch, or one found earlier) to
// match the notes. Notes that say outright whether a patch wiped replays confirm
// the row; when the watcher had to infer it (no replay line at all), an admin
// confirms it. Never touches confirmed rows. Returns the changes, for the logs.
export async function recordDetected(db: D1Database, found: Array<DetectedPatch>) {
  const known = new Map((await listPatches(db)).map((p) => [p.version, p]));
  const changes: string[] = [];
  for (const f of found) {
    const row: PatchFields = {
      released_at: f.released_at,
      version: f.version,
      title: f.title,
      wipes_replays: f.wipes_replays,
      confirmed: f.confirmed,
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
          `INSERT INTO ow_seasons (id, era, number, seq, starts_at)
           SELECT ?1, CASE WHEN ?2 = 1 THEN ?3 ELSE COALESCE((SELECT x.era FROM ow_seasons x ORDER BY x.starts_at DESC LIMIT 1), ?3) END,
             ?2, COALESCE((SELECT max(x.seq) FROM ow_seasons x), 0) + 1, ?4
           ON CONFLICT DO NOTHING`,
        )
        .bind(ulid(Date.parse(f.released_at) || Date.now()), Number(season[1]), f.released_at.slice(0, 4), f.released_at)
        .run();
    }
    if (!had) {
      await savePatch(db, row);
      changes.push(`added ${f.version} (wipes ${row.wipes_replays}, confirmed ${row.confirmed})`);
    } else if (!had.confirmed) {
      // Keep the expected time of day when the notes only give a date.
      const keepTime = had.released_at.slice(0, 10) === f.version ? had.released_at : row.released_at;
      const same = had.wipes_replays === row.wipes_replays && had.replay_note === row.replay_note && had.confirmed === row.confirmed;
      if (!same) {
        await savePatch(db, { ...row, released_at: keepTime, title: had.title || row.title }, had.id);
        changes.push(`updated ${f.version} (wipes ${row.wipes_replays}, confirmed ${row.confirmed})`);
      }
    }
  }
  return changes;
}
