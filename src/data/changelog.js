// Changelog notes. published_at NULL = draft.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";

export async function listEntries(db, { drafts = false, limit = 100 } = {}) {
  const where = drafts ? "" : "WHERE published_at IS NOT NULL";
  const { results } = await db
    .prepare(`SELECT * FROM changelog_entries ${where} ORDER BY COALESCE(published_at, created_at) DESC, id DESC LIMIT ?`)
    .bind(limit)
    .all();
  return results;
}

export const getEntry = (db, id) => db.prepare("SELECT * FROM changelog_entries WHERE id = ?").bind(id).first();

// publish: true publishes (keeping the first publish date), false unpublishes.
export async function saveEntry(db, { id, title, body, publish }) {
  const now = nowIso();
  if (!id) {
    const nid = ulid();
    await db.prepare("INSERT INTO changelog_entries (id, title, body, published_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(nid, title, body, publish ? now : null, now, now).run();
    return nid;
  }
  await db.prepare("UPDATE changelog_entries SET title = ?, body = ?, published_at = CASE WHEN ? THEN COALESCE(published_at, ?) ELSE NULL END, updated_at = ? WHERE id = ?")
    .bind(title, body, publish ? 1 : 0, now, now, id).run();
  return id;
}

export const deleteEntry = (db, id) => db.prepare("DELETE FROM changelog_entries WHERE id = ?").bind(id).run();
