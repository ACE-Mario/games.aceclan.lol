"""ACE Crown Quest rules for live rooms: a roll-and-move trivia board game.

The board is a ring of 36 squares with six gem vaults (one per category), three paths from the
ring to the Throne in the middle, and everyone starts on the Throne. On your turn you roll the
die, pick where to go from the squares exactly that many steps away (no doubling back during a
move), and answer a question from the colour you land on. Get it right and you go again; get it
right on a vault and you also win that category's gem. With every gem, get back to the Throne
(you can stop there on any roll that reaches it) and answer the Crown question, from your worst
category so far. Right: you win. Wrong: you're knocked off the Throne to a random vault.

Questions: all six categories live in crown/questions.js (Geography, Entertainment, History,
Arts & Literature, Science & Nature, Sport & Leisure).
"""
import json
import os
import random
import re
import threading
import time

from .base import SeatedGame
from .paths import game_dir
from .trivia import load_packs as trivia_packs

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CROWN_JS = os.path.join(game_dir("crown"), "questions.js")
# Questions already asked in earlier games, so the group doesn't get the same ones game after game.
# A category starts over once every question in it has been asked.
SEEN = os.environ.get("ACE_CROWN_SEEN") or os.path.join(SITE, "server", "saved", "crown_seen.json")
_seen_lock = threading.Lock()


def _load_seen():
    try:
        with open(SEEN, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def mark_seen(cat, pool, text):
    """Remember `text` as asked; returns the set of questions in `pool` not asked yet (before this one)."""
    with _seen_lock:
        data = _load_seen()
        seen = set(data.get(cat, []))
        texts = {q["q"] for q in pool}
        seen &= texts                                       # forget questions that were edited away
        if texts <= seen | {text}:
            seen = set()                                    # the whole category has been asked: start over
        seen.add(text)
        data[cat] = sorted(seen)
        try:
            os.makedirs(os.path.dirname(SEEN), exist_ok=True)
            tmp = SEEN + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f)
            os.replace(tmp, SEEN)
        except OSError:
            pass


def seen_set(cat):
    with _seen_lock:
        return set(_load_seen().get(cat, []))

# The six categories, in board order: key, name, gem, where the questions come from.
CATS = [
    ("geo", "Geography", "Sapphire", "crown"),
    ("ent", "Entertainment", "Amethyst", "crown"),
    ("arts", "Arts & Literature", "Ruby", "crown"),
    ("sport", "Sport & Leisure", "Topaz", "crown"),
    ("science", "Science & Nature", "Emerald", "crown"),
    ("history", "History", "Amber", "crown"),
]
KEYS = [c[0] for c in CATS]
REVEAL_SECONDS = 3.5
GRACE_SECONDS = 2.5      # extra time on the clock while the counter hops and the card flips in
BOT_RIGHT = 0.6

# ---- The board ------------------------------------------------------------------------------
# Nodes: ring 0-35 (vault k at 6k), path j square i (1 next to the vault) = 36 + 4j + i - 1,
# throne = 48. Paths leave from vaults 0, 2 and 4 (ring squares 0, 12, 24).
RING = 36
THRONE = 48
PATH_FROM = [0, 12, 24]
ROLL_AGAIN = "again"
WILD = "wild"


def _build():
    kind = {}           # node -> category key, "again", "wild", "throne"
    vault = {}          # node -> category key for vault squares
    for k in range(6):
        base = 6 * k
        vault[base] = KEYS[k]
        kind[base] = KEYS[k]
        cats = [KEYS[(k + 1) % 6], KEYS[(k + 3) % 6], ROLL_AGAIN if k % 2 == 0 else WILD,
                KEYS[(k + 4) % 6], KEYS[(k + 2) % 6]]
        for off, c in enumerate(cats, 1):
            kind[base + off] = c
    adj = {n: [] for n in range(THRONE + 1)}
    for n in range(RING):
        adj[n] += [(n + 1) % RING, (n - 1) % RING]
    for j, start in enumerate(PATH_FROM):
        k = start // 6
        squares = [36 + 4 * j + i for i in range(4)]
        for i, sq in enumerate(squares):
            kind[sq] = KEYS[(k + (2, 5, 1, 4)[i]) % 6]
        chain = [start] + squares + [THRONE]
        for a, b in zip(chain, chain[1:]):
            adj[a].append(b)
            adj[b].append(a)
    kind[THRONE] = "throne"
    return kind, vault, adj


