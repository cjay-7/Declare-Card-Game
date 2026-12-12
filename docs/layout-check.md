# Layout check: the whole table fits, no scrolling, no clipped card

## Purpose

Standing requirement: at 2 to 6 players, on phones, tablets and short windows, the whole table fits on screen. There is **no page scrolling**, **no card is clipped**, **no two blocks overlap**, and the opponents' cards are the size the `layoutTable` formula chose.

The table is sized by one pure function, `layoutTable(width, height, players)` in `client/src/utils/tableLayout.ts` (see "Table layout" in `DESIGN.md`). Its numbers are unit-tested (`client/src/__tests__/table/tableLayout.test.ts`), but happy-dom has no real box geometry or fonts, so whether the *rendered* page honours them is a **manual browser gate**. There is no CI job for it, and `@playwright/test` cannot be installed in this repo. Run the procedure below in a real browser (Chrome DevTools, or the Playwright MCP browser) before a redesign PR is merged, and paste the results table into the PR description.

## What is measured

The board marks its blocks with data attributes (all set in `client/src/components/GameBoard.tsx`):

| Selector | What it is |
|---|---|
| `[data-seat-block]` | one opponent: 2x2 hand plus name plate. Its `--card-w` is the formula's `cardW` |
| `[data-deck-block]` | the draw and discard piles with their captions and the chip row |
| `[data-own-panel]` | your hand panel: label, 2x2 hand, Declare. Its `--card-w` is the formula's `youCardW` |
| `.uniform-card, .revealed-card-size` | every card box (face-down and face-up) |
| `.end-panel` | the round-over results panel (side panel or bottom sheet) |
| `[data-fit]` | the board root; `data-fit` is `strict`, `phone`, `relaxed` or `overflow` (see `DESIGN.md`) |
| `.wr-seat` | a seat circle in the waiting room (decoration, but it must not be cut off) |

Checks:

1. **clipped**: a card box that lies outside the block it belongs to (`[data-seat-block]`, `[data-deck-block]`, `[data-own-panel]`) or outside the viewport, by more than 1px. Each card counts once. In the waiting room, a `.wr-seat` outside the viewport counts.
2. **overlaps**: two of the blocks above, or a block and `.end-panel` (round over), whose rectangles intersect by more than 1px on both axes. (The formula keeps an 8px gap, so any real overlap is a bug.)
3. **scrollX / scrollY**: `documentElement.scrollWidth - innerWidth` and `scrollHeight - innerHeight`. The page is one viewport; both must be 0. (The round-over list may scroll *inside* its panel on a short screen; that is not page scrolling.)
4. **opponent card width**: the measured width of the first card in each seat block against that block's `--card-w`; the largest difference is `dW`. Separately, outside round over, `formulaW` must equal the reference width for that viewport and player count (the table in `DESIGN.md`, or the comments at the end of `tableLayout.ts`) within 2px.

## Local stack

Use throwaway state only. Nothing here needs real secrets.

1. Temporary Postgres (data dir and port are arbitrary; pick a new dir):

   ```bash
   initdb -D <pgdir> -U postgres --auth=trust
   pg_ctl -D <pgdir> -o "-p 55433 -k /tmp/pgs-ns -c listen_addresses=127.0.0.1" start
   ```

2. Server (port 4000):

   ```bash
   cd server && DATABASE_URL=postgres://postgres@127.0.0.1:55433/postgres JWT_SECRET=local-test-secret PORT=4000 CLIENT_ORIGIN=http://localhost:5173 node index.js
   ```

3. Client (port 5173):

   ```bash
   cd client && npx vite --port 5173 --strictPort
   ```

   Add `?skin=classic` or `?skin=declare` to the URL to choose the card skin (remembered in `localStorage`).

4. Bots (only after the server is up). All bot scripts live in `scripts/layout-check/` and must be run from the `client/` directory so `socket.io-client` resolves from `client/node_modules`. They read the server URL from `SERVER_URL` (default `http://localhost:4000`).

   | Script | Command | What it does |
   |---|---|---|
   | `bots.mjs` | `cd client && node ../scripts/layout-check/bots.mjs <room> <n> <flagfile>` | Seats `n` bots (`Bot1`..`Botn`) with `join-room`. A bot declares on its own turn only once `<flagfile>` exists, so creating that file is the "end the game now" switch. Bots never draw or discard. Keeps running until killed. |
   | `starter.mjs` | `cd client && node ../scripts/layout-check/starter.mjs <room>` | Joins as `Bot1` and sends `start-game`, then exits. The server only starts a game for the **host** (the first player to join), so this works only when `Bot1` is the host. |
   | `ender.mjs` | `cd client && node ../scripts/layout-check/ender.mjs <room> BotN` | Joins as `BotN`, declares on its turn, exits. Exits 2 if it never gets a turn in 8s. |
   | `declare-check.mjs` | `cd client && node ../scripts/layout-check/declare-check.mjs` | Self-contained two-player declare round trip in a new room. Prints one JSON line with the round result. |

