"""ACE Big Board rules for live rooms: a buzzer quiz show played on a board of 6 categories x 5 clues.

The screen shows an answer ("This planet is known as the Red Planet") and players buzz in and
reply with the question ("What is Mars?"). Typing just "Mars" is fine: the judge is lenient about
the "What is" part, spelling slips, articles, plurals, numbers and surnames.

A show: the Big Board (values 200 to 1000, one Double Down hidden), the Double Board (400 to 2000,
two Double Downs), then the Final Board: everyone with points secretly bets some or all of them
on one last clue. The player in control picks a clue; after the clue has been on screen long
enough to read, the buzzers open and the quickest player answers. Right: you win the value and
pick next. Wrong: you lose the value and the others can buzz. A Double Down is only for the
player who found it, for a bet of their choice.

Clues live in bigboard/clues.txt (one category per "== Name ==" block, five difficulty levels).
"""
import os
import random
import re
import time
import unicodedata

from .base import SeatedGame
from .paths import game_dir
from . import showbook

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CLUES_TXT = os.path.join(game_dir("bigboard"), "clues.txt")

COLS = 6
ROWS = 5
INTRO_SECONDS = 3.5
REVEAL_SECONDS = 4.5
PICK_SECONDS = 25
WAGER_SECONDS = 25
FINAL_WAGER_SECONDS = 35
FINAL_ANSWER_SECONDS = 40
FINAL_STEP_SECONDS = 4.5
SETTLE_SECONDS = 0.3      # buzzes that land this close together are sorted by each player's own reaction time
REBUZZ_SECONDS = 6
BOT_RIGHT = [0.85, 0.75, 0.62, 0.5, 0.38]


# ---- The clue bank ----------------------------------------------------------------------------
def _split_alts(text):
    return [a.strip() for a in text.split(";") if a.strip()]


def _answer(raw, ask):
    """'who: Ada Lovelace' -> ('Ada Lovelace', 'Who is'); the category's ask word is the default."""
    m = re.match(r"\s*(who|what|are|whoare):\s*(.*)$", raw, re.I)
    if m:
        ask = m.group(1).lower()
        raw = m.group(2)
    lead = {"who": "Who is", "what": "What is", "are": "What are", "whoare": "Who are"}.get(ask, "What is")
    return raw.strip(), lead


_cache = {"mtime": None, "bank": None}


def load_bank():
    """{"cats": [{name, ask, levels: {1: [clue, ...], ...}}], "final": [clue, ...]}. Cached until the file changes."""
    try:
        mtime = os.path.getmtime(CLUES_TXT)
    except OSError:
        return {"cats": [], "final": []}
    if _cache["mtime"] == mtime:
        return _cache["bank"]
    cats, final, cur = [], [], None
    with open(CLUES_TXT, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            m = re.match(r"^==\s*(.+?)\s*(?:\|\s*(\w+)\s*)?==$", line)
            if m:
                if m.group(1).upper() == "FINAL":
                    cur = "final"
                else:
                    cur = {"name": m.group(1), "ask": (m.group(2) or "what").lower(), "levels": {}}
                    cats.append(cur)
                continue
            parts = [p.strip() for p in line.split("|")]
            if cur == "final":
                if len(parts) >= 3:
                    ans, lead = _answer(parts[2], "what")
                    final.append({"cat": parts[0], "q": parts[1], "a": ans, "lead": lead,
                                  "alts": _split_alts(parts[3]) if len(parts) > 3 else []})
                continue
            if cur is None or len(parts) < 3 or not parts[0].isdigit():
                continue
            level = max(1, min(ROWS, int(parts[0])))
            ans, lead = _answer(parts[2], cur["ask"])
            cur["levels"].setdefault(level, []).append(
                {"q": parts[1], "a": ans, "lead": lead, "alts": _split_alts(parts[3]) if len(parts) > 3 else []})
    cats = [c for c in cats if all(c["levels"].get(lv) for lv in range(1, ROWS + 1))]
    bank = {"cats": cats, "final": final}
    _cache.update(mtime=mtime, bank=bank)
    return bank


# ---- The judge ----------------------------------------------------------------------------------
NUMBERS = {w: str(i) for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
    "sixteen seventeen eighteen nineteen twenty".split())}
NUMBERS.update({"thirty": "30", "forty": "40", "fifty": "50", "sixty": "60", "seventy": "70", "eighty": "80",
                "ninety": "90", "hundred": "100", "thousand": "1000", "first": "1", "second": "2", "third": "3"})
