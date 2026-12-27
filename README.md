# games.aceclan.lol

ACE Clan's party games. This is a separate site from the main clan site (aceclan.lol) and the
Hypixel tools (hypixel.aceclan.lol). Plain HTML, CSS and JavaScript with no build step, hosted on GitHub Pages,
plus a small Python server for online rooms.

## How it fits together

- **The website** (everything except `server/`) is on GitHub Pages at https://games.aceclan.lol. It's always up.
- **The live server** (`server/`) runs on the ACE host's PC and is reached at https://play.aceclan.lol through
  its own Cloudflare Tunnel (`ace-games`), the same way Jerry uses jerry.aceclan.lol. Online rooms only work
  while it's running. The page checks the server and says when it's offline; one-screen play always works.

Start the server with **`Games server.bat`** in `G:\AceClan`. It starts the tunnel too, and closing the window
stops both. Rooms live in memory, so restarting the server ends any games in progress (ACE Board saves its boards to disk, so
those come back).

## Folders

Each game is a folder inside a category folder, the same groups as the shelves on the home page:

| Folder | Games |
| --- | --- |
| `daily/` | acedle, squads, mappin, crossword, voices |
| `party/` | sketch, relay, town, case, bomb, whoami, dub, agents, kaboom, context, senseless, court, wingit |
| `gameshows/` | summit, spin, bigboard, hunted, trivia, punchline, longshot, spotlight |
| `cards-and-boards/` | casino, poker, canasta, snakes, crown, dice, cryptic, landlord |
| `together/` | board, bingo, dnd |
| `hangout/` | the 3D Hangout (its own folder, rooms in `hangout/rooms/`) |
| `discord/` | the ACE Games Discord Activity picker |
| `shared/`, `signin/` | code and pages every game uses |
| `server/` | the live games server that runs on the PC |

A game's **id** is still its own folder name (`sketch`): the games server, `hidden.json`, Jerry and rejoin links all
use it. `shared/paths.js` is the browser's list of which category each game is in (`AcePaths.path("sketch")` gives
`/party/sketch/`), and the server finds a game's folder with `game_dir("sketch")` in `server/games/paths.py`.
Old links from before the move (games.aceclan.lol/sketch/?room=ABCD) still work: `404.html` sends them on to the new
place, and the games server does the same when it serves the site locally.

## Files

- `index.html`: landing page listing the games. Add a card here for each new game.
- `shared/site.css`: the shared ACE look (colours, top bar, buttons). Every page links it.
- `shared/live.js`: connects a game page to the live server (player id, name, server check).
- `shared/fx.js` and `shared/fx.css`: effects every game uses: sounds made in the browser (with the Sound
  on/off button in the top bar), cards and chips sliding between places, confetti and the end-of-game
  banner, and player avatars. They respect the "reduce motion" setting.
- `gameshows/punchline/`: ACE Punchline, a writing party game for 3 to 12 players. Each round everyone answers two prompts;
  each prompt goes to two players and everyone else (watchers too) votes between the two answers without knowing who
  wrote which. Votes share 1,000 points a matchup (times the round number), plus a clean sweep bonus; "Pick for me"
  gives a stock answer for half points; the same answer twice is a jinx. The last round, the Last Laugh, gives one
  prompt to everybody. Players can add their own prompts in the lobby (`{player}` becomes someone's name).
  - `prompts.txt`: the built-in prompt packs (`[key] Name` starts a pack, one prompt per line). The server reads
    this file too; restart it after editing.
  - The **ACE Custom** pack is the leader's own prompts, typed in on the site (lobby: add one per line, edit,
    delete). It is saved on the PC in `server/saved/punchline/ace-custom.json` (not in git) and kept for every game;
    tick "ACE Custom" in the Leader box to play with it.