### How the bots are seated

The first player to join a room is the host and sits first in the turn order (`currentPlayerIndex` starts at 0). `bots.mjs`'s `<n>` counts bots only, not you: for a table of 4 you run `bots.mjs <room> 3 <flagfile>`.

- **Human is host (the usual way, and the one that gives "your turn")**: create the room **in the browser FIRST** (NEW ROOM), so you are the host. Then run `bots.mjs <room> <n-1> <flagfile>`. The waiting room fills as the bots join; press **Start Game** in the browser. You move first. (Do not use `starter.mjs` here: it is not the host, so the server ignores its `start-game`.)
- **A bot is host (gives "opponent's turn")**: run `bots.mjs <room> <n-1> <flagfile>` first, join the room in the browser as the last seat, then run `starter.mjs <room>` (Bot1 is the host). Bot1 moves first and the game waits for it, because bots do not play; that is the stable "opponent's turn" state.

This procedure was written from the scripts and `server/index.js` (`join-room`, `start-game`); re-confirm it against the running server when you use it.

Cleanup: stop only the processes you started, by pid (`$!` or the pid files you wrote). Then stop the temporary Postgres using the pid in `<pgdir>/postmaster.pid`, and delete `<pgdir>`. Note that `timeout` does not exist on macOS; use a kill-by-pid or `run_in_background` instead of wrapping commands in `timeout`.

## Matrix

Every cell must PASS.

- **Players**: 2, 3, 4, 5, 6 (a table holds at most 6; the server refuses a seventh). 7 to 8 players cannot be reached online (the server caps a table at 6); `layoutTableAnyCount` handles them best-effort (`fit` may be `overflow`), so report them, do not fail them.
- **Viewports** (CSS px, set with browser emulation or `resize` / `browser_resize`): 360x740, 390x844, 390x700, 360x640 (phones, the last two are short), 820x1180 (tablet portrait), 1180x820 (tablet landscape), 1280x720, 1024x600, 800x480 (short landscape), 1440x900, 1920x1080.
- **States**:
  - *your turn*: you are the host and the game just started. The deck glows with TAP TO DRAW.
  - *opponent's turn*: a bot is first, or you pass your turn (draw, then discard). The active opponent's plate is marigold.
  - *declare dialog*: your turn, Declare pressed, declaration mode open.
  - *power*: you drew a power card (7, 8, 9, 10, J, Q or K) and discarded it straight from the draw, so the Use / Skip panel covers your hand panel.
  - *game over*: the round has ended and the results panel is showing (side panel at >= 768px wide, bottom sheet below). Create the flag file and let a bot declare, or declare yourself.
  - *waiting room*: before Start Game. 2 to 6 seated; the layout always shows six seats.
- **Skins**: `?skin=declare` (default) and `?skin=classic`. The layout is shared by both skins, so Classic may be run on a reduced set (at least 390x844, 1280x720 and 360x640 at 2 and 6 players, playing and game over) as long as the Declare skin covers the whole matrix.

Full matrix for the Declare skin: 11 viewports x 5 player counts x 5 table states, plus the waiting room at 11 viewports x 2 player counts (2 and 6).

## Measuring snippet

Run this in the browser console, or through `evaluate_script` / `browser_evaluate`, on the page at each cell, after the state is reached and animations have settled. It needs no arguments.

