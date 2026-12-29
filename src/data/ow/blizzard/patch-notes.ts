/**
 * Parses Blizzard's HTML patch notes to detect replay wipe events, hero kit 
 * changes, season boundaries, and new modes/formats.
 */
import { decodeHTML } from "entities";
import { errorMessage } from "../../../lib/errors.ts";
import { fromLocalInput } from "../../../lib/time.js";
import type { Flag } from "../../rows.js";

/**
 * Struct for parsed patch details from Blizzard's patch notes HTML
 */
export interface DetectedPatch {
  version: string; // Date in post's title (YYYY-MM-DD), identifies patch
  title: string; // Generated label e.g. "Season 6", "Hotfix", "Bug fix update"
  source_url: string; // URL of the patch notes monthly archive page
  released_at: string; // UTC ISO 8601 timestamp of patch release date, 11:00 AM Pacific Time assumed
  wipes_replays: Flag; // 1 if the patch wipes replays, 0 if it keeps them
  // 1 if the patch notes explicitly mention replays being wiped or kept,
  // or if a later patch explicitly mentions that this patch's replays are still available
  confirmed: Flag;
  replay_note: string; // Quoted sentence or reason for the replay status
}

const PATCH_NOTES_BASE_URI = "https://overwatch.blizzard.com/en-us/news/patch-notes/";

// Post HTML ID, e.g. <div class="anchor" id="patch-2026-02-09">.
// This is the post's publication date, not necessarily the patch's release date
const POST_ID_REGEX: RegExp = /\bid="patch-\d{4}-\d{2}-\d{2}"[^>]*>/g;
// Post title element, e.g. <h3 class="PatchNotes-patchTitle">Overwatch 2 Patch Notes – February 9, 2026</h3>
const TITLE_CLASS_REGEX: RegExp = /<h3 class="PatchNotes-patchTitle"[^>]*>([\s\S]*?)<\/h3>/;
// Post title text, e.g. "Overwatch 2 Patch Notes – February 9, 2026"
// Used to extract the patch's release date from the post title.
const POST_TITLE_REGEX: RegExp = /^\s*Overwatch(?: 2)?(?: Retail)? Patch Notes\s*[–—-]\s*([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})\s*$/;
// Replay wipe/keep lines, e.g. "Replay codes from the November 3 patch are still available."
const REPLAY_CODES_STR: string = String.raw`Replay codes?(?: and highlights)?(?: from (?:the )?(?:previous|([A-Za-z]+\.? \d{1,2}(?:st|nd|rd|th)?(?:, \d{4})?)) (?:patch|update)(?: and onwards?)?)?`;
const REPLAYS_WIPED_REGEX: RegExp = new RegExp(
  String.raw`${REPLAY_CODES_STR} (?:(?:have been|has been|were|are|are being|will be) (?:wiped|removed|reset)|(?:are|is) (?:no longer|not) available)\b[^.\n]*\.?`, "i"
);
const REPLAYS_KEPT_REGEX: RegExp = new RegExp(
  String.raw`${REPLAY_CODES_STR} (?:(?:are|is|remain) (?:still )?available|(?:have|has|were) not been (?:wiped|removed|reset))\b[^.\n]*\.?`, "i"
);
// Season launch lines to begin a post, e.g. "Season 6: Chasing Shadows"
const SEASON_LAUNCH_REGEX: RegExp = /\bSeason (\d+)\s*[:–—-]/;

const MONTHS: Array<string> = [
  "january", 
  "february", 
  "march", 
  "april", 
  "may", 
  "june", 
  "july", 
  "august", 
  "september", 
  "october", 
  "november", 
  "december"
];

/**
 * Builds a URL to fetch specific year-month spans of Blizzard patch notes
 */
function monthUrl(year: number, month: number): string {
  const paddedMonth: string = String(month).padStart(2, "0");
  return `${PATCH_NOTES_BASE_URI}live/${year}/${paddedMonth}/`;
}

/**
 * Turns HTML into plain text, with each block's text on a line of its own
 */
function pageText(html: string): string {
  // drop all embedded HTML scripts and styles in their entirety
  const withoutScripts: string = html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  // drop inline tags, which can sit inside a sentence, without ending the line
  const withoutInline: string = withoutScripts.replace(/<\/?(?:a|b|strong|i|em|u|span)\b[^>]*>/gi, "");
  // remove all other tags from the remaining text, and separate them into lines
  const withoutTags: string = withoutInline.replace(/<[^>]+>/g, "\n");

  // normalize the remaining text
  const decoded: string = decodeHTML(withoutTags);
  const singleSpaced: string = decoded.replace(/[^\S\n]+/g, " ");
  const withoutBlankLines: string = singleSpaced.replace(/\s*\n\s*/g, "\n");

  return withoutBlankLines;
}

/**
 * Builds a YYYY-MM-DD string from year/month/day strings, or returns null on error
 */
