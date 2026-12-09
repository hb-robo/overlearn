import { EmailError, sendEmail } from "./email.js";
import { assignedWhat } from "../data/notifications.js";
import { fallbackUsername } from "./textcheck.js";
import { html } from "./html.js";

// Tell a student a coach assigned them something. Best effort: the on-site
// notice is already saved, so a failed or missing mail never fails the assign.
export async function assignedEmail(ctx, { studentId, coach, goals, cues }) {
  const s = await ctx.db.prepare("SELECT email, notify_email FROM users WHERE id = ?").bind(studentId).first();
  if (!s?.notify_email) return;
  const origin = ctx.env.APP_ORIGIN || ctx.url.origin;
  const what = assignedWhat({ goals_n: goals, cues_n: cues });
  const name = coach.username ?? fallbackUsername(coach);
  const link = `${origin}${goals ? "/profile/goals" : "/profile/cues"}`;
  try {
    await sendEmail(ctx.env, {
      to: s.email,
      subject: `Coach @${name} assigned you ${what}`,
      text: `Coach @${name} assigned you ${what} on Overlearn. It's already on your list, tagged "From coach".\n\n${link}\n\nYou can edit or delete anything assigned to you. To stop these emails, turn off "Email me too" in Settings > Notifications: ${origin}/settings#notifications`,
      html: html`<p>Coach <b>@${name}</b> assigned you ${what} on Overlearn. It's already on your list, tagged "From coach".</p><p><a href="${link}">Open it</a></p><p style="color:#666">You can edit or delete anything assigned to you. To stop these emails, turn off "Email me too" in <a href="${origin}/settings#notifications">Settings</a>.</p>`.toString(),
    });
  } catch (e) {
    if (!(e instanceof EmailError)) console.error("assigned email failed", e);
  }
}
