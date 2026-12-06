// Role icons: Blizzard's own role art, served by /media/roles/<role>
// (src/data/ref-media.js) and drawn as a CSS mask so they take the role's
// color from currentColor (src/style.js .ri). Shared by the server pages
// and /app.js.
const ri = (role) => `<span class="ri ri-${role}" aria-hidden="true"></span>`;
export const ROLE_ICONS = { tank: ri("tank"), damage: ri("damage"), support: ri("support") };

// Grade icons, worst to best: an X (missed), a clock (late), one check
// (applied: done, with thought), two checks (automatic: done without
// thinking), a dash (didn't come up). Stroke icons that take the grade's
// color from currentColor.
const gi = (d) => `<svg class="gi" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const GRADE_ICONS = {
  missed: gi('<path d="M4 4l8 8M12 4l-8 8"/>'),
  late: gi('<circle cx="8" cy="8" r="6"/><path d="M8 4.6V8l2.4 1.6"/>'),
  applied: gi('<path d="M3.2 8.4l3 3L12.8 4.6"/>'),
  automatic: gi('<path d="M1.2 8.6l3 3 6.4-6.8"/><path d="M7.6 11.2l.4.4 6.4-6.8"/>'),
  not_seen: gi('<path d="M4 8h8"/>'),
};

// Group size: one figure for solo, two overlapping for a group (the count
// sits beside it). Drawn for Overlearn; the game has no public asset.
export const STACK_ICONS = {
  solo: '<svg class="si" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><circle cx="8" cy="5" r="3"/><path d="M2.5 15c0-3.3 2.4-5.5 5.5-5.5s5.5 2.2 5.5 5.5Z"/></svg>',
  group: '<svg class="si" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><circle cx="10.5" cy="4.6" r="2.6" opacity=".55"/><path d="M6.4 14.5c.2-2.9 2-4.7 4.1-4.7s4.3 1.8 4.5 4.7Z" opacity=".55"/><circle cx="6" cy="5.4" r="2.9"/><path d="M.8 15.2c0-3.1 2.2-5.1 5.2-5.1s5.2 2 5.2 5.1Z"/></svg>',
};
