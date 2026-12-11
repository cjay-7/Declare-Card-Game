import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, connected, nextEvent } from "./helpers.js";

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

let seq = 0;

async function startedGame(tag) {
  const id = `ag-${process.pid}-${++seq}`;
  const socks = [];
  for (let i = 0; i < 2; i++) {
    const s = await connected(srv.connect({ clientId: `${id}-c${i}` }));
    s.emit("join-room", { roomId: id, playerName: `${tag}${i}` });
    await nextEvent(s, "update-players", { filter: (ps) => ps.length === i + 1 });
    socks.push(s);
  }
  const started = nextEvent(socks[0], "game-state-update", { filter: (g) => g.gameStatus === "playing" });
  socks[0].emit("start-game", { roomId: id });
  await started;
  return { id, socks };
}

const ask = async (clientId) => {
  const s = await connected(srv.connect({ clientId }));
  const answer = nextEvent(s, "active-game");
  s.emit("get-active-game");
  return answer;
};

describe("get-active-game", () => {
  test("a player who left the page (new socket, same browser) is pointed at their running game", async () => {
    const { id, socks: [a] } = await startedGame("Ann");
    a.close();
    const game = await ask(`${id}-c0`);
    assert.deepEqual(game, { roomId: id, playerName: "Ann0", playerCount: 2 });
  });

  test("a browser with no seat gets null", async () => {
    await startedGame("None");
    assert.equal(await ask("someone-else"), null);
  });

  test("a socket with no clientId gets null", async () => {
    const s = await connected(srv.connect({}));
    const answer = nextEvent(s, "active-game");
    s.emit("get-active-game");
    assert.equal(await answer, null);
  });

  test("a game that has not started is not 'active'", async () => {
    const id = `ag-wait-${process.pid}`;
    const s = await connected(srv.connect({ clientId: `${id}-c` }));
    s.emit("join-room", { roomId: id, playerName: "Waiting" });
    await nextEvent(s, "update-players");
    assert.equal(await ask(`${id}-c`), null);
  });

  test("it never reveals another browser's game", async () => {
    const { id } = await startedGame("Priv");
    assert.equal(await ask(`${id}-c0-but-not-really`), null);
    assert.equal(await ask("__proto__"), null);
  });

  test("leaving a running game keeps the seat, so the lobby still offers Rejoin", async () => {
    const { id, socks: [a, b] } = await startedGame("Left");
    // leave-room mid-game only marks the player disconnected; the game goes on without them
    a.emit("leave-room", { roomId: id, playerId: a.id });
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(await ask(`${id}-c0`), { roomId: id, playerName: "Left0", playerCount: 2 });
    assert.equal((await ask(`${id}-c1`)).roomId, id, "the other player is unaffected");
    b.close();
  });

  test("once the game has ended it is no longer active", async () => {
    const { id, socks: [a] } = await startedGame("End");
    const ended = nextEvent(a, "game-state-update", { filter: (g) => g.gameStatus === "waiting" });
    a.emit("return-to-lobby", { roomId: id });
    await ended;
    assert.equal(await ask(`${id}-c0`), null);
  });
});
