// Overlearn Worker entry: a small router over server-rendered pages. SQL
// lives in src/data/, pages in src/pages/.
//
// Access:
// - "user": any signed-in account, and only ever its own rows (every load
//   by id filters on user_id; someone else's id is a 404).
// - "admin": users.is_admin, for game-wide data such as the patch list.
// - "public": home, methods, reference pages, and /profile, which signed
//   out shows a made-up example player (src/pages/example.js). Nobody's
//   games, goals, cues or check-ins are shown signed out.

import { serveAsset } from "./assets.js";
import { syncCatalog } from "./data/ow/overfast/sync-catalog.ts";
import { syncHeroStats } from "./data/ow/overfast/sync-hero-stats.ts";
import { syncHeroKits } from "./data/ow/overfast/sync-hero-kits.ts";
import { syncOverwatchPatches } from "./data/ow/blizzard/sync-patches.ts";
import { currentGame } from "./data/games.js";
import { loadRef } from "./data/ow/ref.js";
import { syncOverwatchPlayer } from "./data/ow/overfast/sync-player.ts";
import { needsRefresh, shownGameAccount } from "./data/social/game-accounts.js";
import { unreadCount } from "./data/social/notifications.js";
import { loadSettings, SETTING_DEFAULTS } from "./data/social/user-settings.js";
import { currentUser } from "./lib/auth.js";
import { html } from "./lib/html.js";
import { HttpError, redirect, sameOrigin } from "./lib/http.js";
import * as about from "./pages/about.js";
import * as admin from "./pages/admin.js";
import * as checkins from "./pages/checkins.js";
import * as coach from "./pages/coach.js";
import * as cues from "./pages/cues.js";
import * as devlog from "./pages/devlog.js";
import { exampleMedia } from "./pages/example.js";
import * as facts from "./pages/facts.js";
import * as games from "./pages/games.js";
import * as goals from "./pages/goals.js";
import * as heroGroups from "./pages/hero-groups.js";
import { page } from "./pages/layout.js";
import * as linkLogin from "./pages/link-login.js";
import * as log from "./pages/log.js";
import * as login from "./pages/login.js";
import * as mapGroups from "./pages/map-groups.js";
import * as notifications from "./pages/notifications.js";
import * as passwordLogin from "./pages/password-login.js";
import * as patches from "./pages/patches.js";
import * as plan from "./pages/plan.js";
import * as players from "./pages/players.js";
import * as profile from "./pages/profile.js";
import * as reference from "./pages/reference.js";
import * as review from "./pages/review.js";
import * as settings from "./pages/settings.js";
import * as sources from "./pages/sources.js";
import * as start from "./pages/start.js";
import * as suggest from "./pages/suggest.js";
import * as welcome from "./pages/welcome.js";

