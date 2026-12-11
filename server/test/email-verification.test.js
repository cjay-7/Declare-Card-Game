// Email verification (Resend) and the Google takeover of unverified, possibly squatted accounts.
// Resend is replaced by a local HTTP server, so no mail is ever sent.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer, makeGuest, registerUser, claim, sleep, uniqueEmail, JWT_SECRET } from "./helpers.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const AUTH_ROUTES = path.resolve(here, "../src/routes/auth.js");
const CLIENT = "http://client.test";

// ---- fake Resend ----
const received = [];
let failWith = null; // set to an HTTP status to make the fake reject
let mock;
let mockUrl;
let srv;

before(async () => {
  mock = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      received.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: JSON.parse(raw || "{}") });
      res.statusCode = failWith ?? 200;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(failWith ? { message: "nope" } : { id: "email_1" }));
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  mockUrl = `http://127.0.0.1:${mock.address().port}`;
  srv = await startServer({
    env: { RESEND_API_KEY: "re_test_key", RESEND_API_URL: mockUrl, MAIL_FROM: "Declare <no-reply@declare.test>", CLIENT_ORIGIN: CLIENT },
  });
});
after(async () => {
  await srv?.stop();
  await new Promise((r) => mock?.close(r));
});

// Waits for a message to `to` that the fake Resend has received
async function mailTo(to, { ms = 4000, after: skip = 0 } = {}) {
  const deadline = Date.now() + ms;
  for (;;) {
    const hits = received.filter((m) => m.body.to?.includes(to));
    if (hits.length > skip) return hits[hits.length - 1];
    if (Date.now() > deadline) throw new Error("no email to " + to);
    await sleep(50);
  }
}
const tokenIn = (mail) => {
  const m = mail.body.text.match(/verify-email#token=([A-Za-z0-9_-]+)/);
  assert.ok(m, "email contains the confirmation link");
  return m[1];
};
const verify = (token, ip) => srv.api("POST", "/api/auth/verify-email", { body: { token }, ip });
const me = (token) => srv.api("GET", "/api/auth/me", { token });

describe("sending", () => {
  test("registering emails a single-use link through Resend", async () => {
    const email = uniqueEmail("reg");
    const u = await registerUser(srv, { email, displayName: "Ada <b>Lovelace</b>" });
    assert.equal(u.emailVerified, false);
    const mail = await mailTo(email);
    assert.equal(mail.method, "POST");
    assert.equal(mail.url, "/emails");
    assert.equal(mail.auth, "Bearer re_test_key");
    assert.equal(mail.body.from, "Declare <no-reply@declare.test>");
    assert.deepEqual(mail.body.to, [email]);
    assert.match(mail.body.subject, /Confirm your email/);
    const token = tokenIn(mail);
    assert.ok(mail.body.text.includes(`${CLIENT}/verify-email#token=${token}`), "token is in the URL fragment, not the query");
    assert.ok(!mail.body.html.includes("<b>Lovelace"), "display name is HTML-escaped in the message");
    assert.ok(mail.body.html.includes("&lt;b&gt;Lovelace"));
  });

  test("only a hash of the token is stored", async () => {
    const email = uniqueEmail("hash");
    await registerUser(srv, { email });
    const token = tokenIn(await mailTo(email));
    const rows = (await srv.sql("select token_hash from email_verifications where email=$1", [email])).rows;
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].token_hash, token);
    assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
  });

  test("saving a guest account (claim) also sends the email", async () => {
    const g = await makeGuest(srv);
    const c = await claim(srv, g.token);
    assert.equal(c.status, 200);
    assert.equal(c.body.user.emailVerified, false);
    await mailTo(c.email);
  });

  test("guests have no email to verify", async () => {
    const g = await makeGuest(srv);
    const r = await srv.api("POST", "/api/auth/resend-verification", { token: g.token });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "NO_EMAIL");
  });

  test("a mail-provider outage never blocks registration", async () => {
    failWith = 500;
    try {
      const email = uniqueEmail("down");
      const r = await srv.api("POST", "/api/auth/register", { body: { email, password: "hunter22", displayName: "Down" } });
      assert.equal(r.status, 201);
    } finally {
      failWith = null;
    }
  });
});

