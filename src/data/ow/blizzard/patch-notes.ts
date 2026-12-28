// Reads Overwatch's patch notes for the replay-deadline watcher
// (watch.ts). Blizzard titles each patch "Overwatch Retail
// Patch Notes – <Month D, YYYY>" and, from Sept 2026 on, says one of:
//   "Replay codes have been wiped."                       -> wiped
//   "Replay codes from the November 3 patch are still available." -> kept
// Full patches (season launches, mid-season patches) say neither. They
// start a new replay version, which the hotfixes after them confirm ("codes
// from the November 3 patch..."), so no replay line reads as a wipe the
// watcher had to infer, and an admin confirms it.
import { errorMessage } from "../../../lib/errors.ts";
import { fromLocalInput } from "../../../lib/time.js";
import type { Flag } from "../../rows.js";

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
const monthUrl = (y: number, m: number) => `${PATCH_NOTES}live/${y}/${String(m).padStart(2, "0")}/`;

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };

function pageText(page: string) {
  return page
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all: string, e: string) =>
      e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? all),
    )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n");
}

const TITLE = /Overwatch(?: 2)?(?: Retail)? Patch Notes\s*[–—-]\s*([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/g;
const WIPED = /Replay codes? (?:have been|has been|were|are being|will be) wiped[^.\n]*\.?/i;
// Safe on long input: no nested or overlapping quantifiers.
const KEPT = /Replay codes? from the ([A-Za-z]+\.? \d{1,2}(?:, \d{4})?) patch (?:are|is|remain)[^.\n]*available[^.\n]*\.?/i;

const iso = (y: string, monthName: string, d: string) => {
  const m = MONTHS.findIndex((x) => x.startsWith(monthName.toLowerCase().slice(0, 3)));
  return m < 0 ? null : `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

function kind(seg: string) {
  const head = seg.slice(0, 400);
  const season = /Season (\d+)\b/.exec(head);
  if (/Hotfix/i.test(head)) return "Hotfix";
  if (/Bug Fix/i.test(head)) return "Bug fix update";
  if (season) return `Season ${season[1]}`;
  return "Patch";
}

// Patch notes page HTML -> one entry per patch date, oldest first.
export function parsePatchNotes(page: string, sourceUrl: string): Array<DetectedPatch> {
  const text = pageText(page);
  const hits = [...text.matchAll(TITLE)];
  const byDate = new Map<string, string>();
  hits.forEach((h, i) => {
    const version = iso(h[3], h[1], h[2]);
    if (!version) return;
    const seg = text.slice(h.index + h[0].length, i + 1 < hits.length ? hits[i + 1].index : text.length);
    byDate.set(version, (byDate.get(version) ?? "") + "\n" + seg);
  });
  const out = [...byDate].sort(([a], [b]) => (a < b ? -1 : 1)).map(([version, seg]): DetectedPatch & { keptFrom?: string } => {
    const wiped = WIPED.exec(seg);
    const kept = KEPT.exec(seg);
    const base = { version, title: kind(seg), source_url: sourceUrl, released_at: fromLocalInput(`${version}T11:00`, "America/Los_Angeles") as string };
    if (wiped) return { ...base, wipes_replays: 1, explicit: true, replay_note: wiped[0].trim() };
    if (kept) return { ...base, wipes_replays: 0, explicit: true, replay_note: kept[0].trim(), keptFrom: kept[1] };
    return { ...base, wipes_replays: 1, explicit: false, replay_note: "No replay line. A full patch starts a new replay version." };
  });
  // "Codes from the November 3 patch are still available" confirms that
  // the November 3 patch started a replay version.
  for (const p of out) {
    if (!p.keptFrom) continue;
    // Safe on long input: no nested or overlapping quantifiers.
    const [, mon, d, y] = /^([A-Za-z]+)\.? (\d{1,2})(?:, (\d{4}))?$/.exec(p.keptFrom) ?? [];
    const target = mon && out.find((q) => q.version === iso(y ?? p.version.slice(0, 4), mon, d));
    if (target && !target.explicit) {
      target.explicit = true;
      target.replay_note = `No replay line. A full patch starts a new replay version; the ${p.version} notes say codes "from the ${p.keptFrom} patch are still available".`;
    }
    delete p.keptFrom;
  }
  return out;
}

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
