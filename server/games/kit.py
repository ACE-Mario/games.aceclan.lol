"""ACE Game Kit: the quick way to write the rules of a new seated game.

A kit game is a small class with plain methods. The kit (this file) does the plumbing every game used to write by
hand: reading the game's settings, checking whose turn it is, round clocks, "everyone answers at once" rounds,
private information, scores and bots. GAMEKIT.md (in the repo root) walks through making one; the fastest start is

    python tools/gamekit/gamekit.py new mygame "ACE My Game" --template turns

which writes a working game you can play straight away and then change.

---- The three files of a kit game -----------------------------------------------------------------------------

  <category>/<id>/game.json     name, blurb, player count, options, rules. Read by the server (this file) AND the
                                page (shared/kit.js), so a setting is written once, not once per side.
  server/games/<id>.py          the rules: a KitGame subclass (below).
  <category>/<id>/<id>.js       the page: draws the state with AceKit.start (shared/kit.js).

---- What a game writes -------------------------------------------------------------------------------------------

    class MyGame(KitGame):
        id = "mygame"                         # its folder name; everything else comes from game.json

        def setup(self, room, s):             # the leader pressed Start: deal, pick who goes first
            s["pub"]["pot"] = 0               # s["pub"]: what everyone may see
            s["hidden"][0]["hand"] = [...]    # s["hidden"][seat]: what only that seat may see
            self.start_turn(room, s, 0)       # a turn game ...
            # self.phase(s, "guess", seconds=30, everyone=True)   # ... or a round everyone answers at once

        @move("roll", turn=True)              # a button on the page sends ui.send("roll")
        def roll(self, room, s, seat, data):
            ...                               # change s; return an error message to refuse the move

        @move("guess", phase="guess")         # in an everyone-phase, record the answer:
        def guess(self, room, s, seat, data):
            return self.answer(s, seat, self.num(data, "value", 0, 100))

        def end_guess(self, room, s):         # the "guess" phase ended (everyone answered, or the clock ran out)
            ...                               # score s["answers"], then self.phase(...) the next part, or self.win(...)

        def bot(self, room, s, seat):         # optional: what a bot does. Return (move, data) or None.
            return "roll", {}

The state `s` the kit keeps (besides base.py's started/over/seats/log/options):

    s["phase"]    the part of the game it's in ("play", "guess", "reveal" ...). Your own names.
    s["until"]    when the phase's clock runs out (time.time() seconds), or None for no clock
    s["turn"]     whose turn it is (a seat number), or None when everyone moves at once
    s["round"]    a counter the game may use (starts at 1)
    s["scores"]   one number per seat
    s["out"]      seats knocked out (next_turn skips them; they can't answer)
    s["pub"]      the game's own public state: sent to everyone as s.pub
    s["hidden"]   one dict per seat: each player gets only their own, as s.me (watchers get nothing)
    s["answers"]  {seat: answer} in an everyone-phase. Sent to nobody (only "who has answered" and your own answer),
                  so copy what should be shown into s["pub"] when the phase ends
    s["decks"]    draw()'s shuffled decks (questions, prompts ...): server only
    s["kit_problems"]  bot moves the rules refused (kept for gamekit.py sim / check, never sent to a page)

Seats are numbers 0, 1, 2 ... (the order of s["seats"]), the same as every other seated game. The leader's Give
seat / Bot / Kick tools (base.py) keep working because rules only ever talk about seats, never player ids.
"""
import json
import os
import random
import re
import time

from . import paths
from .base import BOT_DELAY, SeatedGame
from .filecache import by_mtime


# ---- @move: marks a method as something a player can do ------------------------------------------------------
def move(name, *, turn=False, phase=None, watchers=False):
    """Mark a KitGame method as a move the page can send (ui.send(name, data) in shared/kit.js).

    turn=True     only the player whose turn it is may make it ("It's not your turn." otherwise)
    phase="x"     only during that phase (a name, or a list/tuple of names)
    watchers=True people without a seat may make it too (seat is None then); rare, e.g. an audience vote

    The method is called as fn(self, room, s, seat, data) and returns None (done) or an error message for the
    player. Bots go through the very same check, so a bot can never make a move a person couldn't.
    """
    phases = (phase,) if isinstance(phase, str) else tuple(phase or ())

    def mark(fn):
        fn._kit_move = {"name": name, "turn": turn, "phases": phases, "watchers": watchers}
        return fn
    return mark