const ID = "([0-9A-Z]{26})";
const FACT = "([a-z-]{3,20})";
// [method, path pattern, handler, access]: "public", "user" or "admin".
const ROUTES = [
  ["GET", "/", about.home, "public"],
  ["GET", "/methods", about.methods, "public"],
  ["GET", "/reference", () => redirect("/reference/facts"), "public"],
  ["GET", "/reference/heroes", reference.heroes, "public"],
  ["GET", "/reference/maps", reference.maps, "public"],
  ["GET", "/reference/modes", reference.modes, "public"],
  ["GET", "/reference/patches", patches.list, "public"],
  ["GET", "/reference/patches/new", patches.form, "admin"],
  ["POST", "/reference/patches", patches.save, "admin"],
  ["GET", `/reference/patches/${ID}/edit`, patches.form, "admin"],
  ["POST", `/reference/patches/${ID}/edit`, patches.save, "admin"],
  ["POST", "/reference/patches/check", patches.check, "admin"],
  ["POST", `/reference/patches/${ID}/confirm`, patches.confirm, "admin"],
  ["POST", `/reference/patches/${ID}/delete`, patches.remove, "admin"],
  ["GET", "/reference/facts", facts.index, "public"],
  ["POST", "/reference/facts/sync", facts.sync, "admin"],
  ["GET", "/reference/facts/(heroes|maps|modes)(?:/edit)?", (ctx) => redirect(ctx.url.pathname.replace("/facts", "")), "public"],
  ["GET", "/reference/facts/formats", () => redirect("/reference/modes"), "public"],
  ["GET", "/reference/facts/formats/edit", () => redirect("/reference/modes/edit"), "admin"],
  ["GET", `/reference/facts/${FACT}`, facts.view, "public"],
  ["GET", `/reference/facts/${FACT}/edit`, facts.editShow, "admin"],
  ["POST", `/reference/facts/${FACT}/edit`, facts.editSave, "admin"],
  ["GET", "/reference/heroes/edit", facts.editorShow("heroes"), "admin"],
  ["POST", "/reference/heroes/edit", facts.editorSave("heroes"), "admin"],
  ["GET", "/reference/maps/edit", facts.editorShow("maps"), "admin"],
  ["POST", "/reference/maps/edit", facts.editorSave("maps"), "admin"],
  ["GET", "/reference/modes/edit", facts.editorShow("modes"), "admin"],
  ["POST", "/reference/modes/edit", facts.editorSave("modes"), "admin"],
  ["GET", "/reference/heroes/groups/new", heroGroups.show, "admin"],
  ["POST", "/reference/heroes/groups/new", heroGroups.save, "admin"],
  ["GET", `/reference/heroes/groups/${ID}/edit`, heroGroups.show, "admin"],
  ["POST", `/reference/heroes/groups/${ID}/edit`, heroGroups.save, "admin"],
  ["POST", `/reference/heroes/groups/${ID}/archive`, heroGroups.archive, "admin"],
  ["GET", "/reference/maps/groups/new", mapGroups.show, "admin"],
  ["POST", "/reference/maps/groups/new", mapGroups.save, "admin"],
  ["GET", `/reference/maps/groups/${ID}/edit`, mapGroups.show, "admin"],
  ["POST", `/reference/maps/groups/${ID}/edit`, mapGroups.save, "admin"],
  ["POST", `/reference/maps/groups/${ID}/archive`, mapGroups.archive, "admin"],
  ["GET", "/devlog", devlog.list, "public"],
  ["GET", "/devlog/feed.xml", devlog.feed, "public"],
  ["GET", `/devlog/${ID}`, devlog.show, "public"],
  ["GET", "/admin/devlog", devlog.manage, "admin"],
  ["POST", "/admin/devlog", devlog.save, "admin"],
  ["GET", `/admin/devlog/${ID}/edit`, devlog.manage, "admin"],
  ["POST", `/admin/devlog/${ID}`, devlog.save, "admin"],
  ["POST", `/admin/devlog/${ID}/delete`, devlog.remove, "admin"],
  ["GET", "/admin/users", admin.users, "admin"],
  ["GET", "/admin/badges", admin.toUsers, "admin"],
  ["POST", "/admin/users/badge", admin.grant, "admin"],
  ["POST", "/admin/users/coach", admin.setCoach, "admin"],
  ["POST", "/admin/users/delete", admin.remove, "admin"],
  ["POST", "/admin/users/revoke", admin.revoke, "admin"],
  ["GET", "/coach", coach.students, "user"],
  ["POST", "/coach/invites", coach.newInvite, "user"],
  ["POST", `/coach/invites/${ID}/cancel`, coach.cancel, "user"],
  ["GET", `/coach/assign/${ID}`, coach.assignForm, "user"],
  ["POST", `/coach/assign/${ID}/pick`, coach.assignPick, "user"],
  ["POST", `/coach/assign/${ID}/(?:goal|cue)`, coach.assignNew, "user"],
  ["POST", `/coaching/${ID}/end`, coach.end, "user"],
  ["POST", `/settings/coaching/${ID}`, settings.saveSharing, "user"],
  ["POST", "/settings/coach-profile", settings.saveCoach, "user"],
  ["GET", coach.JOIN_PATH, coach.join, "public"],
  ["POST", coach.JOIN_PATH, coach.accept, "user"],
  ["GET", "/login", login.form, "public"],
  ["POST", "/login", login.submit, "public"],
  ["GET", "/login/code", login.codeForm, "public"],
  ["POST", "/login/code", login.codeSubmit, "public"],
  ["GET", "/login/verify", login.linkForm, "public"],
  ["POST", "/login/verify", login.linkSubmit, "public"],
  ["GET", "/signup", passwordLogin.signupForm, "public"],
  ["POST", "/signup", passwordLogin.signupSubmit, "public"],
  ["GET", "/login/handle", passwordLogin.loginForm, "public"],
  ["POST", "/login/handle", passwordLogin.loginSubmit, "public"],
  ["POST", "/settings/password", settings.savePassword, "user"],
  ["POST", "/settings/password/add", linkLogin.addPassword, "user"],
  ["POST", "/settings/email", linkLogin.sendEmailCode, "user"],
  ["GET", "/settings/email/code", linkLogin.codeForm, "user"],
  ["POST", "/settings/email/code", linkLogin.codeSubmit, "user"],
  ["GET", "/welcome", welcome.form, "user"],
  ["POST", "/welcome", welcome.save, "user"],
  ["GET", "/start", start.form, "user"],
  ["POST", "/start", start.save, "user"],
  ["POST", "/start/skip", start.skip, "user"],
  ["GET", "/start/done", start.done, "user"],
  ["POST", "/logout", login.logout, "public"],
  ["GET", "/log", log.show, "user"],
  ["GET", "/log/carried", log.carriedFor, "user"],
  ["POST", "/log", log.save, "user"],
  ["POST", "/log/cues", log.cueRows, "user"],
  ["POST", "/log/parts", log.partsRows, "user"],
  ["GET", "/profile", profile.gamesTab, "public"],
  ["GET", "/profile/goals", profile.goalsTab, "public"],
  ["GET", "/profile/cues", profile.cuesTab, "public"],
  ["GET", "/profile/progress", profile.progressTab, "public"],
  ["GET", "/plan", plan.show, "user"],
  ["POST", "/plan/move", plan.move, "user"],
  ["POST", "/plan/focus", plan.focus, "user"],
  ["POST", "/plan/cue", plan.cueAction, "user"],
  ["POST", "/plan/goal", plan.goalAction, "user"],
  ["GET", `/coach/plan/${ID}`, plan.show, "user"],
  ["POST", `/coach/plan/${ID}/move`, plan.move, "user"],
  ["POST", `/coach/plan/${ID}/focus`, plan.focus, "user"],
  ["GET", "/profile/coaching", profile.coachingPage, "public"],
  ["GET", "/profile/checkins", profile.checkinsTab, "user"],
  ["GET", "/players", players.search, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})", players.homeTab, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})/games", players.gamesTab, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})/goals", players.goalsTab, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})/cues", players.cuesTab, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})/progress", players.progressTab, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})/coaching", players.coachingTab, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})/checkins", players.checkinsTab, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})/followers", players.followersList, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})/following", players.followingList, "user"],
  ["POST", "/u/([A-Za-z0-9_]{3,20})/follow", players.followPlayer, "user"],
  ["POST", "/u/([A-Za-z0-9_]{3,20})/unfollow", players.unfollowPlayer, "user"],
  ["GET", "/u/([A-Za-z0-9_]{3,20})/suggest", suggest.form, "user"],
  ["POST", "/u/([A-Za-z0-9_]{3,20})/suggest/pick", suggest.sendPick, "user"],
  ["POST", "/u/([A-Za-z0-9_]{3,20})/suggest/(?:goal|cue)", suggest.send, "user"],
  ["POST", `/suggestions/${ID}/accept`, suggest.accept, "user"],
  ["POST", `/suggestions/${ID}/dismiss`, suggest.dismiss, "user"],
  ["POST", `/suggestions/${ID}/mute`, suggest.mute, "user"],
  ["POST", "/settings/suggestions", suggest.saveSettings, "user"],
  ["GET", "/settings", settings.show, "user"],
  ["GET", "/settings/log", settings.showLog, "user"],
  ["GET", "/settings/privacy", settings.showPrivacy, "user"],
  ["GET", "/settings/coaching", settings.showCoaching, "user"],
  ["POST", "/settings/profile", settings.saveProfile, "user"],
  ["POST", "/settings/visibility", settings.saveVisibility, "user"],
  ["POST", "/settings/tracking", settings.saveTracking, "user"],
  ["POST", "/settings/queue-break", settings.saveQueueBreak, "user"],
  ["GET", "/notifications", notifications.list, "user"],
  ["POST", "/settings/notifications", notifications.saveEmail, "user"],
  ["GET", "/settings/export", settings.exportData, "user"],
  ["POST", "/settings/delete", settings.deleteSelf, "user"],
  ["POST", "/settings/accounts", settings.addAccount, "user"],
  ["POST", `/settings/accounts/${ID}/show`, settings.showHandle, "user"],
  ["POST", `/settings/accounts/${ID}/platform`, settings.platformHandle, "user"],
  ["POST", `/settings/accounts/${ID}/remove`, settings.removeHandle, "user"],
  ["POST", `/settings/accounts/${ID}/refresh`, settings.refreshHandle, "user"],
  ["POST", `/settings/accounts/${ID}/pick`, settings.pickHandle, "user"],
  ["POST", "/settings/private-notice/dismiss", settings.dismissPrivateNotice, "user"],
  ["GET", `/media/accounts/${ID}/(?:avatar|namecard|candidate/\\d{1,2}|role/open)`, settings.media, "user"],
  ["GET", "/media/example/(?:avatar|namecard)", exampleMedia, "public"],
  ["GET", "/media/ranks/[a-z]{3,12}", reference.rankEmblem, "public"],
  ["GET", "/media/divisions/[1-9]", reference.divisionBadge, "public"],
  ["GET", "/media/(heroes|maps|modes|roles)/[a-z0-9-]{1,40}", reference.image, "public"],
  ["GET", "/games", profile.gamesPage, "public"],
  ["GET", `/games/${ID}`, games.show, "user"],
  ["GET", `/games/${ID}/edit`, log.editForm, "user"],
  ["POST", `/games/${ID}/edit`, log.editSave, "user"],
  ["GET", `/games/${ID}/review`, review.form, "user"],
  ["POST", `/games/${ID}/review`, review.save, "user"],
  ["POST", `/games/${ID}/delete`, games.remove, "user"],
  ["GET", "/goals", profile.goalsPage, "public"],
  ["GET", "/goals/new", goals.form, "user"],
  ["GET", "/goals/library", goals.library, "user"],
  ["POST", "/goals/library", goals.addFromLibrary, "user"],
  ["POST", "/goals/new", goals.save, "user"],
  ["GET", `/goals/${ID}`, goals.show, "user"],
  ["GET", `/goals/${ID}/edit`, goals.form, "user"],
  ["POST", `/goals/${ID}/edit`, goals.save, "user"],
  ["POST", `/goals/${ID}/done`, goals.done, "user"],
  ["POST", `/goals/${ID}/library`, goals.toLibrary, "user"],
  ["POST", `/goals/${ID}/plan`, goals.toPlan, "user"],
  ["GET", "/sources", sources.list, "user"],
  ["GET", "/sources/new", sources.form, "user"],
  ["POST", "/sources/new", sources.save, "user"],
  ["GET", `/sources/${ID}`, sources.show, "user"],
  ["GET", `/sources/${ID}/edit`, sources.form, "user"],
  ["POST", `/sources/${ID}/edit`, sources.save, "user"],
  ["GET", `/sources/${ID}/preview`, sources.preview, "user"],
  ["POST", `/sources/${ID}/note`, sources.note, "user"],
  ["POST", `/sources/${ID}/note/delete`, sources.noteDelete, "user"],
  ["POST", `/sources/${ID}/link`, sources.link, "user"],
  ["POST", `/sources/${ID}/adopt`, sources.adopt, "user"],
  ["POST", `/sources/${ID}/delete`, sources.remove, "user"],
  ["GET", "/cues", profile.cuesPage, "public"],
  ["GET", "/cues/new", cues.form, "user"],
  ["POST", "/cues/new", cues.save, "user"],
  ["GET", `/cues/${ID}`, cues.show, "user"],
  ["GET", `/cues/${ID}/edit`, cues.form, "user"],
  ["POST", `/cues/${ID}/edit`, cues.save, "user"],
  ["GET", `/checkins/${ID}/edit`, checkins.form, "user"],
  ["POST", `/checkins/${ID}/edit`, checkins.save, "user"],
  ["POST", `/checkins/${ID}/delete`, checkins.remove, "user"],
