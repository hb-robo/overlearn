// /reference/heroes/groups/new and /:id/edit: the hero group builder. Admin
// only. Tick the heroes in the group; a note beside a ticked hero makes them
// a partial member (only in the group when that happens, like Kiriko's ult).
import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { ROLE_ICONS } from "../icons.js";
import { archiveCurated, getCurated, GROUP_NAME_MAX, nameTaken, saveCurated, WHEN_MAX } from "../data/hero-groups.js";
import { errorBox, page, portrait } from "./layout.js";
import { formActions } from "./form-bits.js";

const groupId = (ctx) => { const s = ctx.url.pathname.split("/")[4]; return s === "new" ? null : s; };

function form(ctx, ref, { id, name = "", picked = new Map(), errors = [], status = 200 }) {
  const order = ctx.gameModule?.roles ?? [];
  const roles = ref.groups.filter((g) => g.kind === "role").sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const body = html`${errorBox(errors)}
<p class="sub" style="margin:0">Tick every hero in the group. Add a note beside a hero who only counts some of the time (an ult, a perk) and they become a partial member: group cues still come up in their games, but group goals ignore them. Saving replaces the member list, and past games are regrouped by it.</p>
<form method="post" action="${id ? `/reference/heroes/groups/${id}/edit` : "/reference/heroes/groups/new"}" class="bld-form">
  <label class="lbl" style="gap:4px"><span class="small muted" style="font-weight:400">Group name</span>
    <input class="inp" name="name" value="${name}" maxlength="${GROUP_NAME_MAX}" required autocomplete="off" style="max-width:320px"></label>
  <div class="bld-start small"><span class="muted">Start from</span>
    <a href="?start=all">every hero</a><a href="?start=none">no heroes</a></div>
  <div class="grid3">${roles.map((r) => {
    const key = r.name.toLowerCase();
    const list = ref.heroes.filter((h) => ref.roleOf.get(h.id) === r.name);
    return html`<section class="panel">
  <div class="panel-h"><h2 class="role ${key}">${raw(ROLE_ICONS[key] ?? "")}${r.name}</h2></div>
  <table class="bld"><tbody>${list.map((h) => html`<tr>
    <td><label class="hero-face"><input type="checkbox" name="h_${h.id}" value="1"${picked.has(h.id) ? raw(" checked") : ""}>${portrait(ref, h.id, "sm")}${h.name}</label></td>
    <td class="r"><input class="inp sm" name="w_${h.id}" value="${picked.get(h.id) ?? ""}" maxlength="${WHEN_MAX}" placeholder="only when…" aria-label="${h.name}: only counts when"></td>
  </tr>`)}</tbody></table>
</section>`;
  })}</div>
  ${formActions(id ? "Save group" : "Create group", "/reference/heroes#groups")}
</form>
${id ? html`<form method="post" action="/reference/heroes/groups/${id}/archive"><button class="btn sm">Archive this group</button>
  <span class="small muted">Hides it from pickers. Cues and goals already scoped to it keep working.</span></form>` : ""}`;
  return page(ctx, { title: `${id ? "Edit" : "New"} hero group · Reference`, heading: id ? "Edit hero group" : "New hero group", eyebrow: `${ctx.game?.name ?? ""} · reference`, body, status });
}

export async function show(ctx) {
  const ref = await ctx.ref();
  const id = groupId(ctx);
  if (!id) {
    const start = ctx.url.searchParams.get("start");
    return form(ctx, ref, { picked: new Map(start === "all" ? ref.heroes.map((h) => [h.id, ""]) : []) });
  }
  const g = await getCurated(ctx.db, ctx.game.id, id);
  if (!g) throw new HttpError(404, "No such group");
  const picked = new Map(g.members.map((m) => [m.hero_id, m.only_when ?? ""]));
  return form(ctx, ref, { id, name: g.name, picked });
}

export async function save(ctx) {
  const ref = await ctx.ref();
  const id = groupId(ctx);
  if (id && !(await getCurated(ctx.db, ctx.game.id, id))) throw new HttpError(404, "No such group");
  const f = await readForm(ctx.request);
  const name = (f.get("name") ?? "").trim();
  const members = ref.heroes.filter((h) => f.get(`h_${h.id}`)).map((h) => ({ hero_id: h.id, only_when: (f.get(`w_${h.id}`) ?? "").trim().slice(0, WHEN_MAX) || null }));
  const errors = [];
  if (!name) errors.push("Name the group.");
  else if (name.length > GROUP_NAME_MAX) errors.push(`Keep the name under ${GROUP_NAME_MAX} characters.`);
  else if (await nameTaken(ctx.db, ctx.game.id, name, id ?? "")) errors.push(`A group called ${name} already exists.`);
  if (!members.some((m) => !m.only_when)) errors.push("Tick at least one hero who is always in the group.");
  if (errors.length) return form(ctx, ref, { id, name, picked: new Map(members.map((m) => [m.hero_id, m.only_when ?? ""])), errors, status: 400 });
  await saveCurated(ctx.db, { gameId: ctx.game.id, id, name, members });
  return redirect("/reference/heroes?saved=group#groups");
}

export async function archive(ctx) {
  const id = groupId(ctx);
  if (!(await getCurated(ctx.db, ctx.game.id, id))) throw new HttpError(404, "No such group");
  await archiveCurated(ctx.db, id);
  return redirect("/reference/heroes?saved=archived#groups");
}
