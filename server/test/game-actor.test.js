import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, connected, nextEvent, collect, sleep } from "./helpers.js";

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

let seq = 0;
const roomId = () => `ga-${process.pid}-${++seq}`;

/** Two seated players (host first) with the game started; returns sockets and the room id. */
async function startedGame(n = 2) {
  const id = roomId();
  const socks = [];
  for (let i = 0; i < n; i++) {
    const s = await connected(srv.connect({ clientId: `${id}-c${i}` }));
    s.emit("join-room", { roomId: id, playerName: `P${i}` });
    await nextEvent(s, "update-players", { filter: (ps) => ps.length === i + 1 });
    socks.push(s);
  }
  const started = nextEvent(socks[0], "game-state-update", { filter: (g) => g.gameStatus === "playing" });
  socks[0].emit("start-game", { roomId: id });
  await started;
  return { id, socks };
}

describe("actor comes from the socket, not the payload", () => {
  test("a forged playerId cannot draw for the player whose turn it is", async () => {
    const { id, socks: [a, b] } = await startedGame();
    const aDrew = collect(a, "card-drawn", 600);
    const bErr = nextEvent(b, "error");
    // b claims to be a (a is current player)
    b.emit("draw-card", { roomId: id, playerId: a.id });
    assert.match((await bErr).message, /not your turn/i);
    assert.equal((await aDrew).length, 0);
  });

  test("the real current player can still draw", async () => {
    const { id, socks: [a] } = await startedGame();
    const drawn = nextEvent(a, "card-drawn");
    a.emit("draw-card", { roomId: id, playerId: "whatever-the-client-says" });
    assert.ok((await drawn).id !== undefined);
  });

  test("a socket that is not seated in the room is refused on every game event", async () => {
    const { id } = await startedGame();
    const outsider = await connected(srv.connect({ clientId: "outsider" }));
    const events = [
      "draw-card", "replace-with-drawn", "discard-drawn-card", "declare", "use-power-on-own-card",
      "activate-power", "skip-power", "use-power-on-opponent-card", "use-power-swap",
      "confirm-king-power-swap", "cancel-king-power-swap", "leave-room", "eliminate-card",
      "complete-elimination-card-give",
    ];
    const updates = collect(outsider, "game-state-update", 800);
    for (const ev of events) {
      const err = nextEvent(outsider, "error");
      outsider.emit(ev, { roomId: id, playerId: "anything", eliminatingPlayerId: "anything", cardId: "0", selectedCardIndex: 0 });
      assert.match((await err).message, /not seated/i, ev);
    }
    assert.equal((await updates).length, 0);
  });

  test("malformed payloads do not crash the server", async () => {
    const { id, socks: [a] } = await startedGame();
    for (const bad of [null, undefined, 5, "x", {}, { roomId: 5 }, { roomId: "__proto__" }, { roomId: "constructor" }]) {
      a.emit("draw-card", bad);
      a.emit("eliminate-card", bad);
      a.emit("return-to-lobby", bad);
      a.emit("start-game", bad);
    }
    await sleep(300);
    const drawn = nextEvent(a, "card-drawn");
    a.emit("draw-card", { roomId: id });
    assert.ok(await drawn);
  });
});

describe("lobby control", () => {
  test("a non-host cannot send a running game back to the lobby; the host can", async () => {
    const { id, socks: [host, guest] } = await startedGame();
    const err = nextEvent(guest, "error");
    guest.emit("return-to-lobby", { roomId: id });
    assert.match((await err).message, /host/i);

    const back = nextEvent(host, "game-state-update", { filter: (g) => g.gameStatus === "waiting" });
    host.emit("return-to-lobby", { roomId: id });
    assert.equal((await back).gameStatus, "waiting");
  });

  test("start-game cannot redeal a game in progress", async () => {
    const { id, socks: [host] } = await startedGame();
    const err = nextEvent(host, "error");
    host.emit("start-game", { roomId: id });
    assert.match((await err).message, /already in progress/i);
  });
});

describe("elimination card give", () => {
  test("is refused when no elimination is pending for the sender", async () => {
    const { id, socks: [a, b] } = await startedGame();
    for (const s of [a, b]) {
      const err = nextEvent(s, "error");
      s.emit("complete-elimination-card-give", {
        roomId: id, eliminatingPlayerId: a.id, cardOwnerId: b.id, selectedCardIndex: 0, targetCardIndex: 99,
        eliminatedCard: { rank: "K" },
      });
      assert.match((await err).message, /no elimination/i);
    }
  });
});
