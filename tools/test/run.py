"""One command for every automated test in games.aceclan.lol.

    python tools/test/run.py                 # the PR set: quick checks + server bots + browser tests (~12 min)
    python tools/test/run.py quick           # only the fast checks, no browsers (~1 min)
    python tools/test/run.py long            # the PR set plus the long playtests (whole Court + Senseless runs,
                                             # random clicks on every seated game): 45+ min
    python tools/test/run.py --only preflight,daily-browsers      # pick tests by name
    python tools/test/run.py --list          # show every test and which set it's in
    python tools/test/run.py pr --shard 2/5  # only the 2nd of 5 even slices (GitHub runs the 5 slices at once)

GitHub runs the PR set on every pull request (.github/workflows/tests.yml), split into parallel jobs with --shard
(one serial run is over an hour, which kept hitting the job time limit). Nothing here needs the clan PC, the
internet or any secret: game data is local, the RIOT API / Data Dragon are mocked (daily_mocks.js), and browser
tests get their own throwaway games server.

The throwaway server: browser tests never touch a real server. The runner copies the repo (without .git and
server/saved/) to a temporary folder, starts `server/server.py --local` there on a free port, points the tests at it
through the ACE_BASE environment variable, and deletes the folder afterwards. So it's safe to run on the clan PC
while the live games server is up on 5050.

Needs: Python 3.11+ with server/requirements.txt and python-socketio[client] installed, Node 22+, and Playwright
for the browser tests (`npm install` in tools/test/, then `npx playwright install chromium`). Without Playwright
the browser tests are skipped (and count as failures under --strict, which CI uses).

Each test's full output goes to a log file (the folder is printed at the end); failures show their last lines.
"""
import argparse
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PY = sys.executable
HERE = os.path.dirname(os.path.abspath(__file__))

# On Windows (the clan PC) every child process must run without flashing a console window (PC rule, Dec 14).
HIDDEN = {"creationflags": 0x08000000} if os.name == "nt" else {}


class Test:
    """One test command.
    name:    short id for --only and the summary
    sets:    which sets it belongs to ("quick", "pr", "long"); "pr" includes everything in "quick"
    cmd:     argv, relative paths are from the repo root
    needs:   "" (nothing), "server" (throwaway games server + Playwright) or "browser" (Playwright only)
    timeout: seconds before it's stopped and counted as failed
    what:    one line for --list
    """

    def __init__(self, name, sets, cmd, what, needs="", timeout=300):
        self.name, self.sets, self.cmd, self.what, self.needs, self.timeout = name, sets, cmd, what, needs, timeout


def node(*args):
    return ["node", *args]


def py(*args):
    return [PY, "-I", *args]


# Seated games the PR set clicks around in for 30 s each (one per shelf); the long set does every one below.
MONKEY_PR = [("trivia", "gameshows/trivia"), ("punchline", "gameshows/punchline"),
             ("poker", "cards-and-boards/poker"), ("whoami", "party/whoami")]
MONKEY_ALL = MONKEY_PR + [
    ("summit", "gameshows/summit"), ("spin", "gameshows/spin"), ("bigboard", "gameshows/bigboard"),
    ("hunted", "gameshows/hunted"), ("longshot", "gameshows/longshot"), ("spotlight", "gameshows/spotlight"),
    ("sketch", "party/sketch"), ("relay", "party/relay"), ("town", "party/town"), ("case", "party/case"),
    ("bomb", "party/bomb"), ("kaboom", "party/kaboom"), ("context", "party/context"), ("wingit", "party/wingit"),
    ("canasta", "cards-and-boards/canasta"), ("snakes", "cards-and-boards/snakes"), ("crown", "cards-and-boards/crown"),
    ("dice", "cards-and-boards/dice"), ("cryptic", "cards-and-boards/cryptic"), ("landlord", "cards-and-boards/landlord"),
]

