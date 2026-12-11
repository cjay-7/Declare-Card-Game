// starter.mjs - layout-check helper: joins as Bot1 and starts the game.
//
// Connects, joins <room> as "Bot1", sends start-game, then exits after ~1s.
// Use it after the human player(s) and other bots are seated.
//
// Usage (from the repo's client directory):
//   cd client && node ../scripts/layout-check/starter.mjs <room>
// Optional env: SERVER_URL (default http://localhost:4000)
//
// Import resolution: createRequire anchored at process.cwd()/package.json
// (see bots.mjs).
import { createRequire } from "module";
import path from "path";
const require = createRequire(path.join(process.cwd(), "package.json"));
const { io } = require("socket.io-client");
const SERVER = process.env.SERVER_URL || "http://localhost:4000";
const room = process.argv[2];
const s = io(SERVER, { auth: { clientId: "bot-" + room + "1" } });
s.on("connect", () => { s.emit("join-room", { roomId: room, playerName: "Bot1" }); setTimeout(() => { s.emit("start-game", { roomId: room }); setTimeout(() => process.exit(0), 800); }, 600); });
