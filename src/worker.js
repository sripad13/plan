// Stash Ideas: Cloudflare Worker
// Serves the landing page and planner from ./public, and the account and data API from D1.

const DAY = 86400000;
const SESSION_DAYS = 30;
const COOKIE = "__Host-sid";
const COLLECTIONS = new Set(["posts", "clients", "routine", "ticks", "status", "work"]);
const APP_ROUTE = /^\/(?!api\/|auth\/)[^.]*$/; // any extensionless path that isn't API or auth
const MAX_DOC = 128 * 1024;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith("/api/")) return await api(req, env, url);
      if (url.pathname === "/auth/google") return await googleStart(req, env, url);
      if (url.pathname === "/auth/google/callback") return await googleCallback(req, env, url);
      return await page(req, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  },
};

/* ---------------- pages ---------------- */

async function page(req, env, url) {
  if (url.pathname === "/") return html(await env.ASSETS.fetch(new Request(new URL("/index.html", url), req)));
  const asset = await env.ASSETS.fetch(req);
  if (asset.status !== 404) return url.pathname.endsWith(".html") ? html(asset) : asset;
  if (APP_ROUTE.test(url.pathname)) return html(await env.ASSETS.fetch(new Request(new URL("/app.html", url), req)));
  return asset;
}

function html(res) {
  const r = new Response(res.body, res);
  r.headers.set("X-Content-Type-Options", "nosniff");
  r.headers.set("X-Frame-Options", "DENY");
  r.headers.set("Referrer-Policy", "same-origin");
  r.headers.set("Cache-Control", "no-cache");
  return r;
}

/* ---------------- helpers ---------------- */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
const newId = (p) => p + "_" + randomToken(12);
async function sha256(text) { return b64url(await crypto.subtle.digest("SHA-256", enc.encode(text))); }

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function hashPassword(password, salt) {
  salt = salt || randomToken(16);
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return { hash: b64url(bits), salt };
}

function cookies(req) {
  const out = {};
  for (const part of (req.headers.get("Cookie") || "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1));
  }
  return out;
}
const sessionCookie = (token, maxAge) => `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function body(req) {
  const ct = req.headers.get("Content-Type") || "";
  if (!ct.includes("application/json")) fail(415, "Expected JSON.");
  const text = await req.text();
  if (text.length > MAX_DOC + 4096) fail(413, "That's too large to save.");
  try { return JSON.parse(text || "{}"); } catch { fail(400, "Invalid JSON."); }
}

const cleanEmail = (e) => String(e || "").trim().toLowerCase();
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254;
const cleanName = (n, max = 80) => String(n || "").replace(/\s+/g, " ").trim().slice(0, max);
const safeNext = (n) => (typeof n === "string" && /^\/(?!\/)[^\s]*$/.test(n) ? n : "/overview");

/* ---------------- sessions ---------------- */

async function createSession(env, userId) {
  const token = randomToken(32);
  const now = Date.now();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(token), userId, now + SESSION_DAYS * DAY, now).run();
  return sessionCookie(token, SESSION_DAYS * 86400);
}

async function currentUser(req, env) {
  const token = cookies(req)[COOKIE];
  if (!token) return null;
  const row = await env.DB.prepare(
    "SELECT u.id, u.email, u.name, u.pass_hash IS NOT NULL AS has_password, u.google_sub IS NOT NULL AS has_google, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?"
  ).bind(await sha256(token)).first();
  if (!row || row.expires_at < Date.now()) return null;
  return { id: row.id, email: row.email, name: row.name, hasPassword: !!row.has_password, hasGoogle: !!row.has_google };
}

async function requireUser(req, env) {
  const u = await currentUser(req, env);
  if (!u) fail(401, "Please sign in.");
  return u;
}

async function membership(env, plannerId, userId) {
  return env.DB.prepare("SELECT m.role, p.name, p.owner_id FROM members m JOIN planners p ON p.id = m.planner_id WHERE m.planner_id = ? AND m.user_id = ?")
    .bind(plannerId, userId).first();
}
async function requireMember(env, plannerId, user) {
  const m = await membership(env, plannerId, user.id);
  if (!m) fail(404, "Planner not found.");
  return m;
}
async function requireOwner(env, plannerId, user) {
  const m = await requireMember(env, plannerId, user);
  if (m.role !== "owner") fail(403, "Only the planner's owner can do that.");
  return m;
}

/* ---------------- rate limit ---------------- */

async function checkAttempts(env, key) {
  const row = await env.DB.prepare("SELECT count, window_start FROM login_attempts WHERE key = ?").bind(key).first();
  if (row && Date.now() - row.window_start < 15 * 60000 && row.count >= 10) fail(429, "Too many attempts. Wait 15 minutes and try again.");
}
async function noteFailure(env, key) {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO login_attempts (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET count = CASE WHEN ?2 - window_start > 900000 THEN 1 ELSE count + 1 END,
                                    window_start = CASE WHEN ?2 - window_start > 900000 THEN ?2 ELSE window_start END`
  ).bind(key, now).run();
}
const clearAttempts = (env, key) => env.DB.prepare("DELETE FROM login_attempts WHERE key = ?").bind(key).run();

