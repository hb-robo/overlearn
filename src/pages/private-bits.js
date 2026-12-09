// What a private career profile costs a player and how they fix it. One
// renderer per place so the wording can't drift: the profile card notice
// (closable for good), the home banner, and the settings box with the steps.
import { html } from "../lib/html.js";

export const isPrivate = (a) => a?.fetch_status === "private";

const STEPS = "In Overwatch open Options, then Social, and set Career Profile Visibility to Public. It can take a few minutes to show up here.";

// Below the profile banner. The X posts to /settings/private-notice/dismiss
// and never comes back; the settings and home warnings stay.
export function profileNotice(ctx, account) {
  if (!isPrivate(account) || ctx.user.private_notice_dismissed_at) return "";
  return html`<div class="notice due pnote" role="status">
  <span><b>Look a little barren?</b> Your Overwatch profile might be private, so there's no icon, namecard or rank to show. <a href="/settings#accounts">Fix it in settings</a></span>
  <form method="post" action="/settings/private-notice/dismiss"><button class="pnote-x" aria-label="Close this notice for good" title="Close for good">&times;</button></form>
</div>`;
}

// Home, including the first-run steps, while the shown BattleTag is private.
export function homeBanner(account) {
  if (!isPrivate(account)) return "";
  return html`<div class="notice due pnote" role="status">
  <span><b>Your Overwatch profile is private.</b> Overlearn can't show your icon, namecard or ranks until it's public. <a href="/settings#accounts">How to fix it</a></span>
</div>`;
}

// Settings, above the BattleTag list: the steps and a Check again button.
export function settingsBox(accounts) {
  const priv = accounts.filter(isPrivate);
  if (!priv.length) return "";
  return html`${priv.map((a) => html`<div class="notice due pbox" role="status">
  <p><b>${a.name}#${a.number} looks private.</b> ${STEPS}</p>
  <form method="post" action="/settings/accounts/${a.id}/refresh"><button class="btn sm">Check again</button></form>
</div>`)}`;
}
