"""ACE Game Kit test table: play a game's rules move by move in a test script, with no server and no browser.

The quick way to check one rule ("a 1 ends your turn", "you can't vote for yourself", "a tie shares the points"):

    import sys; sys.path.insert(0, "tools/gamekit")
    from kittest import Table

    t = Table("pushluck", players=3, seed=4)       # 3 bots sit down and the leader presses Start
    t.move(0, "roll")                               # seat 0 rolls (fails the test if the rules refuse it)
    t.refused(1, "roll", "not your turn")           # seat 1 may NOT roll now (and the message says why)
    t.wait(30)                                      # 30 seconds pass: clocks run out, bots make their moves
    assert t.pub["total"] >= 0
    assert "secret" not in t.view(1)                # what seat 1's page is actually sent

Everything runs on a pretend clock, so t.wait(600) takes no real time. Bots only move while you wait(), and only
if you ask for them (bots=True); otherwise every seat waits for your t.move(...) calls.

    python tools/gamekit/gamekit.py new mygame "ACE My Game"  also writes server/playtest/mygame_rules.py, a
    starter test built on this file: python server/playtest/mygame_rules.py

gamekit.py sim and check use the same table, so a rule test and a 2,000-game simulation see the same game.
"""
import os
import random
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
if os.path.join(REPO, "server") not in sys.path:
    sys.path.insert(0, os.path.join(REPO, "server"))


class SimClock:
    """A pretend clock: time.time() reads it once install() has run, so bot pauses and round timers take no real
    time. The same idea as server/playtest/round_bots.py."""
    def __init__(self):
        self.now = 1_000_000.0
        self._real = None

    def __call__(self):
        return self.now

    def install(self):
        if time.time is not self:
            self._real = time.time
            time.time = self
        return self


CLOCK = SimClock()


class SimRoom:
    """Just enough of server.py's Room for a game's rules to run: players, state, who the leader is."""
    def __init__(self, n, bots=True):
        self.players = {f"p{i}": {"name": f"Bot {i + 1}" if bots else f"Player {i + 1}", "sids": {"sid"},
                                  "bot": bots, "role": "player", "team": None}
                        for i in range(n)}
        self.state = None
        self._standing_in = None

    def is_host(self, pid):
        return pid == "p0"


def game_class(game_id):
    """The SeatedGame class in server/games/<id>.py whose id is game_id."""
    import importlib
    from games.base import SeatedGame
    mod = importlib.import_module(f"games.{game_id}")
    for c in vars(mod).values():
        if isinstance(c, type) and issubclass(c, SeatedGame) and getattr(c, "id", None) == game_id:
            return c
    raise SystemExit(f"server/games/{game_id}.py has no game class with id = {game_id!r}.")