/* ---------------- accounts ---------------- */

async function createUser(env, { email, name, password, googleSub }) {
  const id = newId("u");
  const pw = password ? await hashPassword(password) : null;
  const now = Date.now();
  await env.DB.prepare("INSERT INTO users (id, email, name, pass_hash, pass_salt, google_sub, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(id, email, name, pw?.hash ?? null, pw?.salt ?? null, googleSub ?? null, now).run();
  await logSignup(env, { name, email, signed_up: new Date(now).toISOString(), method: googleSub ? "google" : "password" });
  return id;
}

// Copies each new signup to a sheet (see README). Never blocks or fails the signup.
async function logSignup(env, row) {
  if (!env.SIGNUP_WEBHOOK) return;
  try {
    await fetch(env.SIGNUP_WEBHOOK, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(4000),
    });
  } catch (e) {
    console.error("signup log failed", e);
  }
}

async function createPlanner(env, userId, name) {
  const id = newId("p");
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO planners (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)").bind(id, name, userId, now),
    env.DB.prepare("INSERT INTO members (planner_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)").bind(id, userId, now),
  ]);
  return id;
}

async function acceptInvite(env, token, userId) {
  if (!token) return null;
  const row = await env.DB.prepare("SELECT planner_id, expires_at, used_at FROM invites WHERE token_hash = ?").bind(await sha256(token)).first();
  if (!row || row.used_at || row.expires_at < Date.now()) return null;
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("UPDATE invites SET used_by = ?, used_at = ? WHERE token_hash = ? AND used_at IS NULL").bind(userId, now, await sha256(token)),
    env.DB.prepare("INSERT OR IGNORE INTO members (planner_id, user_id, role, created_at) VALUES (?, ?, 'member', ?)").bind(row.planner_id, userId, now),
  ]);
  return row.planner_id;
}

function checkPassword(pw) {
  if (typeof pw !== "string" || pw.length < 8) fail(400, "Use at least 8 characters for your password.");
  if (pw.length > 200) fail(400, "That password is too long.");
}

/* ---------------- API ---------------- */

