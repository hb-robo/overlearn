// A player's public profile from OverFast, which reads Blizzard's career page.
// Fetches one account on demand and saves the answer, its ranks and their
// images. Not run by the cron: social/game-accounts.js says when one is due.
import { nowIso } from "../../../lib/time.js";
import { ulid } from "../../../lib/ulid.js";
import { keepEdited } from "../../hand-edits.ts";
import type { GameAccountRow, RankSnapshotRow } from "../../rows.js";
import {
  OVERFAST_BASE_URI,
  type OverfastPlayer,
  type OverfastPlayerRank,
  type OverfastPlayerRanks,
  type OverfastPlayerSearch,
  type OverfastPlayerSummary,
  rankSlug
} from "./api.ts";

const QUEUES = ["tank", "damage", "support", "open"] as const;

type Get = (path: string) => Promise<Response>;

/** Our words: division is the rank's slug ("gold"), tier is 1 to 5 */
export interface PlayerRank {
  division: string;
  tier: number | null;
  icon?: string;
  divisionIcon?: string;
  roleIcon?: string;
}

/** What the profile banner shows; saved as game_accounts.profile_json */
export interface PlayerProfile {
  avatar: string | null;
  namecard: string | null;
  title: string | null;
  season: number | null;
  platform: "pc" | "console" | null;
  ranks: Partial<Record<(typeof QUEUES)[number], PlayerRank>>;
}

/** A profile the player can say is theirs; saved in game_accounts.candidates_json */
export interface PlayerCandidate {
  blizzard_id: string;
  title: string | null;
  avatar: string | null;
  last_updated_at: number | null;
}

export interface PlayerAnswer {
  status: NonNullable<GameAccountRow["fetch_status"]>;
  profile: PlayerProfile | null;
  candidates: Array<PlayerCandidate> | null;
}

const httpsUrl = (u: unknown) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);

/** A title is a string, or was once an object by language */
function titleText(
  title: unknown
) {
  if (typeof title === "string") return title;
  return (title as { en_us?: string } | null | undefined)?.en_us ?? null;
}

const isBlizzardId = (s: unknown) => /^[0-9a-f]{8,64}%7C[0-9a-f]{8,64}$/i.test(String(s ?? ""));

/** Public profiles with this exact name, newest first, at most 12 */
async function searchByName(
  get: Get,
  name: string
): Promise<Array<PlayerCandidate>> {
  try {
    const res = await get(`/players?name=${encodeURIComponent(name)}&limit=12&order_by=last_updated_at:desc`);
    if (!res.ok) return [];
    const body = await res.json<OverfastPlayerSearch>();
    const results: Array<OverfastPlayer> = Array.isArray(body?.results) ? body.results : [];
    return results
      .filter((p) => p && p.is_public !== false && isBlizzardId(p.blizzard_id))
      .slice(0, 12)
      .map((p) => ({
        blizzard_id: p.blizzard_id,
        title: titleText(p.title),
        avatar: httpsUrl(p.avatar),
        last_updated_at: Number(p.last_updated_at) || null,
      }));
  } catch {
    return [];
  }
}

// roleIcon: the queue's role art from the career page, an SVG sprite
// (URL ends #icon); only open queue's "flex" icon is used, since
// tank/damage/support come from /media/roles.
// icon: the division emblem (Blizzard's URL has a content hash per
// division, so it can't be built from the name).
function toRank(
  r: OverfastPlayerRank | null
): PlayerRank | null {
  if (!r || typeof r.division !== "string") return null;
  const icon = httpsUrl(r.rank_icon);
  const divisionIcon = httpsUrl(r.tier_icon);
  const roleIcon = httpsUrl(r.role_icon);
  return {
    division: rankSlug(r.division),
    tier: Number.isInteger(r.tier) ? r.tier : null,
    ...(icon ? { icon } : {}),
    ...(divisionIcon ? { divisionIcon } : {}),
    ...(roleIcon ? { roleIcon } : {}),
  };
}

// OverFast's player summary, reduced to what the banner shows. Ranks come
// per platform; PC wins when both have any. Role queue is tank, damage,
// support; open queue is "open". Stadium has its own ladder and is left
// out for now.
function summaryToProfile(
  s: OverfastPlayerSummary
): PlayerProfile {
  const ranked = (p: OverfastPlayerRanks | null | undefined) => (p && QUEUES.some((q) => p[q]) ? p : null);
  const pc = ranked(s?.competitive?.pc);
  const platform = pc ?? ranked(s?.competitive?.console);
  const ranks: PlayerProfile["ranks"] = {};
  for (const queue of QUEUES) {
    const rank = toRank(platform?.[queue] ?? null);
    if (rank) ranks[queue] = rank;
  }
  return {
    avatar: httpsUrl(s?.avatar),
    namecard: httpsUrl(s?.namecard),
    title: titleText(s?.title),
    season: platform?.season ?? null,
    platform: pc ? "pc" : platform ? "console" : null,
    ranks,
  };
}

