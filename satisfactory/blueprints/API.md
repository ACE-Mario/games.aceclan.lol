# Blueprint API (ACE Stats mod 1.3.0)

The blueprint library (`map.aceclan.lol/blueprints`, files in this folder) talks to the ACE Stats server mod on
Apex (web server on port 6065, `map.aceclan.lol` through Cloudflare). The mod owns the files; the page never needs
the clan PC. `tools/satisfactory/blueprint_api_mock.py` is a working Python copy of this spec for local testing
(`python tools/satisfactory/blueprint_api_mock.py <folder>` then http://localhost:5077/satisfactory/blueprints/).
The organiser app's Share button posts to the same upload route.

All replies send `Access-Control-Allow-Origin: *` and answer `OPTIONS` (the page lives on games.aceclan.lol too).

## Pages

| Route | What |
| --- | --- |
| `GET /blueprints` | `satisfactory/blueprints/shell.html`, embedded in the mod like `/` is |

## Where files live

The server's own blueprint folder: `FactoryGame/Saved/SaveGames/blueprints/<active session name>/` (`Name.sbp` +
`Name.sbpcfg`). That's the folder the game reads, so everyone on the server sees uploads in the build menu (after a
restart, under Undefined; categories live in the save, not the files). Next to them:

- `ace-blueprints.json`: `{ "<name>": { "by", "tags": [], "note", "added": unix, "versions": [{ "at": unix, "by" }] } }`
- `_versions/<name>/<at>.sbp|.sbpcfg`: the files an upload with `overwrite=1` replaced (`at` = old file's mtime)
- `_deleted/<name>.<unix>.sbp|.sbpcfg`: deleted blueprints (never really removed), plus `_deleted/<name>.<unix>.json` =
  its `ace-blueprints.json` entry at the time (by, tags, note, versions), so Restore can put it back as it was

## Routes

| Route | Reply |
| --- | --- |
| `GET /api/blueprints` | `{ session, restartNeeded: true, blueprints: [{ name, sbp, cfg, modified, added, by, tags, note, versions }] }` (`sbp`/`cfg` = byte sizes, `versions` = count) |
| `GET /api/blueprints/file?name=N&ext=sbp\|sbpcfg[&version=AT]` | raw bytes, `application/octet-stream`; 404 if missing |
| `GET /api/blueprints/versions?name=N` | `{ name, versions: [{ at, by }] }` newest first |
| `POST /api/blueprints/upload` | multipart/form-data: `sbp` (file), `sbpcfg` (file), `name`, `by`, `tags` (comma list), `note`, `overwrite` (`1` to replace). Reply `{ ok: true, name }` |
| `POST /api/blueprints/meta` | JSON `{ name, by, tags: [], note }` -> `{ ok: true }` |
| `POST /api/blueprints/delete` | JSON `{ name }` -> moves both files to `_deleted/` (and its entry to `_deleted/<name>.<unix>.json`) -> `{ ok: true }` |
| `GET /api/blueprints/deleted` | `{ deleted: [{ name, at, by }] }` newest first (`at` = the `<unix>` in the file name, `by` = who made it). **Not in the mod yet** (Dec 29): the page hides its Bin button while this answers 404 |
| `POST /api/blueprints/restore` | JSON `{ name, at }` -> moves `_deleted/<name>.<at>.*` back (and the entry into `ace-blueprints.json`) -> `{ ok: true, name }`; 404 if not in the bin, 409 if that name is taken again. **Not in the mod yet** |

Errors: `{ ok: false, error: "<words a person can read>" }` with 400 (bad name/files), 404, 409 (name taken and no
`overwrite`), 413 (too big), 429 (rate limit).

## Rules (anyone can upload: the person chose no code, Dec 22)

- Name: 1-64 chars, not starting with `.`, none of `\ / : * ? " < > |` or control chars. Defaults to the .sbp file name.
- Sizes: `.sbp` up to 4 MB, `.sbpcfg` up to 64 KB, whole request up to ~4.1 MB.
- `.sbp` sanity check: first six little-endian int32s = headerVersion (1..99), saveVersion (1..999), buildVersion,
  designer x/y/z (3..16 each). Anything else is refused.
- Rate limit: 20 uploads per IP per hour (use `CF-Connecting-IP` behind Cloudflare). At most 300 blueprints.
- Text fields trimmed: `by` 32, `note` 500, up to 8 tags of 24 chars, lower-cased.
- Delete and meta edits are open too (the person's choice), but delete only moves files to `_deleted/`.

## What the page works out by itself (no routes needed)

- Card summaries and pictures are cached in the browser (IndexedDB, `cache.js`) keyed by name + `modified` + size, so
  keep `modified` changing when a file is replaced, or people keep seeing the old card.
- "We have the alternates" reads the recipe planner's ticks (`ace-recipe-settings` in localStorage), not the server.
  If the mod ever exposes the save's unlocked schematics/alternates, the page could use those instead.

## Later (nice to have)

- If the game's blueprint subsystem can be told to re-scan the folder, do it after an upload and send
  `restartNeeded: false`; the page then stops saying "after the next restart".
