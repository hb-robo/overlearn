-- Link preview for a source (Hayden, 2026-12-21): the page's own preview image,
-- title and description (Open Graph), read when the link is saved. Shown as a
-- banner on the source's History row. All optional; null when the page has none.
ALTER TABLE sources ADD COLUMN preview_image TEXT CHECK (preview_image IS NULL OR length(preview_image) <= 500);
ALTER TABLE sources ADD COLUMN preview_title TEXT CHECK (preview_title IS NULL OR length(preview_title) <= 200);
ALTER TABLE sources ADD COLUMN preview_desc TEXT CHECK (preview_desc IS NULL OR length(preview_desc) <= 300);
