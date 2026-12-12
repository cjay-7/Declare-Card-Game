import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, connected, nextEvent, collect } from "./helpers.js";

const FULL = "This table is full (6 players max)";

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

let roomSeq = 0;
const room = () => `cap-${process.pid}-${++roomSeq}`;

// Seats `n` players (clientIds `${tag}-0..n-1`) one at a time; returns their sockets.
async function seat(roomId, n, tag) {
  const socks = [];
  for (let i = 0; i < n; i++) {
    const s = await connected(srv.connect({ clientId: `${tag}-${i}` }));
    s.emit("join-room", { roomId, playerName: `P${i}` });
    await nextEvent(s, "update-players", { filter: (p) => p.length === i + 1 });
    socks.push(s);
  }
  return socks;
}

describe("table cap (6 players)", () => {
  test("six players can join; the 7th is rejected and the table stays at 6", async () => {
    const r = room();
    const socks = await seat(r, 6, "a");

    const seventh = await connected(srv.connect({ clientId: "a-6" }));
    const err = nextEvent(seventh, "error");
    const broadcasts = collect(socks[0], "update-players", 600);
    seventh.emit("join-room", { roomId: r, playerName: "Seventh" });
    assert.deepEqual(await err, { message: FULL });
    const got = await broadcasts;
    assert.equal(got.length, 0, "a rejected join must not broadcast a new player list");

    // authoritative count: a seated player re-joining receives the current list
    const again = await connected(srv.connect({ clientId: "a-0" }));
    const list = nextEvent(again, "update-players");
    again.emit("join-room", { roomId: r, playerName: "P0" });
    assert.equal((await list).length, 6);
  });

  test("a seated player (same clientId) can reconnect while the table is full", async () => {
    const r = room();
    await seat(r, 6, "b");

    const back = await connected(srv.connect({ clientId: "b-3" }));
    const errors = collect(back, "error", 600);
    const list = nextEvent(back, "update-players");
    back.emit("join-room", { roomId: r, playerName: "P3" });
    const players = await list;
    assert.equal(players.length, 6);
    assert.equal(players.filter((p) => p.name === "P3").length, 1, "no duplicate seat");
    assert.deepEqual(await errors, []);
  });

  test("another room is unaffected by a full table", async () => {
    const full = room();
    const other = room();
    await seat(full, 6, "c");

    const s = await connected(srv.connect({ clientId: "c-other" }));
    const errors = collect(s, "error", 600);
    const list = nextEvent(s, "update-players");
    s.emit("join-room", { roomId: other, playerName: "Solo" });
    assert.equal((await list).length, 1);
    assert.deepEqual(await errors, []);
  });
});
