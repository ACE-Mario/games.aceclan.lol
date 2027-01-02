# ACE Blueprint Organiser

Windows app for sorting Satisfactory blueprints, because the in-game blueprint menu is painful.
C# / WinForms, .NET 10, one self-contained `.exe` (no console window). Third-party code: WebView2, and CUE4Parse +
CUE4Parse-Conversion (MIT) for the real game models.

## What it does

- Shows every blueprint in a world's folder (`%LOCALAPPDATA%\FactoryGame\Saved\SaveGames\blueprints\<world>\`) as a
  list or picture tiles (3D block thumbnails, belts/pipes/rails along their real splines from `mSplineData`), with
  size, parts, cost, machines, items per minute in/out, power, and "also in <other world>" copies. Search covers it.
  Nothing selected = an overview of the world (sorted progress, biggest, changed lately).
- **3D view** (`App/Viewer3D.cs` + `viewer/viewer.html`): a WebView2 page running the same renderer, ACE's own models
  and blueprint reader as map.aceclan.lol (`satisfactory/3d/factory3d.js`, `models.js`, `belts.js`,
  `satisfactory/blueprints/view3d.js`, `analyze.js`, `game.json`, `shared/vendor/three-ace.min.js`,
  `satisfactory-file-parser.min.js`). Those files are built into the exe from this repo (see the csproj) and unpacked
  to `%LOCALAPPDATA%\ACE Blueprint Organiser\viewer`. Drag to turn, right-drag to move, wheel to zoom, Top, Spin,
  Picture (saves a .jpg), big window. Without WebView2 it falls back to the flat painted preview (`App/Preview.cs`).
- Edits the **in-game menu**: categories, sub-categories and the order of blueprints. That menu is NOT in the blueprint
  files; it's the `mBlueprintCategoryRecords` property of the save's `BlueprintSubsystem` actor
  (class `BP_BlueprintSusbystem_C`, the game's own typo). Each category: `CategoryName`, `IconID`, `MenuPriority` (float,
  the order; Undefined = FLT_MAX), `IsUndefined`, `SubCategoryRecords` (each: `SubCategoryName`, `MenuPriority`,
  `IsUndefined` byte, `BlueprintNames` string array in menu order).
- Drag and drop in the menu tree, from the list, and onto "Other worlds" (copies the files). Auto-sort suggests a
  category from what each blueprint makes. Duplicate finder. Rename, delete (moved to a Deleted folder, never lost).
- Backups (`Documents\ACE Blueprint Organiser\Backups`): before every menu save it zips that world's blueprint folder +
  the save (same zip layout as a full backup), then prunes automatic backups to the newest 20 plus one a day for 30 days
  (settings `BackupKeep`, `BackupDays`; `Library.PrunePlan`). "Back up now" zips every world and is never pruned.
  Every restore makes a full backup first. Restore puts files back.
- **Undo / redo** (`Core/History.cs`): Ctrl+Z / Ctrl+Y undo menu moves, renames, deletes and description edits (file
  jobs carry their own undo). Click "Menu changed" in the status bar for the list of changes not saved to the game yet.
  Closing with unsaved changes offers Save / Don't save / Cancel (a rename that isn't saved drops to Undefined in game).
- **Deleted** tool bar button: everything deleted with the app (`Documents\ACE Blueprint Organiser\Deleted`, each
  dated folder has `from.txt` = name and world), with Restore (adds " (2)" if the name is taken again).
- **Folder watch**: blueprints saved in game while the app is open show up by themselves; ones that weren't there when
  the world was last opened are marked **new** (settings `Seen`). Show › New since last time lists them.
- **Sort rules** (`Core/SortRules.cs`, settings `Rules`): "name starts with RAIL → Trains › General", "makes Motor →
  Production › Motors", or any search words. First match wins; Auto-sort uses them before its own guess.
- **Search words** (`Core/Query.cs`): `makes:motor needs:coal costs:concrete machine:refinery in:production name:rail
  mk2 parts>100 power>50 is:new is:unsorted is:shared is:stale is:versions -word "two words"`. Three filters stack under
  the search box: Show, Kind and Designer (Mk.1/2/3: 4, 5 and 6 foundations).
- **Ctrl+M** move box: type part of a category, Enter moves the selection there ("Trains > Freight" makes a new place).
  Alt+Up/Down moves the selected menu entry.
