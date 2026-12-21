-- Sources whose preview came back empty (YouTube links, before they got their
-- own reader) are tried again once by the background catch-up.
UPDATE sources SET preview_checked_at = NULL WHERE preview_image IS NULL AND url IS NOT NULL;
