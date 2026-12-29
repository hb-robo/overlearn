// Reads Overwatch's patch notes for the replay-deadline watcher
// (watch.ts). Blizzard titles each patch "Overwatch Retail
// Patch Notes – <Month D, YYYY>" and, from Sept 2026 on, says one of:
//   "Replay codes have been wiped."                       -> wiped
//   "Replay codes from the November 3 patch are still available." -> kept
// Full patches (season launches, mid-season patches) say neither. They
// start a new replay version, which the hotfixes after them confirm ("codes
// from the November 3 patch..."), so no replay line reads as a wipe the
// watcher had to infer, and an admin confirms it.

// TODO: rewrite file header
import { decodeHTML } from "entities";
import { errorMessage } from "../../../lib/errors.ts";
import { fromLocalInput } from "../../../lib/time.js";
import type { Flag } from "../../rows.js";

// TODO: confirm that the comments for this interface make any sense
/** One patch as the notes describe it */
export interface DetectedPatch {
  /** YYYY-MM-DD */
  version: string;
  title: string;
  source_url: string;
  released_at: string;
  wipes_replays: Flag;
  /** The notes said outright whether replays were wiped */
  explicit: boolean;
  replay_note: string;
}

const PATCH_NOTES = "https://overwatch.blizzard.com/en-us/news/patch-notes/";


// TODO: parse through constants below and clarify comments

// Every post on the page opens with <div class="anchor" id="patch-2026-02-09">.
// That is the day it was posted, which can be a day before the patch, so the
// patch's date is read from its title.
const POST: RegExp = /\bid="patch-\d{4}-\d{2}-\d{2}"[^>]*>/g;
const HEADING: RegExp = /<h3 class="PatchNotes-patchTitle"[^>]*>([\s\S]*?)<\/h3>/;
// Ends at the date: technical tests, announcements and addenda to older notes
// are posts too, but not patches.
const TITLE: RegExp = /^\s*Overwatch(?: 2)?(?: Retail)? Patch Notes\s*[–—-]\s*([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})\s*$/;
// "Replay codes", then maybe which patch they are from (group 1: its date).
// Safe on long input: no nested or overlapping quantifiers.
const CODES: string = String.raw`Replay codes?(?: and highlights)?(?: from (?:the )?(?:previous|([A-Za-z]+\.? \d{1,2}(?:st|nd|rd|th)?(?:, \d{4})?)) (?:patch|update)(?: and onwards?)?)?`;
const WIPED: RegExp = new RegExp(String.raw`${CODES} (?:(?:have been|has been|were|are|are being|will be) (?:wiped|removed|reset)|(?:are|is) (?:no longer|not) available)\b[^.\n]*\.?`, "i");
const KEPT: RegExp = new RegExp(String.raw`${CODES} (?:(?:are|is|remain) (?:still )?available|(?:have|has|were) not been (?:wiped|removed|reset))\b[^.\n]*\.?`, "i");
// A season's launch is headed "Season 6: Chasing Shadows". Without the colon or
// dash it is only a mention ("Season 18 continues"), and a patch titled
// "Season N" sets when that season starts (patches.ts).
const LAUNCH: RegExp = /\bSeason (\d+)\s*[:–—-]/;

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
  return `${PATCH_NOTES}live/${year}/${paddedMonth}/`;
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

  const season: RegExpExecArray | null = LAUNCH.exec(heading);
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
  const posts: RegExpExecArray[] = [...page.matchAll(POST)];
  
  const byDate: Map<string, string> = new Map<string, string>();
  posts.forEach((post: RegExpExecArray, i: number) => {
    const body: string = page.slice(
      post.index + post[0].length, 
      posts[i + 1]?.index
    );
    const heading: RegExpExecArray | null = HEADING.exec(body);
    if (!heading) return;
    const title: RegExpExecArray | null = TITLE.exec(pageText(heading[1]));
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
    
    const wiped = WIPED.exec(notes);
    if (wiped) return { ...base, wipes_replays: 1, explicit: true, replay_note: wiped[0] };
    
    const kept = KEPT.exec(notes);
    if (kept) return { ...base, wipes_replays: 0, explicit: true, replay_note: kept[0], keptFrom: kept[1] };
    
    return { ...base, wipes_replays: 1, explicit: false, replay_note: "No replay line. A full patch starts a new replay version." };
  });
  // "Codes from the November 3 patch are still available" confirms that
  // the November 3 patch started a replay version.
  for (const p of out) {
    if (!p.keptFrom) continue;
    // Safe on long input: no nested or overlapping quantifiers.
    const [, mon, d, y] = /^([A-Za-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?(?:, (\d{4}))?$/.exec(p.keptFrom) ?? [];
    const target = mon && out.find((q) => q.version === toIsoDate(y ?? p.version.slice(0, 4), mon, d));
    if (target && !target.explicit) {
      target.explicit = true;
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
