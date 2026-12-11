import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, makeGuest, registerUser, claim, decodeJwt, mw } from "./helpers.js";

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

const rename = (token, displayName, extra = {}) =>
  srv.api("PATCH", "/api/profile/display-name", { token, body: { displayName }, ...extra });

describe("PATCH /api/profile/display-name", () => {
  test("401 without a token or with a bad one", async () => {
    const r = await srv.api("PATCH", "/api/profile/display-name", { body: { displayName: "X" } });
    assert.equal(r.status, 401);
    assert.equal((await rename("garbage", "X")).status, 401);
  });

  test("400 for missing, non-string, blank, too long and control-character names", async () => {
    const u = await registerUser(srv);
    const bad = [
      undefined,
      null,
      42,
      true,
      ["x"],
      { a: 1 },
      "",
      "   ",
      "\t\n ",
      "x".repeat(31),
      "  " + "y".repeat(31) + "  ",
      "bad\nname",
      "bad\u0000name",
      "bad\u0007name",
      "bad\u007fname",
      "bad\u0085name",
      "bad name",
      "bad name",
    ];
    for (const name of bad) {
      const r = name === undefined
        ? await srv.api("PATCH", "/api/profile/display-name", { token: u.token, body: {} })
        : await rename(u.token, name);
      assert.equal(r.status, 400, JSON.stringify(name));
      assert.equal(typeof r.body.error, "string");
    }
    const me = await srv.api("GET", "/api/auth/me", { token: u.token });
    assert.equal(me.body.displayName, u.displayName, "failed renames change nothing");
  });

  test("exactly 30 chars is accepted; surrounding whitespace is trimmed", async () => {
    const u = await registerUser(srv);
    const r30 = await rename(u.token, "z".repeat(30));
    assert.equal(r30.status, 200);
    assert.equal(r30.body.user.displayName, "z".repeat(30));
    const t = await rename(u.token, "   Padded Name \t");
    assert.equal(t.status, 200);
    assert.equal(t.body.user.displayName, "Padded Name");
  });

  test("returns the user and a NEW token that works; /me reflects the rename", async () => {
    const u = await registerUser(srv, { displayName: "Before" });
    const r = await rename(u.token, "After");
    assert.equal(r.status, 200);
    assert.equal(r.body.user.id, u.id);
    assert.equal(r.body.user.displayName, "After");
    assert.equal(r.body.user.isGuest, false);
    const claims = decodeJwt(r.body.token);
    assert.equal(claims.displayName, "After");
    assert.equal(claims.userId, u.id);
    assert.equal(claims.isGuest, false);

    const me = await srv.api("GET", "/api/auth/me", { token: r.body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.displayName, "After");
    // the old token is still valid for a registered user (same id)
    assert.equal((await srv.api("GET", "/api/auth/me", { token: u.token })).status, 200);
    assert.equal((await srv.sql("select display_name from users where id=$1", [u.id])).rows[0].display_name, "After");
  });

  test("a guest can rename: stays a guest, new guest token works", async () => {
    const g = await makeGuest(srv, "GuestOld");
    const r = await rename(g.token, "GuestNew");
    assert.equal(r.status, 200);
    assert.equal(r.body.user.isGuest, true);
    assert.equal(decodeJwt(r.body.token).isGuest, true);
    const me = await srv.api("GET", "/api/auth/me", { token: r.body.token });
    assert.equal(me.body.displayName, "GuestNew");
    assert.equal(me.body.isGuest, true);
  });

  test("rename survives a later claim (name is kept)", async () => {
    const g = await makeGuest(srv);
    await rename(g.token, "Renamed Guest");
    const c = await claim(srv, g.token);
    assert.equal(c.status, 200);
    assert.equal(c.body.user.displayName, "Renamed Guest");
  });

  test("a renamed user is findable by the new display name only", async () => {
    const finder = await registerUser(srv, { displayName: "Finder" });
    const u = await registerUser(srv, { displayName: "OldHandle" });
    await rename(u.token, "ShinyHandle");
    assert.equal((await srv.api("POST", "/api/friends/add", { token: finder.token, body: { displayName: "OldHandle" } })).status, 404);
    assert.equal((await srv.api("POST", "/api/friends/add", { token: finder.token, body: { displayName: "ShinyHandle" } })).status, 200);
  });

  test("stale guest token (post-claim) cannot rename", async () => {
    const g = await makeGuest(srv, "Stale");
    await claim(srv, g.token);
    assert.equal((await rename(g.token, "Nope")).status, 401);
  });

  test("purpose tokens cannot rename", async () => {
    const u = await registerUser(srv);
    const t = mw.signPurposeToken("google-link", { userId: u.id }, "10m");
    assert.equal((await rename(t, "Hax")).status, 401);
  });

  test("renames are rate limited per user: 20/hour, then 429 (other users unaffected)", async () => {
    const u = await registerUser(srv);
    const other = await registerUser(srv);
    for (let i = 0; i < 20; i++) {
      const r = await rename(u.token, `Name ${i}`);
      assert.equal(r.status, 200, `rename ${i}`);
    }
    const blocked = await rename(u.token, "One too many");
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get("retry-after"));
    // limit is keyed on user id, not IP: same IP, different user is fine
    const ok = await rename(other.token, "Fine", { ip: "10.9.9.9" });
    assert.equal(ok.status, 200);
  });
});
