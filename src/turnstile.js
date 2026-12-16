const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET_KEY) {
    return { ok: false, reason: "not_configured" };
  }
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return { ok: false, reason: "missing" };
  }

  const form = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
  });
  if (ip && ip !== "unknown") {
    form.set("remoteip", ip);
  }

  let data;
  try {
    const response = await fetch(SITEVERIFY_URL, { method: "POST", body: form });
    data = await response.json();
  } catch (err) {
    console.error("Turnstile verification request failed", err);
    return { ok: false, reason: "unreachable" };
  }

  if (!data || data.success !== true) {
    return { ok: false, reason: "rejected" };
  }
  if (data.action && data.action !== "guest_upload") {
    return { ok: false, reason: "action_mismatch" };
  }
  return { ok: true };
}
