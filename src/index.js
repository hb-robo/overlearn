// Overlearn Worker entry: a small router over server-rendered pages. SQL
// lives in src/data/, pages in src/pages/.
//
// Access (single owner, no user system yet):
// - Signed in (OWNER_PASSWORD_HASH login): everything.
// - Signed out: home, methods, reference pages, and /profile, which then
//   shows a made-up example player (src/pages/example.js). The owner's own
//   games, goals, cues and check-ins are never shown signed out.
import { GAMES } from "./games/index.js";
import { currentUser } from "./lib/auth.js";
import { html } from "./lib/html.js";
import { HttpError, redirect, sameOrigin } from "./lib/http.js";
import { currentGame, loadRef } from "./data/ref.js";
import { page } from "./pages/layout.js";
import * as checkins from "./pages/checkins.js";
import * as cues from "./pages/cues.js";
import * as games from "./pages/games.js";
import * as goals from "./pages/goals.js";
import * as log from "./pages/log.js";
import * as login from "./pages/login.js";
import * as about from "./pages/about.js";
import * as reference from "./pages/reference.js";
import * as review from "./pages/review.js";
import * as profile from "./pages/profile.js";
import * as settings from "./pages/settings.js";
import * as patches from "./pages/patches.js";
import { serveAsset } from "./assets.js";
import { watchPatches } from "./data/patch-watch.js";

const ID = "([0-9A-Z]{26})";
// [method, path pattern, handler, access]: "public" = no login needed,
// "owner" = login.
const ROUTES = [
  ["GET", "/", about.home, "public"],
  ["GET", "/methods", about.methods, "public"],
  ["GET", "/reference", () => redirect("/reference/heroes"), "public"],
  ["GET", "/reference/heroes", reference.heroes, "public"],
  ["GET", "/reference/maps", reference.maps, "public"],
  ["GET", "/reference/modes", reference.modes, "public"],
  ["GET", "/reference/patches", patches.list, "public"],
  ["POST", "/reference/patches", patches.save, "owner"],
  ["GET", `/reference/patches/${ID}/edit`, patches.list, "owner"],
  ["POST", `/reference/patches/${ID}/edit`, patches.save, "owner"],
  ["POST", `/reference/patches/${ID}/confirm`, patches.confirm, "owner"],
  ["POST", `/reference/patches/${ID}/delete`, patches.remove, "owner"],
  ["GET", "/login", login.form, "public"],
  ["POST", "/login", login.submit, "public"],
  ["POST", "/logout", login.logout, "public"],
  ["GET", "/log", log.show, "owner"],
  ["POST", "/log", log.save, "owner"],
  ["GET", "/profile", profile.gamesTab, "public"],
  ["GET", "/profile/goals", profile.goalsTab, "public"],
  ["GET", "/profile/cues", profile.cuesTab, "public"],
  ["GET", "/profile/checkins", profile.checkinsTab, "owner"],
  ["GET", "/settings", settings.show, "owner"],
  ["POST", "/settings/profile", settings.saveProfile, "owner"],
  ["POST", "/settings/tracking", settings.saveTracking, "owner"],
  ["POST", "/settings/accounts", settings.addHandle, "owner"],
  ["POST", `/settings/accounts/${ID}/show`, settings.showHandle, "owner"],
  ["POST", `/settings/accounts/${ID}/remove`, settings.removeHandle, "owner"],
  ["POST", `/settings/accounts/${ID}/refresh`, settings.refreshHandle, "owner"],
  ["POST", `/settings/accounts/${ID}/pick`, settings.pickHandle, "owner"],
  ["GET", `/media/accounts/${ID}/(?:avatar|namecard|candidate/\\d{1,2}|rank/(?:tank|damage|support|open)|role/open)`, settings.media, "owner"],
  ["GET", "/media/(heroes|maps|modes|roles)/[a-z0-9-]{1,40}", reference.image, "public"],
  ["GET", "/games", profile.legacy("games"), "public"],
  ["GET", `/games/${ID}`, games.show, "owner"],
  ["GET", `/games/${ID}/edit`, log.editForm, "owner"],
  ["POST", `/games/${ID}/edit`, log.editSave, "owner"],
  ["GET", `/games/${ID}/review`, review.form, "owner"],
  ["POST", `/games/${ID}/review`, review.save, "owner"],
  ["POST", `/games/${ID}/delete`, games.remove, "owner"],
  ["GET", "/goals", profile.legacy("goals"), "public"],
  ["GET", "/goals/new", goals.form, "owner"],
  ["POST", "/goals/new", goals.save, "owner"],
  ["GET", `/goals/${ID}`, goals.show, "owner"],
  ["GET", `/goals/${ID}/edit`, goals.form, "owner"],
  ["POST", `/goals/${ID}/edit`, goals.save, "owner"],
  ["GET", "/cues", profile.legacy("cues"), "public"],
  ["GET", "/cues/new", cues.form, "owner"],
  ["POST", "/cues/new", cues.save, "owner"],
  ["GET", `/cues/${ID}`, cues.show, "owner"],
  ["GET", `/cues/${ID}/edit`, cues.form, "owner"],
  ["POST", `/cues/${ID}/edit`, cues.save, "owner"],
  ["GET", "/checkins", profile.legacy("checkins"), "owner"],
  ["GET", "/checkins/new", checkins.form, "owner"],
  ["POST", "/checkins/new", checkins.save, "owner"],
  ["GET", `/checkins/${ID}/edit`, checkins.form, "owner"],
  ["POST", `/checkins/${ID}/edit`, checkins.save, "owner"],
  ["POST", `/checkins/${ID}/delete`, checkins.remove, "owner"],
].map(([method, path, handler, access]) => ({ method, re: new RegExp(`^${path}$`), handler, access }));

