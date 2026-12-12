-- One ranked list per hero (Hayden, 2026-12-12): coach-assigned goals first
-- (the coach's order), then pinned goals, then the rest, widest scope first
-- unless the player has rearranged them. rank_pos is that manual order
-- (lower = earlier; NULL = never moved, so the default order applies).
ALTER TABLE goals ADD COLUMN rank_pos INTEGER;
