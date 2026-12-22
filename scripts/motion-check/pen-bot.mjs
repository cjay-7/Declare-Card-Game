// Local test bot (needs a server started with NODE_ENV=test DECLARE_TEST_HOOKS=1): one bot that makes a wrong elimination as soon as the pile has a card (to get a penalty).
import { createRequire } from "module";
import path from "path";
import { fileURLToPath } from "url";
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../client/package.json"));
const { io } = require("socket.io-client");
const URL_ = process.env.DECLARE_URL || "http://localhost:4000";
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(URL_)) {
  console.error("Refusing to connect to " + URL_ + ": local test servers only.");
  process.exit(1);
}

const [room, times] = [process.argv[2], Number(process.argv[3] || 1)];
const s = io(URL_, { auth: { clientId: "penbot-" + room } });
let done = 0, lastTop = null;
s.on("connect", () => s.emit("join-room", { roomId: room, playerName: "PenBot" }));
s.on("game-state-update", (g) => {
  if (g.gameStatus !== "playing" || done >= times) return;
  const top = g.discardPile?.[g.discardPile.length - 1];
  if (!top || g.eliminationUsedThisRound || top.id === lastTop) return;
  const me = g.players.find((p) => p.id === s.id);
  const pick = me?.hand?.find((c) => c && (!c.rank || c.rank !== top.rank));
  if (!pick) return;
  lastTop = top.id; done++;
  setTimeout(() => s.emit("eliminate-card", { roomId: room, playerId: s.id, cardId: pick.id }), 300);
  console.log("tried elimination", pick.rank, "vs", top.rank);
});
setInterval(() => {}, 1000);
