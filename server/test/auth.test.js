import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { startServer, makeGuest, registerUser, claim, decodeJwt, uniqueEmail, PASSWORD, mw, JWT_SECRET } from "./helpers.js";

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

const USER_KEYS = ["avatarUrl", "displayName", "email", "emailVerified", "friendCode", "id", "isGuest"];

describe("guest creation", () => {
  test("POST /guest creates a credential-less guest with a 30-day isGuest token", async () => {
    const r = await srv.api("POST", "/api/auth/guest", { body: {} });
    assert.equal(r.status, 201);
    const { user, token } = r.body;
    assert.deepEqual(Object.keys(user).sort(), USER_KEYS);
    assert.equal(user.isGuest, true);
    assert.equal(user.email, null);
    assert.equal(user.friendCode, null, "guests get no friend code until they claim");
    assert.match(user.displayName, /^[A-Z][a-z]+ [A-Z][a-z]+ \d{2}$/);
    const claims = decodeJwt(token);
    assert.equal(claims.userId, user.id);
    assert.equal(claims.isGuest, true);
    assert.ok(Math.abs(claims.exp - claims.iat - 30 * 86400) < 5, "guest token lasts 30 days");
    const row = (await srv.sql("select * from users where id=$1", [user.id])).rows[0];
    assert.equal(row.is_guest, true);
    assert.equal(row.email, null);
    assert.equal(row.password_hash, null);
    assert.equal(row.google_id, null);
  });

  test("works with no body at all", async () => {
    const r = await srv.api("POST", "/api/auth/guest");
    assert.equal(r.status, 201);
  });

  test("custom displayName is trimmed and capped at 30 chars", async () => {
    const a = await srv.api("POST", "/api/auth/guest", { body: { displayName: "  Ada  " } });
    assert.equal(a.body.user.displayName, "Ada");
    const b = await srv.api("POST", "/api/auth/guest", { body: { displayName: "x".repeat(80) } });
    assert.equal(b.body.user.displayName, "x".repeat(30));
  });

  test("blank or non-string displayName falls back to a generated name", async () => {
    for (const displayName of ["   ", "", 42, { a: 1 }, ["x"], null]) {
      const r = await srv.api("POST", "/api/auth/guest", { body: { displayName } });
      assert.equal(r.status, 201, JSON.stringify(displayName));
      assert.match(r.body.user.displayName, /^[A-Z][a-z]+ [A-Z][a-z]+ \d{2}$/);
    }
  });

  test("each guest is a distinct user", async () => {
    const [a, b] = await Promise.all([makeGuest(srv), makeGuest(srv)]);
    assert.notEqual(a.id, b.id);
  });
});

describe("GET /me", () => {
  test("guest: full shape plus a refreshed token that still works", async () => {
    const g = await makeGuest(srv, "Gus");
    const r = await srv.api("GET", "/api/auth/me", { token: g.token });
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body).sort(), [...USER_KEYS, "token"].sort());
    assert.equal(r.body.id, g.id);
    assert.equal(r.body.isGuest, true);
    assert.equal(r.body.displayName, "Gus");
    const claims = decodeJwt(r.body.token);
    assert.equal(claims.userId, g.id);
    assert.equal(claims.isGuest, true);
    const again = await srv.api("GET", "/api/auth/me", { token: r.body.token });
    assert.equal(again.status, 200);
    assert.equal(again.body.id, g.id);
  });

  test("registered user: no token field, isGuest false", async () => {
    const u = await registerUser(srv, { displayName: "Reg" });
    const r = await srv.api("GET", "/api/auth/me", { token: u.token });
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body).sort(), USER_KEYS);
    assert.equal(r.body.isGuest, false);
    assert.equal(r.body.email, u.email);
    assert.match(r.body.friendCode, /^[A-Z2-9]{6}$/);
  });

  test("401 without token, with garbage, wrong secret, expired, or a token for a missing user", async () => {
    assert.equal((await srv.api("GET", "/api/auth/me")).status, 401);
    assert.equal((await srv.api("GET", "/api/auth/me", { token: "garbage" })).status, 401);
    const wrong = jwt.sign({ userId: randomUUID() }, "other-secret");
    assert.equal((await srv.api("GET", "/api/auth/me", { token: wrong })).status, 401);
    const expired = jwt.sign({ userId: randomUUID(), exp: Math.floor(Date.now() / 1000) - 10 }, JWT_SECRET);
    assert.equal((await srv.api("GET", "/api/auth/me", { token: expired })).status, 401);
    const ghostGuest = mw.signToken({ userId: randomUUID(), isGuest: true });
    assert.equal((await srv.api("GET", "/api/auth/me", { token: ghostGuest })).status, 401);
    const ghostUser = mw.signToken({ userId: randomUUID() });
    assert.equal((await srv.api("GET", "/api/auth/me", { token: ghostUser })).status, 404);
  });

  test("a non-Bearer Authorization header is rejected", async () => {
    const g = await makeGuest(srv);
    const r = await srv.api("GET", "/api/auth/me", { headers: { Authorization: g.token } });
    assert.equal(r.status, 401);
  });
});

