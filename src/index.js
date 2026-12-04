// Overlearn Worker entry. Routes are added per feature; all SQL goes through
// src/data/ (not yet written) so access rules live in one place.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/healthz") {
      const row = await env.DB.prepare("SELECT 1 AS ok").first();
      return Response.json({ ok: row?.ok === 1 });
    }

    if (url.pathname === "/") {
      return new Response(home(), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    return new Response("Not found", { status: 404 });
  },
};

function home() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Overlearn</title>
</head>
<body>
<h1>Overlearn</h1>
<p>Practice past correct.</p>
</body>
</html>`;
}
