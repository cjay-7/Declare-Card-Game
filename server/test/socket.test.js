import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, connected, nextEvent, collect, sleep, makeGuest, registerUser, claim, mw } from "./helpers.js";

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

let roomSeq = 0;
const room = () => `room-${process.pid}-${++roomSeq}`;

// Make `a` and `b` (registered) accepted friends so /friends reports presence
async function befriend(a, b) {
  const add = await srv.api("POST", "/api/friends/add", { token: a.token, body: { friendCode: b.friendCode } });
  assert.equal(add.status, 200);
  const pending = await srv.api("GET", "/api/friends/requests", { token: b.token });
  const ok = await srv.api("POST", "/api/friends/respond", { token: b.token, body: { id: pending.body[0].id, status: "accepted" } });
  assert.equal(ok.status, 200);
}
const isOnline = async (viewer, friendId) => {
  const r = await srv.api("GET", "/api/friends", { token: viewer.token });
  return r.body.find((f) => f.friend_id === friendId)?.isOnline;
};

describe("socket handshake", () => {
  test("connects with a guest token, with no token, and with a garbage token", async () => {
    const g = await makeGuest(srv);
    await connected(srv.connect({ token: g.token, clientId: "c-guest" }));
    await connected(srv.connect({ clientId: "c-anon" }));
    await connected(srv.connect({ token: "garbage", clientId: "c-bad" }));
  });

  test("a purpose token in the handshake is not an identity", async () => {
    const a = await registerUser(srv, { displayName: "Ann" });
    const b = await registerUser(srv, { displayName: "Ben" });
    await befriend(a, b);
    const pt = mw.signPurposeToken("google-link", { userId: b.id }, "10m");
    await connected(srv.connect({ token: pt, clientId: "c-purpose" }));
    assert.equal(await isOnline(a, b.id), false);
  });
});

describe("presence and stale guest tokens", () => {
  test("a stale (post-claim) guest token gets NO presence; the new token does", async () => {
    const a = await registerUser(srv, { displayName: "Anna" });
    const g = await makeGuest(srv, "Gina");
    const c = await claim(srv, g.token, { displayName: "Gina Real" });
    assert.equal(c.status, 200);
    const b = { ...c.body.user, token: c.body.token };
    await befriend(a, b);

    assert.equal(await isOnline(a, b.id), false);

    // stale token: socket still connects (guest fallback) but is unauthenticated
    const stale = await connected(srv.connect({ token: g.token, clientId: "c-stale" }));
    await sleep(150);
    assert.equal(await isOnline(a, b.id), false, "stale guest token must not register presence");

    const fresh = await connected(srv.connect({ token: b.token, clientId: "c-fresh" }));
    await sleep(150);
    assert.equal(await isOnline(a, b.id), true, "current token registers presence");

    fresh.close();
    await sleep(200);
    assert.equal(await isOnline(a, b.id), false, "presence removed on disconnect");
    stale.close();
  });
});

