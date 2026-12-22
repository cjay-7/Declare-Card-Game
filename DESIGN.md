---
version: beta
name: Declare
description: Loud, flat, ink-and-marigold design system for Declare, a real-time multiplayer card game about hidden cards, peeking, swapping and calling it first.
colors:
  ink: "#17112B"
  surface: "#17112B"
  surface-container: "#1C1434"
  surface-container-high: "#261A49"
  surface-container-highest: "#2F2257"
  page-background: "#1C1434"
  zone: "rgba(10,6,22,0.55)"
  outline: "#4A3D7A"
  on-surface: "#FFF4E0"
  on-surface-variant: "#D9D0EE"
  on-surface-muted: "#B9AED6"
  primary: "#FFC21A"
  primary-hover: "#E6AC0C"
  primary-shadow: "#B7860A"
  primary-container: "#4a3000"
  on-primary: "#17112B"
  declare: "#FF5A5F"
  declare-shadow: "#B0353A"
  cream: "#FFF4E0"
  power-plain: "#F2E2C4"
  power-peek: "#2FD3A6"
  power-spy: "#4CC3FF"
  power-skip: "#FF7A59"
  power-blind: "#B08CFF"
  power-seen: "#FFC21A"
  power-zero: "#FF6FB5"
  suit-red: "#D7263D"
  suit-black: "#17112B"
  suit-red-on-field: "#6D131F"
  card-charcoal: "#2B2B30"
  secondary: "#6b7280"
  success: "#34d399"
  success-strong: "#15803d"
  success-strong-hover: "#166534"
  success-container: "#14532d"
  error: "#f87171"
  error-strong: "#dc2626"
  error-strong-hover: "#b91c1c"
  error-container: "#7f1d1d"
  warning: "#fbbf24"
  warning-strong: "#a16207"
  info: "#4CC3FF"
  info-strong: "#2563eb"
  info-strong-hover: "#1d4ed8"
  info-container: "#1e3a8a"
typography:
  wordmark:
    fontFamily: Bowlby One
    fontSize: 108px
    lineHeight: 1
    note: marigold with 6px 6px 0 coral hard shadow (Wordmark size lg; md is 40px / 4px shadow, sm is 20px / 2px)
  display:
    fontFamily: Bowlby One
    fontSize: 30px
    lineHeight: 1.05
    note: screen titles (login, register, lobby "Start a table" is 28px); the handoff said 44px, the shipped screens use 24 to 30px
  turn-banner:
    fontFamily: Bowlby One
    fontSize: 28px
    note: marigold with 3px 3px 0 coral hard shadow (20px with a 2px shadow inside your own hand panel)
  title:
    fontFamily: Space Grotesk
    fontSize: 18px
    fontWeight: 700
  body:
    fontFamily: Space Grotesk
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: Space Grotesk
    fontSize: 13px
    fontWeight: 500
  label:
    fontFamily: Space Grotesk
    fontSize: 11px
    fontWeight: 700
    letterSpacing: 0.12em
    note: ALL CAPS, pile labels and the small caps captions
rounded:
  sm: 6px
  md: 8px
  lg: 12px
  xl: 16px
  zone: 20px
  full: 9999px
spacing:
  1: 4px
  2: 8px
  3: 12px
  4: 16px
  5: 20px
  6: 24px
  8: 32px
  10: 40px
  12: 48px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.full}"
    shadow: "0 5px 0 {colors.primary-shadow}"
  button-declare:
    backgroundColor: "{colors.declare}"
    textColor: "{colors.ink}"
    typography: Bowlby One
    shape: 80px circle on the game table (64px and 56px when the hand panel is small), pill elsewhere
    shadow: "0 5px 0 {colors.declare-shadow}"
  button-ghost:
    border: "2px solid {colors.cream}"
    textColor: "{colors.cream}"
    rounded: "{rounded.full}"
  name-plate:
    backgroundColor: "{colors.surface-container-highest}"
    rounded: "{rounded.full}"
    avatar: circle in the player's accent color, ink initial (20px; 18px on a table seat, where the whole plate is 22px high)
  hand-zone:
    backgroundColor: "{colors.zone}"
    rounded: "{rounded.zone}"
    border: "2px solid {colors.outline}"
    activeBorder: "2px solid {colors.primary}"
  playing-card:
    size: 18em x 26em (font-size = cardWidthPx / 18)
    frame: "by suit: {colors.card-charcoal} for clubs/spades, {colors.suit-red} for hearts/diamonds; {colors.primary} on the back"
    shadow: "0 0.45em 0 rgba(10,6,22,0.55)"