- `party/dub/`: ACE Dub Off, a voice dubbing party game for 1 to 12 players with a mic each. Every round everyone dubs
  the same scene (every line, every voice) in their own browser, as many retakes as the clock allows. Each take is
  scored for sync (talking while the line is on) and tone (how the line should be said: shout, whisper, a rising
  question, low and evil..., or on a clip how close you are to the original voice). Then the premiere plays every dub
  on everyone's screen at the same time, without names, and everyone votes. Points: dub score (up to 1000), 400 a
  vote, 200 for a clear crowd favourite.
  - `scenes.json`: the ACE original scenes (cast, lines with timing and tone, beats, sound effects). Written for ACE;
    no film or TV clips. The server reads it for round lengths; restart it after editing.
  - `engine.js`: draws the scenes (characters, backdrops, all on a canvas), synthesises the sound effects, records
    the mic, measures loudness and pitch (YIN), scores takes, plays dubs in sync and saves a dub as a video.
  - `mic-worklet.js`: collects the mic sound on the browser's audio thread (AudioWorklet), so a busy page can't drop
    pieces of a take. Takes are kept and uploaded at the mic's own rate (up to 48 kHz); scoring uses a 22 kHz copy.
    The mic panel's "I'm wearing headphones" turns off the browser's call filters (echo cancelling, noise
    suppression), which squash the voice; they stay on otherwise so the scene's sound from speakers stays out of takes.
  - Clan clips: anyone can upload their own short video in the lobby (60 s, 40 MB); the page finds the talking, the
    uploader fixes the lines and types the words. Saved on the PC in `server/saved/dub/clips/` (not git). Takes are
    WAV files in `server/saved/dub/takes/<room>/`, deleted after 6 hours. Both go through `/api/dub/upload` and come
    back from `/api/dub/asset/...`. A longer video (a scene from a show, say) can be dropped in too: the uploader
    picks up to 60 seconds of it and the browser cuts that part out (it plays through once) before uploading.
  - YouTube clips: paste a link in the uploader, pick up to 60 seconds and mark the lines (with how each is said).
    Only the video id and times are saved; the game plays it in YouTube's embedded player (IFrame Player API) with
    the volume down on dubbed lines, and nothing is drawn over the player (subtitles and the lane sit below it).
    Discord blocks YouTube inside activities, so there the page offers "Open in my browser". No "Save video" for them.
  - `library/`: the clip library page Jerry shows at `/dub_clips` (owner only): watch, rename, fix lines, hide from
    the games, delete. Jerry calls the games server's PC-only `/api/dub/admin/...` routes.
  - Mic in Discord: the picker's game frame allows the microphone. If Discord still won't give the page the mic,
    "Open in my browser" moves the player's seat to a browser tab (a one-time link) and they stay in the call.
- `gameshows/hunted/`: ACE Hunted, a quiz game show (Game shows shelf) for 1 to 4 contestants against the Hunter (the computer
  as The Fox, The Wolf or The Viper, or a player who volunteers in the lobby). Each contestant plays a Cash Builder
  (£1,000 a right answer against the clock), picks an offer (start 2, 3 or 4 steps ahead of the Hunter), then races
  the Hunter down an 8-step board, three options a question. Everyone who gets home plays the Final Hunt together
  (one step head start each, first tap counts), then the Hunter chases that target; a Hunter miss stops the clock and
  the team can push them back. Rules in `server/games/hunted.py`.
  - `questions.js`: its own three-option bank (`Question | right | wrong | wrong`); the server also uses
    ACE Crown Quest's bank. Restart the games server after editing.
- `hangout/`: ACE Hangout, a shared 3D lobby (three.js, `shared/vendor/three-ace.min.js`). Everyone on the website is in
  one room ("hangout"); in Discord each call gets its own. Avatars walk around (keyboard + mouse, or a phone joystick),
  chat bubbles and emotes, proximity voice (WebRTC browser to browser, volume by distance; the server only passes the
  set-up messages), arcade cabinets that start a party game for everyone (the others get a Join prompt), and a trophy
  room from the clan stats API (the server asks the RIOT API on this PC: `ACE_CLAN_API`, default
  `http://127.0.0.1:5080`, through `/api/hangout/lookup/clan`). Server side: `server/games/hangout.py`.
  - Rooms are plug-in modules in `hangout/rooms/` listed in `rooms/rooms.json`. **How to add one: `hangout/ROOMS.md`.**
  - In Discord, Voice tries the mic; Discord doesn't give activities the mic, so it says to talk in the Discord call. Showing who's
    talking (speaking events) needs the rpc.voice.read scope, which Discord only gives approved partners.
- `party/agents/`: Ace Agents, a two-team word game.
  - `index.html`: start screen, board, online panels and the one-screen key view.
  - `main.js`: picks the mode from the link (`?room=KQTZ` online, `?code=FALCON-42` one screen).
  - `online.js`: online mode; sends moves to the server and draws what it sends back.
  - `local.js`: one-screen mode; works without the server.
  - `words.js`: word packs (Classic, League, VALORANT). The server reads this file too, so edit packs only here.
  - `style.css`: styles for this game only.
