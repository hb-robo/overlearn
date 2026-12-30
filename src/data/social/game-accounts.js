// Game accounts (BattleTags) and the public profile data shown on the
// profile banner: icon, namecard, title and current-season ranks.
//
// Overwatch has no official profile API. OverFast reads the public career page
// (ow/overfast/sync-player.ts), so it only works for public profiles. The name is typed in and unverified
// until Battle.net sign-in lands.
import { nowIso } from "../../lib/time.js";
import { ulid } from "../../lib/ulid.js";

const STALE_MS = 24 * 60 * 60 * 1000;

// "Name#1234", the form Battle.net shows. Names are 3-12 characters and may
// use accented letters, so only the shape is checked here.
export function parseBattleTag(raw) {
  const s = String(raw ?? "").trim().replace(/\s+/g, "");
  const m = /^([^#\s-]{2,12})[#-](\d{3,6})$/u.exec(s);
  return m ? `${m[1]}#${m[2]}` : null;
}

export async function listGameAccounts(db, userId, gameId) {
  const { results } = await db
    .prepare("SELECT * FROM game_accounts WHERE user_id = ? AND game_id = ? ORDER BY shown DESC, created_at")
    .bind(userId, gameId)
    .all();
  return results.map(withProfile);
}

export async function shownGameAccount(db, userId, gameId) {
  const row = await db.prepare("SELECT * FROM game_accounts WHERE user_id = ? AND game_id = ? AND shown = 1").bind(userId, gameId).first();
  return row ? withProfile(row) : null;
}

export async function getGameAccount(db, id) {
  const row = await db.prepare("SELECT * FROM game_accounts WHERE id = ?").bind(id).first();
  return row ? withProfile(row) : null;
}

// The player says which searched profile is theirs.
export async function pickProfile(db, userId, account, blizzardId) {
  if (!account.candidates.some((c) => c.blizzard_id === blizzardId)) return false;
  const r = await db.prepare("UPDATE game_accounts SET blizzard_id = ?, candidates_json = NULL, updated_at = ? WHERE id = ? AND user_id = ?").bind(blizzardId, nowIso(), account.id, userId).run();
  return r.meta.changes > 0;
}

// Saves what a profile lookup found (ow/overfast/player-profile.ts). The last
// good profile is kept when a refresh fails.
export async function saveFetchedProfile(db, account, { status, summary, candidates }, at) {
  const profile = summary ? JSON.stringify(summary) : account.profile_json || null;
  await db
    .prepare("UPDATE game_accounts SET profile_json = ?, fetch_status = ?, candidates_json = ?, fetched_at = ?, updated_at = ? WHERE id = ? AND user_id = ?")
    .bind(profile, status, candidates?.length ? JSON.stringify(candidates) : null, at, at, account.id, account.user_id)
    .run();
}

function withProfile(row) {
  let profile;
  try {
    profile = row.profile_json ? JSON.parse(row.profile_json) : null;
  } catch {
    profile = null;
  }
  let candidates;
  try {
    candidates = row.candidates_json ? JSON.parse(row.candidates_json) : [];
  } catch {
    candidates = [];
  }
  const [name, number] = row.account_name.split("#");
  return { ...row, profile, candidates, name, number };
}

// Adds an account. The first one added is shown on the profile.
export async function createGameAccount(db, { userId, gameId, accountName }) {
  const dup = await db
    .prepare("SELECT id FROM game_accounts WHERE user_id = ? AND game_id = ? AND account_name = ? COLLATE NOCASE")
    .bind(userId, gameId, accountName)
    .first();
  if (dup) return { id: dup.id, existed: true };
  const any = await db.prepare("SELECT 1 FROM game_accounts WHERE user_id = ? AND game_id = ? AND shown = 1").bind(userId, gameId).first();
  const id = ulid();
  await db
    .prepare("INSERT INTO game_accounts (id, user_id, game_id, account_name, shown) VALUES (?, ?, ?, ?, ?)")
    .bind(id, userId, gameId, accountName, any ? 0 : 1)
    .run();
  return { id, existed: false };
}

export async function showGameAccount(db, userId, id) {
  const a = await db.prepare("SELECT game_id FROM game_accounts WHERE id = ? AND user_id = ?").bind(id, userId).first();
  if (!a) return false;
  const now = nowIso();
  await db.batch([
    db.prepare("UPDATE game_accounts SET shown = 0, updated_at = ? WHERE user_id = ? AND game_id = ? AND shown = 1").bind(now, userId, a.game_id),
    db.prepare("UPDATE game_accounts SET shown = 1, updated_at = ? WHERE id = ? AND user_id = ?").bind(now, id, userId),
  ]);
  return true;
}

// Whose ranks the profile shows: "pc" or "console".
export async function setShownPlatform(db, userId, id, platform) {
  const r = await db.prepare("UPDATE game_accounts SET shown_platform = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(platform, nowIso(), id, userId).run();
  return r.meta.changes > 0;
}

// Removing the shown account shows the oldest remaining one.
export async function deleteGameAccount(db, userId, id) {
  const a = await db.prepare("SELECT game_id, shown FROM game_accounts WHERE id = ? AND user_id = ?").bind(id, userId).first();
  if (!a) return false;
  await db.prepare("DELETE FROM game_accounts WHERE id = ? AND user_id = ?").bind(id, userId).run();
  if (a.shown) {
    await db
      .prepare(`UPDATE game_accounts SET shown = 1, updated_at = ? WHERE id =
        (SELECT id FROM game_accounts WHERE user_id = ? AND game_id = ? ORDER BY created_at LIMIT 1)`)
      .bind(nowIso(), userId, a.game_id)
      .run();
  }
  return true;
}

// A private profile is re-checked soon (the player is probably fixing it);
// the rest wait the full day.
const RECHECK_PRIVATE_MS = 15 * 60 * 1000;
export const needsRefresh = (a, nowMs = Date.now()) =>
  isStale(a, nowMs) || (a.fetch_status === "private" && nowMs - Date.parse(a.fetched_at) > RECHECK_PRIVATE_MS);

export const isStale = (a, nowMs = Date.now()) => !a.fetched_at || nowMs - Date.parse(a.fetched_at) > STALE_MS;

// Ranks with a saved image, lowest first. [{ rank_tier, icon_url }] (rank_tier is an ow_ranks slug: "gold").
export async function emblemTiers(db) {
  const { results } = await db.prepare("SELECT slug AS rank_tier, icon_url FROM ow_ranks WHERE icon_url IS NOT NULL ORDER BY ordinal").all();
  return results;
}

// The numbered badge Blizzard draws for a division (1 to 5), or null until a refresh has seen it.
export const divisionBadgeUrl = (db, rank_division) => db.prepare("SELECT icon_url FROM ow_rank_divisions WHERE division = ?").bind(rank_division).first("icon_url");
