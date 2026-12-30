"""ACE Who Am I? rules for live rooms.

Everyone gets a secret card "stuck to their head": every other player can see it, you can't. On your
turn you ask yes/no questions out loud on the call (and can type them so they show on screen); the
others answer with Yes / No / Maybe buttons, and the majority answer is the answer. With the classic
rule you keep asking until the answer is No. Type a guess any time on your turn: right and you score,
wrong and your turn ends (unless the others agree it was close enough and press "Count it").

Score for a card: 10 points, plus a bonus of 10 minus the questions you needed (never below 0).
Each wrong guess (-2) and each hint you buy (-3) makes THAT card worth less (a solve is always worth at
least 1), so your score never goes down and a player on 0 can't get hints for free. Fastest solves get a
bonus too: +5 for the first card anyone gets, +3 for the second and +1 for the third. Give up and you see
your card for 0 points.

Other parts:
  * "Fix an answer": the table can correct an answer they got wrong ("Am I real?" was really No). Anyone
    but the card's owner can fix a note on the current card, and it's logged so nobody fixes in secret.
  * "Deal" option: "same" gives everyone a card from the SAME pack each round, so nobody gets an easy famous
    person while someone else gets a mystery kitchen gadget (the most common complaint about the game).
  * No repeats: the room remembers the last cards dealt (RECENT_KEEP), so Play again deals fresh ones.
  * The trail: every finished card (solved, given up, out of turns, left) is kept with its questions, for the
    "How everyone got there" end screen and its awards.

Cards come from whoami/packs.txt, acedle/champions.txt (League champions), acedle/agents.txt
(VALORANT agents), the names of the people in the room ("ACE Clan") and the leader's own list.
"""
import os
import random
import re
import time
import unicodedata

from .base import SeatedGame
from .paths import game_dir
from .filecache import by_mtime

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PACKS_TXT = os.path.join(game_dir("whoami"), "packs.txt")

RESULT_SECONDS = 2.6       # the majority answer stays on screen this long
JUDGE_SECONDS = 8          # after a wrong guess, the others have this long to press "Count it"
SOLVED_SECONDS = 4.5       # the card flips round for everyone
WRONG_POINTS = 2          # each wrong guess takes this off the card you're on
HINT_POINTS = 3            # each hint you buy takes this off the card you're on
MIN_SOLVE = 1              # a solved card is always worth at least this (before the first-solve bonus)
FIRST_BONUS = [5, 3, 1]
MAX_CUSTOM = 300
MAX_NOTES = 30             # questions kept per card (the "What you know" board)
RECENT_KEEP = 400          # cards the room remembers so Play again doesn't deal them again
ANSWERS = ("yes", "no", "maybe")

# Packs that don't live in packs.txt: key -> (name, colour)
EXTRA = {
    "league": ("League champions", "#c89b3c"),
    "valorant": ("VALORANT agents", "#ff4655"),
    "room": ("ACE Clan (people in this room)", "#a78bfa"),
    "custom": ("Your own list", "#ec4899"),
}
ORDER = ["famous", "characters", "gaming", "league", "animals", "food", "things", "jobs", "places", "sport", "minecraft", "skyblock",
         "valorant", "room", "custom"]


def norm(text):
    """Lower case letters and digits only, accents off, a leading "the"/"a"/"an" dropped."""
    t = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"[^a-z0-9 ]+", " ", t.replace("&", " and "))
    t = re.sub(r"\s+", " ", t).strip()
    t = re.sub(r"^(the|a|an) ", "", t)
    return t.replace(" ", "")


def _acedle(file):
    try:
        with open(os.path.join(game_dir("acedle"), file), encoding="utf-8") as f:
            return [line.split("|")[0].strip() for line in f
                    if line.strip() and not line.lstrip().startswith("#") and line.split("|")[0].strip()]
    except OSError:
        return []