LEAD = re.compile(r"^(?:(?:what|who|whom|where|when|which)(?:s| is| are| was| were| be)?|its|it is|thats|is|are|was|were)\s+")
ARTICLE = re.compile(r"^(?:the|a|an)\s+")
TITLES = {"king", "queen", "saint", "st", "sir", "pope", "emperor", "captain", "lord", "lady", "prince", "princess",
          "doctor", "dr", "mount", "mt", "lake", "cape"}
ROMAN = {"ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6", "vii": "7", "viii": "8", "ix": "9", "x": "10",
         "xi": "11", "xii": "12", "xiii": "13", "xiv": "14", "xv": "15", "xvi": "16"}
ABBR = {"mt": "mount", "st": "saint", "dr": "doctor", "fourth": "4", "fifth": "5", "sixth": "6", "seventh": "7",
        "eighth": "8", "ninth": "9", "tenth": "10", "1st": "1", "2nd": "2", "3rd": "3"}
STOP = {"the", "a", "an", "of", "and", "in", "on", "to", "for", "at", "de", "la", "le", "von", "van", "da", "di"}


def norm(text):
    t = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode().lower()
    t = t.replace("&", " and ").replace("'", "").replace("-", " ").replace(".", "")
    t = re.sub(r"[^a-z0-9 ]+", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    for _ in range(3):
        t2 = ARTICLE.sub("", LEAD.sub("", t))
        if t2 == t:
            break
        t = t2
    words = [ROMAN.get(w, w) if i else w for i, w in enumerate(t.split())]
    words = [ABBR.get(w, w) for w in words]
    words = [re.sub(r"^(\d+)(?:st|nd|rd|th)$", r"\1", NUMBERS.get(w, w)) for w in words]
    return " ".join(words)


def _sing(w):
    if len(w) > 4 and w.endswith("ies"):
        return w[:-3] + "y"
    if len(w) > 4 and w.endswith("es") and w[-3] in "sxz":
        return w[:-2]
    if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        return w[:-1]
    return w


def _lev(a, b, cap):
    if abs(len(a) - len(b)) > cap:
        return cap + 1
    # Edit distance where swapping two neighbouring letters counts as one slip.
    pp, prev = None, list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            d = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb))
            if pp is not None and j > 1 and ca == b[j - 2] and a[i - 2] == cb:
                d = min(d, pp[j - 2] + 1)
            cur.append(d)
        if min(cur) > cap:
            return cap + 1
        pp, prev = prev, cur
    return prev[-1]


def _slack(n):
    return 0 if n <= 4 else 1 if n <= 9 else 2 if n <= 14 else 3


def _close(a, b):
    if a == b or _sing(a) == _sing(b):
        return True
    if a.isdigit() or b.isdigit():
        return False
    return _lev(a, b, _slack(len(b))) <= _slack(len(b))


def _variants(answer):
    """The answer, plus the answer without any (optional part) and with it kept."""
    out = {re.sub(r"[()]", "", answer), re.sub(r"\([^)]*\)", "", answer)}
    return [norm(v) for v in out if norm(v)]


def judge(typed, answer, alts=(), who=False):
    t = norm(typed)
    if not t:
        return False
    tw = t.split()
    for full in [answer] + list(alts):
        for a in _variants(full):
            aw = a.split()
            if t == a or t.replace(" ", "") == a.replace(" ", ""):
                return True
            if " ".join(_sing(w) for w in tw) == " ".join(_sing(w) for w in aw):
                return True
            if _lev(t.replace(" ", ""), a.replace(" ", ""), _slack(len(a))) <= _slack(len(a)) and not any(ch.isdigit() for ch in a):
                return True
            key = [w for w in aw if w not in STOP and w not in TITLES] or [w for w in aw if w not in STOP] or aw
            # Every important word of the answer is there (with slips), and not much else.
            if len(tw) <= len(aw) + (1 if len(key) == 1 else 3) and all(any(_close(x, w) for x in tw) for w in key):
                return True
            # People: the surname is enough ("Einstein" for Albert Einstein).
            if who and len(aw) >= 2 and aw[0] not in TITLES and len(aw[-1]) >= 4 and len(tw) == 1 and _close(tw[0], aw[-1]):
                return True
    return False


