// Coaching, first slice: a coach's Students page (invite links, who they
// coach), the /join/:code consent page a student opens from an invite, and
// ending a link from either side. What a coach can see of a student comes
// in later pages; this only makes and ends the links.
import { html } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { fallbackUsername } from "../lib/textcheck.js";
import { acceptInvite, activeLink, assignGoals, cancelInvite, coachProfile, createInvite, endLink, findInvite, INVITE_DAYS, listInvites, listStudents } from "../data/coaching.js";
import { coachBio, coachFacts } from "./coach-bits.js";
import { badgeRow } from "./profile.js";
import { errorBox, page, slotFace } from "./layout.js";

// A person as coaching pages show them: the shown BattleTag when there is
// one, else the display name; the @handle underneath.
export function who(r) {
  const [name, number] = r.battletag ? r.battletag.split("#") : [r.display_name, null];
  return { name, number, handle: r.username ?? fallbackUsername(r) };
}
const nameLine = (p) => html`${p.name}${p.number ? html`<span class="faint mono" style="font-weight:400">#${p.number}</span>` : ""}`;
export const initialPic = (name, cls = "pic sm") => html`<div class="${cls}"><span>${(name || "?").slice(0, 1).toUpperCase()}</span></div>`;

const inviteUrl = (ctx, code) => `${ctx.env.APP_ORIGIN || ctx.url.origin}/join/${code}`;

const SAVED = { invite: "New invite link made.", cancelled: "Invite link cancelled.", ended: "Coaching ended.", assigned: "Goals assigned. They're live on the student's account now.", already: "The student already has those goals." };

const requireCoach = (ctx) => {
  if (!ctx.user.is_coach) throw new HttpError(404, "Not found");
};

export async function students(ctx) {
  requireCoach(ctx);
  const tz = ctx.user.tz;
  const [invites, rows] = await Promise.all([listInvites(ctx.db, ctx.user.id, ctx.game.id), listStudents(ctx.db, ctx.user.id, ctx.game.id)]);
  const saved = SAVED[ctx.url.searchParams.get("saved")];
  const latest = invites[0];
  const body = html`
${saved && html`<div class="notice ok" role="status">${saved}</div>`}
<p class="notice">Coaching is free during the pilot. It will become a paid plan after the pilot, and you'll hear about prices well before anything is charged.</p>
<section class="panel">
  <div class="panel-h"><h2>Invite a student</h2><span class="aside">One link per student. It works once and expires in ${INVITE_DAYS} days.</span></div>
  ${latest
    ? html`<div class="inv-link"><input class="inp mono" value="${inviteUrl(ctx, latest.invite_code)}" readonly aria-label="Invite link" data-copy-src>
    <button class="btn jsonly" type="button" data-copy>Copy link</button>
    <form method="post" action="/coach/invites"><button class="btn">New link</button></form></div>`
    : html`<form method="post" action="/coach/invites"><button class="btn accent">Make an invite link</button></form>`}
  <p class="small faint">The student signs in or makes an account, sees what you'll be able to see, and accepts. ${ctx.game.name} only for now.</p>
</section>
${invites.length ? html`<section class="panel">
  <div class="panel-h"><h2>Waiting on</h2><span class="aside">Links you've made that nobody has used yet.</span></div>
  <table><thead><tr><th>Link</th><th>Made</th><th>Expires</th><th></th></tr></thead><tbody>
  ${invites.map((i) => html`<tr><td class="mono">${i.invite_code}</td><td class="num muted">${fmtDate(i.created_at, tz)}</td><td class="num muted">${fmtDate(i.expires_at, tz)}</td>
    <td class="r"><form method="post" action="/coach/invites/${i.id}/cancel"><button class="btn sm">Cancel</button></form></td></tr>`)}
  </tbody></table>
</section>` : ""}
<section class="panel">
  <div class="panel-h"><h2>Students</h2><span class="aside">${rows.length} student${rows.length === 1 ? "" : "s"}</span></div>
  ${rows.length
    ? rows.map((r) => {
        const p = who(r);
        return html`<div class="coach-row">${initialPic(p.name)}<div class="grow"><b><a href="/u/${p.handle}">${nameLine(p)}</a></b><span class="small muted">@${p.handle} · since ${fmtDate(r.started_at, tz)}</span></div>
      <div class="row"><a class="btn sm" href="/coach/assign/${r.id}">Assign goals</a><form method="post" action="/coaching/${r.id}/end"><button class="btn sm danger">End coaching</button></form></div></div>`;
      })
    : html`<p class="small muted">Nobody yet. Send a student the link above.</p>`}
</section>`;
  return page(ctx, { title: "Students", eyebrow: "Coaching", heading: "Students", body });
}

