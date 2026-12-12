# Declare Card Game - Project Overview

## Project Summary

This is a **multiplayer card game** called "Declare" built with:
- **Frontend**: React + TypeScript + Vite + Tailwind CSS v4 (with Material Tailwind for the non-game screens)
- **Backend**: Node.js + Express + Socket.io, with PostgreSQL for accounts (`server/src/db.js`)
- **Architecture**: Real-time multiplayer with dual-mode support (same device & online)
- **Players**: a table holds **2 to 6** players. The server refuses a seventh with `This table is full (6 players max)`; a player who is already seated can still rejoin
- **Design**: the "Declare" design system (ink and marigold, flat and chunky) is written down in [`DESIGN.md`](DESIGN.md); two card skins exist, `declare` (default) and `classic` (`?skin=classic`)

---

## Game Rules Overview

### Objective
Players try to end a round with the lowest hand total. On your turn you may **declare**: you name the rank of each of your cards, the round ends and every hand is revealed. The lowest hand total wins the round, and the declarer must be strictly lowest to win.

### Key Mechanics
1. **Initial Setup**: Each player receives 4 cards, with cards 3 and 4 initially revealed
2. **Turn Flow**: Draw → Replace/Discard → Special Powers → Next Player
3. **Card Visibility**: Cards are hidden until revealed by special powers or game events
4. **Elimination**: Players can eliminate matching cards from any player's hand when a matching card is discarded
5. **Declaration**: On your turn you can declare by naming your cards' ranks (in hand order). A wrong declaration adds 20 to your round score

### Special Card Powers
- **A, 2-6**: Matching discard window (other players can eliminate matching cards)
- **7, 8**: Peek at one of your own cards
- **9, 10**: Peek at one card of another player
- **J (Jack)**: Skip next player's turn
- **Q (Queen)**: Blind swap of any two cards (neither is seen)
- **K (King)**: Both cards are previewed to the King's owner, who may then confirm or cancel the swap
- Powers only fire when a card is discarded straight from the draw; a card discarded from the hand has no power
- **K of Hearts/Diamonds**: Value = 0 (best cards); **K of Spades/Clubs**: Value = 13

---

## Architecture & Flow

### 1. **Application Entry Point**

**Client**: `client/src/main.tsx`
- Initializes React app and imports `index.css` (the design tokens)
- Wraps the app in `SkinProvider` (card skin) and renders `App.tsx`
- `App.tsx` adds `AuthProvider` and the router, then the game contexts and routes

**Server**: `server/index.js`
- Express server on port 4000 (`PORT` overrides it)
- REST routes under `/api/auth`, `/api/friends` and `/api/profile` (`server/src/routes/`)
- Socket.io server for real-time communication
- In-memory game state storage (rooms object); accounts, friends and notifications live in PostgreSQL

### 2. **Application Flow**

Routes in `App.tsx`:

```
/            → redirects to /lobby (everyone, guests included)
/login, /register, /auth/callback, /verify-email   public pages
/lobby       → Lobby (needs a user; a guest session is created automatically)
/game        → GameBoard (needs a user and a joined room)
*            → NotFound
```

```
User Opens App
    ↓
AuthContext restores the stored session, or silently starts a guest account
    ↓
Lobby: New room (generated code) or join with a 6-character code
    ↓
GameBoard, by gameStatus
├─ "waiting" → WaitingRoom (room code, invite friends, 6 seats, Start Game)
├─ "playing" → the table (layoutTable positions every seat; see "The table")
└─ "ended"   → the same table with every hand revealed + GameEndScreen (round over)
```

### 3. **Socket Communication Flow**

#### Client → Server Events:
- `join-room`: Player joins a game room (a new player is refused when 6 are seated or the game is running)
- `get-active-game`: Ask whether this browser still holds a seat in a running game (lobby rejoin banner)
- `send-game-invite`: Invite an online friend to a room (saved accounts only, not guests)
- `return-to-lobby`: Return the room to the lobby (host while a game runs; any seated player once it has ended)
- `start-game`: Host starts the game
- `draw-card`: Player draws from deck
- `replace-with-drawn`: Replace hand card with drawn card
- `discard-drawn-card`: Discard the drawn card
- `declare`: Player declares (ends game)
- `eliminate-card`: Eliminate matching card
- `use-power-swap`: Use Queen power (blind swap) or start King power (preview)
- `confirm-king-power-swap` / `cancel-king-power-swap`: Finish or abandon a King swap after the preview
- `skip-power`: Decline a power
- `use-power-on-own-card`: Use 7/8 power
- `use-power-on-opponent-card`: Use 9/10 power
- `complete-elimination-card-give`: Complete elimination card transfer