---

## Overview

Declare looks like a party game, not a casino. It borrows the *energy* of modern illustrated decks (flat color fields, one bold character per card, chunky type) but owns its own identity: **the eye**. Every power is about what you can and can't see, so the mascots are one-eyed creatures and the background is a set of radiating iris rings.

This file is the written source for the tokens that live in `client/src/index.css` (`:root`) and `client/tailwind.config.mjs`. Where the two disagree, the CSS wins: `client/src/__tests__/design/tokens.test.ts` and the other tests in that folder read `index.css`, not this file. If you change a token, change it in `index.css` first and update this file in the same commit.

Principles:

1. **The 2×2 hand is sacred.** Every player's four cards are always a 2×2 grid. It is the game's trademark look. Never fan, row or stack a hand. A penalty card never starts a third row: extra cards open columns to the right (5th top-right, 6th under it, and so on), and the hand's cards shrink so it keeps its 2×2 footprint (`client/src/utils/handGrid.ts`, `--hand-cols` in `table.css`).
2. **Color = power.** Each power has exactly one color, used on its card field, its caption, and any notification about it. Players should read the discard pile from across the room.
3. **Marigold means "act here."** Your turn border, the tappable deck glow, focus rings, primary buttons. Coral is reserved for Declare.
4. **Flat and chunky.** No soft gradients or blur shadows on UI. Depth is a hard offset shadow (`0 5px 0`) under buttons and cards.
5. **Touch first.** Targets ≥ 44px. The deck itself is the draw button.
6. **Big cards, gathered in a circle.** 2–6 players sit evenly around a circle; cards are as large as the screen allows because players tap and memorise individual cards.

## Colors

- **Ink ramp** (`ink` → `surface-container-highest`): violet-black, not gray. The table is `var(--table-pattern)` = `repeating-radial-gradient(circle at 50% 47%, #1C1434 0 28px, #261A49 28px 56px)` (the iris rings). `page-background` is `#1C1434`, `outline` (zone and menu borders) is `#4A3D7A`.
- **Cream** `#FFF4E0` is the primary text color on ink (`on-surface`) and the fill of ghost-button outlines, the score breakdown dialog and the invite pop-up. It is no longer the card frame (see "Playing cards").
- **Marigold** `#FFC21A` is the brand color (logo eye, wordmark, your-turn, deck glow). Text on marigold is always `ink`. `primary-container` (`#4a3000`) is a dark amber tint for subtle selected backgrounds.
- **Coral** `#FF5A5F` is Declare: the button, the wordmark's hard shadow, the logo's back card, the `DECLARED` tag in the round-over list (coral with `ink` text).
- **Power colors**: plain `#F2E2C4` (A–6), peek `#2FD3A6` (7/8), spy `#4CC3FF` (9/10), skip `#FF7A59` (J), blind `#B08CFF` (Q), seen `#FFC21A` (black K), zero `#FF6FB5` (red K). All are light enough that `ink` text passes 4.5:1 on them.
- **Suits**: hearts/diamonds `#D7263D` (`suit-red`) for the frame and wherever red sits on cream. The red suit **symbol** on a card face sits straight on the power field, where bright `suit-red` is only 1.9–3.9:1, so it uses the darker `suit-red-on-field` `#6D131F` (4.56:1 or better on all seven fields, tested in `contrast.test.ts`). Clubs/spades symbols `#17112B` (`suit-black`, the same value as `ink`). The card **frame** of clubs/spades is the separate `card-charcoal` `#2B2B30`: not pure black and not the background ink, so a black-suit card stays distinct from the table.
- **Status**: `success` `#34d399`, `error` `#f87171`, `warning` `#fbbf24`, `info` `#4CC3FF` are text and border colors on ink. The `*-strong` and `*-container` values are for filled buttons, badges and tinted panels (white text on `*-strong`). In Tailwind they are `text-success-fg`, `bg-success-strong`, and so on, because Material Tailwind already owns `success` and `error`.
- Player accent colors (avatars) are data colors; `NamePlate` picks one of the seven power colors from a hash of the player id, so it stays stable when seats change.

