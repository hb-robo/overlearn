// SQL fragments for reading a game (a row of matches + ow_matches) and its
// picks (match_picks). Readers build their queries from these instead of
// from compatibility views, so every query names the real tables.
//
//   FROM ${MATCH_FROM}      -> m = matches, o = ow_matches (mode, format, patch,
//                              competitive, stack_size live on o)
//   ${MAP_ID}               -> the game's map entity id (the 'map' pick)
//   ${PICK_COLS}            -> a pick as {id, match_id, hero_id, goal_id, ordinal, created_at}

export const MATCH_FROM = "matches m JOIN ow_matches o ON o.match_id = m.id";

// The map is a pick with slot 'map'; the first by ordinal is the game's map.
export const MAP_ID = "(SELECT p.entity_id FROM match_picks p WHERE p.match_id = m.id AND p.slot = 'map' ORDER BY p.ordinal LIMIT 1)";

// Every column readers used to get from the old ow_match_log shape (SELECT *).
export const MATCH_COLS = `m.id, m.user_id, m.game_id, m.played_at, o.mode_id, m.result, m.replay_code, o.patch_id, m.reviewed_at,
  m.created_at, m.updated_at, o.format_id, o.competitive, o.stack_size, m.legacy_note, m.source, m.coming_in_skipped, m.no_lesson, ${MAP_ID} AS map_id`;

// A pick of the player's own hero (slot 'me'), under the alias `mh`:
// FROM match_picks mh ... WHERE mh.slot = 'me'
export const PICK_COLS = "mh.id, mh.match_id, mh.entity_id AS hero_id, mh.goal_id, mh.ordinal, mh.created_at";
export const ME = "mh.slot = 'me'";

// The parts a pick was played on, as (pick_id, part_id, ordinal, dim) rows:
// map stages (ow_pick_parts, dim 'stage') and situations (ow_pick_situations,
// dim = the situation's kind, ordered after every stage).
export const PICK_PARTS = `SELECT pp.pick_id, pp.part_id, mp.ordinal, 'stage' AS dim FROM ow_pick_parts pp JOIN ow_map_parts mp ON mp.id = pp.part_id
  UNION ALL SELECT ps.pick_id, ps.situation_id, s.ordinal + 100, s.kind FROM ow_pick_situations ps JOIN ow_situations s ON s.id = ps.situation_id`;

// Part ids of pick `pickRef` as a JSON array, in play order (stages first).
export const partsJson = (pickRef) => `(SELECT json_group_array(part_id) FROM (SELECT hp.part_id FROM (${PICK_PARTS}) hp
  WHERE hp.pick_id = ${pickRef} ORDER BY hp.ordinal))`;

// Ally and enemy picks of the given games as {id, match_id, side, hero_id,
// created_at, part_id}; part_id is the lowest part id of the pick, or null.
export const othersStmt = (db, ids) =>
  db
    .prepare(
      `SELECT p.id, p.match_id, p.slot AS side, p.entity_id AS hero_id, p.created_at,
         (SELECT x.part_id FROM (${PICK_PARTS}) x WHERE x.pick_id = p.id ORDER BY x.part_id LIMIT 1) AS part_id
       FROM match_picks p WHERE p.slot IN ('ally', 'enemy') AND p.match_id IN (${ids.map(() => "?").join(",")})`,
    )
    .bind(...ids);

// What a review left on its games, as rows: a cue or a goal it made
// (kind new / goal) and a cue it rewrote (kind sharpen, with the old
// wording). There is no lessons table: this reads cues.made_in_match_id,
// goals.made_in_match_id and cue_revisions. Binds ONE parameter: the match ids
// as a JSON array (JSON.stringify(ids)), read three times through ?1. Listing
// the ids three times blew D1's 100-variable limit on a full page of 50.
export const lessonRows = () => `
  SELECT made_in_match_id AS match_id, 'new' AS kind, id AS cue_id, NULL AS goal_id, NULL AS before_if, NULL AS before_then, created_at, id AS row_id
    FROM cues WHERE made_in_match_id IN (SELECT value FROM json_each(?1))
  UNION ALL
  SELECT made_in_match_id, 'goal', NULL, id, NULL, NULL, created_at, id FROM goals WHERE made_in_match_id IN (SELECT value FROM json_each(?1))
  UNION ALL
  SELECT match_id, 'sharpen', cue_id, NULL, before_if, before_then, created_at, id FROM cue_revisions WHERE match_id IN (SELECT value FROM json_each(?1))`;
