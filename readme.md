# Declare Card Game

A real-time multiplayer card game about hidden cards, peeking, swapping and calling it first. A table holds 2 to 6 players (the server refuses a seventh; a seated player can still rejoin).

## Tech Stack

- **Frontend**: React with TypeScript, Vite, Tailwind CSS v4 (Material Tailwind on the account screens)
- **Backend**: Node.js with Express
- **Real-time Communication**: Socket.io
- **State Management**: React Context API
- **Storage**: game state is in memory; accounts, friends and notifications are in PostgreSQL (see `server/README-AUTH.md`)

## Running it

1. Install dependencies in the root, `client/` and `server/` (`npm install` in each).
2. Set up the server: it needs `DATABASE_URL` and `JWT_SECRET` (and optionally Google OAuth and email settings). See `server/README-AUTH.md`.
3. From the repo root: `npm run start` runs the server and the client together. Or run them separately: `cd server && npm start` and `cd client && npm run dev`.
4. Open `http://localhost:5173` (the client). The server listens on `http://localhost:4000`.

Tests: `cd client && npm run test:run` and `cd server && npm test`.

## Playing

You start as a guest with a generated name; there is no login wall. Create a room (the lobby's NEW ROOM) or join one with its 6-character code, wait for 2 to 6 players in the waiting room, and the host starts the game. Save your account from the lobby to add friends and invite them. The rules are summarised in `PROJECT_OVERVIEW.md` and in the in-game "How to play" (Alt+H).

## Design system and skins

The look is the "Declare" design system: ink and marigold, flat and chunky, one colour per card power. It is written down in [`DESIGN.md`](DESIGN.md); read it before changing any UI. The live tokens are the CSS variables in `client/src/index.css`.

The table is sized by one pure function, `layoutTable` in `client/src/utils/tableLayout.ts`, so every hand is a 2x2 grid and the page never scrolls at 2 to 6 players. Because test environments cannot measure layout, that is checked by hand in a browser: see [`docs/layout-check.md`](docs/layout-check.md).

There are two card skins:

- `declare` (default): flat colour fields, one mascot per power.
- `classic`: the original white deck. Open the app with `?skin=classic` (for example `http://localhost:5173/lobby?skin=classic`); the choice is remembered. `?skin=declare` switches back.

## Project layout

- `client/`: React frontend (`src/components`, `src/pages`, `src/contexts`, `src/skins`, `src/utils`)
- `server/`: Express and Socket.io backend (`index.js`, `src/routes`, `test/`)
- `docs/layout-check.md` and `scripts/layout-check/`: the manual no-scroll, no-clipped-card check
- `scripts/redesign-guard.sh`: fails if a branch changes server or game-logic files beyond the approved cap
- `PROJECT_OVERVIEW.md`: architecture, socket events, data models, screens
- `DESIGN.md`: the design system

## Deployment

`render.yaml` describes a Render deployment of the server and its database; see `ONLINE_DEPLOYMENT_PLAN.md`.
