-- Coaching links (docs: coach-side concepts doc). A coach makes an invite
-- link for one game; the student accepts it and the same row becomes the
-- active link. Rows with status 'invited' and no student are unused
-- invites. An invite works once and stops working at expires_at.
-- share_checkins / share_results: what the student lets this coach see as
-- summaries, chosen on the consent page and changeable in Settings.
ALTER TABLE coach_students ADD COLUMN expires_at TEXT;
ALTER TABLE coach_students ADD COLUMN share_checkins INTEGER NOT NULL DEFAULT 0 CHECK (share_checkins IN (0, 1));
ALTER TABLE coach_students ADD COLUMN share_results INTEGER NOT NULL DEFAULT 0 CHECK (share_results IN (0, 1));

-- One active link per coach, student and game. A student can still have
-- several coaches in a game.
CREATE UNIQUE INDEX coach_students_active_uq ON coach_students (coach_id, student_id, game_id) WHERE status = 'active';
