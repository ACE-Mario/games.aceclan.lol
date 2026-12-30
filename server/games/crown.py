"""ACE Crown Quest rules for live rooms: a roll-and-move trivia board game.

The board is a ring of 36 squares with six gem vaults (one per category), three paths from the
ring to the Throne in the middle, and everyone starts on the Throne. On your turn you roll the
die, pick where to go from the squares exactly that many steps away (no doubling back during a
move), and answer a question from the colour you land on. Get it right and you go again; get it
right on a vault and you also win that category's gem. With every gem, get back to the Throne
(you can stop there on any roll that reaches it) and answer the Crown question, from your worst
category so far. Right: you win. Wrong: you're knocked off the Throne to a random vault.

Questions: all six categories live in crown/questions.js (Geography, Entertainment, History,
Arts & Literature, Science & Nature, Sport & Leisure). A "## hard" line in a pack marks the questions
under it as hard ("## normal" switches back); the Crown question prefers those.

Dec 29 deep pass, kept on the PC in server/saved/:
  crown_stats.json    every question's [asked, right] from real players (bots don't count). The reveal
                      shows "x% of ACE got this right", bots answer by it, and the Crown question leans on
                      the ones ACE finds hardest.
  crown_records.json  each player's all-time games, wins, answers per category, play-along and best streak,
                      shown as the "ACE brains" board in the lobby and after a game.
Options added the same day: fast gems (any right answer on a colour wins its gem), the table picks the
Crown question's category, and how sharp the bots are. End-of-game awards: longest streak, fastest
answer, play-along champion and the toughest question cracked.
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


def _read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_json(path, data):
    """Write through a temp file so a crash mid-write never leaves a half file behind."""
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, path)
    except OSError:
        pass


# ---- Question stats: how often real players get each question right (server/saved/crown_stats.json) ----
STATS = os.environ.get("ACE_CROWN_STATS") or os.path.join(SITE, "server", "saved", "crown_stats.json")
STATS_MIN = 3            # answers needed before a question's "x% got this right" is shown or trusted
_stats_lock = threading.Lock()
_stats_cache = {"mtime": None, "data": {}}


def load_stats():
    """{question text: [asked, right]}. Cached until the file changes."""
    with _stats_lock:
        try:
            mtime = os.path.getmtime(STATS)
        except OSError:
            return {}
        if mtime != _stats_cache["mtime"]:
            _stats_cache.update(mtime=mtime, data=_read_json(STATS))
        return _stats_cache["data"]


def add_stats(text, answers):
    """Count real players' answers to one question. answers: list of True/False (right or not)."""
    if not answers:
        return
    with _stats_lock:
        data = _read_json(STATS)
        asked, right = data.get(text, [0, 0])
        data[text] = [asked + len(answers), right + sum(1 for a in answers if a)]
        _write_json(STATS, data)
        try:
            _stats_cache.update(mtime=os.path.getmtime(STATS), data=data)
        except OSError:
            pass


def right_rate(text, stats=None):
    """Share of real players who got this question right (0-1), or None until STATS_MIN people answered it."""
    asked, right = (stats if stats is not None else load_stats()).get(text, [0, 0])
    return right / asked if asked >= STATS_MIN else None


# ---- All-time records per player (server/saved/crown_records.json) ------------------------------------------
RECORDS = os.environ.get("ACE_CROWN_RECORDS") or os.path.join(SITE, "server", "saved", "crown_records.json")
KING_MIN = 8             # answers in a category before you can be its king on the board
_rec_lock = threading.Lock()


def record_game(rows):
    """rows: [{"pid", "name", "won", "cats": {key: [right, wrong]}, "along": [right, n], "streak"}] for the people
    (not bots) in a finished game. Adds them to each player's all-time totals."""
    if not rows:
        return
    with _rec_lock:
        data = _read_json(RECORDS)
        players = data.setdefault("players", {})
        for r in rows:
            me = players.setdefault(r["pid"], {"games": 0, "wins": 0, "cats": {}, "along": [0, 0], "streak": 0})
            me["name"] = r["name"]
            me["games"] += 1
            me["wins"] += bool(r["won"])
            for k, (right, wrong) in r["cats"].items():
                old = me["cats"].setdefault(k, [0, 0])
                me["cats"][k] = [old[0] + right, old[1] + wrong]
            me["along"] = [me["along"][0] + r["along"][0], me["along"][1] + r["along"][1]]
            me["streak"] = max(me.get("streak", 0), r["streak"])
        _write_json(RECORDS, data)