describe("register input validation", () => {
  const ok = () => ({ email: uniqueEmail("v"), password: PASSWORD, displayName: "Val" });
  const post = (body) => srv.api("POST", "/api/auth/register", { body });

  test("happy path: 201, normalised email, friend code, not a guest", async () => {
    const email = uniqueEmail("Mixed");
    const r = await post({ email: `  ${email.toUpperCase()} `, password: PASSWORD, displayName: "  Val  " });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.email, email.toLowerCase());
    assert.equal(r.body.user.displayName, "Val");
    assert.equal(r.body.user.isGuest, false);
    assert.match(r.body.user.friendCode, /^[A-Z2-9]{6}$/);
    assert.ok(Math.abs(decodeJwt(r.body.token).exp - decodeJwt(r.body.token).iat - 7 * 86400) < 5);
  });

  test("missing / empty / non-string fields are 400", async () => {
    const cases = [
      {},
      { ...ok(), email: undefined },
      { ...ok(), password: undefined },
      { ...ok(), displayName: undefined },
      { ...ok(), displayName: "   " },
      { ...ok(), email: "   " },
      { ...ok(), email: 123 },
      { ...ok(), email: ["a@b.c"] },
      { ...ok(), email: { $ne: "" } },
      { ...ok(), password: 123456 },
      { ...ok(), password: ["hunter22"] },
      { ...ok(), displayName: 7 },
      { ...ok(), displayName: { x: 1 } },
    ];
    for (const body of cases) {
      const r = await post(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(typeof r.body.error, "string");
    }
  });

  test("password length: 5 chars rejected, 6 accepted", async () => {
    assert.equal((await post({ ...ok(), password: "abcde" })).status, 400);
    assert.equal((await post({ ...ok(), password: "abcdef" })).status, 201);
  });

  test("password cap is 72 BYTES: 72 ok, 73 rejected, multibyte counted in bytes", async () => {
    assert.equal((await post({ ...ok(), password: "a".repeat(72) })).status, 201);
    assert.equal((await post({ ...ok(), password: "a".repeat(73) })).status, 400);
    assert.equal((await post({ ...ok(), password: "é".repeat(36) })).status, 201); // 72 bytes
    assert.equal((await post({ ...ok(), password: "é".repeat(37) })).status, 400); // 74 bytes, 37 chars
  });

  test("email longer than 254 chars is rejected", async () => {
    const long = "a".repeat(250) + "@x.co";
    assert.equal((await post({ ...ok(), email: long })).status, 400);
  });

  test("duplicate email is 409, case-insensitively", async () => {
    const u = await registerUser(srv);
    const r = await post({ email: u.email.toUpperCase(), password: PASSWORD, displayName: "Dup" });
    assert.equal(r.status, 409);
  });
});