async function api(req, env, url) {
  const method = req.method;
  if (method !== "GET" && method !== "HEAD") {
    const origin = req.headers.get("Origin");
    if (origin && origin !== url.origin) fail(403, "Blocked a request from another site.");
  }
  const p = url.pathname.replace(/\/+$/, "").split("/").slice(2); // after /api/

  if (method === "GET" && p[0] === "config") return json({ google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) });

  if (method === "POST" && p[0] === "signup") {
    const b = await body(req);
    const email = cleanEmail(b.email), name = cleanName(b.name) || email.split("@")[0];
    if (!validEmail(email)) fail(400, "Enter a valid email address.");
    checkPassword(b.password);
    const exists = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first();
    if (exists) fail(409, "An account with this email already exists. Sign in instead.");
    const userId = await createUser(env, { email, name, password: b.password });
    const invited = await acceptInvite(env, b.invite, userId);
    const plannerId = invited || (await createPlanner(env, userId, cleanName(b.planner) || "My planner"));
    return json({ ok: true, planner: plannerId }, 200, { "Set-Cookie": await createSession(env, userId) });
  }

  if (method === "POST" && p[0] === "login") {
    const b = await body(req);
    const email = cleanEmail(b.email);
    const key = "login:" + email;
    await checkAttempts(env, key);
    const u = await env.DB.prepare("SELECT id, pass_hash, pass_salt FROM users WHERE email = ?").bind(email).first();
    let ok = false;
    if (u?.pass_hash && typeof b.password === "string") {
      const { hash } = await hashPassword(b.password, u.pass_salt);
      ok = timingSafeEqual(hash, u.pass_hash);
    } else if (typeof b.password === "string") {
      await hashPassword(b.password); // same work either way, so timing doesn't reveal which emails exist
    }
    if (!ok) {
      await noteFailure(env, key);
      fail(401, u && !u.pass_hash ? "This account uses Google. Continue with Google instead." : "That email and password don't match.");
    }
    await clearAttempts(env, key);
    const invited = await acceptInvite(env, b.invite, u.id);
    return json({ ok: true, planner: invited }, 200, { "Set-Cookie": await createSession(env, u.id) });
  }

  if (method === "POST" && p[0] === "logout") {
    const token = cookies(req)[COOKIE];
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
  }

  // Public: look at an invite before signing in
  if (method === "GET" && p[0] === "invites" && p[1]) {
    const row = await env.DB.prepare(
      "SELECT p.name AS planner, u.name AS inviter, i.expires_at, i.used_at FROM invites i JOIN planners p ON p.id = i.planner_id JOIN users u ON u.id = i.created_by WHERE i.token_hash = ?"
    ).bind(await sha256(p[1])).first();
    if (!row || row.used_at || row.expires_at < Date.now()) fail(404, "This invite link has expired or was already used. Ask for a new one.");
    return json({ planner: row.planner, inviter: row.inviter });
  }

  // Public: set a new password with a reset link
  if (method === "POST" && p[0] === "reset" && p[1]) {
    const b = await body(req);
    checkPassword(b.password);
    const th = await sha256(p[1]);
    const row = await env.DB.prepare("SELECT user_id, expires_at, used_at FROM resets WHERE token_hash = ?").bind(th).first();
    if (!row || row.used_at || row.expires_at < Date.now()) fail(404, "This reset link has expired or was already used. Ask your planner owner for a new one.");
    const pw = await hashPassword(b.password);
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?").bind(pw.hash, pw.salt, row.user_id),
      env.DB.prepare("UPDATE resets SET used_at = ? WHERE token_hash = ?").bind(Date.now(), th),
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(row.user_id),
    ]);
    return json({ ok: true }, 200, { "Set-Cookie": await createSession(env, row.user_id) });
  }

  /* ---- everything below needs a signed-in user ---- */
  const user = await requireUser(req, env);

  if (method === "GET" && p[0] === "me") {
    const { results } = await env.DB.prepare(
      "SELECT p.id, p.name, m.role FROM members m JOIN planners p ON p.id = m.planner_id WHERE m.user_id = ? ORDER BY p.created_at"
    ).bind(user.id).all();
    return json({ user, planners: results });
  }

  if (method === "PATCH" && p[0] === "me") {
    const b = await body(req);
    const name = cleanName(b.name);
    if (!name) fail(400, "Enter your name.");
    await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, user.id).run();
    return json({ ok: true });
  }

  if (method === "POST" && p[0] === "invites" && p[1] && p[2] === "accept") {
    const pid = await acceptInvite(env, p[1], user.id);
    if (!pid) fail(404, "This invite link has expired or was already used. Ask for a new one.");
    return json({ ok: true, planner: pid });
  }

  if (p[0] !== "planners") fail(404, "Not found.");

  if (method === "POST" && p.length === 1) {
    const b = await body(req);
    const name = cleanName(b.name);
    if (!name) fail(400, "Give the planner a name.");
    return json({ id: await createPlanner(env, user.id, name), name, role: "owner" });
  }

  const pid = p[1];
  if (!pid) fail(404, "Not found.");

  if (p.length === 2) {
    if (method === "PATCH") {
      await requireOwner(env, pid, user);
      const name = cleanName((await body(req)).name);
      if (!name) fail(400, "Give the planner a name.");
      await env.DB.prepare("UPDATE planners SET name = ? WHERE id = ?").bind(name, pid).run();
      return json({ ok: true });
    }
    if (method === "DELETE") {
      await requireOwner(env, pid, user);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM docs WHERE planner_id = ?").bind(pid),
        env.DB.prepare("DELETE FROM invites WHERE planner_id = ?").bind(pid),
        env.DB.prepare("DELETE FROM members WHERE planner_id = ?").bind(pid),
        env.DB.prepare("DELETE FROM planners WHERE id = ?").bind(pid),
      ]);
      return json({ ok: true });
    }
  }

  // Data sync: everything changed since a time (ticks only from the last two days)
  if (method === "GET" && p[2] === "sync") {
    await requireMember(env, pid, user);
    const since = Math.max(0, Number(url.searchParams.get("since")) || 0);
    const now = Date.now();
    const twoDaysAgo = new Date(now - 2 * DAY).toISOString().slice(0, 10);
    const { results } = await env.DB.prepare(
      "SELECT collection AS c, id, data, deleted, updated_at FROM docs WHERE planner_id = ? AND updated_at > ? AND (collection != 'ticks' OR id >= ?) ORDER BY updated_at LIMIT 5000"
    ).bind(pid, since, twoDaysAgo).all();
    return json({ now, docs: results.map((r) => ({ c: r.c, id: r.id, deleted: !!r.deleted, data: r.deleted ? null : JSON.parse(r.data), at: r.updated_at })) });
  }

  if (p[2] === "docs" && p[3] && p[4]) {
    await requireMember(env, pid, user);
    const col = p[3], id = decodeURIComponent(p[4]);
    if (!COLLECTIONS.has(col)) fail(400, "Unknown collection.");
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) fail(400, "Invalid id.");
    const now = Date.now();
    if (method === "PUT") {
      const b = await body(req);
      const data = JSON.stringify(b.data ?? {});
      if (data.length > MAX_DOC) fail(413, "That's too large to save.");
      await env.DB.prepare(
        `INSERT INTO docs (planner_id, collection, id, data, deleted, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)
         ON CONFLICT(planner_id, collection, id) DO UPDATE SET data = ?4, deleted = 0, updated_at = ?5, updated_by = ?6`
      ).bind(pid, col, id, data, now, user.id).run();
      return json({ ok: true, at: now });
    }
    if (method === "DELETE") {
      await env.DB.prepare("UPDATE docs SET deleted = 1, data = '{}', updated_at = ?, updated_by = ? WHERE planner_id = ? AND collection = ? AND id = ?")
        .bind(now, user.id, pid, col, id).run();
      return json({ ok: true, at: now });
    }
  }

  if (p[2] === "members") {
    const me = await requireMember(env, pid, user);
    if (method === "GET" && p.length === 3) {
      const { results } = await env.DB.prepare(
        "SELECT u.id, u.name, u.email, m.role, u.pass_hash IS NOT NULL AS has_password FROM members m JOIN users u ON u.id = m.user_id WHERE m.planner_id = ? ORDER BY m.role DESC, u.name"
      ).bind(pid).all();
      return json({ members: results.map((r) => ({ id: r.id, name: r.name, email: r.email, role: r.role, hasPassword: !!r.has_password })) });
    }
    const target = p[3];
    if (method === "DELETE" && target && p.length === 4) {
      if (target === user.id) {
        if (me.role === "owner") fail(400, "The owner can't leave. Delete the planner instead.");
      } else if (me.role !== "owner") fail(403, "Only the planner's owner can remove people.");
      await env.DB.prepare("DELETE FROM members WHERE planner_id = ? AND user_id = ? AND role = 'member'").bind(pid, target).run();
      return json({ ok: true });
    }
    // Owner makes a one-time password reset link for a member
    if (method === "POST" && target && p[4] === "reset") {
      if (me.role !== "owner") fail(403, "Only the planner's owner can do that.");
      if (target === user.id) fail(400, "Change your own password from your account menu.");
      const inHere = await membership(env, pid, target);
      if (!inHere) fail(404, "That person isn't in this planner.");
      // Only if every planner they belong to is owned by this owner, so one owner can't unlock someone else's planners
      const other = await env.DB.prepare(
        "SELECT 1 FROM members m JOIN planners p ON p.id = m.planner_id WHERE m.user_id = ? AND p.owner_id != ? LIMIT 1"
      ).bind(target, user.id).first();
      if (other) fail(403, "This person also uses planners you don't own, so you can't reset their password. They can sign in with Google if their account uses the same email.");
      const token = randomToken(24);
      await env.DB.prepare("INSERT INTO resets (token_hash, user_id, created_by, expires_at) VALUES (?, ?, ?, ?)")
        .bind(await sha256(token), target, user.id, Date.now() + DAY).run();
      return json({ path: `/reset/${token}`, expiresInHours: 24 });
    }
  }

  if (method === "POST" && p[2] === "invites" && p.length === 3) {
    await requireOwner(env, pid, user);
    const token = randomToken(24);
    await env.DB.prepare("INSERT INTO invites (token_hash, planner_id, created_by, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256(token), pid, user.id, Date.now() + 7 * DAY).run();
    return json({ path: `/invite/${token}`, expiresInDays: 7 });
  }

  fail(404, "Not found.");
}