- `shared/room.js` and `shared/room.css`: the start screen, lobby and room panel (players, leader, admin panel,
  log) for the seated games below. Each of those games only draws its own board.
- `cards-and-boards/snakes/`: Snakes & Ladders, the classic race game for 2 to 6 players (`snakes.js` draws the board).
- `party/kaboom/`: ACE Kaboom, pass-the-bomb word game for 2 to 10 players (type a word with the bomb's letters before its secret fuse runs out). Dictionary in `kaboom/words.txt.gz` (SCOWL).
- `party/context/`: ACE Out of Context, writing and voting game for 3 to 10 players (answer an innocent prompt, another player who only sees the answer writes the context that makes it sound terrible, everyone votes; rounds The Question / The Occasion / The Note, then an optional picture round where you pick one of four stock photos and the next player writes its caption, then the Pile On). Prompts in `context/prompts.txt`; photos listed in `context/pictures.json` (files in `context/pictures/`, CC BY 2.0 from Google's Open Images, every one credited in `pictures/credits.html`; to add one, drop a 640x480 jpg in the folder and add a line with its `id`, `file`, `alt` and `by`).
- `party/wingit/`: ACE Winging It, improv slideshow game for 3 to 8 players on a voice call. Everyone writes two talk titles and two text slides (optional), then each player in turn picks one of two titles and gives the talk out loud while the next player round the table, the assistant, picks every next slide from three surprises (a stock photo, a line of text, a chart). The presenter presses Next (or Space) and never sees a slide before it lands. The audience taps reactions (live messages) and scores the talk and the slides out of five. Stock titles, text slides and charts in `wingit/slides.txt` (`pie:` for a pie chart); photos are ACE Out of Context's (`context/pictures.json`). Optional page voice (Voice button) reuses `senseless/voice.js` with everyone in one room.
- `gameshows/bigboard/`: ACE Big Board, a buzzer quiz show (board of 6 categories x 5 clues, reply with the question, Double Downs, Double Board, Final Board bets). Clues are in `bigboard/clues.txt`.
- `cards-and-boards/casino/`: ACE Casino, play money only: blackjack, roulette, the money wheel, baccarat, craps, hold'em cash tables and slots with a shared jackpot. Everyone gets $100 for every hour the games server is up (counted from when they first walk in). Balances live in `server/saved/casino/wallets.json`; Jerry's `!cash` commands set, add and take money (owner only).
- `gameshows/spotlight/`: ACE Spotlight, a one-at-a-time chair quiz show for 1 to 8 contestants: a timed round on your own specialist subject, then general knowledge (lowest score first). Typed answers with a forgiving checker the leader can overrule, passes break ties, "I've started, so I'll finish", live typing for watchers and quiet play-along. Questions: one file per subject in `spotlight/subjects/` (see the README there; `general.txt` is round 2).
- `cards-and-boards/crown/`: ACE Crown Quest, a roll-and-move trivia board game for 2 to 6 players (win six category gems, then the Crown question). All six categories' questions are in `crown/questions.js`.
- `cards-and-boards/dice/`: ACE Dice, the classic five-dice scorecard game (Yacht rules: 13 boxes, 63 top-half bonus, five of a kind is an ACE) for 1 to 8 players, with bots.
- `gameshows/longshot/`: ACE Long Shot, a game show where the most obscure right answer wins ("we asked 100 people").
  Everyone types one answer; the column drops from 100 to how many of the 100 gave it; wrong or blank scores 100;
  a right answer nobody gave is a Long Shot (0). Lowest total wins. The leader can press Allow it for a right answer
  the list is missing (it scores 0).
  - `questions.txt`: the packs (`[key] Name`, `? Title | Question`, then `Answer / Other spelling 12` per line).
    The scores are our own estimates, not a real survey. The server reads this file too (no restart needed;
    it reloads when the file changes). Check it with `python longshot/tools/check.py`.
- `gameshows/trivia/`: Clan Trivia, multiple-choice questions against the clock.
  - `questions.js`: the question packs (General knowledge, Video games, History, and Clan & gaming for your
    own questions). The leader ticks any mix of packs. One question per line, right answer first. The server
    reads this file too; restart it after editing.
- `cards-and-boards/poker/`: Ace Poker Night, Texas hold'em for points (never real money), 2 to 9 players.
- `cards-and-boards/canasta/`: Canasta, classic rules for 2 to 4 players (4 play as two teams of 2).
- `party/case/`: ACE Case Files, a co-op detective game for 1 to 8. Each player is dealt different evidence only they can
  see (statements, camera stills, receipts, texts, logs, reports); they talk it through, pin cards to a shared cork board
  (limited room: Normal, Tight or Open board), point everyone at a card, cross suspects off a shared notebook, and can
  open sealed leads for -10 points each. When every seated player presses Ready, the server reveals who, how and why
  (50/25/25 points) and then the solution, with the cards that prove each step.
  - `cases.json`: the cases (suspects, how/why choices, cards, leads, answer, reasoning steps, story). Cards marked
    `key` are dealt first so they spread round the table. Check a case with `python case/tools/check_cases.py`.
  - Server: `server/games/casefiles.py`. Other players' cards, key flags, sealed leads and the answer never leave the
    server before the reveal. Best scores (only when the culprit was caught) are saved to `server/saved/case.json`.
- `together/board/`: ACE Board, a shared live whiteboard for ideas and studying: text, sticky notes, pen, highlighter, boxes,
  circles, lines and arrows, and pasted or dropped pictures. The board has no edges and fills the window (with a
  full-screen button); middle-click drag or Space+drag moves around, the scroll wheel or a pinch zooms, and the target
  button goes back to the middle (0, 0). Drag a box to select several things; Ctrl+C / Ctrl+V and Ctrl+D copy them.
  Everyone's pointer shows live with their name. Ctrl+Z / Ctrl+Y undo and redo your own changes. The leader can delete
  anyone's things. No turns and no points. Each player's eye button hides or shows that player's writing (and pointer),
  on your own screen only. Download picture saves the board as a PNG. Pictures are shrunk in the browser before
  they're sent (`board.js`); the server caps their size.
  PDFs and Word (.docx) files can be dropped on or added too: the browser turns each page into a picture (up to 30
  pages a document) with the file name above, so everyone can write and draw on them. PDFs are drawn with pdf.js;
  Word files are laid out with docx-preview and photographed with html2canvas (the libraries load only when a
  document is added, and the server only ever sees pictures). Old .doc files aren't supported.
  Boards have names instead of codes: the start page makes one by name and lists every board (people in it now
  first), each with Open and Copy link. A board's link is `board/?b=<name-as-slug>` (e.g. `?b=biology-revision`),
  and the open board's panel shows it with a Copy button. Boards are kept for good; only the person who made one
  can delete it.
- `together/bingo/`: ACE Bingo, a prediction bingo card everyone makes together, live (made for The Game Awards). Cards are named
  and kept like ACE Board's boards (`bingo/?c=<slug>`, room name `bingo:<slug>`, saved to `server/saved/bingo/<slug>.json`,
  listed at `/api/bingo/list`). Make mode: type in any square (everyone sees each letter; the square shows who's typing),
  keep spare predictions in the ideas list, drag squares and ideas around, shuffle, pick the card at random, paste a list,
  3×3 / 4×4 / 5×5 with an optional free middle. Play mode: tap a square when it happens; stamps belong to the prediction,
  so they show on every card. Anyone can get their own card dealt at random from every prediction, and the server calls
  each new BINGO. The maker can lock the predictions and delete the card. Download picture saves the card as a PNG.
  Server: `server/games/bingo.py`.
- `together/dnd/`: ACE Tabletop, an online table for roleplaying campaigns (games.aceclan.lol/dnd). Whoever starts a campaign
  is its DM; they can make others DMs, and the DM code (Room tab) makes you DM on another device. Scenes are maps on a
  square grid (a picture, or a blank grid), with tokens, drawings and spell areas, a ruler and pings, and fog of war
  the DM paints in or out, or lets it clear by itself as the party explores (each party token's sight, stopped by the walls
  and doors the DM traces; anyone can open a door unless the DM locked it). Players move their own tokens; the DM
  moves everything. Shift+click or Shift+drag selects several tokens to move, damage or give conditions together, and
  the DM has ready-made monsters. There are also dice (rolled by the server, optionally to the DM only, shown big over
  the map), a turn order with rounds, character sheets you can roll from (with spell slots and rests), DM notes and
  handouts with pictures the DM can show on everyone's screen, and private notes for each person. Campaigns are named and kept like ACE Board's boards
  (`dnd/?c=<slug>`, room name `c:<slug>`). No points.
  For now the page is just the battle map (tokens, health, fog of war, walls and doors): `EXTRAS = false` at the top of
  `dnd/dnd.js` hides the chat and dice, turn order, character sheets and notes, which still work on the server.
  The DM's map maker (B) paints the map square by square in an ink-on-paper style: rooms get walls by themselves,
  plus doors, props, labels and random dungeon, forest and house maps (with sliders for traps, locked and secret doors, treasure and more); premade map pictures can be imported too.
  Also: secret doors and traps only the DM sees, stairs that link scenes (players taking them can end up on
  different scenes: `at` in the campaign, `_where()` on the server), monster stat blocks with rolls (DM only),
  and token speed, height and aura.
  The DM works in main tabs (Play, Map making, Scripting, Tokens), each showing only its own tools. Tokens is a list of ready
  tokens by kind (players, enemies, bosses, NPCs) to drag onto the map; it starts with a few of each (`STARTER_LIB`),
  and the DM can save any token on the map to it (`lib` in the campaign).
  Scripting makes triggers (`trig` on a scene): an area of squares or a token, set off when a player's token steps
  into it or can see it (any distance; walls, shut doors and the DM hiding a token block it). They show players a
  message, send them (or the party) to another scene, reveal hidden tokens, or just tell the DM (`pops`).
  Set it to true to bring them back.
- `shared/cards.js`: draws playing cards for poker and canasta (corner indices and face-card art).
- `shared/board.js` and `shared/board.css`: the clan leaderboard (Today and All time) on the results of the daily
  games ACE Mini, Squads and Map Pin (Map Pin has one board for VALORANT and one for League). Scores are kept by
  RIOT API (`riot.aceclan.lol`, the same program as ACEdle's leaderboard), which works the points out again from
  what the page sends. Its rules for each game are in `riot.aceclan.lol/server.py`, under "Daily game leaderboards".
  Sound Check has no board: it's endless and just for fun.
- `daily/acedle/`: ACEdle, the daily puzzle run (scores go to RIOT API). It is also a **Discord Activity**: played inside
  a voice call, signed in with Discord, with an "In this call" panel showing everyone's progress (stages, guesses,
  points, never answers). See "ACEdle in Discord" below.
  - `activity.js`: the Discord part. Only loaded when Discord opens the page (the link has `frame_id`).
  - `vendor/`: Discord's Embedded App SDK 2.5.0 (built into one file) and the Socket.IO client, kept here because
    a page inside Discord can't load scripts from other sites.
- `server/`: the live server.
  - `server.py`: rooms, players and the Socket.IO connection. Also serves this folder for local testing.
  - `games/agents.py`: Ace Agents rules. The server checks every move and only sends the key to spymasters.
  - `games/base.py`: lobby, seats and admin panel shared by the seated games.
  - `games/snakes.py`: Snakes & Ladders rules. The server rolls the die.
  - `games/kaboom.py`: ACE Kaboom rules: secret fuses, letter prompts, hearts, bots.
  - `games/context.py`: ACE Out of Context rules: answer, twist, show, vote, results, the Pile On, bots.
  - `games/wingit.py`: ACE Winging It rules: write, pick a title, talk (assistant queues the next slide), reactions + voice set-up via relay, rate, review, bots.
  - `games/bigboard.py`: ACE Big Board rules: the board, buzzers, lenient answer judge, bets, bots.
  - `games/casino_*.py`: the casino tables (each a room with a fixed name, e.g. `casino-roulette-1`). `wallet.py`: everyone's play money, the hourly pay and Jerry's admin routes (`/api/wallet/admin/...`, this PC only).
  - `games/spotlight.py`: ACE Spotlight rules: chair turns, the clock, the answer checker, overrule, play-along.
  - `games/crown.py`: ACE Crown Quest rules: the board, moves, questions, bots.
  - `games/dice.py`: ACE Dice rules: rolls, holds, scoring (with the joker rule), bots.
  - `games/trivia.py`: Clan Trivia rules. The server runs the timers and keeps answers secret until time's up.
  - `games/punchline.py`: ACE Punchline rules. Who wrote which answer stays on the server until each reveal.
  - `games/dub.py`: ACE Dub Off rules: rounds, takes, the synced premiere, votes, clan clip uploads.
  - `games/poker.py`: poker rules: dealing, blinds, betting rounds, side pots and hand ranking. Hole cards
    only go to their owner until a showdown.
  - `games/canasta.py`: Canasta rules: melds, wild cards, the frozen pile, red and black 3s, going out and scoring.
  - `games/tabletop.py`: ACE Tabletop. Players only get what they may see: no hidden tokens, no monsters under the
    fog, no DM notes, no DM-only rolls. Campaigns are saved to `server/saved/dnd/<slug>.json`, with their pictures
    as files in `server/saved/dnd/<slug>/`, served at `/api/dnd/asset/<slug>/<file>`.
  - `games/acedle.py`: ACEdle's Discord call rooms (one per call). Only shares progress, never guesses.
  - `discord_auth.py`: Discord sign-in for the activity (`/api/discord/token`); the secret is in `server/discord.env`.
  - `games/board.py`: ACE Board. Keeps every item, lets people change only their own (the leader can delete
    anyone's), and caps picture sizes (700 KB each, 30 MB of pictures a board; there's no limit on how many things a board holds). Changes go out as live messages; the whole board
    is only sent to a tab that doesn't have it yet. A board's room name is `b:<slug>` (picked by the game through
    `room_key()`, which `server.py` asks for instead of making a 4-letter code). Boards are saved to
    `server/saved/boards/<slug>.json` (not in git; line 1 is a summary, line 2 the board) a few seconds after each
    change and kept until their maker deletes them (`closed()` then shuts the room). Opening a link after a restart
    brings the board back (`restore_room` in `server.py`). `GET /api/board/list` gives the list for the start page
    (`listing()`). At most 300 boards. Boards saved under the old 4-letter codes are turned into "Board ABCD" the
    first time the list is read. `ACE_BOARD_DIR` moves the save folder (for testing on a second port).
  - `games/__init__.py`: list of games the server can host.
  - `cloudflared.yml`: tunnel settings for play.aceclan.lol. The tunnel's secret credentials stay in
    `C:\Users\User\.cloudflared`, not here.

## Online rooms

The room creator is the **leader** (called "host" in the code). Each game starts in a lobby with the board dark;
players pick a team (or press Random team) and the leader presses **Start game** to light up the board.

Once a game starts, teams are locked: players can't switch. The leader's **Admin panel** can still move anyone
to any team or role, or hand over leader, and every admin action is written to the game log as `[Admin] ...`
so everyone can see it. The leader can also deal a new game (back to the lobby, teams kept), make random teams
(lobby only) and undo. If the leader leaves, anyone still in the room can do those.

Players who join mid-game start out watching until the leader moves them in. Players get a random id saved in
their browser, so refreshing the page puts them back in the same seat. Rooms close after 6 hours without activity.

### The seated games

Poker, trivia, canasta and snakes & ladders share one lobby and room panel (`shared/room.js`,
`server/games/base.py`). Players take a seat or watch; the leader picks the settings and presses **Start game**,
which fixes the seat order. Mid-game, seats are locked: the leader's **Leader tools** (one row per person with
buttons, in the side panel or the Room drawer) can hand a seat to someone watching (Watch-link spectators too),
swap two players' seats (Move), give a seat to a bot, kick someone out of the room (they can't come back in for
10 minutes; a seat they leave goes to a bot, or waits to be given away), skip a turn or end the game, and each of
these is logged as `[Admin] ...`. When a seated player has been gone for 8 seconds, the leader gets a red dot on the
Room button and a card with one-click "Put X in" / "Bot takes over" buttons. In the games with bots
the leader can **Add bot** in the lobby, or hand an away player's seat to a bot from Leader tools; bots
play from the server (`bot_move` in each game's rules), and a bot moved to watching leaves. In Clan Trivia,
anyone can take a seat mid-quiz and starts on 0 points. Hidden things (cards in hand, the trivia answer before
time's up) never leave the server except to the player allowed to see them.

## Adding another game

**The quick way: the ACE Game Kit.** `python tools/gamekit/gamekit.py new newgame "ACE New Game"` writes a working
game (page, rules, settings file) from a starter template and does steps 1-3 below for you; `GAMEKIT.md` explains
how to change it, and `gamekit.py check` / `gamekit.py sim` test it. The steps below are the by-hand way.

1. Make a folder in the right category (for example `party/newgame/`) with its own `index.html`, linking
   `../../shared/site.css`, `../../shared/paths.js` and `../../shared/live.js`, and add its id to `shared/paths.js`.
2. For online play, write a rules module in `server/games/` (with `new_state`, `default_seat`, `handle` and
   `view`, like `agents.py`) and add it to `server/games/__init__.py`. A turn-based game with seats can
   subclass `base.SeatedGame` and use `shared/room.js` on the page, like `snakes.py` and `snakes/`.
   Link `../../shared/fx.css` and load `../../shared/fx.js` before `room.js`.
   A game with a clock can add a `tick(room, now)` method; the server calls it a few times a second.
3. Add a card for it in the root `index.html`.
4. Run the bot test (below). It finds the new game in `GAMES` by itself; give it `bots = True` and a
   `bot_move` and the bots play a full game of it too.

## Bot test before restarts

```
python server/playtest/preflight.py              # the committed code (HEAD)
python server/playtest/preflight.py --worktree   # your files as they are, uncommitted edits too
```

Bots play a quick round of every game through the real server code: people join and watch, press random
buttons with odd data, and in games with bots the bots play a whole game (default settings, then other
settings). A crash, a stuck game or a server that won't start fails it. It runs on a temporary copy with its
own empty `server/saved/`, a fake clock and no network, so it never touches the live server; under a minute.
The PC's auto deploy runs it before restarting the games server: a failure holds the restart and goes to
Jerry's Errors tab (`--baseline <running commit>` lets a game that was already broken before not hold it).

## Running it locally

```
python server/server.py --local
```

Then open http://localhost:5050. `--local` skips the tunnel, so nobody outside your PC can join.

## ACEdle in Discord

ACEdle runs as a Discord Activity (the rocket button in a voice call). Discord shows the page from
`https://<app id>.discordsays.com` and only lets it reach addresses through that proxy, so the app's
**URL Mappings** in the Discord Developer Portal (Activities > URL Mappings) must be:

| Prefix | Target |
| --- | --- |
| `/` | `games.aceclan.lol` |
| `/play` | `play.aceclan.lol` |
| `/riot` | `riot.aceclan.lol` |
| `/clan` | `aceclan.lol` |
| `/ddragon` | `ddragon.leagueoflegends.com` |
| `/meeps` | `universe-meeps.leagueoflegends.com` |
| `/valapi` | `valorant-api.com` |
| `/valmedia` | `media.valorant-api.com` |
| `/dcdn` | `cdn.discordapp.com` |

Discord opens `/`, and the root `index.html` sends it on to `daily/acedle/`. The games server needs the app's id and
secret in `server/discord.env` (never committed):

```
DISCORD_CLIENT_ID=123456789012345678
DISCORD_CLIENT_SECRET=the secret from OAuth2 in the portal
```

Without that file everything else works as before; the activity just says sign-in isn't set up. Progress in
Discord is saved separately from the website (a different address), and the leaderboard name fills in with your
Discord name.


## ACE Games in Discord

A second Discord Activity, **ACE Games**, puts every party game in a voice call (ACEdle stays its own activity).
It's a separate Discord app with the **same URL Mappings** as ACEdle (table above). Discord opens `/`, and
`shared/discord-start.js` sends any app that isn't ACEdle to `discord/`, the game picker:

- You sign in with Discord once (`/api/discord/token` with `app: "games"`), and every game uses your Discord name.
- The picker shows who's in the activity and the rooms people in this call have open. Pick a game: if someone in
  the call already has it open you go straight into their room; if not, you get the game's start screen, and the
  room you make pops up for everyone else on the picker, who are taken to it after 5 seconds.
- The server keeps one room per game per call (`calls` in `server.py`; a second "Create room" in the same call
  joins the first one).
- `shared/discord-game.js` (on every game page) does the Discord part: goes through the proxy, keeps Discord's
  launch details between pages, adds the "Games" button back to the picker, and loads Rajdhani from `shared/fonts/`.
  Socket.IO and the Discord SDK are in `shared/vendor/` because pages inside Discord can't load other sites' scripts.

`server/discord.env` gets the second app's id and secret:

```
DISCORD_GAMES_CLIENT_ID=234567890123456789
DISCORD_GAMES_CLIENT_SECRET=the secret from OAuth2 in the portal
```

Test it on the PC without Discord: `http://localhost:5050/discord/?frame_id=x&instance_id=test&dctest=1`
in two browser windows.
