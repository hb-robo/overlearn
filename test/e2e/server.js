// Serves the Worker over real HTTP, on in-memory SQLite, so a browser can drive
// the pages. Same D1 shim as the unit tests; nothing here touches Cloudflare.
import { createServer } from "node:http";
import worker from "../../src/index.js";
import { startSession } from "../../src/lib/auth.js";
import { d1, migratedDb, onboard } from "../helpers/d1.js";

export const USER = "01JZERO0000000000000000000";

export async function startApp() {
  const db = migratedDb();
  db.prepare("INSERT INTO users (id, email, display_name, username, tz, setup_at) VALUES (?, 'zero@example.com', 'Zero', 'zero', 'UTC', '2026-01-01T00:00:00Z')").run(USER);
  onboard(db, USER);
  const env = { DB: d1(db) };
  // The session cookie is __Host- prefixed (Secure), which a browser won't send
  // over plain http, so the server signs the test user in on every request.
  let cookie = "";
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const url = `http://${req.headers.host}${req.url}`;
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const headers = { ...req.headers };
    headers.cookie = cookie;
    if (hasBody) headers.origin = `http://${req.headers.host}`;
    const out = await worker.fetch(new Request(url, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined, redirect: "manual" }), env, { waitUntil() {} });
    res.writeHead(out.status, Object.fromEntries([...out.headers].filter(([k]) => k !== "set-cookie")), undefined);
    const cookies = out.headers.getSetCookie?.() ?? [];
    if (cookies.length) res.setHeader("set-cookie", cookies);
    res.end(Buffer.from(await out.arrayBuffer()));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  cookie = (await startSession(env, USER)).split(";")[0];
  return { db, env, origin: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) };
}