Rules: body text on any surface keeps at least 4.5:1 contrast. Never use red and green as the only distinction between two states; pair every color with a label or icon.

## Typography

- **Bowlby One**: wordmark, big headings, "YOUR TURN", card ranks, the Declare button. Always uppercase for short words.
- **Space Grotesk** (400/500/700): everything else. Labels are 11px bold caps with 0.12em tracking.
- Both fonts are **self-hosted** (`client/public/fonts/`, latin subset, loaded by `@font-face` in `index.css` with `font-display: swap`) and each has a size-matched Arial fallback (`Bowlby One Fallback`, `Space Grotesk Fallback`) so the swap does not shift layout. The handoff loaded them from Google Fonts; the shipped client makes no third-party request. Stacks: `--font-display` = Bowlby One, Bowlby One Fallback, Arial Black, system-ui; `--font-ui` = Space Grotesk, Space Grotesk Fallback, system-ui.
- Sizes follow `--text-xs` (12px) to `--text-4xl` (36px) for running UI and the pixel sizes named in the YAML for display type.

## Playing cards

Cards are built in `em` so one component scales from the smallest table card to marketing sizes. The root's `font-size` is `--card-w / 18`; one value, `--card-w` (or the `width` the table writes), sizes the whole card.

| Part | Spec |
|---|---|
| Card | 18em × 26em (aspect 18:26 = `cardH()` in `tableLayout.ts`, and `calc(var(--card-w) * 26 / 18)` in `table.css`), radius 1.5em, padding 0.8em, shadow `0 0.45em 0 rgba(10,6,22,.55)` |
| Frame (border) colour | **by suit**: clubs & spades `card-charcoal #2B2B30`, hearts & diamonds `suit-red #D7263D`; the card back is marigold |
| Field | power colour, radius 0.95em, padding 0.9em 0.8em, column, space-between |
| Rank | Bowlby One, top-left, ink. 2.7em (3.6em in compact) |
| Suit | **bare glyph, no circle or background**, top-right, in the suit colour (`suit-red-on-field` for hearts/diamonds, `suit-black` ink for clubs/spades), **always exactly the same font-size as the rank** (one shared `--card-rank-size`). The glyphs carry U+FE0E so they never render as emoji |
| Power label | Space Grotesk 700, caps, 0.08em tracking, no wrap: PEEK YOURS · SPY THEIRS · SKIP NEXT · BLIND SWAP · SEEN SWAP · RED KING · NO POWER. 1em (1.6em in compact) |
| In a hand (`powerless`) | Powers only work from a discard, so every card in a hand (my hand, seats, peek close-up, hand close-up, King dialog) crosses its power out: label struck through (0.2em), art at 45% opacity and 70% grayscale, and an ink slash (0.7em thick, −40°) across the art. Plain cards and the red king (its 0 is a score, not an action) are unchanged. The drawn card and the discard pile keep their power. |
| Art | mascot SVG per power (`client/src/assets/cards/*.svg`), 12em square (9.5em in compact) |
| Points pill | ink pill, cream bold text, e.g. `9 PTS`, `0 PTS`. 0.85em (1.5em in compact) |
| A–6 | no art: giant Bowlby numeral on `power-plain`, 8em (6em in compact) |
| Compact (< 120px wide) | switched by a container query (`max-width: 7.5rem`) on the card: **label and points are still shown**, just relatively larger; rank, art and numeral sizes as above |
| Back | `client/public/skins/declare/card-back.svg`: marigold frame, ink field with iris rings, marigold inner border, marigold eye, "DECLARE" |

Every face-up card, at every size, shows rank, suit, power label, art (or numeral) and points. Below ~90px wide the label text is very small; that is accepted, since it doubles as a colour cue.

States: **selected** = 3px marigold ring; **power target** = 3px ring in the active power's color plus a label (never color alone); **revealed** = fade-and-scale in (`cardFlip`). In the Declare skin the ring is `0 0 0 3px <color>, var(--shadow-card)`.

### Skins

The deck art is a *skin*: `declare` (this file, the default) and `classic` (the original white SVG deck with the blue back, soft amber and purple glows). A skin only changes how a card looks, never how it plays. Pick one with `?skin=classic` or `?skin=declare` in the URL; the choice is remembered in `localStorage` under `declare.skin`. There is no in-app switch. Skin-specific CSS is scoped to `[data-skin="declare"]` in `index.css`; the table layout, sizes and 18:26 aspect are shared by both skins (Classic art is `object-fit: contain`).

