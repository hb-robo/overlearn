export function htmlResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(String(body), {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "content-security-policy": "default-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; font-src https://fonts.gstatic.com; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...headers,
    },
  });
}

// 303 so a POST that redirects is followed by a GET (post/redirect/get).
export function redirect(location, headers = {}) {
  return new Response(null, { status: 303, headers: { location, ...headers } });
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Form fields as a plain object of strings; getAll keeps repeated fields
// (hero rows) in order.
export async function readForm(request) {
  const fd = await request.formData();
  return {
    get: (k) => {
      const v = fd.get(k);
      return typeof v === "string" ? v.trim() : "";
    },
    getAll: (k) => fd.getAll(k).map((v) => (typeof v === "string" ? v.trim() : "")),
    has: (k) => fd.has(k),
    keys: () => [...new Set(fd.keys())],
  };
}

// CSRF guard for state-changing requests. The session cookie is SameSite=Lax,
// which already keeps it off cross-site POSTs; this also rejects a POST whose
// Origin (or Sec-Fetch-Site) says it came from another site.
export function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(request.url).origin;
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  return false;
}