describe("confirming", () => {
  test("the link verifies the account, once", async () => {
    const email = uniqueEmail("ok");
    const u = await registerUser(srv, { email });
    assert.equal((await me(u.token)).body.emailVerified, false);
    const token = tokenIn(await mailTo(email));

    const first = await verify(token);
    assert.equal(first.status, 200);
    assert.equal(first.body.emailVerified, true);
    assert.equal((await me(u.token)).body.emailVerified, true);

    const second = await verify(token);
    assert.equal(second.status, 400, "a used link cannot be replayed");
    assert.equal(second.body.code, "INVALID_TOKEN");
  });

  test("works without being signed in (link opened on another device)", async () => {
    const email = uniqueEmail("anon");
    await registerUser(srv, { email });
    const r = await verify(tokenIn(await mailTo(email)));
    assert.equal(r.status, 200);
  });

  test("unknown, malformed and non-string tokens are rejected", async () => {
    for (const token of ["x".repeat(43), "short", "", null, 5, { a: 1 }, ["a"], "y".repeat(500)]) {
      const r = await verify(token);
      assert.equal(r.status, 400, JSON.stringify(token)?.slice(0, 30));
      assert.equal(r.body.code, "INVALID_TOKEN");
    }
    const r = await srv.api("POST", "/api/auth/verify-email", { body: undefined });
    assert.equal(r.status, 400);
  });

  test("an expired link is rejected", async () => {
    const email = uniqueEmail("exp");
    await registerUser(srv, { email });
    const token = tokenIn(await mailTo(email));
    await srv.sql("update email_verifications set expires_at = now() - interval '1 minute' where email=$1", [email]);
    const r = await verify(token);
    assert.equal(r.status, 400);
    assert.equal((await srv.sql("select email_verified from users where email=$1", [email])).rows[0].email_verified, false);
  });

  test("a link for an address the account no longer has does not verify it", async () => {
    const email = uniqueEmail("chg");
    await registerUser(srv, { email });
    const token = tokenIn(await mailTo(email));
    await srv.sql("update users set email=$2 where email=$1", [email, uniqueEmail("moved")]);
    assert.equal((await verify(token)).status, 400);
  });

  test("verify-email is rate limited per client", async () => {
    const ip = srv.freshIp();
    let last;
    for (let i = 0; i < 31; i++) last = await verify("z".repeat(43), ip);
    assert.equal(last.status, 429);
  });
});

describe("resending", () => {
  test("a new link replaces the old one", async () => {
    const email = uniqueEmail("rs");
    const u = await registerUser(srv, { email });
    const oldToken = tokenIn(await mailTo(email));
    const r = await srv.api("POST", "/api/auth/resend-verification", { token: u.token });
    assert.equal(r.status, 200);
    assert.equal(r.body.sent, true);
    const newToken = tokenIn(await mailTo(email, { after: 1 }));
    assert.notEqual(newToken, oldToken);
    assert.equal((await verify(oldToken)).status, 400, "the older link stops working");
    assert.equal((await verify(newToken)).status, 200);
  });

  test("an already verified account is told so and gets no email", async () => {
    const email = uniqueEmail("done");
    const u = await registerUser(srv, { email });
    await verify(tokenIn(await mailTo(email)));
    const before = received.length;
    const r = await srv.api("POST", "/api/auth/resend-verification", { token: u.token });
    assert.equal(r.status, 200);
    assert.equal(r.body.alreadyVerified, true);
    await sleep(200);
    assert.equal(received.length, before);
  });

  test("requires sign-in", async () => {
    const r = await srv.api("POST", "/api/auth/resend-verification");
    assert.equal(r.status, 401);
  });

  test("reports a provider failure as 502", async () => {
    const u = await registerUser(srv, { email: uniqueEmail("f502") });
    failWith = 422;
    try {
      const r = await srv.api("POST", "/api/auth/resend-verification", { token: u.token });
      assert.equal(r.status, 502);
      assert.equal(r.body.code, "MAIL_FAILED");
    } finally {
      failWith = null;
    }
  });

  test("limited to 5 per hour per account", async () => {
    const u = await registerUser(srv, { email: uniqueEmail("lim") });
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await srv.api("POST", "/api/auth/resend-verification", { token: u.token })).status);
    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
  });
});

