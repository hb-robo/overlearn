// A player's public profile from OverFast, which reads Blizzard's career page.
// Only fetches; social/game-accounts.js decides when, and saves the answer.
import type { GameAccountRow } from "../../rows.js";
import {
  OVERFAST_BASE_URI,
  rankSlug,
  type OverfastPlayer,
  type OverfastPlayerRank,
  type OverfastPlayerRanks,
  type OverfastPlayerSearch,
  type OverfastPlayerSummary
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