## Table layout (every screen size, 2–6 players)

Declare supports **2 to 6 players**; the server refuses a seventh (`This table is full (6 players max)`) and `layoutTable` throws outside 2–6. Players sit **evenly around a circle**, with you always at the bottom; there is no table shape drawn behind them (no oval, no felt), just the iris-ring background.

All sizes come from one pure function, `layoutTable(width, height, players)` in `client/src/utils/tableLayout.ts`. `GameBoard.tsx` measures the board (ResizeObserver, falling back to the window size) and calls it on every resize; there are no breakpoints in the table itself. It returns the opponent card width, your card width, every seat centre, the pile position and your hand panel rect.

- **Every hand is always two rows.** The first four cards form the 2×2 grid; penalty cards add columns on the right. Opponents' hands shrink their cards to keep the seat's footprint. **Your own panel grows instead**: in landscape it widens by one card + gap per column so your cards keep full size (`tableLayout` `ownCols`); on phones the panel is already full width, so your cards shrink just enough to fit between the label and Declare (`ownCardWidth`: side columns >= 56px, gap 8px, tightened to 4px before cards go under 40px).
- **Cards are as big as the screen allows.** Opponent card width is the largest that fits without overlap (blocks keep an 8px gap), capped at your own card width, floor 40px (`MIN_CARD`), and lifted to 44px (`TAP`) wherever your own hand can give the room.
- **Narrow / portrait screens:** your hand panel spans the full width at the bottom; opponents fill the area above.
- **Landscape tablets & desktops** (`W >= 768` and `W > 1.1 * H`): your hand panel is centred at the bottom and your two neighbours sit *beside* it (`flank`), like a real table.
- **Draw + discard** sit centred in the middle of the table, at the free spot nearest the vertical centre. The deck itself is the draw button: on your turn it gets `--glow-draw` and a marigold `TAP TO DRAW` caption. There is no Draw button. A chip under the piles carries the step hint, "{name} is choosing…" for the active opponent, or the last event. It is as wide as the seats beside it allow and takes up to 2 lines in its 30px row; where that column is narrow (6 players on a phone) it may wrap to up to 6 lines downward, but only into space no seat or panel uses (`chipLines` in `tableLayout.ts`), with `--radius-lg` corners instead of the pill.
- **Your hand panel:** `[label] [2×2 hand] [round DECLARE]`. On your turn the label reads `YOUR TURN` (Bowlby, marigold, coral shadow) and the panel border is marigold; otherwise it reads `YOU`, with a muted `outline` border and Declare disabled. Under the label it shows `{n} cards` (for example `4 cards`). This replaces the handoff's "n of 4 known".
- **Other players' turns:** their name plate turns marigold, their grid gets the glow ring.
- **Turn clock** (`TurnTimer`): the server times each step of a turn (30s to draw or declare, 20s to keep or discard, 30s to use a power) and acts when it runs out. The seconds left show under `YOUR TURN` on my turn (also while the Use / Skip power choice is up), and as a small ink pill on the active opponent's name plate. It adds no layout row. `on-surface` text, switching to `error` with a warning icon below 6 seconds; no animation. `role="timer"` with a name like "12 seconds left to draw". Auto actions show in the event chip as "Time's up: …".
- **Close-ups for cards you must read** (`CardCloseUp.tsx`): opponents' cards can be 44px wide on a small phone (about 28px at round over), so a card you need to read is also shown large. They never show a card the board does not already show face up.
  - *9/10 peek*: the peeked card also appears in a callout centred on the piles (ink panel, 2px `power-spy` border, "Name's card 3" with the eye icon, the card at 30% of the board width, 88–140px, and its spoken name under it). It is `role="status"` and does not take focus; Escape or its 44px Close button dismisses it, and the card stays face up in its seat until the game hides it.
  - *King*: the existing King dialog already shows both cards at 72px.
  - *Round over*: each opponent's revealed hand is one button ("Show Maya's cards larger"); it opens a cream dialog (the score dialog's look) with the 2×2 hand at 88–120px and "Name's cards · total" as its title. Focus moves to Close, Tab stays inside, Escape or Close shuts it and focus returns to the hand.
  - No animation of their own, so reduced motion changes nothing.
