// /reference/patches: the game's patches and which ones wiped replays.
// They set the "review by" dates on games. Anyone can read the list; the
// signed-in owner (the admin, while there's one user) adds, edits and
// confirms rows. The cron watcher (src/data/ow/blizzard/sync-patches.ts) adds rows it
// reads off the patch notes.
//
// Also the shared wording for a game's replay state, used by the game list,
// the review queue, the game page and the review page.
import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate, fmtDateTime, fromLocalInput, toLocalInput } from "../lib/time.js";
import { confirmPatch, deletePatch, getPatch, listPatches, savePatch } from "../data/ow/patches.ts";
import { nextWipe } from "../data/log/replay.js";
import { errorBox, statusTag, whenCell } from "./layout.js";
import { formActions } from "./form-bits.js";
import { refPage } from "./reference.js";
import { STATUS_ICONS } from "../icons.js";
import { syncOverwatchPatches } from "../data/ow/blizzard/sync-patches.ts";

const DAY = 86400000;
// "Season 6" stays a name; "Hotfix" reads as "the hotfix".
const patchName = (p) => (!p.title ? "the patch" : /^season\b/i.test(p.title) ? p.title : `the ${p.title.toLowerCase()}`);

// "Season 6 (expected) wipes replays Tue 8 Dec, 19:00."
const wipeSentence = (p, tz) =>
  `${p.title ? `${p.title}${p.confirmed ? "" : " (expected)"}` : p.confirmed ? "The next patch" : "An expected patch"} wipes replays ${fmtDateTime(p.released_at, tz)}.`;

// One line for the game and review pages.
export function replayLine(st, tz, { hasCode = false, newer = 0 } = {}) {
  if (!st) return "";
  if (st.state === "wiped") return st.patch ? `Wiped by ${patchName(st.patch)} on ${fmtDate(st.at, tz)}.` : `Expired ${fmtDate(st.at, tz)}.`;
  const list = !hasCode && newer >= 40 ? ` You've logged ${newer} games since; the in-game replay list keeps about 50, so save the code soon.` : "";
  if (st.state === "live") return `Watchable until the next patch that wipes replays.${list}`;
  return `Review by ${fmtDateTime(st.at, tz)}${st.patch ? `, when ${patchName(st.patch)}${st.patch.confirmed ? "" : " is expected to"} wipe${st.patch.confirmed ? "s" : ""} replays` : ""}.${list}`;
}

// The game page's short form: one icon line, colored as a warning until
// the game is reviewed. The full sentence (replayLine) is its tooltip.
export function replayWarn(st, tz, { hasCode = false, newer = 0, reviewed = false } = {}) {
  if (!st) return "";
  const full = replayLine(st, tz, { hasCode, newer });
  const w = (cls, icon, text) => html`<span class="rp-warn ${cls}" title="${full}">${raw(STATUS_ICONS[icon])}${text}</span>`;
  if (st.state === "wiped") return w("bad", "wiped", `Wiped ${fmtDate(st.at, tz)}`);
  const full50 = !hasCode && newer >= 40 ? html`<span class="rp-warn bad" title="${full}">${raw(STATUS_ICONS.owes)}${newer} games since, save the code</span>` : "";
  if (st.state === "live") return full50;
  const when = fmtDateTime(st.at, tz);
  return html`${w(reviewed ? "muted" : "late", "due", reviewed ? `Wipes ${when}` : `Review by ${when}`)}${full50}`;
}

// A status tag for games still to review: wiped, or a wipe within a week.
export function replayTag(st, tz, nowMs = Date.now()) {
  if (!st) return "";
  if (st.state === "wiped") return statusTag("wiped", "", "replay wiped", { short: "wiped", title: "A patch wiped this replay" });
  if (st.state === "due" && Date.parse(st.at) - nowMs < 7 * DAY) {
    const day = fmtDate(st.at, tz).replace(/ \d{4}$/, "");
    return statusTag("due", "late", `review by ${day}`, { short: `by ${day}`, title: replayLine(st, tz) });
  }
  return "";
}

// The notice over the review queue and the games list.
export function wipeNotice(next, live, tz) {
  if (!next || !live) return "";
  return html`<div class="notice due" role="status">${wipeSentence(next, tz)} ${live === 1 ? "1 game to review is" : `${live} games to review are`} still watchable until then.</div>`;
}

