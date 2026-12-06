// Role icons, drawn for Overlearn (not game artwork): a shield for tanks,
// a crosshair for damage, a plus for support. Inline SVG, so the CSP needs
// no image sources. Shared by the server pages and /app.js.
export const ROLE_ICONS = {
  tank: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 .8 14.6 3v5c0 3.7-2.8 6.2-6.6 7.4C4.2 14.2 1.4 11.7 1.4 8V3Z" fill="currentColor"/><path d="M8 3.6v9.1" stroke="var(--bg)" stroke-width="1.6"/></svg>',
  damage: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M8 .5v4M8 11.5v4M.5 8h4M11.5 8h4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/></svg>',
  support: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.6 1h4.8v4.6H15v4.8h-4.6V15H5.6v-4.6H1V5.6h4.6Z" fill="currentColor"/></svg>',
};