function toIsoDate(year: string, monthName: string, day: string): string | null {
  // returns the month number by looking up the first 3 letters of the month
  const monthIndex: number = MONTHS.findIndex(
    (x) => x.startsWith(monthName.toLowerCase().slice(0, 3))
  );
  if (monthIndex < 0 || monthIndex > 11) return null;

  // check for and terminate if date invalid;
  // an impossible date like February 31 rolls over into the next month
  const date: Date = new Date(Date.UTC(Number(year), monthIndex, Number(day)));
  if (date.getUTCMonth() !== monthIndex) return null;

  const month: number = monthIndex + 1;
  const paddedMonth: string = String(month).padStart(2, "0");
  const paddedDay: string = String(day).padStart(2, "0")
  return `${year}-${paddedMonth}-${paddedDay}`
};

/** 
 * Returns a patch kind descriptor (e.g. Season launch, Hotfic, Bug fix, etc.)
 * Evaluates both the patch header and it's post's opening line.
 */
function patchKind(notes: string): string {
  const lines: string[] = notes.trim().split("\n");
  const heading: string = lines[0] ?? "";
  const next: string = lines[1] ?? "";

  const season: RegExpExecArray | null = SEASON_LAUNCH_REGEX.exec(heading);
  if (season && !/mid-?season/i.test(heading)) return `Season ${season[1]}`;

  const openingLine: string = /^\s*This\b[^.]*/.exec(next)?.[0] ?? "";
  for (const text of [heading, openingLine]) {
    if (/Hotfix/i.test(text)) return "Hotfix";
    if (/Client (?:Update|Patch)/i.test(text)) return "Client update";
    if (/Bug Fix/i.test(text)) return "Bug fix update";
  }
  return "Patch";
}

// TODO: simplify and standardize
// Patch notes page HTML -> one entry per patch date, oldest first.
export function parsePatchNotes(page: string, sourceUrl: string): Array<DetectedPatch> {
  const posts: RegExpExecArray[] = [...page.matchAll(POST_ID_REGEX)];
  
  const byDate: Map<string, string> = new Map<string, string>();
  posts.forEach((post: RegExpExecArray, i: number) => {
    const body: string = page.slice(
      post.index + post[0].length, 
      posts[i + 1]?.index
    );
    const heading: RegExpExecArray | null = TITLE_CLASS_REGEX.exec(body);
    if (!heading) return;
    const title: RegExpExecArray | null = POST_TITLE_REGEX.exec(pageText(heading[1]));
    if (!title) return;
    const version: string | null = toIsoDate(title[3], title[1], title[2]);
    if (!version) return;

    const notes: string = pageText(body.slice(heading.index + heading[0].length));
    byDate.set(version, `${(byDate.get(version) ?? "")}\n${notes}`);
  });

  const out = [...byDate].sort(([a], [b]) => (a < b ? -1 : 1)).map(([version, notes]): DetectedPatch & { keptFrom?: string } => {
    const base = { 
      version, 
      title: patchKind(notes), 
      source_url: sourceUrl, 
      released_at: fromLocalInput(`${version}T11:00`, "America/Los_Angeles") as string 
    };
    
    const wiped = REPLAYS_WIPED_REGEX.exec(notes);
    if (wiped) return { ...base, wipes_replays: 1, confirmed: 1, replay_note: wiped[0] };
    
    const kept = REPLAYS_KEPT_REGEX.exec(notes);
    if (kept) return { ...base, wipes_replays: 0, confirmed: 1, replay_note: kept[0], keptFrom: kept[1] };
    
    return { ...base, wipes_replays: 1, confirmed: 0, replay_note: "No replay line. A full patch starts a new replay version." };
  });
  // "Codes from the November 3 patch are still available" confirms that
  // the November 3 patch started a replay version.
  for (const p of out) {
    if (!p.keptFrom) continue;
    // Safe on long input: no nested or overlapping quantifiers.
    const [, mon, d, y] = /^([A-Za-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?(?:, (\d{4}))?$/.exec(p.keptFrom) ?? [];
    const target = mon && out.find((q) => q.version === toIsoDate(y ?? p.version.slice(0, 4), mon, d));
    if (target && !target.confirmed) {
      target.confirmed = 1;
      target.replay_note = `No replay line. A full patch starts a new replay version; the ${p.version} notes say codes "from the ${p.keptFrom} patch are still available".`;
    }
    delete p.keptFrom;
  }
  return out;
}

// TODO: simplify and standardize
// This month's and last month's archive pages.
export async function fetchRecent(fetchImpl: typeof fetch = fetch, nowMs = Date.now()) {
  const d = new Date(nowMs);
  const months = [
    [d.getUTCFullYear(), d.getUTCMonth() + 1],
    d.getUTCMonth() === 0 ? [d.getUTCFullYear() - 1, 12] : [d.getUTCFullYear(), d.getUTCMonth()],
  ];
  const found: Array<DetectedPatch> = [];
  const errors: string[] = [];
  for (const [y, m] of months) {
    const url = monthUrl(y, m);
    try {
      const res = await fetchImpl(url, { headers: { accept: "text/html", "user-agent": "Overlearn patch watcher" }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        errors.push(`${url}: HTTP ${res.status}`);
        continue;
      }
      found.push(...parsePatchNotes(await res.text(), url));
    } catch (e) {
      errors.push(`${url}: ${errorMessage(e)}`);
    }
  }
  return { found, errors };
}
