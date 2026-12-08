# Stockfish in the Chess Room

`stockfish-19-lite-single.js` and `stockfish-19-lite-single.wasm` are **Stockfish 19 (lite, single-threaded)** from
[Stockfish.js](https://github.com/nmrugg/stockfish.js) by Nathan Rugg / Chess.com, built from
[Stockfish](https://github.com/official-stockfish/Stockfish) by the Stockfish developers. They are unchanged copies
of the files in the `stockfish` npm package, version 19.0.1 (https://www.npmjs.com/package/stockfish/v/19.0.1).

Licence: **GNU GPL v3** (the full text is in `COPYING.txt` next to these files). The source code is at:

- https://github.com/nmrugg/stockfish.js (the WebAssembly build, tag v19.0.1)
- https://github.com/official-stockfish/Stockfish (the engine)

The Chess Room talks to it over the UCI protocol in a Web Worker (see `../engines.js`). Nothing else in this repository
is linked into it, so the rest of the ACE code keeps its own licence.

The lite build is about 1.8 MB and needs no special server headers. Any other UCI engine compiled for the browser
(a stronger full Stockfish, Lozza, ...) can be added the same way: see `../ENGINES.md`.
