// How a goal or cue reached its owner (migration 0063). One item_provenance
// row per item, none when the player made it themselves. Two separate facts:
//   delivery  kind (starter | coach | player | source) and from_user_id, who
//             handed it over. It decides the tag.
//   origin    author_id on the goal or cue (who wrote it) and source_id on the
//             row (where it came from). Both travel with copies.
// A credit ("From Tale's VOD review") is a source with listed = 0: a row with
// a title and a link, but no page, nothing in anyone's feed. A copy never
// points at a credit another player owns; it gets one of its own.
//
// Rows that read goals or cues add provSelect and provJoin to get the fields
// the tag needs: origin (the kind), from_user_id, source_id, source_title,
// source_url, source_listed, coach_name (the @handle of from_user_id) and
// author_name (of author_id).
import { nowIso } from "../lib/time.js";

export const provSelect = `p.kind AS origin, p.from_user_id, p.source_id, ps.title AS source_title, ps.url AS source_url,
  ps.listed AS source_listed, pu.username AS coach_name, au.username AS author_name`;

// itemKind: "goal" or "cue"; alias: the goals or cues alias in the query.
export const provJoin = (itemKind, alias) => `LEFT JOIN item_provenance p ON p.${itemKind}_id = ${alias}.id
  LEFT JOIN sources ps ON ps.id = p.source_id LEFT JOIN users pu ON pu.id = p.from_user_id LEFT JOIN users au ON au.id = ${alias}.author_id`;

// The credit source of one owner and game, matched by its words.
const SAME = "user_id = ?1 AND game_id = ?2 AND listed = 0 AND title = ?3 AND url IS ?4";
const creditSource = (db, userId, gameId, { text, url }) =>
  db.prepare(`INSERT INTO sources (id, user_id, game_id, title, url, created_at, updated_at, listed)
    SELECT lower(hex(randomblob(16))), ?1, ?2, ?3, ?4, ?5, ?5, 0 WHERE NOT EXISTS (SELECT 1 FROM sources WHERE ${SAME})`)
    .bind(userId, gameId, text, url ?? null, nowIso());

// prov: { kind, from, sourceId, credit: { text, url } }. kind defaults to
// 'source'. sourceId is a source with a page (or the owner's own); credit makes
// (or reuses) an unlisted source of the owner's. Returns the statements that
// record it for an item that has no row yet.
export function provenanceStmts(db, { itemKind, itemId, userId, gameId, prov }) {
  if (!prov) return [];
  const col = `${itemKind}_id`;
  const kind = prov.kind ?? "source";
  if (prov.credit) {
    const { text, url } = prov.credit;
    return [
      creditSource(db, userId, gameId, prov.credit),
      db.prepare(`INSERT INTO item_provenance (${col}, kind, from_user_id, source_id) SELECT ?5, ?6, ?7, id FROM sources WHERE ${SAME} LIMIT 1`)
        .bind(userId, gameId, text, url ?? null, itemId, kind, prov.from ?? null),
    ];
  }
  return [
    db.prepare(`INSERT INTO item_provenance (${col}, kind, from_user_id, source_id) VALUES (?, ?, ?, ?)`)
      .bind(itemId, kind, prov.from ?? null, prov.sourceId ?? null),
  ];
}

// What a copy of one of the owner's items carries over: who wrote it and where
// it came from. A source with a page is shared as it is; a credit is the
// owner's, so the copy gets one of its own (prov.credit).
export async function originOf(db, itemKind, itemId, ownerId) {
  const table = itemKind === "cue" ? "cues" : "goals";
  const row = await db.prepare(`SELECT i.author_id, ps.id AS source_id, ps.title, ps.url, ps.listed
    FROM ${table} i LEFT JOIN item_provenance p ON p.${itemKind}_id = i.id LEFT JOIN sources ps ON ps.id = p.source_id
    WHERE i.id = ? AND i.user_id = ?`).bind(itemId, ownerId).first();
  if (!row) return { authorId: null, source: {} };
  const source = !row.source_id ? {} : row.listed ? { sourceId: row.source_id } : { credit: { text: row.title, url: row.url } };
  return { authorId: row.author_id, source };
}

const getProvenance = (db, itemKind, itemId) =>
  db.prepare(`SELECT p.kind, p.from_user_id, p.source_id, ps.title, ps.url, ps.listed
    FROM item_provenance p LEFT JOIN sources ps ON ps.id = p.source_id WHERE p.${itemKind}_id = ?`).bind(itemId).first();

// A credit can be typed or cleared on any item that isn't linked to a source
// with a page.
export const creditEditable = (x) => !x?.source_id || x.source_listed === 0;

// The credit on the edit form: the words of the item's unlisted source.
export const creditOf = (x) => (x?.source_id && x.source_listed === 0 ? { credit_text: x.source_title, credit_url: x.source_url ?? "" } : { credit_text: "", credit_url: "" });

// Replace the credit on one of the owner's items (empty clears it), unless it
// is linked to a source with a page. The delivery tag stays; only the source
// changes. Credits nobody uses any more are deleted.
export async function setCredit(db, { itemKind, itemId, userId, gameId, credit }) {
  const col = `${itemKind}_id`;
  const table = itemKind === "cue" ? "cues" : "goals";
  const cur = await getProvenance(db, itemKind, itemId);
  if (cur?.source_id && cur.listed === 1) return false;
  const has = Boolean(credit?.text);
  const stmts = [];
  if (!cur || cur.kind === "source") {
    stmts.push(
      db.prepare(`DELETE FROM item_provenance WHERE ${col} = ?1 AND ${col} IN (SELECT id FROM ${table} WHERE user_id = ?2)`).bind(itemId, userId),
      ...provenanceStmts(db, { itemKind, itemId, userId, gameId, prov: has ? { credit } : null }),
    );
  } else if (has) {
    stmts.push(
      creditSource(db, userId, gameId, credit),
      db.prepare(`UPDATE item_provenance SET source_id = (SELECT id FROM sources WHERE ${SAME} LIMIT 1) WHERE ${col} = ?5 AND ${col} IN (SELECT id FROM ${table} WHERE user_id = ?1)`).bind(userId, gameId, credit.text, credit.url ?? null, itemId),
    );
  } else {
    stmts.push(db.prepare(`UPDATE item_provenance SET source_id = NULL WHERE ${col} = ?1 AND ${col} IN (SELECT id FROM ${table} WHERE user_id = ?2)`).bind(itemId, userId));
  }
  stmts.push(pruneCredits(db, userId));
  await db.batch(stmts);
  return true;
}

export const pruneCredits = (db, userId) =>
  db.prepare("DELETE FROM sources WHERE user_id = ? AND listed = 0 AND NOT EXISTS (SELECT 1 FROM item_provenance p WHERE p.source_id = sources.id)").bind(userId);