TESTS = [
    # ---- quick: data files, wiring and pure-logic unit tests (no server, no browser) ----
    Test("site-check", {"quick"}, py("tools/test/site_check.py"),
         "every page's local links exist; every JSON, JS (files + inline <script>) and Python file is valid"),
    Test("games-wiring", {"quick"}, py("tools/test/games_check.py"),
         "shared/paths.js, game folders, hidden.json, home page cards and OVERVIEW.md all list the same games"),
    Test("voice-lines", {"quick"}, py("tools/test/voice_lines_check.py"),
         "every game's voice/lines.json + howto.json: usable unique ids, no [tags] in captions, no stray .ogg"),
    Test("voice-booth", {"quick"}, py("server/playtest/voicebooth_check.py"),
         "Voice Booth server: AI lines (ElevenLabs faked), loudness, changed-line flags, versions, Make all, Stop"),
    Test("squads-puzzles", {"quick"}, node("daily/squads/check.js"), "Squads hand-made puzzles: 4x4, no repeats"),
    Test("mini-puzzles", {"quick"}, node("daily/crossword/tools/check.js"), "ACE Mini puzzles: real crosswords, every square crossed, clued"),
    Test("spin-puzzles", {"quick"}, py("gameshows/spin/tools/check.py"), "Spin & Solve phrases fit the board"),
    Test("aussie-questions", {"quick"}, node("gameshows/aussie/check.js"),
         "Australian Citizenship Test bank: 4 different choices, booklet line, right answer not a giveaway"),
    Test("longshot-questions", {"quick"}, py("gameshows/longshot/tools/check.py"), "Long Shot answers parse, no near-duplicates"),
    Test("punchline-rules", {"quick"}, py("server/playtest/punchline_rules.py"),
         "Punchline: Last Laugh styles, gold/silver/bronze picks, prompt swap, recap, chest menus"),
    Test("case-files", {"quick"}, py("party/case/tools/check_cases.py"), "Case Files: answers are choices, steps point at real cards"),
    Test("bingo-rules", {"quick"}, py("together/bingo/tools/check.py"), "ACE Bingo odds, fair dealt cards, even lines, read scores"),
    Test("yearbook-rules", {"quick"}, py("server/playtest/yearbook_rules.py"),
         "Yearbook: bets, split room, written prompts, leader swap, no repeats, biggest fan"),
    Test("micdrop-bars", {"quick"}, py("party/micdrop/tools/check.py"), "Mic Drop bars.txt lines fit + the rhyme ear's known answers"),
    Test("readroom-rules", {"quick"}, py("server/playtest/readroom_rules.py"),
         "Read the Room: question bank, Split side-first answers, the Stray, hot seat order, awards"),
    Test("wingit-rules", {"quick"}, py("server/playtest/wingit_rules.py"),
         "Winging It: slides file, title swaps, crowd meter per slide, free play, a whole scored game"),
    Test("dub-scenes", {"quick"}, py("party/dub/tools/check_scenes.py"), "Dub Off scenes: lines in order, known tones/backgrounds/hats/sounds"),
    Test("context-rules", {"quick"}, py("server/playtest/context_rules.py"),
         "Out of Context: room prompts, secrets, laughs tie-break, clean sweep, no repeats, awards"),
    Test("bomb-rules", {"quick"}, py("party/bomb/tools/check.py"),
         "Bomb Squad: new modules match their manual pages, whole bombs defuse, split manual, notepad, records"),
    Test("kaboom-rules", {"quick"}, py("server/playtest/kaboom_rules.py"),
         "Kaboom: word checks, stuck letters, close shaves, bot skill, whole games + record book"),
    Test("sketch-rules", {"quick"}, py("server/playtest/sketch_rules.py"),
         "Sketch & Guess: word picker tiers, hints cap, idle drawer, word memory, awards"),
    Test("court-cases", {"quick"}, py("party/court/tools/check_cases.py"), "Kangaroo Court cases.json shape + house rules"),
    Test("crown-rules", {"quick"}, py("server/playtest/crown_rules.py"),
         "Crown Quest: question bank, fast gems, table picks, question stats, records, awards, game length"),
    Test("minecraft-rooms", {"quick"}, py("minecraft/rooms/check_all.py"), "hand-built Minecraft rooms use real 26.x blocks"),
    Test("history-hall", {"quick"}, py("server/playtest/history_hall_check.py"),
         "Hangout History Hall data from a fake RIOT API: every month, per-month LP + end rank, moments"),
    Test("casino-rules", {"quick"}, py("server/playtest/casino_rules.py"),
         "ACE Casino round tables: prices, Undo, saved layouts, Banker commission, money adds up"),
    Test("casino-coach", {"quick"}, node("cards-and-boards/casino/tables/test_coach.js"),
         "ACE Casino blackjack coach: chart cells + 2M book hands near the textbook edge"),
    Test("whoami-rules", {"quick"}, py("server/playtest/whoami_rules.py"), "Who Am I? deal, no repeats, fix an answer, card worth, trail"),
    Test("chess-rules", {"quick"}, node("hangout/rooms/chessroom/test.mjs"), "Chess Room move generator (perft counts)"),
    Test("chessroom-server", {"quick"}, py("server/playtest/chessroom_rules.py"),
         "Chess Room tables: one chair at a time, rematch offers, claiming a game when the opponent leaves"),
    Test("cardroom-hands", {"quick"}, node("hangout/rooms/cardroom/test.mjs"), "Card Room poker hand names match the server's"),
    Test("mcworld-saves", {"quick"}, py("server/playtest/mcsave_test.py"), "Minecraft world viewer: save reading, LZ4, maps, signs, chests"),
    Test("senseless-signals", {"quick"}, node("party/senseless/signals/test_signals.mjs"), "every Senseless hand signal pose is sane"),
    Test("snakes-odds", {"quick"}, py("cards-and-boards/snakes/tools/check.py"),
         "Snakes & Ladders: turns-left table vs played games, page odds vs server games, random boards"),
    Test("satisfactory-blueprints", {"quick"}, node("tools/satisfactory/test_blueprints.js"), "blueprint analyser on sample .sbp files"),
    Test("poker-rules", {"quick"}, py("server/playtest/poker_rules.py"),
         "Poker Night: points add up, run it twice, bomb pots, 7-2 bounty, rebuys, rabbit hunt"),
    Test("satisfactory-preview", {"pr"}, node("tools/satisfactory/test_blueprint_preview.js"),
         "blueprint 3D preview: no GPU leak between blueprints, sleeps while hidden, picks when zoomed out", needs="browser", timeout=180),
    Test("critical-mass-pacing", {"quick"}, node("incremental/sim/check.js"),
         "Critical Mass: bot runs reach Meltdown in 15-50 min, no long waits, clean venting pays, Fusion paced to the Star Forge"),
    Test("critical-mass-saves", {"quick"}, node("incremental/sim/save_test.js"),
         "Critical Mass: old saves load, broken saves never get overwritten, backups, export/import"),
    Test("critical-mass-cloud", {"quick"}, py("server/playtest/incremental_cloud_check.py"),
         "Critical Mass cloud save: conflicts never replace another device's save, revisions kept, bad codes refused"),
    Test("cinema-queue", {"quick"}, py("server/playtest/cinema_queue_check.py"),
         "Hangout Cinema: subtitles next to videos, Resume spots, Play now pushing a film back"),
    Test("forgery-rules", {"quick"}, py("server/playtest/forgery_check.py"),
         "ACE Forgery: secrets, peek, scoring, plaques can't give the title away, fills, awards, fresh themes"),
    Test("hangout-motion", {"quick"}, node("hangout/test/test_motion.mjs"),
         "Hangout: other players replay smoothly, zoom spring, controller dead zone"),
    Test("landlord-rules", {"quick"}, py("server/playtest/landlord_rules.py"),
         "ACE Landlord: Rush die, set cheers, build/raise helpers, bot trade hints, all-bot games end"),
    Test("relay-rules", {"quick"}, py("server/playtest/relay_rules.py"),
         "ACE Relay: steps per mode, no peeking, Copycat's peek, reactions, awards, whole games in every mode"),
    Test("satisfactory-recipes", {"quick"}, node("tools/satisfactory/test_recipe.js"), "factory planner solver on plans with known answers"),

    # ---- server bots: the real game rules with fake players, no browser ----
    Test("preflight", {"pr"}, py("server/playtest/preflight.py", "--worktree"),
         "bots join, watch, make random moves and play full games of every server game", timeout=600),
    Test("seats", {"pr"}, py("server/playtest/seats_check.py"),
         "one leader at a time, bots keep a gone player's seat, play next game, people bump bots from full lobbies",
         timeout=120),
    Test("game-kit", {"pr"}, py("tools/gamekit/test_gamekit.py"),
         "Game Kit: a game made from each template is wired up everywhere, plays through, and removes cleanly"),
    Test("hangout-build-undo", {"pr"}, py("server/playtest/hangoutbuild_undo.py"),
         "Hangout build mode: undo/redo of moved, pasted and cleared things, each builder's own"),
    Test("blendin-rules", {"pr"}, py("server/playtest/blendin_rules.py"),
         "Blend In: scoring, twist rounds, told-mode hidden question + last-chance guess, point questions, bot games"),
    Test("kit-helpers", {"quick", "pr"}, py("tools/gamekit/test_kit_helpers.py"),
         "Game Kit helpers (votes, decks, awards, hurry, timed turns, bot retries, the leak finder) on tiny games"),
    Test("dice-perfect", {"pr"}, py("server/playtest/dice_check.py"),
         "ACE Dice: perfect-play table, Coach only for its owner, review, bot levels, Same dice ties", timeout=400),
    Test("town-rules", {"pr"}, py("server/playtest/town_rules.py"),
         "Town of ACE: secrets (whispers, Medium), Framer, Executioner, lobby preview, bot games at every size"),
    Test("senseless-machine", {"pr"}, py("server/playtest/senseless_machine_bots.py"),
         "bots defuse Senseless machines by the blind/deaf/mute chain; each role only gets what it may perceive"),

    # ---- browser tests on the throwaway server ----
    Test("satisfactory-area", {"pr"}, node("tools/satisfactory/test_admin_area.js"),
         "Satisfactory admin: draw a box, preview, keep a type, delete, undo (mock mod API)", needs="browser"),
    Test("satisfactory-admin", {"pr"}, node("tools/satisfactory/test_admin_page.js"),
         "Satisfactory admin: tabs, live pioneer card, noclip + collect everything, give shelves/stacks/kits, log filters, phone fit (mock mod API)", needs="browser"),
    Test("satisfactory-map", {"pr"}, node("tools/satisfactory/test_live_map.js"),
         "Satisfactory live map on the test factory: outlines, belt trace, area box, search, floors, phone sheet", needs="browser"),
    Test("signals-room", {"pr"}, node("party/senseless/signals/test_room.cjs"),
         "three Senseless roles side by side: each cue reaches exactly who it should", needs="browser"),
    Test("aussie-browsers", {"pr"}, node("server/playtest/aussie_browsers.js"),
         "Australian Citizenship Test: every mode at desktop + phone size (practice, test + flags, flashcards)", needs="server"),
    Test("home-finder", {"pr"}, node("tools/test/home_finder.test.cjs"),
         "home page finder: server off/on marks, Works now, kind chips, New, Pick for us, search, phone", needs="browser",
         timeout=240),
    Test("daily-browsers", {"pr"}, node("server/playtest/daily_browsers.js"),
         "every daily game screen at desktop + phone size with mocked Riot data", needs="server", timeout=900),
    Test("admin-panel", {"pr"}, py("server/playtest/admin_panel_check.py"),
         "admin page: every admin action on its own test server, then the page in a browser (Sure? buttons, room "
         "messages, filter, phone size)", timeout=300),
    Test("site-admin", {"pr"}, py("server/playtest/site_admin_check.py"),
         "aceclan.lol/admin server side: who's-on pings from each site, the suite answer, program controls, tokens, "
         "CORS", timeout=120),
    Test("casino-browsers", {"pr"}, node("server/playtest/casino_browsers.js"),
         "ACE Casino: roulette Undo + saved layouts, baccarat dock, blackjack Coach + keys, hold'em Odds", needs="server", timeout=600),
    Test("leader-tools", {"pr"}, node("server/playtest/leader_tools_browsers.js"),
         "Leader tools: dropped-out card, give seat, kick, move, spectator into a seat", needs="server", timeout=600),
    Test("hangout-build", {"pr"}, node("server/playtest/hangout_build_browsers.js"),
         "Hangout build mode: table-top + wall snapping, multi-select, nudge, undo/redo, paste, grid, search", needs="server", timeout=300),
    Test("dice-coach", {"pr"}, node("server/playtest/dice_browsers.js"),
         "ACE Dice: follow the Coach for a whole game in a browser, review shows 100%", needs="server", timeout=600),
    Test("watch-cheer", {"pr"}, node("server/playtest/watch_cheer_browsers.js"),
         "a Watch-link spectator can Cheer in Ink Brawl (moves open to watchers)", needs="server"),
    Test("crown-browsers", {"pr"}, node("server/playtest/crown_browsers.js"),
         "Crown Quest: 2 people + 2 bots play a quick game (locked-in hold, guess-along row, keys, awards, ACE brains)",
         needs="server", timeout=1000),
    Test("hangout-voice", {"pr"}, node("server/playtest/hangout_voice_browsers.js"),
         "Hangout: 2 browsers with fake mics: voice connects + redials, echo fix, push-to-talk, chat history/me/flood", needs="server", timeout=600),
    Test("inkbrawl-browsers", {"pr"}, node("server/playtest/inkbrawl_browsers.js"),
         "3 browsers + 2 bots play Ink Brawl: shapes, move pick, bracket, posters, Hall", needs="server", timeout=400),
    Test("deadair-browsers", {"pr"}, node("server/playtest/deadair_browsers.js"),
         "Dead Air: a player + bots play a whole show while a Watch-link listener answers along", needs="server"),
    Test("landlord-browsers", {"pr"}, node("server/playtest/landlord_browsers.js", "120"),
         "ACE Landlord: 2 browsers + 2 bots play with the Rush die (odds, trade summary, heat map, keys)",
         needs="server", timeout=300),
    Test("bingo-browsers", {"pr"}, node("server/playtest/bingo_browsers.js"),
         "ACE Bingo in 3 browsers: odds, own cards, race chances, one away, big screen, recap", needs="server", timeout=300),
    Test("cryptic-browsers", {"pr"}, node("server/playtest/cryptic_browsers.js"),
         "two solvers on one Cryptic grid: word breaks, pencil, shared notes, scratch pad, finish card", needs="server"),
    Test("bomb-browsers", {"pr"}, node("server/playtest/bomb_browsers.js"),
         "4 browsers: Bomb Squad split manual, Experts' notepad, Gear Train + Cipher Wheel in 2D/3D, debrief", needs="server", timeout=300),
    Test("agents-leader", {"pr"}, node("server/playtest/agents_leader_browsers.js"),
         "Ace Agents' own Leader tools panel", needs="server"),
    Test("straightface-rules", {"quick"}, py("server/playtest/straightface_rules.py"),
         "Straight Face rules: question bank, truth check, scoring, topic picks, hearts, audience"),
    Test("straightface-browsers", {"pr"}, node("server/playtest/straightface_browsers.js"),
         "3 browsers + a watcher play Straight Face: pick, Lie for me, hearts, audience guess", needs="server", timeout=600),
    Test("wingit-browsers", {"pr"}, node("server/playtest/wingit_browsers.js"),
         "3 browsers play a scored Winging It game (swap, present, thumbs, comment chips, awards, watch again) + free play",
         needs="server", timeout=900),
    Test("dub-browsers", {"pr"}, node("server/playtest/dub_browsers.js"),
         "2 browsers with a fake mic play a Dub Off round: one take, R key, reactions, votes, awards", needs="server", timeout=600),
    Test("sketch-browsers", {"pr"}, node("server/playtest/sketch_browsers.js"),
         "3 browsers play Sketch & Guess: picks, draw/undo/redo, hint, guesses, reveal card, awards, poster",
         needs="server", timeout=300),
    Test("agents-deep", {"pr"}, node("server/playtest/agents_deep_browsers.js"),
         "Ace Agents: tap twice, spymaster plan, clue rule, recap, series, rematch, own words, one-screen recap", needs="server"),
    Test("case-files-browsers", {"pr"}, node("server/playtest/casefiles_browsers.js"),
         "3 browsers open, play and solve every Case Files case", needs="server", timeout=1200),
    Test("forgery-browsers", {"pr"}, node("server/playtest/forgery_browsers.js"),
         "3 browsers + a bot play 3 rounds of ACE Forgery: tools, plaques, vote, unmasking, replay, save, awards", needs="server", timeout=600),
    Test("blendin-browsers", {"pr"}, node("server/playtest/blendin_browsers.js"),
         "Blend In: 2 browsers + bots + a watcher play a told-mode game with twists", needs="server", timeout=400),
    Test("board-browsers", {"pr"}, node("server/playtest/board_browsers.js"),
         "ACE Board with 2 browsers: notes, smart guides, nudge, laser, timer, dot vote, clear + bring back", needs="server", timeout=300),
    Test("micdrop-browsers", {"pr"}, node("server/playtest/micdrop_browsers.js"),
         "3 browsers play Mic Drop: rhyme chips, unsaved drafts still performed, fire flames, awards", needs="server", timeout=600),
    Test("town-browsers", {"pr"}, node("server/playtest/town_browsers.js"),
         "Town of ACE: deal preview, dawn news, whisper, player marks, trials, a whole game with bots", needs="server", timeout=720),
    Test("relay-browsers", {"pr"}, node("server/playtest/relay_browsers.js", "copycat"),
         "ACE Relay: 4 browsers play Copycat (draw, reload, copy from memory, guess), playback, reactions, Save GIF",
         needs="server", timeout=600),
    Test("context-browsers", {"pr"}, node("server/playtest/context_browsers.js"),
         "3 browsers + a bot play a short Out of Context game: room prompt, reveal, laughs, vote, awards", needs="server", timeout=600),
    Test("tabletop-fog", {"pr"}, py("server/playtest/tabletop_drag_leak.py"),
         "Tabletop drags never reveal hidden or fogged monsters", needs="server", timeout=120),
    Test("maproom-route", {"pr"}, py("server/playtest/maproom_route.py"),
         "World map route, place looks and notes for the Campaign Map Room (players only see found places)", needs="server", timeout=120),
    Test("tabletop-rules", {"pr"}, py("server/playtest/tabletop_dec29_fixes.py"),
         "Tabletop: fog-safe new tokens, cutscenes end, handed-over tokens, own initiative, private DM ruler, sheet notes",
         needs="server", timeout=120),
    *[Test(f"monkey-{g}", {"pr"}, node("server/playtest/party_monkey.js", g, path, "30"),
           f"3 browsers click randomly around {g} for 30 s: no page errors", needs="server", timeout=300)
      for g, path in MONKEY_PR],

    # ---- long: whole playthroughs (run before a big release, or on the PC overnight) ----
    Test("court-demo", {"pr"}, node("server/playtest/court_demo.js", "--quick"),
         "Kangaroo Court's animated How to play: captions match the lines, every scene renders, Listen/chapters/Stop", needs="server", timeout=300),
    Test("court-browsers", {"long"}, node("server/playtest/court_browsers.js", "--cases", "2"),
         "2 browsers + bots play two Kangaroo Court cases", needs="server", timeout=2400),
    Test("napkin-browsers", {"long"}, node("server/playtest/napkin_browsers.js"),
         "Back of the Napkin: 3 browsers + a bot play a round (clicker, laser, funding screen, awards)",
         needs="server", timeout=600),
    Test("senseless-browsers", {"pr"}, node("server/playtest/senseless_machine_browsers.js", "--rounds", "3"),
         "3 browsers (blind, deaf, mute) defuse three Senseless rounds by clicking the real controls", needs="server", timeout=600),
    *[Test(f"monkey-{g}-long", {"long"}, node("server/playtest/party_monkey.js", g, path, "90"),
           f"random clicks around {g} for 90 s", needs="server", timeout=600)
      for g, path in MONKEY_ALL],
]