#### Server → Client Events:
- `update-players`: Player list updated
- `game-state-update`: Full game state sync
- `card-drawn`: Card drawn from deck
- `game-ended`: Game finished with scores
- `error`: Error message (e.g. `This table is full (6 players max)`)
- `active-game`: Answer to `get-active-game`
- `game-invite`: A friend invited you to a room
- `king-power-preview`: The two cards of a King swap, sent to the King's owner only
- `power-swap-completed`: A Queen or King swap finished
- `penalty-card`: A wrong elimination gave the player a penalty card
- `elimination-card-selection-required`: Need to select card for elimination
- `power-peek-result`: Result of power usage

### 4. **State Management**

#### Client-Side Contexts:
1. **GameContext** (`contexts/GameContext.tsx`)
   - Main game state management
   - Handles all game actions
   - Manages special powers
   - Card selection & elimination logic

2. **GameStateContext** (`contexts/GameStateContext.tsx`)
   - Tracks current player ID
   - Manages player switching (mock mode)

3. **UIStateContext** (`contexts/UIStateContext.tsx`)
   - UI-specific state
   - Modal visibility
   - Animations

#### Server-Side State:
- **rooms**: Object storing all active game rooms
  ```javascript
  {
    [roomId]: {
      players: Player[],
      deck: Card[],
      discardPile: Card[],
      gameStatus: "waiting" | "playing" | "ended",
      currentPlayerIndex: number,
      matchingDiscardWindow: boolean,
      matchingDiscardCard: Card | null,
      roundNumber: number,
      declarer: string | null,
      lastAction: GameAction | null,
      firstCardDrawn: boolean,
      drawnCard: Card | null,
      drawnCardPlayer: string | null
    }
  }
  ```

### 5. **Game Turn Flow**

```
1. Current Player's Turn
   ↓
2. Player draws card from deck
   ↓
3. Player chooses:
   ├─ Option A: Replace hand card with drawn card
   │  └─ Old hand card goes to discard pile
   │  └─ Special power activates (if applicable)
   │
   └─ Option B: Discard drawn card
      └─ Card goes to discard pile
      └─ Special power activates (if applicable)
      └─ Matching discard window opens (if A-6)
         └─ Other players can eliminate matching cards
   ↓
4. Special Powers Resolve (if activated)
   ├─ 7/8: Peek at own card
   ├─ 9/10: Peek at another player's card
   ├─ Q: Blind swap of two cards
   ├─ K: Preview two cards, then confirm or cancel the swap
   └─ J: Skip next player
   ↓
5. Move to Next Player
   └─ Skip if Jack was played
```

### 6. **Card Elimination Flow**

```
1. Player discards card (A-6) → Matching window opens
   ↓
2. Any player can eliminate matching card from any hand
   ↓
3. Server validates:
   ├─ Valid: Card eliminated, position becomes null
   │  └─ If eliminated opponent's card:
   │     └─ Eliminating player must give a card
   │     └─ Card owner chooses position
   │
   └─ Invalid: Penalty card added to eliminator's hand
   ↓
4. Elimination lock prevents simultaneous eliminations
```

### 7. **Declaration Flow**

```
1. On your turn, player taps the round DECLARE button (enabled only on your turn)
   ↓
2. Declaration mode opens over the hand: pick a rank for each remaining card
   ↓
3. Server compares the declared ranks with the hand (order matters)
   ├─ Match: no penalty
   └─ Mismatch: +20 added to the declarer's round score
   ↓
4. Round ends, every card is revealed
   ↓
5. Round score = sum of card values (eliminated cards = 0, red Kings = 0, black Kings = 13)
   ↓
6. Lowest round score wins (a declarer who only ties for lowest loses)
   ↓
7. Round points: each loser gets minus their round score, the winner gets the sum of the losers' scores;
   points are added to everyone's running total
```