# ---- game.json -----------------------------------------------------------------------------------------------
def manifest_path(game_id):
    return os.path.join(paths.game_dir(game_id), "game.json")


def load_manifest(game_id):
    """The game's game.json as a dict. A missing or broken file is an error you see when the server starts,
    rather than a game that half works."""
    path = manifest_path(game_id)
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def manifest_options(man):
    """game.json "options" ([{key, label, choices: [[value, label], ...]}]) in base.py's shape:
    {key: [(value, label), ...]}. The first choice is the default."""
    out = {}
    for opt in man.get("options", []):
        out[opt["key"]] = [(str(v), str(label)) for v, label in opt["choices"]]
    return out


class KitGame(SeatedGame):
    """A SeatedGame (lobby, seats, Leader tools, bots, away players: base.py) plus the kit's helpers.
    Subclasses set `id` and write setup / @move methods / end_<phase> methods. See the top of this file."""

    id = ""

    def __init__(self):
        # Settings come from game.json. A class attribute set in the .py file still wins (handy for a quick test).
        man = self.manifest = load_manifest(self.id)
        cls = type(self)
        low, high = man.get("players", [2, 6])

        def pick(attr, value):
            if attr not in cls.__dict__:          # not set by the game's own class: take game.json's value
                setattr(self, attr, value)
        pick("name", man.get("name", self.id))
        pick("min_players", int(low))
        pick("max_players", int(high))
        pick("bots", bool(man.get("bots", True)))
        pick("bot_fill", int(man.get("bot_fill", min(int(high), 4))))
        pick("stand_in", bool(man.get("stand_in", False)))
        pick("options", manifest_options(man))
        pick("lobby_text", man.get("lobby_text", f"Take a seat ({low} to {high} players), then the leader starts the game."))

        # Every @move method, by its move name.
        self.moves = {}
        for attr in dir(cls):
            fn = getattr(cls, attr, None)
            info = getattr(fn, "_kit_move", None)
            if info:
                if info["name"] in self.moves:
                    raise ValueError(f"{self.id}: two methods are both @move({info['name']!r})")
                self.moves[info["name"]] = (getattr(self, attr), info)

    # ======================================================================================================
    # Hooks a game writes (all optional except setup)
    # ======================================================================================================
    def setup(self, room, s):
        """The leader pressed Start. Deal, set s["pub"] / s["hidden"], then start_turn(...) or phase(...)."""
        return None

    def bot(self, room, s, seat):
        """What a bot in `seat` does now: (move name, data dict), or None to do nothing this time.
        Asked on the bot's turn (turn games) or once per everyone-phase (until it has answered)."""
        return None

    def new_turn(self, room, s, seat):
        """Called each time a turn starts (start_turn / next_turn): reset per-turn things here."""

    def extra_view(self, room, s, seat):
        """Anything else to send to this seat (seat is None for watchers). Return a dict; it's merged into s."""
        return {}

    # The kit also calls end_<phase>(room, s) when a phase ends, if the game has one (end_guess for "guess").

    # ======================================================================================================
    # Helpers a game calls
    # ======================================================================================================
    # ---- Log --------------------------------------------------------------------------------------------------
    def say(self, s, text, kind=""):
        """Add a line to the game log everyone sees. kind: "" | "good" | "bad" | "win" | "admin"."""
        self._log(s, text, kind)

    def who(self, room, s, seat):
        """The name of the player in a seat ("Someone" if it's empty)."""
        return self.seat_name(room, s, seat)

    # ---- Phases and clocks -----------------------------------------------------------------------------------
    def phase(self, s, name, seconds=None, everyone=False, hurry=None):
        """Move the game to a phase.

        seconds    a clock: when it runs out the kit calls end_<name>(room, s). None = no clock.
        everyone   True: everyone who's still in answers at once (self.answer). The phase ends early as soon as
                   every player who's here has answered. Turns stop (s["turn"] = None) during it.
        hurry      everyone-phases with a clock: once only ONE player is still to answer (in a game of 3 or more),
                   the clock drops to at most this many seconds, so one slow player doesn't hold up the room.
                   The page's banner says "Last one in! ..." (s.hurried). None = never hurry.
        Every phase starts with no answers (s["answers"] = {}).
        """
        s["phase"] = name
        s["until"] = time.time() + seconds if seconds else None
        s["phase_at"] = time.time()
        s["everyone"] = bool(everyone)
        s["answers"] = {}
        s["bot_asked"] = []                     # bots already asked in this everyone-phase
        s["bot_retry"] = {}                     # {seat: (tries so far, time of the next try)} after a refused answer
        s["hurry"] = hurry if (everyone and seconds and hurry) else None
        s["hurried"] = False
        if everyone:
            s["turn"] = None

    def end_phase(self, room, s):
        """End the current phase now (the clock, everyone answering and the leader's Skip all come here)."""
        name = s.get("phase")
        s["until"] = None
        s["everyone"] = False                   # so a phase that never moves on isn't ended again every tick
        hook = getattr(self, "end_" + str(name), None)
        if hook:
            hook(room, s)
        elif isinstance(s.get("turn"), int):
            # A turn with a clock (start_turn(..., seconds=30)) and no end_<phase>: the time's up, so the turn
            # passes on. Without this the game used to sit on that turn for ever with its clock at 0.
            self.say(s, f"Time's up for {self.who(room, s, s['turn'])}.")
            self.next_turn(room, s, name or "play")

    def seconds_left(self, s):
        return max(0.0, s["until"] - time.time()) if s.get("until") else None

    # ---- Turns ------------------------------------------------------------------------------------------------
    def in_seats(self, s):
        """Seats still in the game (not knocked out), in seat order."""
        return [i for i in range(len(s["seats"])) if i not in s["out"]]

    def start_turn(self, room, s, seat, phase="play", seconds=None):
        """Give the turn to a seat (in phase `phase`, optionally with a clock for the turn)."""
        if s.get("phase") != phase or seconds or s.get("until"):   # a fresh clock (or none) for this turn
            self.phase(s, phase, seconds)
        s["turn"] = seat
        self.new_turn(room, s, seat)

    def next_turn(self, room, s, phase="play", seconds=None):
        """The turn passes to the next seat that's still in. Returns that seat (None if nobody's left)."""
        live = self.in_seats(s)
        if not live:
            return None
        cur = s.get("turn")
        cur = cur if isinstance(cur, int) else -1
        after = [i for i in live if i > cur]
        seat = after[0] if after else live[0]
        if seat <= cur:                         # went all the way round
            s["round"] += 1
        self.start_turn(room, s, seat, phase, seconds)
        return seat

    def knock_out(self, room, s, seat, why=""):
        """Take a seat out of the game for good (they keep watching). Returns how many are still in."""
        if seat not in s["out"]:
            s["out"].append(seat)
            self.say(s, f"{self.who(room, s, seat)} is out{': ' + why if why else '.'}", "bad")
        return len(self.in_seats(s))

    # ---- Everyone answers at once ----------------------------------------------------------------------------
    def answer(self, s, seat, value, change=True):
        """Record a seat's answer in an everyone-phase. value None = a bad answer (refused with a message).
        change=False: first answer counts, no changing your mind."""
        if not s.get("everyone"):
            return "Nobody's answering right now."
        if seat in s["out"]:
            return "You're out of this game."
        if value is None or value == "":
            return "That answer doesn't work. Try again."
        key = str(seat)                         # JSON keys are strings; seat numbers are kept as text here
        if key in s["answers"] and not change:
            return "You've already answered."
        s["answers"][key] = value
        return None

    def answers(self, s):
        """This phase's answers as {seat number: answer}."""
        return {int(k): v for k, v in s.get("answers", {}).items()}

    def waiting_on(self, room, s):
        """Seats the everyone-phase is still waiting for: in the game, here, and not answered yet."""
        if not s.get("everyone"):
            return []
        return [i for i in self.in_seats(s)
                if str(i) not in s["answers"] and self.present(room, s["seats"][i])]

    # ---- Votes: "pick a player" in an everyone-phase -------------------------------------------------------
    def vote(self, s, seat, data, key="seat", allow_self=False, change=True):
        """Record a vote for a player (data[key] = their seat number) as this seat's answer. Refuses seats that
        don't exist or are knocked out, and your own seat unless allow_self. Returns None or a message, like
        answer(), so a move can `return self.vote(s, seat, data)`. The page side is ui.vote()."""
        target = self.num(data, key, 0, len(s["seats"]) - 1)
        if target is None or target in s["out"]:
            return "Pick one of the players."
        if target == seat and not allow_self:
            return "You can't vote for yourself."
        return self.answer(s, seat, target, change)

    def tally(self, s, answers=None):
        """The votes of this phase (or of an `answers` dict {seat: target}) as [(target, [voters])], most votes
        first (ties keep seat order). Answers that aren't seat numbers are ignored."""
        got = {}
        for voter, target in (self.answers(s) if answers is None else answers).items():
            if isinstance(target, int) and not isinstance(target, bool):
                got.setdefault(target, []).append(int(voter))
        return sorted(((t, sorted(v)) for t, v in got.items()), key=lambda tv: (-len(tv[1]), tv[0]))

    def most_voted(self, s, answers=None):
        """The seat(s) with the most votes, as a list (empty when nobody voted, more than one on a tie)."""
        t = self.tally(s, answers)
        return [target for target, voters in t if len(voters) == len(t[0][1])] if t else []

    # ---- Decks: deal questions / prompts without repeats ----------------------------------------------------
    def draw(self, room, s, name, items, n=None):
        """Deal from a shuffled deck called `name` built from `items` (questions, prompts, words ...).

        Nothing comes up twice until the whole deck has been used. On top of that the ROOM remembers what it has
        already seen (rematches in the same room, until the server restarts), so a second game in a row gets
        fresh questions first. n=None returns one item; n=3 returns a list of 3. Items must be JSON-friendly
        (text, numbers, lists, dicts). Returns None (or a short list) only if `items` is empty.

            q = self.draw(room, s, "questions", self.rows("questions.txt", 2))
        """
        items = list(items)
        if not items:
            return None if n is None else []
        decks = s.setdefault("decks", {})
        last = s.setdefault("decks_last", {})       # the last item dealt from each deck
        seen = _room_seen(room, self.id, name)
        out = []
        for _ in range(1 if n is None else n):
            deck = decks.get(name)
            if not deck:
                # A new deck: things this room hasn't seen yet come first (shuffled), then the rest (shuffled).
                fresh = [it for it in items if _key(it) not in seen]
                if not fresh:                       # the room has seen everything: start over
                    seen.clear()
                    fresh = items
                rest = [it for it in items if _key(it) in seen and it not in fresh]
                deck = decks[name] = shuffled(rest) + shuffled(fresh)   # pop() takes from the end: fresh first
                if len(deck) > 1 and _key(deck[-1]) == last.get(name):
                    deck.insert(0, deck.pop())       # never the same thing twice in a row across a reshuffle
            item = deck.pop()
            seen.add(_key(item))
            last[name] = _key(item)
            out.append(item)
        return out[0] if n is None else out

    # ---- Awards at the end ------------------------------------------------------------------------------------
    def award(self, s, title, values, text="{n}"):
        """Give an end-of-game award to whoever has the most of something, e.g.

            self.award(s, "Best liar", s["fooled"], "fooled people {n} time{s}")

        values: one number per seat (a list), or {seat: number}. The top seat(s) get it (a tie shares it); nobody
        gets it when the best is 0. text may use {n} (the number) and {s} ("s" unless n is 1). The award goes into
        s["pub"]["awards"] as {title, seats, text}; the page draws them all with ui.awards(). Returns the award or None."""
        vals = dict(enumerate(values)) if isinstance(values, (list, tuple)) else {int(k): v for k, v in values.items()}
        vals = {k: v for k, v in vals.items() if k not in s["out"]} or vals
        if not vals:
            return None
        best = max(vals.values())
        if not best or best <= 0:
            return None
        n = int(best) if float(best).is_integer() else best
        entry = {"title": title, "seats": sorted(k for k, v in vals.items() if v == best),
                 "text": text.format(n=n, s="" if n == 1 else "s")}
        s["pub"].setdefault("awards", []).append(entry)
        return entry

    # ---- Scores and the end ------------------------------------------------------------------------------------
    def points(self, s, seat, n):
        s["scores"][seat] += n

    def ranking(self, s):
        """Seats from the highest score down (ties keep seat order)."""
        return sorted(range(len(s["seats"])), key=lambda i: -s["scores"][i])

    def top(self, s):
        """The seat(s) with the most points, as a list (more than one on a tie)."""
        if not s["scores"]:
            return []
        best = max(s["scores"])
        return [i for i, v in enumerate(s["scores"]) if v == best]

    def win(self, room, s, seats, text=None):
        """End the game. seats: the winner's seat, or a list (a tie). text: the result line, or a default."""
        seats = [seats] if isinstance(seats, int) else list(seats or [])
        names = " and ".join(self.who(room, s, i) for i in seats)
        if text is None:
            text = f"{names} win{'s' if len(seats) == 1 else ''}!" if seats else "Nobody wins this time."
        s["turn"] = None
        s["until"] = None
        s["everyone"] = False
        self.finish(s, seats[0] if len(seats) == 1 else seats, text, "win")

    # ---- Reading what the page sent (never trust it) -------------------------------------------------------
    @staticmethod
    def num(data, key, lo=None, hi=None):
        """data[key] as a whole number between lo and hi, or None if it's missing or not one."""
        try:
            v = data.get(key)
            if isinstance(v, bool):
                return None
            v = int(v)
        except (TypeError, ValueError, AttributeError, OverflowError):
            return None
        if (lo is not None and v < lo) or (hi is not None and v > hi):
            return None
        return v

    @staticmethod
    def text(data, key, limit=120):
        """data[key] as tidy text (trimmed, at most `limit` characters), or None if it's missing or empty."""
        v = data.get(key) if isinstance(data, dict) else None
        if not isinstance(v, str):
            return None
        v = " ".join(v.split())[:limit]
        return v or None

    @staticmethod
    def pick_of(data, key, allowed):
        """data[key] if it's one of `allowed`, else None."""
        v = data.get(key) if isinstance(data, dict) else None
        return v if v in allowed else None

    @staticmethod
    def norm(text):
        """Text cut down to what matters for "is this the same answer?": lower case, letters and digits only,
        little filler words dropped ("the", "a" ...), simple plurals folded ("cubes" -> "cube").
        "  The Peanut-Butters!" and "peanut butter" both become "peanut butter"."""
        return _norm(text)

    @staticmethod
    def same(a, b):
        """True when two answers are the same once tidied with norm() (and neither is empty)."""
        na, nb = _norm(a), _norm(b)
        return bool(na) and na == nb

    # ---- Data files in the game's folder ------------------------------------------------------------------
    def lines(self, filename):
        """The lines of a text file in the game's folder (questions.txt ...): blank lines and lines starting
        with # are skipped. Read again only when the file changes, so editing it needs no restart."""
        return _lines(os.path.join(paths.game_dir(self.id), filename))

    def rows(self, filename, fields=2, sep="|"):
        """A data file with one thing per line and its parts split by `sep`, e.g. questions.txt as

            How many champions at launch? | 40

        -> [["How many champions at launch?", "40"], ...]. Every part is trimmed. Lines with fewer than `fields`
        parts are skipped (a typo in the file shouldn't stop the game); extra parts are kept."""
        out = []
        for line in self.lines(filename):
            parts = [p.strip() for p in line.split(sep)]
            if len(parts) >= fields and all(parts[:fields]):
                out.append(parts)
        return out

    def option(self, s, key):
        """The leader's pick for one of game.json's options (always a string)."""
        return s["options"].get(key)

    # ======================================================================================================
    # Plumbing: how the kit plugs into base.SeatedGame. Games don't need to read below here.
    # ======================================================================================================
    def begin(self, room, s):
        n = len(s["seats"])
        s.update({"phase": "play", "until": None, "phase_at": time.time(), "everyone": False, "answers": {},
                  "bot_asked": [], "turn": None, "round": 1, "scores": [0] * n, "out": [], "pub": {},
                  "hidden": [{} for _ in range(n)]})
        return self.setup(room, s)

    def play(self, room, s, seat, action, data):
        """A move from a seated player (base.py has already checked the game is on and they have a seat)."""
        found = self.moves.get(action)
        if not found:
            return "Unknown move."
        fn, info = found
        if info["phases"] and s.get("phase") not in info["phases"]:
            return "You can't do that right now."
        if info["turn"] and s.get("turn") != seat:
            return "It's not your turn."
        return fn(room, s, seat, data if isinstance(data, dict) else {})

    def watcher_moves(self):
        """Names of the @move(watchers=True) moves. server.py sends them to spectators' pages (as watcherMoves, so
        room.js lets those through) and checks them before turning a spectator's move away."""
        return sorted(name for name, (fn, info) in self.moves.items() if info["watchers"])

    def watcher_move(self, action):
        """True if `action` is a @move(watchers=True) move, so a spectator (someone who came in through a Watch
        link) may make it too, e.g. Ink Brawl's Cheer."""
        found = self.moves.get(action)
        return bool(found and found[1]["watchers"])

    def handle(self, room, pid, action, data):
        """base.py's handle, plus @move(watchers=True) moves from people without a seat."""
        found = self.moves.get(action)
        s = room.state
        if found and found[1]["watchers"] and self.in_game(s) and self.seat_of(s, pid) is None:
            fn, info = found
            if info["phases"] and s.get("phase") not in info["phases"]:
                return "You can't do that right now."
            return fn(room, s, None, data if isinstance(data, dict) else {})
        return super().handle(room, pid, action, data)

    def skip(self, room, s):
        """The leader's Skip: ends a timed or everyone-phase, or passes the turn on."""
        if s.get("everyone") or s.get("until"):
            self.end_phase(room, s)
        elif isinstance(s.get("turn"), int):
            self.next_turn(room, s, s.get("phase") or "play")
        else:
            return "There's nothing to skip."
        return None

    def skip_label(self, room, s):
        if s.get("everyone") or s.get("until"):
            return f"the rest of the {s.get('phase')} phase"
        return super().skip_label(room, s)

    def bot_move(self, room, s, seat):
        """base.py asks this for a bot's turn (and for the house's move for an away player)."""
        want = self.bot(room, s, seat)
        if not want:
            return "This bot has nothing to do."
        action, data = want
        err = self.play(room, s, seat, action, data or {})
        if err:
            self._bot_refused(s, seat, action, err)
        return err

    def _bot_refused(self, s, seat, action, err):
        """A bot asked for a move the rules turned down: almost always a bug in bot() (or in the rules). Noted in
        s["kit_problems"] (the last 50, never sent to a page) so gamekit.py sim can list them."""
        probs = s.setdefault("kit_problems", [])
        probs.append({"phase": s.get("phase"), "seat": seat, "move": action, "error": str(err)})
        del probs[:-50]

    def tick(self, room, now):
        """Runs about four times a second while the room is open. Returns True when the page needs a fresh view."""
        s = room.state
        if not self.in_game(s):
            return False
        if s.get("everyone"):
            changed = self._everyone_bots(room, s, now)
            waiting = self.waiting_on(room, s)
            if not waiting and self.in_seats(s):   # everyone who's here has answered
                self.end_phase(room, s)
                return True
            if (s.get("hurry") and not s.get("hurried") and s.get("until") and len(waiting) == 1
                    and len(self.in_seats(s)) >= 3 and s["until"] - now > s["hurry"]):
                s["until"] = now + s["hurry"]      # only one left to answer: they get a few seconds, not the full clock
                s["hurried"] = True
                changed = True
            if s.get("until") and now >= s["until"]:
                self.end_phase(room, s)
                return True
            return changed
        if s.get("until") and now >= s["until"]:
            self.end_phase(room, s)
            return True
        return super().tick(room, now)                 # turn bots and away players (base.py)

    def _everyone_bots(self, room, s, now):
        """In an everyone-phase each bot answers once, a moment after the phase starts (staggered so they don't
        all land in the same instant)."""
        if not self.bots:
            return False
        changed = False
        for order, seat in enumerate(self.in_seats(s)):
            pid = s["seats"][seat]
            if not self.is_bot(room, pid) or seat in s["bot_asked"] or str(seat) in s["answers"]:
                continue
            if now < s["phase_at"] + BOT_DELAY * (1 + order * 0.6):
                continue
            tries, retry_at = s.setdefault("bot_retry", {}).get(str(seat), (0, 0))
            if now < retry_at:
                continue
            s["bot_asked"].append(seat)
            want = self.bot(room, s, seat)
            if want:
                err = self.play(room, s, seat, want[0], want[1] or {})
                changed = True
                if err:
                    # Refused. Before, the bot just never answered, and a phase with no clock waited for ever.
                    # Now it's noted (gamekit.py sim lists these) and asked again a little later, up to 3 times.
                    self._bot_refused(s, seat, want[0], err)
                    if tries + 1 < 3:
                        s["bot_asked"].remove(seat)
                        s["bot_retry"][str(seat)] = (tries + 1, now + BOT_DELAY)
        return changed

    def game_view(self, room, s, seat):
        """What one seat (or a watcher, seat None) is sent, on top of base.py's seats/log/options."""
        if not s["started"]:
            return {"kit": True}
        mine = s["answers"].get(str(seat)) if seat is not None else None
        out = {
            "kit": True,
            "phase": s["phase"], "turn": s["turn"], "round": s["round"],
            "remaining": round(self.seconds_left(s), 2) if s.get("until") else None,
            "clock": round(s["until"] - s["phase_at"], 1) if s.get("until") else None,   # the clock's full length
            "everyone": s["everyone"],
            "answered": sorted(int(k) for k in s["answers"]),     # who has answered, never what
            "waiting": self.waiting_on(room, s),                  # who's still to answer (people here, still in)
            "hurried": bool(s.get("hurried")),                    # the clock was cut: only one player left to answer
            "myAnswer": mine,
            "scores": s["scores"], "out": s["out"],
            "pub": s["pub"],
            "me": s["hidden"][seat] if seat is not None and seat < len(s["hidden"]) else None,
        }
        out.update(self.extra_view(room, s, seat) or {})
        return out