# Rough seconds each test takes on a GitHub runner (from the Dec 30 runs on main). Only used by --shard to spread
# the tests evenly over parallel CI jobs; a test that isn't listed counts as 30 s. Update these when a test gets
# much slower or faster (the run's summary table on GitHub shows each test's time).
EST_SECONDS = {
    "site-check": 8, "crown-rules": 15, "snakes-odds": 14, "poker-rules": 6, "satisfactory-preview": 15,
    "preflight": 56, "game-kit": 7, "dice-perfect": 74, "satisfactory-area": 4, "satisfactory-admin": 6,
    "satisfactory-map": 6, "signals-room": 22, "aussie-browsers": 11, "home-finder": 35, "daily-browsers": 273,
    "admin-panel": 25, "site-admin": 8, "casino-browsers": 28, "leader-tools": 62, "hangout-build": 194, "dice-coach": 167,
    "watch-cheer": 6, "crown-browsers": 357, "hangout-voice": 159, "inkbrawl-browsers": 70, "deadair-browsers": 48,
    "landlord-browsers": 186, "bingo-browsers": 22, "cryptic-browsers": 18, "bomb-browsers": 25, "agents-leader": 17,
    "straightface-browsers": 102, "wingit-browsers": 187, "dub-browsers": 172, "sketch-browsers": 57,
    "agents-deep": 12, "case-files-browsers": 564, "forgery-browsers": 99, "blendin-browsers": 60,
    "board-browsers": 17, "micdrop-browsers": 150, "town-browsers": 343, "relay-browsers": 50,
    "context-browsers": 182, "tabletop-fog": 5, "maproom-route": 13, "tabletop-rules": 19, "monkey-trivia": 115,
    "monkey-punchline": 111, "monkey-poker": 159, "monkey-whoami": 121, "court-demo": 40, "senseless-browsers": 60,
}
QUICK_SECONDS = 1          # the many tiny quick-set tests


