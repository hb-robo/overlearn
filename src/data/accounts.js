// Game accounts (BattleTags) and the public profile data shown on the
// profile banner: icon, namecard, title and current-season ranks.
//
// Overwatch has no official profile API. OverFast
// (https://github.com/TeKrop/overfast-api) reads the player's public career
// page on overwatch.blizzard.com and returns it as JSON; it only works when
// the player's career profile is public. The handle is typed in and not
// verified until Battle.net sign-in lands (planned for the prod launch).
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { keepEdited } from "./fact-edits.js";

const OVERFAST = "https://overfast-api.tekrop.fr";
const STALE_MS = 24 * 60 * 60 * 1000;

// "Name#1234", the form Battle.net shows. Names are 3-12 characters and may
// use accented letters, so only the shape is checked here.
export function parseBattleTag(raw) {
  const s = String(raw ?? "").trim().replace(/\s+/g, "");
  const m = /^([^#\s-]{2,12})[#-](\d{3,6})$/u.exec(s);
  return m ? `${m[1]}#${m[2]}` : null;
}

export async function listAccounts(db, userId, gameId) {
  const { results } = await db
    .prepare("SELECT * FROM game_accounts WHERE user_id = ? AND game_id = ? ORDER BY shown DESC, created_at")
    .bind(userId, gameId)
    .all();
  return results.map(withProfile);
}

export async function shownAccount(db, userId, gameId) {
  const row = await db.prepare("SELECT * FROM game_accounts WHERE user_id = ? AND game_id = ? AND shown = 1").bind(userId, gameId).first();
  return row ? withProfile(row) : null;
}

export async function getAccount(db, id) {
  const row = await db.prepare("SELECT * FROM game_accounts WHERE id = ?").bind(id).first();
  return row ? withProfile(row) : null;
}

// Public profiles with this exact name, newest first, at most 12.
async function searchByName(get, name) {
  try {
    const res = await get(`/players?name=${encodeURIComponent(name)}&limit=12&order_by=last_updated_at:desc`);
    if (!res.ok) return [];
    const body = await res.json();
    const url = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
    return (Array.isArray(body?.results) ? body.results : [])
      .filter((p) => p && p.is_public !== false && isBlizzardId(p.blizzard_id))
      .slice(0, 12)
      .map((p) => ({ blizzard_id: p.blizzard_id, title: typeof p.title === "string" ? p.title : p.title?.en_us ?? null, avatar: url(p.avatar), last_updated_at: Number(p.last_updated_at) || null }));
  } catch {
    return [];
  }
}

// The player says which searched profile is theirs.
export async function pickProfile(db, userId, account, blizzardId) {
  if (!account.candidates.some((c) => c.blizzard_id === blizzardId)) return false;
  const r = await db.prepare("UPDATE game_accounts SET blizzard_id = ?, candidates_json = NULL, updated_at = ? WHERE id = ? AND user_id = ?").bind(blizzardId, nowIso(), account.id, userId).run();
  return r.meta.changes > 0;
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
  const [name, number] = row.handle.split("#");
  return { ...row, profile, candidates, name, number };
}

// Adds a handle. The first one added is shown on the profile.
export async function addAccount(db, { userId, gameId, handle }) {
  const dup = await db
    .prepare("SELECT id FROM game_accounts WHERE user_id = ? AND game_id = ? AND handle = ? COLLATE NOCASE")
    .bind(userId, gameId, handle)
    .first();
  if (dup) return { id: dup.id, existed: true };
  const any = await db.prepare("SELECT 1 FROM game_accounts WHERE user_id = ? AND game_id = ? AND shown = 1").bind(userId, gameId).first();
  const id = ulid();
  await db
    .prepare("INSERT INTO game_accounts (id, user_id, game_id, handle, shown) VALUES (?, ?, ?, ?, ?)")
    .bind(id, userId, gameId, handle, any ? 0 : 1)
    .run();
  return { id, existed: false };
}

export async function showAccount(db, userId, id) {
  const a = await db.prepare("SELECT game_id FROM game_accounts WHERE id = ? AND user_id = ?").bind(id, userId).first();
  if (!a) return false;
  const now = nowIso();
  await db.batch([
    db.prepare("UPDATE game_accounts SET shown = 0, updated_at = ? WHERE user_id = ? AND game_id = ? AND shown = 1").bind(now, userId, a.game_id),
    db.prepare("UPDATE game_accounts SET shown = 1, updated_at = ? WHERE id = ? AND user_id = ?").bind(now, id, userId),
  ]);
  return true;
}

// Removing the shown account shows the oldest remaining one.
export async function removeAccount(db, userId, id) {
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

// OverFast's player summary, reduced to what the banner shows. Ranks come
// per platform; PC wins when both have any. Role queue is tank, damage,
// support; open queue is "open". Stadium has its own ladder and is left
// out for now.
function summaryToProfile(s) {
  const title = typeof s?.title === "string" ? s.title : s?.title?.en_us ?? null;
  const pick = (p) => (p && ["tank", "damage", "support", "open"].some((q) => p[q]) ? p : null);
  const plat = pick(s?.competitive?.pc) ?? pick(s?.competitive?.console);
  const url = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
  // roleIcon: the queue's role art from the career page, an SVG sprite
  // (URL ends #icon); only open queue's "flex" icon is used, since
  // tank/damage/support come from /media/roles.
  // icon: the division emblem (Blizzard's URL has a content hash per
  // division, so it can't be built from the name).
  const rank = (r) =>
    r && typeof r.division === "string"
      ? { division: r.division.toLowerCase(), tier: Number.isInteger(r.tier) ? r.tier : null, ...(url(r.rank_icon) ? { icon: url(r.rank_icon) } : {}), ...(url(r.tier_icon) ? { divisionIcon: url(r.tier_icon) } : {}), ...(url(r.role_icon) ? { roleIcon: url(r.role_icon) } : {}) }
      : null;
  const ranks = plat
    ? Object.fromEntries(["tank", "damage", "support", "open"].map((q) => [q, rank(plat[q])]).filter(([, r]) => r))
    : {};
  return {
    avatar: url(s?.avatar),
    namecard: url(s?.namecard),
    title,
    season: plat?.season ?? null,
    platform: plat === s?.competitive?.pc ? "pc" : plat ? "console" : null,
    ranks,
  };
}

// Fetches and stores the profile. Never throws: a failure is kept as
// fetch_status so the page can say why the banner is plain.
const isBlizzardId = (s) => /^[0-9a-f]{8,64}%7C[0-9a-f]{8,64}$/i.test(String(s ?? ""));

export async function refreshAccount(db, account, { fetchImpl = fetch, base = OVERFAST, gameId } = {}) {
  let status = "error";
  let profile = null;
  let candidates = null;
  const get = (path) =>
    fetchImpl(`${base}${path}`, { headers: { accept: "application/json", "user-agent": "Overlearn/1.0" }, signal: AbortSignal.timeout(8000) });
  try {
    // A picked Blizzard ID is already URL-encoded ("%7C"), so it goes in as is.
    const id = isBlizzardId(account.blizzard_id) ? account.blizzard_id : encodeURIComponent(account.handle.replace("#", "-"));
    const res = await get(`/players/${id}/summary`);
    if (res.status === 404) {
      status = "not_found";
      // Blizzard 404s some tags whose profile is public. The name search
      // still lists public profiles by Blizzard ID; offer those to pick.
      if (!account.blizzard_id) {
        candidates = await searchByName(get, account.handle.split("#")[0]);
        if (candidates.length) status = "pick";
      }
    } else if (res.ok) {
      const body = await res.json();
      profile = summaryToProfile(body);
      status = body?.privacy === "private" || (!profile.avatar && !Object.keys(profile.ranks).length) ? "private" : "ok";
    }
  } catch {
    status = "error";
  }
  const now = nowIso();
  // Keep the last good profile when a refresh fails.
  const keep = !profile && account.profile_json;
  await db
    .prepare("UPDATE game_accounts SET profile_json = ?, fetch_status = ?, candidates_json = ?, fetched_at = ?, updated_at = ? WHERE id = ? AND user_id = ?")
    .bind(keep ? account.profile_json : profile ? JSON.stringify(profile) : null, status, candidates?.length ? JSON.stringify(candidates) : null, now, now, account.id, account.user_id)
    .run();
  if (profile && gameId) {
    await snapshotRanks(db, account.user_id, gameId, profile.ranks, now);
    await saveEmblems(db, gameId, profile.ranks, now);
  }
  return status;
}

// Every rank and division image a refresh sees is kept (ow_ranks, ow_rank_divisions;
// migration 0080), so the coach line can draw ranks the viewer has never been in.
// Blizzard draws one image per rank and one per division number, so each is
// stored once. A rank the ladder does not list (r.division unknown) is skipped.
export async function saveEmblems(db, gameId, ranks, at) {
  const stmts = [];
  for (const r of Object.values(ranks)) {
    if (r.icon && r.division) stmts.push(db.prepare(`UPDATE ow_ranks SET icon_url = ${keepEdited("ow_ranks", "icon_url", { fresh: "?1" })}, icon_seen_at = ?2 WHERE game_id = ?3 AND slug = ?4`).bind(r.icon, at, gameId, r.division));
    if (r.divisionIcon && r.tier) stmts.push(db.prepare(`UPDATE ow_rank_divisions SET icon_url = ${keepEdited("ow_rank_divisions", "icon_url", { fresh: "?1", row: "CAST(ow_rank_divisions.division AS TEXT)" })}, icon_seen_at = ?2 WHERE game_id = ?3 AND division = ?4`).bind(r.divisionIcon, at, gameId, r.tier));
  }
  if (stmts.length) await db.batch(stmts);
}

// Ranks with a saved image, lowest first. [{ division, icon_url }] (division is the rank's slug: "gold").
export async function emblemTiers(db, gameId) {
  const { results } = await db.prepare("SELECT slug AS division, icon_url FROM ow_ranks WHERE game_id = ? AND icon_url IS NOT NULL ORDER BY ordinal").bind(gameId).all();
  return results;
}

// rank_snapshots (data plan): one row per queue whenever the rank changes,
// so a rank history builds up from refreshes.
async function snapshotRanks(db, userId, gameId, ranks, at) {
  const stmts = [];
  for (const [queue, r] of Object.entries(ranks)) {
    const last = await db
      .prepare("SELECT rank_tier, rank_division FROM rank_snapshots WHERE user_id = ? AND game_id = ? AND queue = ? AND source = 'overfast' ORDER BY taken_at DESC LIMIT 1")
      .bind(userId, gameId, queue)
      .first();
    if (last && last.rank_tier === r.division && last.rank_division === r.tier) continue;
    stmts.push(
      db.prepare("INSERT INTO rank_snapshots (id, user_id, game_id, queue, rank_tier, rank_division, source, taken_at) VALUES (?, ?, ?, ?, ?, ?, 'overfast', ?)")
        .bind(ulid(), userId, gameId, queue, r.division, r.tier, at),
    );
  }
  if (stmts.length) await db.batch(stmts);
}