// /reference/patches/new and /:id/edit: one page for the form, headed like
// every other editor, with the list kept on its own page.
function patchForm(ctx, p, errors) {
  const tz = ctx.user.tz;
  const v = p ?? { wipes_replays: 1, confirmed: 1 };
  const action = p?.id ? `/reference/patches/${p.id}/edit` : "/reference/patches";
  return html`${errorBox(errors)}
<form class="bld-form" id="patch-form" method="post" action="${action}">
  <div class="row u-gap16-end">
    <label class="fields">Released<input class="inp mono" type="datetime-local" name="released_at" value="${v.released_local ?? toLocalInput(v.released_at, tz)}" required></label>
    <label class="fields">What it is<input class="inp" name="title" value="${v.title ?? ""}" placeholder="Season 6, Hotfix" maxlength="60" autocomplete="off"></label>
  </div>
  <label class="opt"><input type="checkbox" name="wipes_replays" value="1"${v.wipes_replays ? raw(" checked") : ""}><span><b>Wipes replays</b><span class="small muted">Codes from before it stop working. Season launches and full patches do; most hotfixes say codes are still available.</span></span></label>
  <label class="opt"><input type="checkbox" name="confirmed" value="1"${v.confirmed ? raw(" checked") : ""}><span><b>Confirmed</b><span class="small muted">Leave off for an expected date (a battle pass timer, a rumored patch). Expected wipes still set review-by dates, marked expected.</span></span></label>
  <label class="fields">What the notes say about replays<input class="inp" name="replay_note" value="${v.replay_note ?? ""}" placeholder="Replay codes have been wiped." maxlength="300" autocomplete="off"></label>
  <label class="fields">Source<input class="inp" type="url" name="source_url" value="${v.source_url ?? ""}" placeholder="https://overwatch.blizzard.com/en-us/news/patch-notes/" autocomplete="off"></label>
  ${formActions(p?.id ? "Save changes" : "Add patch", "/reference/patches")}
</form>
${p?.id ? html`<form method="post" action="/reference/patches/${p.id}/delete" class="row"><button class="btn sm danger">Delete this patch</button><span class="small muted">Games' review-by dates are worked out again.${p.from_notes ? html` The patch notes check won't add it back.` : ""}</span></form>` : ""}`;
}

export async function form(ctx, { errors = [], draft = null, status = 200 } = {}) {
  const patch = ctx.params.id ? await getPatch(ctx.db, ctx.params.id) : null;
  if (ctx.params.id && !patch) throw new HttpError(404, "No such patch.");
  const p = draft ?? patch;
  const heading = patch ? `Edit ${patch.title ?? "patch"}` : "Add a patch";
  return refPage(ctx, { title: "Patch", heading, editing: true, intro: "Patches set the review-by date on every game: a patch that wipes replays ends the window for reviewing games played before it.", body: patchForm(ctx, p, errors), status });
}

export async function list(ctx) {
  const tz = ctx.user?.tz ?? "UTC";
  const patches = await listPatches(ctx.db);
  const next = nextWipe(patches);
  const owner = !!ctx.user?.is_admin;
  const post = (path, label) => html`<form method="post" action="${path}"><button class="btn sm">${label}</button></form>`;
  const policy = ctx.game.replay_policy;
  const intro = `${policy === "patch_wipe"
    ? "Replay codes work until a patch wipes them, and a wipe also empties the in-game replay list. This list sets the review-by date on every game."
    : policy === "ttl_days" ? `Replays in ${ctx.game.name} last ${ctx.game.replay_ttl_days} days, whatever the patch.` : `${ctx.game.name} replays don't expire on a schedule this site tracks.`} Checked every 3 hours against Blizzard's patch notes; a patch whose notes don't mention replays is recorded as a wipe and marked unconfirmed until checked.`;
  const actions = html`<a class="btn sm" href="/reference/patches/new">Add a patch</a><form method="post" action="/reference/patches/check"><button class="btn sm">Check patch notes now</button></form>`;
  const body = html`${checkedNotice(ctx.url.searchParams.get("checked"), owner)}