- **The page never scrolls and no card is clipped** at 2–6 players. The page is one viewport (`.table-root`, `overflow: hidden`).

### What the code does beyond the handoff formula

The strict search in `tableLayout.ts` is the handoff code unchanged, so every reference output still holds. When it finds nothing at 40px or more, the handoff falls back to the minimum size and lets the page scroll; the app must never scroll, so the file adds fallbacks, reported in `layout.fit` (also written to the board as `data-fit`):

- `strict`: the handoff search.
- `phone`: portrait phones (< 768px wide) only. Even when the handoff search fits, the piles may leave the centre line, and shrink in 4px steps but never below the pile card the handoff search gave, when that gives the opponents bigger cards. Your hand is unchanged. For example 360×740 at 6 players goes from 43px to 47px, 360×640 at 4 players from 47px to 49px.
- `relaxed`: the piles may sit anywhere (not only on the centre line) and may shrink to the floor; with 6 players the two upper side seats may move up into the top row when they clear it sideways; your own hand may shrink in 2px steps, never below the floor. This fixes short windows such as 1024×600 and 800×480, and 390×700 and 360×640 at 6 players.
- Tap size: when the result's opponent cards are under 44px (`TAP`, the touch-target rule; opponents' cards are tapped for 9/10, Queen, King and eliminate), your own hand shrinks in 2px steps, never below 44px, until theirs and the pile reach 44px, with the pile no smaller than before. 360×640 at 5 and 6 players: 41px to 44px (your cards 65px to 59px). Reported as `relaxed`.
- `overflow`: nothing fits; the cards drop to the floor on a larger virtual table and the caller must cope. Only reachable below roughly 360×425 at 6 players, and for 7–8 players (`layoutTableAnyCount`, best effort, no promise).
- Round over passes a lower floor (`minCard`, 20px in `GameBoard.tsx`) because the hands are display only and nobody taps them.

Reference opponent card widths for 2/3/4/5/6 players (your card width in brackets), asserted in `client/src/__tests__/table/tableLayout.test.ts`. These are what `layoutTable` returns; the handoff search alone gave 360×740 `65 65 47 47 43` and 360×640 `51 51 47 41 41` (`handoffLayout`, also asserted):

| Viewport | 2 | 3 | 4 | 5 | 6 | you |
|---|---|---|---|---|---|---|
| 360×640 short phone | 51 | 51 | 49 | 44 | 44 | 65 (59 at 5–6 players) |
| 360×740 small phone | 65 | 65 | 49 | 47 | 47 | 65 |
| 390×844 phone | 70 | 70 | 54 | 54 | 54 | 70 |
| 820×1180 tablet portrait | 96 | 96 | 96 | 96 | 90 | 96 |
| 1180×820 tablet landscape | 76 | 90 | 76 | 90 | 76 | 90 |
| 1280×720 laptop | 59 | 79 | 59 | 79 | 59 | 79 |
| 1440×900 desktop | 88 | 99 | 88 | 99 | 88 | 99 |
| 1920×1080 large desktop | 117 | 119 | 117 | 119 | 117 | 119 |

The canvas mockups used fixed "you" sizes (70/88/100), so they differ from these by 1 to 2px.

## Other screens by size

| Screen | Phone (< 768px) | Tablet / desktop (≥ 768px) |
|---|---|---|
| Lobby | single column: player card, rejoin banner, Start a table, join-by-code tiles, Friends / How to play | two columns: Start a table + join + rejoin (left), player card + inline friends list & requests (right) |
| Waiting room | room code on top, 6 seats in a circle (same positions as the game: `layoutTable(w, h, 6)`), `n/6 seated`, Start Game at the bottom; the invite list sits behind an "Invite friends" toggle | left column: room code, invite-friends list, Start Game; right: the 6-seat circle, larger. Short windows (< 600px high) keep the invite list behind the toggle |
| Friends | full-screen sheet | inline in lobby; in the waiting room as the invite list |
| Save account / Verify email | full-screen card | the same card, 440px wide, centred |
| Round over | revealed hands in their seats on top, results as a bottom sheet (at most 60% of the height, shrinking to 35% before hands would clip) | revealed hands in their seats (left), results as a side panel on the right (440px, at most 38% of the width) |
| Game invite | cream pop-up at the top | same pop-up, top-right, 390px wide |

