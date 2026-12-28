// Profile badges: small marks for what someone is on the site, shown under
// the @handle on the profile banner. Two kinds:
// - derived: follows from other data and can't drift from it. Admin is
//   users.is_admin. (Coach is a status, not a badge: the coaching line
//   under the banner shows it.)
// - granted: an admin hands them out at /admin/badges (user_badges).
// The catalog lives here, not in SQL, so adding a badge is a code change.
import { STARTER_USER } from "../../lib/system.js";
import { nowIso } from "../../lib/time.js";

// Order here is display order. icon names are keys of BADGE_ICONS
// (src/icons.js); tone picks the icon color (src/style.js .bdg-*).
export const BADGES = {
  admin: { label: "Admin", about: "Runs Overlearn: keeps the patch list and site data", icon: "shield", tone: "admin", derived: true },
  pilot: { label: "Pilot", about: "Tried Overlearn during its pilot and helped shape it", icon: "flag", tone: "pilot" },
  supporter: { label: "Supporter", about: "Chips in to keep Overlearn running", icon: "heart", tone: "supporter" },
};
export const GRANTABLE = Object.keys(BADGES).filter((k) => !BADGES[k].derived);
const ORDER = Object.keys(BADGES);

// Badge keys for one user, in display order. Unknown stored keys (a badge
// since removed from the catalog) are dropped.
export async function badgesFor(db, user) {
  const granted = await db.prepare("SELECT badge FROM user_badges WHERE user_id = ?").bind(user.id).all();
  const have = new Set(granted.results.map((r) => r.badge));
  if (user.is_admin) have.add("admin");
  return ORDER.filter((k) => have.has(k));
}

// Every account with its badges and coach status, for User management.
export async function listUsers(db) {
  const [users, coaches, granted] = await db.batch([
    db.prepare("SELECT id, username, display_name, email, is_admin, created_at FROM users WHERE id <> ?1 ORDER BY created_at DESC").bind(STARTER_USER),
    db.prepare("SELECT user_id FROM coach_profiles"),
    db.prepare(`SELECT b.user_id, b.badge, b.note, g.username AS granted_by_name
      FROM user_badges b LEFT JOIN users g ON g.id = b.granted_by ORDER BY b.granted_at`),
  ]);
  const coachIds = new Set(coaches.results.map((c) => c.user_id));
  return users.results.map((u) => ({
    ...u,
    is_coach: coachIds.has(u.id),
    badges: granted.results.filter((b) => b.user_id === u.id && BADGES[b.badge]),
  }));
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
