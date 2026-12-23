# Satisfactory tools

- `blueprint_gamedata.py <SatisfactoryTools data1.0.json> <out>`: builds `satisfactory/blueprints/game.json` (item names,
  machine recipes, building power) from https://github.com/greeny/SatisfactoryTools `data/data1.0.json` (MIT; no images).
- `blueprint_api_mock.py [folder]`: local stand-in for the ACE Stats mod's blueprint API (`satisfactory/blueprints/API.md`).
- `test_blueprints.js`: `node tools/satisfactory/test_blueprints.js` checks `analyze.js` on `samples/`.
- `samples/`: `release-two-foundations` is a real game file from satisfactory-file-parser's tests (MIT); the others were
  written with that library for testing (made-up layouts).
- `shared/vendor/satisfactory-file-parser.min.js`: esbuild bundle of @etothepii/satisfactory-file-parser 4.1.2 exposing
  `window.AceSFP.parseBlueprint(name, sbpArrayBuffer, cfgArrayBuffer)`.
