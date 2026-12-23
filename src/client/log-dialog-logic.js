// Two decisions in the log dialog (log-dialog.js), kept apart for unit tests.

// A save lands on a page with ?saved=...; anything else is the form again,
// with its errors.
export const wasSaved = (redirected, url) => Boolean(redirected && /[?&]saved=/.test(url));

// Only a plain left click opens the dialog; a modified click (new tab, new
// window) keeps the link's own behavior.
export const isPlainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
