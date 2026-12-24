"""ACE Spin & Solve rules for live rooms: a spin-the-wheel phrase puzzle game show.

Each round has a hidden phrase on the puzzle board and a category. On your turn you can:
    spin      the wheel lands on a cash wedge (then call a consonant: you bank the wedge for
              every time it appears), BANKRUPT (your round bank goes to 0 and your turn ends)
              or LOSE A TURN
    buy       a vowel for 250 from your round bank
    solve     type the whole phrase. Right: your round bank (at least 1,000) goes into your
              total and the round ends. Wrong: your turn ends.
A consonant that isn't in the puzzle, or one already called, ends your turn too.

Rounds can open with a toss-up: letters appear one by one and anyone can buzz in and solve it
for 1,000. Whoever wins the toss-up starts the round (otherwise starts go round the table).

Speed-up: when a round runs long (3 minutes by default), the host spins the wheel once and the round
finishes fast. The landed value plus 1,000 is paid for every consonant; vowels are free but pay nothing.
Players take turns calling one letter, and when it's on the board they get a few seconds to solve it.
No more spins, no buying vowels.

After the last round the player with the biggest total plays the bonus round: R S T L N E are
shown, they pick three more consonants and a vowel, then have a few seconds to solve it for the
prize in the golden envelope. Points only, never real money.

Puzzles: spin/puzzles.txt ("## Category | pack" headers, one phrase per line).
Phrases used recently are remembered in server/saved/spin_seen.json so the same puzzle doesn't
come round again until most of the bank has been played.
"""
import json
import os
import random
import re
import time

from .base import SeatedGame
from .paths import game_dir
from . import showbook

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PUZZLES = os.path.join(game_dir("spin"), "puzzles.txt")
SEEN = os.environ.get("ACE_SPIN_SEEN") or os.path.join(SITE, "server", "saved", "spin_seen.json")

VOWELS = set("AEIOU")
CONSONANTS = set("BCDFGHJKLMNPQRSTVWXYZ")
VOWEL_COST = 250
MIN_WIN = 1000
TOSSUP_PRIZE = 1000
BONUS_GIVEN = "RSTLNE"
BONUS_PRIZES = [10000, 15000, 20000, 25000, 30000, 50000]
COLS, ROWS = 14, 4

SPIN_SECONDS = 5.2        # how long the wheel spins on screen before it lands
LAND_PAUSE = 1.4          # a beat on the landed wedge before the turn carries on
TOSS_STEP = 1.15          # a toss-up letter appears this often
TOSS_TYPE = 15            # seconds to type a toss-up answer after buzzing
SOLVE_TYPE = 25           # seconds to type a solve
ROUND_END = 7             # the solved board stays up this long
BONUS_PICK = 40
BONUS_END = 9
SPEED_CALL = 10           # speed-up: seconds to call a letter
SPEED_SOLVE = 8           # speed-up: seconds to solve once your letter is up
SPEED_BONUS = 1000        # speed-up: added to the host's spin for each consonant

# The wheel, clockwise from the top. A number is a cash wedge.
WHEEL = [2500, 600, 400, 700, "BANKRUPT", 650, 500, 900, "LOSE", 550, 400, 800,
         600, "ACE", 450, 700, "BANKRUPT", 650, 500, 300, 850, 400, 750, 500]
ACE_VALUE = 1000

BOT_FREQ = "TNSHRDLCMWFGYPBVKJXQZ"


# ---- Puzzle bank ------------------------------------------------------------------------------
def layout(phrase):
    """Board rows for a phrase (greedy word wrap, COLS wide), or None if it doesn't fit."""
    rows, cur = [], ""
    for w in phrase.split():
        if len(w) > COLS:
            return None
        if not cur:
            cur = w
        elif len(cur) + 1 + len(w) <= COLS:
            cur += " " + w
        else:
            rows.append(cur)
            cur = w
    if cur:
        rows.append(cur)
    return rows if 0 < len(rows) <= ROWS else None


