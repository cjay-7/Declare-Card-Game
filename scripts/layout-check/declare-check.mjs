// declare-check.mjs - layout-check helper: two-player declare round trip.
//
// Creates its own random room ("DECL<n>"), seats Alice and Bob, starts the
// game, has the current player declare their true ranks, and prints one JSON
// line when the round ends:
//   { lastAction, declarerRoundScore, handSum, penalty, winners }
// penalty = declarerRoundScore - handSum (expected 0 for a correct declare).
// Exits 1 on timeout (15s). Does not need an existing room.
//
// Usage (from the repo's client directory):
//   cd client && node ../scripts/layout-check/declare-check.mjs
// Optional env: SERVER_URL (default http://localhost:4000)
//
// Import resolution: createRequire anchored at process.cwd()/package.json
// (see bots.mjs).
import { createRequire } from "module";
import path from "path";
const require = createRequire(path.join(process.cwd(), "package.json"));
const { io } = require("socket.io-client");
const SERVER = process.env.SERVER_URL || "http://localhost:4000";
const room = "DECL" + Date.now() % 100000;
const mk = (name) => io(SERVER);
const a = mk(), b = mk();
let started = false, declared = false, done = false;
const result = { valid: null };
function onState(me) {
  return (g) => {
    if (g.gameStatus === "playing" && !declared) {
      const cur = g.players[g.currentPlayerIndex];
      if (cur?.id === me.id) {
        declared = true;
        const ranks = cur.hand.filter(Boolean).map((c) => c.rank);
        console.log("declaring true ranks:", ranks.join(","));
        me.emit("declare", { roomId: room, playerId: me.id, declaredRanks: ranks });
      }
    }
    if (g.gameStatus === "ended" && !done) {
      done = true;
      const d = g.players.find((p) => p.id === g.declarer);
      const handSum = d.hand.filter(Boolean).reduce((s, c) => s + (c.rank === "K" ? (c.suit === "hearts" || c.suit === "diamonds" ? 0 : 13) : c.value), 0);
      console.log(JSON.stringify({ lastAction: g.lastAction, declarerRoundScore: d.roundScore, handSum, penalty: d.roundScore - handSum, winners: g.players.filter(p => p.isWinner).map(p => p.name) }));
      process.exit(0);
    }
  };
}
a.on("connect", () => a.emit("join-room", { roomId: room, playerName: "Alice" }));
b.on("connect", () => setTimeout(() => b.emit("join-room", { roomId: room, playerName: "Bob" }), 300));
a.on("game-state-update", onState(a));
b.on("game-state-update", onState(b));
a.on("update-players", (p) => { if (p.length === 2 && !started) { started = true; setTimeout(() => a.emit("start-game", { roomId: room }), 300); } });
setTimeout(() => { console.log("TIMEOUT"); process.exit(1); }, 15000);