function match(method, pathname) {
  let pathMatched = false;
  for (const r of ROUTES) {
    const m = r.re.exec(pathname);
    if (!m) continue;
    pathMatched = true;
    if (r.method === method) return { route: r, params: { id: m[1] } };
  }
  return { pathMatched };
}

export default {
  // Cron (wrangler.toml [triggers]): read the patch notes for new patches
  // and replay wipes.
  async scheduled(event, env, exec) {
    exec.waitUntil(
      watchPatches(env).then(
        (report) => console.log(JSON.stringify({ patchWatch: report })),
        (e) => console.error("patch watch failed", e),
      ),
    );
  },

  async fetch(request, env, exec) {
    const url = new URL(request.url);

    if (url.pathname === "/healthz") {
      const row = await env.DB.prepare("SELECT 1 AS ok").first();
      return Response.json({ ok: row?.ok === 1 });
    }
    const asset = serveAsset(url.pathname, url);
    if (asset) return asset;
    if (url.pathname === "/games/new") return redirect("/log");

    const { route, params, pathMatched } = match(request.method, url.pathname.replace(/\/+$/, "") || "/");
    if (!route) return new Response(pathMatched ? "Method not allowed" : "Not found", { status: pathMatched ? 405 : 404 });
    if (request.method === "POST" && !sameOrigin(request)) return new Response("Cross-site form posts are refused.", { status: 403 });

    const signed = await currentUser(request, env);
    const ctx = { request, env, url, params, db: env.DB, signedIn: !!signed, user: signed, waitUntil: exec?.waitUntil?.bind(exec) };

    try {
      if (route.access !== "public" && !signed) {
        if (request.method !== "GET") return new Response("Log in first.", { status: 401 });
        return redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
      }
      // Public pages (home, methods, reference) get the game too when one is
      // seeded; everything else requires it.
      ctx.game = await currentGame(env.DB, env.GAME_SLUG);
      if (!ctx.game && (route.access !== "public" || url.pathname.startsWith("/reference") || url.pathname.startsWith("/profile"))) {
        throw new HttpError(503, "No game is seeded. Run the migrations.");
      }
      if (ctx.game) {
        ctx.gameModule = GAMES[ctx.game.slug];
        let ref;
        ctx.ref = () => (ref ??= loadRef(env.DB, ctx.game.id, ctx.gameModule));
      }
      return await route.handler(ctx);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      const message = status === 500 ? "Something broke. The error is in the Worker logs." : e.message;
      ctx.user ??= { display_name: "" };
      return page(ctx, { title: "Error", status, body: html`<div class="card empty">${message}</div>` });
    }
  },
};
