/**
 * Looks up a player's public profile on OverFast, which reads Blizzard's career page.
 */
import type { GameAccountRow } from "../../rows.js";
import { rankedOverwatchPlatforms } from "../player-ranks.ts";
import {
  OVERFAST_BASE_URI,
  type OverfastPlayer,
  type OverfastPlayerSearch,
  type OverfastPlayerSummary
} from "./api.ts";

type Get = (path: string) => Promise<Response>;

/** The result of a lookup; candidates are the profiles to pick from when the status is "pick" */
export interface PlayerAnswer {
  status: NonNullable<GameAccountRow["fetch_status"]>;
  summary: OverfastPlayerSummary | null;
  candidates: Array<OverfastPlayer> | null;
}

const isBlizzardId = (s: unknown) => /^[0-9a-f]{8,64}%7C[0-9a-f]{8,64}$/i.test(String(s ?? ""));

/** Finds up to 12 public profiles with this exact name, newest first */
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

/** Looks a player up. Never throws: a failure returns the status "error". */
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
