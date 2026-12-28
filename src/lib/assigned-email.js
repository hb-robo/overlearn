import { EmailError, sendEmail } from "./email.js";
import { assignedWhat } from "../data/social/notifications.js";
import { fallbackUsername } from "./textcheck.js";
import { html } from "./html.js";
import { hasEmail } from "./password.js";

// Tell a student a coach assigned them something. Best effort: the on-site
// notice is already saved, so a failed or missing mail never fails the assign.
export async function assignedEmail(ctx, { studentId, coach, goals, cues }) {
  const s = await ctx.db.prepare("SELECT u.email, s.notify_email FROM users u JOIN user_settings s ON s.user_id = u.id WHERE u.id = ?").bind(studentId).first();
  if (!s?.notify_email || !hasEmail(s)) return;
  const origin = ctx.env.APP_ORIGIN || ctx.url.origin;
  const what = assignedWhat({ goals_n: goals, cues_n: cues });
  const name = coach.username ?? fallbackUsername(coach);
  const link = `${origin}/plan`;
  try {
    await sendEmail(ctx.env, {
      to: s.email,
      subject: `Coach @${name} assigned you ${what}`,
      text: `Coach @${name} assigned you ${what} on Overlearn. It's already on your list, tagged "From coach".\n\n${link}\n\nYou can edit or delete anything assigned to you. To stop these emails, turn off "Email me too" in Settings > Notifications: ${origin}/settings/privacy#notifications`,
      html: html`<p>Coach <b>@${name}</b> assigned you ${what} on Overlearn. It's already on your list, tagged "From coach".</p><p><a href="${link}">Open it</a></p><p style="color:#666">You can edit or delete anything assigned to you. To stop these emails, turn off "Email me too" in <a href="${origin}/settings/privacy#notifications">Settings</a>.</p>`.toString(),
    });
  } catch (e) {
    if (!(e instanceof EmailError)) console.error("assigned email failed", e);
  }
}

// Tell a player someone suggested a goal or cue. Same rules: best effort.
export async function suggestedEmail(ctx, { toId, from, kind }) {
  const s = await ctx.db.prepare("SELECT u.email, s.notify_email FROM users u JOIN user_settings s ON s.user_id = u.id WHERE u.id = ?").bind(toId).first();
  if (!s?.notify_email || !hasEmail(s)) return;
  const origin = ctx.env.APP_ORIGIN || ctx.url.origin;
  const name = from.username ?? fallbackUsername(from);
  const link = `${origin}/plan#suggestions`;
  try {
    await sendEmail(ctx.env, {
      to: s.email,
      subject: `@${name} suggested a ${kind} on Overlearn`,
      text: `@${name} suggested a ${kind} on Overlearn. It stays out of your plan until you accept it.\n\n${link}\n\nTo stop these emails, turn off "Email me too" in Settings > Notifications: ${origin}/settings/privacy#notifications. To stop suggestions, change "Suggestions from players" in Settings.`,
      html: html`<p><b>@${name}</b> suggested a ${kind} on Overlearn. It stays out of your plan until you accept it.</p><p><a href="${link}">Review it</a></p><p style="color:#666">To stop these emails, turn off "Email me too" in <a href="${origin}/settings/privacy#notifications">Settings</a>. You can also limit who may suggest there.</p>`.toString(),
    });
  } catch (e) {
    if (!(e instanceof EmailError)) console.error("suggested email failed", e);
  }
}