The waiting room's seats are decoration: when the circle does not fit at full size it is scaled down instead of crowding. Empty seats are dashed and read "Open seat"; the host sees Start Game (disabled under 2 players), everyone else sees "Waiting for {host} to start". Guests see "Save account to invite friends".

### Round over

The revealed 2×2 hands stay in their seats with "Name · total" on the plate. The results panel (`.end-panel`) is an **ink panel** (`--surface`, radius `zone`, hard card shadow). Its title is Bowlby One in cream with a coral hard shadow, and **marigold when you won** ("You won!" with crowns; "You lost" and "No winner this round" stay cream). Below it: your total and this round's points, the ranked list (crown for the winner, your own row outlined in marigold, a coral `DECLARED` tag with ink text on the declarer), a "How were points calculated?" link, and Lobby and **Play again**. Guests also get a tinted "save your account" banner. The breakdown dialog it opens is a **cream card** (`--cream` background, `ink` text, radius 24px) over an ink-tinted backdrop. The cream surfaces are the dialog and the invite pop-up; the results panel itself stays ink so it reads as part of the table.

## Motion

Interface transitions use 150ms (`--transition-fast`), 200ms (base) or 300ms (slow) with `ease`. The card keyframes in `index.css` are deliberately short and small:

- `cardDraw` 300ms ease-out (slides in 12px), `cardDiscard` 300ms ease-out, `cardSwap` 500ms ease-in-out (opacity dip), `cardFlip` 300ms ease-out (the reveal), `softPulse` 2.4s (opacity only; the deck glow).
- The handoff named 500/500/800/400ms and `cardReveal`; the shipped values above are what the code uses and what `motion.test.ts` guards.
- Animate only `transform` and `opacity`. Never block input while an animation plays. Everything drops to 0.01ms under `prefers-reduced-motion`.

### Screen motion tokens (`index.css`, used by `client/src/screen-motion.css`)