describe("without a Resend key", () => {
  test("development logs the message and the flow still works", async () => {
    const plain = await startServer();
    try {
      const email = uniqueEmail("dev");
      const r = await plain.api("POST", "/api/auth/register", { body: { email, password: "hunter22", displayName: "Dev" } });
      assert.equal(r.status, 201);
      await sleep(300);
      assert.match(plain.logs(), /\[mail:dev\]/);
      assert.match(plain.logs(), /verify-email#token=/);
      const resend = await plain.api("POST", "/api/auth/resend-verification", { token: r.body.token });
      assert.equal(resend.status, 200);
      assert.equal(resend.body.sent, false);
    } finally {
      await plain.stop();
    }
  });
});

// ---- Google sign-in, driven in a child process against the test database ----
const RUNNER = `
const { _googleInternals } = await import(${JSON.stringify("file://" + AUTH_ROUTES)});
const profile = JSON.parse(process.argv[1]);
let out = null;
const res = { redirect(u) { out = u; } };
await _googleInternals.finishGoogleLogin(res, profile, "state-abc-123");
console.log("REDIRECT " + out);
process.exit(0);
`;
function googleLogin(profile) {
  const cwd = mkdtempSync(path.join(tmpdir(), "declare-g-"));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", RUNNER, JSON.stringify(profile)], {
      cwd,
      env: { PATH: process.env.PATH, HOME: cwd, NODE_ENV: "test", JWT_SECRET, DATABASE_URL: srv.dbUrl, CLIENT_ORIGIN: CLIENT },
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("exit", () => {
      rmSync(cwd, { recursive: true, force: true });
      const m = out.match(/REDIRECT (.+)/);
      if (!m) return reject(new Error("no redirect: " + err + out));
      const u = new URL(m[1]);
      resolve({ params: Object.fromEntries(u.searchParams), path: u.pathname });
    });
  });
}
let gid = 0;
const gProfile = (email) => ({ googleId: `g-${Date.now()}-${++gid}`, email, displayName: "G User", avatarUrl: "http://img.test/a.png" });

