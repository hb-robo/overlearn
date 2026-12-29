// A player's public profile from OverFast, which reads Blizzard's career page.
// Fetches one account on demand and saves the answer, its ranks and their
// images. Not run by the cron: social/game-accounts.js says when one is due.
import { nowIso } from "../../../lib/time.js";
import { ulid } from "../../../lib/ulid.js";
import { keepEdited } from "../../hand-edits.ts";
import type { GameAccountRow, RankSnapshotRow } from "../../rows.js";
import { OVERWATCH_QUEUES, type OverwatchPlatform, overwatchRankSlug, rankedOverwatchPlatforms } from "../player-ranks.ts";
import {
  OVERFAST_BASE_URI,
  type OverfastPlayer,
  type OverfastPlayerRanks,
  type OverfastPlayerSearch,
  type OverfastPlayerSummary
} from "./api.ts";

type Get = (path: string) => Promise<Response>;

interface PlayerAnswer {
  status: NonNullable<GameAccountRow["fetch_status"]>;
  summary: OverfastPlayerSummary | null;
  candidates: Array<OverfastPlayer> | null;
}

const httpsUrl = (u: unknown) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);

const isBlizzardId = (s: unknown) => /^[0-9a-f]{8,64}%7C[0-9a-f]{8,64}$/i.test(String(s ?? ""));

/** Public profiles with this exact name, newest first, at most 12 */
async function searchByName(
  get: Get,
  name: string
): Promise<Array<OverfastPlayer>> {
  try {
    const res = await get(`/players?name=${encodeURIComponent(name)}&limit=12&order_by=last_updated_at:desc`);
    if (!res.ok) return [];
    const body = await res.json<OverfastPlayerSearch>();
    const results: Array<OverfastPlayer> = Array.isArray(body?.results) ? body.results : [];
    return results
      .filter((p) => p && p.is_public !== false && isBlizzardId(p.blizzard_id))
      .slice(0, 12);
  } catch {
    return [];
  }
}

/** Looks a player up. Never throws: a failure is the status "error". */
async function fetchPlayer(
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
      return { status: candidates?.length ? "pick" : "not_found", summary: null, candidates };
    }
    if (!res.ok) return { status: "error", summary: null, candidates: null };
    const summary = await res.json<OverfastPlayerSummary>();
    // OverFast has no "private" flag: a private profile comes back empty.
    const hidden = !summary.avatar && !rankedOverwatchPlatforms(summary).length;
    return { status: hidden ? "private" : "ok", summary, candidates: null };
  } catch {
    return { status: "error", summary: null, candidates: null };
  }
}

// Fetches and stores the profile. Never throws for a failed fetch: it is kept
// as fetch_status so the page can say why the banner is plain.
export async function refreshGameAccount(
  db: D1Database,
  account: GameAccountRow,
  { fetchImpl, base, gameId }: { fetchImpl?: typeof fetch; base?: string; gameId?: string } = {}
) {
  const { status, summary, candidates } = await fetchPlayer(account, { fetchImpl, base });
  const now = nowIso();
  // Keep the last good profile when a refresh fails.
  const keep = !summary && account.profile_json;
  await db
    .prepare("UPDATE game_accounts SET profile_json = ?, fetch_status = ?, candidates_json = ?, fetched_at = ?, updated_at = ? WHERE id = ? AND user_id = ?")
    .bind(keep ? account.profile_json : summary ? JSON.stringify(summary) : null, status, candidates?.length ? JSON.stringify(candidates) : null, now, now, account.id, account.user_id)
    .run();
  if (gameId) {
    for (const platform of rankedOverwatchPlatforms(summary)) {
      const ranks = summary?.competitive?.[platform];
      if (!ranks) continue;
      await snapshotRanks(db, account, gameId, platform, ranks, now);
      await saveEmblems(db, ranks, now);
    }
  }
  return status;
}

// Every rank and division image a refresh sees is kept (ow_ranks, ow_rank_divisions;
// migration 0080), so the coach line can draw ranks the viewer has never been in.
// Blizzard draws one image per rank and one per division number, so each is
// stored once. A rank the ladder does not list is skipped.
export async function saveEmblems(
  db: D1Database,
  ranks: OverfastPlayerRanks,
  at: string
) {
  const stmts: Array<D1PreparedStatement> = [];
  for (const queue of OVERWATCH_QUEUES) {
    const r = ranks[queue];
    if (!r) continue;
    const emblem = httpsUrl(r.rank_icon);
    const badge = httpsUrl(r.tier_icon);
    if (emblem) stmts.push(db.prepare(`UPDATE ow_ranks SET icon_url = ${keepEdited("ow_ranks", "icon_url", { fresh: "?1" })}, icon_seen_at = ?2 WHERE slug = ?3`).bind(emblem, at, overwatchRankSlug(r.division)));
    if (badge) stmts.push(db.prepare(`UPDATE ow_rank_divisions SET icon_url = ${keepEdited("ow_rank_divisions", "icon_url", { fresh: "?1", row: "CAST(ow_rank_divisions.division AS TEXT)" })}, icon_seen_at = ?2 WHERE division = ?3`).bind(badge, at, r.tier));
  }
  if (stmts.length) await db.batch(stmts);
}

// rank_snapshots (data plan): one row per BattleTag, platform and queue whenever the rank changes,
// so a rank history builds up from refreshes.
async function snapshotRanks(
  db: D1Database,
  account: Pick<GameAccountRow, "id" | "user_id">,
  gameId: string,
  platform: OverwatchPlatform,
  ranks: OverfastPlayerRanks,
  at: string
) {
  const stmts: Array<D1PreparedStatement> = [];
  for (const queue of OVERWATCH_QUEUES) {
    const r = ranks[queue];
    if (!r) continue;
    const rank_tier = overwatchRankSlug(r.division);
    const rank_division = r.tier;
    const last = await db
      .prepare("SELECT rank_tier, rank_division FROM rank_snapshots WHERE account_id = ? AND platform = ? AND queue = ? AND source = 'overfast' ORDER BY taken_at DESC LIMIT 1")
      .bind(account.id, platform, queue)
      .first<Pick<RankSnapshotRow, "rank_tier" | "rank_division">>();
    if (last && last.rank_tier === rank_tier && last.rank_division === rank_division) continue;
    stmts.push(
      db.prepare("INSERT INTO rank_snapshots (id, user_id, game_id, account_id, platform, queue, rank_tier, rank_division, source, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'overfast', ?)")
        .bind(ulid(), account.user_id, gameId, account.id, platform, queue, rank_tier, rank_division, at),
    );
  }
  if (stmts.length) await db.batch(stmts);
}