/** Looks a player up. Never throws: a failure is the status "error". */
export async function fetchPlayer(
  account: Pick<GameAccountRow, "handle" | "blizzard_id">,
  { fetchImpl = fetch, base = OVERFAST_BASE_URI } = {}
): Promise<PlayerAnswer> {
  const get: Get = (path) =>
    fetchImpl(`${base}${path}`, { headers: { accept: "application/json", "user-agent": "Overlearn/1.0" }, signal: AbortSignal.timeout(8000) });
  try {
    // A picked Blizzard ID is already URL-encoded ("%7C"), so it goes in as is.
    const id = account.blizzard_id && isBlizzardId(account.blizzard_id) ? account.blizzard_id : encodeURIComponent(account.handle.replace("#", "-"));
    const res = await get(`/players/${id}/summary`);
    if (res.status === 404) {
      // Blizzard 404s some tags whose profile is public. The name search
      // still lists public profiles by Blizzard ID; offer those to pick.
      const candidates = account.blizzard_id ? null : await searchByName(get, account.handle.split("#")[0]);
      return { status: candidates?.length ? "pick" : "not_found", profile: null, candidates };
    }
    if (!res.ok) return { status: "error", profile: null, candidates: null };
    const body = await res.json<OverfastPlayerSummary & { privacy?: string }>();
    const profile = summaryToProfile(body);
    const hidden = body?.privacy === "private" || (!profile.avatar && !Object.keys(profile.ranks).length);
    return { status: hidden ? "private" : "ok", profile, candidates: null };
  } catch {
    return { status: "error", profile: null, candidates: null };
  }
}

// Fetches and stores the profile. Never throws for a failed fetch: it is kept
// as fetch_status so the page can say why the banner is plain.
export async function refreshGameAccount(
  db: D1Database,
  account: GameAccountRow,
  { fetchImpl, base, gameId }: { fetchImpl?: typeof fetch; base?: string; gameId?: string } = {}
) {
  const { status, profile, candidates } = await fetchPlayer(account, { fetchImpl, base });
  const now = nowIso();
  // Keep the last good profile when a refresh fails.
  const keep = !profile && account.profile_json;
  await db
    .prepare("UPDATE game_accounts SET profile_json = ?, fetch_status = ?, candidates_json = ?, fetched_at = ?, updated_at = ? WHERE id = ? AND user_id = ?")
    .bind(keep ? account.profile_json : profile ? JSON.stringify(profile) : null, status, candidates?.length ? JSON.stringify(candidates) : null, now, now, account.id, account.user_id)
    .run();
  if (profile && gameId) {
    await snapshotRanks(db, account.user_id, gameId, profile.ranks, now);
    await saveEmblems(db, profile.ranks, now);
  }
  return status;
}

// Every rank and division image a refresh sees is kept (ow_ranks, ow_rank_divisions;
// migration 0080), so the coach line can draw ranks the viewer has never been in.
// Blizzard draws one image per rank and one per division number, so each is
// stored once. A rank the ladder does not list (r.division unknown) is skipped.
export async function saveEmblems(
  db: D1Database,
  ranks: Record<string, PlayerRank>,
  at: string
) {
  const stmts: Array<D1PreparedStatement> = [];
  for (const r of Object.values(ranks)) {
    if (r.icon && r.division) stmts.push(db.prepare(`UPDATE ow_ranks SET icon_url = ${keepEdited("ow_ranks", "icon_url", { fresh: "?1" })}, icon_seen_at = ?2 WHERE slug = ?3`).bind(r.icon, at, r.division));
    if (r.divisionIcon && r.tier) stmts.push(db.prepare(`UPDATE ow_rank_divisions SET icon_url = ${keepEdited("ow_rank_divisions", "icon_url", { fresh: "?1", row: "CAST(ow_rank_divisions.division AS TEXT)" })}, icon_seen_at = ?2 WHERE division = ?3`).bind(r.divisionIcon, at, r.tier));
  }
  if (stmts.length) await db.batch(stmts);
}

// rank_snapshots (data plan): one row per queue whenever the rank changes,
// so a rank history builds up from refreshes.
async function snapshotRanks(
  db: D1Database,
  userId: string,
  gameId: string,
  ranks: Record<string, PlayerRank>,
  at: string
) {
  const stmts: Array<D1PreparedStatement> = [];
  for (const [queue, r] of Object.entries(ranks)) {
    const last = await db
      .prepare("SELECT rank_tier, rank_division FROM rank_snapshots WHERE user_id = ? AND game_id = ? AND queue = ? AND source = 'overfast' ORDER BY taken_at DESC LIMIT 1")
      .bind(userId, gameId, queue)
      .first<Pick<RankSnapshotRow, "rank_tier" | "rank_division">>();
    if (last && last.rank_tier === r.division && last.rank_division === r.tier) continue;
    stmts.push(
      db.prepare("INSERT INTO rank_snapshots (id, user_id, game_id, queue, rank_tier, rank_division, source, taken_at) VALUES (?, ?, ?, ?, ?, ?, 'overfast', ?)")
        .bind(ulid(), userId, gameId, queue, r.division, r.tier, at),
    );
  }
  if (stmts.length) await db.batch(stmts);
}
