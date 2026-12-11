import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, makeGuest, uniqueEmail, PASSWORD, rateLimitMod } from "./helpers.js";

const { ipBucket, rateLimit } = rateLimitMod;

describe("ipBucket (unit)", () => {
  test("missing ip -> 'unknown'", () => {
    assert.equal(ipBucket(undefined), "unknown");
    assert.equal(ipBucket(""), "unknown");
    assert.equal(ipBucket(null), "unknown");
  });

  test("IPv4 is used as-is", () => {
    assert.equal(ipBucket("203.0.113.7"), "203.0.113.7");
    assert.notEqual(ipBucket("203.0.113.7"), ipBucket("203.0.113.8"));
  });

  test("IPv4-mapped IPv6 collapses to the IPv4 address", () => {
    assert.equal(ipBucket("::ffff:203.0.113.7"), "203.0.113.7");
    assert.equal(ipBucket("::FFFF:203.0.113.7"), "203.0.113.7");
  });

  test("IPv6 collapses to its /64", () => {
    assert.equal(ipBucket("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2::/64");
    assert.equal(ipBucket("2001:db8:1:2::1"), ipBucket("2001:db8:1:2:ffff:ffff:ffff:ffff"));
    assert.notEqual(ipBucket("2001:db8:1:2::1"), ipBucket("2001:db8:1:3::1"));
    assert.notEqual(ipBucket("2001:db8:1:2::1"), ipBucket("2001:db8:2:2::1"));
  });

  test("'::' compression is expanded correctly", () => {
    assert.equal(ipBucket("2001:db8::1"), "2001:db8:0:0::/64");
    assert.equal(ipBucket("::1"), "0:0:0:0::/64");
    assert.equal(ipBucket("::"), "0:0:0:0::/64");
    assert.equal(ipBucket("fe80::"), "fe80:0:0:0::/64");
    assert.equal(ipBucket("1:2:3::4:5"), "1:2:3:0::/64");
    // explicit-zero and compressed spellings of the same /64 agree
    assert.equal(ipBucket("2001:db8:0:0:0:0:0:1"), ipBucket("2001:db8::1"));
  });

  test("case-insensitive; zone id stripped", () => {
    assert.equal(ipBucket("2001:DB8:A:B::1"), ipBucket("2001:db8:a:b::2"));
    assert.equal(ipBucket("fe80::1%en0"), ipBucket("fe80::2%eth1"));
    assert.equal(ipBucket("fe80::1%en0"), "fe80:0:0:0::/64");
  });

  // BUG (low severity, hardening): leading zeros are not normalised, so "2001:0db8::1" and
  // "2001:db8::1" (same address) land in different buckets. Node's own req.ip is canonical so
  // this is not exploitable via the socket address; it matters only if a proxy forwards
  // non-canonical text. rateLimit.js ipBucket(): group strings are not parsed as hex.
  test("IPv6 groups with leading zeros normalise to the same bucket", () => {
    assert.equal(ipBucket("2001:0db8::1"), ipBucket("2001:db8::1"));
    assert.equal(ipBucket("2001:0db8:0001:0002::1"), ipBucket("2001:db8:1:2::1"));
  });
});

describe("rateLimit middleware (unit)", () => {
  function run(mw, req) {
    const res = {
      code: null,
      hdrs: {},
      set(k, v) { this.hdrs[k] = v; },
      status(c) { this.code = c; return this; },
      json(b) { this.body = b; return this; },
    };
    let nexted = false;
    mw(req, res, () => (nexted = true));
    return { nexted, res };
  }

  test("allows `max` then blocks, per key, with Retry-After", () => {
    const mw = rateLimit({ windowMs: 60_000, max: 2 });
    const a = { ip: "1.1.1.1" };
    assert.equal(run(mw, a).nexted, true);
    assert.equal(run(mw, a).nexted, true);
    const third = run(mw, a);
    assert.equal(third.nexted, false);
    assert.equal(third.res.code, 429);
    assert.ok(Number(third.res.hdrs["Retry-After"]) > 0);
    assert.equal(run(mw, { ip: "2.2.2.2" }).nexted, true);
  });

  test("IPv6 addresses in one /64 share a counter", () => {
    const mw = rateLimit({ windowMs: 60_000, max: 1 });
    assert.equal(run(mw, { ip: "2001:db8:1:2::1" }).nexted, true);
    assert.equal(run(mw, { ip: "2001:db8:1:2::9999" }).nexted, false);
  });

  test("custom key function can make a global cap", () => {
    const mw = rateLimit({ windowMs: 60_000, max: 1, key: () => "global" });
    assert.equal(run(mw, { ip: "1.1.1.1" }).nexted, true);
    assert.equal(run(mw, { ip: "9.9.9.9" }).nexted, false);
  });

  test("window resets after windowMs", async () => {
    const mw = rateLimit({ windowMs: 50, max: 1 });
    const r = { ip: "3.3.3.3" };
    assert.equal(run(mw, r).nexted, true);
    assert.equal(run(mw, r).nexted, false);
    await new Promise((res) => setTimeout(res, 80));
    assert.equal(run(mw, r).nexted, true);
  });
});

describe("HTTP rate limits (fresh server, so counters start at zero)", () => {
  let srv;
  before(async () => {
    srv = await startServer();
  });
  after(async () => {
    await srv?.stop();
  });

  test("guest creation: 20 per IP per hour, 21st is 429; other IPs unaffected", async () => {
    const ip = "198.51.100.10";
    for (let i = 1; i <= 20; i++) {
      const r = await srv.api("POST", "/api/auth/guest", { ip, body: {} });
      assert.equal(r.status, 201, `guest #${i}`);
    }
    const blocked = await srv.api("POST", "/api/auth/guest", { ip, body: {} });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    assert.equal(typeof blocked.body.error, "string");
    const before = (await srv.sql("select count(*)::int n from users")).rows[0].n;
    await srv.api("POST", "/api/auth/guest", { ip, body: {} });
    assert.equal((await srv.sql("select count(*)::int n from users")).rows[0].n, before, "blocked requests create no rows");
    assert.equal((await srv.api("POST", "/api/auth/guest", { ip: "198.51.100.11", body: {} })).status, 201);
  });

  test("guest limit buckets IPv6 clients by /64", async () => {
    for (let i = 0; i < 20; i++) {
      const r = await srv.api("POST", "/api/auth/guest", { ip: `2001:db8:aa:bb::${(i + 1).toString(16)}`, body: {} });
      assert.equal(r.status, 201, `v6 guest #${i + 1}`);
    }
    const sameNet = await srv.api("POST", "/api/auth/guest", { ip: "2001:db8:aa:bb:dead:beef:0:1", body: {} });
    assert.equal(sameNet.status, 429);
    const otherNet = await srv.api("POST", "/api/auth/guest", { ip: "2001:db8:aa:cc::1", body: {} });
    assert.equal(otherNet.status, 201);
  });

  test("credentials: 30 per IP per 15 min across register+login+claim, 31st is 429", async () => {
    const ip = "198.51.100.20";
    const bad = { email: uniqueEmail("rl"), password: "wrong-pass" };
    // 10 logins, 10 (invalid) registers, 10 unauthenticated claims = 30 hits
    for (let i = 0; i < 10; i++) assert.equal((await srv.api("POST", "/api/auth/login", { ip, body: bad })).status, 401);
    for (let i = 0; i < 10; i++) assert.equal((await srv.api("POST", "/api/auth/register", { ip, body: {} })).status, 400);
    for (let i = 0; i < 10; i++) assert.equal((await srv.api("POST", "/api/auth/claim", { ip, body: bad })).status, 401);
    for (const [path, body] of [["/api/auth/login", bad], ["/api/auth/register", {}], ["/api/auth/claim", bad]]) {
      const r = await srv.api("POST", path, { ip, body });
      assert.equal(r.status, 429, path);
      assert.ok(r.headers.get("retry-after"));
    }
    // a different client is unaffected
    assert.equal((await srv.api("POST", "/api/auth/login", { ip: "198.51.100.21", body: bad })).status, 401);
  });

  test("an IP blocked on credentials can still create a guest and use /me (separate limiters)", async () => {
    const ip = "198.51.100.30";
    for (let i = 0; i < 30; i++) await srv.api("POST", "/api/auth/login", { ip, body: { email: "a@b.c", password: "x" } });
    assert.equal((await srv.api("POST", "/api/auth/login", { ip, body: { email: "a@b.c", password: "x" } })).status, 429);
    const g = await srv.api("POST", "/api/auth/guest", { ip, body: {} });
    assert.equal(g.status, 201);
    assert.equal((await srv.api("GET", "/api/auth/me", { ip, token: g.body.token })).status, 200);
  });

  test("credential limiter runs before auth on /claim (a blocked client gets 429, not 401)", async () => {
    const ip = "198.51.100.40";
    const g = await makeGuest(srv);
    for (let i = 0; i < 30; i++) await srv.api("POST", "/api/auth/login", { ip, body: { email: "a@b.c", password: "x" } });
    const r = await srv.api("POST", "/api/auth/claim", { ip, token: g.token, body: { email: uniqueEmail(), password: PASSWORD } });
    assert.equal(r.status, 429);
    assert.equal((await srv.sql("select is_guest from users where id=$1", [g.id])).rows[0].is_guest, true);
  });
});