describe("login", () => {
  const post = (body) => srv.api("POST", "/api/auth/login", { body });

  test("success returns user + 7-day token; email is case/space-insensitive", async () => {
    const u = await registerUser(srv, { displayName: "Lo" });
    const r = await post({ email: `  ${u.email.toUpperCase()}  `, password: u.password });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.id, u.id);
    assert.equal(r.body.user.isGuest, false);
    assert.equal(mw.verifyToken(r.body.token).userId, u.id);
  });

  test("bad credentials are 401 and indistinguishable", async () => {
    const u = await registerUser(srv);
    const wrong = await post({ email: u.email, password: "nope-nope" });
    const unknown = await post({ email: uniqueEmail("ghost"), password: PASSWORD });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.error, unknown.body.error);
  });

  test("missing / non-string / blank fields are 400", async () => {
    for (const body of [{}, { email: "a@b.c" }, { password: "x" }, { email: 1, password: "x" }, { email: "a@b.c", password: 1 }, { email: ["a"], password: "x" }, { email: " ", password: "x" }, { email: "a@b.c", password: "" }]) {
      const r = await post(body);
      assert.equal(r.status, 400, JSON.stringify(body));
    }
  });

  test("a credential-less row (null password_hash) cannot be logged into", async () => {
    const email = uniqueEmail("nopw");
    await srv.sql("insert into users (email, display_name, friend_code) values ($1, 'NoPw', $2)", [email, "ZZ" + String(Date.now()).slice(-4)]);
    for (const password of ["", "whatever1", "null", "undefined"]) {
      const r = await post({ email, password });
      assert.ok([400, 401].includes(r.status), `${password} -> ${r.status}`);
    }
  });
});