describe("send-game-invite", () => {
  test("registered -> registered delivers; guest and unauthenticated senders deliver nothing", async () => {
    const sender = await registerUser(srv, { displayName: "Sender" });
    const target = await registerUser(srv, { displayName: "Target" });
    const guest = await makeGuest(srv, "Guesty");

    const tSock = await connected(srv.connect({ token: target.token, clientId: "t1" }));
    const sSock = await connected(srv.connect({ token: sender.token, clientId: "s1" }));
    const gSock = await connected(srv.connect({ token: guest.token, clientId: "g1" }));
    const aSock = await connected(srv.connect({ clientId: "a1" }));
    await sleep(100);

    // positive control
    const gotP = nextEvent(tSock, "game-invite");
    sSock.emit("send-game-invite", { roomId: "R-ok", toUserId: target.id });
    const inv = await gotP;
    assert.equal(inv.roomId, "R-ok");
    assert.equal(inv.fromUserId, sender.id);
    assert.equal(inv.fromDisplayName, "Sender");

    // guest + anonymous senders: nothing arrives
    const got = collect(tSock, "game-invite", 600);
    gSock.emit("send-game-invite", { roomId: "R-guest", toUserId: target.id });
    aSock.emit("send-game-invite", { roomId: "R-anon", toUserId: target.id });
    assert.deepEqual(await got, []);
  });

  test("a stale guest token cannot send invites (treated as unauthenticated)", async () => {
    const target = await registerUser(srv, { displayName: "Target2" });
    const g = await makeGuest(srv, "Soon Real");
    const c = await claim(srv, g.token);
    const tSock = await connected(srv.connect({ token: target.token, clientId: "t2" }));
    const stale = await connected(srv.connect({ token: g.token, clientId: "stale2" }));
    await sleep(100);
    const got = collect(tSock, "game-invite", 600);
    stale.emit("send-game-invite", { roomId: "R-stale", toUserId: target.id });
    assert.deepEqual(await got, []);

    // sanity: the claimed account's NEW token can send
    const fresh = await connected(srv.connect({ token: c.body.token, clientId: "fresh2" }));
    const gotP = nextEvent(tSock, "game-invite");
    fresh.emit("send-game-invite", { roomId: "R-fresh", toUserId: target.id });
    assert.equal((await gotP).roomId, "R-fresh");
  });

  test("claiming while connected upgrades the LIVE socket (no reconnect needed)", async () => {
    const target = await registerUser(srv, { displayName: "Target3" });
    const g = await makeGuest(srv, "Mid Game");
    const tSock = await connected(srv.connect({ token: target.token, clientId: "t3" }));
    const gSock = await connected(srv.connect({ token: g.token, clientId: "g3" }));
    await sleep(100);

    let got = collect(tSock, "game-invite", 400);
    gSock.emit("send-game-invite", { roomId: "R-before", toUserId: target.id });
    assert.deepEqual(await got, [], "blocked while still a guest");

    const c = await claim(srv, g.token, { displayName: "Mid Game Saved", clientId: "g3" });
    assert.equal(c.status, 200);

    const gotP = nextEvent(tSock, "game-invite");
    gSock.emit("send-game-invite", { roomId: "R-after", toUserId: target.id });
    const inv = await gotP;
    assert.equal(inv.roomId, "R-after");
    assert.equal(inv.fromDisplayName, "Mid Game Saved", "socket picked up the new display name");
    assert.equal(inv.fromUserId, g.id);
  });

  test("a socket opened with a leaked guest token (different clientId) is NOT upgraded by the owner's claim", async () => {
    const target = await registerUser(srv, { displayName: "Target3b" });
    const g = await makeGuest(srv, "Victim Guest");
    const tSock = await connected(srv.connect({ token: target.token, clientId: "t3b" }));
    const owner = await connected(srv.connect({ token: g.token, clientId: "owner3b" }));
    const attacker = await connected(srv.connect({ token: g.token, clientId: "attacker3b" }));
    await sleep(100);

    const c = await claim(srv, g.token, { displayName: "Saved Victim", clientId: "owner3b" });
    assert.equal(c.status, 200);

    // The owner's own socket is upgraded
    const ownerGot = nextEvent(tSock, "game-invite");
    owner.emit("send-game-invite", { roomId: "R-owner", toUserId: target.id });
    assert.equal((await ownerGot).roomId, "R-owner");

    // The socket that joined with the leaked token stays a restricted guest
    const got = collect(tSock, "game-invite", 500);
    attacker.emit("send-game-invite", { roomId: "R-attacker", toUserId: target.id });
    assert.deepEqual(await got, [], "attacker socket must not act as the claimed account");
  });

  test("invite payload validation: missing roomId/toUserId and offline targets are ignored", async () => {
    const sender = await registerUser(srv, { displayName: "Sender4" });
    const target = await registerUser(srv, { displayName: "Target4" });
    const tSock = await connected(srv.connect({ token: target.token, clientId: "t4" }));
    const sSock = await connected(srv.connect({ token: sender.token, clientId: "s4" }));
    await sleep(100);
    const got = collect(tSock, "game-invite", 400);
    sSock.emit("send-game-invite", { toUserId: target.id });
    sSock.emit("send-game-invite", { roomId: "x" });
    sSock.emit("send-game-invite", { roomId: "x", toUserId: "00000000-0000-0000-0000-000000000000" });
    assert.deepEqual(await got, []);
  });
});

