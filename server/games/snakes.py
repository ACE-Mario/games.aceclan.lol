"""Snakes & Ladders rules for live rooms.

The traditional race game on a 10 x 10 board. The server rolls the dice, so nobody can pick
their own number. Squares are numbered 1-100; 0 means a counter hasn't entered the board yet.

Boards: the classic one, two other hand-made ones, or a new random board every game (checked
by a quick simulation so it's never a five-minute or a two-hour game).
Dice: one die (the classic game), or "Roll two, pick one": you see where each die would take
you (up a ladder? onto a snake?) and choose. Bots pick the better square.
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
        "six": [("again", "Roll a 6, roll again"), ("no", "No extra turns")],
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
            "stats": [{"rolls": 0, "sixes": 0, "climbs": 0, "bites": 0, "up": 0, "down": 0, "best_climb": 0,
                       "worst_bite": 0, "lead": 0} for _ in range(n)],
        })
        self._log(s, f"Game started on {BOARD_NAMES.get(pick, 'the Classic')} board. {self.seat_name(room, s, 0)} rolls first.", "go")

    def _next(self, room, s):
        s["turn"] = (s["turn"] + 1) % len(s["seats"])
        s["phase"], s["dice"] = "roll", None

    def outcome(self, s, start, die):
        """Where a roll of `die` from `start` ends: (land, end, via, note)."""
        target = start + die
        note = ""
        if target > 100:
            mode = s["options"]["finish"]
            if mode == "bounce":
                target = 200 - target
                note = f" and bounced back to {target}"
            elif mode == "exact":
                target = start
                note = f", needs exactly {100 - start}"
            else:
                target = 100
        if target in s["ladders"]:
            return target, s["ladders"][target], "ladder", note
        if target in s["snakes"]:
            return target, s["snakes"][target], "snake", note
        return target, target, None, note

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
        target, end, via, note = self.outcome(s, start, die)
        st = s["stats"][seat]
        st["rolls"] += 1
        st["sixes"] += die == 6
        if via == "ladder":
            st["climbs"] += 1
            st["up"] += end - target
            st["best_climb"] = max(st["best_climb"], end - target)
        elif via == "snake":
            st["bites"] += 1
            st["down"] += target - end
            st["worst_bite"] = max(st["worst_bite"], target - end)
        s["pos"][seat] = end
        s["rolls"] += 1
        s["dice"] = None
        s["phase"] = "roll"
        s["last"] = {"seat": seat, "die": die, "pair": pair, "from": start, "land": target, "to": end, "via": via, "n": s["rolls"]}
        if pair and pair[0] != pair[1]:
            text = f"{name} rolled {pair[0]} and {pair[1]}, picked the {die}" + (note or f" to {target}")
        else:
            text = f"{name} rolled " + (f"double {die}s" if pair else f"a {die}") + (note or f" to {target}")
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
        best = max(s["pos"])
        for i, p in enumerate(s["pos"]):
            if p == best and best > 0:
                s["stats"][i]["lead"] += 1
        if end == 100:
            self.finish(s, seat, f"{name} reached 100 and wins!")
            return None
        if die == 6 and s["options"]["six"] == "again":
            self._log(s, f"{name} rolled a 6 and goes again.", "go")
        else:
            self._next(room, s)
        return None

    def _score(self, s, seat, die):
        """How good a die is for a bot: the square it ends on (ladders up, snakes down)."""
        _, end, via, _ = self.outcome(s, s["pos"][seat], die)
        return end + (1000 if end == 100 else 0) + (3 if die == 6 and s["options"]["six"] == "again" else 0)

    def bot_move(self, room, s, seat):
        if s.get("phase") == "pick" and s.get("dice"):
            a, b = s["dice"]
            i = 0 if self._score(s, seat, a) >= self._score(s, seat, b) else 1
            return self.play(room, s, seat, "pick", {"die": i})
        return self.play(room, s, seat, "roll", {})

    def skip(self, room, s):
        self._next(room, s)
        self._log(s, f"It's {self.seat_name(room, s, s['turn'])}'s turn.")
        return None

    def game_view(self, room, s, seat):
        board = BOARDS["classic"]
        ladders = s.get("ladders") or board["ladders"]
        snakes = s.get("snakes") or board["snakes"]
        out = {"ladders": ladders, "snakes": snakes, "pos": s.get("pos", []), "turn": s.get("turn"),
               "last": s.get("last"), "phase": s.get("phase"), "dice": s.get("dice"), "stats": s.get("stats"),
               "boardName": BOARD_NAMES.get(s["options"].get("board"), "Classic"), "boardId": s.get("board_id", 0)}
        if s.get("phase") == "pick" and s.get("dice") and isinstance(s.get("turn"), int):
            out["options_for"] = [dict(zip(("land", "to", "via"), self.outcome(s, s["pos"][s["turn"]], d)[:3]), die=d)
                                  for d in s["dice"]]
        return out
