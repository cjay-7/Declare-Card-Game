import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, makeGuest, registerUser, claim } from "./helpers.js";

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

const GUEST_ROUTES = [
  ["GET", "/api/friends"],
  ["GET", "/api/friends/requests"],
  ["GET", "/api/friends/notifications"],
  ["POST", "/api/friends/notifications/read", {}],
  ["POST", "/api/friends/add", { friendCode: "ABCDEF" }],
  ["POST", "/api/friends/respond", { id: "x", status: "accepted" }],
];

describe("guests are blocked from friends", () => {
  test("every friends endpoint is 403 GUEST_NOT_ALLOWED for a guest", async () => {
    const g = await makeGuest(srv);
    for (const [method, path, body] of GUEST_ROUTES) {
      const r = await srv.api(method, path, { token: g.token, body });
      assert.equal(r.status, 403, `${method} ${path}`);
      assert.equal(r.body.code, "GUEST_NOT_ALLOWED", `${method} ${path}`);
    }
  });

  test("unauthenticated is 401 (not 403) on every friends endpoint", async () => {
    for (const [method, path, body] of GUEST_ROUTES) {
      const r = await srv.api(method, path, { body });
      assert.equal(r.status, 401, `${method} ${path}`);
    }
  });

  test("a registered user is allowed (200)", async () => {
    const u = await registerUser(srv);
    const r = await srv.api("GET", "/api/friends", { token: u.token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, []);
  });

  test("403 flips to 200 immediately after claim (DB-checked, not token-checked)", async () => {
    const g = await makeGuest(srv);
    assert.equal((await srv.api("GET", "/api/friends", { token: g.token })).status, 403);
    const c = await claim(srv, g.token);
    assert.equal(c.status, 200);
    const r = await srv.api("GET", "/api/friends", { token: c.body.token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, []);
  });

  test("a guest whose DB row is re-flagged is blocked even with an old non-guest-looking token", async () => {
    // Token says isGuest:false but the row is a guest: the DB wins.
    const g = await makeGuest(srv);
    const { signToken } = await import("../src/authMiddleware.js");
    const forged = signToken({ userId: g.id, displayName: g.displayName, isGuest: false });
    const r = await srv.api("GET", "/api/friends", { token: forged });
    assert.equal(r.status, 403);
  });
});

describe("guests are invisible to lookups", () => {
  test("friend-code lookup of a guest is 404 (even if a code were forced onto the row)", async () => {
    const reg = await registerUser(srv, { displayName: "Finder" });
    const g = await makeGuest(srv, "Hidden Guest");
    await srv.sql("update users set friend_code='GST123' where id=$1", [g.id]);
    const r = await srv.api("POST", "/api/friends/add", { token: reg.token, body: { friendCode: "GST123" } });
    assert.equal(r.status, 404);
    assert.equal((await srv.sql("select count(*)::int n from friendships where addressee_id=$1", [g.id])).rows[0].n, 0);
  });

  test("display-name lookup never matches a guest", async () => {
    const reg = await registerUser(srv, { displayName: "Finder2" });
    await makeGuest(srv, "OnlyAGuest");
    const r = await srv.api("POST", "/api/friends/add", { token: reg.token, body: { displayName: "onlyaguest" } });
    assert.equal(r.status, 404);
  });

  test("a guest and a registered user sharing a display name: lookup finds only the registered one", async () => {
    const reg = await registerUser(srv, { displayName: "Finder3" });
    await makeGuest(srv, "Twin Name");
    const target = await registerUser(srv, { displayName: "Twin Name" });
    const r = await srv.api("POST", "/api/friends/add", { token: reg.token, body: { displayName: "twin name" } });
    assert.equal(r.status, 200);
    const row = (await srv.sql("select addressee_id from friendships where requester_id=$1", [reg.id])).rows[0];
    assert.equal(row.addressee_id, target.id);
  });
});

describe("friend flow between registered users", () => {
  test("add by friend code (case-insensitive), accept, list", async () => {
    const a = await registerUser(srv, { displayName: "Alice" });
    const b = await registerUser(srv, { displayName: "Bob" });
    const add = await srv.api("POST", "/api/friends/add", { token: a.token, body: { friendCode: ` ${b.friendCode.toLowerCase()} ` } });
    assert.equal(add.status, 200);
    const dup = await srv.api("POST", "/api/friends/add", { token: a.token, body: { friendCode: b.friendCode } });
    assert.equal(dup.status, 409);

    const pending = await srv.api("GET", "/api/friends/requests", { token: b.token });
    assert.equal(pending.body.length, 1);
    const notifs = await srv.api("GET", "/api/friends/notifications", { token: b.token });
    assert.equal(notifs.body.length, 1);

    const ok = await srv.api("POST", "/api/friends/respond", { token: b.token, body: { id: pending.body[0].id, status: "accepted" } });
    assert.equal(ok.status, 200);
    const list = await srv.api("GET", "/api/friends", { token: a.token });
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].isOnline, false);
  });

  test("cannot add yourself; unknown code 404; empty body 400", async () => {
    const a = await registerUser(srv);
    assert.equal((await srv.api("POST", "/api/friends/add", { token: a.token, body: { friendCode: a.friendCode } })).status, 400);
    assert.equal((await srv.api("POST", "/api/friends/add", { token: a.token, body: { friendCode: "NOPE22" } })).status, 404);
    assert.equal((await srv.api("POST", "/api/friends/add", { token: a.token, body: {} })).status, 400);
  });

  test("respond validates its input", async () => {
    const a = await registerUser(srv);
    assert.equal((await srv.api("POST", "/api/friends/respond", { token: a.token, body: { id: "x", status: "maybe" } })).status, 400);
    assert.equal((await srv.api("POST", "/api/friends/respond", { token: a.token, body: {} })).status, 400);
  });

  // BUG (low): friendCode/displayName are not type-checked before `.trim()` / SQL, so a
  // non-string friendCode throws inside the async handler and surfaces as a 500 instead of 400.
  // routes/friends.js: POST /add -> `friendCode.trim()`.
  test("non-string friendCode should be 400, not 500", async () => {
    const a = await registerUser(srv);
    for (const friendCode of [123456, ["ABCDEF"], { a: 1 }]) {
      const r = await srv.api("POST", "/api/friends/add", { token: a.token, body: { friendCode } });
      assert.equal(r.status, 400, JSON.stringify(friendCode));
    }
  });
});
