// /reference/maps/groups/new and /:id/edit: the map group builder. Admin only.
// Tick the maps in the group. (Each game mode is already a group of its own.)
import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { archiveMapGroup, getMapGroup, MAP_GROUP_NAME_MAX, mapGroupNameTaken, saveMapGroup } from "../data/map-groups.js";
import { errorBox, mapImage, page } from "./layout.js";
import { formActions } from "./form-bits.js";

const groupId = (ctx) => { const s = ctx.url.pathname.split("/")[4]; return s === "new" ? null : s; };

function form(ctx, ref, { id, name = "", picked = new Set(), errors = [], status = 200 }) {
  const modes = ref.modes.filter((m) => ref.maps.some((x) => x.mode_id === m.id));
  const body = html`${errorBox(errors)}
<p class="sub" style="margin:0">Tick every map in the group. Each game mode is already a group, so make one here only for a set that cuts across modes (maps with a long first push, say). A cue can scope to any number of maps and groups at once.</p>
<form method="post" action="${id ? `/reference/maps/groups/${id}/edit` : "/reference/maps/groups/new"}" class="bld-form">
  <label class="lbl" style="gap:4px"><span class="small muted" style="font-weight:400">Group name</span>
    <input class="inp" name="name" value="${name}" maxlength="${MAP_GROUP_NAME_MAX}" required autocomplete="off" style="max-width:320px"></label>
  <div class="grid3">${modes.map((mode) => html`<section class="panel">
  <div class="panel-h"><h2>${mode.name}</h2></div>
  <table class="bld"><tbody>${ref.maps.filter((x) => x.mode_id === mode.id).map((m) => html`<tr><td><label class="hero-face"><input type="checkbox" name="m_${m.id}" value="1"${picked.has(m.id) ? raw(" checked") : ""}><span class="thumb">${mapImage(ref, m.id)}</span>${m.name}</label></td></tr>`)}</tbody></table>
</section>`)}</div>
  ${formActions(id ? "Save group" : "Create group", "/reference/maps#groups")}
</form>
${id ? html`<form method="post" action="/reference/maps/groups/${id}/archive"><button class="btn sm">Archive this group</button>
  <span class="small muted">Hides it from pickers. Cues already scoped to it keep working.</span></form>` : ""}`;
  return page(ctx, { title: `${id ? "Edit" : "New"} map group · Reference`, heading: id ? "Edit map group" : "New map group", eyebrow: `${ctx.game?.name ?? ""} · reference`, body, status });
}

export async function show(ctx) {
  const ref = await ctx.ref();
  const id = groupId(ctx);
  if (!id) return form(ctx, ref, {});
  const g = await getMapGroup(ctx.db, ctx.game.id, id);
  if (!g) throw new HttpError(404, "No such group");
  return form(ctx, ref, { id, name: g.name, picked: new Set(g.maps) });
}

export async function save(ctx) {
  const ref = await ctx.ref();
  const id = groupId(ctx);
  if (id && !(await getMapGroup(ctx.db, ctx.game.id, id))) throw new HttpError(404, "No such group");
  const f = await readForm(ctx.request);
  const name = (f.get("name") ?? "").trim();
  const mapIds = ref.maps.filter((m) => f.get(`m_${m.id}`)).map((m) => m.id);
  const errors = [];
  if (!name) errors.push("Name the group.");
  else if (name.length > MAP_GROUP_NAME_MAX) errors.push(`Keep the name under ${MAP_GROUP_NAME_MAX} characters.`);
  else if (await mapGroupNameTaken(ctx.db, ctx.game.id, name, id ?? "")) errors.push(`A group called ${name} already exists.`);
  if (!mapIds.length) errors.push("Tick at least one map.");
  if (errors.length) return form(ctx, ref, { id, name, picked: new Set(mapIds), errors, status: 400 });
  await saveMapGroup(ctx.db, { gameId: ctx.game.id, id, name, mapIds });
  return redirect("/reference/maps?saved=group#groups");
}

export async function archive(ctx) {
  const id = groupId(ctx);
  if (!(await getMapGroup(ctx.db, ctx.game.id, id))) throw new HttpError(404, "No such group");
  await archiveMapGroup(ctx.db, id);
  return redirect("/reference/maps?saved=archived#groups");
}