# ---- Small shared bits ----------------------------------------------------------------------------------------
def _lines(path):
    @by_mtime(path)
    def load():
        try:
            with open(path, encoding="utf-8") as f:
                return [ln.strip() for ln in f if ln.strip() and not ln.lstrip().startswith("#")]
        except OSError:
            return []
    cached = _LINE_LOADERS.setdefault(path, load)
    return cached()


_LINE_LOADERS = {}

_FILLER = {"a", "an", "the", "some", "of", "its", "their", "his", "her", "my", "your"}


def _norm(text):
    """See KitGame.norm."""
    words = re.sub(r"[^a-z0-9 ]+", " ", str(text or "").lower().replace("&", " and ")).split()
    out = []
    for w in words:
        if w in _FILLER and len(words) > 1:     # "The" on its own is still an answer
            continue
        if len(w) > 3 and w.endswith("es") and not w.endswith("ses"):
            w = w[:-2]
        elif len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
            w = w[:-1]
        out.append(w)
    return " ".join(out)


def _key(item):
    """A deck item as text, so the room can remember which ones it has seen (items may be lists or dicts)."""
    return item if isinstance(item, str) else json.dumps(item, sort_keys=True, default=str)


def _room_seen(room, game_id, deck):
    """The set of deck items this room has already dealt, kept on the room object (so rematches in the same room
    skip them, and nothing is written to disk). A room that can't hold it gets a throwaway set."""
    try:
        store = room.__dict__.setdefault("_kit_seen", {})
    except AttributeError:
        return set()
    return store.setdefault(game_id + ":" + deck, set())


def shuffled(items, rng=random):
    """A shuffled copy of a list (the original is left alone)."""
    out = list(items)
    rng.shuffle(out)
    return out