// eslint-disable-next-line security/detect-non-literal-regexp -- route patterns are literals in this file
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

// A real page for a missing path, so nobody lands on bare text with no way back.
function notFound(url) {
  const body = html`<section class="notfound"><p class="lead">That page doesn't exist, or it moved.</p><p><a class="btn" href="/">Back to Overlearn</a></p></section>`;
  return page({ url, signedIn: false }, { title: "Not found", heading: "Page not found", body, status: 404, bare: true });
}

export default {
  // Cron (wrangler.toml [triggers]): read the patch notes for new patches
  // and replay wipes.
  async scheduled(event, env, exec) {
    exec.waitUntil(
      syncOverwatchPatches(env).then(
        (report) => console.log(JSON.stringify({ patchSync: report })),
        (e) => console.error("patch sync failed", e),
      ),
    );
    exec.waitUntil(
      syncCatalog(env).then(
        (report) => console.log(JSON.stringify({ catalogSync: report })),
        (e) => console.error("catalog sync failed", e),
      ),
    );
    exec.waitUntil(
      syncHeroKits(env).then(
        (report) => console.log(JSON.stringify({ kitSync: report })),
        (e) => console.error("kit sync failed", e),
      ),
    );
    exec.waitUntil(
      syncHeroStats(env).then(
        (report) => console.log(JSON.stringify({ heroStatsSync: report })),
        (e) => console.error("hero stats sync failed", e),
      ),
    );
  },

  async fetch(request, env, exec) {
    const url = new URL(request.url);

    if (url.pathname === "/healthz") {
      const row = await env.DB.prepare("SELECT 1 AS ok").first();
      return Response.json({ ok: row?.ok === 1 });
    }
    // Previews need crawlers to reach every page (a noindex tag only works
    // if the page can be fetched), so prod allows all. Staging is closed.
    if (url.pathname === "/robots.txt") {
      const closed = env.APP_ORIGIN?.includes("staging");
      return new Response(`User-agent: *\n${closed ? "Disallow: /" : "Allow: /"}\n`, { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    const asset = serveAsset(url.pathname, url);
    if (asset) return asset;

    const { route, params, pathMatched } = match(request.method, url.pathname.replace(/\/+$/, "") || "/");
    if (!route) return pathMatched ? new Response("Method not allowed", { status: 405 }) : notFound(url);
    if (request.method === "POST" && !sameOrigin(request)) return new Response("Cross-site form posts are refused.", { status: 403 });

    const signed = await currentUser(request, env);
    const ctx = { request, env, url, params, db: env.DB, signedIn: !!signed, user: signed, waitUntil: exec?.waitUntil?.bind(exec) };
    // Settings and one-time flags of the signed-in user (defaults when signed out).
    Object.assign(ctx, signed ? await loadSettings(env.DB, signed.id) : { settings: { ...SETTING_DEFAULTS }, flags: {} });

    try {
      if (route.access !== "public" && !signed) {
        if (request.method !== "GET") return new Response("Log in first.", { status: 401 });
        return redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
      }
      if (route.access === "admin" && !signed.is_admin) return notFound(url);
      // A new account finishes sign-up (picks a handle) before anything else.
      if (signed && !signed.setup_at && route.access !== "public" && !url.pathname.startsWith("/welcome")) {
        if (request.method !== "GET") return new Response("Finish signing up first.", { status: 403 });
        return redirect(`/welcome?next=${encodeURIComponent(url.pathname + url.search)}`);
      }
      // Public pages (home, methods, reference) get the game too when one is
      // seeded; everything else requires it.
      ctx.game = await currentGame(env.DB, env.GAME_SLUG);
      if (!ctx.game && (route.access !== "public" || url.pathname.startsWith("/reference") || url.pathname.startsWith("/profile") || ["/games", "/goals", "/cues"].includes(url.pathname) || url.pathname.startsWith("/sources"))) {
        throw new HttpError(503, "No game is seeded. Run the migrations.");
      }
      if (ctx.game) {
        let ref;
        ctx.ref = () => (ref ??= loadRef(env.DB, ctx.game.id, signed?.id ?? null));
        // The header's account chip shows the player's shown BattleTag and
        // icon; a failed lookup only costs the picture.
        if (signed && request.method === "GET") ctx.me = await shownGameAccount(env.DB, signed.id, ctx.game.id).catch(() => null);
        // A private profile is checked again every 15 minutes while the
        // player browses, so the warnings clear once it's public.
        if (ctx.me?.fetch_status === "private" && ctx.waitUntil && needsRefresh(ctx.me)) {
          ctx.waitUntil(syncOverwatchPlayer(env, ctx.me, ctx.game.id));
        }
        // The header shows a count when something is waiting.
        if (signed && request.method === "GET") ctx.unread = await unreadCount(env.DB, signed.id).catch(() => 0);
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