# ---- The game -----------------------------------------------------------------------------------
class BigBoard(SeatedGame):
    id = "bigboard"
    name = "ACE Big Board"
    min_players = 1
    max_players = 8
    late_join = True
    bots = True
    lobby_text = "Take a seat (1 to 8 players), then the leader starts the show."
    options = {
        "length": [("full", "Full show: two boards + Final"), ("single", "Quick show: one board + Final")],
        "buzz": [("7", "7 seconds to buzz in"), ("5", "5 seconds"), ("10", "10 seconds")],
        "answer": [("15", "15 seconds to answer"), ("10", "10 seconds"), ("20", "20 seconds"), ("30", "30 seconds")],
    }

    # ---- Setup ----------------------------------------------------------------------------------
    def begin(self, room, s):
        bank = load_bank()
        need = COLS * (2 if s["options"]["length"] == "full" else 1)
        if len(bank["cats"]) < need:
            return f"There aren't enough complete categories in bigboard/clues.txt (need {need})."
        cats = showbook.fresh("bigboard", bank["cats"], key=lambda c: c["name"].lower(), want=need)
        random.shuffle(cats)
        final = (showbook.fresh("bigboard-final", bank["final"], key=lambda f: f["q"].lower(), want=1) or [None])[0]
        showbook.mark("bigboard", [c["name"].lower() for c in cats])
        if final:
            showbook.mark("bigboard-final", [final["q"].lower()])
        s.update({
            "scores": {pid: 0 for pid in s["seats"]}, "right": {}, "wrong": {},
            "rounds": [cats[i:i + COLS] for i in range(0, need, COLS)],
            "final_clue": final, "round": 0, "board": None, "control": random.choice(s["seats"]),
            "phase": "intro", "until": time.time() + INTRO_SECONDS, "clue": None, "buzzer": None, "locked": [],
            "responses": [], "typing": "", "buzzes": [], "settle": None, "open_at": None, "wager": None,
            "final": None, "bot_plan": {}, "last_right": None, "n": 0,
        })
        self._deal(s, 0)
        self._log(s, f"The show begins! {self.seat_name_pid(room, s['control'])} picks first.", "go")
        return None

    def seat_name_pid(self, room, pid):
        return room.players.get(pid, {}).get("name", "Someone")

    def _deal(self, s, r):
        mult = r + 1
        board = []
        for cat in s["rounds"][r]:
            clues = []
            for lv in range(1, ROWS + 1):
                c = random.choice(cat["levels"][lv])
                clues.append({**c, "value": 200 * lv * mult, "level": lv, "used": False, "dd": False})
            board.append({"name": cat["name"], "ask": cat["ask"], "clues": clues})
        # Double Downs hide mostly in the lower, pricier rows, never two in one category.
        spots = [(c, row) for c in range(COLS) for row in range(1, ROWS)]
        weights = [{1: 1, 2: 3, 3: 4, 4: 3}[row] for _, row in spots]
        picked = []
        while len(picked) < (1 if r == 0 else 2):
            spot = random.choices(spots, weights)[0]
            if all(spot[0] != p[0] for p in picked):
                picked.append(spot)
        for c, row in picked:
            board[c]["clues"][row]["dd"] = True
        s["board"] = board
        s["round"] = r

    def joined(self, room, s, pid):
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
            s["scores"].setdefault(pid, 0)
            self._log(s, f"{self.seat_name_pid(room, pid)} joined the show.")

    def _players(self, room, s):
        return [pid for pid in s["seats"] if room.players.get(pid, {}).get("role") == "player"]

    def _here(self, room, s):
        return [pid for pid in self._players(room, s) if self.present(room, pid)]

    def _top_value(self, s):
        return 1000 * (s["round"] + 1)

    # ---- Picking a clue ---------------------------------------------------------------------------
    def _to_pick(self, room, s):
        left = [cl for col in s["board"] for cl in col["clues"] if not cl["used"]]
        if left:
            s["phase"] = "pick"
            s["until"] = time.time() + PICK_SECONDS
            return
        if s["round"] + 1 < len(s["rounds"]):
            self._deal(s, s["round"] + 1)
            here = self._here(room, s) or self._players(room, s)
            if here:                                     # everyone may have stepped out to watch
                low = min(s["scores"].get(p, 0) for p in here)
                s["control"] = random.choice([p for p in here if s["scores"].get(p, 0) == low])
            s["phase"] = "intro"
            s["until"] = time.time() + INTRO_SECONDS
            self._log(s, f"On to the Double Board! Every value is doubled. {self.seat_name_pid(room, s['control'])} "
                         "picks first.", "go")
            return
        self._start_final(room, s)

    def _pick(self, room, s, c, row):
        clue = s["board"][c]["clues"][row]
        if clue["used"]:
            return "That clue has already been played."
        clue["used"] = True
        s["n"] += 1
        s["clue"] = {"c": c, "r": row}
        s["responses"] = []
        s["locked"] = []
        s["buzzer"] = None
        s["typing"] = ""
        s["buzzes"] = []
        s["settle"] = None
        s["bot_plan"] = {}
        s["last_right"] = None
        now = time.time()
        cat = s["board"][c]["name"]
        if clue["dd"]:
            s["phase"] = "dd_wager"
            s["wager"] = None
            s["until"] = now + WAGER_SECONDS
            self._log(s, f"{self.seat_name_pid(room, s['control'])} found a Double Down in {cat}!", "win")
            return None
        s["phase"] = "read"
        s["until"] = now + self._read_time(clue["q"])
        self._log(s, f"{self.seat_name_pid(room, s['control'])}: {cat} for {clue['value']}.")
        return None

    @staticmethod
    def _read_time(text):
        return max(2.5, min(7.0, 1.2 + len(text) * 0.05))

    def _cur(self, s):
        k = s.get("clue")
        return s["board"][k["c"]]["clues"][k["r"]] if k else None

    def _auto_pick(self, room, s):
        free = [(c, r) for c in range(COLS) for r in range(ROWS) if not s["board"][c]["clues"][r]["used"]]
        low = min(r for _, r in free)
        c, r = random.choice([f for f in free if f[1] == low])
        self._pick(room, s, c, r)

    # ---- Buzzing and answering ------------------------------------------------------------------
    def _open_buzzers(self, s, seconds):
        now = time.time()
        s["phase"] = "buzz"
        s["open_at"] = now
        s["until"] = now + seconds
        s["buzzes"] = []
        s["settle"] = None

    def _can_buzz(self, room, s, pid):
        return pid in self._players(room, s) and pid not in s["locked"]

    def _buzz(self, room, s, pid, reaction):
        now = time.time()
        if any(b[0] == pid for b in s["buzzes"]):
            return None
        elapsed = now - s["open_at"]
        try:
            reaction = float(reaction)
        except (TypeError, ValueError):
            reaction = elapsed
        reaction = max(0.05, min(reaction, elapsed))        # never quicker than possible, never slower than arrival
        s["buzzes"].append((pid, reaction))
        if s["settle"] is None:
            s["settle"] = now + SETTLE_SECONDS
        return None

    def _settle(self, room, s):
        pid = min(s["buzzes"], key=lambda b: b[1])[0]
        s["buzzes"] = []
        s["settle"] = None
        s["buzzer"] = pid
        s["typing"] = ""
        s["phase"] = "answer"
        s["until"] = time.time() + int(s["options"]["answer"])
        s["answer_from"] = time.time()

    def _respond(self, room, s, pid, text):
        clue = self._cur(s)
        text = str(text or "").strip()[:80]
        dd = s["phase"] == "answer" and clue["dd"]
        stake = s["wager"] if dd else clue["value"]
        ok = judge(text, clue["a"], clue["alts"], who=clue["lead"].startswith("Who"))
        delta = stake if ok else -stake
        s["scores"][pid] = s["scores"].get(pid, 0) + delta
        (s["right"] if ok else s["wrong"])[pid] = (s["right"] if ok else s["wrong"]).get(pid, 0) + 1
        s["responses"].append({"pid": pid, "text": text, "right": ok, "delta": delta, "fixed": False})
        s["typing"] = ""
        name = self.seat_name_pid(room, pid)
        said = f'"{text}"' if text else "nothing"
        if ok:
            s["control"] = pid
            s["last_right"] = pid
            self._log(s, f"{name} said {said}: right! +{stake}", "good")
            self._reveal(room, s)
            return None
        self._log(s, f"{name} said {said}: wrong. -{stake}", "bad")
        if dd:
            self._reveal(room, s)
            return None
        s["locked"].append(pid)
        if any(self._can_buzz(room, s, p) and self.present(room, p) for p in self._players(room, s)):
            self._open_buzzers(s, min(REBUZZ_SECONDS, int(s["options"]["buzz"])))
        else:
            self._reveal(room, s)
        return None

    def _reveal(self, room, s):
        s["phase"] = "reveal"
        s["buzzer"] = None
        s["until"] = time.time() + REVEAL_SECONDS
        if not any(r["right"] for r in s["responses"]):
            clue = self._cur(s)
            self._log(s, f"It was: {clue['lead']} {clue['a']}?")

    # ---- Double Down ------------------------------------------------------------------------------
    def _max_wager(self, s, pid):
        return max(s["scores"].get(pid, 0), self._top_value(s))

    def _set_wager(self, room, s, amount):
        pid = s["control"]
        top = self._max_wager(s, pid)
        try:
            amount = int(amount)
        except (TypeError, ValueError):
            return "Type a number to bet."
        if not 5 <= amount <= top:
            return f"Bet between 5 and {top}."
        s["wager"] = amount
        s["phase"] = "answer"
        s["buzzer"] = pid
        s["typing"] = ""
        clue = self._cur(s)
        s["until"] = time.time() + int(s["options"]["answer"]) + self._read_time(clue["q"])
        s["answer_from"] = time.time()
        self._log(s, f"{self.seat_name_pid(room, pid)} bets {amount}.")
        return None

    # ---- Final Board ------------------------------------------------------------------------------
    def _start_final(self, room, s):
        fc = s["final_clue"]
        eligible = [p for p in self._players(room, s) if s["scores"].get(p, 0) > 0]
        if not fc or not eligible:
            self._end(room, s, "Nobody has any points to bet, so there's no Final Board." if fc else "")
            return
        s["final"] = {"cat": fc["cat"], "players": eligible, "wagers": {}, "answers": {}, "order": [], "step": -1,
                      "judged": {}}
        s["phase"] = "final_wager"
        s["clue"] = None
        s["until"] = time.time() + FINAL_WAGER_SECONDS
        self._log(s, f"Final Board! The category is {fc['cat']}. Place your bets.", "go")

    def _final_waiting(self, room, s):
        """Final Board players the show waits for: still seated (not moved to watching) and here."""
        seated = self._players(room, s)
        return [p for p in s["final"]["players"] if p in seated and self.present(room, p)]

    def _final_answer_phase(self, room, s):
        f = s["final"]
        for p in f["players"]:
            f["wagers"].setdefault(p, 0)
        s["phase"] = "final_answer"
        s["until"] = time.time() + FINAL_ANSWER_SECONDS

    def _final_reveal_phase(self, room, s):
        f = s["final"]
        fc = s["final_clue"]
        f["order"] = sorted(f["players"], key=lambda p: (s["scores"].get(p, 0), random.random()))
        for p in f["players"]:
            f["judged"][p] = judge(f["answers"].get(p, ""), fc["a"], fc["alts"], who=fc["lead"].startswith("Who"))
        f["step"] = -1
        s["phase"] = "final_reveal"
        s["until"] = time.time() + 1.5

    def _final_step(self, room, s):
        f = s["final"]
        f["step"] += 1
        if f["step"] >= len(f["order"]):
            fc = s["final_clue"]
            self._log(s, f"The answer was: {fc['lead']} {fc['a']}?")
            self._end(room, s)
            return
        p = f["order"][f["step"]]
        ok = f["judged"][p]
        w = f["wagers"].get(p, 0)
        s["scores"][p] = s["scores"].get(p, 0) + (w if ok else -w)
        text = f["answers"].get(p, "")
        self._log(s, f"{self.seat_name_pid(room, p)} wrote \"{text or '...'}\" and bet {w}: "
                     f"{'right' if ok else 'wrong'}.", "good" if ok else "bad")
        s["until"] = time.time() + FINAL_STEP_SECONDS

    def _end(self, room, s, note=""):
        s["phase"] = "done"
        players = self._players(room, s) or list(s["scores"])
        top = max((s["scores"].get(p, 0) for p in players), default=0)
        winners = [p for p in players if s["scores"].get(p, 0) == top]
        s["winners"] = winners
        names = " and ".join(self.seat_name_pid(room, p) for p in winners)
        showbook.save_show("bigboard", room, s, {p: s["scores"].get(p, 0) for p in players},
                           winners if top > 0 else [])
        if note:
            self._log(s, note)
        self.finish(s, winners[0] if winners else None,
                    f"{names} {'win' if len(winners) > 1 else 'wins'} the show with {top:,}!" if winners else "Show over.")

    # ---- Actions ----------------------------------------------------------------------------------
    def handle(self, room, pid, action, data):
        if action == "override":
            return self._override(room, pid, data)
        return super().handle(room, pid, action, data)

    def _override(self, room, pid, data):
        """The leader rules a 'wrong' answer right after all (a typo the judge missed)."""
        s = room.state
        if not room.is_host(pid):
            return "Only the leader can overrule the judge."
        if not self.in_game(s):
            return "There's no game on."
        tid = str(data.get("player", ""))
        if s["phase"] == "final_reveal":
            f = s["final"]
            shown = f["order"][:f["step"] + 1]
            if tid not in shown or f["judged"].get(tid):
                return "There's nothing to overrule for that player."
            f["judged"][tid] = True
            s["scores"][tid] = s["scores"].get(tid, 0) + 2 * f["wagers"].get(tid, 0)
            if f["step"] >= len(f["order"]) - 1:          # the last reveal: the winner may have changed
                s["until"] = max(s["until"], time.time() + 2.5)
        elif s["phase"] == "reveal":
            r = next((r for r in s["responses"] if r["pid"] == tid and not r["right"]), None)
            if not r:
                return "There's nothing to overrule for that player."
            r["right"] = r["fixed"] = True
            s["scores"][tid] = s["scores"].get(tid, 0) - 2 * r["delta"]
            s["wrong"][tid] = max(0, s["wrong"].get(tid, 0) - 1)
            s["right"][tid] = s["right"].get(tid, 0) + 1
            r["delta"] = -r["delta"]
            s["control"] = tid
            s["until"] = max(s["until"], time.time() + 2.5)
        else:
            return "You can overrule the judge once the answer is shown."
        self._log(s, f"[Leader] {self.seat_name_pid(room, pid)} ruled {self.seat_name_pid(room, tid)}'s answer right.",
                  "admin")
        return None

    def play(self, room, s, pid, action, data):
        phase = s["phase"]
        if pid not in s["seats"] or room.players.get(pid, {}).get("role") != "player":
            return "You're watching. Take a seat to play."
        if action == "pick":
            if phase != "pick":
                return "It's not time to pick a clue."
            if pid != s["control"]:
                return f"{self.seat_name_pid(room, s['control'])} is picking."
            try:
                c, r = int(data.get("c")), int(data.get("r"))
            except (TypeError, ValueError):
                return "Pick a clue."
            if not (0 <= c < COLS and 0 <= r < ROWS):
                return "Pick a clue."
            return self._pick(room, s, c, r)
        if action == "buzz":
            if phase == "read":
                return "Too early! Wait for the buzzers to light up."
            if phase != "buzz":
                return None
            if pid in s["locked"]:
                return "You've had your go at this one."
            return self._buzz(room, s, pid, data.get("reaction"))
        if action == "typing":
            if phase in ("answer",) and pid == s["buzzer"]:
                s["typing"] = str(data.get("text") or "")[:80]
            return None
        if action == "respond":
            if phase != "answer" or pid != s["buzzer"]:
                return "It's not your turn to answer."
            return self._respond(room, s, pid, data.get("text"))
        if action == "wager":
            if phase == "dd_wager":
                if pid != s["control"]:
                    return "Only the player who found the Double Down bets."
                return self._set_wager(room, s, data.get("amount"))
            if phase == "final_wager":
                f = s["final"]
                if pid not in f["players"]:
                    return "You need points above zero to play the Final Board."
                try:
                    amount = int(data.get("amount"))
                except (TypeError, ValueError):
                    return "Type a number to bet."
                top = s["scores"].get(pid, 0)
                if not 0 <= amount <= top:
                    return f"Bet between 0 and {top}."
                f["wagers"][pid] = amount
                if all(p in f["wagers"] for p in self._final_waiting(room, s)):
                    self._final_answer_phase(room, s)
                return None
            return "There's nothing to bet on right now."
        if action == "final":
            if phase != "final_answer":
                return "The Final Board isn't open."
            f = s["final"]
            if pid not in f["players"]:
                return "You're not in the Final Board."
            if pid in f.get("locked", []):
                return None                              # locked in: a late typing save can't change it
            f["answers"][pid] = str(data.get("text") or "").strip()[:80]
            if data.get("lock"):
                f.setdefault("locked", []).append(pid)
            if all(p in f.get("locked", []) for p in self._final_waiting(room, s)):
                self._final_reveal_phase(room, s)
            return None
        return "Unknown action."

    def skip(self, room, s):
        phase = s["phase"]
        if phase == "pick":
            self._auto_pick(room, s)
        elif phase == "dd_wager":
            self._set_wager(room, s, self._cur(s)["value"])
        elif phase in ("read", "buzz"):
            self._reveal(room, s)
        elif phase == "answer":
            self._respond(room, s, s["buzzer"], s.get("typing", ""))
        elif phase == "final_wager":
            self._final_answer_phase(room, s)
        elif phase == "final_answer":
            self._final_reveal_phase(room, s)
        else:
            return "Nothing to skip right now."
        return None

    def skip_label(self, room, s):
        return {"pick": "the pick", "dd_wager": "the bet", "read": "the clue", "buzz": "the clue",
                "answer": "the answer", "final_wager": "the Final bets", "final_answer": "the Final answers"
                }.get(s["phase"], "a step")

    # ---- Clock and bots -----------------------------------------------------------------------------
    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        phase = s["phase"]
        if self._bots(room, s, now):
            return True
        if phase == "buzz" and s["settle"] and now >= s["settle"]:
            self._settle(room, s)
            return True
        until = s.get("until")
        if until is None or now < until:
            return False
        if phase == "intro":
            s["phase"] = "pick"
            s["until"] = now + PICK_SECONDS
        elif phase == "pick":
            self._log(s, f"{self.seat_name_pid(room, s['control'])} took too long, so the board picks.")
            self._auto_pick(room, s)
        elif phase == "dd_wager":
            self._set_wager(room, s, min(self._cur(s)["value"], self._max_wager(s, s["control"])))
        elif phase == "read":
            if self._here(room, s):
                self._open_buzzers(s, int(s["options"]["buzz"]))
            else:
                self._reveal(room, s)
        elif phase == "buzz":
            if s["buzzes"]:
                self._settle(room, s)
            else:
                if not s["responses"]:
                    self._log(s, "Nobody buzzed in.")
                self._reveal(room, s)
        elif phase == "answer":
            self._respond(room, s, s["buzzer"], s.get("typing", ""))
        elif phase == "reveal":
            s["clue"] = None
            s["responses"] = []
            self._to_pick(room, s)
        elif phase == "final_wager":
            self._final_answer_phase(room, s)
        elif phase == "final_answer":
            self._final_reveal_phase(room, s)
        elif phase == "final_reveal":
            self._final_step(room, s)
        return True

    def _bot_wrong(self, s, clue):
        others = [cl["a"] for col in s["board"] for cl in col["clues"] if cl is not clue]
        return random.choice(others) if others else "No idea"

    def _bots(self, room, s, now):
        bots = [p for p in self._players(room, s) if self.is_bot(room, p)]
        if not bots:
            return False
        phase = s["phase"]
        plan = s["bot_plan"]
        if phase == "pick" and s["control"] in bots:
            if plan.get("pick_at") is None:
                plan["pick_at"] = now + random.uniform(2.2, 3.2)
            elif now >= plan["pick_at"]:
                plan.pop("pick_at")
                free = [(c, r) for c in range(COLS) for r in range(ROWS) if not s["board"][c]["clues"][r]["used"]]
                c, r = random.choice(free)
                self._pick(room, s, c, r)
                return True
            return False
        if phase == "dd_wager" and s["control"] in bots:
            if now - (s["until"] - WAGER_SECONDS) > 2:
                top = self._max_wager(s, s["control"])
                self._set_wager(room, s, max(5, min(top, random.choice([top // 2, top // 3, self._cur(s)["value"]]))))
                return True
            return False
        if phase == "buzz":
            clue = self._cur(s)
            changed = False
            for b in bots:
                if b in s["locked"]:
                    continue
                key = f"buzz:{b}:{len(s['responses'])}"
                if key not in plan:
                    p_go = 0.55 if not s["responses"] else 0.35
                    plan[key] = now + random.uniform(0.5, 3.0) if random.random() < p_go else -1
                if plan[key] > 0 and now >= plan[key]:
                    plan[key] = -1
                    self._buzz(room, s, b, now - s["open_at"])
                    changed = True
            return changed
        if phase == "answer" and s["buzzer"] in bots:
            if now - s.get("answer_from", now) > 2.2:
                clue = self._cur(s)
                right = random.random() < BOT_RIGHT[clue["level"] - 1]
                self._respond(room, s, s["buzzer"], clue["a"] if right else self._bot_wrong(s, clue))
                return True
            return False
        if phase == "final_wager":
            f = s["final"]
            changed = False
            for b in bots:
                if b in f["players"] and b not in f["wagers"]:
                    f["wagers"][b] = random.randint(0, s["scores"].get(b, 0))
                    changed = True
            if changed and all(p in f["wagers"] for p in self._final_waiting(room, s)):
                self._final_answer_phase(room, s)
            return changed
        if phase == "final_answer":
            f = s["final"]
            fc = s["final_clue"]
            if now - (s["until"] - FINAL_ANSWER_SECONDS) < 6:
                return False
            changed = False
            for b in bots:
                if b in f["players"] and b not in f.get("locked", []):
                    f["answers"][b] = fc["a"] if random.random() < 0.45 else "No idea"
                    f.setdefault("locked", []).append(b)
                    changed = True
            if changed and all(p in f.get("locked", []) for p in self._final_waiting(room, s)):
                self._final_reveal_phase(room, s)
            return changed
        return False

    # ---- View -----------------------------------------------------------------------------------------
    def game_view(self, room, s, pid):
        if not s["started"]:
            bank = load_bank()
            return {"bank": {"cats": len(bank["cats"]), "final": len(bank["final"])}, **showbook.view("bigboard", s)}
        phase = s["phase"]
        now = time.time()
        board = [{"name": col["name"],
                  "clues": [{"value": cl["value"], "used": cl["used"]} for cl in col["clues"]]}
                 for col in s["board"]]
        clue = self._cur(s)
        cv = None
        if clue and phase not in ("pick", "intro"):
            k = s["clue"]
            cv = {"c": k["c"], "r": k["r"], "cat": s["board"][k["c"]]["name"], "value": clue["value"], "dd": clue["dd"]}
            if phase != "dd_wager":
                cv["q"] = clue["q"]
            if phase == "reveal" or s["over"]:
                cv["answer"] = f"{clue['lead']} {clue['a']}?"
        players = self._players(room, s)
        out = {
            "phase": phase, "round": s["round"], "rounds": len(s["rounds"]), "board": board, "clue": cv,
            "control": s["control"], "buzzer": s["buzzer"], "locked": s["locked"], "typing": s["typing"],
            "responses": s["responses"], "wager": s["wager"] if phase != "dd_wager" else None,
            "scores": {p: s["scores"].get(p, 0) for p in s["seats"]},
            "contestants": players, "n": s["n"],
            "remaining": max(0.0, round(s["until"] - now, 2)) if s.get("until") else None,
            "limit": {"buzz": int(s["options"]["buzz"]), "answer": int(s["options"]["answer"]), "pick": PICK_SECONDS,
                      "wager": WAGER_SECONDS, "final_wager": FINAL_WAGER_SECONDS,
                      "final_answer": FINAL_ANSWER_SECONDS}.get(phase.replace("dd_", ""), None),
            "maxWager": self._max_wager(s, s["control"]) if phase == "dd_wager" else None,
            "winners": s.get("winners", []), "right": s["right"], "wrong": s["wrong"],
            "buzzed": [b[0] for b in s["buzzes"]] if pid in [b[0] for b in s["buzzes"]] else [],
        }
        f = s.get("final")
        if f:
            fc = s["final_clue"]
            fv = {"cat": f["cat"], "players": f["players"], "bet": sorted(f["wagers"]),
                  "locked": f.get("locked", []), "myWager": f["wagers"].get(pid), "myAnswer": f["answers"].get(pid)}
            if phase in ("final_answer", "final_reveal", "done"):
                fv["q"] = fc["q"]
            if phase in ("final_reveal", "done"):
                shown = f["order"][:f["step"] + 1] if phase == "final_reveal" else f["order"]
                fv["order"] = f["order"]
                fv["shown"] = [{"pid": p, "text": f["answers"].get(p, ""), "wager": f["wagers"].get(p, 0),
                                "right": f["judged"].get(p, False)} for p in shown]
                if phase == "done" or f["step"] >= len(f["order"]) - 1:
                    fv["answer"] = f"{fc['lead']} {fc['a']}?"
            out["final"] = fv
        out.update(showbook.view("bigboard", s))
        return out