def load_bank():
    """[{"cat", "pack", "phrase"}] from spin/puzzles.txt; skips anything that won't fit."""
    out, cat, pack = [], None, "classic"
    try:
        with open(PUZZLES, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except OSError:
        return out
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") and not line.startswith("##"):
            continue
        if line.startswith("##"):
            head = [p.strip() for p in line[2:].split("|")]
            cat = head[0]
            pack = head[1] if len(head) > 1 and head[1] else "classic"
            continue
        phrase = re.sub(r"\s+", " ", line.upper())
        if not cat or not re.fullmatch(r"[A-Z][A-Z '&\-?!,.]*", phrase) or not layout(phrase):
            continue
        if sum(c.isalpha() for c in phrase) < 4:
            continue
        out.append({"cat": cat, "pack": pack, "phrase": phrase})
    return out


def norm(text):
    return re.sub(r"[^A-Z]", "", str(text or "").upper())


_WORDS = {"key": None, "words": []}


def _bank_words():
    """Every word in the puzzle bank, for bots' near-miss guesses."""
    try:
        key = os.path.getmtime(PUZZLES)
    except OSError:
        key = 0
    if _WORDS["key"] != key:
        _WORDS["words"] = sorted({w for p in load_bank() for w in re.findall(r"[A-Z']+", p["phrase"])})
        _WORDS["key"] = key
    return _WORDS["words"]


def near_miss(phrase, mask):
    """A bot's wrong guess that sounds like a real try: one word with letters still hidden swapped for a real word
    that fits what's showing (so "BUS _TOP" might come out as "BUS SHOP" from "_ _ _ _OP"), never the answer."""
    words = re.findall(r"[A-Z']+|[^A-Z']+", phrase)
    marks, k = [], 0
    for w in words:
        marks.append(mask[k:k + len(w)])
        k += len(w)
    bank = _bank_words()
    tries = [i for i, (w, m) in enumerate(zip(words, marks)) if "_" in m and re.fullmatch(r"[A-Z']+", w)]
    random.shuffle(tries)
    for i in tries:                                   # a real word that fits the letters showing
        w, m = words[i], marks[i]
        fits = [b for b in bank if len(b) == len(w) and b != w and all(mc == "_" or mc == bc for mc, bc in zip(m, b))]
        if fits:
            out = words[:]
            out[i] = random.choice(fits)
            return "".join(out)
    out = list(phrase)                                # else one hidden letter swapped for a likely-looking one
    spots = [j for j, (c, mc) in enumerate(zip(phrase, mask)) if c.isalpha() and mc == "_"] or \
            [j for j, c in enumerate(phrase) if c.isalpha()]
    j = random.choice(spots)
    out[j] = random.choice([c for c in ("AEIOU" if out[j] in "AEIOU" else "TNSHRDLCMPBG") if c != out[j]])
    return "".join(out)


def load_seen():
    try:
        with open(SEEN, encoding="utf-8") as f:
            data = json.load(f)
        return [str(x) for x in data] if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def save_seen(seen):
    try:
        os.makedirs(os.path.dirname(SEEN), exist_ok=True)
        tmp = SEEN + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(seen, f)
        os.replace(tmp, SEEN)
    except OSError as e:
        print(time.strftime("%H:%M:%S"), f"spin: seen list not saved: {e!r}", flush=True)


class Spin(SeatedGame):
    id = "spin"
    name = "ACE Spin & Solve"
    min_players = 1
    max_players = 6
    bots = True
    lobby_text = "Take a seat (1 to 6 players), then the leader starts the show."
    options = {
        "rounds": [("4", "4 rounds"), ("3", "3 rounds (quick)"), ("5", "5 rounds"), ("6", "6 rounds")],
        "mix": [("all", "Every category"), ("classic", "Everyday categories"), ("games", "Gaming & League")],
        "tossups": [("on", "Toss-ups on"), ("off", "No toss-ups")],
        "bonus": [("on", "Bonus round on"), ("off", "No bonus round")],
        "time": [("30", "30 seconds a move"), ("20", "20 seconds"), ("45", "45 seconds"), ("60", "60 seconds")],
        "speedup": [("180", "Speed-up after 3 minutes"), ("120", "Speed-up after 2 minutes"),
                    ("300", "Speed-up after 5 minutes"), ("off", "No speed-up")],
    }

    # ---- Puzzles ------------------------------------------------------------------------------
    def _draw(self, s, short=False):
        bank = load_bank()
        mix = s["options"]["mix"]
        pool = [p for p in bank if mix == "all" or p["pack"] == mix] or bank
        if short:                                        # toss-ups and the bonus: a quick read
            quick = [p for p in pool if len(layout(p["phrase"])) <= 2 and len(p["phrase"]) <= 22]
            pool = quick or pool
        seen = load_seen()
        taken = set(seen) | set(s["used"])
        fresh = [p for p in pool if p["phrase"] not in taken]
        if not fresh:                                    # played them all: forget the oldest half
            seen = seen[len(seen) // 2:]
            fresh = [p for p in pool if p["phrase"] not in set(seen) | set(s["used"])] or pool
        pick = random.choice(fresh)
        s["used"].append(pick["phrase"])
        seen.append(pick["phrase"])
        cap = max(20, int(len(bank) * 0.8))
        save_seen(seen[-cap:])
        return dict(pick)

    @staticmethod
    def _letters(phrase):
        return {c for c in phrase if c.isalpha()}

    def _hidden(self, s):
        p = s["puzzle"]
        return self._letters(p["phrase"]) - set(s["shown"])

    def _mask(self, phrase, shown):
        return "".join(c if not c.isalpha() or c in shown else "_" for c in phrase)

    # ---- Setup --------------------------------------------------------------------------------
    def begin(self, room, s):
        if not load_bank():
            return "No puzzles found. Check spin/puzzles.txt."
        n = len(s["seats"])
        s.update({
            "rounds": int(s["options"]["rounds"]), "round": 0, "limit": int(s["options"]["time"]),
            "total": [0] * n, "bank": [0] * n, "turn": 0, "starter": -1, "phase": None,
            "puzzle": None, "shown": [], "called": [], "until": None, "spin": None, "spinN": 0,
            "wedge": None, "used": [], "toss": None, "solve": None, "lastCall": None, "callN": 0,
            "roundWin": None, "bonus": None, "flash": None, "speed": None, "round_at": None, "phase_len": None,
        })
        self._log(s, "Welcome to ACE Spin & Solve! Spin the wheel, call letters and solve the puzzle.", "go")
        self._start_round(room, s)
        return None

    def _start_round(self, room, s):
        s["round"] += 1
        s["bank"] = [0] * len(s["seats"])
        s["roundWin"] = None
        s["called"] = []
        s["shown"] = []
        s["spin"] = None
        s["wedge"] = None
        s["lastCall"] = None
        s["solve"] = None
        s["speed"] = None
        s["round_at"] = None
        if s["options"]["tossups"] == "on":
            puzzle = self._draw(s, short=True)
            hidden = [i for i, c in enumerate(puzzle["phrase"]) if c.isalpha()]
            random.shuffle(hidden)
            s["toss"] = {"puzzle": puzzle, "order": hidden, "open": [], "out": [], "buzz": None,
                         "next": time.time() + 2.2, "winner": None, "botAt": random.uniform(0.45, 0.8)}
            s["phase"] = "toss"
            s["until"] = None
            s["puzzle"] = None
            self._log(s, f"Round {s['round']} of {s['rounds']}. Toss-up first: buzz in when you know it!", "go")
            return
        self._begin_main(room, s, None)

    def _begin_main(self, room, s, starter):
        s["toss"] = None
        if starter is None:
            s["starter"] = (s["starter"] + 1) % len(s["seats"])
            starter = s["starter"]
        s["turn"] = starter
        s["puzzle"] = self._draw(s)
        s["shown"] = []
        s["called"] = []
        s["round_at"] = time.time()
        self._log(s, f"Round {s['round']}: the category is {self._cat(s['puzzle'])} "
                     f"{self.seat_name(room, s, starter)} goes first.", "go")
        self._to_turn(s)

    def _to_turn(self, s, extra=0.0):
        s["phase"] = "turn"
        s["solve"] = None
        s["until"] = time.time() + s["limit"] + extra

    def _next_turn(self, room, s, extra=0.0):
        s["turn"] = (s["turn"] + 1) % len(s["seats"])
        self._to_turn(s, extra)

    # ---- Main game moves ----------------------------------------------------------------------
    def _can_spin(self, s):
        """No spinning once every consonant in the puzzle is up (or every consonant is called)."""
        return bool(self._hidden(s) & CONSONANTS) and bool(CONSONANTS - set(s["called"]))

    def _spin(self, room, s, seat, power):
        if not self._can_spin(s):
            return "There are no more consonants. Buy a vowel or solve."
        try:                                             # a menu or an odd page can send anything here
            power = float(power or 0.6)
        except (TypeError, ValueError):
            power = 0.6
        if power != power:                               # NaN
            power = 0.6
        idx = random.randrange(len(WHEEL))
        s["spinN"] += 1
        s["spin"] = {"n": s["spinN"], "wedge": idx, "offset": round(random.uniform(0.12, 0.88), 3),
                     "power": max(0.2, min(1.0, power)), "seat": seat,
                     "at": time.time()}
        s["phase"] = "spinning"
        s["until"] = time.time() + SPIN_SECONDS
        return None

    def _landed(self, room, s):
        seat = s["turn"]
        name = self.seat_name(room, s, seat)
        w = WHEEL[s["spin"]["wedge"]]
        if w == "BANKRUPT":
            lost = s["bank"][seat]
            s["bank"][seat] = 0
            s["flash"] = {"kind": "bankrupt", "seat": seat, "n": s["spinN"]}
            self._log(s, f"{name} hit BANKRUPT" + (f" and lost {lost:,}!" if lost else "!"), "bad")
            self._next_turn(room, s, LAND_PAUSE)
            return
        if w == "LOSE":
            s["flash"] = {"kind": "lose", "seat": seat, "n": s["spinN"]}
            self._log(s, f"{name} landed on LOSE A TURN.", "bad")
            self._next_turn(room, s, LAND_PAUSE)
            return
        s["wedge"] = ACE_VALUE if w == "ACE" else w
        s["phase"] = "call"
        s["until"] = time.time() + s["limit"]
        self._log(s, f"{name} spun {s['wedge']:,}" + (" on the ACE wedge" if w == "ACE" else "") + ". Call a consonant!")

    def _reveal(self, s, letter):
        s["called"].append(letter)
        n = s["puzzle"]["phrase"].count(letter)
        if n:
            s["shown"].append(letter)
        s["callN"] += 1
        s["lastCall"] = {"letter": letter, "count": n, "n": s["callN"], "seat": s["turn"]}
        return n

    def _call(self, room, s, seat, letter):
        name = self.seat_name(room, s, seat)
        if letter in s["called"]:
            self._log(s, f"{letter} has already been called. Turn over for {name}.", "bad")
            s["lastCall"] = {"letter": letter, "count": 0, "n": s["callN"] + 1, "seat": seat, "again": True}
            s["callN"] += 1
            self._next_turn(room, s)
            return
        n = self._reveal(s, letter)
        if not n:
            self._log(s, f"No {letter}. Turn over for {name}.", "bad")
            self._next_turn(room, s, 1.0)
            return
        won = s["wedge"] * n
        s["bank"][seat] += won
        self._log(s, f"{n} {letter}{'s' if n > 1 else ''}! {name} banks {won:,}.", "good")
        self._after_letters(room, s, seat, n)

    def _buy(self, room, s, seat, letter):
        name = self.seat_name(room, s, seat)
        s["bank"][seat] -= VOWEL_COST
        if letter in s["called"]:
            self._log(s, f"{name} bought {letter} again. Turn over.", "bad")
            self._next_turn(room, s)
            return
        n = self._reveal(s, letter)
        if not n:
            self._log(s, f"{name} bought {self._an(letter)}. There's no {letter}. Turn over.", "bad")
            self._next_turn(room, s, 1.0)
            return
        self._log(s, f"{name} bought {self._an(letter)}: " + (f"there's {n}." if n == 1 else f"there are {n}!"), "good")
        self._after_letters(room, s, seat, n)

    @staticmethod
    def _an(letter):
        return ("a " if letter == "U" else "an ") + letter

    @staticmethod
    def _cat(puzzle):
        c = puzzle["cat"]
        return c if c[-1] in "?!." else c + "."

    def _after_letters(self, room, s, seat, n):
        if not self._hidden(s):                     # the last letter went up: that solves it
            self._win_round(room, s, seat, 0.7 * n)
            return
        self._to_turn(s, 0.7 * n + 0.6)

    def _solve(self, room, s, seat, guess):
        name = self.seat_name(room, s, seat)
        if norm(guess) == norm(s["puzzle"]["phrase"]):
            self._win_round(room, s, seat, 0)
            return
        shown = str(guess or "").strip()[:60]
        self._log(s, f"{name} tried “{shown}”. That's not it." if shown else f"{name} didn't solve it.", "bad")
        s["flash"] = {"kind": "wrong", "seat": seat, "n": s["callN"] + s["spinN"] + len(s["log"])}
        self._next_turn(room, s)

    def _win_round(self, room, s, seat, delay):
        name = self.seat_name(room, s, seat)
        won = max(MIN_WIN, s["bank"][seat])
        s["total"][seat] += won
        s["shown"] = sorted(self._letters(s["puzzle"]["phrase"]))
        s["roundWin"] = {"seat": seat, "won": won}
        s["phase"] = "roundend"
        s["until"] = time.time() + ROUND_END + delay
        self._log(s, f"{name} solved it: {s['puzzle']['phrase']}! +{won:,} (total {s['total'][seat]:,}).", "win")

    def _end_round(self, room, s):
        if s["round"] < s["rounds"]:
            self._start_round(room, s)
            return
        if s["options"]["bonus"] == "on" and max(s["total"]) > 0:
            self._start_bonus(room, s)
            return
        self._finish_show(room, s)

    # ---- Speed-up -----------------------------------------------------------------------------
    def _speed_due(self, s, now):
        """A long main round switches to the speed-up at the start of the next turn."""
        after = s["options"].get("speedup", "180")
        if after == "off" or s.get("speed") or not s.get("round_at") or not s.get("puzzle"):
            return False
        return now - s["round_at"] >= int(after) and bool(self._hidden(s))

    def _speed_left(self, s):
        """Seconds until the speed-up (None when it's off or already on)."""
        after = s["options"].get("speedup", "180")
        if after == "off" or s.get("speed") or not s.get("round_at") or s.get("phase") == "toss":
            return None
        return max(0.0, round(s["round_at"] + int(after) - time.time(), 1))

    def _start_speed(self, room, s):
        """The host spins once: a cash wedge, and that plus 1,000 pays for every consonant from now on."""
        cash = [i for i, w in enumerate(WHEEL) if isinstance(w, int)]
        idx = random.choice(cash)
        s["spinN"] += 1
        s["spin"] = {"n": s["spinN"], "wedge": idx, "offset": round(random.uniform(0.2, 0.8), 3),
                     "power": 0.8, "seat": None, "at": time.time()}
        s["speed"] = {"value": WHEEL[idx] + SPEED_BONUS}
        s["wedge"] = None
        s["phase"] = "speedspin"
        s["until"] = time.time() + SPIN_SECONDS
        s["phase_len"] = None
        self._log(s, "Time's nearly up: it's the SPEED-UP! The host spins the wheel one last time.", "go")

    def _speed_turn(self, s, extra=0.0):
        s["phase"] = "speedcall"
        s["phase_len"] = SPEED_CALL + extra
        s["until"] = time.time() + SPEED_CALL + extra

    def _speed_next(self, room, s, extra=0.0):
        s["turn"] = (s["turn"] + 1) % len(s["seats"])
        self._speed_turn(s, extra)

    def _speed_call(self, room, s, seat, letter):
        if not letter.isalpha() or len(letter) != 1:
            return "Pick a letter."
        if letter in s["called"]:
            return f"{letter} has already been called."
        name = self.seat_name(room, s, seat)
        n = self._reveal(s, letter)
        if not n:
            self._log(s, f"No {letter}. On to the next player.", "bad")
            self._speed_next(room, s, 1.0)
            return None
        if letter in CONSONANTS:
            won = s["speed"]["value"] * n
            s["bank"][seat] += won
            self._log(s, f"{n} {letter}{'s' if n > 1 else ''}! {name} banks {won:,}. Solve it!", "good")
        else:
            self._log(s, f"{n} {letter}{'s' if n > 1 else ''} (vowels pay nothing). Solve it, {name}!", "good")
        if not self._hidden(s):
            self._win_round(room, s, seat, 0.7 * n)
            return None
        s["phase"] = "speedsolve"
        s["phase_len"] = SPEED_SOLVE + 0.7 * n
        s["until"] = time.time() + SPEED_SOLVE + 0.7 * n
        return None

    def _speed_solve(self, room, s, seat, guess):
        if norm(guess) == norm(s["puzzle"]["phrase"]):
            self._win_round(room, s, seat, 0)
            return
        shown = str(guess or "").strip()[:60]
        name = self.seat_name(room, s, seat)
        self._log(s, f"{name} tried “{shown}”. That's not it." if shown else f"{name} passes.", "bad")
        if shown:
            s["flash"] = {"kind": "wrong", "seat": seat, "n": s["callN"] + s["spinN"] + len(s["log"])}
        self._speed_next(room, s)

    # ---- Toss-ups -----------------------------------------------------------------------------
    def _toss_mask(self, t):
        ph = t["puzzle"]["phrase"]
        open_ = set(t["open"])
        return "".join(c if not c.isalpha() or i in open_ else "_" for i, c in enumerate(ph))

    def _toss_tick(self, room, s, now):
        t = s["toss"]
        if t["buzz"] is not None:
            if now >= t["buzzUntil"]:
                self._toss_wrong(room, s, t["buzz"], None)
                return True
            return False
        if now < t["next"]:
            return False
        if t["winner"] is not None:                 # the solved toss-up has been shown long enough
            self._begin_main(room, s, t["winner"] if t["winner"] >= 0 else None)
            return True
        left = [i for i in t["order"] if i not in t["open"]]
        if len(left) <= 1 or len(t["out"]) >= len(s["seats"]):
            t["open"] = list(t["order"])
            t["winner"] = -1
            self._log(s, f"Nobody got the toss-up: {t['puzzle']['phrase']}.", "bad")
            t["next"] = now + 3.5
            t["done"] = True
            return True
        t["open"].append(left[0])
        t["next"] = now + TOSS_STEP
        return True

    def _toss_buzz(self, room, s, seat):
        t = s["toss"]
        if t.get("done"):
            return "The toss-up is over."
        if t["buzz"] is not None:
            return f"{self.seat_name(room, s, t['buzz'])} buzzed first."
        if seat in t["out"]:
            return "You've had your go at this toss-up."
        t["buzz"] = seat
        t["buzzUntil"] = time.time() + TOSS_TYPE
        self._log(s, f"{self.seat_name(room, s, seat)} buzzed in!")
        return None

    def _toss_wrong(self, room, s, seat, guess):
        t = s["toss"]
        t["out"].append(seat)
        t["buzz"] = None
        t["next"] = time.time() + 1.0
        shown = str(guess or "").strip()[:60]
        name = self.seat_name(room, s, seat)
        self._log(s, f"{name} said “{shown}”. Wrong!" if shown else f"{name} ran out of time.", "bad")
        s["flash"] = {"kind": "wrong", "seat": seat, "n": len(s["log"]) + 1000}

    def _toss_solve(self, room, s, seat, guess):
        t = s["toss"]
        if t["buzz"] != seat:
            return "Buzz in first."
        if norm(guess) != norm(t["puzzle"]["phrase"]):
            self._toss_wrong(room, s, seat, guess)
            return None
        t["buzz"] = None
        t["open"] = list(t["order"])
        t["winner"] = seat
        t["done"] = True
        t["next"] = time.time() + 3.5
        s["total"][seat] += TOSSUP_PRIZE
        self._log(s, f"{self.seat_name(room, s, seat)} got the toss-up ({t['puzzle']['phrase']}) for "
                     f"{TOSSUP_PRIZE:,} and starts the round!", "good")
        return None

    # ---- Bonus round --------------------------------------------------------------------------
    def _start_bonus(self, room, s):
        best = max(s["total"])
        seat = min(i for i, v in enumerate(s["total"]) if v == best)
        puzzle = self._draw(s, short=True)
        s["turn"] = seat
        s["bank"] = [0] * len(s["seats"])
        s["puzzle"] = puzzle
        s["shown"] = [c for c in BONUS_GIVEN if c in puzzle["phrase"]]
        s["called"] = list(BONUS_GIVEN)
        s["bonus"] = {"seat": seat, "prize": random.choice(BONUS_PRIZES), "picked": None, "won": None}
        s["phase"] = "bonuspick"
        s["until"] = time.time() + BONUS_PICK
        self._log(s, f"Bonus round! {self.seat_name(room, s, seat)} plays for the golden envelope. "
                     f"The category is {self._cat(puzzle)}", "go")

    def _bonus_letters(self, room, s, letters):
        b = s["bonus"]
        picked = [c for c in dict.fromkeys(str(letters or "").upper()) if c.isalpha()]
        cons = [c for c in picked if c in CONSONANTS and c not in BONUS_GIVEN][:3]
        vow = [c for c in picked if c in VOWELS and c not in BONUS_GIVEN][:1]
        if len(cons) < 3 or len(vow) < 1:
            return "Pick 3 consonants and 1 vowel (not R, S, T, L, N or E)."
        b["picked"] = cons + vow
        for c in b["picked"]:
            s["called"].append(c)
            if c in s["puzzle"]["phrase"]:
                s["shown"].append(c)
        s["callN"] += 1
        s["lastCall"] = {"letter": "".join(b["picked"]), "count": 0, "n": s["callN"], "seat": s["turn"], "bonus": True}
        s["phase"] = "bonussolve"
        b["guesses"] = []
        s["until"] = time.time() + s["limit"] // 2 + 2.5
        self._log(s, f"{self.seat_name(room, s, s['turn'])} picked {' '.join(b['picked'])}. "
                     f"{s['limit'] // 2} seconds to solve it!", "go")
        return None

    def _bonus_end(self, room, s, won):
        b = s["bonus"]
        seat = b["seat"]
        name = self.seat_name(room, s, seat)
        b["won"] = won
        s["shown"] = sorted(self._letters(s["puzzle"]["phrase"]))
        if won:
            s["total"][seat] += b["prize"]
            self._log(s, f"{name} solved the bonus puzzle ({s['puzzle']['phrase']}) and opens the envelope: "
                         f"{b['prize']:,}!", "win")
        else:
            self._log(s, f"Out of time! It was {s['puzzle']['phrase']}. The envelope held {b['prize']:,}.", "bad")
        s["phase"] = "bonusend"
        s["until"] = time.time() + BONUS_END

    def _finish_show(self, room, s):
        best = max(s["total"])
        top = [i for i, v in enumerate(s["total"]) if v == best]
        s["phase"] = "done"
        s["until"] = None
        names = " and ".join(self.seat_name(room, s, i) for i in top)
        showbook.save_show("spin", room, s, {p: s["total"][i] for i, p in enumerate(s["seats"])},
                           [s["seats"][i] for i in top] if best > 0 else [])
        if len(s["seats"]) == 1:
            self.finish(s, top[0], f"Show's over! You finished with {best:,}.")
        elif len(top) > 1:
            s["winners"] = top
            self.finish(s, top[0], f"It's a tie! {names} share the show with {best:,}.")
        else:
            self.finish(s, top[0], f"{names} wins ACE Spin & Solve with {best:,}!")
        s["winners"] = top

    # ---- Actions ------------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        phase = s["phase"]
        if phase == "toss":
            if action == "buzz":
                return self._toss_buzz(room, s, seat)
            if action == "solve":
                return self._toss_solve(room, s, seat, data.get("guess"))
            return "It's a toss-up: buzz in when you know it."
        if seat != s["turn"]:
            return f"It's {self.seat_name(room, s, s['turn'])}'s turn."
        if phase == "speedcall":
            if action != "speed_call":
                return "Call a letter: any consonant or vowel."
            return self._speed_call(room, s, seat, str(data.get("letter", "")).upper()[:1])
        if phase == "speedsolve":
            if action == "solve":
                self._speed_solve(room, s, seat, data.get("guess"))
                return None
            if action == "speed_pass":
                self._speed_solve(room, s, seat, "")
                return None
            return "Solve it, or pass."
        if phase == "speedspin":
            return "The wheel is still spinning."
        if phase == "turn":
            if action == "spin":
                return self._spin(room, s, seat, data.get("power"))
            if action == "buy":
                letter = str(data.get("letter", "")).upper()[:1]
                if letter not in VOWELS:
                    return "Pick a vowel: A, E, I, O or U."
                if s["bank"][seat] < VOWEL_COST:
                    return f"A vowel costs {VOWEL_COST}. Spin to win some money first."
                if not (VOWELS - set(s["called"])):
                    return "Every vowel has been bought."
                if letter in s["called"]:
                    return f"{letter} has already been bought."
                self._buy(room, s, seat, letter)
                return None
            if action == "solve_start":
                s["phase"] = "solving"
                s["until"] = time.time() + SOLVE_TYPE
                self._log(s, f"{self.seat_name(room, s, seat)} is going to solve…")
                return None
            if action == "solve":
                self._solve(room, s, seat, data.get("guess"))
                return None
            return "Spin, buy a vowel or solve."
        if phase == "solving":
            if action == "solve":
                self._solve(room, s, seat, data.get("guess"))
                return None
            if action == "solve_cancel":
                self._to_turn(s)
                return None
            return "Type your answer."
        if phase == "call":
            if action != "call":
                return "Call a consonant."
            letter = str(data.get("letter", "")).upper()[:1]
            if letter not in CONSONANTS:
                return "Call a consonant (not a vowel)."
            self._call(room, s, seat, letter)
            return None
        if phase == "bonuspick":
            if action != "bonus_letters":
                return "Pick 3 consonants and a vowel."
            return self._bonus_letters(room, s, data.get("letters"))
        if phase == "bonussolve":
            if action != "solve":
                return "Type your answer."
            guess = data.get("guess")
            if norm(guess) == norm(s["puzzle"]["phrase"]):
                self._bonus_end(room, s, True)
            else:
                s["bonus"].setdefault("guesses", []).append(str(guess or "").strip()[:60])
                s["flash"] = {"kind": "wrong", "seat": seat, "n": len(s["log"]) + 5000 + len(s["bonus"]["guesses"])}
            return None
        if phase == "spinning":
            return "The wheel is still spinning."
        return "Hold on a moment."

    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        phase = s["phase"]
        if phase == "toss":
            return self._toss_tick(room, s, now) or super().tick(room, now)
        if phase == "turn" and self._speed_due(s, now):
            self._start_speed(room, s)
            return True
        if s.get("until") and now >= s["until"]:
            name = self.seat_name(room, s, s["turn"])
            if phase == "spinning":
                self._landed(room, s)
            elif phase == "speedspin":
                v = s["speed"]["value"]
                self._log(s, f"Every consonant is now worth {v:,}. Vowels are free. "
                             f"Call a letter, then solve! {self.seat_name(room, s, s['turn'])} goes first.", "go")
                self._speed_turn(s, LAND_PAUSE)
            elif phase == "speedcall":
                self._log(s, f"{name} ran out of time.", "bad")
                self._speed_next(room, s)
            elif phase == "speedsolve":
                self._log(s, f"{name} couldn't solve it in time.", "bad")
                self._speed_next(room, s)
            elif phase in ("turn", "call", "solving"):
                self._log(s, f"{name} ran out of time.", "bad")
                self._next_turn(room, s)
            elif phase == "roundend":
                self._end_round(room, s)
            elif phase == "bonuspick":
                self._log(s, f"{name} took too long, so the letters were picked for them.")
                self._bonus_letters(room, s, "DGMO")
            elif phase == "bonussolve":
                self._bonus_end(room, s, False)
            elif phase == "bonusend":
                self._finish_show(room, s)
            return True
        return super().tick(room, now)

    def skip(self, room, s):
        if s["phase"] == "toss":
            t = s["toss"]
            if t["buzz"] is not None:
                self._toss_wrong(room, s, t["buzz"], None)
            elif not t.get("done"):                      # nobody has buzzed: end the toss-up unsolved
                t["open"] = list(t["order"])
                t["winner"] = -1
                t["done"] = True
                t["next"] = time.time() + 3.5
                self._log(s, f"Nobody got the toss-up: {t['puzzle']['phrase']}.", "bad")
            return None
        if s["phase"] in ("speedcall", "speedsolve"):
            self._speed_next(room, s)
            self._log(s, f"It's {self.seat_name(room, s, s['turn'])}'s turn.")
            return None
        if s["phase"] in ("turn", "call", "solving", "spinning"):
            self._next_turn(room, s)
            self._log(s, f"It's {self.seat_name(room, s, s['turn'])}'s turn.")
            return None
        s["until"] = time.time()
        return None

    def skip_label(self, room, s):
        if s.get("phase") == "toss":
            t = s.get("toss") or {}
            return f"{self.seat_name(room, s, t['buzz'])}'s toss-up answer" if t.get("buzz") is not None else "the toss-up"
        if s.get("phase") in ("roundend", "bonuspick", "bonussolve", "bonusend"):
            return {"roundend": "to the next round", "bonuspick": "the bonus letter pick",
                    "bonussolve": "the bonus clock", "bonusend": "to the end of the show"}[s["phase"]]
        return super().skip_label(room, s)

    # ---- Bots ---------------------------------------------------------------------------------
    def bot_seat(self, room, s):
        phase = s.get("phase")
        if phase == "toss":
            t = s["toss"]
            if t.get("done"):
                return None
            if t["buzz"] is not None:
                return t["buzz"] if self.is_bot(room, s["seats"][t["buzz"]]) else None
            ph = t["puzzle"]["phrase"]
            total = sum(c.isalpha() for c in ph)
            if len(t["open"]) / max(1, total) < t.get("botAt", 0.6):
                return None
            bots = [i for i, q in enumerate(s["seats"]) if self.is_bot(room, q) and i not in t["out"]]
            return bots[0] if bots else None
        if phase in ("spinning", "speedspin", "roundend", "bonusend", "done"):
            return None
        return super().bot_seat(room, s)

    def bot_move(self, room, s, seat):
        phase = s["phase"]
        ph = (s["puzzle"] or {}).get("phrase", "")
        if phase == "toss":
            t = s["toss"]
            if t["buzz"] is None:
                return self.play(room, s, seat, "buzz", {})
            right = random.random() < 0.75
            ph = t["puzzle"]["phrase"]
            return self.play(room, s, seat, "solve", {"guess": ph if right else near_miss(ph, self._toss_mask(t))})
        if phase == "turn":
            letters = [c for c in ph if c.isalpha()]
            known = sum(1 for c in letters if c in s["shown"]) / max(1, len(letters))
            if known > 0.6 and random.random() < known - 0.15:
                return self.play(room, s, seat, "solve", {"guess": ph})
            cons_left = self._can_spin(s)
            vow_left = VOWELS - set(s["called"])
            if s["bank"][seat] >= VOWEL_COST and vow_left and (not cons_left or random.random() < 0.3):
                good = [v for v in vow_left if v in ph]
                pick = random.choice(good) if good and random.random() < 0.8 else random.choice(sorted(vow_left))
                return self.play(room, s, seat, "buy", {"letter": pick})
            if not cons_left:
                return self.play(room, s, seat, "solve", {"guess": ph})
            return self.play(room, s, seat, "spin", {"power": random.uniform(0.4, 1)})
        if phase == "call":
            left = [c for c in BOT_FREQ if c not in s["called"]]
            good = [c for c in left if c in ph]
            pick = good[0] if good and random.random() < 0.6 else left[0]
            return self.play(room, s, seat, "call", {"letter": pick})
        if phase == "solving":
            return self.play(room, s, seat, "solve", {"guess": ph})
        if phase == "speedcall":
            left = [c for c in BOT_FREQ + "EAOIU" if c not in s["called"]]
            good = [c for c in left if c in ph]
            pick = good[0] if good and random.random() < 0.7 else left[0]
            return self.play(room, s, seat, "speed_call", {"letter": pick})
        if phase == "speedsolve":
            letters = [c for c in ph if c.isalpha()]
            known = sum(1 for c in letters if c in s["shown"]) / max(1, len(letters))
            if random.random() < known + 0.15:
                return self.play(room, s, seat, "solve", {"guess": ph})
            return self.play(room, s, seat, "speed_pass", {})
        if phase == "bonuspick":
            cons = random.sample([c for c in "DMCHGPBFKW" if c not in BONUS_GIVEN], 3)
            return self.play(room, s, seat, "bonus_letters", {"letters": "".join(cons) + random.choice("AIOU")})
        if phase == "bonussolve":
            b = s["bonus"]
            if b.get("botTried"):
                return None
            b["botTried"] = True
            return self.play(room, s, seat, "solve", {"guess": ph if random.random() < 0.5 else near_miss(ph, self._mask(ph, set(s["shown"])))})
        return None

    # ---- View ---------------------------------------------------------------------------------
    def game_view(self, room, s, seat):
        out = {"wheel": [str(w) for w in WHEEL], "aceValue": ACE_VALUE, "vowelCost": VOWEL_COST,
               "cols": COLS, "rows": ROWS, "given": BONUS_GIVEN, "speedBonus": SPEED_BONUS}
        if not s["started"] or s.get("phase") is None:
            return out
        now = time.time()
        phase = s["phase"]
        board = None
        cat = None
        toss = None
        if phase == "toss" and s["toss"]:
            t = s["toss"]
            board = self._toss_mask(t)
            cat = t["puzzle"]["cat"]
            toss = {"buzz": t["buzz"], "out": t["out"], "done": bool(t.get("done")), "winner": t["winner"],
                    "remaining": max(0.0, round(t["buzzUntil"] - now, 2)) if t["buzz"] is not None else None}
        elif s["puzzle"]:
            board = self._mask(s["puzzle"]["phrase"], set(s["shown"]))
            cat = s["puzzle"]["cat"]
        spin = s.get("spin")
        sv = None
        if spin:
            sv = {"n": spin["n"], "wedge": spin["wedge"], "offset": spin["offset"], "power": spin["power"],
                  "seat": spin["seat"], "age": round(now - spin["at"], 2), "seconds": SPIN_SECONDS}
        bonus = None
        if s.get("bonus"):
            b = s["bonus"]
            bonus = {"seat": b["seat"], "picked": b["picked"], "won": b["won"],
                     "prize": b["prize"] if b["won"] is not None else None,
                     "guesses": b.get("guesses", [])}
        out.update({
            "phase": phase, "turn": s["turn"], "round": s["round"], "rounds": s["rounds"],
            "board": board, "cat": cat, "called": s["called"], "total": s["total"], "bank": s["bank"],
            "wedge": s["wedge"], "spin": sv, "lastCall": s["lastCall"], "toss": toss,
            "roundWin": s["roundWin"], "bonus": bonus, "flash": s.get("flash"), "limit": s["limit"],
            "remaining": max(0.0, round(s["until"] - now, 2)) if s.get("until") else None,
            "winners": s.get("winners"),
            "canSpin": self._can_spin(s) if s["puzzle"] and phase != "toss" else False,
            "speed": ({"value": None} if phase == "speedspin" else s["speed"]) if s.get("speed") else None, "speedIn": self._speed_left(s) if phase in ("turn", "call", "spinning", "solving") else None,
            "phaseLen": s.get("phase_len"),
        })
        return out
