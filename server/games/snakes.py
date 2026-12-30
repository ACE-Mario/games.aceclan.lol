"""Snakes & Ladders rules for live rooms.

The traditional race game on a 10 x 10 board. The server rolls the dice, so nobody can pick
their own number. Squares are numbered 1-100; 0 means a counter hasn't entered the board yet.

Boards: the classic one, two other hand-made ones, or a new random board every game (checked
by a quick simulation so it's never a five-minute or a two-hour game).
Dice: one die (the classic game), or "Roll two, pick one": you see where each die would take
you (up a ladder? onto a snake?) and choose.

Dec 29 deep pass:
- turn_values(): the exact expected number of turns left from every square (a small Markov chain solved by
  value iteration). Bots pick the die that leaves the fewest turns (not just the highest square, so they skip
  the square under a snake's head), the pick buttons show "about N turns left", and the page uses the same
  table to play out the rest of the game thousands of times for its live chance-to-win (snakes/odds.js).
- New rules: "Land on someone" (share the square, or swap places: they go back to where you came from) and
  "three 6s in a row cancels the turn" (you go back to where the turn started, the Indian house rule).
- s["history"]: everyone's square after every move, for the end-of-game story chart.
"""
import random

from .base import SeatedGame

# Our own boards: ladder foot -> top, snake head -> tail.
BOARDS = {
    "classic": {
        "name": "Classic",
        "ladders": {4: 25, 13: 46, 33: 49, 42: 63, 50: 69, 62: 81, 74: 92},
        "snakes": {27: 5, 40: 3, 43: 18, 54: 31, 66: 45, 76: 58, 89: 53, 99: 41},
    },
    "long": {
        "name": "The Long Way Round",
        "ladders": {3: 21, 11: 30, 36: 55, 47: 68, 71: 90},
        "snakes": {17: 7, 32: 10, 45: 24, 52: 29, 63: 41, 69: 48, 78: 56, 84: 62, 87: 66, 93: 72, 98: 79},
    },
    "quick": {
        "name": "Ladder Land",
        "ladders": {2: 23, 8: 34, 20: 41, 28: 57, 37: 64, 51: 73, 61: 82, 70: 91, 79: 95},
        "snakes": {31: 12, 49: 27, 67: 46, 86: 63, 97: 78},
    },
}
BOARD_NAMES = {"classic": "Classic", "long": "The Long Way Round", "quick": "Ladder Land", "random": "Random"}


def row_of(n):
    return (n - 1) // 10


def simulate(ladders, snakes, games=300, rng=random):
    """Average number of rolls one player needs to reach 100 (bounce-back finish)."""
    total = 0
    for _ in range(games):
        pos, rolls = 0, 0
        while pos != 100 and rolls < 1000:
            rolls += 1
            t = pos + rng.randint(1, 6)
            if t > 100:
                t = 200 - t
            pos = ladders.get(t, snakes.get(t, t))
        total += rolls
    return total / games


def step(ladders, snakes, finish, start, die):
    """Where a roll of `die` from `start` ends: (land, end, via, note). The one copy of the movement rules;
    the page's odds.js mirrors it (tools check that they agree: cards-and-boards/snakes/tools/check.py)."""
    target = start + die
    note = ""
    if target > 100:
        if finish == "bounce":
            target = 200 - target
            note = f" and bounced back to {target}"
        elif finish == "exact":
            target = start
            note = f", needs exactly {100 - start}"
        else:
            target = 100
    if target in ladders:
        return target, ladders[target], "ladder", note
    if target in snakes:
        return target, snakes[target], "snake", note
    return target, target, None, note


_VALUES = {}      # board + rules -> turn_values() result, so a rematch on the same board costs nothing


def turn_values(ladders, snakes, finish="bounce", six="again", pick=False):
    """Expected number of turns left to reach 100 from every square (index 0 = off the board, 100 = done).

    A turn ends when you roll anything but an extra-roll 6, so with "Roll a 6, roll again" a 6 costs no turn.
    With "Roll two dice, pick one" the player takes whichever die leaves fewer turns (that is also what the
    bots do), doubles just move. Solved by value iteration (Gauss-Seidel, top square down); it converges in a
    few hundred sweeps even with "exact roll, or stay put", where squares 95-99 loop on themselves.
    The three-6s rule is left out of the table (a cancelled turn is a 1 in 216 event); the page's
    simulation does play it."""
    ladders = {int(k): int(v) for k, v in ladders.items()}
    snakes = {int(k): int(v) for k, v in snakes.items()}
    key = (tuple(sorted(ladders.items())), tuple(sorted(snakes.items())), finish, six, bool(pick))
    if key in _VALUES:
        return _VALUES[key]
    again = six in ("again", "three")
    ends = [[step(ladders, snakes, finish, p, d)[1] for d in range(1, 7)] for p in range(100)]
    V = [(100 - p) / 3.5 for p in range(100)] + [0.0]        # a rough start; any start converges
    for _ in range(3000):
        delta = 0.0
        for p in range(99, -1, -1):
            # the cost of each die: 1 turn to finish, else (0 for an extra-roll 6, 1 otherwise) + what's left
            cost = [1.0 if e == 100 else (0.0 if again and d == 5 else 1.0) + V[e] for d, e in enumerate(ends[p])]
            if pick:
                tot = sum(cost[a] if a == b else min(cost[a], cost[b]) for a in range(6) for b in range(6)) / 36
            else:
                tot = sum(cost) / 6
            delta = max(delta, abs(tot - V[p]))
            V[p] = tot
        if delta < 1e-9:
            break
    out = [round(v, 4) for v in V]
    if len(_VALUES) > 64:
        _VALUES.clear()
    _VALUES[key] = out
    return out