describe("rooms, seats and clientId rejoin", () => {
  test("a clientId rejoin after reconnect takes the SAME seat (no duplicate), new socket id bound", async () => {
    const r = room();
    const alice = await connected(srv.connect({ clientId: "seat-alice" }));
    const bob = await connected(srv.connect({ clientId: "seat-bob" }));
    alice.emit("join-room", { roomId: r, playerName: "Alice" });
    await nextEvent(alice, "update-players");
    bob.emit("join-room", { roomId: r, playerName: "Bob" });
    const both = await nextEvent(bob, "update-players", { filter: (p) => p.length === 2 });
    assert.deepEqual(both.map((p) => p.name), ["Alice", "Bob"]);
    assert.equal(both[0].isHost, true);
    const oldAliceId = both[0].id;

    // "reload": drop the connection, reconnect with the same clientId
    alice.close();
    await nextEvent(bob, "update-players", { filter: (p) => p.find((x) => x.name === "Alice")?.connected === false }).catch(() => {});
    const alice2 = await connected(srv.connect({ clientId: "seat-alice" }));
    const rejoined = nextEvent(bob, "update-players", { filter: (p) => p.find((x) => x.name === "Alice")?.id === alice2.id });
    alice2.emit("join-room", { roomId: r, playerName: "Alice" });
    const players = await rejoined;
    assert.equal(players.length, 2, "no duplicate seat");
    const seat = players.find((p) => p.name === "Alice");
    assert.equal(seat.id, alice2.id);
    assert.notEqual(seat.id, oldAliceId);
    assert.equal(seat.isHost, true, "host seat preserved");
    assert.equal(seat.connected, true);
  });

  test("a different clientId does NOT inherit the seat; it gets its own", async () => {
    const r = room();
    const a = await connected(srv.connect({ clientId: "own-a" }));
    const b = await connected(srv.connect({ clientId: "own-b" }));
    a.emit("join-room", { roomId: r, playerName: "A" });
    await nextEvent(a, "update-players");
    a.close();
    b.emit("join-room", { roomId: r, playerName: "B" });
    const players = await nextEvent(b, "update-players", { filter: (p) => p.some((x) => x.name === "B") });
    assert.equal(players.length, 2);
    assert.equal(players.find((p) => p.name === "B").isHost, false);
  });

  test("an over-long clientId (>100) is ignored: two connections get two seats", async () => {
    const r = room();
    const long = "x".repeat(101);
    const a = await connected(srv.connect({ clientId: long }));
    const b = await connected(srv.connect({ clientId: long }));
    a.emit("join-room", { roomId: r, playerName: "L1" });
    await nextEvent(a, "update-players");
    b.emit("join-room", { roomId: r, playerName: "L2" });
    const players = await nextEvent(b, "update-players", { filter: (p) => p.length === 2 });
    assert.equal(players.length, 2);
  });

  test("clientId is never leaked in the broadcast player list", async () => {
    const r = room();
    const a = await connected(srv.connect({ clientId: "secret-client-id" }));
    a.emit("join-room", { roomId: r, playerName: "Priv" });
    const players = await nextEvent(a, "update-players");
    assert.equal(JSON.stringify(players).includes("secret-client-id"), false);
  });

  test("guests and anonymous sockets can join a room and play (no account needed)", async () => {
    const r = room();
    const g = await makeGuest(srv, "Swift Guest");
    const gs = await connected(srv.connect({ token: g.token, clientId: "room-g" }));
    const an = await connected(srv.connect({ clientId: "room-anon" }));
    gs.emit("join-room", { roomId: r, playerName: g.displayName });
    an.emit("join-room", { roomId: r, playerName: "Anon" });
    const players = await nextEvent(an, "update-players", { filter: (p) => p.length === 2 });
    assert.deepEqual(players.map((p) => p.name).sort(), ["Anon", "Swift Guest"]);
  });

  test("join-room without roomId or playerName errors", async () => {
    const s = await connected(srv.connect({ clientId: "bad-join" }));
    const err = nextEvent(s, "error");
    s.emit("join-room", { roomId: "", playerName: "x" });
    assert.match((await err).message, /Missing/);
  });

  test("REST rename propagates to the live seat in the room", async () => {
    const r = room();
    const g = await makeGuest(srv, "Before Rename");
    const gs = await connected(srv.connect({ token: g.token, clientId: "rn-g" }));
    const other = await connected(srv.connect({ clientId: "rn-o" }));
    gs.emit("join-room", { roomId: r, playerName: g.displayName });
    other.emit("join-room", { roomId: r, playerName: "Watcher" });
    await nextEvent(other, "update-players", { filter: (p) => p.length === 2 });

    const seen = nextEvent(other, "update-players", { filter: (p) => p.some((x) => x.name === "After Rename") });
    const res = await srv.api("PATCH", "/api/profile/display-name", { token: g.token, body: { displayName: "After Rename" } });
    assert.equal(res.status, 200);
    const players = await seen;
    assert.equal(players.length, 2);
    assert.equal(players.filter((p) => p.name === "After Rename").length, 1);
  });
});
