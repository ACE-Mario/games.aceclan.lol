# Chess Room bots

The Chess Room (`hangout/rooms/chessroom.js`) has three kinds of bots. They all think in the browser of whoever
puts them in a chair, never on the games server.

## 1. Built in

- **ACE bots** (`ai.js`, run in `bot-worker.js`): our own engine with different personalities. Rookie, Chaos Goblin,
  Club Player, The Fortress, The Berserker and ACE Engine. Their settings are in `engines.js` (`BOTS`, the `style`
  of each one). A new personality is one more entry: change the weights (`kingAttack`, `kingSafety`, `material`,
  `trade`, `checks`, `noise`, `randomMove`, `depth`, `time`).
- **Stockfish 19** (lite, single-threaded WebAssembly, `stockfish/`, GPL v3, see `stockfish/README.md`) at
  1350, 1700, 2100 and 2600 (UCI_LimitStrength) and Max.

## 2. Engines on the PC (`engines/`)

Any chess engine that speaks UCI and runs in a browser Web Worker can be dropped into `engines/` and listed in
`engines/engines.json`. Everyone in the room then sees it in the bot list. For example the full Stockfish 19 NNUE
(about 100 MB, stronger than the lite one), from https://github.com/nmrugg/stockfish.js/releases :

```json
{ "engines": [
  { "id": "sf-full", "name": "Stockfish 19 Full", "file": "stockfish-19-single.js", "elo": 3500,
    "blurb": "The full-size Stockfish net. Slow to load the first time.", "movetime": 2000,
    "options": { "Hash": 64 }, "limitElo": 0 }
] }
```

- `file` is the engine's .js file in `engines/` (its .wasm goes next to it).
- `options` are UCI options sent once at start (`setoption name Hash value 64`).
- `limitElo` (optional) turns on UCI_LimitStrength at that Elo. `movetime` is milliseconds per move.
- Engines that need `SharedArrayBuffer` (multi-threaded builds) won't run: pick the "single" builds.
- Keep the engine's licence file next to it (Stockfish is GPL v3: keep COPYING and link the source).

## 3. Your own bots (import in the room)

At the bot wall (or Bots > Import a bot) pick a `.js` file. It stays in that browser only.

- A **UCI engine** in one .js file (anything that answers `uci` with `uciok`) is run as it is.
- A **simple bot**: a file with a `chooseMove(game)` function that returns one of `game.moves`. "Get the bot
  template" downloads a starting point with everything `game` has in it. It can be `async`.