export async function newInvite(ctx) {
  requireCoach(ctx);
  await createInvite(ctx.db, ctx.user.id, ctx.game.id);
  return redirect("/coach?saved=invite");
}

export async function cancel(ctx) {
  requireCoach(ctx);
  await cancelInvite(ctx.db, ctx.user.id, ctx.params.id);
  return redirect("/coach?saved=cancelled");
}

// Either side ends a link: the coach from Students, the student from
// Settings. Each goes back where they came from.
export async function end(ctx) {
  const link = await ctx.db.prepare("SELECT coach_id, student_id FROM coach_students WHERE id = ?").bind(ctx.params.id).first();
  if (!link || ![link.coach_id, link.student_id].includes(ctx.user.id)) throw new HttpError(404, "Not found");
  await endLink(ctx.db, ctx.params.id, ctx.user.id);
  return redirect(link.coach_id === ctx.user.id ? "/coach?saved=ended" : "/settings?saved=coach_ended#coaching");
}

// --- The student's side: /join/:code ---

const JOIN_RE = /^\/join\/([0-9A-Za-z-]{8,9})$/;
const codeOf = (ctx) => JOIN_RE.exec(ctx.url.pathname)?.[1] ?? "";

// The coach as the invite shows them: name card, then their bio and
// facts from the coach profile (src/pages/coach-bits.js).
const coachAbout = (ctx, ref, cp) => (cp && (cp.bio || cp.picks.length || cp.languages || cp.rank_low || cp.rank_high)
  ? html`<div class="coach-about">${coachBio(cp, "bio sm")}${coachFacts(ctx, ref, cp, { links: false })}</div>` : "");
