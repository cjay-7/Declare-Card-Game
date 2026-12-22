// Local test bot (needs a server started with NODE_ENV=test DECLARE_TEST_HOOKS=1): on its turn, puts a Queen on the deck (local test hook), draws it, discards it,
// and uses the power to swap the host's card 1 with the other bot's card 2.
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

const room = process.argv[2];
const s = io(URL_, { auth: { clientId: "swapbot-" + room } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let acting = false, turns = 0;
s.on("connect", () => s.emit("join-room", { roomId: room, playerName: "SwapBot" }));
s.on("game-state-update", async (g) => {
  if (g.gameStatus !== "playing" || acting) return;
  if (g.players[g.currentPlayerIndex]?.id !== s.id) return;
  acting = true; turns++;
  await new Promise((r) => s.emit("test:place", { roomId: room, rank: "Q", to: { deckTop: true } }, r));
  await wait(1500);
  const drawn = new Promise((r) => s.once("card-drawn", r));
  s.emit("draw-card", { roomId: room });
  const card = await drawn;
  await wait(1200);
  s.emit("discard-drawn-card", { roomId: room, cardId: (card.card || card).id });
  await wait(1500);
  s.emit("activate-power", { roomId: room, powerType: "Q" });
  await wait(1500);
  const others = g.players.filter((p) => p.id !== s.id);
  s.emit("use-power-swap", { roomId: room, card1PlayerId: others[0].id, card1Index: 0, card2PlayerId: others[1].id, card2Index: 1 });
  console.log("swapped", others[0].name, 0, others[1].name, 1);
  await wait(3000);
  acting = false;
});
setInterval(() => {}, 1000);