${next ? html`<div class="notice due" role="status">${wipeSentence(next, tz)}</div>` : ""}
${patches.length ? html`<section class="panel tscroll"><table class="patches">
<thead><tr><th>Released</th><th>Patch</th><th>Replays</th><th>What the notes say</th>${owner ? html`<th></th>` : ""}</tr></thead>
<tbody>${patches.map((p) => html`<tr>
  ${whenCell(p.released_at, tz)}
  <td>${p.title ?? html`<span class="faint">patch</span>`}${p.confirmed ? "" : html` <span class="tag late">${Date.parse(p.released_at) > Date.now() ? "expected" : "unconfirmed"}</span>`}</td>
  <td>${p.wipes_replays ? html`<span class="tag bad">wiped</span>` : html`<span class="tag">kept</span>`}</td>
  <td class="small muted">${p.replay_note ?? ""}${p.source_url ? html` <a href="${p.source_url}" rel="noopener">source</a>` : ""}</td>
  ${owner ? html`<td class="r"><div class="row u-gap6-end-nowrap">${p.confirmed ? "" : post(`/reference/patches/${p.id}/confirm`, "Confirm")}<a class="btn sm" href="/reference/patches/${p.id}/edit">Edit</a></div></td>` : ""}
</tr>`)}</tbody></table></section>` : html`<div class="empty">No patches recorded yet.</div>`}`;
  return refPage(ctx, { title: "Patches", intro, actions, body, saved: { 1: "Patch saved.", 2: "Patch confirmed.", 3: "Patch deleted." }[ctx.url.searchParams.get("saved")] ?? "", share: { image: "reference", description: `${ctx.game.name} patches, and which ones wiped replay codes. Overlearn uses this list to show review deadlines.` } });
}

export async function save(ctx) {
  const id = ctx.params.id ?? null;
  const saved = id ? await getPatch(ctx.db, id) : null;
  if (id && !saved) throw new HttpError(404, "No such patch.");
  const f = await readForm(ctx.request);
  const tz = ctx.user.tz;
  const local = f.get("released_at") ?? "";
  const released_at = fromLocalInput(local, tz);
  const url = (f.get("source_url") ?? "").trim();
  const p = {
    id,
    released_local: local,
    released_at,
    // The sync finds a patch by its date in the notes, so a new release date leaves that alone.
    version: saved?.from_notes ? saved.version : released_at ? toLocalInput(released_at, "America/Los_Angeles").slice(0, 10) : null,
    title: (f.get("title") ?? "").trim() || null,
    wipes_replays: f.get("wipes_replays") === "1" ? 1 : 0,
    confirmed: f.get("confirmed") === "1" ? 1 : 0,
    replay_note: (f.get("replay_note") ?? "").trim() || null,
    source_url: url || null,
  };
  const errors = [];
  if (!released_at) errors.push("Give the release date and time.");
  if (url && !/^https:\/\/\S+$/.test(url)) errors.push("The source has to be an https link.");
  if (!errors.length) {
    const clash = (await listPatches(ctx.db)).find((x) => x.version === p.version && x.id !== id);
    if (clash) errors.push(`There's already a patch on ${p.version}. Edit that one instead.`);
  }
  if (errors.length) return form(ctx, { errors, draft: p, status: 400 });
  await savePatch(ctx.db, p, id);
  return redirect("/reference/patches?saved=1");
}

// "seen.new.errors" from the redirect after a manual check.
function checkedNotice(v, owner) {
  const m = owner && /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v ?? "");
  if (!m) return "";
  const [, seen, changed, errs] = m.map(Number);
  const text = `Read ${seen} patch${seen === 1 ? "" : "es"} from the notes; ${changed ? `${changed} new or updated` : "nothing new"}.${errs ? ` ${errs} page${errs === 1 ? "" : "s"} couldn't be read, see the Worker logs.` : ""}`;
  return html`<div class="notice ${errs ? "due" : "ok"}" role="status">${text}</div>`;
}

// Runs the cron watcher on demand (the same code, src/data/ow/blizzard/sync-patches.ts).
export async function check(ctx) {
  let seen = 0, changed = 0, errs;
  try {
    const report = await syncOverwatchPatches(ctx.env);
    seen = report.seen;
    changed = report.changes.length;
    errs = report.errors.length;
  } catch (e) {
    console.error("patch check failed", e);
    errs = 1;
  }
  return redirect(`/reference/patches?checked=${Math.min(seen, 999)}.${Math.min(changed, 999)}.${Math.min(errs, 999)}`);
}

export async function confirm(ctx) {
  if (!(await getPatch(ctx.db, ctx.params.id))) throw new HttpError(404, "No such patch.");
  await confirmPatch(ctx.db, ctx.params.id);
  return redirect("/reference/patches?saved=2");
}

export async function remove(ctx) {
  if (!(await getPatch(ctx.db, ctx.params.id))) throw new HttpError(404, "No such patch.");
  await deletePatch(ctx.db, ctx.params.id, ctx.user.id);
  return redirect("/reference/patches?saved=3");
}
