# ACE Blueprint Organiser

Windows app for sorting Satisfactory blueprints, because the in-game blueprint menu is painful.
C# / WinForms, .NET 8, one self-contained `.exe` (no console window). No third-party code.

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
- Backups: zips all blueprints + the save before every menu save and every restore
  (`Documents\ACE Blueprint Organiser\Backups`). Restore puts files back.
- Share to the clan library at map.aceclan.lol/blueprints (`POST /api/blueprints/upload`, see
  `satisfactory/blueprints/API.md` when it lands), "keep in sync" re-uploads changed blueprints, Clan library downloads.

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

Sample saves/blueprints for testing: `src/test/` of github.com/etothepii4/satisfactory-file-parser (MIT). Version
numbers used (`SaveCustomVersion`): UE5 = 37, world partition 38, object flags 49, per-level TOC version 51,
per-object package versions 53.