```js
(async () => {
  await document.fonts.ready;
  const CARD = ".uniform-card, .revealed-card-size";
  const BLOCKS = "[data-seat-block], [data-deck-block], [data-own-panel]";
  const R = (el) => el.getBoundingClientRect();
  const EPS = 1;
  const outside = (r, b) =>
    r.left < b.left - EPS || r.top < b.top - EPS || r.right > b.right + EPS || r.bottom > b.bottom + EPS;
  const view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };

  // clipped: a card outside its own block or outside the viewport (each card once)
  const bad = new Set();
  const blocks = [...document.querySelectorAll(BLOCKS)];
  for (const block of blocks) {
    const b = R(block);
    for (const card of block.querySelectorAll(CARD)) if (outside(R(card), b)) bad.add(card);
  }
  for (const card of document.querySelectorAll(CARD)) if (outside(R(card), view)) bad.add(card);
  for (const seat of document.querySelectorAll(".wr-seat")) if (outside(R(seat), view)) bad.add(seat);

  // overlaps: any two blocks, or a block and the round-over panel, intersecting by more than 1px
  const boxes = blocks.map((el) => ({ el, r: R(el) }));
  const panel = document.querySelector(".end-panel");
  if (panel) boxes.push({ el: panel, r: R(panel) });
  let overlaps = 0;
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].r, c = boxes[j].r;
      const w = Math.min(a.right, c.right) - Math.max(a.left, c.left);
      const h = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
      if (w > EPS && h > EPS) overlaps++;
    }

  // opponent card width vs the formula's cardW (written to each seat block as --card-w)
  const seats = [...document.querySelectorAll("[data-seat-block]")];
  const oppW = seats.map((s) => { const c = s.querySelector(CARD); return c ? R(c).width : null; });
  const formulaW = seats.map((s) => parseFloat(getComputedStyle(s).getPropertyValue("--card-w")));
  const dW = Math.max(0, ...seats.map((_, i) => (oppW[i] == null ? 0 : Math.abs(oppW[i] - formulaW[i]))));

  return {
    vp: `${innerWidth}x${innerHeight}`,
    n: seats.length + 1,
    fit: document.querySelector("[data-fit]")?.dataset.fit ?? null,
    oppW: oppW[0] == null ? null : Math.round(oppW[0] * 10) / 10,
    formulaW: Number.isNaN(formulaW[0]) ? null : formulaW[0],
    dW: Math.round(dW * 10) / 10,
    clipped: bad.size,
    overlaps,
    scrollX: document.documentElement.scrollWidth - innerWidth,
    scrollY: document.documentElement.scrollHeight - innerHeight,
  };
})();
```

What the fields mean:

- `vp`: the viewport you set, so the row is self-describing. `n`: players, counted as seat blocks plus you (0 + 1 in the waiting room, where there are no seat blocks).
- `fit`: `strict`, `phone`, `relaxed` or `overflow` from the board's `data-fit` (null outside the table). `overflow` is a FAIL at 2 to 6 players, except at game over, where the lower card floor applies and the page must still not scroll.
- `oppW`, `formulaW`: the first opponent's measured card width and the formula's `cardW` for it. `dW` is the largest difference over all opponents.
- `clipped`, `overlaps`, `scrollX`, `scrollY`: as defined above.

**PASS** means all of: `clipped` is 0, `overlaps` is 0, `scrollX` is 0, `scrollY` is 0, `dW` is at most 2, and (outside game over and the waiting room) `formulaW` is within 2px of the reference width for that viewport and player count. In the waiting room only `clipped` (seats inside the viewport), `scrollX` and `scrollY` apply.

If a page shows no blocks at all (`n` is 1 outside the waiting room), the state was not reached: re-check by eye before accepting a PASS.

## Results table

Paste this into the PR description, one row per matrix cell (or group rows by viewport). Use `PASS` or `FAIL` (or `BEST-EFFORT` for 7 to 8 players).

```markdown
| Players | Viewport | State | Skin | vp | oppW | formulaW | dW | fit | clipped | overlaps | scrollX | scrollY | Result |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2 | 1280x720 | your turn | declare | 1280x720 | 59 | 59 | 0 | strict | 0 | 0 | 0 | 0 | PASS |
```

Add a one-line summary above the table: total cells, PASS count, FAIL count, and the list of FAIL cells with their measured values.

## Honest limits

- The snippet checks **geometry only**: whether cards are inside their block and the viewport, whether blocks overlap, whether the page scrolls, and whether card widths match the formula. It does not check colours, spacing, typography, or whether the result matches the mockup. Visual match is a separate review.
- It measures the DOM as rendered at the moment you run it. Run it after the state is reached and animations have settled.
- A PASS in one browser does not prove other browsers. Note which browser was used.
- The snippet and the bot procedure above have not been run as part of writing this document (documentation-only change); the first person to run the matrix should fix any selector or step that does not hold.