- **Description and colour** (palette button / right-click): writes the `.sbpcfg` like the Blueprint Designer does.
  Only version, description, icon id and colour are rewritten; every byte after the colour (icon library path, "last
  edited by") is copied as it was. The icon is left alone.
- **Versions** (`Core/Versions.cs`): "Smelter", "Smelter 2", "Smelter v3 (old)" are grouped by name stem; the details
  list what changed and right-click › Compare with shows it all. Each time a blueprint file changes, the old file is
  kept in `Documents\ACE Blueprint Organiser\Versions\<world>\<name>\` (last 10), right-click › Older copies.
- **Cost check** (`Core/GameData.cs`): the cost in a .sbp is what the game stored when it was saved. The app prices
  every fixed-size building with today's recipes (`data/buildcosts.json`, built by
  `tools/satisfactory/blueprint_buildcosts.py`) and flags the blueprint when the stored cost is lower. Belts, pipes,
  rails and wires cost by length and aren't counted, so it's a floor. Also: power at 100% before the 3D view has run.
- Share to the clan library at map.aceclan.lol/blueprints (`POST /api/blueprints/upload`, see
  `satisfactory/blueprints/API.md` when it lands), "keep in sync" re-uploads changed blueprints, Clan library downloads.

## Pictures without opening the app (`--render`)

    "ACE Blueprint Organiser.exe" --render <x.sbp | folder> [...] --out <folder>
         [--views iso,top,front,side,back,left,iso2,iso3,iso4,low] [--size 1600x1000] [--jpeg] [--slots slots.json] [--no-models]

Fully hidden (`App/RenderJob.cs`): the 3D page runs in an off-screen window that never takes focus or shows in the
taskbar, no console, no message boxes. It reads the real models those blueprints need from the installed game (same
cache as the app), then writes `<name> - <view>.png` and `<name>.json` (parts, paint used, classes the game data doesn't
know, parts drawn without a real model) per blueprint, `render.log`, and `done.txt` last. Exit code = blueprints that
failed. Start it with `Start-Process ... -Wait -PassThru` to wait for it. The cloud twin (ACE's own models) is
`tools/satisfactory/render_blueprint.js`.

## Paint and glass

Each part's `mCustomizationData` (analyze.js `paint`: swatch, custom colours, finish, pattern) goes through
`satisfactory/3d/paint.js`, which knows the game's swatch IDs and default colour slots. Like the game, the paint
MULTIPLIES the part's own material: white paint on concrete stays concrete-coloured, FICSIT metal takes it fully. Real
models: `GlbWriter` marks each material paintable (the game's paint colour parameters) or glass (translucent +
GlassColor) and embeds the paint mask (AOMasks) as the glTF occlusion texture; `viewer/real.js` tints per instance in
the shader (mask green = primary, blue = secondary) and draws glass see-through. Cache format 2 re-exports old models.

## How saves are changed

`Core/SaveFile.cs` reads the save header, unpacks the zlib chunks, walks the levels to the persistent level's
BlueprintSubsystem object, and replaces only that one property's bytes, fixing the three size fields around it
(object size, level data size, body size). Everything else is copied byte for byte. Before replacing the file it
writes a temp copy, reads it back and checks the menu matches. Refuses to write while `FactoryGame` is running.

## Build (works on Linux too)

    dotnet publish -c Release -o pub        # -> pub/ACE Blueprint Organiser.exe (win-x64, self-contained)
                                            # needs the repo's shared/vendor + satisfactory/3d + satisfactory/blueprints
    cd test && dotnet run -c Release -- <saves...>     # round-trip test of the menu writer on .sav files
    cd test && dotnet run -c Release -- <x.sbp ...>    # blueprint details
    cd test && dotnet run -c Release -- splines <saves>  # belt/pipe spline reader check
    cd test && dotnet run -c Release -- lib            # file jobs + library client (needs the mock API on :5077)
    cd test && dotnet run -c Release -- features <samples folder> <repo root>   # .sbpcfg writer, Mk, cost check, search
                                            # words, rules, versions, undo, Deleted restore, backups/pruning
    cd test && dotnet run -c Release -- models Build_ConstructorMk1_C ...   # export real models to the cache
    cd test && dotnet run -c Release -- models --all-from <blueprints folder> [--fresh]
    cd test && dotnet run -c Release -- models --parts <x.sbp>   # part classes + transforms as JSON

## Real game models (`Models/`)

`GameModels` finds the player's own Satisfactory install (Steam `libraryfolders.vdf` / Epic manifests), opens its
IoStore files with CUE4Parse (Unreal 5.6 files, Oodle-compressed: `oo2core_9_win64.dll` is taken from an Unreal Engine
or Alpakit install already on the PC, never downloaded) and writes one `.glb` per building class to
`D:\ACE Blueprint Organiser\models\<game build>\` (else G:, else LocalAppData) with `manifest.json`. Nothing read from
the game is ever committed, bundled, uploaded or shared. Meshes come from the construction script components, the
1.0 abstract instances (`mInstanceDataCDO`), `mSupportMeshInstanceData` and the first `mPoleVariations` entry; belts,
lifts, pipes, tubes, rails and wires stretch per placement, so the viewer keeps drawing those. GLB: metres, Y up,
origin = actor pivot, Unreal (x, y, z) cm -> (x, z, y) / 100, so a part goes at (X/100, Z/100, Y/100) with
rotation.y = -yaw. Base colour textures only (512 px); the game's paint colours aren't applied, so machines are white.
Log: `models.log` in the cache root. Toolbar "Game models: on/off" = settings `RealModels`.

Sample saves/blueprints for testing: `src/test/` of github.com/etothepii4/satisfactory-file-parser (MIT). Version
numbers used (`SaveCustomVersion`): UE5 = 37, world partition 38, object flags 49, per-level TOC version 51,
per-object package versions 53.
