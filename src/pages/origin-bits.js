// "How you got it" (Hayden, 2026-12-09): a goal or cue that isn't self-made
// carries a small tag saying where it came from, in every place it shows
// (tables, goal and cue pages, Before you queue, review). One renderer so
// the wording can't drift. It labels the source; it doesn't claim the idea.
// x: a goal or cue row read with provSelect (src/data/practice/provenance.js): origin
// ('starter' | 'coach' | 'player' | 'source' | null), coach_name (the @handle
// of whoever handed it over, null if they've left), and for a source its
// source_id, source_title, source_url and source_listed.
import { html } from "../lib/html.js";

const originLabel = (x) =>
  x?.origin === "starter" ? "Starter pack"
  : x?.origin === "coach" ? (x.coach_name ? `From coach @${x.coach_name}` : "From a coach")
  : x?.origin === "player" ? (x.coach_name ? `From @${x.coach_name}` : "From a player")
  : null;

export function originTag(x) {
  if (x?.origin === "source" && x.source_title) {
    // A source with a page: the tag names it and opens it.
    if (x.source_listed) return html`<a class="tag origin" href="/sources/${x.source_id}" title="Where this came from">${x.source_title}</a>`;
    // A credit typed by the player for someone with no account: text and an optional outside link.
    const t = x.source_url ? html`<a href="${x.source_url}" target="_blank" rel="noopener noreferrer">${x.source_title} ↗</a>` : x.source_title;
    return html`<span class="tag origin" title="Credited by the player who added this">${t}</span>`;
  }
  const label = originLabel(x);
  return label ? html`<span class="tag origin" title="How you got this">${label}</span>` : "";
}

// On a goal or cue's own page: the origin behind the tag. Who wrote it, when
// that isn't the owner, and the source it came from, when the tag names
// someone else (the tag already names a source-kind source).
export function originLine(x) {
  const parts = [];
  if (x?.author_name && x.author_id && x.author_id !== x.user_id) parts.push(html`written by @${x.author_name}`);
  if (x?.origin !== "source" && x?.source_title) {
    parts.push(x.source_listed
      ? html`from <a href="/sources/${x.source_id}">${x.source_title}</a>`
      : x.source_url ? html`from <a href="${x.source_url}" target="_blank" rel="noopener noreferrer">${x.source_title} ↗</a>` : html`from ${x.source_title}`);
  }
  if (!parts.length) return "";
  return html`<p class="sub small muted">${parts.map((p, i) => html`${i ? " · " : ""}${p}`)}</p>`;
}