def estimate(test):
    return EST_SECONDS.get(test.name, QUICK_SECONDS if test.sets == {"quick"} else 30)


def shard(tests, k, n):
    """Tests for shard k of n (1-based), so CI can run the set as n parallel jobs that finish at about the same time.
    Longest-first greedy: each test goes to whichever shard has the least estimated time so far. Deterministic
    (same tests in -> same split), and every test lands in exactly one shard. Each shard keeps the tests in their
    usual order, so the quick checks still run first."""
    loads = [0.0] * n
    owner = {}
    for t in sorted(tests, key=lambda t: (-estimate(t), t.name)):
        i = loads.index(min(loads))
        owner[t.name] = i
        loads[i] += estimate(t)
    return [t for t in tests if owner[t.name] == k - 1], loads


def in_set(test, chosen):
    """quick < pr < long: each set includes the smaller ones."""
    order = {"quick": 0, "pr": 1, "long": 2}
    return min(order[s] for s in test.sets) <= order[chosen]


def have_playwright(env):
    r = subprocess.run(["node", "-e", "require('playwright')"], cwd=ROOT, env=env, capture_output=True, **HIDDEN)
    return r.returncode == 0


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class ThrowawayServer:
    """A games server on a copy of the repo in a temporary folder (see the module docstring)."""

    def __init__(self, log_dir):
        self.log_dir, self.proc, self.dir = log_dir, None, None

    def start(self):
        self.dir = tempfile.mkdtemp(prefix="ace-games-test-")
        site = os.path.join(self.dir, "site")
        shutil.copytree(ROOT, site, ignore=shutil.ignore_patterns(".git", "saved", "node_modules", "__pycache__"))
        self.port = free_port()
        self.base = f"http://localhost:{self.port}"
        # ACE_BOMB_FORCE: every Bomb Squad bomb carries a Gear Train + Cipher Wheel, so bomb-browsers can test them
        env = dict(os.environ, ACE_GAMES_PORT=str(self.port), PYTHONUNBUFFERED="1", ACE_BOMB_FORCE="gears,cipher")
        self.log = open(os.path.join(self.log_dir, "_server.log"), "w", encoding="utf-8")
        self.proc = subprocess.Popen([PY, "server/server.py", "--local"], cwd=site, env=env,
                                     stdout=self.log, stderr=subprocess.STDOUT, **HIDDEN)
        end = time.time() + 60
        while time.time() < end:
            if self.proc.poll() is not None:
                raise RuntimeError("the test games server stopped straight away (see _server.log)")
            try:
                with urllib.request.urlopen(self.base + "/health", timeout=2) as r:
                    if r.status == 200:
                        return self.base
            except OSError:
                time.sleep(0.5)
        raise RuntimeError("the test games server didn't answer /health within 60 s (see _server.log)")

    def stop(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        if self.dir:
            shutil.rmtree(self.dir, ignore_errors=True)


def tail(path, n=25):
    with open(path, encoding="utf-8", errors="replace") as f:
        return "".join(f.readlines()[-n:])


def fail_lines(path, n=15):
    """The lines a test marked as failed ("FAIL ..."), up to n of them."""
    with open(path, encoding="utf-8", errors="replace") as f:
        return [l.rstrip() for l in f if l.lstrip().startswith("FAIL")][:n]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("set", nargs="?", default="pr", choices=["quick", "pr", "long"], help="which set to run (default pr)")
    ap.add_argument("--only", help="comma-separated test names (any set)")
    ap.add_argument("--list", action="store_true", help="list the tests and exit")
    ap.add_argument("--strict", action="store_true", help="a skipped test (no Playwright) counts as a failure")
    ap.add_argument("--logs", help="folder for the logs (default: a new temporary folder)")
    ap.add_argument("--retries", type=int, default=0,
                    help="run a failed browser/server test again up to this many times (CI uses 1); a test that only "
                         "passes on a retry is reported as flaky in the summary, so it still gets looked at")
    ap.add_argument("--shard", help="K/N: run only the K-th of N even slices of the chosen tests (CI runs N jobs at once)")
    args = ap.parse_args()

    if args.list:
        for t in TESTS:
            print(f"{t.name:28} {'/'.join(sorted(t.sets)):6} {t.what}")
        return 0

    if args.only:
        names = set(args.only.split(","))
        unknown = names - {t.name for t in TESTS}
        if unknown:
            print("unknown test(s): " + ", ".join(sorted(unknown)) + "  (see --list)")
            return 2
        tests = [t for t in TESTS if t.name in names]
    else:
        tests = [t for t in TESTS if in_set(t, args.set)]

    if args.shard:
        try:
            k, n = (int(x) for x in args.shard.split("/"))
            assert 1 <= k <= n
        except (ValueError, AssertionError):
            print("--shard wants K/N, like 2/5")
            return 2
        tests, loads = shard(tests, k, n)
        print(f"shard {k}/{n}: {len(tests)} tests, about {loads[k - 1] / 60:.0f} min "
              f"(shards: {', '.join(f'{l / 60:.0f}' for l in loads)} min)", flush=True)

    log_dir = args.logs or tempfile.mkdtemp(prefix="ace-test-logs-")
    os.makedirs(log_dir, exist_ok=True)
    env = dict(os.environ)
    # Playwright installed by `npm install` in tools/test/ (CI does this) is found through NODE_PATH.
    env["NODE_PATH"] = os.pathsep.join(filter(None, [os.path.join(HERE, "node_modules"), env.get("NODE_PATH")]))
    # Screenshots from the browser tests go next to the logs, so CI can upload one folder.
    env.setdefault("SHOTDIR", os.path.join(log_dir, "shots"))
    browsers = have_playwright(env) if any(t.needs for t in tests) else False

    server, results = None, []
    try:
        for t in tests:
            if t.needs and not browsers:
                results.append((t, "skip", 0.0, "Playwright isn't installed (npm install in tools/test/)"))
                print(f"skip {t.name}: no Playwright")
                continue
            run_env = dict(env)
            if t.needs == "server":
                if server is None:
                    print("starting a throwaway games server...", flush=True)
                    server = ThrowawayServer(log_dir)
                    try:
                        server.start()
                    except RuntimeError as e:
                        print(f"FAIL server: {e}\n{tail(os.path.join(log_dir, '_server.log'))}")
                        results.append((t, "fail", 0.0, str(e)))
                        server.stop()
                        server = False
                        continue
                if server is False:
                    results.append((t, "fail", 0.0, "no test server"))
                    continue
                run_env["ACE_BASE"] = server.base
                run_env["BASE"] = server.base          # daily_browsers.js reads BASE
            log_path = os.path.join(log_dir, t.name + ".log")
            # Browser tests drive real pages against real game clocks, so on a busy CI runner a click can now and
            # then land a moment late. With --retries such a test gets another go; the first try's log is kept as
            # <name>.try1.log and the summary marks the test "flaky" so it still gets fixed properly.
            tries = 1 + (args.retries if t.needs else 0)
            for attempt in range(1, tries + 1):
                if attempt > 1:
                    os.replace(log_path, os.path.join(log_dir, f"{t.name}.try{attempt - 1}.log"))
                print(f"run  {t.name}{f' (try {attempt})' if attempt > 1 else ''} ...", end=" ", flush=True)
                start = time.time()
                with open(log_path, "w", encoding="utf-8") as log:
                    try:
                        code = subprocess.run(t.cmd, cwd=ROOT, env=run_env, stdout=log, stderr=subprocess.STDOUT,
                                              timeout=t.timeout, **HIDDEN).returncode
                    except subprocess.TimeoutExpired:
                        code = "timeout"
                    except FileNotFoundError as e:
                        code = f"can't start: {e}"
                took = time.time() - start
                ok = code == 0
                if ok or attempt == tries:
                    break
                print(f"FAIL ({took:.0f} s), trying again", flush=True)
                for line in fail_lines(log_path) or [tail(log_path, 6)]:
                    print("     " + line.rstrip())
            print(f"{'ok' if ok else 'FAIL'} ({took:.0f} s)", flush=True)
            if not ok:
                # The test's own FAIL lines first (they can be far above the last lines, and on GitHub the log
                # artifact is a big zip), then the end of the log.
                fails = fail_lines(log_path)
                if fails:
                    print("     " + "\n     ".join(fails))
                    print("     --- end of the log:")
                print("     " + tail(log_path).replace("\n", "\n     ").rstrip())
            flaky = ok and attempt > 1
            results.append((t, "flaky" if flaky else "ok" if ok else "fail", took,
                            f"passed on try {attempt}" if flaky else "" if ok else f"exit {code}"))
    finally:
        if server:
            server.stop()

    failed = [r for r in results if r[1] == "fail" or (args.strict and r[1] == "skip")]
    skipped = [r for r in results if r[1] == "skip"]
    flaky = [r for r in results if r[1] == "flaky"]
    print(f"\n{len(results) - len(failed) - len(skipped)} passed ({len(flaky)} only on a retry), {len(failed)} failed, "
          f"{len(skipped)} skipped. Logs: {log_dir}")
    for t, _, _, why in flaky:
        print(f"  FLAKY {t.name}: {why}  ({os.path.join(log_dir, t.name + '.try1.log')})")
    for t, status, _, why in failed:
        print(f"  FAIL {t.name}: {why}  ({os.path.join(log_dir, t.name + '.log')})")

    # On GitHub Actions, also write a table to the run's summary page.
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write("| Test | Result | Time | What it checks |\n|---|---|---|---|\n")
            for t, status, took, why in results:
                mark = {"ok": "✅ ok", "flaky": "⚠️ flaky", "fail": "❌ FAIL", "skip": "⏭ skipped"}[status]
                f.write(f"| `{t.name}` | {mark} {why} | {took:.0f} s | {t.what} |\n")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