describe("claim", () => {
  test("keeps the id, gains a friend code, flips is_guest; /me and login agree", async () => {
    const g = await makeGuest(srv, "Claimy");
    const email = uniqueEmail("keep");
    const r = await claim(srv, g.token, { email: ` ${email.toUpperCase()} `, password: PASSWORD });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.id, g.id);
    assert.equal(r.body.user.isGuest, false);
    assert.equal(r.body.user.email, email);
    assert.equal(r.body.user.displayName, "Claimy", "name is preserved when none supplied");
    const code = r.body.user.friendCode;
    assert.match(code, /^[A-Z2-9]{6}$/);
    const claims = decodeJwt(r.body.token);
    assert.equal(claims.userId, g.id);
    assert.equal(claims.isGuest, false);
    assert.ok(Math.abs(claims.exp - claims.iat - 7 * 86400) < 5, "claimed token is a 7-day token");

    const row = (await srv.sql("select * from users where id=$1", [g.id])).rows[0];
    assert.equal(row.is_guest, false);
    assert.equal(row.friend_code, code);
    assert.ok(row.password_hash);

    const me = await srv.api("GET", "/api/auth/me", { token: r.body.token });
    assert.equal(me.body.id, g.id);
    assert.equal(me.body.friendCode, code);
    assert.equal(me.body.isGuest, false);
    assert.equal(me.body.token, undefined);

    const login = await srv.api("POST", "/api/auth/login", { body: { email, password: PASSWORD } });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.id, g.id);
    assert.equal(login.body.user.friendCode, code);
  });

  test("optional displayName replaces the guest name (trimmed)", async () => {
    const g = await makeGuest(srv, "Old Name");
    const r = await claim(srv, g.token, { displayName: "  New Name  " });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.displayName, "New Name");
    assert.equal(decodeJwt(r.body.token).displayName, "New Name");
  });

  test("requires a token", async () => {
    const r = await srv.api("POST", "/api/auth/claim", { body: { email: uniqueEmail(), password: PASSWORD } });
    assert.equal(r.status, 401);
  });

  describe("validation (guest stays a guest on every failure)", () => {
    const attempt = async (mut, expect = 400) => {
      const g = await makeGuest(srv);
      const body = { email: uniqueEmail("val"), password: PASSWORD, ...mut };
      const r = await srv.api("POST", "/api/auth/claim", { token: g.token, body });
      assert.equal(r.status, expect, JSON.stringify(mut));
      const row = (await srv.sql("select is_guest, email from users where id=$1", [g.id])).rows[0];
      assert.equal(row.is_guest, true, "guest untouched: " + JSON.stringify(mut));
      assert.equal(row.email, null);
      return r;
    };

    test("short password", () => attempt({ password: "abcde" }));
    test("password over 72 bytes", () => attempt({ password: "a".repeat(73) }));
    test("multibyte password over 72 bytes", () => attempt({ password: "é".repeat(37) }));
    test("72-byte password is accepted", async () => {
      const g = await makeGuest(srv);
      const r = await claim(srv, g.token, { password: "a".repeat(72) });
      assert.equal(r.status, 200);
    });
    test("non-string email", async () => {
      await attempt({ email: 123 });
      await attempt({ email: ["a@b.c"] });
      await attempt({ email: { x: 1 } });
      await attempt({ email: null });
    });
    test("non-string password", async () => {
      await attempt({ password: 123456 });
      await attempt({ password: ["abcdefg"] });
      await attempt({ password: null });
    });
    test("non-string displayName", async () => {
      await attempt({ displayName: 5 });
      await attempt({ displayName: { a: 1 } });
    });
    test("blank email / missing fields", async () => {
      await attempt({ email: "   " });
      await attempt({ email: undefined });
      await attempt({ password: undefined });
    });
    test("email over 254 chars", () => attempt({ email: "a".repeat(250) + "@x.co" }));
  });

  test("taken email: 409 EMAIL_TAKEN, guest unchanged, case-insensitive", async () => {
    const owner = await registerUser(srv);
    const g = await makeGuest(srv);
    for (const email of [owner.email, owner.email.toUpperCase()]) {
      const r = await claim(srv, g.token, { email });
      assert.equal(r.status, 409);
      assert.equal(r.body.code, "EMAIL_TAKEN");
    }
    const row = (await srv.sql("select is_guest, email, password_hash from users where id=$1", [g.id])).rows[0];
    assert.equal(row.is_guest, true);
    assert.equal(row.email, null);
    assert.equal(row.password_hash, null);
    // the guest token still works after the failed claim
    assert.equal((await srv.api("GET", "/api/auth/me", { token: g.token })).status, 200);
  });

  test("claiming twice: second attempt (new token) is 400 NOT_GUEST, original credentials kept", async () => {
    const g = await makeGuest(srv);
    const first = await claim(srv, g.token);
    assert.equal(first.status, 200);
    const second = await claim(srv, first.body.token);
    assert.equal(second.status, 400);
    assert.equal(second.body.code, "NOT_GUEST");
    const row = (await srv.sql("select email from users where id=$1", [g.id])).rows[0];
    assert.equal(row.email, first.email);
  });

  test("a registered (never-guest) user cannot claim: 400 NOT_GUEST", async () => {
    const u = await registerUser(srv);
    const r = await claim(srv, u.token);
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "NOT_GUEST");
  });

  test("re-using the OLD guest token for a second claim is 401 (stale), not a silent success", async () => {
    const g = await makeGuest(srv);
    assert.equal((await claim(srv, g.token)).status, 200);
    assert.equal((await claim(srv, g.token)).status, 401);
  });

  test("concurrent claims, two guests, same email: exactly one wins", async () => {
    const [a, b] = await Promise.all([makeGuest(srv), makeGuest(srv)]);
    const email = uniqueEmail("race");
    const [ra, rb] = await Promise.all([claim(srv, a.token, { email }), claim(srv, b.token, { email })]);
    assert.deepEqual([ra.status, rb.status].sort(), [200, 409]);
    const loser = ra.status === 409 ? ra : rb;
    assert.equal(loser.body.code, "EMAIL_TAKEN");
    const rows = (await srv.sql("select id from users where email=$1", [email])).rows;
    assert.equal(rows.length, 1);
    const stillGuests = (await srv.sql("select count(*)::int n from users where id = any($1) and is_guest", [[a.id, b.id]])).rows[0].n;
    assert.equal(stillGuests, 1, "the losing guest remains a guest");
  });

  test("concurrent claims, same guest, different emails: exactly one wins", async () => {
    const g = await makeGuest(srv);
    const [r1, r2] = await Promise.all([claim(srv, g.token), claim(srv, g.token)]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 400]);
    const loser = r1.status === 400 ? r1 : r2;
    assert.equal(loser.body.code, "NOT_GUEST");
  });

  test("concurrent register + claim for the same email: exactly one wins", async () => {
    const g = await makeGuest(srv);
    const email = uniqueEmail("rr");
    const [reg, cl] = await Promise.all([
      srv.api("POST", "/api/auth/register", { body: { email, password: PASSWORD, displayName: "R" } }),
      claim(srv, g.token, { email }),
    ]);
    const wins = [reg.status === 201, cl.status === 200].filter(Boolean).length;
    assert.equal(wins, 1, `register=${reg.status} claim=${cl.status}`);
    assert.equal((await srv.sql("select count(*)::int n from users where email=$1", [email])).rows[0].n, 1);
  });
});