class Table:
    """One game of `game_id` at a pretend table. players: how many seats. options: the leader's picks
    ({"target": "100"}). bots: True = the seats are bots that play by themselves while you wait()."""

    def __init__(self, game_id, players=None, options=None, bots=False, seed=None, game=None):
        CLOCK.install()
        if seed is not None:
            random.seed(seed)
        self.game = game or game_class(game_id)()
        n = players or max(self.game.min_players, min(self.game.max_players, 3))
        self.room = SimRoom(n, bots=bots)
        s = self.room.state = self.game.new_state(options or {})
        s["seats"] = list(self.room.players)          # seat 0 = p0, seat 1 = p1 ...
        s["started"] = True
        err = self.game.begin(self.room, s)
        if err:
            raise AssertionError(f"the game didn't start: {err}")

    # ---- What's on the table ----------------------------------------------------------------------------------
    @property
    def s(self):
        """The whole server-side state (everything, hidden parts included)."""
        return self.room.state

    @property
    def pub(self):
        return self.s.get("pub", {})

    def me(self, seat):
        """Seat's hidden state (s["hidden"][seat])."""
        return self.s["hidden"][seat]

    def view(self, seat=None):
        """Exactly what that seat's page is sent (seat None = a watcher), as the server's view() builds it."""
        pid = None if seat is None else self.s["seats"][seat]
        return self.game.view(self.room, pid)

    @property
    def over(self):
        return bool(self.s["over"])

    # ---- Doing things -----------------------------------------------------------------------------------------
    def try_move(self, seat, action, data=None):
        """Make a move for a seat (None = a watcher). Returns None if it worked, or the rules' message."""
        if seat is None:
            return self.game.handle(self.room, "watcher", action, data or {})
        return self.game.play(self.room, self.s, seat, action, data or {})

    def move(self, seat, action, data=None):
        """Make a move that must work: a refusal fails the test with the rules' message."""
        err = self.try_move(seat, action, data)
        if err:
            raise AssertionError(f"seat {seat} {action} {data or {}} was refused: {err}")
        self.tick()
        return self

    def refused(self, seat, action, data=None, words=""):
        """A move that must be turned down. words: text the message must contain (any case), e.g. "your turn"."""
        if isinstance(data, str):                      # refused(1, "roll", "not your turn")
            data, words = None, data
        err = self.try_move(seat, action, data)
        if not err:
            raise AssertionError(f"seat {seat} {action} {data or {}} should have been refused, but it worked")
        if words and words.lower() not in str(err).lower():
            raise AssertionError(f"seat {seat} {action} was refused with {err!r}, expected it to mention {words!r}")
        return err

    def tick(self):
        """One server tick (the server ticks about 4 times a second)."""
        self.game.tick(self.room, CLOCK.now)
        return self

    def wait(self, seconds, step=0.5):
        """Let `seconds` of game time pass: clocks run out, everyone-phases end, bots (if any) move."""
        end = CLOCK.now + seconds
        while CLOCK.now < end and not self.over:
            CLOCK.now += step
            self.tick()
        return self

    def until(self, check, seconds=600, step=0.5):
        """Wait until check(table) is true (or fail after `seconds` of game time)."""
        end = CLOCK.now + seconds
        while not check(self):
            if CLOCK.now >= end or self.over and not check(self):
                raise AssertionError(f"waited {seconds} s of game time and it didn't happen (phase {self.s.get('phase')!r})")
            CLOCK.now += step
            self.tick()
        return self

    def skip(self):
        """The leader's Skip button."""
        err = self.game.skip(self.room, self.s)
        if err:
            raise AssertionError(f"Skip was refused: {err}")
        return self

    def leave(self, seat, seconds_ago=60):
        """That player dropped out `seconds_ago` (past the 20 s grace, so everyone-phases stop waiting for them)."""
        p = self.room.players[self.s["seats"][seat]]
        p["sids"] = set()
        p["bot"] = False
        p["left_at"] = CLOCK.now - seconds_ago
        return self

    def problems(self):
        """Bot moves the rules refused (kit games note them in s["kit_problems"])."""
        return list(self.s.get("kit_problems", []))


# ---- Who-sees-what audit (used by gamekit.py sim) -------------------------------------------------------------
def leaks(table, min_len=6):
    """Text from one seat's hidden state (or from its answer in an everyone-phase) that turns up in ANOTHER seat's
    view, other than through s["pub"] or a watcher's view (which everyone is meant to see) or that seat's own
    hidden state.
    Returns [(viewer seat, owner seat, text)]. Long-ish strings only (min_len), so a shared "2" isn't a leak."""
    s = table.s
    hidden = s.get("hidden") or []
    if not hidden or not s.get("started"):
        return []
    # What everyone may see: s["pub"], plus whatever a watcher (no seat) is sent. A text a watcher can see is
    # public by definition (an answer choice, a seat's colour), so only seat-to-seat leaks are left.
    # Only text VALUES are compared (never JSON keys), and colours like "#8e4ec6" don't count as secrets.
    public = set(_strings(s.get("pub", {}))) | set(_strings(table.view(None)))
    secrets = []
    for owner, h in enumerate(hidden):
        for text in _strings(h):
            secrets.append((owner, text))
    if s.get("everyone"):
        for owner, ans in (s.get("answers") or {}).items():
            for text in _strings(ans):
                secrets.append((int(owner), text))
    secrets = {(o, t) for o, t in secrets
               if len(t) >= min_len and t not in public and not re.fullmatch(r"#[0-9a-fA-F]{3,8}", t)}
    found = []
    if not secrets:
        return found
    for viewer in range(len(s["seats"])):
        seen = set(_strings(table.view(viewer)))
        own = set(_strings(hidden[viewer])) if viewer < len(hidden) else set()
        own |= set(_strings((s.get("answers") or {}).get(str(viewer))))   # your own answer is yours to see
        for owner, text in sorted(secrets):
            if owner != viewer and text in seen and text not in own:
                found.append((viewer, owner, text))
    return found


def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from _strings(v)
    elif isinstance(value, (list, tuple)):
        for v in value:
            yield from _strings(v)