@by_mtime(PACKS_TXT, os.path.join(game_dir("acedle"), "champions.txt"), os.path.join(game_dir("acedle"), "agents.txt"))
def load_packs():
    """{key: {"name", "color", "cards": [{"name", "alts"}]}} for every pack that has cards."""
    packs = {}
    cur = None
    try:
        with open(PACKS_TXT, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except OSError:
        lines = []
    for line in lines:
        line = line.strip()
        if line.startswith("##"):
            bits = [b.strip() for b in line[2:].split("|")]
            key = re.sub(r"[^a-z0-9]", "", bits[0].lower())
            if key:
                cur = packs.setdefault(key, {"name": bits[1] if len(bits) > 1 and bits[1] else key,
                                             "color": bits[2] if len(bits) > 2 and bits[2] else "#a78bfa", "cards": []})
            continue
        if not line or line.startswith("#") or cur is None:
            continue
        name, _, alts = line.partition("|")
        name = name.strip()[:40]
        if name:
            cur["cards"].append({"name": name, "alts": [a.strip() for a in alts.split(",") if a.strip()]})
    for key, file in (("league", "champions.txt"), ("valorant", "agents.txt")):
        names = _acedle(file)
        if names:
            packs[key] = {"name": EXTRA[key][0], "color": EXTRA[key][1], "cards": [{"name": n, "alts": []} for n in names]}
    return {k: v for k, v in packs.items() if v["cards"]}


def _lev(a, b, cap):
    """Edit distance, giving up (returns cap + 1) once it's clearly bigger than cap."""
    if abs(len(a) - len(b)) > cap:
        return cap + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        if min(cur) > cap:
            return cap + 1
        prev = cur
    return prev[-1]


def is_right(guess, card):
    """Generous on spelling: exact, any listed spelling, a small typo, the name inside a longer guess
    ("am I Shrek?"), or a person's surname on its own."""
    raw = re.sub(r"^\s*(am i|is it|i am|i'?m|it'?s|are you|is that)\b[\s,:]*", "", str(guess or ""), flags=re.I).rstrip(" ?!.")
    g = norm(raw)
    if not g:
        return False
    names = [card["name"]] + card.get("alts", [])
    for n in names:
        t = norm(n)
        if not t:
            continue
        if g in (t, t + "s", t + "es"):
            return True
        if len(t) >= 4 and t in g and len(g) <= len(t) + 10:
            return True
        cap = 0 if len(t) < 5 else 1 if len(t) < 9 else 2
        if cap and _lev(g, t, cap) <= cap:
            return True
    words = re.sub(r"[^a-z ]", "", unicodedata.normalize("NFKD", card["name"]).encode("ascii", "ignore").decode().lower()).split()
    if card.get("person") and len(words) >= 2 and len(words[-1]) >= 4 and g == words[-1]:
        return True
    return False


GONE_SECONDS = 45              # an asker gone this long, with nobody else left to guess, is counted out

class WhoAmI(SeatedGame):
    id = "whoami"
    spectate = False      # someone without a seat sees every card, so a spectator could tell people their own
    name = "ACE Who Am I?"
    min_players = 2
    max_players = 12
    lobby_text = "Take a seat (2 to 12 players), then the leader starts the game."
    options = {
        "packs": [(k, EXTRA[k][0] if k in EXTRA else name) for k, name in [
            ("famous", "Famous people"), ("characters", "Film, TV & book characters"), ("gaming", "Video game characters"),
            ("league", ""), ("animals", "Animals"), ("food", "Food & drink"), ("things", "Everyday things"),
            ("jobs", "Jobs"), ("places", "Places & landmarks"), ("sport", "Sports & games"), ("minecraft", "Minecraft"),
            ("skyblock", "Hypixel SkyBlock"), ("valorant", ""), ("room", ""), ("custom", "")]],
        "rule": [("classic", "Keep asking until you hear No"), ("3", "3 questions a turn"), ("1", "1 question a turn")],
        "time": [("90", "90 seconds a turn"), ("60", "60 seconds"), ("120", "2 minutes"), ("0", "No turn timer")],
        "cards": [("1", "1 card each"), ("2", "2 cards each"), ("3", "3 cards each")],
        "length": [("0", "Until everyone gets theirs"), ("10", "10 turns each at most"), ("6", "6 turns each at most")],
        "hint": [("yes", "Tell you which pack your card is from"), ("no", "Keep the pack secret")],
        # Fairness: with "same", every card in a round comes from one pack (picked at random from the ticked
        # ones), so everyone gets something about as hard as everyone else's.
        "deal": [("mixed", "Any card from any ticked pack"), ("same", "Same pack for everyone each round")],
    }
    multi = ("packs",)

    # ---- State --------------------------------------------------------------------------------
    def new_state(self, options=None, old=None):
        s = super().new_state(options, old)
        s["custom"] = list((old or {}).get("custom") or [])
        s["recent"] = list((old or {}).get("recent") or [])[-RECENT_KEEP:]   # survives Play again
        return s

    def handle(self, room, pid, action, data):
        if action == "custom":
            if not room.is_host(pid):
                return "Only the leader can change the custom list."
            if self.in_game(room.state):
                return "Change the list between games."
            names, seen = [], set()
            for bit in re.split(r"[\n,;]+", str(data.get("text", ""))[:12000]):
                bit = re.sub(r"\s+", " ", bit).strip()[:40]
                if bit and norm(bit) and norm(bit) not in seen:
                    seen.add(norm(bit))
                    names.append(bit)
            room.state["custom"] = names[:MAX_CUSTOM]
            return None
        return super().handle(room, pid, action, data)

    # ---- Setup --------------------------------------------------------------------------------
    def _pool(self, room, s):
        packs = load_packs()
        pool, seen = [], set()

        def add(card, key, name, color, person=False, owner=None):
            k = norm(card["name"])
            if k and k not in seen:
                seen.add(k)
                pool.append({"name": card["name"], "alts": card.get("alts", []), "pack": key, "packName": name,
                             "color": color, "person": person, "owner": owner})

        for key in s["options"]["packs"].split(","):
            if key == "room":
                for q in s["seats"]:
                    add({"name": room.players[q]["name"]}, key, "ACE Clan", EXTRA[key][1], owner=q)
            elif key == "custom":
                for n in s.get("custom", []):
                    add({"name": n}, key, "Custom", EXTRA[key][1])
            elif key in packs:
                p = packs[key]
                for c in p["cards"]:
                    add(c, key, p["name"], p["color"], person=key == "famous")
        return pool

    def begin(self, room, s):
        n = len(s["seats"])
        each = int(s["options"]["cards"])
        pool = self._pool(room, s)
        packs = s["options"]["packs"].split(",")
        if "custom" in packs and not s.get("custom"):
            return "Your own list is ticked but empty. Type some names in the custom list first."
        if len(pool) < n * each:
            return f"Those packs only have {len(pool)} cards, and you need {n * each}. Tick another pack."
        random.shuffle(pool)
        # Cards dealt in this room's last games go to the back, so Play again deals fresh ones first (they're
        # only used again once everything else has been dealt).
        recent = set(s.get("recent") or [])
        pool.sort(key=lambda c: norm(c["name"]) in recent)
        cards = self._deal(pool, s, n, each)
        if isinstance(cards, str):
            return cards
        s["recent"] = (list(s.get("recent") or []) + [norm(c["name"]) for hand in cards for c in hand])[-RECENT_KEEP:]
        s.update({
            "cards": cards, "idx": [0] * n, "done": [False] * n, "out": [""] * n,
            "score": [0] * n, "solvedCards": [[] for _ in range(n)],
            "qs": [0] * n, "qsTotal": [0] * n, "guesses": [0] * n, "wrong": [0] * n, "turns": [0] * n,
            "notes": [[] for _ in range(n)], "hintsUsed": [0] * n, "hintsTotal": [0] * n,
            "cardWrong": [0] * n, "trail": [[] for _ in range(n)], "noteN": 0,
            "turn": random.randrange(n), "phase": "ask", "answers": {}, "question": "", "qn": 0,
            "until": None, "phaseUntil": None, "last": None, "guess": None, "counts": [], "solves": 0,
            "limit": int(s["options"]["time"]), "rule": s["options"]["rule"], "each": each,
            "maxTurns": int(s["options"]["length"]), "turnN": 0,
        })
        self._start_turn(room, s)
        return None

    def _deal(self, pool, s, n, each):
        """Deal `each` cards to all `n` seats from the shuffled pool: nobody gets their own name ("ACE Clan" pack).
        With the "same" deal, each round's cards all come from one pack (a pack with enough cards left, picked at
        random), falling back to any pack if none has enough. Returns the hands, or an error message."""
        cards = [[] for _ in range(n)]
        same = s["options"].get("deal") == "same"
        for rnd in range(each):
            pack = None
            if same:
                sizes = {}
                for c in pool:
                    sizes[c["pack"]] = sizes.get(c["pack"], 0) + 1
                fits = [k for k, v in sizes.items() if v >= n + (1 if k == "room" else 0)]
                pack = random.choice(fits) if fits else None
            for seat in range(n):
                pid = s["seats"][seat]
                pick = next((i for i, c in enumerate(pool) if c["owner"] != pid and (pack is None or c["pack"] == pack)), None)
                if pick is None:
                    pick = next((i for i, c in enumerate(pool) if c["owner"] != pid), None)
                if pick is None:
                    return "Not enough names to go round without someone getting their own. Tick another pack."
                cards[seat].append(pool.pop(pick))
        return cards

    # ---- Turns --------------------------------------------------------------------------------
    def _start_turn(self, room, s):
        s["phase"] = "ask"
        s["answers"] = {}
        s["question"] = ""
        s["qn"] = 0
        s["guess"] = None
        s["counts"] = []
        s["turnN"] += 1
        s["until"] = time.time() + s["limit"] if s["limit"] else None
        self._log(s, f"{self.seat_name(room, s, s['turn'])}'s turn to ask.", "go")

    def _end_turn(self, room, s):
        seat = s["turn"]
        s["turns"][seat] += 1
        if s["maxTurns"] and s["turns"][seat] >= s["maxTurns"] and not s["done"][seat]:
            card = self._card(s, seat)
            self._log(s, f"{self.seat_name(room, s, seat)} is out of turns. They were {card['name']}.", "bad")
            self._keep(s, seat, "turns", 0)
            self._retire(s, seat, "turns")
        self._next(room, s)

    def _next(self, room, s):
        n = len(s["seats"])
        if all(s["done"]):
            return self._game_over(room, s)
        nxt = s["turn"]
        for _ in range(n):
            nxt = (nxt + 1) % n
            if not s["done"][nxt]:
                break
        s["turn"] = nxt
        self._start_turn(room, s)

    def _card(self, s, seat):
        i = min(s["idx"][seat], len(s["cards"][seat]) - 1)
        return s["cards"][seat][i]

    def _worth(self, s, seat):
        """What this seat's current card is worth if they get it now (before the first-solve bonus): 10, plus 10
        minus the questions so far, minus 2 per wrong guess and 3 per hint on this card, never below MIN_SOLVE."""
        base = 10 + max(0, 10 - s["qs"][seat])
        return max(MIN_SOLVE, base - WRONG_POINTS * s["cardWrong"][seat] - HINT_POINTS * s["hintsUsed"][seat])

    def _keep(self, s, seat, result, points, order=None):
        """Put this seat's current card on its trail (for the end screen): how it went and the questions asked."""
        if "trail" not in s:
            return
        card = self._card(s, seat)
        s["trail"][seat].append({
            "name": card["name"], "pack": card["packName"], "color": card["color"], "result": result,
            "points": points, "qs": s["qs"][seat], "wrong": s["cardWrong"][seat], "hints": s["hintsUsed"][seat],
            "order": order, "notes": [{"q": x["q"], "a": x["a"], "guess": bool(x.get("guess"))} for x in s["notes"][seat] if x.get("a") != "hint"],
        })

    def _note(self, s, seat, note):
        """Add a line to the seat's "What you know" board. Each note gets a number ("n") that never changes, so
        a "fix" from another page still points at the right line after older notes drop off the end."""
        s["noteN"] = s.get("noteN", 0) + 1
        note["n"] = s["noteN"]
        s["notes"][seat].append(note)
        del s["notes"][seat][:-MAX_NOTES]

    def _retire(self, s, seat, why):
        """This seat has no more cards to play: every card from here on is shown."""
        s["done"][seat] = True
        s["out"][seat] = why
        s["idx"][seat] = len(s["cards"][seat])

    def _hints(self, s, seat):
        """The hints there are for this seat's card, easiest last: the pack (if it's kept secret), the shape of
        the name, then the first letters."""
        card = self._card(s, seat)
        words = re.findall(r"[^\s]+", card["name"])
        out = []
        if s["options"].get("hint") == "no":
            out.append(f"Your card is from {card['packName']}.")
        sizes = ", ".join(str(len(re.sub(r"[^\w]", "", w))) for w in words)
        out.append(f"{len(words)} word{'s' if len(words) != 1 else ''}: {sizes} letters." if len(words) > 1
                   else f"One word, {sizes} letters.")
        firsts = " ".join(w[0].upper() + "_" * max(0, len(re.sub(r"[^\w]", "", w)) - 1) for w in words)
        out.append(f"It starts like this: {firsts}")
        return out

    def _next_card(self, room, s, seat):
        s["hintsUsed"][seat] = 0
        s["cardWrong"][seat] = 0
        s["notes"][seat] = []
        s["qs"][seat] = 0
        s["idx"][seat] += 1
        if s["idx"][seat] >= s["each"]:
            s["done"][seat] = True
            s["out"][seat] = s["out"][seat] or "solved"
        else:
            self._log(s, f"{self.seat_name(room, s, seat)} gets a new card.")

    def _game_over(self, room, s):
        n = len(s["seats"])
        for i in range(n):                                # anyone still mid-card (leader ended it early)
            if not s["done"][i] and s["idx"][i] < len(s["cards"][i]):
                self._keep(s, i, "unsolved", 0)
        best = max(range(n), key=lambda i: (s["score"][i], -s["qsTotal"][i]))
        top = [i for i in range(n) if s["score"][i] == s["score"][best] and s["qsTotal"][i] == s["qsTotal"][best]]
        if len(top) > 1:
            names = " and ".join(self.seat_name(room, s, i) for i in top)
            self.finish(s, None, f"It's a tie! {names} share it with {s['score'][best]} points.")
        else:
            self.finish(s, best, f"{self.seat_name(room, s, best)} wins with {s['score'][best]} points!")
        s["phase"] = "over"

    # ---- Answers ------------------------------------------------------------------------------
    def _answerers(self, room, s):
        """Seats who should answer now: everyone seated except the asker, and only if they're here."""
        return [q for i, q in enumerate(s["seats"]) if i != s["turn"] and self.present(room, q)]

    def _resolve(self, room, s):
        votes = list(s["answers"].values())
        tally = {a: votes.count(a) for a in ANSWERS}
        y, no, m = tally["yes"], tally["no"], tally["maybe"]
        if y > no and y >= m:
            ans = "yes"
        elif no > y and no >= m:
            ans = "no"
        else:
            ans = "maybe"
        seat = s["turn"]
        s["qn"] += 1
        s["qs"][seat] += 1
        s["qsTotal"][seat] += 1
        q = s["question"] or f"Question {s['qs'][seat]}"
        self._note(s, seat, {"q": q, "a": ans, "tally": tally})
        who = {a: [room.players.get(p, {}).get("name", "?") for p, v in s["answers"].items() if v == a] for a in ANSWERS}
        s["last"] = {"q": q, "a": ans, "tally": tally, "who": who, "seat": seat}
        s["phase"] = "result"
        s["phaseUntil"] = time.time() + RESULT_SECONDS
        label = {"yes": "Yes", "no": "No", "maybe": "Maybe"}[ans]
        self._log(s, f"{q.rstrip('?')}? {label} ({y} yes, {no} no, {m} maybe)", "good" if ans == "yes" else "bad" if ans == "no" else "neutral")

    def _after_result(self, room, s):
        ans = s["last"]["a"] if s["last"] else "maybe"
        rule = s["rule"]
        timed_out = s["until"] and time.time() >= s["until"]
        if timed_out or (rule == "classic" and ans == "no") or (rule != "classic" and s["qn"] >= int(rule)):
            if timed_out:
                self._log(s, f"Time's up for {self.seat_name(room, s, s['turn'])}.", "bad")
            return self._end_turn(room, s)
        s["phase"] = "ask"
        s["answers"] = {}
        s["question"] = ""

    # ---- Guessing -----------------------------------------------------------------------------
    def _solved(self, room, s, seat, how):
        card = self._card(s, seat)
        qs = s["qs"][seat]
        pts = self._worth(s, seat)
        bonus = FIRST_BONUS[s["solves"]] if s["solves"] < len(FIRST_BONUS) else 0
        s["solves"] += 1
        s["score"][seat] += pts + bonus
        s["solvedCards"][seat].append(s["idx"][seat])
        self._keep(s, seat, "solved", pts + bonus, order=s["solves"])
        extra = f" +{bonus} for being {['first', 'second', 'third'][s['solves'] - 1]}" if bonus else ""
        self._log(s, f"{self.seat_name(room, s, seat)} is {card['name']}! {how}{qs} question{'s' if qs != 1 else ''}, "
                     f"{pts} points{extra}.", "win")
        s["guess"] = {"text": s["guess"]["text"] if s.get("guess") else card["name"], "right": True, "seat": seat,
                      "card": card["name"], "points": pts + bonus}
        s["phase"] = "solved"
        s["phaseUntil"] = time.time() + SOLVED_SECONDS

    def _wrong(self, room, s):
        seat = s["turn"]
        s["wrong"][seat] += 1
        s["cardWrong"][seat] += 1
        self._note(s, seat, {"q": f"Am I {s['guess']['text']}?", "a": "no", "tally": None, "guess": True})
        self._log(s, f"{self.seat_name(room, s, seat)} guessed {s['guess']['text']}. Wrong! (card now worth {self._worth(s, seat)})", "bad")
        self._end_turn(room, s)

    # ---- Actions ------------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        phase = s["phase"]
        pid = s["seats"][seat]
        mine = seat == s["turn"]

        if action == "answer":
            if mine:
                return "It's your card. The others answer for you."
            if phase != "ask":
                return "Wait for the next question."
            a = str(data.get("a", ""))
            if a not in ANSWERS:
                return "Pick Yes, No or Maybe."
            if s["answers"].get(pid) == a:
                s["answers"].pop(pid)                     # tap again to take it back
                return None
            s["answers"][pid] = a
            need = self._answerers(room, s)
            if need and all(q in s["answers"] for q in need):
                self._resolve(room, s)
            return None

        if action == "count":                             # "close enough": count a wrong guess as right
            if phase != "judge":
                return "There's no guess to judge right now."
            if mine:
                return "The others decide if your guess counts."
            if pid not in s["counts"]:
                s["counts"].append(pid)
                self._log(s, f"{self.seat_name(room, s, seat)} says that guess should count.", "neutral")
            need = len(self._answerers(room, s))
            if len(s["counts"]) * 2 > need:
                self._solved(room, s, s["turn"], "The table counted it. ")
            return None

        if action == "fix":                               # the table corrects an answer it got wrong
            try:
                who, n = int(data.get("seat")), int(data.get("n"))
            except (TypeError, ValueError):
                return "Which answer?"
            a = str(data.get("a", ""))
            if not 0 <= who < len(s["seats"]) or a not in ANSWERS:
                return "Pick Yes, No or Maybe."
            if who == seat:
                return "It's your card. The others fix its answers."
            note = next((x for x in s["notes"][who] if x.get("n") == n), None)
            if not note or note.get("a") not in ANSWERS or note.get("guess"):
                return "That answer can't be changed."
            if note["a"] == a:
                return None
            old = note["a"]
            note["a"] = a
            note["fixed"] = room.players.get(pid, {}).get("name", "Someone")
            label = {"yes": "Yes", "no": "No", "maybe": "Maybe"}
            self._log(s, f"{note['fixed']} fixed an answer for {self.seat_name(room, s, who)}: "
                         f"{note['q'].rstrip('?')}? {label[old]} → {label[a]}", "neutral")
            return None

        if not mine:
            return f"It's {self.seat_name(room, s, s['turn'])}'s turn."

        if action == "question":
            if phase != "ask":
                return "Wait a moment."
            s["question"] = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:120]
            return None

        if action == "next":                              # done waiting: go with the answers so far
            if phase != "ask":
                return "Wait a moment."
            if not s["answers"]:
                return "Nobody has answered yet."
            self._resolve(room, s)
            return None

        if action == "guess":
            if phase != "ask":
                return "Wait for the answer first."
            text = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:60]
            if not norm(text):
                return "Type who you think you are."
            s["guesses"][seat] += 1
            s["guess"] = {"text": text, "right": None, "seat": seat}
            if is_right(text, self._card(s, seat)):
                self._solved(room, s, seat, "")
            elif not self._answerers(room, s):
                self._wrong(room, s)
            else:
                s["phase"] = "judge"
                s["counts"] = []
                s["phaseUntil"] = time.time() + JUDGE_SECONDS
            return None

        if action == "hint":
            if phase != "ask":
                return "Wait for the answer first."
            hints = self._hints(s, seat)
            used = s["hintsUsed"][seat]
            if used >= len(hints):
                return "That's every hint for this card."
            s["hintsUsed"][seat] = used + 1
            s["hintsTotal"][seat] += 1
            self._note(s, seat, {"q": hints[used], "a": "hint"})
            self._log(s, f"{self.seat_name(room, s, seat)} bought a hint (card now worth {self._worth(s, seat)}).", "neutral")
            return None

        if action == "giveup":
            if phase not in ("ask",):
                return "Wait a moment."
            card = self._card(s, seat)
            self._log(s, f"{self.seat_name(room, s, seat)} gave up. They were {card['name']}.", "bad")
            self._keep(s, seat, "gave up", 0)
            s["guess"] = {"text": "", "right": False, "seat": seat, "card": card["name"], "gaveUp": True}
            s["phase"] = "solved"
            s["phaseUntil"] = time.time() + SOLVED_SECONDS
            s["gaveUp"] = True
            return None

        return "Unknown action."

    def _after_solved(self, room, s):
        seat = s["turn"]
        if s.pop("gaveUp", False):
            s["hintsUsed"][seat] = 0
            s["cardWrong"][seat] = 0
            s["notes"][seat] = []
            s["qs"][seat] = 0
            s["idx"][seat] += 1
            if s["idx"][seat] >= s["each"]:
                s["done"][seat] = True
                s["out"][seat] = "gave up"
        else:
            self._next_card(room, s, seat)
        self._end_turn(room, s)

    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        phase = s["phase"]
        if phase == "result" and now >= s["phaseUntil"]:
            self._after_result(room, s)
            return True
        if phase == "judge" and now >= s["phaseUntil"]:
            self._wrong(room, s)
            return True
        if phase == "solved" and now >= s["phaseUntil"]:
            self._after_solved(room, s)
            return True
        if phase == "ask":
            asker = s["seats"][s["turn"]]
            if not self.present(room, asker) and any(self.present(room, q) and not s["done"][i]
                                                    for i, q in enumerate(s["seats"]) if q != asker):
                # The asker has gone (closed the page): pass the turn on rather than wait, which with
                # "No turn timer" would be for ever.
                self._log(s, f"{self.seat_name(room, s, s['turn'])} isn't here, so their turn is skipped.", "neutral")
                self._next(room, s)
                return True
            left_at = (room.players.get(asker) or {}).get("left_at", 0)
            if not self.present(room, asker) and left_at and now - left_at > GONE_SECONDS \
                    and any(self.present(room, q) for q in s["seats"] if q != asker):
                # Nobody else is still guessing, and the asker has been gone a while: with "No turn timer" the room
                # would wait for ever, so their card is shown and the game carries on (or ends) without them.
                card = self._card(s, s["turn"])
                self._log(s, f"{self.seat_name(room, s, s['turn'])} has left. They were {card['name']}.", "neutral")
                self._keep(s, s["turn"], "left", 0)
                self._retire(s, s["turn"], "left")
                self._next(room, s)
                return True
            if s["until"] and now >= s["until"]:
                if s["answers"]:                          # count the question that was being answered
                    self._resolve(room, s)
                    return True
                self._log(s, f"Time's up for {self.seat_name(room, s, s['turn'])}.", "bad")
                self._end_turn(room, s)
                return True
            # Someone dropped out while the others had all answered: don't wait for them.
            need = self._answerers(room, s)
            if s["answers"] and need and all(q in s["answers"] for q in need):
                self._resolve(room, s)
                return True
        return False

    def skip(self, room, s):
        if s["phase"] == "solved":
            self._after_solved(room, s)
        else:
            self._end_turn(room, s)
        return None

    def skip_label(self, room, s):
        return f"{self.seat_name(room, s, s['turn'])}'s turn"

    # ---- View ---------------------------------------------------------------------------------
    def view(self, room, pid):
        self._viewer = pid                                # game_view only gets the seat; the custom list is leader-only
        return super().view(room, pid)

    def game_view(self, room, s, seat):
        packs = load_packs()
        out = {"packInfo": {k: {"name": (EXTRA[k][0] if k in EXTRA else packs.get(k, {}).get("name", k)),
                                "color": (EXTRA[k][1] if k in EXTRA else packs.get(k, {}).get("color", "#a78bfa")),
                                "size": len(packs.get(k, {}).get("cards", []))} for k, _ in self.options["packs"]},
               "custom": s.get("custom", []) if room.is_host(self._viewer) else None,
               "customCount": len(s.get("custom", []))}
        if not s["started"]:
            return out
        n = len(s["seats"])
        now = time.time()
        hint = s["options"].get("hint") != "no"
        over = s["over"]
        players = []
        for i in range(n):
            idx = s["idx"][i]
            cards = []
            for j, c in enumerate(s["cards"][i]):
                shown = over or i != seat or j < idx
                if j > idx and not over and not (s["done"][i]):
                    continue                              # cards still to come stay in the deck
                cards.append({
                    "name": c["name"] if shown else None,
                    "pack": c["packName"] if (shown or hint) else None,
                    "color": c["color"] if (shown or hint) else None,
                    "solved": j in s["solvedCards"][i], "current": j == idx and not s["done"][i],
                })
            players.append({
                "cards": cards, "idx": idx, "done": s["done"][i], "out": s["out"][i], "score": s["score"][i],
                "qs": s["qs"][i], "qsTotal": s["qsTotal"][i], "guesses": s["guesses"][i], "wrong": s["wrong"][i],
                "turns": s["turns"][i], "notes": s["notes"][i][-MAX_NOTES:],
                "worth": self._worth(s, i) if "cardWrong" in s and not s["done"][i] else None,
                "trail": s.get("trail", [[]] * n)[i] if over else None,
                "hints": s.get("hintsUsed", [0] * n)[i], "hintsTotal": s.get("hintsTotal", [0] * n)[i],
                "hintsLeft": (len(self._hints(s, i)) - s["hintsUsed"][i]) if "hintsUsed" in s and not s["done"][i] else 0,
            })
        guess = dict(s["guess"]) if s.get("guess") else None
        if guess and s["phase"] == "judge" and seat == s["turn"]:
            guess.pop("card", None)
        answers = {p: a for p, a in s["answers"].items()}
        out.update({
            "phase": s["phase"], "turn": s["turn"], "hands": players, "each": s["each"], "rule": s["rule"],
            "question": s["question"], "qn": s["qn"], "answers": answers,
            "waiting": [q for q in self._answerers(room, s) if q not in s["answers"]] if s["phase"] == "ask" else [],
            "last": s["last"] if s["phase"] == "result" else None,
            "guess": guess if s["phase"] in ("judge", "solved") else None,
            "counts": len(s["counts"]), "countNeed": len(self._answerers(room, s)) // 2 + 1,
            "iCounted": seat is not None and s["seats"][seat] in s["counts"],
            "limit": s["limit"], "maxTurns": s["maxTurns"],
            "remaining": max(0.0, round(s["until"] - now, 2)) if s.get("until") else None,
            "phaseLeft": max(0.0, round(s["phaseUntil"] - now, 2)) if s.get("phaseUntil") and s["phase"] in ("result", "judge", "solved") else None,
            "turnN": s["turnN"],
        })
        return out