describe("Google sign-in and unverified accounts", () => {
  test("a Google user with a verified email is created as verified", async () => {
    const email = uniqueEmail("gnew");
    const r = await googleLogin(gProfile(email));
    assert.ok(r.params.token, JSON.stringify(r));
    const row = (await srv.sql("select email_verified, password_hash from users where email=$1", [email])).rows[0];
    assert.equal(row.email_verified, true);
    assert.equal(row.password_hash, null);
  });

  test("an unverified password account is taken back by the real mailbox owner", async () => {
    const email = uniqueEmail("squat");
    const squatter = await registerUser(srv, { email, password: "squatter-pass" });
    assert.equal((await me(squatter.token)).status, 200);
    await sleep(1100); // JWT times are whole seconds; the squatter's token must predate the takeover

    const p = gProfile(email);
    const r = await googleLogin(p);
    assert.ok(r.params.token, "Google owner is signed in: " + JSON.stringify(r));

    const row = (await srv.sql("select id, google_id, password_hash, email_verified from users where email=$1", [email])).rows[0];
    assert.equal(row.id, squatter.id, "same account row, nothing is deleted");
    assert.equal(row.google_id, p.googleId);
    assert.equal(row.password_hash, null, "the squatter's password is gone");
    assert.equal(row.email_verified, true);

    const login = await srv.api("POST", "/api/auth/login", { body: { email, password: "squatter-pass" } });
    assert.equal(login.status, 401, "the squatter can no longer sign in");
    assert.equal((await me(squatter.token)).status, 401, "and their existing session is revoked");
    const owner = await me(r.params.token);
    assert.equal(owner.status, 200, "the owner's new session works");
    assert.equal(owner.body.emailVerified, true);
    assert.equal(
      (await srv.sql("select count(*)::int n from email_verifications where user_id=$1", [row.id])).rows[0].n,
      0,
      "pending confirmation links are discarded"
    );
  });

  test("a verified password account is NOT linked automatically", async () => {
    const email = uniqueEmail("keep");
    const u = await registerUser(srv, { email });
    assert.equal((await verify(tokenIn(await mailTo(email)))).status, 200);
    const r = await googleLogin(gProfile(email));
    assert.equal(r.params.error, "email_has_password");
    assert.equal(r.params.token, undefined);
    const row = (await srv.sql("select google_id, password_hash from users where email=$1", [email])).rows[0];
    assert.equal(row.google_id, null);
    assert.ok(row.password_hash);
    assert.equal((await me(u.token)).status, 200, "their session is untouched");
  });

  test("an email already used by a guest-claimed Google account is refused", async () => {
    const email = uniqueEmail("dup");
    await googleLogin(gProfile(email));
    const r = await googleLogin(gProfile(email)); // different Google id, same email
    assert.equal(r.params.error, "email_in_use");
  });

  test("a credential-less account is linked and keeps its sessions", async () => {
    const email = uniqueEmail("nocred");
    const row = (
      await srv.sql(
        "insert into users (email, display_name, friend_code) values ($1, 'NoCred', $2) returning id",
        [email, "NC" + Math.floor(Math.random() * 1e6)]
      )
    ).rows[0];
    const r = await googleLogin(gProfile(email));
    assert.ok(r.params.token);
    const after = (await srv.sql("select id, email_verified, sessions_valid_after from users where email=$1", [email])).rows[0];
    assert.equal(after.id, row.id);
    assert.equal(after.email_verified, true);
    assert.equal(after.sessions_valid_after, null, "nothing to revoke when there was no password");
  });

  test("with no verified email from Google, no existing account is touched", async () => {
    const email = uniqueEmail("nomail");
    const u = await registerUser(srv, { email });
    const r = await googleLogin({ ...gProfile(null) });
    assert.ok(r.params.token, "a separate account is created");
    const row = (await srv.sql("select google_id, password_hash from users where id=$1", [u.id])).rows[0];
    assert.equal(row.google_id, null);
    assert.ok(row.password_hash);
  });
});

describe("revoking live sockets after a takeover", () => {
  test("disconnects every open socket of the account and no one else's", async () => {
    const { _googleInternals } = await import("../src/routes/auth.js");
    const disconnected = [];
    const fake = (id) => ({ disconnect: (close) => disconnected.push([id, close]) });
    const sockets = new Map([["s1", fake("s1")], ["s2", fake("s2")], ["other", fake("other")]]);
    const app = {
      get: (k) => ({ io: { sockets: { sockets } }, onlineUsers: new Map([["u-squat", new Set(["s1", "s2"])], ["u-else", new Set(["other"])]]) })[k],
    };
    _googleInternals.revokeLiveSockets(app, "u-squat");
    assert.deepEqual(disconnected, [["s1", true], ["s2", true]]);
    _googleInternals.revokeLiveSockets(app, "nobody"); // no sockets: no-op
    _googleInternals.revokeLiveSockets(undefined, "u-squat"); // no app (unit callers): no-op
    assert.equal(disconnected.length, 2);
  });
});
