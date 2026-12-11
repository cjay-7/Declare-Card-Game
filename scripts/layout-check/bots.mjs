// bots.mjs - layout-check helper: seats N socket.io bots in a room.
//
// Each bot joins the room as "Bot<i>" (i = 1..N). A bot only declares on its
// own turn, and only once the flag file exists, so the flag file is the
// "end the game now" switch. Run it while the server is up; it keeps running
// until you kill it by pid.
//
// Usage (from the repo's client directory, so socket.io-client resolves from
// client/node_modules):
//   cd client && node ../scripts/layout-check/bots.mjs <room> <n> <flagfile>
// Optional env: SERVER_URL (default http://localhost:4000)
//
// Import resolution: createRequire is anchored at process.cwd()/package.json,
// so it works when run from client/ and does not depend on this file's location.
import { createRequire } from "module";
import path from "path";
import fs from "fs";
const require = createRequire(path.join(process.cwd(), "package.json"));
const { io } = require("socket.io-client");
const SERVER = process.env.SERVER_URL || "http://localhost:4000";
const [room, n, flag] = [process.argv[2], Number(process.argv[3]), process.argv[4]];
for (let i = 1; i <= n; i++) {
  const s = io(SERVER, { auth: { clientId: "bot-" + room + i } });
  s.on("connect", () => s.emit("join-room", { roomId: room, playerName: "Bot" + i }));
  s.on("game-state-update", (g) => {
    if (g.gameStatus !== "playing" || !fs.existsSync(flag)) return;
    if (g.players[g.currentPlayerIndex]?.id === s.id) s.emit("declare", { roomId: room, playerId: s.id, declaredRanks: [] });
  });
}
setInterval(() => {}, 1000);