| Token | Value | Use |
|---|---|---|
| `--motion-dur-fast` | 150ms | backdrop fade, press and hover feedback |
| `--motion-dur-base` | 220ms | dialogs, seats, route fade, result rows |
| `--motion-dur-slow` | 300ms | results panel slide, Start button wake |
| `--motion-ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | default entrance |
| `--motion-ease-spring` | `cubic-bezier(0.34, 1.4, 0.64, 1)` | seat pop (slight overshoot) |
| `--motion-stagger` | 50ms | delay per ranking row (`--i` set inline) |

Screen-transition rules:
- Dialogs (rules, points breakdown, King, hand close-up, spy peek): backdrop fades, card fades and scales 0.96 to 1.
- Waiting room: a filled seat pops in (scale and fade) when a player joins; open seats stay still. The Start button wakes once (a 1.05 scale pulse) when it becomes enabled; never an infinite loop.
- Results: the panel slides up 16px and fades in; ranking rows stagger by `--motion-stagger` after a 120ms lead.
- Lobby: secondary buttons lift 2px on hover (hover-capable devices only, decorative) and press to 0.97. Primary and declare buttons keep their pressed-shadow.
- Route changes: the route container cross-fades (opacity only).
- `screen-motion.css` ends with a `prefers-reduced-motion: reduce` block that sets `animation: none` and `transition: none`; `motion.test.ts` guards it.

### Card flights (`client/src/motion/`, `motion.css`)

Every card move at the table flies: deal, draw, discard, replace, eliminate, penalty, transfer, Queen/King swap and reshuffle. `GameContext` diffs card ids between game states (`diffMoves`) and publishes the moves; one `<FlightLayer>` on the board (mounted in the same place for the waiting room and the table, so the first deal is caught) plans and runs them.

| Preset | Flight | Arc | Flip | Tilt / overshoot | Deal stagger |
|---|---|---|---|---|---|
| **Quick** (default) | 350ms | 24px | 240ms | none | 80ms |
| Showy | 700ms | 60px | 420ms | ±8°, 4% | 84ms |

Rules:
- A ghost (an inert copy, `aria-hidden`, no ids or buttons) flies in a fixed overlay; the real card waits in place at opacity 0 (`[data-flight-hidden]`) and stays clickable. Only `transform` and `opacity` animate (Web Animations API).
- Hidden information: a ghost shows a face only when the viewer already saw that face at the origin (your drawn card, your own face-up card). Everything else, including every opponent draw and every swapped card, flies face down. A face-down ghost that lands on the face-up pile hands over to the real top card turning over (`.motion-flip`, `--flip-ms` = the preset's flip time).
- The pile draws its previous top card underneath (`.pile__under`, visible only while the new top is flight-hidden), so the pile never looks empty mid-flight. Only the top card carries `data-card-id`; the caption never hides.
- Anchors: `data-anchor = deck | pile | seat:<i> | hold:<i>`. An opponent's drawn card lands on their **hold spot**: an invisible card-sized box at the bottom centre of their own seat block, over the name plate, so it never covers another seat (6 players at 390×844 included). Your own drawn card lands on the deck (`.deck__drawn`).
- The deal comes off the deck one card at a time, round the table seat by seat (80ms apart, so each deal tick sounds on its own).
- A Queen/King swap: the two cards fly to each other's slots, then both slots glow in the power colour (`--power-blind` / `--power-seen`) for two 0.8s pulses. The glow is a static ring on `.hand-slot[data-swapped]::after` whose **opacity** animates; under reduced motion it is a steady ring. The chip line says whose cards traded places (`swapText`).
- Reduced motion: no flights at all (the layer is `display: none`); sounds still play. A hidden tab jumps every flight to its end.
- Stacking (`index.css`): `--z-flight` 80 (the flight layer, portalled to `<body>`) < `--z-topbar` 85 (top bar and its menu) < `--z-closeup` 90 (the 9/10 peek callout) < `--z-dialog` 1000000 (rules, points breakdown, King, hand close-up, declaration). Material Tailwind overlays sit above the flight layer too.

### Sound (`client/src/sound/`)

Synthesised with Web Audio (no files, no CSP change). The first tap or key anywhere unlocks audio (`installAudioUnlock()` in `main.tsx`). At most 4 sounds overlap; a hidden tab plays only the your-turn ping.
- Card moves sound when their flight takes off: deal and reshuffle `deal` (ticks at least 80ms apart on the audio clock), draw `draw`, discard / replace / transfer `place`, eliminate `eliminate`, penalty `penalty`, swap `swap`. A two-legged move (swap, replace) sounds once.
- `yourTurn` once when the turn passes to you; `tick` once a second in the last 5 seconds of your own clock; `win` or `lose` once when the round ends.

### Table menu settings

- **Card motion: Quick / Showy**: one item that switches between the two; saved in `localStorage` `declare.motion` (default `quick`).
- **Sound: on / off**: a `menuitemcheckbox`; saved in `localStorage` `declare.sound`. Its tooltip and the rules dialog ("Motion and sound") say that the iPhone/iPad silent switch mutes sound too.
- Both change in place (the menu stays open) and apply to every table on that device.

## Do's and Don'ts

Do:
- Keep every hand a 2×2 grid; penalty cards go in new columns on the right, never a new row.
- Use the power color everywhere that power is mentioned, and give every power-related highlight a text or icon cue as well as color.
- Use tokens (`var(--…)` / Tailwind theme), not raw hex.
- Cards: frame by suit (charcoal for clubs and spades, red for hearts and diamonds), a bare suit glyph the same size as the rank, and the label and points on every face-up card.
- No scrolling and no clipped card at 2–6 players: the `layoutTable` formula in `client/src/utils/tableLayout.ts` sizes everything. Do not hard-code card sizes on the table.
- The deck is the draw control.
- Use a 2px marigold `:focus-visible` outline with 2px offset.
- Keep Tailwind v4 set up with `@import "tailwindcss"` and `@config` in `index.css`.
- Test layouts at 360px width, with long display names, and with `docs/layout-check.md`.

Don't:
- Don't use emoji as icons (inline stroke SVG instead); `no-emoji.test.ts` enforces it.
- Don't put white text on marigold or coral; use `ink`.
- Don't add soft gradient washes or blurred drop shadows to UI chrome.
- Don't add a Draw button; the deck is the button.
- Don't use pure black or the background ink for a club or spade frame; it is `card-charcoal`.
- Don't introduce new accent colors or a light theme without updating this file.
- Don't animate layout properties (width, height, top, left).
- Don't rely on hover for anything the user must do on mobile.
