# games.aceclan.lol: overview

Read this first. It says what every folder, game and server file does, so you can answer "what does X do" or find
the code to change without reading the whole repo. `README.md` has the long version (rules of each game, set-up
steps); open it or the code only when this file isn't enough.

**Keep it current:** any PR that adds, moves, renames or removes a game, page, room, server module or shared file, or
changes how parts connect, updates this file in the same PR. One line per thing is enough.

## What the site is

ACE Clan's party games, Hangout and Tabletop. Two halves:

- **Static site** (everything except `server/`, `minecraft/`, `tools/`): plain HTML/CSS/JS, no build step, GitHub
  Pages at https://games.aceclan.lol. Always up. Each game is a folder with its own `index.html`.
- **Live games server** (`server/`): Python + Socket.IO, runs on the clan PC (`G:\AceClan\games.aceclan.lol`),
  reached at https://play.aceclan.lol through a Cloudflare Tunnel (`server/cloudflared.yml`). Online rooms,
  saves (`server/saved/`, not in git), uploads and the PC-only admin routes Jerry uses. Local test:
  `python server/server.py --local` then http://localhost:5050.
- The PC's auto deploy pulls `main` every minute and restarts the games server when nobody's playing, so merged
  static changes go live by themselves and server changes go live at the next quiet restart.

Other sites it talks to: `riot.aceclan.lol` (RIOT API on the PC: daily-game leaderboards, ACEdle scores, clan stats
for the Hangout's Trophy Room/History Hall), `jerry.aceclan.lol` (Jerry, the Discord bot: hides games, admin tabs,
error inbox). Those programs are on the PC, not in this repo.

**New game? Use the Game Kit (`GAMEKIT.md`):** `python tools/gamekit/gamekit.py new <id> "<Name>" [--template turns|rounds|vote]
[--category party]` writes a working game and lists it everywhere below (hidden until `gamekit.py show <id>`).

## Shared pieces (used by many games)

