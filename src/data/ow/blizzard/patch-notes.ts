/**
 * Parses Blizzard's HTML patch notes to detect replay wipe events and 
 * season boundaries.
 */
import { errorMessage } from "../../../lib/errors.ts";
import { USER_AGENT } from "../../../lib/fetch-json.ts";
import { htmlToText } from "../../../lib/html-text.ts";
import { fromLocalInput, toIsoDate } from "../../../lib/time.js";
import type { DetectedPatch } from "../patches.ts";

const PATCH_NOTES_BASE_URI = "https://overwatch.blizzard.com/en-us/news/patch-notes/";
const FETCH_TIMEOUT_MS: number = 15000;

// Patch date inside a replay line, e.g. "November 3" or "November 3rd, 2026"
const PATCH_DATE_REGEX: RegExp = /^([A-Za-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?(?:, (\d{4}))?$/;
// Post HTML ID, e.g. <div class="anchor" id="patch-2026-02-09">.
// This is the post's publication date, not necessarily the patch's release date
const POST_ID_REGEX: RegExp = /\bid="patch-\d{4}-\d{2}-\d{2}"[^>]*>/g;
// Post title element, e.g. <h3 class="PatchNotes-patchTitle">Overwatch 2 Patch Notes – February 9, 2026</h3>
const TITLE_CLASS_REGEX: RegExp = /<h3 class="PatchNotes-patchTitle"[^>]*>([\s\S]*?)<\/h3>/;
// Post title text, e.g. "Overwatch 2 Patch Notes – February 9, 2026"
// Captures the patch's release date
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

/**
 * Builds a URL to fetch specific year-month spans of Blizzard patch notes
 */
function monthUrl(year: number, month: number): string {
  const paddedMonth: string = String(month).padStart(2, "0");
  return `${PATCH_NOTES_BASE_URI}live/${year}/${paddedMonth}/`;
}

/** 
 * Returns a patch kind descriptor (e.g. Season launch, Hotfix, Bug fix, etc.)
 * Evaluates both the patch header and its post's opening line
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

/**
 * Extracts patch notes by release date from a Blizzard patch notes archive page
 */
function extractNotesByDate(page: string): Map<string, string> {
  const posts: RegExpExecArray[] = [...page.matchAll(POST_ID_REGEX)];
  
  const byDate: Map<string, string> = new Map<string, string>();
  posts.forEach(
    (post: RegExpExecArray, i: number) => {
      const body: string = page.slice(
        post.index + post[0].length, 
        posts[i + 1]?.index
      );
      const heading: RegExpExecArray | null = TITLE_CLASS_REGEX.exec(body);
      if (!heading) return;
      const title: RegExpExecArray | null = POST_TITLE_REGEX.exec(htmlToText(heading[1]));
      if (!title) return;
      const [, monthName, day, year] = title;
      const version: string | null = toIsoDate(year, monthName, day);
      if (!version) return;

      const notes: string = htmlToText(body.slice(heading.index + heading[0].length));
      byDate.set(version, `${(byDate.get(version) ?? "")}\n${notes}`);
    }
  );
  return byDate;
}

/**
 * Builds one patch's details from its release date and its notes' plain text
 */
function detectPatch(version: string, notes: string, sourceUrl: string): DetectedPatch {
  const base = {
    version,
    title: patchKind(notes),
    source_url: sourceUrl,
    released_at: fromLocalInput(`${version}T11:00`, "America/Los_Angeles") as string
  };

  const wiped: RegExpExecArray | null = REPLAYS_WIPED_REGEX.exec(notes);
  if (wiped) return { ...base, wipes_replays: 1, confirmed: 1, replay_note: wiped[0] };

  const kept: RegExpExecArray | null = REPLAYS_KEPT_REGEX.exec(notes);
  if (kept) return { ...base, wipes_replays: 0, confirmed: 1, replay_note: kept[0] };

  // no replay line, so assume a wipe and leave it unconfirmed
  return { ...base, wipes_replays: 1, confirmed: 0, replay_note: "No replay line. A full patch starts a new replay version." };
}

/**
 * Returns the date of the earlier patch whose replays these notes say still work,
 * or null if they don't name one
 */
function keptPatchVersion(patch: DetectedPatch): string | null {
  if (patch.wipes_replays) return null;
  const keptFrom: string = REPLAYS_KEPT_REGEX.exec(patch.replay_note)?.[1] ?? "";
  const [, monthName, day, year] = PATCH_DATE_REGEX.exec(keptFrom) ?? [];
  if (!monthName || !day) return null;
  if (year) return toIsoDate(year, monthName, day);

  // without a year, a date later than this patch means last year,
  // e.g. January notes that mention "the December 16 patch"
  const patchYear: number = Number(patch.version.slice(0, 4));
  const sameYear: string | null = toIsoDate(String(patchYear), monthName, day);
  if (sameYear && sameYear <= patch.version) return sameYear;
  return toIsoDate(String(patchYear - 1), monthName, day);
}

/**
 * Confirms patches with no replay line of their own when a later patch's notes
 * say their replays still work. Updates the patches in place.
 */
export function confirmEarlierPatches(patches: Array<DetectedPatch>): void {
  for (const patch of patches) {
    const keptVersion: string | null = keptPatchVersion(patch);
    const target: DetectedPatch | undefined = patches.find((x) => x.version === keptVersion);
    if (!target || target.confirmed) continue;

    target.confirmed = 1;
    target.replay_note = `No replay line. A full patch starts a new replay version; the ${patch.version} notes say: "${patch.replay_note}"`;
  }
}

/**
 * Parses a Blizzard patch notes archive page into a list of detected patches
 */
export function parsePatchNotes(page: string, sourceUrl: string): Array<DetectedPatch> {
  // Extract the notes for each patch version from the page
  const notesByDate: Map<string, string> = extractNotesByDate(page);
  return [...notesByDate.keys()].sort().map(
    (version) => detectPatch(version, notesByDate.get(version) ?? "", sourceUrl)
  );
}

/**
 * Builds the Blizzard patch notes archive page URLs for last 2 months in UTC
 */
function recentMonthUrls(nowMs: number): string[] {
  const now: Date = new Date(nowMs);
  // in January, month -1 rolls back to December of the previous year
  const lastMonth: Date = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)
  );

  return [now, lastMonth].map(
    (date) => monthUrl(date.getUTCFullYear(), date.getUTCMonth() + 1)
  );
}

/**
 * Fetches and parses one archive page.
 * Throws HTTP response error if it can't be loaded
 */
async function fetchPatches(
  url: string, 
  fetchFn: typeof globalThis.fetch
): Promise<Array<DetectedPatch>> {
  const response: Response = await fetchFn(url, {
    headers: { 
      accept: "text/html", 
      "user-agent": USER_AGENT
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  return parsePatchNotes(await response.text(), url);
}

/**
 * Fetches this month's and last month's patches, oldest first.
 * Reports failing pages in errors without stopping the others
 */
export async function fetchRecentPatches(
  nowMs: number = Date.now(),
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
): Promise<{ found: Array<DetectedPatch>; errors: string[] }> {
  const found: Array<DetectedPatch> = [];
  const errors: string[] = [];

  for (const url of recentMonthUrls(nowMs)) {
    try {
      found.push(...await fetchPatches(url, fetchFn));
    } catch (e) {
      errors.push(`${url}: ${errorMessage(e)}`);
    }
  }

  // needs every page at once: a patch can be confirmed by the next month's notes
  found.sort((a, b) => (a.version < b.version ? -1 : 1));
  confirmEarlierPatches(found);
  return { found, errors };
}
