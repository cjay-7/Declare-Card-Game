# Layout check: the whole board fits, no scrolling, no clipped card

## Purpose

Standing requirement: at 2 to 8 players, on phones and short windows, the
whole game board fits on screen. There is **no page scrolling** and **no card
is clipped** by its zone.

jsdom and happy-dom cannot measure layout (no real box geometry, no fonts), so
this is a **manual browser gate**. There is no CI job for it, and
`@playwright/test` cannot be installed in this repo. Run the procedure below in
a real browser (Chrome DevTools, or the Playwright MCP browser) before a
redesign PR is merged, and paste the results table into the PR description.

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

4. Bots (only after the server is up). All bot scripts live in
   `scripts/layout-check/` and must be run from the `client/` directory so
   `socket.io-client` resolves from `client/node_modules`. They read the server
   URL from `SERVER_URL` (default `http://localhost:4000`).

   | Script | Command | What it does |
   |---|---|---|
   | `bots.mjs` | `cd client && node ../scripts/layout-check/bots.mjs <room> <n> <flagfile>` | Seats `n` bots (`Bot1`..`Botn`). A bot declares on its own turn only once `<flagfile>` exists, so creating that file is the "end the game now" switch. Keeps running until killed. |
   | `starter.mjs` | `cd client && node ../scripts/layout-check/starter.mjs <room>` | Joins as `Bot1` and sends `start-game`, then exits. |
   | `ender.mjs` | `cd client && node ../scripts/layout-check/ender.mjs <room> BotN` | Joins as `BotN`, declares on its turn, exits. Exits 2 if it never gets a turn in 8s. |
   | `declare-check.mjs` | `cd client && node ../scripts/layout-check/declare-check.mjs` | Self-contained two-player declare round trip in a new room. Prints one JSON line with the round result. |

   Typical order: create the room in the browser as the human player, run
   `starter.mjs` or `bots.mjs` for the other seats, then open the board and
   measure.

Cleanup: stop only the processes you started, by pid (`$!` or the pid files
you wrote). Then stop the temporary Postgres using the pid in
`<pgdir>/postmaster.pid`, and delete `<pgdir>`. Note that `timeout` does not
exist on macOS; use a kill-by-pid or `run_in_background` instead of wrapping
commands in `timeout`.

## Viewport matrix

Every cell must PASS unless it falls under the known exemption.

- Players: 2, 4, 6, 8
- Viewports: 1280x720, 1024x600, 800x480, 390x700, 390x844, 360x640
- States: playing, game-over, declare dialog, power available
- Skins: `?skin=declare`, `?skin=classic`

That is 4 x 6 x 4 x 2 = 192 cells. Set the viewport with browser emulation or
`resize` / `browser_resize`. Reach each state through normal play: "game-over"
means the round has ended, "declare dialog" means the declare confirm is open,
and "power available" means the top discard is a power card (7-10, J, Q, K).

**Known exemption:** at 7 to 8 players and 400px wide or less, card width
hits the 16px floor, so fit is best-effort. Record those cells as
`BEST-EFFORT` (reported, not failed). Any other failing cell is a FAIL.

## Measuring snippet

Run this in the browser console, or through `evaluate_script` /
`browser_evaluate` on the page at each matrix cell. It needs no arguments.

```js
(async () => {
  await document.fonts.ready;
  const vp = `${innerWidth}x${innerHeight}`;
  const CARD = ".uniform-card, .revealed-card-size";
  const seen = new Set();
  let clipped = 0;
  const offViewport = (r) =>
    r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
  const zones = [...document.querySelectorAll("div.rounded-2xl")].filter(
    (el) => typeof el.className === "string" && el.className.includes("overflow-hidden")
  );
  for (const zone of zones) {
    const z = zone.getBoundingClientRect();
    for (const card of zone.querySelectorAll(CARD)) {
      const r = card.getBoundingClientRect();
      const outsideZone =
        r.left < z.left - 1 || r.top < z.top - 1 ||
        r.right > z.right + 1 || r.bottom > z.bottom + 1;
      if (outsideZone && !seen.has(card)) { seen.add(card); clipped++; }
    }
  }
  // Cards outside the viewport count as clipped as well.
  for (const card of document.querySelectorAll(CARD)) {
    if (!seen.has(card) && offViewport(card.getBoundingClientRect())) {
      seen.add(card); clipped++;
    }
  }
  const first = document.querySelector(CARD);
  const cardW = first ? Math.round(first.getBoundingClientRect().width * 10) / 10 : null;
  const scrollY = document.documentElement.scrollHeight - innerHeight;
  const scrollX = document.documentElement.scrollWidth - innerWidth;
  return { vp, cardW, clipped, scrollX, scrollY };
})();
```

What the fields mean:

- `vp`: the viewport you set, so the row is self-describing.
- `cardW`: width of the first card in CSS px (null if no card is rendered).
- `clipped`: cards whose rect lies outside their overflow-hidden zone by more
  than 1px, plus cards outside the viewport by more than 1px (each card
  counted once).
- `scrollX`, `scrollY`: document scroll overflow. Both must be 0.

**PASS** means `clipped` is 0, `scrollX` is 0, and `scrollY` is 0.

If a page has no `overflow-hidden` zone, `clipped` only covers the viewport
check, so re-check the DOM by eye before accepting a PASS.

## Results table

Paste this into the PR description, one row per matrix cell (192 rows, or
group the rows by viewport if that is easier to read). Use `PASS`, `FAIL`, or
`BEST-EFFORT`.

```markdown
| Players | Viewport | State | Skin | vp | cardW | clipped | scrollX | scrollY | Result |
|---|---|---|---|---|---|---|---|---|---|
| 2 | 1280x720 | playing | declare | 1280x720 | 96 | 0 | 0 | 0 | PASS |
```

Add a one-line summary above the table: total cells, PASS count, FAIL count,
BEST-EFFORT count, and the list of FAIL cells with their measured values.

## Honest limits

- The snippet checks **geometry only**: whether cards are inside their zone,
  inside the viewport, and whether the page scrolls. It does not check
  colours, spacing, typography, or whether the result matches the mockup.
  Visual match is a separate review.
- It measures the DOM as rendered at the moment you run it. Run it after the
  state is reached and animations have settled.
- A PASS in one browser does not prove other browsers. Note which browser was
  used.
