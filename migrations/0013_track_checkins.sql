-- Check-ins are optional per player: some find the mood grid unhelpful or
-- intrusive. Off hides the coming-in and after-game grids in the quick log
-- and saves no check-ins; existing ones are kept.
ALTER TABLE users ADD COLUMN track_checkins INTEGER NOT NULL DEFAULT 1 CHECK (track_checkins IN (0, 1));