def records_view(pid=None):
    """The "ACE brains" board: top players, the king of each category, and your own line."""
    players = _read_json(RECORDS).get("players", {})
    if not players:
        return None

    def totals(p):
        r = sum(c[0] for c in p["cats"].values())
        n = sum(c[0] + c[1] for c in p["cats"].values())
        return r, n

    rows = []
    for key, p in players.items():
        r, n = totals(p)
        rows.append({"pid": key, "name": p.get("name", "Someone"), "games": p["games"], "wins": p["wins"],
                     "pct": round(100 * r / n) if n else None, "streak": p.get("streak", 0),
                     "along": p.get("along", [0, 0])})
    rows.sort(key=lambda x: (-x["wins"], -(x["pct"] or 0), -x["games"]))
    kings = {}
    for k in KEYS:
        best = None
        for p in players.values():
            right, wrong = p["cats"].get(k, [0, 0])
            if right + wrong >= KING_MIN:
                pct = right / (right + wrong)
                if best is None or pct > best[0]:
                    best = (pct, p.get("name", "Someone"), right + wrong)
        if best:
            kings[k] = {"name": best[1], "pct": round(100 * best[0]), "n": best[2]}
    me = next((dict(x, rank=i + 1) for i, x in enumerate(rows) if x["pid"] == pid), None)
    strip = lambda x: {k: v for k, v in x.items() if k != "pid"}       # never send other people's ids
    return {"top": [strip(x) for x in rows[:8]], "kings": kings, "me": strip(me) if me else None}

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
REVEAL_SECONDS = 4.5     # the page holds the locked-in answer ~1 s for suspense, then shows the right one
HOLD_SECONDS = 1.1       # the page's locked-in hold: the log line, gem and play-along stars wait this long
PICK_SECONDS = 20        # how long the table's picker has to choose the Crown question's category
GRACE_SECONDS = 2.5      # extra time on the clock while the counter hops and the card flips in
BOT_RIGHT = 0.6
# How often bots get a question right, by the "bots" option. Once ACE has answered a question STATS_MIN times
# the bot leans towards how ACE actually did on it, so hard questions trip bots up too.
BOT_SKILL = {"easy": 0.45, "normal": BOT_RIGHT, "sharp": 0.75}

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
        hard = False                                  # "## hard" / "## normal" lines switch the level
        for line in m.group(3).splitlines():
            line = line.strip()
            if line.lower().startswith("## hard"):
                hard = True
                continue
            if line.lower().startswith("## normal"):
                hard = False
                continue
            if not line or line.startswith("#"):
                continue
            parts = [p.strip() for p in line.split("|")]
            if len(parts) >= 3 and all(parts):
                q = {"q": parts[0][:300], "right": parts[1][:120], "wrong": [w[:120] for w in parts[2:5]]}
                if hard:
                    q["hard"] = True
                qs.append(q)
        if qs:
            packs[m.group(1)] = {"name": m.group(2), "questions": qs}
    return packs


_q_cache = {"key": None, "qs": None}


