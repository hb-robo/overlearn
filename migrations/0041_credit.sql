-- Credit for someone with no account (Hayden, 2026-12-12): a goal or cue the
-- player wrote down from a coach's VOD review can say so, as free text and an
-- optional link. It creates no account, link, badge or notification for the
-- person credited. Separate from `origin` (its CHECK can't be widened in place).
ALTER TABLE goals ADD COLUMN credit_text TEXT;
ALTER TABLE goals ADD COLUMN credit_url TEXT;
ALTER TABLE cues ADD COLUMN credit_text TEXT;
ALTER TABLE cues ADD COLUMN credit_url TEXT;