def centre(n):
    """Square n -> its centre in board units (0-100), the same sums the page uses to draw it."""
    row, col = (n - 1) // 10, (n - 1) % 10
    c = 9 - col if row % 2 else col
    return c * 10 + 5, 100 - (row * 10 + 5)


def seg_dist(a, b, c, d):
    """Shortest distance between segments ab and cd (0 if they cross)."""
    def cross(o, p, q):
        return (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])

    def pt(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = dx * dx + dy * dy
        t = 0 if not L else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
        return ((a[0] + t * dx - p[0]) ** 2 + (a[1] + t * dy - p[1]) ** 2) ** .5
    if (cross(a, b, c) > 0) != (cross(a, b, d) > 0) and (cross(c, d, a) > 0) != (cross(c, d, b) > 0):
        return 0
    return min(pt(a, c, d), pt(b, c, d), pt(c, a, b), pt(d, a, b))


def tidy(ladders, snakes, a, b, is_snake):
    """Would a new ladder/snake from a to b keep the board readable? Snakes are wiggly, so they
    want more room; nothing may lean more than 4 columns sideways."""
    p, q = centre(a), centre(b)
    if abs(p[0] - q[0]) > 40:
        return False
    for x, y in ladders.items():
        if seg_dist(p, q, centre(x), centre(y)) < (5 if is_snake else 6):
            return False
    for x, y in snakes.items():
        if seg_dist(p, q, centre(x), centre(y)) < (11 if is_snake else 5):
            return False
    return True


def random_board(rng=random):
    """A fair, readable random board: 6-8 ladders and 7-9 snakes, no square used twice, nothing
    on 1 or 100, no ladder ending on a snake (or the other way round), and a game length close
    to the classic board's (or a bit quicker)."""
    for _ in range(1500):
        used = {1, 100}
        ladders, snakes = {}, {}

        def free(n):
            return 2 <= n <= 99 and n not in used

        ok = True
        for _ in range(rng.randint(6, 8)):
            for _ in range(60):
                a = rng.randint(2, 80)
                b = a + rng.randint(12, 38)
                if free(a) and free(b) and b <= 99 and row_of(b) > row_of(a) and tidy(ladders, snakes, a, b, False):
                    ladders[a] = b
                    used |= {a, b}
                    break
            else:
                ok = False
        for _ in range(rng.randint(7, 9)):
            for _ in range(60):
                h = rng.randint(22, 99)
                t = h - rng.randint(12, 45)
                if free(h) and free(t) and t >= 2 and row_of(h) > row_of(t) and tidy(ladders, snakes, h, t, True):
                    snakes[h] = t
                    used |= {h, t}
                    break
            else:
                ok = False
        if not ok or not any(h >= 90 for h in snakes):
            continue                                            # a tense finish needs a snake near the top
        avg = simulate(ladders, snakes, 200, rng)
        if 30 <= avg <= 60:
            return ladders, snakes
    b = BOARDS["classic"]
    return dict(b["ladders"]), dict(b["snakes"])


class Snakes(SeatedGame):
    id = "snakes"
    name = "Snakes & Ladders"
    min_players = 2
    max_players = 6
    bots = True
    stand_in = True       # the house plays an away player's turn ("away" option, base.py)
    lobby_text = "Take a seat (2 to 6 players), then the leader starts the game."
    options = {
        "board": [("classic", "Classic board"), ("random", "A new random board"), ("quick", "Ladder Land (quick)"),
                  ("long", "The Long Way Round (long)")],
        "dice": [("one", "One die"), ("pick", "Roll two dice, pick one")],
        "finish": [("bounce", "Exact roll, bounce back"), ("exact", "Exact roll, or stay put"),
                   ("any", "Any roll reaches 100")],
        "six": [("again", "Roll a 6, roll again"), ("three", "Roll a 6, roll again (three 6s cancels the turn)"),
                ("no", "No extra turns")],
        "bump": [("share", "Land on someone: share the square"), ("swap", "Land on someone: swap places")],
    }

    def begin(self, room, s):
        n = len(s["seats"])
        pick = s["options"].get("board", "classic")
        if pick == "random":
            ladders, snakes = random_board()
        else:
            b = BOARDS.get(pick, BOARDS["classic"])
            ladders, snakes = dict(b["ladders"]), dict(b["snakes"])
        s.update({
            "pos": [0] * n, "turn": 0, "last": None, "rolls": 0, "phase": "roll", "dice": None,
            "ladders": ladders, "snakes": snakes, "board_id": random.randrange(1 << 30),
            "run": 0, "turn_from": 0,                     # 6s rolled so far this turn, and where the turn began
            "history": [[0] + [0] * n],                   # [whose turn next, square of each seat...] after each move
            "stats": [{"rolls": 0, "sixes": 0, "climbs": 0, "bites": 0, "up": 0, "down": 0, "best_climb": 0,
                       "worst_bite": 0, "lead": 0, "swaps": 0, "swapped": 0, "cancels": 0} for _ in range(n)],
        })
        self._values(s)
        self._log(s, f"Game started on {BOARD_NAMES.get(pick, 'the Classic')} board. {self.seat_name(room, s, 0)} rolls first.", "go")

    def _values(self, s):
        """The expected-turns-left table for this board and these rules (see turn_values)."""
        o = s["options"]
        if not s.get("values"):
            s["values"] = turn_values(s["ladders"], s["snakes"], o.get("finish", "bounce"), o.get("six", "again"),
                                      o.get("dice") == "pick")
        return s["values"]

    def _next(self, room, s):
        s["turn"] = (s["turn"] + 1) % len(s["seats"])
        s["phase"], s["dice"] = "roll", None
        s["run"], s["turn_from"] = 0, s["pos"][s["turn"]]

    def outcome(self, s, start, die):
        """Where a roll of `die` from `start` ends: (land, end, via, note)."""
        return step(s["ladders"], s["snakes"], s["options"]["finish"], start, die)

    def die_cost(self, s, seat, die):
        """Expected turns left if `seat` moves by `die` now: 1 to finish, otherwise the turn it costs (none for
        an extra-roll 6) + the table value of the square it ends on. Lower is better."""
        V = self._values(s)
        if die == 6 and s["options"].get("six") == "three" and s.get("run", 0) >= 2:
            return 1.0 + V[s.get("turn_from", 0)]          # a third 6 cancels the turn: back to where it began
        _, end, _, _ = self.outcome(s, s["pos"][seat], die)
        if end == 100:
            return 1.0
        free = die == 6 and s["options"].get("six") in ("again", "three")
        return (0.0 if free else 1.0) + V[end]

    def play(self, room, s, seat, action, data):
        if seat != s["turn"]:
            return f"It's {self.seat_name(room, s, s['turn'])}'s turn."
        if action == "roll":
            if s.get("phase") == "pick":
                return "Pick one of your two dice."
            if s["options"].get("dice") == "pick":
                a, b = random.randint(1, 6), random.randint(1, 6)
                if a == b:                                   # nothing to choose
                    return self._move(room, s, seat, a, [a, b])
                s["dice"] = [a, b]
                s["phase"] = "pick"
                return None
            return self._move(room, s, seat, random.randint(1, 6), None)
        if action == "pick":
            if s.get("phase") != "pick" or not s.get("dice"):
                return "Roll first."
            try:
                i = int(data.get("die"))
            except (TypeError, ValueError):
                return "Pick one of the two dice."
            if i not in (0, 1):
                return "Pick one of the two dice."
            return self._move(room, s, seat, s["dice"][i], s["dice"])
        return "Unknown action."

    def _move(self, room, s, seat, die, pair):
        name = self.seat_name(room, s, seat)
        start = s["pos"][seat]
        st = s["stats"][seat]
        st["rolls"] += 1
        st["sixes"] += die == 6
        s["rolls"] += 1
        s["dice"] = None
        s["phase"] = "roll"
        rolled = (f"{name} rolled {pair[0]} and {pair[1]}, picked the {die}" if pair and pair[0] != pair[1]
                  else f"{name} rolled " + (f"double {die}s" if pair else f"a {die}"))

        # Three 6s in a row (house rule): the turn is cancelled and the counter goes back to where it began.
        if die == 6 and s["options"].get("six") == "three" and s.get("run", 0) >= 2:
            back = s.get("turn_from", start)
            st["cancels"] += 1
            s["pos"][seat] = back
            s["last"] = {"seat": seat, "die": die, "pair": pair, "from": start, "land": start, "to": back,
                         "via": "three", "n": s["rolls"]}
            self._log(s, f"{rolled}: three 6s in a row! The turn is cancelled, back to "
                         f"{back if back else 'the start'}.", "bad")
            self._next(room, s)
            self._remember(s)
            return None

        target, end, via, note = self.outcome(s, start, die)
        if via == "ladder":
            st["climbs"] += 1
            st["up"] += end - target
            st["best_climb"] = max(st["best_climb"], end - target)
        elif via == "snake":
            st["bites"] += 1
            st["down"] += target - end
            st["worst_bite"] = max(st["worst_bite"], target - end)
        s["pos"][seat] = end

        # Land on someone: with "swap places" they go back to the square you came from (off the board if you
        # came from the start). Never on 100 (the game is over) and not when you stayed put.
        bumped = []
        if s["options"].get("bump") == "swap" and 0 < end < 100 and end != start:
            for j, p in enumerate(s["pos"]):
                if j != seat and p == end:
                    s["pos"][j] = start
                    s["stats"][j]["swapped"] += 1
                    bumped.append(j)
            st["swaps"] += len(bumped)
        s["last"] = {"seat": seat, "die": die, "pair": pair, "from": start, "land": target, "to": end, "via": via,
                     "n": s["rolls"], "bumped": bumped}
        text = rolled + (note or f" to {target}")
        if via == "ladder":
            text += f" and climbed a ladder to {end}!"
            kind = "good"
        elif via == "snake":
            text += f" and slid down a snake to {end}."
            kind = "bad"
        else:
            text += "."
            kind = ""
        self._log(s, text, kind)
        if bumped:
            who = " and ".join(self.seat_name(room, s, j) for j in bumped)
            self._log(s, f"{name} swapped places with {who}, who goes back to {start if start else 'the start'}.", "go")
        best = max(s["pos"])
        for i, p in enumerate(s["pos"]):
            if p == best and best > 0:
                s["stats"][i]["lead"] += 1
        if end == 100:
            self._remember(s)
            self.finish(s, seat, f"{name} reached 100 and wins!")
            return None
        if die == 6 and s["options"]["six"] in ("again", "three"):
            s["run"] = s.get("run", 0) + 1
            self._log(s, f"{name} rolled a 6 and goes again.", "go")
        else:
            self._next(room, s)
        self._remember(s)
        return None

    @staticmethod
    def _remember(s):
        """Keep everyone's square after this move for the end-of-game chart (capped: a 6-player game on the
        long board with exact finishing can run to a few hundred moves)."""
        h = s.setdefault("history", [])
        if len(h) < 900:
            h.append([s["turn"]] + list(s["pos"]))

    def bot_move(self, room, s, seat):
        if s.get("phase") == "pick" and s.get("dice"):
            a, b = s["dice"]
            ca, cb = self.die_cost(s, seat, a), self.die_cost(s, seat, b)
            if abs(ca - cb) < 1e-9:                       # same either way: take the higher square
                i = 0 if self.outcome(s, s["pos"][seat], a)[1] >= self.outcome(s, s["pos"][seat], b)[1] else 1
            else:
                i = 0 if ca < cb else 1
            return self.play(room, s, seat, "pick", {"die": i})
        return self.play(room, s, seat, "roll", {})

    def skip(self, room, s):
        self._next(room, s)
        self._log(s, f"It's {self.seat_name(room, s, s['turn'])}'s turn.")
        self._remember(s)
        return None

    def game_view(self, room, s, seat):
        board = BOARDS["classic"]
        ladders = s.get("ladders") or board["ladders"]
        snakes = s.get("snakes") or board["snakes"]
        out = {"ladders": ladders, "snakes": snakes, "pos": s.get("pos", []), "turn": s.get("turn"),
               "last": s.get("last"), "phase": s.get("phase"), "dice": s.get("dice"), "stats": s.get("stats"),
               "boardName": BOARD_NAMES.get(s["options"].get("board"), "Classic"), "boardId": s.get("board_id", 0)}
        if s.get("started"):
            # For the page's chance-to-win (odds.js): the turns-left table, this turn's 6s and where it began,
            # and (once it's over) every move for the story chart.
            out.update({"values": self._values(s), "run": s.get("run", 0), "turnFrom": s.get("turn_from", 0)})
            if s.get("over"):
                out["history"] = s.get("history", [])
        if s.get("phase") == "pick" and s.get("dice") and isinstance(s.get("turn"), int):
            t = s["turn"]
            out["options_for"] = [dict(zip(("land", "to", "via"), self.outcome(s, s["pos"][t], d)[:3]), die=d,
                                       turns=round(self.die_cost(s, t, d), 1))
                                  for d in s["dice"]]
        return out