| File | What it does |
| --- | --- |
| `index.html`, `home.css` | Home page: shelves of game cards with category tabs. New game = add a card here, with `data-added="YYYY-MM-DD"` (shows "New" for 14 days) and `data-offline` if it plays without the games server. The server pill re-checks every 30 s while off; off = cards needing the server are dimmed and the pill/"what works now" chip shows only `data-offline` games. Hero "Pick for us" = the finder's random pick. Test: `node tools/test/home_finder.test.cjs` |
| `hidden.json` | Game ids hidden from the home page (Jerry's Games tab edits it); hidden games can't be spectated |
| `404.html` | Sends pre-Dec-8 links (`/sketch/?room=X`) to the new category folders |
| `favicon.ico`, `apple-touch-icon.png` | Site icon (browsers ask for `/favicon.ico` by themselves, so pages need no tag) |
| `shared/paths.js` | Which category folder each game id is in (`AcePaths.path(id)`). New game = add its id here |
| `shared/live.js` | Connects a page to the games server (player id, name, server online check) |
| `shared/room.js`, `room.css` | Start screen, lobby, seats, Leader tools (per-person Give seat / Move (swap) / Bot / Leader / Kick, "dropped out" card + red dot on Room) and log for the seated games. Kick is `admin_kick` in `server/server.py` (`kick`, 10 min ban in `room.banned`); seat moves are `admin_seat` / `admin_give_seat` in `base.py`. Test: `node server/playtest/leader_tools_browsers.js` (local server on 5050) |
| `shared/stage.js`, `stage.css` | Full-screen "stage" while a game is on; side panel becomes a Room drawer |
| `shared/site.css` | The shared "matte game night" look: tokens, fonts, `.ace-*` helpers, top bar, buttons |
| `shared/fx.js`, `fx.css` | Browser-made sounds + sound toggle, card/chip motion, confetti, end banner, avatars |
| `shared/showtime.js`, `.css` | Game-show kit: studio sounds, lighting cues, host lines, clock (Game shows shelf) |
| `gameshows/showbook.js`, `.css`, `look.css` | Game shows' Hall of Fame / records view and shared show styling (Kaboom uses the Hall of Fame too, with its "All-time feats") |
| `shared/scene.js`, `scene.css` | Party "sets": `<script src=scene.js data-set="studio">` paints a room behind the game (fixed layer at z-index -1: wall, floor, SVG props, slow ambient motion), swaps the colour tokens to that room's material (`body.set-on-<set>`, `--s-tex`/`--s-slab` for panels), drops the status plaque in, slides a phase card across on status changes (`data-cards="none"` or a pattern to limit) and plays the set's sting. Sets: studio, post, parlour, workshop, cellar, clippings, bureau, town, office, booth, stage, club (Mic Drop; its crowd + speakers move on `--md-beat` while `body.md-live`). A game can bring its own set without editing scene.js: `window.AceSceneSets = {name: {build, sting}}` loaded before it (Read the Room's `lounge`). Matte only: no gloss/glow/bright blobs |
| `shared/hostlines.js` | Host lines that react to the game: when scene.js reports a new status, plays one recorded line from the game's `voice/lines.json` whose `on` pattern matches (`voice/<id>.ogg`, recorded in the Voice Booth; silent if missing). Party games' `lines.json` hold these; the spoken How to play is `voice/howto.json` |
| `gameshows/set.js`, `set.css` | The TV studio around the 8 seated shows (loaded after room.js, wraps `AceRoom.start` like view3d.js): a drawn set per show behind the stage (mountains, wheels, monitor walls, chase ladder, bookcases, comedy club, targets, theatre) + truss + audience that cheers, mood fades (`body[data-gs-mood]`: right/wrong/tense/big, never flashing), title bumpers at big moments, a drawn host with captions + "How to play" tour in the lobby, question slide-ins, score count-ups (Spin/Big Board/Hunted). One `DIRECTORS[show]` per show turns state changes into events. `window.AceSet` = `{say, bump, mood, voice}` |
| `gameshows/<show>/voice/howto.json`, `lines.json` | Host voice script per show (recorded in `voicebooth/`): `[{id, text, context}]`, `howto-N` = How to play in order, `<event>_N` in lines.json = variants (game picks one). Audio = `voice/<id>.ogg` next to it, played with the caption when it exists, silent otherwise (Summit: voice only, its server writes the bubble text) |
| `shared/kit.js`, `kit.css` | Game Kit page side: `AceKit.start({game, render(s, ui)})` reads the game's `game.json` (title, options, rules) and wraps `AceRoom.start`; `ui` = `h()` DOM builder, button, choices (number keys 1-9), `field` (text box that keeps typing across redraws), `pad` (drawing pad that keeps its drawing, needs `party/relay/pad.js`), `vote` (pick a player), `awards`, `once`, `voice`, clock, scores, waiting (from the server's `s.waiting`), die. `?kitdebug` in the address shows a panel of what the server sent. Guide: `GAMEKIT.md` |
| `tools/gamekit/` | Game Kit tool: `gamekit.py new/check/sim/show/hide/remove/bump/templates`; `templates/turns` (push-your-luck dice), `templates/rounds` (everyone guesses a number) and `templates/vote` (write an answer, vote for the best, awards) are the starter games `new` copies (`__ID__`/`__NAME__`/`__CLASS__` placeholders; each template's `test.py` becomes `server/playtest/<id>_rules.py`). `kittest.py` = test table for rule tests (pretend clock, `move`/`refused`/`wait`/`view`) + the who-sees-what leak finder. `check` also lints (page moves vs `@move`, phase names/ends, bots without `bot()`). `sim` = bots play N games in-process: length, wins by seat, score gaps, time per phase, plus crashes (with a replay seed), stuck phases, refused bot moves and leaks (`--strict` fails on them; works on any game with bots). `bump` updates every kit game's `kit.js`/`kit.css` `?v=`. Tests of the kit itself: `python tools/gamekit/test_gamekit.py` (+ `test_kit_helpers.py`, in the quick test set) |
| `shared/cards.js` | Draws playing cards (poker, canasta, casino) |
| `cards-and-boards/tablekit/tablekit.css` | Dec 27 "real table" look for every cards-and-boards game: texture tokens (`--tk-felt`, `--tk-wood`, `--tk-paper`, `--tk-grain`, `--tk-carpet`, browser-made SVG noise, overlay-blended on a colour), room backdrops (`body.tk-den` / `tk-carpet` / `tk-study`, or `--stage-bg: var(--tk-room-den)`), card stock on `.pcard`, voice caption. Loaded before each game's style.css; each game's own "Dec 27 table look" block sits at the end of its CSS |
| `cards-and-boards/voice.js` | `AceTableVoice`: recorded dealer/host lines during play. Each game folder has `voice/lines.json` (`{id, group, text, context}`; groups hold alternative takes); a line plays only once `voice/<id>.ogg` exists (recorded in the Voice Booth, `voicebooth/`), silent otherwise. `say(group)`, `cue(key, token, group)` (says it when token changes), `rulesButton(spot, group)` (casino's per-table `rules-<table>` how-to-play); Voice on/off (shared `ace-voice` setting) shows once a line has played. Room games' spoken How to play is `voice/howto.json` + `shared/voicelines.js`, not this file. Casino lines are all in `casino/voice/` (prefixes rl/mw/bc/bj/cr/he/sl/vp) |
| `shared/view3d.js` | Optional 3D view on poker/canasta (removed from the six studio shows Dec 29: person wants them 2D only): 3D button in the stage tools (remembered, `ace-view3d`), wraps `AceRoom.start` to read each state, docks the page's board as a panel, lazy-loads `hangout/solo.js` |
| `cards-and-boards/table3d/` | Optional 3D table for landlord/snakes/crown/dice: `hook.js` (3D/2D switch, localStorage `ace-3d-<game>`, passes the AceRoom render state on, lazy-loads three.js), `table3d.js` engine (court bake, propkit, Hangout block people as counters, dice that land on the server's value, orbit cam), one adapter per game (`<game>.js`) |
| `shared/board.js`, `board.css`, `day.js` | Daily-game clan leaderboard (scores kept by the RIOT API) and the shared daily puzzle number |
| `daily/kit/` | Daily games' shared extras: browser stats/streaks, past puzzles (`?play=N`), today's dailies strip, `AceDaily.countdown(el)` (ticking "next puzzle in"), `AceDaily.failed(el, text)` (load error + Try again), `AceDaily.copy(text, note)` (Copy result, shows the text if the clipboard is blocked), daily frame CSS (incl. the one-row site bar on phones). Runs save the answers/rounds/puzzle they started with, so a patch mid-day can't change them |
| `daily/kit/scene.js`, `scene.css` | Daily games' look: illustrated line-art backdrop per game (hex runes, crossword pages, survey contours, tile stacks, sound rings; slow drift only), title badge, first-load entrance, `AceScene.stamp/ripple/count/deal` for reveals |
| `daily/kit/voice.js` + `daily/<game>/voice/lines.json` | Daily games' host (`AceHost`, on top of `shared/voicelines.js`): `lines.json` = the script (welcome, back, howto-N explainer, reactions; recorded in the Voice Booth as `voice/<id>.ogg`). `AceHost.say("right")` plays a random recorded one of right-1, right-2...; welcome once, "back" once a day, "Hear how to play" + Host on/off pill appear once lines are recorded; silent until then |
| `shared/shelves.js` | Game finder on the home page and Discord picker: category tabs, search (`/` key), "How many of you?" filter read from each card's first tag (player count, e.g. "2–16 players"; keep that tag first), "Played lately" chips (localStorage `ace-recent`), kind chips (Drawing, Voice & mic, Quiz, Bluffing... matched from all of a card's tags, `KINDS` in the file; a chip shows when 2+ games in view have it), "New" badges, "Pick for us" spotlight (die button; random game from what's showing), `AceShelves.serverDown(box, down)` |
| `shared/errors.js` | Sends page crashes to Jerry's Errors tab (server side: `server/error_report.py`) |
| `shared/discord-start.js`, `discord-game.js`, `discord-hello.js` | Discord Activity plumbing: routes ACEdle vs ACE Games, proxy paths, Games button |
| `shared/vendor/` | Bundled libs (three.js build, Socket.IO, Discord SDK, hls.js); pages in Discord can't load other sites |
| `signin/` | Discord sign-in on the web (casino wallet, remembered, optional). `?admin=1` also asks for an admin token (kept in sessionStorage) for `admin/`. `?admin=site` = for aceclan.lol/admin: the token goes back to `https://aceclan.lol/admin/#t=<token>` |
| `voicebooth/` | games.aceclan.lol/voicebooth: the ACE host's Voice Booth (owner-only, noindex, same sign-in as `admin/`, or no sign-in at http://localhost:5050/voicebooth/ on the PC). Lists every folder with `voice/lines.json` (the game's own lines) or `voice/howto.json` (spoken How to play, ids `howto-N`), both `[{"id","text","context"}]`, one line at a time with its context and a waveform. Two modes (switch at the top, kept in `server/saved/voicebooth/settings.json`): **AI voice** (default since Dec 27: ElevenLabs text to speech, model eleven_v3 by default, voice id kept on the PC only, never in the repo; "What the voice says" box = the line with [tags], saved per game in `voice/say.json` so captions stay clean; G = make, Make all = every line left in the game after a priced confirm, Stop, Listen through, older versions kept in `server/saved/voicebooth/versions/` (newest 6) with Use this one) and **My mic** (Dub Off's mic `party/dub/engine.js`, raw WAV in `server/saved/voicebooth/raw/`, ElevenLabs voice changer with Jerry's Clammy settings). Server `server/voicebooth.py`: key from `G:\Discord\keys.env`, stops under 10k credits; every finished line gets one loudness (-16 LUFS, two-pass loudnorm) and Opus `<game>/voice/<id>.ogg`; `voice/made.json` records how/from what text each .ogg was made, so a line whose text changes later shows as "changed" (orange). Publish commits only voice/*.ogg + say.json + made.json and pushes main. Tests: `server/playtest/voicebooth_check.py` (ElevenLabs faked), `tools/test/voice_lines_check.py` (every game's voice files) |
| `shared/voicelines.js` | `AceVoice`: games play a recorded line with `AceVoice.play(game, id)` (silent when the .ogg isn't there), `sequence` (warms up the next line's file), `lines`, on/off (`ace-voice`), and a window `acevoice:line` event per line with its `<audio>` (Court's demo syncs to it). `shared/room.js` loads it and adds a Listen button to the How to play box once a game's first `howto` line is recorded. Games that draw their own How to play steps in the lobby (Court `.kc-how`, Out of Context `.oc-how`, Winging It `.wi-how`) call `AceRoom.listen(game, el)` after each redraw; `AceRoom.playHowto(game, from)` / `stopHowto()` start/stop the reading from line `from` through the same state; reading state is shared so a redrawn button keeps "■ Stop" and the current line |
| `admin/` | games.aceclan.lol/admin: the ACE host's control panel (owner-only, noindex): live rooms + players (watch, message one room from its card, make leader ★, remove ×, removed list with "Let back in", close), message everyone (normal or warning banner, last messages as reuse chips), pause new games, switch single games off / all back on, restart / restart when empty / stop the server (live countdown), people-on graph for the last 24 h, an alerts strip (paused, games off, planned restart, server not answering, sign-in ending), server log (search, problems only, auto, copy), admin action log in plain words. "Sure?" buttons keep their first press across the 4 s redraw; "/" jumps to the room filter. Server side `server/admin.py`; owner = `ADMIN_DISCORD_IDS` in `server/discord.env`. Banners from it show on every page through `shared/live.js` (`ace-notice` event). Test: `python server/playtest/admin_panel_check.py` (own throwaway server + made-up admin id, then `admin_panel_browsers.js`) |
| `discord/` | ACE Games Discord Activity: the game picker (`hub.js`), one room per game per call. Picker extras (Dec 29): "Needs 3+" / "Up to 8" hints from each card's player tag vs people in the call, Invite button (SDK `openInviteDialog`, Discord sends it, no extra scope), lobby vs mid-game on live rooms, join countdown pauses while you search + Escape = Stay here, a small "X opened Y / Switch" note over your game when a friend opens another game (no auto-move), compact view in Discord's pop-out (`ACTIVITY_LAYOUT_MODE_UPDATE` mode 1 -> `body.dc-pip`), focus returns to the card you left. Test with `?dctest=1&dcpeople=4` (fake call size) |
| `satisfactory/` | Loser Inc live map (Satisfactory server), squaremap style: full-screen Leaflet map (`shared/vendor/leaflet.*`; art = person's 8192 px in-game map as `map.jpg` + `tiles/`, © Coffee Stain) with players, trains, drones, machines, foundations/walls and every building at its real footprint (from the mod's `/api/satisfactory/world`, asked once a minute, cached in localStorage; belts/pipes/rails drawn from its splines), belts/rails (belt and pipe ends are joined to the machine within 10 m, since the mod gives port positions, not machine middles), and a side panel with tabs (power, production, factory, storage finder, trains). Machines matched to their /world outline (by id, else the snapshot point inside it) are drawn as that outline in their state colour (working / idle / paused / off / no recipe, `STATE` in `app.js`); their dots only show zoomed out, and below zoom -1.5 machines become one marker per factory (`drawClusters`). Up close the blurry art fades and an 8 m foundation grid (lined up with the factory's foundations) is drawn; Layers box also has Darker map and a Floors slider (floors = foundation-top heights; `zOK()` filters outlines, belts, dots). Belts get thicker by tier. View kept in the address as `?at=X,Y,zoom` (game metres) + a Copy link tool button; Follow button on pioneer/train popups; overlapping name labels are nudged apart. Phones: the panel is a bottom sheet (handle / swipe). `explore.js` = plug-in: belt trace (click a machine: belts back to its suppliers light blue, forward gold; graph from /world belts' from/to or their ends inside a footprint, through splitters/mergers/lifts), Area box (Shift+drag or the box tool; Area tab: machines, power, in/out/inside, storage, `?area=` link, Open in planner = recipe/ `#plan=` with the box's outputs as targets and inputs as supplies), map search (`AceMap.addSearch` lets plug-ins add results; resources.js adds free nodes). Test: `node tools/satisfactory/test_live_map.js` (?sample, desktop + phone). `resources.js` = plug-in (through `AceMap.addLayer/addTab` at the end of `app.js`): Resource nodes + Collectibles layers and a Resources tab (free/all nodes per purity, nearest nodes/slugs/Somersloops to a pioneer) from ACE Stats 1.4's `/api/satisfactory/nodes`. `admin/` = owner admin page (noindex, unlinked): admin key; header server line (session, online, tick rate, tier, ACE Stats 1.7.1+ or older, from the public `/api/satisfactory`); Pioneers bar that refreshes itself every 10 s with a card for the picked pioneer (position, Find on map, Noclip on/off, Collect everything with a dry run first: 1.5 routes `/api/admin/noclip` + `/api/admin/collectall`); tabs Give items (search, shelves and stack sizes from `admin/items.js`, made by `tools/satisfactory/build_admin_items.py` from SatisfactoryTools data; 1 stack / 5 stacks buttons, your kits + ready-made kits), Teleport (map, saved spots), Take down a build, Admin log (kind + text filters); open tab kept in the address and localStorage. Routes `/api/admin/*` (header `X-Ace-Key`) documented at the top of `admin/admin.js`. Test: `node tools/satisfactory/test_admin_page.js`. `admin/area.js` = "Take down a build" plug-in (registers in `window.AceAdminPlugins`, started by `admin.js` after sign-in): drag a box on a map of every building, preview by type (untick to keep), refund to a pioneer / crates there / nobody, two-press delete (the mod makes a `BeforeAreaDelete_` save first), Undo list that loads that save. Routes `/api/admin/area/*` from ACE Stats 1.7.1 (`AceStatsArea.cpp`), listed at the top of `area.js`; an older mod shows "needs the 1.7.1 update". Mock + test: `tools/satisfactory/admin_api_mock.py`, `tools/satisfactory/test_admin_area.js`. `admin/place.js` = "Place the city" plug-in (ACE Stats 1.8.0 routes `/api/admin/ground` + `/api/admin/spawn*`, listed at its top): finds the best spot on the map for ACE City (whole-map ground scan at 40 m: no water, not over builds or nodes, little up-and-down, near the base), fits it to the ground at 8 m (`admin/cityfit.js`, pure, also run in Node: each cell its own height in 1 m steps, at most 1 m between neighbours, buildings and mall plots flat, 1 m ramps, white skirt walls where the land drops), map preview coloured by fill height, turn/nudge, two-press Place (dry run first, then the server spawns it in chunks after a safety save), Take down list. The plan is `admin/city-plan.json` from `tools/satisfactory/city/placeplan.js`. Tests: `node tools/satisfactory/test_cityfit.js`, `node tools/satisfactory/test_admin_place.js` (mock has made-up hills). `shell.html` files (map, `blueprints/`, `admin/`) = same pages with absolute games.aceclan.lol links; ACE Stats 1.4+ fetches them from games.aceclan.lol every 10 min (embedded copy as fallback) and serves them + `/api/satisfactory` itself on Apex port 6065 (map.aceclan.lol via Cloudflare), so keep each shell in step with its index.html. Fallback data: `server/satisfactory.py`. `satisfactory/3d/` = the 3D renderer behind the blueprint previews (site + Blueprint Organiser app): `3d/factory3d.js` (frees GPU buffers between blueprints, sleeps while hidden, shadows centred on the build), ACE's own models `3d/models.js`, belts `3d/belts.js`, data contract for ACE Stats 1.3's `/api/satisfactory/world` in `3d/README.md`, `?sample` = made-up test factory (`3d/sample.js`). The first-person walk-around view was switched off Dec 23 (person: too gimmicky) and its code removed Dec 29. Not a game, not on the home page |
| `satisfactory/blueprints/` | Blueprint library (map.aceclan.lol/blueprints; `shell.html` = copy with absolute links for the ACE Stats mod to serve): server's blueprints with 3D preview (`view3d.js`: orbit camera on the shared `../3d/factory3d.js` renderer and models; zoom-out limited to a few times the build's size; a no-WebGL browser gets a note instead and the rest of the page still works), cost vs storage, items/min (`analyze.js`, game data `game.json` from `tools/satisfactory/blueprint_gamedata.py`), upload/download, versions + diff, Plan a chain, "Will it fit?" on the live map (`fit.js`, loaded by `../app.js` on `?fit=`). Dec 29 pass: card summaries + angled 3D card pictures cached in the browser's IndexedDB (`cache.js`, keyed name+date+size; pictures drawn one at a time on a hidden viewer by `thumbs.js`), Makes/Uses filters, "We can afford it now", "We have the alternates" (reads the recipe planner's My recipes ticks, localStorage `ace-recipe-settings`), sorts (output, machines, cheapest, least power), card notes (alternates, Power Shards, Somersloops, slow belts), "Before you place it" + "Belts and pipes" check in the side panel (`analyze.js` `altCheck`/`flowChecks`/`summary`), Compare any two, Download shown (a tag = a set), Copy link, Copy the folder path, designer Frame + floor Cut in the 3D preview, Bin with Restore (shown only when the mod answers `/api/blueprints/deleted`, not in the mod yet). Reads .sbp with `shared/vendor/satisfactory-file-parser.min.js` (MIT). API served by the mod: `API.md`; local stand-in `tools/satisfactory/blueprint_api_mock.py`; test `node tools/satisfactory/test_blueprints.js` |
| `mcworld/` | ACE Minecraft World: walk or fly around old Minecraft world saves in the browser (the MC server is gone). `anvil.js` reads region/chunk NBT (1.13+, pre-1.13 numeric ids, gzip/zlib/LZ4), `blocks.js` block colours + shapes (no Mojang textures), `mesher.js` face-culled meshes with smooth light/AO, `worker.js` fetches + meshes off the main thread, `things.js` signs / chest contents / lectern books from block entities, `far.js` far-away land past the draw distance (made from the region maps), `app.js` fly/walk camera, cut-away view (C), sign labels + sign search, open chests (E), minimap (N), saved places (localStorage, B), photos (O), time-of-day slider, region overview map with markers, players' last spots, `#w=&d=&p=` links (pasting one in an open viewer works too), "open a world folder from this computer". Server side `server/mcsave.py`. Not a game, not on the home page |
| `incremental/` | Critical Mass, ACE's incremental game (incremental.aceclan.lol through the games server's host route `INCREMENTAL_HOSTS` + tunnel; always-up copy at games.aceclan.lol/incremental). Single-player. Saves: `save.js` (localStorage `criticalmass.save`, versioned + checksum + migrations, rolling backups, export/download, one writer tab) + optional cloud save code via `server/incremental_cloud.py` (`/api/incremental/*`, revisions in `server/saved/incremental/`). Area 2 Fusion: `fusion.js` (rules) + `fusion-ui.js` (screen), `sim/journey.js` whole-journey bot. `core.js` = all rules and the balance table `BAL`/`SHOP`/`LAB`/`FALLOUT` (also runs in Node), `ui.js` = page (SVG reactor art, heat gauge, vent wheel, tabs, synthesised sounds, offline catch-up capped at 1 h incl. frozen tabs, hold-to-buy, phone Vent dock, Logbook options: number format, chime; past Meltdowns). Rhythm (clean-vent streak) and Isotope away rate live in `BAL`, `style.css` = control-room look. `sim/sim.js` = bot playthrough timeline (`--runs N`, `--lazy`), `sim/check.js` = pacing test in the quick set. Design notes: `README.md` there. Not on the home page |
| `sheet/` | games.aceclan.lol/sheet: a player's Tabletop character sheet on its own page, in the Tabletop look (`body.tt-page` + `together/dnd/look.css`). `gamessheet/` just redirects there |
| `shared/howto-video.js` | `AceHowtoVideo`: "▶ Watch video" on a game's How to play box + a pop-up player for its narrated how-to-play video. The videos are NOT in git: they're files on the PC (`G:\AceClan\Downloads`, named "<Game> - how to play (narrated).mp4") streamed by `server/howto_videos.py`, so the button only shows when the server is up and has that game's file. `shared/room.js` loads it on its own and puts the button beside Listen (`AceRoom.listen` places both, incl. games that draw their own steps); Ace Agents loads it directly (start screen + How to play box). Plays in the Discord Activity too (goes through `AceLive.SERVER`) |
| `together/voice.js` + `<game>/voice/` | Recorded voice lines for Board, Bingo, Tabletop and the sheet (Dub Off style: the person records them). Same files as the Voice Booth: `voice/howto.json` = "Hear how it works" button on the start screen, `voice/lines.json` = tips played once per browser at a moment (`TogetherVoice.setup({room, classes, clicks})` at the bottom of each page); `voice/<id>.ogg` plays if it exists, else silence. Own player (not `shared/voicelines.js`) because these pages time lines by page moments and the sheet isn't in `AcePaths`; follows the sound switch and `ace-voice` off, shows subtitles |
| `satisfactory/recipe/` | Factory planner (map.aceclan.lol/recipe; `shell.html` = copy with absolute links for the ACE Stats mod to serve, keep it in step with `index.html`). Two modes. **Factory board** (default; `modeler.js` draws Modeler-style tiles with item chips, `modelcalc.js` works out the numbers; `icons.js` = item/building icons: local `icons/` folder on the owner's PC (exported from their own install, gitignored), else hotlinked from satisfactory.wiki.gg, else our own drawn icons): place machines from a recipe chooser ("+ Add", or double-click or right-click the background; Enter takes the top match), drag belts port to port (drop on empty board = chooser of recipes that fit), tile types recipe / Input (Miner, Extractor, Well) / Output / AWESOME Sink / splitters, right-click (or double-click) a machine for clock speed (quick 50-250 % buttons, Power Shards counted), Somersloops (slots per building in `modelcalc.js` SLOOPS: output x (1 + filled/slots), power x that squared) and other recipes / duplicate / delete, right-click a belt label to delete it, red belt labels = more than one Mk.6 belt (1200) or Mk.2 pipe (600) carries, right-drag to box select, Ctrl+Z/Y/C/X/V, zoom buttons, limits typed as 1.2, 6/5 or 1 1/5, calculators Full (even splits + priority splitters) / Basic / Manual ("?" when undetermined) / None, blank = nothing limits it, an output port with belts must send all it makes down them (so plans opened on the board end in Output tiles), power plant Power ports feed the grid (no belts), summary panel (MW used / made / to spare, machines, Power Shards, Somersloops, in/out, sink points, alternates, too-full belts), phones: one-line header, sliding toolbar, long press = right-click, two-finger pinch zoom, boards saved in localStorage `ace-modeler`, export/import `.acefactory.json`. **Tidy** (button or T; `tidy.js`, layered Sugiyama layout: columns by longest path, stand-ins for belts that skip columns so they bend round tiles via `via`, barycentre sweeps + transpose to cut crossings, pool-adjacent-violators for heights; also used when a plan is put on the board; select 2+ tiles to tidy only those), semantic zoom (host `.zfar` under 45 % = product icon + count only, `.zmid` hides empty limit boxes; empty limit boxes only show on hover/selection), mark as built (B or the menu; tiles dim with a tick, summary shows "x of y machines built"), Find (Ctrl+F), arrows nudge, space-drag / middle-drag pan, F = fit selection, Shift+1 = fit all, line up selected tiles (menu), trackpad two-finger scroll pans and pinch zooms (settings "Scroll wheel"), recent recipes first in the chooser, summary folds to a thin strip, "Copy build list" (plain text for Discord). **Best recipes**: wish list (items + per minute, or "as much as I can" under resource limits), what "best" means (fewest raw resources weighted by rarity, least power, fewest machines, least of one resource), free inputs (incl. "Use my factory's spare" from the mod's live `/api/satisfactory`), my alternates / never-use recipes / Converter ore swaps (off by default), all in localStorage; "Read my save file" (`savealts.js`: unpacks the .sav's zlib chunks in the browser and lists every `Recipe_..._C` name, i.e. the recipe manager's available recipes; nothing uploaded) ticks exactly the unlocked alternates; "Somersloops I can spare" (`plan.sloops`): `planner.js` adds a full-Somersloop column per recipe that has slots (output x2, power x4) with a budget row, then rounds those to whole machines; share link `#plan=`. Views: flow chart (the board in read-only preview mode; `graph.js` still supplies the plan model + column layout), Buildings (machines at even clocks, power, build cost), Research recipes (every recipe for an item costed side by side + "alternates worth hunting" for the plan), My recipes; "Put this plan on the board" opens it as a board. Solver: `lp.js` (own two-phase simplex, checked against HiGHS), `planner.js` (builds the linear program). Data `data.json` from `tools/satisfactory/recipe_gamedata.py` (SatisfactoryTools, MIT, no images; it adds every power plant (coal, fuel, biomass, nuclear) as fuel -> made-up item `Power` (1 a minute = 1 MW, plus nuclear waste) "recipes" with `gen` MW, so power and plutonium/ficsonium chains can be planned; "Power the machines too" (`selfPower`) makes the plan also generate what its machines use, "Power from" pins the fuel; leftovers the sink refuses are flagged). Test `node tools/satisfactory/test_recipe.js` |
| `tools/blueprint-organiser/` | ACE Blueprint Organiser: Windows .exe (C# WinForms) that sorts Satisfactory blueprints and edits the in-game blueprint menu inside the save (backs up first), spinnable 3D view (WebView2 page built from `satisfactory/3d/` + `satisfactory/blueprints/view3d.js`/`analyze.js`, so changes there reach the app at its next build), picture tiles, items/min, auto-sort + own sort rules, duplicates, versions + kept older copies, undo/redo, Deleted restore, folder watch (new blueprints marked), search words + stacked filters, description/colour editing (.sbpcfg), cost check against today's recipes (`data/buildcosts.json` from `tools/satisfactory/blueprint_buildcosts.py`), world-only backups with pruning, Share/sync to map.aceclan.lol/blueprints, real game models read from the player's own install at run time (`Models/`, CUE4Parse, cached on their PC only, never committed). .NET 10. Not served by the site; `README.md` there |
| `tools/satisfactory/mall/` | ACE Mall blueprint generator (Node, not served): writes giant Satisfactory "factory of factories" blueprints, one per tier pair, in a default-recipe (std) and an alternates (alts) version. Plug-in walls for every raw input, every part made into its own walk-up storage box along a glass-roofed street, white floors with Full Frame Window walls and cyan light strips, halo tower, a round glass entrance rotunda and a stepped half-round far end (arc()/disc() in lib/arch.js). `plan.js` (targets -> machine counts/clocks), `build.js` (spec -> .sbp/.sbpcfg), `lib/mall.js` (machines, belts, lifts, power), `lib/arch.js` (the building), `lib/sbp.js` (writer on real object templates in `data/`), `verify.js` (link/port/power/floor checks), `preview.js` (pictures through `satisfactory/blueprints/view3d.js`). Specs per tier in `specs/` (the Tier 3-4 / 5-6 / 7-9 threads add theirs). `lib/fluids.js` (pipes per fluid per floor, water/oil/nitrogen plug-ins). Sink groups (AWESOME Sink) for byproducts. Adds atrium lift columns for tall malls. `README.md` there |
| `tools/satisfactory/city/` | ACE City blueprint set (Node, not served): a futuristic city baseplate the four ACE Malls stand in. Hub (plaza, Central Exchange, 300 m spire with halos, ring road, avenues, Resource Exchange pavilions), one arm per mall (std + alts, the mall's outline on a pad, intake bays at the hub corners, skyway belts to 3 m from each mall plug-in, fluid plug-in signs), one skyline district file for all four corners. Uses `../mall/lib` (sbp.js writer, arch.js signs, parts.js belts/lifts). `prepare.js` (mall footprints `data/footprints.jsonl` + plug-in rates -> `data/malls.json`), `build.js` (-> `dist/`), `preview.js` (whole-city pictures), `placeplan.js` (the whole city as one piece list for the admin page's Place the city, `satisfactory/admin/city-plan.json`). `README.md` there |

## Games (folder: what it is; client file; server rules)

Game id = its folder name. Client logic is usually `<game>.js` in the folder; server rules are
`server/games/<file>.py`. One-screen games with no server file work offline.

**daily/** (scores go to the RIOT API)
- `acedle/`: ACEdle daily puzzle run; also its own Discord Activity (`activity.js`, `vendor/`). Server: `acedle.py` (call rooms)
  - Clues: `champions.txt` (Name | Regions | Range | Gender | Positions; Positions = lanes, the Champion stage's Position column from puzzle #45, `LANES_FROM`), `agents.txt`. Clues never change points: RIOT API (on the PC) scores from guess counts with the same stage list, so a NEW stage or scoring rule needs a RIOT API change too
  - After each stage: "Clan today: X of Y got it, N guesses on average" from today's leaderboard (`clanLine`, never anyone's guesses); finish screen adds "clan X/Y" per stage + where your total sits (`clanFinish`)
  - Yesterday's answers box (`yesterdayAnswers`): loads `acedle.js` again in Jerry's reveal mode for day - 1 (Who's the ACE? left out: RIOT API doesn't keep old picks)
  - Colour-blind colours (👁️ Colours button, localStorage `acedle-colourblind`, `html.acedle-cb`): orange/blue in tiles, clues, strip, leaderboard dots and the copied result. Picture stages show locked hint slots ("after N more misses")
  - Test: `node server/playtest/daily_browsers.js acedle` (stand-in data in `daily_mocks.js`, incl. per-stage board rows)
- `crossword/`: ACE Mini, daily 5x5 League/VALORANT crossword. From puzzle #47 each day is a real, fully crossed
  mini (every square in an Across and a Down word) read from `puzzles.json` (one line per puzzle, rows + clues);
  `tools/make.js --add N` makes more (seeded by puzzle number, theme words from `words.txt` first, everyday glue
  words + clues from `fill.txt`; never rebuild, only `--add`), `tools/fill.js` = the grid filler + layouts,
  `tools/check.js` = bank check (quick test set). Days before the bank (or past its end) still use the old
  freeform `build.js` builder from `words.txt`. Page: pause (covers grid; tab switch pauses), Tab / auto-hop to the
  next unfinished clue, crossing clue marked, "grid full but not right" note (host line `full-wrong`)
- `mappin/`: ACE Map Pin, find callouts/landmarks on minimaps. Two daily runs (VALORANT, League; 5 pins each, RIOT API scores them) plus a Practice tab (any map, endless, spaced repetition of missed callouts in localStorage `mappin-learn`, never on the daily/stats/leaderboard). Reveal shows score rings, the answer's name and the callout you actually pinned (labels never spoil a later round today); results maps open big with every callout labelled (`AceDaily.dialog`); Stats lists your average per map. Pin can be dragged (touch long-press shows a magnifier) or moved with arrow keys
- `squads/`: ACE Squads, sort 16 tiles into 4 hidden groups (`puzzles.txt` hand-made puzzles by number, #41 to #76, `name | tiles | why` where the why shows on the found bar; `check.js` checks it; other days built from game data, and from #77 (`NEW_FROM`) also VALORANT ability kits, keystone runes, summoner spells with 3+ difficulty tiers). Player tools: colour marks (Mark button, right-click, keys 1-4), drag a tile onto another to swap, Group marked; last squad locks in by itself; badges (Reverse rainbow, Hardest first, Perfect, Close call) worked out from saved solve order. New daily content (Squads, Mini words `@from 41`, ACEdle `EMOJI_FROM`, Map Pin `riftPlaces()`) starts at a future puzzle number so old puzzles never change
- `voices/`: Sound Check, guess the champion from a voice line (no board). Three sets: Endless (streaks), Today's 10
  (same 10 for everyone from `AceDay.rng`, short clip grows per miss, 3/2/1 points, saved in `voices-daily-<day>` so a
  refresh never rerolls, copyable emoji row; the kit's Today's dailies strip shows it) and My misses (`voices-ears`
  per champion, two rights clears one; practice, no streak). Sounds are fetched ahead (missing ones swapped before you
  see them, real waveform drawn); falls back to plain `<audio>` if the fetch is blocked. Nicknames (mf, j4, ...) in `NICKS`.
  Browser test: `node server/playtest/daily_browsers.js voices` (mocks support `missing` / `noCors`)
- crossword, mappin, squads, voices are currently in `hidden.json`

**party/**
- `sketch/`: Sketch & Guess (word packs, gallery with Watch it drawn replay). `sketch.py`. Dec 29: picks offer an easy, medium and
  hard word (×1, ×1.25, ×1.5 points); difficulty comes from the shared word memory `server/saved/sketch_words.json` (times
  drawn / seen / guessed, last drawn: real guess rate once 6 people saw it, else pack + length; words drawn in the last 10 days go
  to the back of the pile), "hints" option (2 / none / lots) + the drawer's hint button (same cap), idle drawer skipped after 25 s,
  near-miss tells the drawer, reveal card with times + points, end awards, gallery "Save all as one picture". Page: smoothed
  curves (midpoint quadratics, coalesced pointer events), Redo (Ctrl+Y), type anywhere to guess. Tests:
  `python server/playtest/sketch_rules.py`, `node server/playtest/sketch_browsers.js`
- `relay/`: ACE Relay, drawings and guesses passed down a line. Modes (lobby option `mode`, steps from `kind_of` in `relay.py`):
  Classic, Invisible ink (`secret`: page hides your own lines/letters, `body.rl-secret`), Flipbook (`animation`: theme, then
  each step draws the next "frame" over an onion skin of the last; playback/album loop it), Copycat (`copycat`: "copy" steps
  see the drawing for `PEEK` s, sent only during the peek, then redraw it; last step guesses). Playback: hearts, emoji
  reactions (`react`, floated on every screen), Back (click pace). End: heart awards + Eagle eye / Clearest drawer (spot-on
  guesses), moment of the game (most-hearted step), album (tap to replay a drawing, Save as image, Save GIF via `gif.js`,
  own GIF encoder). `pad.js` = the drawing pad (smoothed lines, bucket fill that tucks under lines), also used by Napkin,
  Ink Brawl and Forgery. Host voice: `voice/lines.json` ("on" patterns match the hidden status words set per step) +
  `voice/howto.json`. `relay.py`. Tests: `python server/playtest/relay_rules.py` (quick set),
  `node server/playtest/relay_browsers.js [classic|secret|animation|copycat]` (PR set runs copycat)
- `town/`: Town of ACE, Werewolf-style social deduction. `town.py` (bots reason only from what they could know: claims in chat, roles shown at death, trial votes).
  16 roles incl. Medium (talks to the dead at night, shown to them only as "the Medium"), Framer (wolf who makes someone
  look like a wolf to the Seer; becomes a killer if left alone), Executioner (neutral, wins alongside anyone if their town
  target is executed, else turns Jester). Day whispers (`whisper` action: the pair see the text, everyone sees that it
  happened). Lobby "This deal" preview + balance meter (`preview()`, `WEIGHTS`); dawn news card; Trials tab (`trialLog`);
  private player marks on cards (page only, localStorage `ace-town-marks`, keyed by the view's `gameId`).
  Tests: `python server/playtest/town_rules.py` (secrets, roles, preview, bot games), `node server/playtest/town_browsers.js`
- `case/`: ACE Case Files, co-op detective (`cases.json`, 17 cases; No. 12-17 star ACE members as suspects, Adelaide settings;
  check with `python -I party/case/tools/check_cases.py`: ids, answers, card shapes, every suspect named on a card;
  browser test `node server/playtest/casefiles_browsers.js [ids]`: 3 browsers open, read, use the board tools, accuse, must be solved).
  Desk tools (Dec 29): free cork board on wide screens (drag cards, shared `spots` as fractions; red `strings` with a tag, knot
  = edit/cut; phones keep the grid + "Tied to" chips in the viewer), Timeline view (every clock time in the cards you can see,
  read from the text client-side), Find box, per-player `hunch` dots (notebook "Team pick / My hunch" switch), Leads & hints
  panel (sealed leads -10, chief's hints from `steps` naming cards + where they are -5, one theory check "N of 3 right" -10),
  private notes (localStorage `ace-case-notes-<id>`), detective report after the reveal (key cards held/pinned, missed key
  cards, who suspected the culprit first). Status words "The accusation" / "Case closed" / "Culprit caught" / "Case unsolved"
  drive `voice/lines.json`. `casefiles.py`
- `bomb/`: ACE Bomb Squad, co-op defusal (one sees the bomb, others the manual). 13 modules (Gear Train + Cipher Wheel added Dec 29)
  + needy Pressure Vent. Lobby option "manual": `split` deals the pages round the Experts each bomb (`_deal`, view sends only
  your pages + `holders`). Experts share casing notes (`note` move, `notes` + `checks` in the view: each casing rule's words ->
  yes/no/unknown; page shows chips). Defuser's last touched module (`look` op = tap a module name / lean in on 3D) lights
  its manual tab (`touch`). Result card = per-module debrief (`breakdown` in history), mission report = awards + records
  board (best defuses per level in `server/saved/bomb_records.json`, env `ACE_BOMB_RECORDS`). `bomb3d.js` = optional 3D bomb
  for the Defuser/watchers ("3D bomb" button, localStorage `ace-bomb-3d`; turn the case, tap a module to lean in, same
  moves as 2D; imports court `bake.js`/`textures.js` + Senseless `propkit.js`). `bomb.py`. Rules test
  `party/bomb/tools/check.py` (quick set); browser test `server/playtest/bomb_browsers.js` (needs `ACE_BOMB_FORCE=gears,cipher`
  on the server, set by the test runner)
- `whoami/`: ACE Who Am I? (`packs.txt`: famous, characters, gaming, animals, food, things, jobs, places, sport, Minecraft, Hypixel SkyBlock; League/VALORANT read from `acedle/`).
  `whoami.js`: "Try" row of suggested questions that follow the answers so far (TREE + per-pack PACK_QS), "What you know" board
  grouped Yes / No / Maybe with "Fix an answer" (action `fix`, logged), card worth, "How everyone got there" end screen + awards
  from each card's `trail`. Server: hints/wrong guesses lower the CARD's worth (score never drops), "deal" option `same` = one
  pack per round, `recent` = no repeats on Play again. `whoami.py`
- `dub/`: ACE Dub Off, voice dubbing (`engine.js` canvas scenes + mic scoring (`scoreLine` also returns coaching `tips`),
  `mic-worklet.js`, `scenes.json` (34 original scenes, 2-3 characters; check with `python -I party/dub/tools/check_scenes.py`;
  bump `scenes.json?v=` in `dub.js` + `hangout/rooms/dubbooth.js` after edits), `library/` = Jerry's /dub_clips page; clips/YouTube links).
  Record screen: "Whole scene in one take" (one recording cut into per-line takes, `takeLines`), keys R / 1-9 / A / W / D.
  Premiere reactions (`react`, open to watchers, floating emoji, keys 1-4) and end-of-game awards (`_awards` from `stats`).
  Browser test: `node server/playtest/dub_browsers.js` (fake mic, one take, reactions, awards). `dub.py`
- `agents/`: Ace Agents, two-team word game (`online.js`, `local.js` one-screen, `words.js` packs read by server too, plus `AGENTS_CLUE_CLASH`, the clue rule that `agents.py` `clue_clash` repeats: same word / other ending / 3+ letter glued compound, letters inside a word are fine; `pick.js` tap twice to turn a card (first tap = "Tap again"; "One tap turns a card" = localStorage `ace-agents-quick`) + type a square like B3; `recap.js` "Clues so far" + end-of-game recap (team numbers, best clue, sharpest agent, who hit the bomb) for both modes). Online extras: spymaster taps own cards to plan a clue (only on their screen, number fills in), Tonight series score (`series` in state, kept across New game), Leader "Rematch, swap spymasters" (`new_game` with `rotate`, picks whoever has been spymaster least, `spied`), Leader "Your own words" (`pack: "custom"`, `custom_words`, 25-400 words, kept with the room, only the leader gets the list back). Test: `node server/playtest/agents_deep_browsers.js`. Doesn't use `shared/room.js`, so `online.js` has its own copy of the Leader tools panel (Move to a team/role, Leader, Kick, "dropped out" card with Put X in = `admin_seat` with `replace`); kick = `team_kick` -> `kick_from_team` in `server.py`. Test: `node server/playtest/agents_leader_browsers.js`. `agents.py`
- `kaboom/`: ACE Kaboom, pass-the-bomb word game (`words.txt.gz` SCOWL list + `extra.txt` gaming/internet words that always count; "clan words" option also takes League champion + VALORANT agent names from `daily/acedle/champions.txt` + `agents.txt`; `table3d.js` = optional 3D table, "3D table" button, `ace-kaboom-3d`: court `CourtPerson` players, bomb passed hand to hand, blast; imports court `people.js`/`bake.js`). Options also: stuck letters after a blast (up to 2), bot skill. Close shaves (least fuse left on a pass) told only at the blast. End screen: standings, awards, "How it went" bomb by bomb, records broken. Hall of Fame via `showbook.py` (game key `kaboom`, words per game + `set_feat` all-time feats) drawn by `gameshows/showbook.js` + `.css`. Host lines `voice/lines.json` (35, unrecorded ones stay silent). `kaboom.py`. Tests: `python server/playtest/kaboom_rules.py` (quick set), `node server/playtest/kaboom_browsers.js` (2 browsers + 2 bots play whole games)
- `context/`: ACE Out of Context, answer an innocent prompt, another player sees only the answer and writes the context
  that ruins it, everyone votes; rounds Question / Occasion / Note, an optional picture round (pick a stock photo, the
  next player captions it; `pictures.json` + `pictures/*.jpg`, CC BY photos from Open Images, credits in
  `pictures/credits.html`), then the Pile On (`prompts.txt`); end screen "Highlights of the night" with Save as image. `context.py`.
  Dec 29: each kind of round drawn as its own thing (Question = Q/A transcript, Occasion = speech bubble + location pin,
  Note = taped sticky note, Picture = polaroid); two-beat reveal in the show (quote alone, context stamps on after
  `REVEAL_MS`); laughs (😂 chip / L key during show + vote, live counts, break a tie for the top bonus); clean sweep
  (every vote, 3+, `SWEEP_BONUS`); room prompts in the lobby (option `custom`, dealt first, never to their writer,
  "X's prompt" on the results, kept for the next game); built-in prompts + photos picked through `showbook.fresh`
  (no repeats across games); end awards Most damage / Best sport / Crowd favourite. Tests:
  `python server/playtest/context_rules.py` (quick set), `node server/playtest/context_browsers.js` (3 browsers + bot, screenshots)
- `senseless/`: ACE Senseless, 3-player co-op "keep the machine from blowing" game (rebuilt Dec 29: short timed rounds
  around one machine, the Kettle; was a walk-around 3D escape). Blind = the hands (only one who can work the
  controls, sees shapes but no colours/symbols/lamps/screens, hears), deaf = the eyes (sees everything in colour,
  hears nothing, can't touch), mute = the manual (has the rules, hears the machine, can't see it or talk: hand
  signals to the deaf, knocks to the blind). 11 modules: fuses, pressure valve, chime lock (tune, hearers only), signal
  lamp (flashes, sight only), rattle box (buzzes, hearers only), gauges, lever bank, plug board, steam whistle (hum,
  hearers only), code panel, telegraph (morse, hearers only); no yellow (pink instead) and every colour carries a
  letter (colourblind); rounds add a module (2 to 6, FIRST_ROUND in senseless.py), a clock, 1/3/5
  mistakes; boom = same round again with a new machine; blackouts (round 3+) and steam (4+). `machine/machine.js`
  the round screens for each role (machine SVGs, manual, signal pad/feed, cards, nudges), `machine/audio.js`
  Web Audio sounds (no files), `machine/machine.css`; `senseless.js` room page + lobby role cards (`ui/guide.js` role
  guides + who-can-reach-whom map, `ui/icons.js` role icons), `voice.js` WebRTC voice (group call mode here: the
  mute's mic never opens, the deaf hear nothing). Server: `senseless.py` (rules, the manual text + solvers, strips
  what each role can't perceive). Tests: `server/playtest/senseless_machine_bots.py` (the blind/deaf/mute chain
  defuses whole shifts from what each role is sent), `server/playtest/senseless_machine_browsers.js` (three real
  browsers click the real controls). The old walk-around game is still in the folder but not loaded: `game.js`,
  `world.js`, `bake.js`, `props.js`, `levels/`, `SPEC.md`, `signals/`, `sounds.js`, `ui/` menus; server
  `senseless_works.py` (not registered), tests `senseless_bots.py` / `senseless_browsers.js`.
- `wingit/`: ACE Winging It, improv slideshow game (own design and words, genre of improv presentation games; rules follow
  that genre's usual flow, person Dec 25): everyone fills the blank in 3 title templates, then each player in turn picks 1 of
  3 titles and gives a talk out loud; every talk is 8 slides in a fixed order (`DECK`: intro, text, photo, text, photo,
  text, photo, closing), the assistant behind the scenes picks each next slide from 2, no clock (the talk ends after the
  closing slide). The audience taps thumbs up/down into the crowd meter (leans decay, stretches past 100 when everyone's
  maxed), then writes a comment; presenter scores 8 x meter average, assistant half; awards at the end (each player names
  one, gives it to a talk, 250 each). End screen: awards + watch each talk's slides again (`talks`). Room options: Long talks (12 slides, `DECK_LONG`), Plot twist (the middle text slot becomes a `twist` slide, `make_plan`) and Mode = Free play (no points/awards, open-ended talks: text and photo alternate until the presenter's Wrap up, `_slot`); text slots can also offer a `quote` slide. Prep: each title template can be swapped once (`swap`). Review: crowd meter average per slide (`_per_slide`), crowd favourite slide, who wrote the title; comments offer 3 stock suggestion chips. End screen: highlights from the game (`_highlights`: crowd favourite, best behind the scenes, best title writer, biggest fan...) and Watch again with the meter graph lit per slide. Tests: `server/playtest/wingit_rules.py` (quick set) and `server/playtest/wingit_browsers.js` (3 browsers, scored + free play). `wingit.js` page
  (optional page voice = `../senseless/voice.js` with everyone in one room), `slides.txt` stock titles/blanks/fills/
  lines/charts/closings/comments/awards/quotes/twists, photos borrowed from `../context/pictures/`. Server: `wingit.py` (thumbs + voice
  set-up as `relay` live messages)
- `court/`: ACE Kangaroo Court, 3D courtroom party game (own design, genre of improv courtroom games; no socks or
  borrowed names/art): judge, prosecution, defence, witnesses (secret agendas), bailiff (5+ players), journalist (6+)
  and jury. Everyone talks in the in-game court voice (Senseless `voice.js` WebRTC with `everyone: true` = plain group call like Discord, no 3D/panning, the whole room
  hears everyone, gallery too; late joiners reconnect via `hello()`; on by default; no text chat, no Discord muting): the game silences mics itself (judge's Order! = all but the judge for 5 s; anyone stunned).
  Dealt nonsense evidence cards (+1 blank to write), prosecution may write its own defendant + charge, OBJECTION!
  (judge sustains = exhibit struck), judge bonks (hold = hard hit) and can hand over the floor / call a witness / go
  straight to the jury; bailiff baton (stun), cuffs (no hand actions), joey wand (turns someone into a joey);
  journalist's STOP THE PRESS! front page (headline + 3 drawn panels, becomes an exhibit); 3 paper balls each per case
  (stun); jury desk lights (count as votes if they don't vote) and signs they write/draw (camera cuts to them); jury
  votes, judge gives verdict + sentence + star; roles rotate each case. The crowd: anyone not at the lectern can gasp/laugh/clap/boo
  (`react` action, keys 6-9; comic words pop over their head; laughs + claps on a lawyer's floor time = Crowd favourite +1, a crowd
  meter in the phase plaque), jurors + gallery also pick who argued best (`fav` action, jury's favourite +1); the auto Star of the
  trial goes on nods, sustained objections, the crowd and the jury's picks (`_best_in_court`, people talk by voice so typed lines
  can't be used). "Stuck?" card: `game_view.prompts` (`_prompts`: lines from cases.json `prompts` + the bots' statement lines for
  the lawyer on the floor, the witness on the stand and the judge; T flicks, hide remembered in `ace-court-tips`). The camera and a
  "who's talking" strip follow the court voice's mic levels (`stepTalk`, `mainTalker`; big moments lock their shot via `cut(..., lock)`).
  Final screen = the court record: per case the
  charge, jury vote, loudest moment, both favourites, every exhibit (struck ones crossed out) and the Gazette front pages (`history[].papers`, only sent once it's over). Room options: BREAKING NEWS twist halfway through each trial (on by default: a case's own `twists` or the general list becomes a new fact, both lawyers get a blank card) and "Put a player in the dock" (`put_in_dock`: the defendant takes a seated player's name). `cases.json` (60 cases, people named after ACE members, format `CASES.md`, check
  `tools/check_cases.py`), `court.js` lobby + mounts `game.js` (renderer, cast, camera director, HUD, powers, moments,
  court voice), `room.js` the courtroom + `SPOTS`, `people.js` (Senseless characters dressed: wig/robe/suits/hats,
  faces, actions, signs, stars, cuffs, joey model, desk light), `sketch.js` (drawing pad for signs + front pages),
  `bake.js`, `textures.js`, `cards.js`, `sounds.js` (Senseless sprite + synth), `icons.js` (Lucide, ISC). Server:
  `court.py` (bots for every role use the powers too, watchers vote as jury and throw paper balls).
  Animated How to play in the lobby: `demo.js` (player: poster, chapter buttons, captions, the 2D pop-ups, and the script, one scene per `voice/howto.json` line with cue times in that recording's seconds) + `demo3d.js` (the real courtroom and people as a puppet show with a scripted camera, loaded on first Play). It follows the spoken lines through the `acevoice:line` event (audio currentTime = scene clock), so Listen and the demo's Play (both `AceRoom.playHowto`) play it in sync; voice off = own clock. Re-recorded lines: re-time `cues`/`subs` from the new .ogg (`node server/playtest/court_demo.js` checks captions match howto.json and screenshots every scene). court.js keeps one demo element across lobby redraws.
  Browser test: `node server/playtest/court_browsers.js [--cases 6 --minutes 32]` (2 browsers + 4 bots, local server on 5050). A click that fails only counts as a problem if the court is still at the same moment (case, phase, step); on quick pace the turn often moves on while slow software-GL screenshots run, and the test then tries again later. An open evidence card's Present button follows the court live (`refreshCardModal`). Bomb Squad's `bomb3d.js` and Kaboom's `table3d.js` import court `bake.js`, `textures.js`, `people.js`: keep those exports stable
- `napkin/`: Back of the Napkin, invention pitch game (Game Kit, rounds of: everyone writes 2 problems (`write` move),
  then picks 1 of 3: 2 written by two OTHER players (random circle in `end_write`) + 1 backup from `problems.txt`, sketch an
  invention on a napkin (Relay's `../relay/pad.js`; strokes as `relay` live messages, `mine` move restores the draft), name +
  slogan + 3 selling points, pitch it out loud one by one (`reveal` move = the inventor's clicker for selling points,
  laser pointer dot as `relay` live messages passed to the room, `spot` move puts a question in the spotlight) while
  others ask questions / react (reactions float up over the napkin). Then funding, game.json option `funding`: `end`
  (default) = one `fund` screen after the last pitch, everyone splits their $1M over the other inventions (`fund` move,
  thumbnails from the pitches; `napkins` move refills them after a reload); `each` = the old sealed `offer` after every
  pitch. Deals reveal smallest raise first with counting amounts: inventors score what they raised, top raiser goes to
  market = backers get half their stake back. End screen: awards from `s["stats"]` (`awards()`: biggest raise, shark,
  crowd favourite, most grilled, lawsuit pending, ahead of its time) + gallery of every napkin). `napkin.js` page,
  `host.js` host voice (plays `voice/<id>.ogg` from `voice/lines.json` when recorded, silent otherwise; lobby "Hear how
  to play"), `bots.txt` bot names/slogans/questions + `[problem]` list bots write. `napkin.py`. Browser test:
  `node server/playtest/napkin_browsers.js [w h]` (3 browsers + 1 bot; `napkin-browsers` in `tools/test/run.py long`)
- `readroom/`: Read the Room, guess-your-friends game made with the Game Kit (`game.json`, page `readroom.js` on `shared/kit.js`):
  rounds take turns The Crowd (pick the answer most of the room picks; "most likely" voting is Yearbook's, not here),
  The Hot Seat (one player answers about themselves, the rest guess; people get hot seats before bots) and The Split
  (this-or-that + guess the split; the side counts as soon as it's tapped, the phase waits for the count). The Stray
  (option, on by default): the ONE player alone on a Crowd answer holds it and can't win while holding it. Rounds option
  "Everyone gets a hot seat" = 3 rounds per person (max 30). Last round double; end screen = awards worked out from the
  game (Mind reader, Open book, Mystery, Herd animal, Pollster, Lone wolf, the pair "on the same wavelength") + recap.
  Questions in `prompts.txt` ([crowd]/[hot]/[split], ~65 each; general, about the players, no clan in-jokes); a new
  game deals questions not asked lately first (`RECENT` in `readroom.py`, memory only). Reveals play out row by row
  (first draw only) with a "how you did" line. Painted set "lounge" (`set.js`, its own set for `shared/scene.js` via
  `window.AceSceneSets`; CSS in `style.css`), one phase card per round from `readroom.js`. Host voice
  (recorded in `voicebooth/`): `voice/lines.json` (88 game-moment lines, `<group>_<n>`, a random recorded one per group) +
  `voice/howto.json` (13-part spoken How to play), `voice/voice.js` on `shared/voicelines.js` (silent if not recorded). `readroom.py` (KitGame).
  Rules test: `server/playtest/readroom_rules.py` (quick set)
- `forgery/`: ACE Forgery, drawing + bluffing (own design, Game Kit): every artist is told a secret title, the forger(s) only the theme;
  everyone draws on their own phone, the forger's peek (halfway, sees one artist's drawing so far), gallery vote for the forger + a star,
  unmask, then each forger picks the real title from 6 of the theme. Dec 29: pen/eraser/paint-bucket tools + redo + keys (B/E/F, 1-3, Ctrl+Z/Y),
  optional gallery plaques (option `plaques`; an artist's plaque can't contain the title, `gives_away()`; the forger's is never checked),
  unmasking shows who voted for who + whose drawing each forger peeked at, full-size view has "Watch it drawn" (AcePad replay) + "Save picture",
  end awards (Master Forger / Sharpest Eye / Gallery Favourite, `awards()`), a room doesn't repeat themes (`room.forgery_seen`), 51 themes. No TV needed: the gallery shows on every player's screen from the vote on, tap a drawing = full-size view (`zoom`, on body, closes on a new phase); players only see a hung count while drawing. A seatless watcher = optional shared TV gallery wall (never sent the title).
  `game.json` (options, rules), `forgery.js` page (one kept canvas easel, drafts every 3 s, auto-hang at time-up; strokes drawn by
  `../relay/pad.js`), `prompts.txt` (`Theme | title; ...`, 6+ drawable titles each), `voice/lines.json` host lines + `voice/howto.json` spoken how-to (Voice Booth format)
  (plays `voice/<id>.ogg` when recorded, silent otherwise; "Host voice" toggle, localStorage `ace-forgery-voice`). `forgery.py` (KitGame;
  end album `history` only sent once it's over). Test: `python server/playtest/forgery_check.py` (secrets, peek, scoring, junk, bot games, plaques, fills, awards, themes)
- `straightface/`: Straight Face, bluffing game (own design and facts, genre of fake-answer party games): each round a person (bots only at an all-bot table) picks the topic from three, taking turns (option "Topic": turns / random); a strange TRUE fact with a blank, everyone writes a fake that sounds real (typing the truth, or a one-letter slip of it, is refused, +250 once a round; "Lie for me" shows that player 2 bank fakes), then votes for the truth among the fakes + truth (house fibs top it up to 4 choices; same fakes and one-letter slips merge); hearts on funny fakes (no points, "Crowd favourite" award); watchers make an audience guess (@move watchers, shown at the reveal, no points); truth 1000, 500 per player fooled, once-a-game Bet (right x2, wrong -500), last round double (option), end awards incl. Know-it-all + Smoothest lie (quoted). Facts played lately are kept in `server/saved/straightface/recent.json` so the next game deals unseen facts first. Made with the Game Kit: `game.json`, page `straightface.js` on `shared/kit.js`, `questions.txt` (145 facts: topic | fact with ___ | truth | other spellings | 4 house fibs). Host voice (recorded in the Voice Booth): `voice/lines.json` (67 host lines, numbered versions per moment, incl. pick_ for the topic pick) + `voice/howto.json` (8-part spoken How to play, room.js Listen button); `voice/voice.js` = thin wrapper on `shared/voicelines.js` that says a random recorded version of each moment. Server: `straightface.py` (KitGame). Tests: `python server/playtest/straightface_rules.py` (rules, quick) + `node server/playtest/straightface_browsers.js` (3 browsers + a watcher; run.py names straightface-rules / straightface-browsers)
- `blendin/`: Blend In, imposter word game (Game Kit; own design and prompts, no clan flavour): everyone gets the same secret question except one imposter with a close decoy (`mode` secret = imposter not told; told = imposter sees only the topic), short answers (or, for "point" questions, a tap on a player: answer stored as `@<seat>`), then answers go up with names, comments + vote, result. Secret mode shows the crew question on the vote screen; told mode keeps it on the crew's own cards (watchers get it as `watchQuestion` via `extra_view`) and a CAUGHT told imposter gets a `guess` phase (pick the crew question out of 4, right = +3). `twists` option (default on): one round in 3-5 (two in 8, never round 1) is secretly a no-imposter round or, with 6+ players, two imposters; while on, the vote has a "Nobody" button (seat -1). Scoring: crew vote on an imposter (or Nobody when there's none) +2; an imposter is caught if they have more votes than any non-imposter target, else +3 +1 per wrong crew vote. End screen awards from `pub.stats` (spotted/escaped/suspected/stole). `prompts.txt` (topic | crew q | decoy q | crew answers | decoy answers; `@` in both lists = point question; lists only for bots; ~110 pairs incl. numbers and point questions), page `blendin.js` on `shared/kit.js`, `host.js` = recorded host voice (plays `voice/<id>.ogg` from `voice/lines.json` at game moments incl. twist/last-chance/point lines, skips lines not recorded yet; how-to-play explainer button in the lobby; `voice/README.md`). `blendin.py` (KitGame, bots answer from the lists and vote on answers that fit the other list). Tests: `server/playtest/blendin_rules.py` (run.py `blendin-rules`), `server/playtest/blendin_browsers.js` (`blendin-browsers`)
- `inkbrawl/`: Ink Brawl, drawing duel game (Game Kit, `game.json`): everyone draws a fighter for a secret prompt and names it, someone else writes its finishing move (Move pick, 4+ players with one fighter each: two writers per fighter and the artist picks one; the turned-down move is revealed at the end), fighters go through a knockout bracket voted per duel with a question; knocked-out artists write the winner's weakness (Grudges, +250 if it loses its next duel, shrugged off if it wins); watchers cheer (breaks ties). Hall of Champions: champions drawn by real people are kept with their drawings in `server/saved/inkbrawl.json` (env `ACE_INKBRAWL_SAVE`), shown in the lobby, and the newest returns as the defending champion (house fighter id `champ`, option `defender`). `inkbrawl.js` page (drawing pad kept across redraws, pen/eraser/fill/line/box/circle + solid, undo/redo, keyboard shortcuts, auto-send before time's up; duel drawings replay stroke by stroke; K.O. stamp + finishing move call-out; Save poster PNG per fighter on the end screen; borrows `../relay/pad.js` AcePad), `prompts.txt` word lists ([draw] [topic] [move] [weakness] [name]), `voice/` announcer: `lines.json` (112 lines incl. 11-part spoken how-to-play), `voice.js` plays `voice/<id>.ogg|webm|mp3` if recorded; recorded in the Voice Booth. `inkbrawl.py` (KitGame; drawings only sent to who has them on screen, bots draw stick fighters)
- `deadair/`: Dead Air, haunted late-night radio quiz (Game Kit, rounds style; own design): everyone answers 4-choice questions
  (`questions.txt`, `question | right | wrong | wrong | wrong`); wrong = the Static Room minigame (Dead Dial, Crossed Lines,
  Count the Clicks, Odd Signal); losers become ghosts who keep answering, haunt the living (Blackout / Garble / Rush,
  per-seat question copies in `s.hidden`) and rig/bet on the minigames; ends with the Sign-Off race (two-choice questions,
  living start nearer, a ghost who exits first wins). Host voice: `voice/lines.json` + `voice/howto.json` (captions always;
  recorded `voice/<id>.ogg` from the Voice Booth play through `shared/voicelines.js`). `deadair.js` page,
  `deadair.py` (balance numbers at the top, checked with bot sims). Dec 29 additions: ~560 questions, asked ones dealt
  last next game (`server/saved/deadair_seen.json`, resets once the bank is used up); fifth minigame Call Sign (run shown
  only for `CALL_SHOW` s via `extra_view`); "back on air" rescue once a show if everyone dies in the first half; the last
  door (one step from the exit = four answers, per-seat `hidden.fq`); stolen lives (a ghost who draws level with or passes
  a living player who missed swaps life with them); Watch-link listeners answer along (`listen`, watchers=True) and the
  reveal shows how they did; show log card at the end (`pub.log`). Test: `node server/playtest/deadair_browsers.js`
- `yearbook/`: Yearbook, "who in this room is most likely to..." (Game Kit, rounds): each prompt everyone secretly votes who fits,
  bets 1-3 chips on who the room will pick most (+100/chip right incl. ties, -50/chip wrong, +50 called it alone, last prompt
  doubled); being picked scores nothing. Split room (3+ votes, nobody above 1) = no title, bets handed back. Options: Your own
  prompts (a "write" phase first; the room's prompts replace pack ones, tagged "written by someone in this room", authors never
  sent), the leader's Swap prompt (3 a game, picks reset), and the room remembers played prompts (`Room.yearbook_seen`) so Play
  again deals new ones. Reveal: votes drop in one at a time (`beat` in the reveal; result, your result, bets and scores wait
  behind the drum roll; the "most likely" log line is written at end_reveal so its toast doesn't spoil it). End screen = yearbook
  page per player (titles won, biggest fan = who voted for them most, awards: Mind Reader, Main Character, In Sync, Lone Wolf,
  Honest Mirror, High Roller) with Save / Copy / Share as image. `prompts.txt` (`[pack]` lines: everyday, whatif, online, trips,
  future; ~190 generic prompts, no clan in-jokes), `game.json`, page `yearbook.js` on `shared/kit.js` (host lines from
  `voice/lines.json` played through `AceVoice` at game moments, variants `id_N` picked by round, result lines held until the
  drum roll ends; spoken How to play in `voice/howto.json`). `yearbook.py` (KitGame). Tests: `server/playtest/yearbook_rules.py`
  (quick set) + `server/playtest/yearbook_browsers.js` (3 browsers, server on 5050)
- `micdrop/`: Mic Drop, rhyme battle (own design, Game Kit): players paired into battles ("Cats vs Dogs", one side each), the game
  writes lines 1 + 3 of a verse (`bars.txt` [setup] with rhyme hints), you write 2 + 4; then each battle is performed over a
  beat made in the browser from `beats.json` (Web Audio drum machine, no samples), read by the robot MC (speechSynthesis),
  rapped live by the players (words light up on the beat) or text only; crowd taps fire, non-rappers + watchers vote.
  Odd tables: one player battles twice (each scores half). Extra points (Dec 29): +10 per extra rhyme inside a line (cap 2),
  +15 a callout (naming the opponent or their side; `inner_rhymes` / `callout_words` in micdrop.py, mirrored in micdrop.js for
  the live note). Lines autosave as drafts while typing (`bar` with `draft: true`; only Enter/blur counts as done). Writing help:
  tap-a-rhyme chips + a syllable "flow" counter. End screen awards. Club set (`shared/scene.js` data-set="club"; crowd and
  speakers move on the battle's beat via `--md-beat` / `body.md-live`). Host announcer = `voice/lines.json` (81 lines, every
  group now played) + `voice/howto.json` (13), audio at `voice/<id>.ogg` from the Voice Booth (caption only if missing).
  `micdrop.js` page; `micdrop.py` (KitGame); `tools/check.py` checks bars.txt + the rhyme ear (test `micdrop-bars`)

**gameshows/** (all use `showtime.py` + `showbook.py` for used questions and records, except the solo `civics/` and `aussie/`)
- `summit/`: ACE Summit, 15-step money ladder climbed as one team, 4 lifelines incl. Swap the Question (`questions.js`). `summit.py`
- `spin/`: ACE Spin & Solve, wheel phrase puzzle with toss-ups, a speed-up when a round runs long (option `speedup`) and the bonus round (`puzzles.txt`). `spin.py`
- `bigboard/`: ACE Big Board, Jeopardy-style buzzer board (`clues.txt`). `bigboard.py`
- `hunted/`: ACE Hunted, cash builder then outrun the Hunter (`questions.js` + Crown's bank). `hunted.py`
- `trivia/`: Clan Trivia, multiple choice (`questions.js` packs incl. League & VALORANT, Minecraft, Australia, Science, Film/TV/music;
  `numbers.txt` closest-number questions). Two packs always listed: **ACE Clan (live stats)** = questions written on the
  spot from the clan stats API (`server/games/trivia_clan.py`: records, who's best/worst, mains, ranks, bans, milestones;
  refreshed every 10 min; `ACE_TRIVIA_CLAN_FILES=<dir with members.json + stats.json>` for tests, e.g. copies from the
  site's `stats-data` branch) and **ACE Custom** = the leader's own questions typed in the lobby (`server/saved/trivia/custom.json`).
  Ticked packs share the questions evenly. Reveal shows the fastest right answer and ACE's past record on that question
  (`server/saved/shows/trivia-questions.json`, people only); end screen has awards + a recap of every question; keys 1-4 / A-D answer. `trivia.py`
- `punchline/`: ACE Punchline, write funny answers and vote (`prompts.txt`: packs + hidden `[_three]`/`[_letters]` packs for the
  Last Laugh styles; ACE Custom pack saved on PC). Last Laugh option: one answer / Three of a kind / Initials / mix, voted
  gold-silver-bronze (300/200/100). One prompt swap per player per game. End screen: awards + Every matchup.
  `punchline.py`; rules test `server/playtest/punchline_rules.py` (quick set)
- `longshot/`: ACE Long Shot, most obscure right answer wins (`questions.txt`, `tools/check.py`). `longshot.py`
- `spotlight/`: ACE Spotlight, specialist subject chair quiz (`subjects/*.txt`). `spotlight.py`
- `civics/`: US Citizenship Test, solo practice of the 2025 naturalization civics test, no server (works offline): full test
  of all 128 (pass 77), Interview (20, stops at 12 right / 9 wrong), 65/20, Smart practice (15 picked from your record),
  topic practice, practise misses, study list; answer by typing, four choices or flashcards; Listen only (question
  spoken, text shown after you answer). Start screen: interview pass chance (simulated from your record) + per-topic
  bars, Your answers (state, senators, representative, governor saved in localStorage; those questions then get checked).
  English reading + writing test practice (`english.js`: sentences built only from the USCIS vocabulary lists).
  Typed answers checked loosely (`civics.js` `check`, `ALT` other wordings, `CONFLICT` words like "vice"). Questions in
  `questions.js` (from USCIS M-1778); update the "now" answers (President, VP, Speaker, Chief Justice) from
  uscis.gov/citizenship/testupdates when they change. `until` on a question = the date its "now" answer goes stale
  (Speaker: 2027-01-03), after which the page asks players to check the new name
- `aussie/`: Australian Citizenship Test, solo practice, no server (works offline; layout borrows `../civics/style.css`):
  timed test like the real one (20 questions incl. 5 Australian values, 45 min, pass = all 5 values right + 75%; flag
  with F, check screen before finishing, per-part results), Daily practice (spaced repetition: box 0-5, `GAPS` days,
  box 3+ = learnt, always 5+ values questions), Flashcards (weakest first), every question, one booklet part,
  practise misses, study list (filters: missed / due / new / learnt). Home "How ready you are" panel: learnt per part,
  pass chance (Monte Carlo of real-format tests from each question's box), test day + daily target. Read aloud (R,
  browser speech, en-AU voice). `questions.js` = 277 multiple-choice questions written from the testable section of
  the booklet "Our Common Bond" (CC BY 4.0; no official question bank exists), each with the booklet line (`ref`)
  that proves the answer. Every answer must be stated in the booklet. Wrong answers are written to be believable and
  about as long as the right one (`check.js` fails if the right answer is the longest choice in over 55%).
  Tests: `node gameshows/aussie/check.js` (quick), `node server/playtest/aussie_browsers.js` (static server on 8790)

**cards-and-boards/**
- `casino/`: ACE Casino, play money only: blackjack, roulette, money wheel, baccarat, craps, hold'em, slots, video
  poker (`tables/`). Server: `casino_*.py` (fixed room names like `casino-roulette-1`), wallets in `server/wallet.py`
  ($100/hr, Jerry `!cash` + admin routes). Blackjack: insurance, even money, late surrender, resplit to 4. Craps: Come/Don't
  Come, place bets, lay odds, 3-4-5x odds. Roulette: racetrack called bets (`announce`) + last-200 stats. Baccarat: bead
  plate + big road; Banker's 5% commission carries leftover cents to your next Banker win (`paid_back`, `s["carry"]`).
  `Casino.rect` in `tables/round.js` places bets on a shrunk table. Round tables (roulette, wheel, baccarat): Undo
  (last chip or whole Repeat/called bet, `s["order"]`) + three saved layouts per browser (`layout` move, all or nothing).
  Blackjack Coach (`tables/bj-coach.js`, basic strategy for these rules, lights the book move, keeps score) + keys
  H/S/D/P/R/I/N/Space/B. Hold'em Odds switch (`tables/holdem-odds.js`, same maths as Poker Night) + keys F/C/R.
  Tests: `server/playtest/casino_rules.py`, `tables/test_coach.js` (quick), `server/playtest/casino_browsers.js` (pr)
- `poker/`: Ace Poker Night, hold'em for points; optional 3D (`shared/view3d.js`). `poker.py`. Dec 29 extras:
  lobby house rules `bomb` (bomb pot every N hands: 2 BB each, starts on the flop), `rit` (run it twice when all in
  before the river: `results.board2/hands2/best2`, pots get `run`), `seventwo` (7-2 bounty, paid at a showdown or
  when the winner presses Show), `rebuy` (out players buy back in; table waits `REBUY_WAIT` s when one is left);
  always-on rabbit hunt (`rabbit` action), quick bet sizes, pre-moves (Check/Fold, Check, Call any), keys F/C/R,
  "hands played" end stat. Rules test: `server/playtest/poker_rules.py` (quick set)
- `canasta/`: Canasta, 2-4 players; optional 3D (`shared/view3d.js`). `canasta.py`
- `snakes/`: Snakes & Ladders; optional 3D (`../table3d/snakes.js`). `snakes.py`: `step()` (the movement rules),
  `turn_values()` (exact expected turns left per square, bots pick by it, pick buttons show it), rules: board, one die
  or roll two pick one, finish, 6s (again / three 6s cancels the turn), landing on someone (share / swap places);
  `history` (squares after every move). `odds.js` plays the rest of the game out thousands of times for the live
  chance to win per racer and the end-of-game "How the race went" chart (chance to win / square per move);
  `tools/check.py` (quick test `snakes-odds`) checks the table and the page's odds against the server's rules
- `crown/`: ACE Crown Quest, roll-and-move trivia board (`questions.js`, 900+ questions; a `## hard` line marks the questions under it as hard, which the Crown question prefers); optional 3D (`../table3d/crown.js`). `crown.py`. Options: gems needed, answer time, fast gems (any right answer on a colour wins it; ~quarter the length), the next player picks the Crown category (phase `rivalpick`), bot skill. Saved: `saved/crown_seen.json` (no repeats), `saved/crown_stats.json` (each question's [asked, right] from people; reveal shows "x% of ACE", bots and Crown picks use it), `saved/crown_records.json` (all-time "ACE brains" board + category kings, lobby and after a game). Page: locked-in hold before each reveal, guessed-along row, keys 1-4/A-D/1-6/Space, end awards. Tests: `python server/playtest/crown_rules.py` (quick), `node server/playtest/crown_browsers.js` (server)
- `dice/`: ACE Dice, Yacht-style scorecard; optional 3D (`../table3d/dice.js`). `dice.py`. Perfect play (Dec 29):
  `server/games/dice_solver.py` + `dice_table.bin.gz` (expected points from every turn start, built by
  `tools/dice_solver/solve.c`, see its header; empty card = 254.59) power the per-player Coach (`coach` action, advice
  only in that seat's view: glowing holds, starred box, cost of every other box), the end-of-game review
  (`review`: accuracy, points left on the table, biggest slip, luck) and the Bots option (easy/good/perfect). Dice
  option `same`: one shared dice stream per round (same holds = same rolls). Tests: `python server/playtest/dice_check.py`,
  `node server/playtest/dice_browsers.js` (local server, follows the Coach for a whole game)
- `cryptic/`: ACE Cryptic, co-op cryptic crosswords (`puzzles.json`, `clues/`, `tools/` grid builder + checker). `cryptic.py`.
  Help (ticks/check/reveal/hint) is off unless Jerry turns it on. Always on: pencil letters (shared, grey), a shared note
  per clue, word-break bars for (5,4)/(3-4) answers, a private scratch pad (letter wheel + try-in-the-squares, writes in
  pencil). Add puzzles ONLY with `tools/build_puzzles.py --add N` (never a full rebuild), then edit the new clues in
  `clues/` and copy them into the new puzzles. Browser test: `server/playtest/cryptic_browsers.js`.
- `landlord/`: ACE Landlord, Monopoly-style property trading on ACE's own 40-space board (own names, prices, rents,
  Loot Box / Patch Notes cards): houses + hotels (bank supply 32/12), Jail, auctions, trades any time, mortgages,
  bots that buy/build/trade; build/sell/mortgage any time (`can_manage`), 10% interest on mortgaged places taken over,
  bank auctions a player broke to the bank (`_bank_sale`), net worth chart at game end (`history`); optional 3D
  (`../table3d/landlord.js`). Dec 29: optional Rush die (option `dice`: numbers add steps, Rush dashes on to the next
  unowned place after the landing is sorted via `_turn_tail`/`_rush`, Shortcut = pick one die, triples = warp anywhere),
  per-square landings/rent (`landed`/`earned`: deed line, heat map (H), Best buy/Busiest square at the end), next-roll
  odds on the board for whoever's rolling, set-finished cheer (`set_last`), Build on the whole set (`build_set`),
  Raise it for me (`raise`), trade builder summary, bots name a price when they turn a person's trade down
  (`_bot_counter`) and buy towards sets once the board is sold (`_bot_price`/`_bot_gather`), keys (Space/B/A/T/H/Esc),
  End my turn for me (localStorage `ace-landlord-autoend`). Never use Monopoly's name, board or card text.
  `landlord.py`; tests `server/playtest/landlord_rules.py` (quick) + `landlord_browsers.js`

**together/** (named, saved rooms: `?b=` / `?c=` slugs, saved under `server/saved/`)
- `board/`: ACE Board, live whiteboard (PDF/Word pages as pictures, frames, joined arrows, follow/present, templates).
  Dec 29: smart guides when moving (snap to nearby edges/middles, Alt = free), arrow-key nudge, smooth pen curves
  (`penPath`), diamond shape, laser pointer (L, live `laser` trails never kept), shared timer (`timer` action,
  view sends seconds left), dot voting on notes/pictures (`vote_start`/`vote_end`/`vote_clear` + live `vote`,
  dots kept on items as `v`, own dots only while open), leader's "Bring the board back" for 10 min after Clear
  (`unclear`). Test: `node server/playtest/board_browsers.js` (run.py `board-browsers`). `board.py`
- `bingo/`: ACE Bingo, prediction bingo made together (Game Awards). `bingo.py`. Odds: everyone rates predictions
  likely/maybe/long shot (`odds`); dealt cards take an even spread of odds and are laid out so every line is about as
  hard (`_stratified`, `_arrange`, "balance" for the shared card); the race box in Play simulates the rest of the show
  in the page (`raceOdds` in bingo.js) for who's likely next; recap has biggest upsets + "who read the show best"
  (`_reads`, Brier score). Big screen (`#tvBtn`, `?c=<slug>&tv=1`) for a TV or stream. Checks: `tools/check.py`
  (rules) + `server/playtest/bingo_browsers.js` (3 browsers)
- `dnd/`: ACE Tabletop, online D&D table. `dnd.js` (main, 5k lines), `charsheet.js` (sheets + SRD builder),
  `encounter.js`, `npcgen.js`, `treasure.js`, `gen/` (dungeon/town/wild map generators on `gen/core.js`),
  `srd/` (SRD 5.1 data, `window.ACE_SRD`), `adventures/` (Ready-made adventures shelf on the start screen: campaign files
  with a `shelf` block + Word DM guides/handouts; `index.json` made by `adventures/make_index.py`; `initShelf()` in dnd.js;
  how to add one: `adventures/README.md`), `keys.js` (one key layout for 2D + Walk-in Dungeon), `ask.js` (`aceAsk` on-page
  yes/no and text boxes: never use confirm()/alert()/prompt(), they don't open in Discord; also used by `sheet/`),
  "Walk in 3D" button opens the campaign in the Hangout Walk-in Dungeon (`hangout/?room=dungeon`), `icons.js`
  (game-icons.net, see `CREDITS.md`), `look.css`. Server: `tabletop.py` (players only get what they may see;
  campaigns in `server/saved/dnd/`), `treasure.py`, `srd_items.json`. Bot playtests: `server/playtest/*_bots.py`
  (Forgotten Realms chapters, run on the PC), `tabletop_dec29_fixes.py` (what players may do and see: fog-safe new tokens,
  cutscenes, handed-over tokens, own initiative, private DM ruler, sheet notes; in the PR test set). Map keys: H finds your token. It's a visual aid for D&D, not a video game: no rule enforcement.

Most room games (everything with seats: poker, trivia, the game shows, party games...) build on `server/games/base.py`
(`SeatedGame`: lobby, seats, Leader tools, bots via `bot_move`) and `shared/room.js` on the page. Games with
`stand_in = True` (poker, canasta, snakes, crown, dice, landlord) get the "away" option: the house plays the turn of
someone idle or gone (`stand_in_move`, poker only checks/folds, Landlord never buys), countdown in room.js `houseClock`.

## Hangout (`hangout/`): shared 3D lobby

three.js. One shared instance for web + Discord. Server: `server/games/hangout.py`. `?room=<id>` lands straight in that room.

- Engine: `main.js` (renderer, walking, chat, rooms, doors; `pace` = even frame pacing at about 60 fps measured from the screen's refresh, Settings "Match my screen" draws every refresh; shaders warmed under the door fade; `preloadNext` builds the room behind the nearest door while you stand still, computers only), `kit.js` (what a room module gets to build
  with), `avatar.js` (blocky Senseless-style people made in code; blended walk/jump/fall/emote poses, legs in step with `st.speed`), `move.js` (movement styles; main.js runs it in 1/120 s slices and glides steps), other players are replayed from a short buffer of `mv` messages timed by the sender's clock `c` (`addSnap`/`sampleSnaps` in main.js, a Hermite curve between messages), `pad.js` (game controller, Roblox layout; `padFrame` in main.js), camera: `spring()` zoom, Poppercam-style blockers (corner rays only count near the lens), Settings "Follow camera" (phones default), frame times from the rAF timestamp snapped to whole refreshes (`frameDt`); `test/test_motion.mjs` checks the maths (test set quick), `gfx.js` (Low/Med/High,
  adaptive resolution), `bake.js` (room point/spot lights baked onto vertices + a small live light pool), `propkit.js`
  (rounded-box/lathe/merge helpers, copy of Senseless's), `look.js` + `decor.js` (warm clubhouse art direction),
  `audio.js`, `voice.js` (WebRTC proximity voice, browser only: inverse distance fall-off with a soft fade to 18 m, redials dropped calls by itself, Chrome echo fix = mixed voices played through a local WebRTC loopback into an `<audio>` element so echo cancellation hears them, push-to-talk (hold B / the mic button), mic picker, all-voices + per-person volume (players list, saved in Settings), `loudest()` for the Cinema's talk dip), `screen.js` (shared synced screen; the film dips to 40% while people near you talk, Settings "Lower the Cinema film"), chat in `main.js` (open = scrollable history of the server's last 30 lines with times, Up/Down recall, `/me` action lines, your name highlighted with a chime, unread count; server flood limit 5 lines / 6 s), `solo.js` (one room on a game page for the 3D view: same kit/look/bake/gfx, stand-in `kit.live` fed by the page, camera director; studio.js + cardroom.js check `kit.solo` to skip HUD/keys/sounds), `assets/` (Kenney
  CC0 props/sfx). **Look rules for rooms: `hangout/STYLE.md`** (Dec 23 Senseless restyle).
- Rooms: one module each in `rooms/`, listed in `rooms/rooms.json`. **How to add one: `hangout/ROOMS.md`.**
  `_clubhouse.js` shared furniture, `_gameroom.js` chunky Senseless-look furniture for the Arcade/Casino/Card Room (kit.model + baked kit.lamp), `_data.js` rooms saved from build mode, `_vox.js` Minecraft builds as voxels.

| Room | File | Server side |
| --- | --- | --- |
| Lounge (arrival): game picker at the coffee/card tables, playable shared pool, who's-where + on-now screens | `lounge.js`, `lounge/picker.js` (games read from the home page), `lounge/pool.js` (pool physics + kit.net sync) | |
| Hallway (door per room: flag sign + live "who's inside" plate per door, clickable room list, bench seats, shut doors for free slots) | `hallway.js` | |
| Arcade (cabinet per party, show and cards game; Find a game kiosk, Latest results board, playable claws) | `arcade.js` | `/api/live`, `/api/arcade/results` (`server/arcade_results.py`) |
| Trophy Room (clan records, leaderboards, member banners, trophy table, multikills + milestones boards; NEW ribbons from localStorage `ace.trophies.seen`) | `trophies.js` | clan API via `/api/hangout/lookup/clan` (records with match ids, leaderboard, multikills, milestones, members, played) |
| History Hall (month by month; bottom bar Newer/Older/Months/Follow, ribbon hover, LP per month) | `history.js` | `server/history_hall.py` (test: `server/playtest/history_hall_check.py`, fake RIOT API `history_fake.py`) |
| Casino (3D tables) | `casino.js` | casino tables |
| Card Room (poker + canasta felts) | `cardroom.js`, `cardroom/` (`hands.js` poker hand names, `sound.js` card/chip sounds, `test.mjs`) | `games/cardroom.py` |
| Chess Room (Stockfish + bot personalities, premoves, opening names from `chessroom/openings.json` (Lichess CC0 list, rebuilt by `chessroom/build_openings.mjs`), look back through moves, claim a game your opponent left, rematch offers) | `chessroom.js`, `chessroom/` | `games/acechess.py`, `chessrules.py`, `chessreview.py` (game reviews from browser Stockfish evals); rules test `playtest/chessroom_rules.py` |
| Cinema (synced videos, YouTube, OBS live; subtitles, reactions, resume) | `cinema.js`, `cinema-bingo.js`, `../screen.js`; `CINEMA.md` | `server/cinema.py` (folder, subtitles, resume spots in cinema.json), `cinema_chrome.py`, `cinema_bingo.py`; queue in `games/hangout.py`. Test: `python server/playtest/cinema_queue_check.py` |
| Game Show Studio (all 8 shelf shows on a 3D stage: docked answer window, host captions/voice from each show's `voice/lines.json`) | `studio.js`, `studio/` | `games/studio.py` |
| Tabletop room (Tabletop on a 3D table: seat view when you sit, V top view, roll cards, hero names + turn marker on the rim, "tavern" music) | `tabletop.js` | `tabletop.py` |
| Campaign Map Room (world map war table: places rise when found, party route, zoomable table view, DM edits places in the room; test `server/playtest/maproom_route.py`) | `maproom.js` | `tabletop.py` (world map marks, `trail`) |
| Walk-in Dungeon (Tabletop scene as 3D level) | `dungeon.js`, `dungeon/` | `tabletop.py` |
| Dub Off Booth (a Dub Off room behind glass; room voice pauses while you write/record, house lights dim for the premiere) | `dubbooth.js` | `dub.py` |
| Town of ACE Square (3D village: houses per seat, day/night, gallows trials; HUD town chat + speech bubbles, notebook + will, graves with last wills, bots walk to watch trials) | `townsquare.js` | `games/townsquare.py`, `town.py` |
| Minecraft World (live MC region; MC server gone, so no Hallway door since Dec 29: rooms.json `"hall": false`, still on the map) | `mcworld.js` | `games/mcworld.py`, `mcskin.py`, `server/mclink.py` |
| Minecraft Import Room / garden | via `_vox.js` + `build/schematic.js` | |

- Build mode: `build/build.js` (hammer button), `build/schematic.js` (.litematic/.nbt/.schem). Server: `games/hangoutbuild.py`.
  Studio-style editing: surface snapping (`aimAt`: lamps/trophies sit on table tops, pictures/banners/neon/doors hang
  flat on walls), Shift+click / Ctrl+A multi-select that moves, turns and copies as one piece, arrow-key nudge, grid
  sizes 0.5/1/0.25 m/off (localStorage `ace-hangout-grid`, floor grid drawn while placing), Alt+click eyedropper,
  Ctrl+C/V clipboard across builds (`ace-hangout-clip`), catalog search, position readout, "?" key card. Undo AND redo
  per builder: every server edit returns its own inverse (`_apply`), group edits (`putmany`) are one step. While
  building, Shift doesn't toggle shift lock and arrows nudge instead of turning (capture listeners in build.js).
  Tests: `server/playtest/hangoutbuild_undo.py`, `server/playtest/hangout_build_browsers.js`.
- `map/`: bird's-eye map of all rooms; Jerry serves it at /hangout_map (room editor). Ctrl+Z/Y undo, arrows nudge the
  selected room, F fits all, overlapping rooms get a red outline; outdoor rooms' sky/hills/ground are hidden on the map.
- `export/*.json`: every room as plain shapes for Roblox and Minecraft, made by `tools/hangout_map_export.mjs`
  (`tools/hangout_export_preview.mjs` draws one to check it).

## Minecraft and Roblox links

- `minecraft/ace-link/`: ACE Link Paper plugin (Java, Gradle): live MC region <-> Hangout Minecraft World, one chat,
  builds the Hangout map in world `ace_hangout`. Set-up in `minecraft/README.md`. Server: `server/mclink.py`, `mcmap.py`.
- `minecraft/ace-games/`: ACE Games plugin: `/games` chest menus for games on the bridge.
- `minecraft/rooms/`: hand-built MC version of each Hangout room (`<room>.py` -> `<room>.json`, `lib.py`, `SPEC.md`,
  `check_all.py`, `preview.py`, `blocks.json`). `minecraft/fake_plugin.py`: stand-in plugin for testing.
- Roblox: the "ACE Hangout" place is built in Roblox Studio on the PC (not in this repo). Server: `server/rbxlink.py`.
  Never put URLs or domains in anything shown in Roblox (moderation rejects it).
- Shared by both: `server/bridge.py` (outside players in normal rooms), `server/bridge_menus.py` (simple menus per
  game; `no_links()` on every menu), `server/worlds.py` (one chat, people, emotes, doors and live tables across
  Hangout + MC + Roblox, `/api/worlds/sync`).

## Server files (`server/`)

- `server.py`: rooms, players, Socket.IO, static file serving, `/api/live` (spectate list), `/api/rejoin`, uploads
  (`/api/<game>/upload|asset|list|lookup`), Discord call rooms, `restore_room` for saved rooms, `/health`.
- `games/kit.py`: the Game Kit's `KitGame` (a `SeatedGame`): settings from the game folder's `game.json`, `@move` methods,
  turns, phases with clocks + `end_<phase>` hooks, everyone-answers rounds (`answer`, hidden until revealed), `s["pub"]` /
  `s["hidden"][seat]` views, scores, `bot()` moves checked like a player's (refused bot answers retried + noted in
  `s["kit_problems"]`), `hurry=` (cut the clock for the last one to answer), timed turns pass on without an `end_play`,
  helpers `draw` (decks, no repeats across rematches in a room), `rows`, `vote`/`tally`/`most_voted`, `award`,
  `norm`/`same`. `GAMEKIT.md` explains it.
- `games/__init__.py`: list of games the server hosts. New online game = rules module (`new_state`,
  `default_seat`, `handle`, `view`, optional `tick`) + add it here. `games/paths.py`: `game_dir(id)`.
  `games/filecache.py`: reloads question/word files when they change. (`gamekit.py new` adds a kit game here by itself.)
- `games/drawing.py`: live pen-stroke checks shared by Sketch & Guess and Relay (`apply(strokes, msg)`: colours, shapes,
  canvas clamp, `MAX_STROKES` / `MAX_POINTS`). Court's pad checks whole drawings itself (other limits).
- `games/util.py`: shared small helpers: text cleaners (`clean`, `clean_line`, `live_text`, `clean_name`, `slug_of`),
  `num` (clamped number from a page), `write_atomic` / `write_json` (tmp file + `os.replace`, optional lock). `worlds.py`
  keeps its own copies: importing `games` from it would load `hangout.py` before `worlds` finishes.
- `discord_auth.py`: Discord sign-in (`/api/discord/token`, web sign-in); secrets in `server/discord.env` (not git).
- `suite.py`: aceclan.lol/admin's server side. `/api/presence` (public, from `shared/presence.js` on every page of all three sites: who's on which page now, in memory only, 75 s TTL, site from the Origin, 40 pings/min per IP, 24 h graph + today's browsers per site); `/api/admin/suite` (admin token: presence + `admin.status()` + `ace_status.pyw --json` every 30 s in the background + helper state files (preflight, maintenance, stats copy, data watch) + repo folders' git state + TODO.txt open items); `/api/admin/pc` start/restart/stop riot/jerry/hypixel/overlay/deploy/datawatch through ACE Status (not games: admin.py does that). Test: `server/playtest/site_admin_check.py`.
- `admin.py`: `/api/admin/me|status|log|action` for `admin/` (ops: notice, close_room, close_game, kick, unban, leader, pause, game_off, all_on, restart, stop, cancel, signout_all). People-on graph = one sample a minute in memory (`HISTORY`, 24 h, sent as 5-minute peaks), so it starts again after a restart. Signed admin tokens (Discord sign-in + `ADMIN_DISCORD_IDS`, 8 h, "Sign out everywhere" bumps an epoch), off games + pause in `saved/admin/settings.json`, action log `saved/admin/actions.jsonl`. Restart/stop never kill the server from inside: handed to `G:\AceClan\tools\ace_status.pyw --restart|--stop games` via hidden `cmd /c start` (not a child, so it survives ACE Status ending the server tree).
- `howto_videos.py`: `/api/howto/videos` (which games have a video) + `/api/howto/video/<game>` (range streaming) for `shared/howto-video.js`. Folder `G:\AceClan\Downloads` (`ACE_HOWTO_DIR` to change); game from the file name via `NAMES`, or `<game id>.mp4`; other files there are ignored. Newest file per game wins, rescanned every minute.
- `voicebooth.py`: `/api/voicebooth/list|take|redo|audio|publish` for `voicebooth/` (ElevenLabs Clammy conversion queue, ffmpeg + git run hidden).
- `arcade_results.py`: `/api/arcade/results`, the last 300 finished games (game, players, winners, result line) for the Hangout Arcade's results board and cabinet screens. `server.py` `broadcast()` calls `note(room)`; it keeps a line the first time a seated game's state is `over` (only rooms with a real person seated). Saved to `server/saved/arcade/results.json`.
- `wallet.py`: casino play money. `local_only.py`: admin routes only from the PC (Jerry). `error_report.py`: Jerry Errors tab.
- `satisfactory.py`: `/api/satisfactory`, live stats from ACE's Satisfactory server (Apex, "Loser Inc") for the
  `satisfactory/` dashboard. Asks the game's own HTTPS API (port 25600) for the ACE Stats mod's functions with the admin
  token from `D:\SatisfactoryModding\acestats_token.txt` (never sent to browsers); polls only while the page is open.
  Fallback only now: map.aceclan.lol points at Apex (the mod's own web server on 6065), not this tunnel host. Mod source is on the PC
  (`D:\SatisfactoryModding\SatisfactoryModLoader\Mods\AceStats`), not in this repo.
- `mcsave.py`: read-only world saves for `mcworld/`: finds folders with level.dat under `ACE_MCSAVE_ROOTS` (default G:\Old MC Server Save, G:\Minecraft Servers, Documents\Minecraft world backups), `/api/mcsave/worlds`, `/<id>/players`, `/<id>/<dim>/chunks?c=x,z;...` (raw chunk bytes), `/<id>/<dim>/map/r.X.Z` (region overview, cached in `saved/mcsave/maps/`; LZ4 chunks read in plain Python), `/<id>/<dim>/signs` (whole-world sign index, read in the background once, cached in `saved/mcsave/signs/`). Hide/rename worlds in `saved/mcsave/worlds.json`.
- `songbank.py`: Songbank routes. RETIRED: leave in place, don't build on it.
- `requirements.txt`: Python deps.
- `playtest/preflight.py` + `playtest/round_bots.py`: bot test of every game in `GAMES` (join/watch, random moves,
  full bot games, away round for stand-in games) on a temp copy of a commit. The PC's auto deploy runs it before restarting the games server; a
  failure holds the restart and goes to Jerry's Errors tab. Run it after changing any server game.
- `playtest/party_monkey.js`: browser smoke test of any seated game page (3 browsers click random buttons; page errors +
  screenshots; works at phone size too). Local server on 5050.
- `playtest/daily_browsers.js` + `daily_mocks.js`: screen-by-screen browser check of the five daily games with made-up
  Data Dragon / valorant-api / CommunityDragon / RIOT API data (works in the cloud, no PC): every state at desktop and
  phone size, screenshots + page errors. Needs only `python -m http.server 8790` from the repo root.

## Tests (`tools/test/`)

- `python tools/test/run.py` runs every automated test (the "pr" set, ~70 min back to back: bots, Game Kit, Case Files + Leader tools + daily browser runs, random clicks on 4 games): `quick` = data checks + unit tests
  (~10 s), `long` adds whole Court/Senseless browser runs and random clicks on every seated game. `--list`, `--only a,b`,
  `--shard K/N` (K-th of N even slices, balanced by `EST_SECONDS` in `run.py`).
  GitHub runs the pr set on every PR and push to main as 5 parallel jobs (`--shard 1/5` .. `5/5`, ~16 min each, own
  test server each, `--retries 1`: a failed browser test gets one more go and is marked flaky (first log kept as `<name>.try1.log`); `.github/workflows/tests.yml`, no secrets; logs + screenshots uploaded as `test-logs-1` .. `-5`).
  New test = one `Test(...)` line in `run.py`'s `TESTS` (+ its rough CI seconds in `EST_SECONDS` if it's over ~30 s).
- Browser tests get a throwaway games server: the runner copies the repo to a temp folder, starts `server.py --local` on
  a free port and passes it as `ACE_BASE` (every `server/playtest/*` browser test reads it, default localhost:5050), so
  it's safe on the PC next to the live server.
- `site_check.py` (same file in all three repos; per-repo exceptions in `site_check.json`): local links in every page,
  JSON, JS (+ inline `<script>`) and Python syntax. `games_check.py`: `shared/paths.js`, game folders, `hidden.json`,
  home cards and this file list the same games. `package.json` = Playwright for CI only (the site has no packages).

## Rules to keep

- Game ids never change (server types, `hidden.json`, Jerry, rejoin links depend on them). Moving a folder means
  updating `shared/paths.js` (server finds it by itself).
- Pages in a category folder link `../../shared/...`.
- Leader: there is always exactly one (`Room.is_host`). If the leader is gone for `LEADER_GRACE` (30 s), `check_leader`
  in `server.py` hands it to the next person here (a seated player first, then by who came in first) and logs it; the
  old leader doesn't take it back by returning. `tick_room` runs this every tick for every room.
- Seats in seated games (`base.py`): a full lobby with bots seats a new person anyway (`bump_bot`: the newest bot
  leaves). Someone without a seat mid-game (or a Watch-link spectator pressing Play) is down for the next game
  (`queue_for_next`, player flag `next`, "Play next game" button) and Start seats them (`seat_queued`). Games with
  bots that aren't stand-in or late-join get the "keepseat" option ("Someone leaves", default 1 min): a bot sits in
  for a seated person who has gone (`keep_seat_tick`), `s["covering"]` remembers whose seat it is, and when they join
  again `came_back` puts them straight back in it (the leader's "Bot takes over" on a dropped-out card does the same).
  `/api/rejoin` lists a kept seat as theirs. Test: `python server/playtest/seats_check.py`; preflight's bot runs
  also do a "kept-seat round" for every such game.
- Every party, game show and cards & boards game gets a Hangout Arcade cabinet (`hangout/rooms/arcade.js`; `gamekit.py new` adds one, `tools/test/games_check.py` checks, exceptions in its `NO_CABINET`).
- Spectating (Watch buttons): a game opts in with `spectate = True`; hidden games can't be watched. Spectators make no moves, except Game Kit `@move(watchers=True)` ones (sent to their page as `watcherMoves`; room.js and `room_action` let those through). Test: `server/playtest/watch_cheer_browsers.js`.
- Never send Discord messages (DMs, posts, test pings) from Jerry or bots without asking.
- ACE is a friends' joke clan: no competitive/recruiting features here.