KIND, VAULT, ADJ = _build()


def load_crown_packs():
    try:
        with open(CROWN_JS, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return {}
    packs = {}
    for m in re.finditer(r'(\w+)\s*:\s*\{\s*name:\s*"([^"]+)"\s*,\s*questions:\s*`([^`]*)`', text):
        qs = []
        for line in m.group(3).splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = [p.strip() for p in line.split("|")]
            if len(parts) >= 3 and all(parts):
                qs.append({"q": parts[0][:300], "right": parts[1][:120], "wrong": [w[:120] for w in parts[2:5]]})
        if qs:
            packs[m.group(1)] = {"name": m.group(2), "questions": qs}
    return packs


def load_questions():
    """{category key: [question, ...]}, with any question that appears twice kept only once."""
    sources = {"trivia": trivia_packs(), "crown": load_crown_packs()}
    seen, out = set(), {}
    for key, _name, _gem, src in CATS:
        qs = []
        for q in sources[src].get(key, {}).get("questions", []):
            t = q["q"].lower()
            if t not in seen:
                seen.add(t)
                qs.append(q)
        out[key] = qs
    return out


class Crown(SeatedGame):
    id = "crown"
    name = "ACE Crown Quest"
    min_players = 2
    max_players = 6
    bots = True
    stand_in = True       # the house plays an away player's turn ("away" option, base.py)
    lobby_text = "Take a seat (2 to 6 players), then the leader starts the quest."
    options = {
        "gems": [("6", "All 6 gems"), ("4", "Any 4 gems (quicker)"), ("3", "Any 3 gems (quick game)")],
        "time": [("30", "30 seconds to answer"), ("20", "20 seconds"), ("45", "45 seconds"), ("60", "60 seconds")],
    }

    # ---- Setup --------------------------------------------------------------------------------
    def begin(self, room, s):
        qs = load_questions()
        empty = [name for key, name, _g, _s in CATS if not qs.get(key)]
        if empty:
            return f"No questions found for {', '.join(empty)}. Check crown/questions.js."
        n = len(s["seats"])
        s.update({
            "pos": [THRONE] * n, "gems": [[] for _ in range(n)],
            "record": [{k: [0, 0] for k in KEYS} for _ in range(n)],
            "turn": 0, "phase": "roll", "die": None, "moves": [], "move": None, "moveN": 0,
            "q": None, "until": None, "asked": None, "answer": None, "result": None, "final": False,
            "used": {k: [] for k in KEYS}, "need": int(s["options"]["gems"]), "limit": int(s["options"]["time"]),
            "rolls": 0, "guesses": {}, "along": [0] * n, "along_n": [0] * n,
        })
        self._log(s, f"The quest begins! Everyone starts on the Throne. {self.seat_name(room, s, 0)} rolls first.", "go")
        return None

    def has_all(self, s, seat):
        return len(s["gems"][seat]) >= s["need"]

    # ---- Moving -------------------------------------------------------------------------------
    def reachable(self, s, seat, steps):
        """{end node: path} for every square exactly `steps` away (no doubling back). A player
        with all their gems can also stop on the Throne on the way."""
        start = s["pos"][seat]
        crowned = self.has_all(s, seat)
        out = {}

        def walk(node, prev, left, path):
            if node == THRONE and crowned and path:
                out.setdefault(node, path)
                return
            if left == 0:
                out.setdefault(node, path)
                return
            for nxt in ADJ[node]:
                if nxt != prev:
                    walk(nxt, node, left - 1, path + [nxt])

        walk(start, None, steps, [])
        return out

    def _roll(self, room, s, seat):
        die = random.randint(1, 6)
        s["die"] = die
        s["rolls"] += 1
        opts = self.reachable(s, seat, die)
        s["moves"] = [{"to": to, "path": path} for to, path in opts.items()]
        self._log(s, f"{self.seat_name(room, s, seat)} rolled a {die}.")
        if len(s["moves"]) == 1:
            return self._move(room, s, seat, s["moves"][0]["to"])
        s["phase"] = "move"
        return None

    def _move(self, room, s, seat, to):
        pick = next((m for m in s["moves"] if m["to"] == to), None)
        if not pick:
            return "You can't reach that square with this roll."
        s["pos"][seat] = to
        s["moveN"] += 1
        s["move"] = {"seat": seat, "path": pick["path"], "n": s["moveN"], "die": s["die"]}
        s["moves"] = []
        self._land(room, s, seat)
        return None

    def _land(self, room, s, seat):
        node = s["pos"][seat]
        kind = KIND[node]
        name = self.seat_name(room, s, seat)
        if kind == ROLL_AGAIN:
            s["phase"] = "roll"
            self._log(s, f"{name} landed on Roll again and rolls again!", "go")
            return
        if kind == "throne":
            if self.has_all(s, seat):
                s["final"] = True
                self._ask(room, s, self._weakest(s, seat))
                self._log(s, f"{name} reached the Throne with every gem! The Crown question is from "
                             f"{self._cat_name(s['q']['cat'])}.", "win")
                return
            s["phase"] = "pick"
            self._log(s, f"{name} is on the Throne and picks a category.")
            return
        if kind == WILD:
            s["phase"] = "pick"
            self._log(s, f"{name} landed on a Wild square and picks a category.")
            return
        self._ask(room, s, kind)

    def _weakest(self, s, seat):
        rec = s["record"][seat]
        worst = min(rec[k][0] - rec[k][1] for k in KEYS)
        return random.choice([k for k in KEYS if rec[k][0] - rec[k][1] == worst])

    @staticmethod
    def _cat_name(key):
        return next(c[1] for c in CATS if c[0] == key)

    # ---- Questions ----------------------------------------------------------------------------
    def _ask(self, room, s, cat):
        pool = load_questions().get(cat) or []
        used = s["used"].setdefault(cat, [])
        fresh = [q for q in pool if q["q"] not in used]
        if not fresh:                         # ran out: start the category again
            used.clear()
            fresh = pool
        seen = seen_set(cat)
        q = random.choice([q for q in fresh if q["q"] not in seen] or fresh)
        used.append(q["q"])
        mark_seen(cat, pool, q["q"])
        answers = [q["right"]] + q["wrong"]
        random.shuffle(answers)
        now = time.time()
        s["q"] = {"cat": cat, "q": q["q"], "answers": answers, "right": answers.index(q["right"]),
                  "vault": VAULT.get(s["pos"][s["turn"]]) == cat}
        s["phase"] = "question"
        s["asked"] = now
        s["until"] = now + s["limit"] + GRACE_SECONDS
        s["answer"] = None
        s["result"] = None
        s["guesses"] = {}

    def _answer(self, room, s, seat, choice):
        q = s["q"]
        name = self.seat_name(room, s, seat)
        right = choice == q["right"]
        rec = s["record"][seat][q["cat"]]
        rec[0 if right else 1] += 1
        s["answer"] = choice
        s["phase"] = "reveal"
        for g, c in s.get("guesses", {}).items():           # everyone who guessed along
            g = int(g)
            if g < len(s["along"]):
                s["along_n"][g] += 1
                s["along"][g] += c == q["right"]
        s["until"] = time.time() + REVEAL_SECONDS
        gem = None
        if right and s["final"]:
            s["result"] = "crown"
        elif right:
            if q["vault"] and q["cat"] not in s["gems"][seat]:
                s["gems"][seat].append(q["cat"])
                gem = q["cat"]
            s["result"] = "gem" if gem else "right"
        else:
            s["result"] = "timeout" if choice is None else "wrong"
        answer = q["answers"][q["right"]]
        if s["result"] == "crown":
            self._log(s, f"{name} answered the Crown question right ({answer})!", "win")
        elif gem:
            gem_name = next(c[2] for c in CATS if c[0] == gem)
            have = len(s["gems"][seat])
            self._log(s, f"{name} got it right ({answer}) and wins the {gem_name} gem! ({have} of {s['need']})", "good")
        elif right:
            self._log(s, f"{name} got it right ({answer}) and goes again.", "good")
        elif choice is None:
            self._log(s, f"{name} ran out of time. It was {answer}.", "bad")
        else:
            self._log(s, f"{name} got it wrong. It was {answer}.", "bad")

    def _after_reveal(self, room, s):
        seat = s["turn"]
        name = self.seat_name(room, s, seat)
        res = s["result"]
        s["q"] = None
        s["until"] = None
        if res == "crown":
            s["phase"] = "done"
            self.finish(s, seat, f"{name} takes the Throne and wins the ACE Crown!")
            return
        if s["final"]:                        # missed the Crown question: off the Throne
            s["final"] = False
            s["pos"][seat] = 6 * random.randrange(6)
            s["moveN"] += 1
            s["move"] = {"seat": seat, "path": [s["pos"][seat]], "n": s["moveN"], "die": None, "jump": True}
            self._log(s, f"{name} is knocked off the Throne to the {self._cat_name(VAULT[s['pos'][seat]])} vault.", "bad")
        if res in ("right", "gem"):
            s["phase"] = "roll"
            if res == "gem" and self.has_all(s, seat):
                self._log(s, f"{name} has every gem! Get back to the Throne for the Crown question.", "win")
            return
        self._next(room, s)

    def _next(self, room, s):
        s["turn"] = (s["turn"] + 1) % len(s["seats"])
        s["phase"] = "roll"
        s["die"] = None
        s["moves"] = []
        s["q"] = None
        s["final"] = False
        s["until"] = None

    # ---- Actions ------------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        if action == "guess":
            # Play along on someone else's question: no effect on the board, but it counts on the scoreboard.
            if seat == s["turn"]:
                return "It's your question: answer it."
            if s["phase"] != "question" or not s.get("q"):
                return None
            try:
                choice = int(data.get("choice"))
            except (TypeError, ValueError):
                return None
            if 0 <= choice < len(s["q"]["answers"]) and str(seat) not in s.setdefault("guesses", {}):
                s["guesses"][str(seat)] = choice
            return None
        if seat != s["turn"]:
            return f"It's {self.seat_name(room, s, s['turn'])}'s turn."
        phase = s["phase"]
        if action == "roll":
            if phase != "roll":
                return "You've already rolled."
            return self._roll(room, s, seat)
        if action == "move":
            if phase != "move":
                return "Roll the die first."
            try:
                to = int(data.get("to"))
            except (TypeError, ValueError):
                return "Pick a glowing square."
            return self._move(room, s, seat, to)
        if action == "pick":
            if phase != "pick":
                return "There's no category to pick right now."
            cat = data.get("cat")
            if cat not in KEYS:
                return "Pick a category."
            self._log(s, f"{self.seat_name(room, s, seat)} picked {self._cat_name(cat)}.")
            self._ask(room, s, cat)
            return None
        if action == "answer":
            if phase != "question":
                return "There's no question to answer right now."
            try:
                choice = int(data.get("choice"))
            except (TypeError, ValueError):
                return "Pick an answer."
            if not 0 <= choice < len(s["q"]["answers"]):
                return "Pick an answer."
            self._answer(room, s, seat, choice)
            return None
        return "Unknown action."

    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        if s["phase"] == "question" and s.get("q") and now - s["asked"] > 3:
            for i, pid in enumerate(s["seats"]):               # bots play along too, once each
                if i != s["turn"] and self.is_bot(room, pid) and str(i) not in s["guesses"] and random.random() < 0.4:
                    q = s["q"]
                    right = random.random() < BOT_RIGHT
                    s["guesses"][str(i)] = q["right"] if right else random.choice(
                        [k for k in range(len(q["answers"])) if k != q["right"]])
        if s["phase"] == "question" and now >= s["until"]:
            self._answer(room, s, s["turn"], None)
            return True
        if s["phase"] == "reveal" and now >= s["until"]:
            self._after_reveal(room, s)
            return True
        return super().tick(room, now)

    def bot_seat(self, room, s):
        if s.get("phase") == "reveal":
            return None
        return super().bot_seat(room, s)

    def stand_in_move(self, room, s, seat):
        """Someone's away: roll, move and pick for them, but let the answer clock run out (no free gems)."""
        if s["phase"] == "question":
            return "Their answer clock is running."
        return self.bot_move(room, s, seat)

    def bot_move(self, room, s, seat):
        phase = s["phase"]
        if phase == "roll":
            return self.play(room, s, seat, "roll", {})
        if phase == "move":
            return self.play(room, s, seat, "move", {"to": self._bot_target(s, seat)})
        if phase == "pick":
            missing = [k for k in KEYS if k not in s["gems"][seat]]
            return self.play(room, s, seat, "pick", {"cat": random.choice(missing or KEYS)})
        if phase == "question":
            if time.time() - s["asked"] < 4.5:          # think about it for a moment
                return None
            q = s["q"]
            if random.random() < BOT_RIGHT:
                choice = q["right"]
            else:
                choice = random.choice([i for i in range(len(q["answers"])) if i != q["right"]])
            return self.play(room, s, seat, "answer", {"choice": choice})
        return None

    def _bot_target(self, s, seat):
        ends = [m["to"] for m in s["moves"]]
        if THRONE in ends and self.has_all(s, seat):
            return THRONE
        missing = set(KEYS) - set(s["gems"][seat])
        vaults = [n for n in ends if VAULT.get(n) in missing] if not self.has_all(s, seat) else []
        if vaults:
            return random.choice(vaults)
        if self.has_all(s, seat):            # head for the paths to the Throne
            def dist(n):
                if n >= 36:
                    return 0 if n == THRONE else 4 - (n - 36) % 4
                return 5 + min(min(abs(n - p), RING - abs(n - p)) for p in PATH_FROM)
            return min(ends, key=lambda n: (dist(n), random.random()))
        again = [n for n in ends if KIND[n] == ROLL_AGAIN]
        return random.choice(again or ends)

    def skip(self, room, s):
        self._next(room, s)
        self._log(s, f"It's {self.seat_name(room, s, s['turn'])}'s turn.")
        return None

    # ---- View ---------------------------------------------------------------------------------
    def game_view(self, room, s, seat):
        out = {"cats": [{"key": k, "name": n, "gem": g} for k, n, g, _ in CATS],
               "kinds": [KIND[n] for n in range(THRONE + 1)], "pathFrom": PATH_FROM}
        if not s["started"]:
            return out
        q = s.get("q")
        phase = s.get("phase")
        now = time.time()
        qv = None
        if q:
            qv = {"cat": q["cat"], "q": q["q"], "answers": q["answers"], "vault": q["vault"], "final": s["final"]}
            if phase == "reveal":
                qv["right"] = q["right"]
        out.update({
            "phase": phase, "turn": s["turn"], "pos": s["pos"], "gems": s["gems"], "need": s["need"],
            "die": s["die"], "rolls": s["rolls"], "moves": [m["to"] for m in s["moves"]], "move": s["move"],
            "question": qv, "answer": s["answer"], "outcome": s["result"] if phase == "reveal" else None,
            "limit": s["limit"],
            "remaining": max(0.0, round(s["until"] - now, 2)) if s.get("until") else None,
            "record": s["record"], "along": s.get("along"), "alongN": s.get("along_n"),
            "guessed": sorted(int(k) for k in s.get("guesses", {})),
            "myGuess": s.get("guesses", {}).get(str(seat)) if seat is not None else None,   # kept after a reload
            "guesses": {k: v for k, v in s.get("guesses", {}).items()} if phase == "reveal" else None,
        })
        return out
