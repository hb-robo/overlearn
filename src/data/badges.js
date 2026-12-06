// Profile badges: small marks for what someone is on the site, shown under
// the @handle on the profile banner. Two kinds:
// - derived: follow from other rows and can't drift from them. Admin is
//   users.is_admin; coach is having a coach_profiles row.
// - granted: an admin hands them out at /admin/badges (user_badges).
// The catalog lives here, not in SQL, so adding a badge is a code change.
import { nowIso } from "../lib/time.js";

// Order here is display order. icon names are keys of BADGE_ICONS
// (src/icons.js); tone picks the icon color (src/style.js .bdg-*).
export const BADGES = {
  admin: { label: "Admin", about: "Runs Overlearn: keeps the patch list and site data", icon: "shield", tone: "admin", derived: true },
  coach: { label: "Coach", about: "Coaches players on Overlearn", icon: "clipboard", tone: "coach", derived: true },
  pilot: { label: "Pilot", about: "Tried Overlearn during its pilot and helped shape it", icon: "flag", tone: "pilot" },
  supporter: { label: "Supporter", about: "Chips in to keep Overlearn running", icon: "heart", tone: "supporter" },
};
export const GRANTABLE = Object.keys(BADGES).filter((k) => !BADGES[k].derived);
const ORDER = Object.keys(BADGES);

// Badge keys for one user, in display order. Unknown stored keys (a badge
// since removed from the catalog) are dropped.
export async function badgesFor(db, user) {
  const [coach, granted] = await db.batch([
    db.prepare("SELECT 1 AS y FROM coach_profiles WHERE user_id = ?").bind(user.id),
    db.prepare("SELECT badge FROM user_badges WHERE user_id = ?").bind(user.id),
  ]);
  const have = new Set(granted.results.map((r) => r.badge));
  if (user.is_admin) have.add("admin");
  if (coach.results.length) have.add("coach");
  return ORDER.filter((k) => have.has(k));
}

// Everyone holding a badge, for the admin page: derived ones too, so the
// page shows the whole picture.
export async function listBadgeHolders(db) {
  const [admins, coaches, granted] = await db.batch([
    db.prepare("SELECT id, username, display_name FROM users WHERE is_admin = 1"),
    db.prepare("SELECT u.id, u.username, u.display_name FROM coach_profiles c JOIN users u ON u.id = c.user_id"),
    db.prepare(`SELECT b.badge, b.note, b.granted_at, u.id, u.username, u.display_name, g.username AS granted_by_name
      FROM user_badges b JOIN users u ON u.id = b.user_id LEFT JOIN users g ON g.id = b.granted_by
      ORDER BY b.granted_at DESC`),
  ]);
  return [
    ...admins.results.map((u) => ({ ...u, badge: "admin" })),
    ...coaches.results.map((u) => ({ ...u, badge: "coach" })),
    ...granted.results.filter((r) => BADGES[r.badge]),
  ].sort((a, b) => ORDER.indexOf(a.badge) - ORDER.indexOf(b.badge));
}

export const findByUsername = (db, username) =>
  db.prepare("SELECT id, username, display_name FROM users WHERE username = ? COLLATE NOCASE").bind(username).first();

// Granting again keeps the first grant's date and replaces the note.
export async function grantBadge(db, { userId, badge, note, by }) {
  if (!GRANTABLE.includes(badge)) throw new Error(`not a grantable badge: ${badge}`);
  await db.prepare(`INSERT INTO user_badges (user_id, badge, note, granted_by, granted_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (user_id, badge) DO UPDATE SET note = excluded.note`).bind(userId, badge, note || null, by, nowIso()).run();
}

export const revokeBadge = (db, userId, badge) =>
  db.prepare("DELETE FROM user_badges WHERE user_id = ? AND badge = ?").bind(userId, badge).run();