def load_questions():
    """{category key: [question, ...]}, with any question that appears twice kept only once.
    Cached until questions.js changes (it used to be re-read for every single question)."""
    try:
        mtime = os.path.getmtime(CROWN_JS)
    except OSError:
        mtime = None
    if mtime is not None and _q_cache["key"] == mtime:
        return _q_cache["qs"]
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
    if mtime is not None:
        _q_cache.update(key=mtime, qs=out)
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
        # Dec 29: a classic game runs 40+ minutes; "fast" gems is the well-known quick-play rule from the
        # tabletop original's house rules and roughly halves it (bot games: ~44 min -> ~20 min).
        "gemrule": [("vault", "Gems only from the vaults (classic)"),
                    ("any", "Any right answer on a colour wins its gem (fast)")],
        "crown": [("weakest", "Crown question from your weakest category"),
                  ("table", "The next player picks the Crown question's category")],
        "bots": [("normal", "Bots: about 6 in 10 right"), ("easy", "Bots: easy"), ("sharp", "Bots: sharp")],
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
            # Dec 29: streaks, fastest right answer (seconds) and the hardest question each seat cracked,
            # for the end-of-game awards; picker = who chooses the Crown question's category (table option).
            "streak": [0] * n, "best_streak": [0] * n, "fastest": [None] * n, "cracked": [None] * n,
            "picker": None, "fast_gems": s["options"].get("gemrule") == "any",
            "table_picks": s["options"].get("crown") == "table",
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
                if s.get("table_picks") and len(s["seats"]) > 1:
                    # The classic rule: your rivals choose the category of your winning question.
                    picker = (seat + 1) % len(s["seats"])
                    s["picker"] = picker
                    s["phase"] = "rivalpick"
                    s["until"] = time.time() + PICK_SECONDS
                    self._log(s, f"{name} reached the Throne with every gem! {self.seat_name(room, s, picker)} "
                                 f"picks the category of the Crown question.", "win")
                    return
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
    def _ask(self, room, s, cat, picked=False):
        """Put a question from `cat` on the table. picked: the player chose the category (Wild square or
        the Throne), so with fast gems it can't win a gem."""
        pool = load_questions().get(cat) or []
        used = s["used"].setdefault(cat, [])
        fresh = [q for q in pool if q["q"] not in used]
        if not fresh:                         # ran out: start the category again
            used.clear()
            fresh = pool
        seen = seen_set(cat)
        choices = [q for q in fresh if q["q"] not in seen] or fresh
        if s.get("final"):
            # The Crown question should feel like a final: prefer questions marked hard, or ones fewer than
            # half of ACE have got right, when there are any left.
            stats = load_stats()
            tough = [q for q in choices if q.get("hard") or (right_rate(q["q"], stats) or 1) < 0.5]
            choices = tough or choices
        q = random.choice(choices)
        used.append(q["q"])
        mark_seen(cat, pool, q["q"])
        answers = [q["right"]] + q["wrong"]
        random.shuffle(answers)
        now = time.time()
        seat = s["turn"]
        on_vault = VAULT.get(s["pos"][seat]) == cat
        s["q"] = {"cat": cat, "q": q["q"], "answers": answers, "right": answers.index(q["right"]),
                  "vault": on_vault,
                  # can a right answer win a gem? Vaults always; with fast gems any square you landed on too
                  # (never past the number needed: a 3-gem game used to show "4/3" once you'd won a 4th)
                  "gem": not s.get("final") and cat not in s["gems"][seat] and len(s["gems"][seat]) < s["need"]
                         and (on_vault or (s.get("fast_gems") and not picked)),
                  "hard": bool(q.get("hard"))}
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
        now = time.time()
        rate_before = right_rate(q["q"])                     # how hard ACE found it before tonight's answers
        real = []                                            # real players' answers, for the question stats
        if not self.is_bot(room, s["seats"][seat]) and choice is not None:
            real.append(right)
        along = []                                           # everyone who guessed along: [seat, right?]
        for g, c in s.get("guesses", {}).items():
            g = int(g)
            if g < len(s["along"]):
                along.append([g, c == q["right"]])
                if not self.is_bot(room, s["seats"][g]):
                    real.append(c == q["right"])
        add_stats(q["q"], real)
        q["rate"] = right_rate(q["q"])                       # shown on the reveal: "x% of ACE got this right"
        # Streaks, speed and the toughest question cracked (end-of-game awards)
        if right:
            s["streak"][seat] += 1
            s["best_streak"][seat] = max(s["best_streak"][seat], s["streak"][seat])
            took = max(0.0, now - s["asked"] - GRACE_SECONDS)   # the clock starts once the card has flipped in
            if s["fastest"][seat] is None or took < s["fastest"][seat]:
                s["fastest"][seat] = round(took, 1)
            if rate_before is not None and (s["cracked"][seat] is None or rate_before < s["cracked"][seat]["rate"]):
                s["cracked"][seat] = {"q": q["q"], "rate": rate_before}
        else:
            s["streak"][seat] = 0
        s["until"] = now + REVEAL_SECONDS
        gem = None
        if right and s["final"]:
            s["result"] = "crown"
        elif right:
            if q.get("gem") and q["cat"] not in s["gems"][seat]:
                gem = q["cat"]
            s["result"] = "gem" if gem else "right"
        else:
            s["result"] = "timeout" if choice is None else "wrong"
        answer = q["answers"][q["right"]]
        if s["result"] == "crown":
            line = (f"{name} answered the Crown question right ({answer})!", "win")
        elif gem:
            gem_name = next(c[2] for c in CATS if c[0] == gem)
            have = len(s["gems"][seat]) + 1
            line = (f"{name} got it right ({answer}) and wins the {gem_name} gem! ({have} of {s['need']})", "good")
        elif right:
            line = (f"{name} got it right ({answer}) and goes again.", "good")
        elif choice is None:
            line = (f"{name} ran out of time. It was {answer}.", "bad")
        else:
            line = (f"{name} got it wrong. It was {answer}.", "bad")
        # Don't give the answer away while the page holds the locked-in answer: the log line (shown as a toast),
        # the new gem and the play-along stars land HOLD_SECONDS later (tick, or _after_reveal at the latest).
        s["settle"] = {"at": now + HOLD_SECONDS, "seat": seat, "gem": gem, "along": along, "line": list(line)}

    def _settle(self, s):
        """Apply what _answer held back for the suspense beat. Safe to call twice."""
        st = s.pop("settle", None)
        if not st:
            return False
        if st["gem"] and st["gem"] not in s["gems"][st["seat"]]:
            s["gems"][st["seat"]].append(st["gem"])
        for g, ok in st["along"]:
            s["along_n"][g] += 1
            s["along"][g] += ok
        self._log(s, *st["line"])
        return True

    def _after_reveal(self, room, s):
        self._settle(s)
        seat = s["turn"]
        name = self.seat_name(room, s, seat)
        res = s["result"]
        s["q"] = None
        s["until"] = None
        if res == "crown":
            s["phase"] = "done"
            self.finish(s, seat, f"{name} takes the Throne and wins the ACE Crown!")
            self._record(room, s, seat)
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
        self._settle(s)                       # a skip during the reveal still lands the gem / stars / log line
        s["turn"] = (s["turn"] + 1) % len(s["seats"])
        s["phase"] = "roll"
        s["die"] = None
        s["moves"] = []
        s["q"] = None
        s["final"] = False
        s["until"] = None
        s["picker"] = None

    def _record(self, room, s, winner):
        """Add this game to the people's all-time records (bots aren't kept)."""
        rows = []
        for i, pid in enumerate(s["seats"]):
            p = room.players.get(pid) or {}
            if not pid or p.get("bot"):
                continue
            rows.append({"pid": pid, "name": p.get("name", "Someone"), "won": i == winner,
                         "cats": s["record"][i], "along": [s["along"][i], s["along_n"][i]],
                         "streak": s["best_streak"][i]})
        record_game(rows)

    def _rival_pick(self, room, s, cat, who=None):
        """The table's picker chose (or ran out of time and got the crowned player's weakest category)."""
        seat = s["turn"]
        s["picker"] = None
        self._ask(room, s, cat)
        if who is None:
            self._log(s, f"Time's up: the Crown question is from {self.seat_name(room, s, seat)}'s weakest category, "
                         f"{self._cat_name(cat)}.", "win")
        else:
            self._log(s, f"{who} picked {self._cat_name(cat)} for {self.seat_name(room, s, seat)}'s Crown question.", "win")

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
        if action == "rivalpick":
            # The table picks the Crown question's category ("crown" option = table)
            if s["phase"] != "rivalpick":
                return "There's no Crown category to pick right now."
            if seat != s.get("picker"):
                return f"{self.seat_name(room, s, s.get('picker'))} picks this one."
            cat = data.get("cat")
            if cat not in KEYS:
                return "Pick a category."
            self._rival_pick(room, s, cat, self.seat_name(room, s, seat))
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
            self._ask(room, s, cat, picked=True)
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
                    right = random.random() < self._bot_chance(s, q)
                    s["guesses"][str(i)] = q["right"] if right else random.choice(
                        [k for k in range(len(q["answers"])) if k != q["right"]])
        if s["phase"] == "question" and now >= s["until"]:
            self._answer(room, s, s["turn"], None)
            return True
        if s["phase"] == "rivalpick" and now >= (s.get("until") or 0):
            self._rival_pick(room, s, self._weakest(s, s["turn"]))
            return True
        if s["phase"] == "reveal" and s.get("settle") and now >= s["settle"]["at"]:
            self._settle(s)
            return True
        if s["phase"] == "reveal" and now >= s["until"]:
            self._after_reveal(room, s)
            return True
        return super().tick(room, now)

    def bot_seat(self, room, s):
        if s.get("phase") == "reveal":
            return None
        if s.get("phase") == "rivalpick":            # a bot picking someone else's Crown category
            p = s.get("picker")
            ok = isinstance(p, int) and 0 <= p < len(s["seats"]) and self.is_bot(room, s["seats"][p])
            return p if ok else None
        return super().bot_seat(room, s)

    def _bot_chance(self, s, q):
        """How likely a bot is to get this question right: its skill, pulled towards how ACE did on it."""
        skill = BOT_SKILL.get(s["options"].get("bots"), BOT_RIGHT)
        rate = right_rate(q["q"])
        if rate is not None:
            skill += (rate - 0.6) * 0.6
        elif q.get("hard"):
            skill -= 0.15
        return min(0.95, max(0.1, skill))

    def stand_in_move(self, room, s, seat):
        """Someone's away: roll, move and pick for them, but let the answer clock run out (no free gems)."""
        if s["phase"] == "question":
            return "Their answer clock is running."
        return self.bot_move(room, s, seat)

    def bot_move(self, room, s, seat):
        phase = s["phase"]
        if phase == "rivalpick":                       # give them the category they're worst at
            return self.play(room, s, seat, "rivalpick", {"cat": self._weakest(s, s["turn"])})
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
            if random.random() < self._bot_chance(s, q):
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
        if s.get("fast_gems") and not self.has_all(s, seat):
            colours = [n for n in ends if KIND[n] in missing]     # fast gems: any square of a colour still needed
            if colours:
                return random.choice(colours)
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
            qv = {"cat": q["cat"], "q": q["q"], "answers": q["answers"], "vault": q["vault"], "final": s["final"],
                  "gem": q.get("gem", q["vault"]), "hard": q.get("hard", False)}
            if phase == "reveal":
                qv["right"] = q["right"]
                qv["rate"] = q.get("rate")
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
            "streak": s.get("streak"), "picker": s.get("picker"),
            "fastGems": s.get("fast_gems", False), "tablePicks": s.get("table_picks", False),
        })
        if s["over"]:
            out["awards"] = self._awards(room, s)
        return out

    def _awards(self, room, s):
        """End-of-game awards: [{"title", "who", "what"}], only the ones somebody actually earned."""
        n = len(s["seats"])
        out = []
        best = max(s.get("best_streak") or [0])
        if best >= 2:
            who = [i for i in range(n) if s["best_streak"][i] == best]
            out.append({"title": "Hot streak", "who": who, "what": f"{best} right in a row"})
        fast = [(t, i) for i, t in enumerate(s.get("fastest") or []) if t is not None]
        if fast:
            t, i = min(fast)
            out.append({"title": "Quickest draw", "who": [i], "what": f"right in {t:.1f} s"})
        top = max(s.get("along") or [0])
        if top:
            who = [i for i in range(n) if s["along"][i] == top]
            out.append({"title": "Armchair expert", "who": who, "what": f"{top} play-along guesses right"})
        cracked = [(c["rate"], i, c["q"]) for i, c in enumerate(s.get("cracked") or []) if c]
        if cracked:
            rate, i, text = min(cracked)
            out.append({"title": "Toughest nut cracked", "who": [i],
                        "what": f"only {round(rate * 100)}% of ACE get this: {text}"})
        return out

    def view(self, room, pid):
        out = super().view(room, pid)
        s = room.state
        if not s["started"] or s["over"]:              # the ACE brains board shows in the lobby and after a game
            out["records"] = records_view(pid)
        return out
