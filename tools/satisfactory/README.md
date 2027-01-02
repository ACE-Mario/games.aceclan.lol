# Satisfactory tools

- `blueprint_gamedata.py <SatisfactoryTools data1.0.json> <out>`: builds `satisfactory/blueprints/game.json` (item names,
  machine recipes, building power) from https://github.com/greeny/SatisfactoryTools `data/data1.0.json` (MIT; no images).
- `blueprint_buildcosts.py <SatisfactoryTools data1.0.json> <out>`: builds `tools/blueprint-organiser/data/buildcosts.json`
  (what each building costs to place) for the Blueprint Organiser's cost check.
- `blueprint_api_mock.py [folder]`: local stand-in for the ACE Stats mod's blueprint API (`satisfactory/blueprints/API.md`).
- `render_blueprint.js`: `node tools/satisfactory/render_blueprint.js <x.sbp | folder> --out <dir> [--views iso,top,front,low] [--size 1600x1000] [--jpeg]`
  draws blueprints with the Blueprint Organiser's 3D page in headless Chromium (ACE's own models, the game's paint colours
  and glass) and writes `<name> - <view>.png` + `<name>.json` (part counts, paint used, classes not in game.json). On the PC
  the Organiser's `--render` does the same with the real game models.
- `test_blueprints.js`: `node tools/satisfactory/test_blueprints.js` checks `analyze.js` on `samples/`.
- `test_live_map.js`: `node tools/satisfactory/test_live_map.js` opens the live map on `?sample` (serves the repo on port 5079) and checks outlines, belt trace, Area box, search, floors and the phone sheet.
- `samples/`: `release-two-foundations` is a real game file from satisfactory-file-parser's tests (MIT); the others were
  written with that library for testing (made-up layouts).
- `shared/vendor/satisfactory-file-parser.min.js`: esbuild bundle of @etothepii/satisfactory-file-parser 4.1.2 exposing
  `window.AceSFP.parseBlueprint(name, sbpArrayBuffer, cfgArrayBuffer)`.
- `recipe_gamedata.py <SatisfactoryTools data1.0.json> <out>`: builds `satisfactory/recipe/data.json` for the factory
  planner (items, machine recipes with an alternate flag, machine power and build cost, rough map-wide resource amounts).
- `test_recipe.js`: `node tools/satisfactory/test_recipe.js` checks the planner's solver on plans with known answers.