/* ---------------- Google sign-in ---------------- */

async function googleStart(req, env, url) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return Response.redirect(url.origin + "/login?error=google", 302);
  const state = randomToken(24);
  const next = safeNext(url.searchParams.get("next"));
  const invite = /^[A-Za-z0-9_-]{10,100}$/.test(url.searchParams.get("invite") || "") ? url.searchParams.get("invite") : "";
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: url.origin + "/auth/google/callback",
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  const payload = encodeURIComponent(JSON.stringify({ state, next, invite }));
  return new Response(null, {
    status: 302,
    headers: { Location: auth.toString(), "Set-Cookie": `g_state=${payload}; Path=/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=600` },
  });
}

async function googleCallback(req, env, url) {
  const back = (msg) => Response.redirect(url.origin + "/login?error=" + encodeURIComponent(msg), 302);
  let saved;
  try { saved = JSON.parse(cookies(req).g_state || "null"); } catch { saved = null; }
  const code = url.searchParams.get("code");
  if (!saved || !code || saved.state !== url.searchParams.get("state")) return back("Google sign-in didn't finish. Please try again.");

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: url.origin + "/auth/google/callback",
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) return back("Google sign-in didn't finish. Please try again.");
  const { id_token } = await tokenRes.json();
  // The ID token came straight from Google's token endpoint over TLS, so its claims can be read directly.
  let claims;
  try { claims = JSON.parse(atob(id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch { return back("Google sign-in didn't finish. Please try again."); }
  if (claims.aud !== env.GOOGLE_CLIENT_ID || !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) || claims.exp * 1000 < Date.now())
    return back("Google sign-in didn't finish. Please try again.");
  if (!claims.email || !claims.email_verified) return back("Your Google account's email isn't verified.");

  const email = cleanEmail(claims.email);
  let u = await env.DB.prepare("SELECT id FROM users WHERE google_sub = ?").bind(claims.sub).first();
  if (!u) {
    u = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (u) await env.DB.prepare("UPDATE users SET google_sub = ? WHERE id = ?").bind(claims.sub, u.id).run();
  }
  let isNew = false;
  if (!u) {
    u = { id: await createUser(env, { email, name: cleanName(claims.name) || email.split("@")[0], googleSub: claims.sub }) };
    isNew = true;
  }
  const invited = await acceptInvite(env, saved.invite, u.id);
  if (isNew && !invited) await createPlanner(env, u.id, (cleanName(claims.given_name || claims.name, 40) || "My") + "'s planner");

  const headers = new Headers({ Location: url.origin + (invited ? "/overview?planner=" + invited : saved.next) });
  headers.append("Set-Cookie", await createSession(env, u.id));
  headers.append("Set-Cookie", "g_state=; Path=/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  return new Response(null, { status: 302, headers });
}