function coachCard(inv) {
  const p = who(inv);
  return html`<div class="coach-card">${initialPic(p.name, "pic")}<div class="who"><span class="eyebrow">Coach</span>
    <b>${p.name}${p.number ? html`<span class="tagno">#${p.number}</span>` : ""}</b>
    <span class="handle">@${p.handle} · ${inv.students} student${inv.students === 1 ? "" : "s"}</span>${badgeRow(["coach"])}</div></div>`;
}

function joinShell(ctx, { title, lead, aside, form, status = 200, card = "", about = "" }) {
  const body = html`<div class="signin">
  <div class="signin-text">${card}<h1>${title}</h1>${lead}${about}${aside && html`<div class="signin-aside">${aside}</div>`}</div>
  ${form && html`<div class="signin-form panel box">${form}</div>`}
</div>`;
  return page(ctx, { title, body, status, share: { title: "A coaching invite on Overlearn", description: "Someone wants to coach you on Overlearn. Open the link to see what they'd be able to see." } });
}

const dead = (ctx) =>
  joinShell(ctx, {
    title: "This invite doesn't work",
    status: 404,
    lead: html`<p class="sub lg">It was already used, cancelled, or it expired. Invite links work once, for ${INVITE_DAYS} days. Ask your coach for a new one.</p>`,
  });

export async function join(ctx) {
  const inv = await findInvite(ctx.db, codeOf(ctx));
  if (!inv) return dead(ctx);
  const coach = who(inv).name;
  const [ref, cp] = await Promise.all([ctx.ref(), coachProfile(ctx.db, inv.coach_id, inv.game_id)]);
  const card = coachCard(inv);
  const about = coachAbout(ctx, ref, cp);
  if (!ctx.signedIn) {
    const next = ctx.url.pathname;
    return joinShell(ctx, {
      title: `${coach} wants to coach you`,
      card,
      about,
      lead: html`<p class="sub lg">Overlearn tracks the habits you practice in each game. ${coach} will be able to assign goals and cues and review your games.</p>`,
      form: html`<form class="signin-fields" method="post" action="/login">
  <input type="hidden" name="next" value="${next}">
  <label class="lbl">Email<input class="field" type="email" name="email" autocomplete="email" required maxlength="254"></label>
  ${ctx.env.TURNSTILE_SITE_KEY && html`<div class="cf-turnstile" data-sitekey="${ctx.env.TURNSTILE_SITE_KEY}" data-theme="dark" data-size="flexible"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`}
  <button class="btn big">Email me a sign-in code</button>
  <p class="small faint">New here? The same code makes your account. You'll see exactly what ${coach} can see before you accept.</p>
</form>`,
    });
  }
  // A new account picks its handle first; the coach sees it.
  if (!ctx.user.setup_at) return redirect(`/welcome?next=${encodeURIComponent(ctx.url.pathname)}`);
  if (inv.coach_id === ctx.user.id) {
    return joinShell(ctx, { title: "This is your own invite", card, lead: html`<p class="sub lg">Send it to the student you want to coach. It works once.</p>`, aside: html`<p><a href="/coach">Back to Students</a></p>` });
  }
  if (await activeLink(ctx.db, inv.coach_id, ctx.user.id, inv.game_id)) {
    return joinShell(ctx, { title: `${coach} already coaches you`, card, lead: html`<p class="sub lg">Nothing to accept. You can see your coaches in <a href="/settings#coaching">Settings</a>.</p>` });
  }
  return joinShell(ctx, {
    title: `${coach} wants to coach you`,
    card,
    about,
    lead: html`<p class="sub lg">${coach} will be able to assign you goals and cues, review your games, and see whether the practice is sticking.</p>`,
    aside: html`<p>You can end this any time in Settings, and so can ${coach}. Your games and history stay yours either way.</p>`,
    form: html`<form method="post" action="${ctx.url.pathname}" class="join-form">
  <p class="lbl-h">${coach} will see</p>
  <ul class="sees">
    <li><span class="k" aria-hidden="true">✓</span><span>Your ${ctx.game.name} games, with heroes, maps and replay codes</span></li>
    <li><span class="k" aria-hidden="true">✓</span><span>Your goals, cues, grades and reviews, game by game</span></li>
    <li><span class="k" aria-hidden="true">✓</span><span>Your lessons and notes</span></li>
  </ul>
  <p class="lbl-h">Only if you turn it on</p>
  <label class="opt inset"><input type="checkbox" name="share_checkins" value="1"><span><b>Check-in summary</b><span class="small muted">How your mood tends to run, never single check-ins.</span></span></label>
  <label class="opt inset"><input type="checkbox" name="share_results" value="1"><span><b>Win/loss summary</b><span class="small muted">Totals only. Results never show in game lists.</span></span></label>
  <div class="row"><button class="btn big">Accept coaching</button><a class="btn" href="/">Not now</a></div>
</form>`,
  });
}

export async function accept(ctx) {
  const inv = await findInvite(ctx.db, codeOf(ctx));
  if (!inv) return dead(ctx);
  if (inv.coach_id === ctx.user.id) throw new HttpError(400, "You can't accept your own invite.");
  if (await activeLink(ctx.db, inv.coach_id, ctx.user.id, inv.game_id)) return redirect("/settings#coaching");
  const f = await readForm(ctx.request);
  const ok = await acceptInvite(ctx.db, inv, ctx.user.id, { checkins: f.get("share_checkins") === "1", results: f.get("share_results") === "1" });
  if (!ok) return dead(ctx);
  return redirect("/settings?saved=coach_added#coaching");
}

export const JOIN_PATH = "/join/[0-9A-Za-z-]{8,9}";

// --- Assigning goals without a review ---
// A coach hands a student goals from a starter pack straight from the
// Students page. They're live at once (coach goals are assigned, not
// suggested); the student can edit, archive or finish them like their own.

// A pack goal's scope as a goal scope, or null when this game's reference
// data has no such hero or group.
function packScope(ref, sc) {
  if (!sc) return { scope_kind: "all", scope_ref: null };
  if (sc.group) {
    const g = ref.groups.find((x) => !x.owner_id && x.name === sc.group);
    return g ? { scope_kind: "group", scope_ref: g.id } : null;
  }
  const h = ref.heroes.find((x) => x.slug === sc.hero);
  return h ? { scope_kind: "hero", scope_ref: h.id } : null;
}

function packs(ctx, ref) {
  return (ctx.gameModule?.starterPacks ?? [])
    .map((p) => ({ ...p, goals: p.goals.map((g, i) => ({ ...g, key: `${p.id}:${i}`, ...packScope(ref, g.scope) })).filter((g) => g.scope_kind) }))
    .filter((p) => p.goals.length);
}

async function studentLink(ctx) {
  requireCoach(ctx);
  const row = await ctx.db.prepare(`SELECT cs.id, cs.student_id, cs.game_id, u.username, u.display_name,
      (SELECT a.handle FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = cs.game_id AND a.shown = 1) AS battletag
    FROM coach_students cs JOIN users u ON u.id = cs.student_id
    WHERE cs.id = ? AND cs.coach_id = ? AND cs.status = 'active'`).bind(ctx.params.id, ctx.user.id).first();
  if (!row || row.game_id !== ctx.game.id) throw new HttpError(404, "Not found");
  return row;
}

export async function assignForm(ctx) {
  const link = await studentLink(ctx);
  const ref = await ctx.ref();
  return renderAssign(ctx, ref, link, {});
}

function renderAssign(ctx, ref, link, { errors = [], status = 200 }) {
  const name = who(link).name;
  const body = html`<form method="post" action="/coach/assign/${link.id}" class="assign">
  ${errorBox(errors)}
  <p class="sub lg">Pick the goals ${name} should start on. They go live at once, with no review needed. For each part of the game, your goal becomes ${name}'s active one and ${name}'s own goal there waits in the queue behind it. Anything ${name} already has with the same wording is skipped.</p>
  ${packs(ctx, ref).map((p) => html`<section class="panel">
    <div class="panel-h"><h2>${p.name}</h2><span class="aside">${p.blurb}</span></div>
    ${p.goals.map((g) => html`<label class="opt"><input type="checkbox" name="g" value="${g.key}"><span>
      <b>${g.title}</b>
      <span class="small muted">${slotFace(ref, g.scope_ref ?? "", "sm")} ${g.scope_ref ? ref.name(g.scope_ref) : "Any hero"} · Correct: ${g.success}</span></span></label>`)}
  </section>`)}
  <div class="row"><button class="btn accent big">Assign goals</button><a class="btn" href="/coach">Cancel</a></div>
</form>`;
  return page(ctx, { title: `Assign goals to ${name}`, heading: `Assign goals to ${name}`, eyebrow: "Coaching", crumb: [["/coach", "Students"]], body, status });
}

export async function assign(ctx) {
  const link = await studentLink(ctx);
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const want = new Set(f.getAll("g"));
  const goals = packs(ctx, ref).flatMap((p) => p.goals).filter((g) => want.has(g.key))
    .map((g) => ({ scope_kind: g.scope_kind, scope_ref: g.scope_ref, title: g.title, success_text: g.success, failure_text: g.failure, target_pct: g.target ?? 80 }));
  if (!goals.length) return renderAssign(ctx, ref, link, { errors: ["Pick at least one goal."], status: 400 });
  const r = await assignGoals(ctx.db, { coachId: ctx.user.id, studentId: link.student_id, gameId: ctx.game.id, goals });
  return redirect(`/coach?saved=${r.added ? "assigned" : "already"}`);
}
