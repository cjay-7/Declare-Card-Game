// ender.mjs - layout-check helper: joins as BotN and declares on its turn.
//
// Joins <room> as <BotN> and, when the game is playing and it is this bot's
// turn, sends a declare (with no declared ranks) and exits. Gives up with
// exit code 2 after 8 seconds if it never gets a turn.
//
// Usage (from the repo's client directory):
//   cd client && node ../scripts/layout-check/ender.mjs <room> <BotN>
//   e.g. node ../scripts/layout-check/ender.mjs ABCD Bot2
// Optional env: SERVER_URL (default http://localhost:4000)
//
// Import resolution: createRequire anchored at process.cwd()/package.json
// (see bots.mjs).
import { createRequire } from "module";
import path from "path";
const require = createRequire(path.join(process.cwd(), "package.json"));
const { io } = require("socket.io-client");
const SERVER = process.env.SERVER_URL || "http://localhost:4000";
const [room, name] = [process.argv[2], process.argv[3]];
const s = io(SERVER, { auth: { clientId: "bot-" + room + name.replace("Bot", "") } });
let done = false;
s.on("connect", () => s.emit("join-room", { roomId: room, playerName: name }));
s.on("game-state-update", (g) => {
  if (done || g.gameStatus !== "playing") return;
  const cur = g.players[g.currentPlayerIndex];
  if (cur?.id === s.id) { done = true; s.emit("declare", { roomId: room, playerId: s.id, declaredRanks: [] }); setTimeout(() => process.exit(0), 800); }
});
setTimeout(() => process.exit(2), 8000);
