-- Flashpoint points and "places played" (Hayden, 2026-12-24).
--
-- A full game does not mean a full map: a Control match visits two or three
-- of its sub-maps, a Flashpoint match three to five of its points, and on
-- Escort and Hybrid a side may never reach the 3rd section. So a match
-- records which places it visited, apart from which place each hero played.
--
--   1. Flashpoint maps get their five named points, ordered A to E as the game
--      labels them (Hayden's source): New Junk City Arena, Ducts, Refinery,
--      Junkyard, Bomb Flats; Suravasa Market, Garden, Palace, Temple, Ruins;
--      Aatlis Station, Bazaar, Resort, Town Center, Garden. A match does not
--      play them in this order; it is only the order they are listed in.
--   2. ow_match_parts(match_id, part_id): the stages the match visited. Empty
--      means not recorded. Push has no stages, so it never has rows.

INSERT INTO ow_map_parts (id, map_id, slug, label, ordinal, kind) VALUES
  ('0000000000KQ6TMX3HVGNVXXC9', '0000000000710FMFFQP7F5Z2CM', 'station', 'A · Station', 0, 'stage'),
  ('00000000003JYRA5S903S4YH52', '0000000000710FMFFQP7F5Z2CM', 'garden', 'E · Garden', 4, 'stage'),
  ('00000000009HR0TCT3DWXQF6Q8', '0000000000710FMFFQP7F5Z2CM', 'town-center', 'D · Town Center', 3, 'stage'),
  ('0000000000GZ5GH74BGGQ5QHAW', '0000000000710FMFFQP7F5Z2CM', 'bazaar', 'B · Bazaar', 1, 'stage'),
  ('0000000000X71N5FHWHXYRY082', '0000000000710FMFFQP7F5Z2CM', 'resort', 'C · Resort', 2, 'stage'),
  ('0000000000CWV2PXC5CMMFC58V', '000000000055PH00N4ZK6C0FXC', 'arena', 'A · Arena', 0, 'stage'),
  ('0000000000F63Z9ZA5NBHJ9PF0', '000000000055PH00N4ZK6C0FXC', 'the-ducts', 'B · The Ducts', 1, 'stage'),
  ('0000000000Y80Z6FP3A9A2XDGG', '000000000055PH00N4ZK6C0FXC', 'refinery', 'C · Refinery', 2, 'stage'),
  ('0000000000J9J167ADCAQF07EE', '000000000055PH00N4ZK6C0FXC', 'junkyard', 'D · Junkyard', 3, 'stage'),
  ('0000000000BP65WEKKVJ8BN2RA', '000000000055PH00N4ZK6C0FXC', 'bomb-flats', 'E · Bomb Flats', 4, 'stage'),
  ('0000000000FJVHFDY8F0T1Z33J', '000000000035WEDPMHJY9TND01', 'market', 'A · Market', 0, 'stage'),
  ('0000000000FD3NY1YH58TNPV7E', '000000000035WEDPMHJY9TND01', 'garden', 'B · Garden', 1, 'stage'),
  ('0000000000FJ55FT1M6YXQTPW9', '000000000035WEDPMHJY9TND01', 'palace', 'C · Palace', 2, 'stage'),
  ('000000000035MQJ4ZWG781YJ3B', '000000000035WEDPMHJY9TND01', 'temple', 'D · Temple', 3, 'stage'),
  ('0000000000T0RQX8SWQYDFYKWB', '000000000035WEDPMHJY9TND01', 'ruins', 'E · Ruins', 4, 'stage');

CREATE TABLE ow_match_parts (
  match_id TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  part_id TEXT NOT NULL REFERENCES ow_map_parts (id),
  PRIMARY KEY (match_id, part_id)
) WITHOUT ROWID;
