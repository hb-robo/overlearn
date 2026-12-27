import { refMatches } from "./ref.js";

// One ranked list of goals per hero (Hayden, 2026-12-12). A goal fits a hero
// when any of its picks does (no picks = any hero). Order: (1) coach-assigned
// goals; (2) pinned goals (Make focus); (3) everything else. Inside each of
// those the player's one ordering (goals.position) decides; it starts out
// widest scope first (Any hero, group, hero) and the player can rearrange it.
// The first is the focus; a game counts toward it only. Done and archived
// goals don't rank. A partial group member (Kiriko in Speed supports) isn't
// in the group for a whole game, so a group goal never fits it.
export const KIND_RANK = { all: 0, group: 1, hero: 2 };
export const goalTier = (g) => (g.origin === "coach" ? 0 : g.pinned_at ? 1 : 2);
export const isLive = (g) => g.status === "live" && !g.archived_at;
export function compareGoals(a, b) {
  const ta = goalTier(a), tb = goalTier(b);
  if (ta !== tb) return ta - tb;
  // Goals without a position (not placed yet) come after placed ones, widest
  // scope first, then oldest.
  const pa = a.position ?? 1e9, pb = b.position ?? 1e9;
  if (pa !== pb) return pa - pb;
  return (KIND_RANK[a.scope_kind] ?? 2) - (KIND_RANK[b.scope_kind] ?? 2) || String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id));
}
export function rankGoals(goals, ref, heroId, at) {
  const fits = (g) => g.scope_kind === "all" || !g.scope_ref || refMatches(ref, g.scope_ref, [heroId], at, { full: true });
  return goals.filter((g) => g.status !== "done" && g.status !== "library" && !g.archived_at && fits(g)).sort(compareGoals);
}
export const pickGoal = (goals, ref, heroId, at) => rankGoals(goals, ref, heroId, at)[0] ?? null;