describe("stale guest tokens after a claim", () => {
  test("old token is 401 on /me and /friends; new token works on both", async () => {
    const g = await makeGuest(srv);
    const c = await claim(srv, g.token);
    assert.equal(c.status, 200);
    assert.equal((await srv.api("GET", "/api/auth/me", { token: g.token })).status, 401);
    assert.equal((await srv.api("GET", "/api/friends", { token: g.token })).status, 401);
    assert.equal((await srv.api("GET", "/api/auth/me", { token: c.body.token })).status, 200);
    assert.equal((await srv.api("GET", "/api/friends", { token: c.body.token })).status, 200);
  });

  test("a stale token is rejected on every authed route (profile, claim)", async () => {
    const g = await makeGuest(srv);
    await claim(srv, g.token);
    const r = await srv.api("PATCH", "/api/profile/display-name", { token: g.token, body: { displayName: "X" } });
    assert.equal(r.status, 401);
  });

  test("a non-guest token that merely claims isGuest:false is never DB-checked as stale", async () => {
    // Registered users' tokens must keep working (no guest lookup cost / false rejections)
    const u = await registerUser(srv);
    assert.equal((await srv.api("GET", "/api/auth/me", { token: u.token })).status, 200);
  });
});

describe("Google endpoints without Google configured", () => {
  test("GET /providers reports google:false", async () => {
    const r = await srv.api("GET", "/api/auth/providers");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { google: false });
  });

  test("claim-start and claim-complete are 503 GOOGLE_NOT_CONFIGURED", async () => {
    const g = await makeGuest(srv);
    for (const p of ["/api/auth/google/claim-start", "/api/auth/google/claim-complete"]) {
      const r = await srv.api("POST", p, { token: g.token, body: {} });
      assert.equal(r.status, 503, p);
      assert.equal(r.body.code, "GOOGLE_NOT_CONFIGURED");
    }
  });

  test("claim-start / claim-complete still require auth", async () => {
    for (const p of ["/api/auth/google/claim-start", "/api/auth/google/claim-complete"]) {
      assert.equal((await srv.api("POST", p, { body: {} })).status, 401, p);
    }
  });
});

describe("purpose-scoped tokens", () => {
  test("a purpose token can never authenticate REST routes", async () => {
    const g = await makeGuest(srv);
    const u = await registerUser(srv);
    for (const purpose of ["google-claim", "google-link", "anything"]) {
      for (const id of [g.id, u.id]) {
        const t = mw.signPurposeToken(purpose, { userId: id, isGuest: true, googleId: "g1" }, "10m");
        for (const [method, path] of [["GET", "/api/auth/me"], ["GET", "/api/friends"], ["PATCH", "/api/profile/display-name"]]) {
          const r = await srv.api(method, path, { token: t, body: method === "PATCH" ? { displayName: "Hax" } : undefined });
          assert.equal(r.status, 401, `${purpose} ${method} ${path}`);
        }
      }
    }
  });

  test("verifyToken rejects purpose tokens; verifyPurposeToken only accepts the matching purpose", () => {
    const p = mw.signPurposeToken("google-claim", { userId: "u1" }, "10m");
    assert.equal(mw.verifyToken(p), null);
    assert.equal(mw.verifyPurposeToken(p, "google-link"), null);
    assert.equal(mw.verifyPurposeToken(p, "google-claim").userId, "u1");
    const login = mw.signToken({ userId: "u1" });
    assert.equal(mw.verifyPurposeToken(login, "google-claim"), null, "a login token is not a purpose token");
    assert.ok(mw.verifyToken(login));
  });

  test("signToken strips a smuggled `purpose` claim so it cannot mint purpose tokens", () => {
    const t = mw.signToken({ userId: "u1", purpose: "google-link" });
    assert.equal(mw.verifyPurposeToken(t, "google-link"), null);
    assert.ok(mw.verifyToken(t));
  });

  test("signPurposeToken requires a purpose; expired purpose tokens fail", () => {
    assert.throws(() => mw.signPurposeToken("", { userId: "u" }, "1m"));
    const expired = mw.signPurposeToken("p", { userId: "u" }, -5);
    assert.equal(mw.verifyPurposeToken(expired, "p"), null);
    assert.equal(mw.verifyPurposeToken(undefined, "p"), null);
    assert.equal(mw.verifyPurposeToken("x", undefined), null);
  });
});
