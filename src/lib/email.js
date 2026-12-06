// The one place mail leaves the app: Cloudflare Email Service through the
// `send_email` binding EMAIL (wrangler.toml). The sender is EMAIL_FROM
// ("Overlearn <login@overlearn.hayden.cool>"); its domain must be onboarded
// to Email Service in the Cloudflare dashboard before sends succeed.
//
// With no binding (local dev), DEV_EMAIL_LOG="1" prints the message to the
// Worker log instead; otherwise sending fails loudly.
export class EmailError extends Error {}

function fromAddress(env) {
  const raw = String(env.EMAIL_FROM ?? "").trim();
  const m = /^(.*)<([^>]+)>$/.exec(raw);
  if (m) return { name: m[1].trim().replace(/^"|"$/g, "") || "Overlearn", email: m[2].trim() };
  return raw ? { name: "Overlearn", email: raw } : null;
}

export async function sendEmail(env, { to, subject, text, html }) {
  const from = fromAddress(env);
  if (!env.EMAIL) {
    if (env.DEV_EMAIL_LOG === "1") {
      console.log(`[email to ${to}] ${subject}\n${text}`);
      return { messageId: "dev-log" };
    }
    throw new EmailError("Email isn't set up on this server yet.");
  }
  if (!from) throw new EmailError("Email isn't set up on this server yet (EMAIL_FROM is missing).");
  try {
    return await env.EMAIL.send({ from, to, subject, text, html });
  } catch (e) {
    console.error("email send failed", e?.code ?? "", e?.message ?? e);
    throw new EmailError(e?.code === "E_RATE_LIMIT_EXCEEDED" || e?.code === "E_DAILY_LIMIT_EXCEEDED" ? "We're sending too much email right now. Try again in a few minutes." : "The email didn't send. Try again in a minute.");
  }
}

// Cloudflare Turnstile, checked server side. No TURNSTILE_SECRET (local dev,
// tests) = no check.
export async function turnstileOk(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const res = await (env.FETCH ?? fetch)("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body, signal: AbortSignal.timeout(8000) });
    return (await res.json()).success === true;
  } catch {
    return false;
  }
}
