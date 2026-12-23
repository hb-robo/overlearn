// Is this hero-group membership in force at `at` (an ISO time)? No time = now.
// valid_until is set when a hero moves role or sub-role (see the hero_group_members view).
export function memberAt(m, at = new Date().toISOString()) {
  return m.valid_from <= at && (!m.valid_until || at < m.valid_until);
}
