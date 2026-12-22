// How a goal or cue reached its owner (migration 0063). One item_provenance
// row per item, none when the player made it themselves.
//   kind  starter | coach | player | source
//   from_user_id  who handed it over (coach, player)
//   source_id     the source it came from (source)
// A credit ("From Tale's VOD review") is a source with listed = 0: a row with
// a title and a link, but no page, nothing in anyone's feed.
//
// Rows that read goals or cues add provSelect and provJoin to get the fields
// the tag needs. goals and cues still have frozen pre-0063 columns of the
// same names (origin, source_id); provSelect comes after g.* / c.* in the
// SELECT so these values win, and nothing reads the frozen ones. Fields: origin (the kind), from_user_id, source_id, source_title,
// source_url, source_listed and coach_name (the @handle of from_user_id).

import { nowIso } from "../lib/time.js";

export const provSelect = `p.kind AS origin, p.from_user_id, p.source_id, ps.title AS source_title, ps.url AS source_url,
  ps.listed AS source_listed, pu.username AS coach_name`;

// itemKind: "goal" or "cue"; alias: the goals or cues alias in the query.
export const provJoin = (itemKind, alias) => `LEFT JOIN item_provenance p ON p.${itemKind}_id = ${alias}.id
  LEFT JOIN sources ps ON ps.id = p.source_id LEFT JOIN users pu ON pu.id = p.from_user_id`;

// prov is one of
//   { kind: "starter" }
//   { kind: "coach" | "player", from: userId }
//   { kind: "source", sourceId }
//   { credit: { text, url } }   a source of the owner's with no page
// Returns the statements that record it for an item that has none yet.
export function provenanceStmts(db, { itemKind, itemId, userId, gameId, prov }) {
  if (!prov) return [];
  const col = `${itemKind}_id`;
  if (prov.credit) {
    const { text, url } = prov.credit;
    const same = "user_id = ?1 AND game_id = ?2 AND listed = 0 AND title = ?3 AND url IS ?4";
    return [
      db.prepare(`INSERT INTO sources (id, user_id, game_id, title, url, created_at, updated_at, listed)
        SELECT lower(hex(randomblob(16))), ?1, ?2, ?3, ?4, ?5, ?5, 0 WHERE NOT EXISTS (SELECT 1 FROM sources WHERE ${same})`)
        .bind(userId, gameId, text, url ?? null, nowIso()),
      db.prepare(`INSERT INTO item_provenance (${col}, kind, source_id) SELECT ?5, 'source', id FROM sources WHERE ${same} LIMIT 1`)
        .bind(userId, gameId, text, url ?? null, itemId),
    ];
  }
  return [
    db.prepare(`INSERT INTO item_provenance (${col}, kind, from_user_id, source_id) VALUES (?, ?, ?, ?)`)
      .bind(itemId, prov.kind, prov.from ?? null, prov.sourceId ?? null),
  ];
}

export const getProvenance = (db, itemKind, itemId) =>
  db.prepare(`SELECT p.kind, p.from_user_id, p.source_id, ps.title, ps.url, ps.listed
    FROM item_provenance p LEFT JOIN sources ps ON ps.id = p.source_id WHERE p.${itemKind}_id = ?`).bind(itemId).first();

// A credit can be typed or cleared on an item that has none or already has
// one. Anything else (starter, coach, player, a source with a page) has a
// tag that isn't the player's to retype.
export const creditEditable = (x) => !x?.origin || (x.origin === "source" && x.source_listed === 0);

// The credit on the edit form: the source's words when it has no page.
export const creditOf = (x) => (x?.origin === "source" && x.source_listed === 0 ? { credit_text: x.source_title, credit_url: x.source_url ?? "" } : { credit_text: "", credit_url: "" });

// Replace the credit on one of the owner's items (null clears it), if the
// item's current tag may be changed. Credits nobody uses any more are deleted.
export async function setCredit(db, { itemKind, itemId, userId, gameId, credit }) {
  const cur = await getProvenance(db, itemKind, itemId);
  if (cur && !(cur.kind === "source" && cur.listed === 0)) return false;
  await db.batch([
    db.prepare(`DELETE FROM item_provenance WHERE ${itemKind}_id = ?`).bind(itemId),
    ...provenanceStmts(db, { itemKind, itemId, userId, gameId, prov: credit?.text ? { credit } : null }),
    pruneCredits(db, userId),
  ]);
  return true;
}

export const pruneCredits = (db, userId) =>
  db.prepare("DELETE FROM sources WHERE user_id = ? AND listed = 0 AND NOT EXISTS (SELECT 1 FROM item_provenance p WHERE p.source_id = sources.id)").bind(userId);