---

## Authentication and accounts

Guest-first: nobody sees a login wall.

- **Guest accounts**: on first load `AuthContext` calls `POST /api/auth/guest` and stores a guest user with a generated display name (`server/src/guestNames.js`). The name can be edited in the lobby. A guest token is renewed on use (sliding expiry); an expired guest token silently becomes a fresh guest, an expired real login goes to `/login`.
- **Save account**: a guest upgrades in place (`POST /api/auth/claim`, or `claimWithGoogle`) at `/register`, keeping the same user id. The lobby, the waiting room ("Save account to invite friends") and the round-over screen (after a guest's 1st finished game, then every 3rd: `utils/guestPrompt.ts`) all point there.
- **Email/password and Google**: `/api/auth/register`, `/login`, `/logout`, `/me`, and Google OAuth when it is configured (`/api/auth/providers` tells the client). Server setup is in `server/README-AUTH.md`.
- **Email verification**: new email accounts get a single-use link (`POST /api/auth/verify-email`, resend with `POST /api/auth/resend-verification`). `VerifyEmailBanner` shows in the lobby until confirmed. An unconfirmed email never blocks playing.
- **Friends** (saved accounts only): `/api/friends` (add by friend code, accept or decline requests, list, notifications). The server tracks online presence per user and relays game invites over the socket (`game-invite`, shown by `InviteNotification`).
- **Profile**: `PATCH /api/profile/display-name`.
- The socket sends a stable `clientId` (and the JWT, when there is one) in its handshake, so a reload or dropped connection rejoins the same seat.

## The screens

### Lobby (`Lobby.tsx`)
Phone (< 768px): one column with the player card (generated name, edit, Guest chip, Save account), the rejoin banner (`ActiveGameBanner`, from `get-active-game`), **Start a table** (NEW ROOM generates a code and joins), six code tiles over one real `<input>` (6 characters, upper case) with a Join button, and Friends / How to play. Tablet and desktop (>= 768px): two columns, with the friends list and requests inline on the right. A refused join (for example a full table) is shown in the join area.

### Waiting room (`WaitingRoom.tsx`)
Shown while `gameStatus` is `waiting`. Room code with a Copy button, the invite list (`FriendsPanel` data; guests see "Save account to invite friends"), and six seats on the same circle the game uses (`layoutTable(w, h, 6)`), empty ones dashed with "Open seat", plus `n/6 seated`. The host gets **Start Game** (disabled under 2 players); everyone else sees "Waiting for {host} to start". The seat limit is enforced by the server (`join-room`), not by the screen. Phone: code on top, circle, action at the bottom, invite list behind an "Invite friends" toggle; wide: two columns.

### The table (`GameBoard.tsx`, `utils/tableLayout.ts`)
2 to 6 players sit evenly around a circle with you at the bottom; every hand is a 2x2 grid. `GameBoard` measures the board (ResizeObserver, window size as the fallback) and calls `layoutTableAnyCount(width, height, players)` on every resize. That one pure function returns the opponent card width, your card width, each seat centre, the draw/discard position and your hand panel, so there are no breakpoints and the page never scrolls. Cards are as large as fit, floor 40px. Each opponent is a `data-seat-block` (2x2 `HandGrid` + `NamePlate`), the piles are the `data-deck-block` (the **deck is the draw button**: it glows and says TAP TO DRAW on your turn; there is no Draw button), and you get the `data-own-panel`: `[YOUR TURN / YOU + "{n} cards"] [2x2 hand] [round DECLARE button]`. A chip under the piles shows the step hint, "{name} is choosing..." or the last event. The formula, its reference widths and its fallbacks (`strict` / `relaxed` / `overflow`, reported as `data-fit`) are documented in `DESIGN.md`; the manual browser check is `docs/layout-check.md`.

### Round over (`GameEndScreen.tsx`, `ScoreBreakdownDialog.tsx`)
The same table with every hand revealed in its seat (plates read "Name · total"; the card floor drops to 20px because nobody taps the cards). Results are a side panel on the right at >= 768px (440px, at most 38% of the width) and a bottom sheet below it. The panel shows You won! / You lost / No winner this round, your total and this round's points, the ranked list (winner crown, a `DECLARED` tag on the declarer), "How were points calculated?" (the breakdown dialog), Lobby and **Play again**, and the guest save prompt.

## Card skins

A skin decides how a card *looks*, never how it plays (`client/src/skins/`). `declare` (default; `CardFace.tsx`: flat power-colour fields, mascot art, suit-coloured frame) and `classic` (`ClassicFace.tsx`: the original white SVG deck from `client/public/cards/`). Open the app with `?skin=classic` (or `?skin=declare`) to choose one; the choice is remembered in `localStorage` (`declare.skin`). There is no in-app switch. Both skins share the table layout and the 18:26 card aspect.

## Design system

Read [`DESIGN.md`](DESIGN.md) before any UI change. The live tokens are the CSS variables in `client/src/index.css` and the theme in `client/tailwind.config.mjs`; use them instead of raw hex values. `client/src/__tests__/design/` guards the tokens, contrast, fonts, motion, emoji and raw-colour rules.

---

## Key Components

All in `client/src/components/` unless noted.

### Mounted by the app

- **App.tsx** (`client/src/`): router, providers, mock/real mode switching, the instructions modal (Alt+H) and notifications
- **Lobby.tsx**, **ActiveGameBanner.tsx**, **FriendsPanel.tsx**, **InviteNotification.tsx**, **VerifyEmailBanner.tsx**: lobby and social
- **WaitingRoom.tsx**: waiting room (seats, invite list, Start Game)
- **GameBoard.tsx**: the table; owns the `layoutTable` call and positions everything
- **HandGrid.tsx** (+ `HandGrid/DeclarationMode.tsx`): the 2x2 hand, card interactions, power targets, declaration mode, elimination
- **Card.tsx**, **CardFace.tsx**, `skins/ClassicFace.tsx`: the card wrapper (selection, highlight, animation, ARIA, swipe to discard) and the two skins' faces
- **Deck.tsx**, **DiscardPile.tsx**: the piles (the deck is the draw control)
- **NamePlate.tsx**, **PlayerInfo.tsx**: player plates with the accent avatar and optional hand total
- **TurnBanner.tsx**, **YouLabel.tsx**, **DeclareButton.tsx**, **PowerPanel.tsx**: your hand panel (label, count, Declare, Use / Skip a power)
- **GameEndScreen.tsx**, **ScoreBreakdownDialog.tsx**: round over
- **GameInstructionsModal.tsx**, **KingPowerNotification.tsx**, **NotificationSystem.tsx**: help and notifications
- **Wordmark.tsx**, **Icon.tsx** (inline stroke SVG icons, no emoji), **ErrorBoundary.tsx**
- Pages (`client/src/pages/`): `Login.tsx`, `Register.tsx` (also the guest "save account" screen), `VerifyEmail.tsx`, `AuthCallback.tsx`, `NotFound.tsx`

### In the tree but not mounted anywhere

`DeclareModal.tsx`, `InlineCardDeclaration.tsx`, `PlayerList.tsx`, `RevealButton.tsx`, `ViewBottomCardsButton.tsx`, `DebugStateDisplay.tsx`, and the pair `Hand.tsx` / `Player.tsx` (they only import each other). `ActionPanel.tsx` and the old zone-grid layout (`layout/seatPlan`, `tableLadder`) are gone; the Draw, Declare and power controls now live in the deck, `DeclareButton` and `PowerPanel`.

### Client utilities
`utils/tableLayout.ts` (the seating formula), `utils/gameLogic.ts` and `utils/cardUtils.ts` (game state and card rules), `utils/roundResults.ts` + `utils/useRoundResults.ts` (round-over data), `utils/powerColors.ts`, `utils/guestPrompt.ts`, `utils/MockSocket.ts` / `DualPlayerMockSocket.ts` (same-device mode).

### Server Components

1. **server/index.js**
   - Main server file
   - Socket.io event handlers
   - Game logic execution
   - State management
   - The 6-player cap in `join-room`

2. **server/src/utils/cardUtils.js**
   - Deck creation
   - Card shuffling
   - Card dealing
   - Initial card revelation
   - Validation functions

3. **server/src/routes/** (`auth.js`, `friends.js`, `profile.js`), **db.js**, **mailer.js**, **guestNames.js**, **rateLimit.js**, **authMiddleware.js**: accounts, email, friends and rate limits

---

## Dual Mode System

### Mock Mode (Same Device)
- **Purpose**: Testing/playing on single device
- **Implementation**: `DualPlayerMockSocket` class
- **Features**:
  - Player switcher indicator while in mock mode
  - Switches between "Player 1" and "Player 2"
  - Both players use same socket connection
  - Local state synchronization

### Real Mode (Online Multiplayer)
- **Purpose**: True multiplayer across devices
- **Implementation**: Real Socket.io connection
- **Features**:
  - Each player has unique socket ID
  - Server manages all state
  - Real-time synchronization
  - Supports multiple rooms

**Mode Switching**: Toggle in top-left corner (reloads page)

---

## Data Models

### Card
```typescript
{
  id: string;
  suit: "hearts" | "diamonds" | "clubs" | "spades";
  rank: "A" | "2" | ... | "K";
  value: number; // 1-13, K♥/K♦ = 0
  isRevealed: boolean;
  position?: number; // 0-3
}
```

### Player
```typescript
{
  id: string; // Socket ID
  name: string;
  isHost: boolean;
  hand: (Card | null)[]; // null = eliminated position
  score: number;
  knownCards: string[]; // Card IDs seen
  skippedTurn: boolean;
  hasEliminatedThisRound: boolean;
  activePower?: string; // "7", "8", "9", "10", "Q", "K"
  usingPower?: boolean;
  connected: boolean;
}
```

### Game State
```typescript
{
  players: Player[];
  currentPlayerIndex: number;
  deck: Card[];
  discardPile: Card[];
  gameStatus: "waiting" | "playing" | "ended";
  matchingDiscardWindow: boolean;
  matchingDiscardCard: Card | null;
  roundNumber: number;
  declarer: string | null;
  lastAction: GameAction | null;
  firstCardDrawn: boolean;
  drawnCard: Card | null;
  drawnCardPlayer: string | null;
}
```

---

## Key Features

### 1. **Partial Knowledge System**
- Cards start hidden (except positions 3 & 4)
- Special powers reveal cards
- Players track known cards

### 2. **Card Elimination**
- Matching discard creates elimination window
- Players can eliminate matching cards
- Eliminated positions become `null`
- Card exchange for opponent eliminations

### 3. **Special Powers**
- Context-aware power activation
- UI guides power usage
- Server validates power usage

### 4. **Real-time Synchronization**
- Socket.io for instant updates
- Server is source of truth
- Client receives state updates

### 5. **Player Switching (Mock Mode)**
- Seamless perspective switching
- State preservation
- UI updates automatically

---

## File Structure

```
Declare-Card-Game/
├── client/                    # React frontend (Vite, port 5173)
│   ├── public/                # fonts/, skins/declare/card-back.svg, cards/ (Classic deck), favicons
│   ├── src/
│   │   ├── components/        # screens and table pieces (see Key Components); *.css next to them
│   │   ├── pages/             # Login, Register, VerifyEmail, AuthCallback, NotFound, screens.css
│   │   ├── contexts/          # AuthContext, GameContext, GameStateContext, UIStateContext, PlayerContext
│   │   ├── skins/             # SkinContext, ClassicFace, skin registry (?skin=classic)
│   │   ├── models/            # TypeScript models
│   │   ├── utils/             # tableLayout.ts, gameLogic.ts, cardUtils.ts, roundResults.ts, ...
│   │   ├── hooks/             # useCardAnimations, useGameActions
│   │   ├── assets/cards/      # power mascot SVGs used by CardFace
│   │   ├── __tests__/         # vitest suites (design/, table/, waiting/, endscreen/, auth/, ...)
│   │   ├── index.css          # design tokens (:root), fonts, card face and skin CSS
│   │   ├── table.css          # the table's block styles
│   │   ├── socket.ts          # Socket wrapper (real and mock mode)
│   │   ├── App.tsx            # Routes and providers
│   │   └── main.tsx           # Entry point
│   ├── tailwind.config.mjs    # Tailwind theme (token colours, fonts) and Material Tailwind config
│   └── package.json
│
├── server/                    # Node.js backend (port 4000)
│   ├── src/
│   │   ├── routes/            # auth.js, friends.js, profile.js
│   │   ├── utils/cardUtils.js # Card utilities
│   │   ├── db.js, mailer.js, guestNames.js, rateLimit.js, authMiddleware.js
│   │   └── game/, models/, socket/, server.ts, routes/api.ts   # early TypeScript scaffolding, not imported by index.js
│   ├── test/                  # node --test suites (auth, active game, join-room cap)
│   ├── index.js               # Main server file (Socket.io handlers, game logic)
│   ├── README-AUTH.md         # PostgreSQL, JWT, Google OAuth, email setup
│   └── package.json
│
├── docs/layout-check.md       # Manual browser gate: no scroll, no clipped card
├── scripts/layout-check/      # Bot scripts for that gate
├── scripts/redesign-guard.sh  # Fails if a branch touches server or game-logic files
├── DESIGN.md                  # The design system
└── readme.md                  # Overview and how to run
```

---

## Development Workflow

### Starting the Application

From the repo root, `npm run start` runs both. Or separately:

1. **Start Server** (needs `DATABASE_URL` and `JWT_SECRET` in `server/.env`, see `server/README-AUTH.md`):
   ```bash
   cd server
   npm install
   npm start  # Runs on port 4000
   ```

2. **Start Client**:
   ```bash
   cd client
   npm install
   npm run dev  # Runs on port 5173
   ```

3. **Access Application**:
   - Open `http://localhost:5173`; you land in the lobby as a guest
   - Create a room (NEW ROOM) or join with a code
   - Add `?skin=classic` to the URL for the original deck

### Testing

- **Client**: `cd client && npm run test:run` (vitest, happy-dom: no real layout)
- **Server**: `cd server && npm test` (`node --test`)
- **Layout**: happy-dom cannot measure boxes, so the no-scroll / no-clipped-card guarantee is a manual browser check: `docs/layout-check.md`
- **Branch guard**: `bash scripts/redesign-guard.sh feat/redesign-integration` fails if a branch changes server or game-logic files beyond the approved cap
- **Mock Mode**: Use player switcher to test both players
- **Real Mode**: Open multiple browser tabs/windows
- **Test Control Panel**: Press `Alt+T` to open (if available)

---

## Important Implementation Details

### 1. **First Card Drawn Logic**
- When ANY player draws their first card, all initial revealed cards (3 & 4) become hidden
- Tracked via `firstCardDrawn` flag in room state
- Ensures fair gameplay

### 2. **Elimination Lock**
- Prevents multiple simultaneous eliminations
- Lock set after valid elimination
- Released after card selection complete

### 3. **Card Visibility Rules**
- Cards hidden by default
- Revealed by: special powers, game events, declaration
- Known cards tracked in `player.knownCards`

### 4. **Turn Management**
- Server manages turn order
- `currentPlayerIndex` tracks whose turn
- `skippedTurn` flag for Jack power
- Auto-advance after actions

### 5. **State Synchronization**
- Server emits `game-state-update` after every action
- Clients receive full state snapshot
- Client updates local state from server

---

## Future Improvements (From Documentation)

- Sound effects
- Game history/replay
- Spectator mode
- Tournament mode
- Mobile app

---

## Summary

This is a **well-structured multiplayer card game** with:
- ✅ Real-time multiplayer support
- ✅ Dual-mode system (same device & online)
- ✅ Complex game mechanics (elimination, powers, declaration)
- ✅ Partial knowledge gameplay
- ✅ Server-authoritative game state
- ✅ Modern React + TypeScript frontend
- ✅ Socket.io real-time communication
- ✅ Guest-first accounts (guest, save account, email verification) and friends
- ✅ 2 to 6 players per table, enforced by the server
- ✅ A measured table layout (`layoutTable`) that never scrolls
- ✅ A documented design system (`DESIGN.md`) with two card skins

The codebase follows good practices with:
- Type safety (TypeScript)
- Context-based state management
- Component-based architecture
- Server-side validation
- Error handling
- Clean separation of concerns
