-- When a source's link preview was last read, so sources made before previews
-- existed (or whose fetch failed) are tried once more in the background, not
-- on every page load.
ALTER TABLE sources ADD COLUMN preview_checked_at TEXT;
-- Sources with a preview already read at save time count as checked.
UPDATE sources SET preview_checked_at = updated_at WHERE preview_image IS NOT NULL OR preview_title IS NOT NULL;
