-- The hero is "D.Va", not "Dva". Only the display name changes: the slug
-- (dva) and the id stay, so the player-zero import, which derives ids
-- from the old tracker's "Dva", still lands on the same row. Free text
-- that spells the hero the old way (cue wording, goal titles and
-- criteria, goal notes, sharpened-lesson history) is updated to match.
UPDATE heroes SET name = 'D.Va' WHERE slug = 'dva' AND name = 'Dva';

UPDATE cues SET if_text = REPLACE(if_text, 'Dva', 'D.Va') WHERE if_text LIKE '%Dva%';
UPDATE cues SET then_text = REPLACE(then_text, 'Dva', 'D.Va') WHERE then_text LIKE '%Dva%';
UPDATE goals SET title = REPLACE(title, 'Dva', 'D.Va') WHERE title LIKE '%Dva%';
UPDATE goals SET success_text = REPLACE(success_text, 'Dva', 'D.Va') WHERE success_text LIKE '%Dva%';
UPDATE goals SET failure_text = REPLACE(failure_text, 'Dva', 'D.Va') WHERE failure_text LIKE '%Dva%';
UPDATE goal_results SET note = REPLACE(note, 'Dva', 'D.Va') WHERE note LIKE '%Dva%';
UPDATE lessons SET before_if = REPLACE(before_if, 'Dva', 'D.Va') WHERE before_if LIKE '%Dva%';
UPDATE lessons SET before_then = REPLACE(before_then, 'Dva', 'D.Va') WHERE before_then LIKE '%Dva%';
