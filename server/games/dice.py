"""ACE Dice rules for live rooms: the classic five-dice scorecard game (the public-domain Yacht family).

Each turn you get up to three rolls of five dice. After a roll you can hold any dice and roll the rest
again, or stop and score the dice in one empty box on your scorecard. Every player fills all 13 boxes,
one per turn, then the highest total wins.

Upper section: Ones to Sixes score the sum of that number. 63 or more in the upper section (three of
each, on average) earns a 35 point bonus.
Lower section: Three of a kind and Four of a kind score the sum of all five dice, Full house 25, Small
straight (four in a row) 30, Large straight (five in a row) 40, ACE (five of a kind) 50, Chance the sum.

Extra ACEs: roll five of a kind again after scoring 50 in the ACE box and you get a 100 point bonus.
Whenever you roll five of a kind and the ACE box is already filled (with 50 or 0), the joker rule
applies: you must score it in the matching upper box if that's empty; if not, any empty lower box
scores in full (Full house 25, straights 30 and 40 even though they aren't really straights); if those
are full too, you put a zero in an empty upper box.

Dec 29 additions (perfect play lives in dice_solver.py, built from tools/dice_solver/solve.c):
  * Coach: a per-player switch. On your turn the server works out the perfect hold or box for your dice and only
    you see it (the dice it would hold glow, the best box is marked, every other choice shows what it costs).
  * Review at the end: every hold and every box anyone picked is compared with perfect play, so the end screen
    shows each player's accuracy, the points they left on the table, their biggest slip and how lucky the dice were.
  * Bots option: casual, good (the old heuristic) or perfect.
  * Dice option "Same dice": everyone's dice come from one shared stream per round, so two players who hold the same
    dice get the same rolls. Takes most of the luck out: a duel of decisions.
"""
import itertools
import json
import math
import os
import random
import threading
import time
from collections import Counter

from .base import SeatedGame

UPPER = ["ones", "twos", "threes", "fours", "fives", "sixes"]
LOWER = ["three", "four", "house", "small", "large", "ace", "chance"]
CATS = UPPER + LOWER
NAMES = {
    "ones": "Ones", "twos": "Twos", "threes": "Threes", "fours": "Fours", "fives": "Fives", "sixes": "Sixes",
    "three": "Three of a kind", "four": "Four of a kind", "house": "Full house", "small": "Small straight",
    "large": "Large straight", "ace": "ACE", "chance": "Chance",
}
SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RECORDS = os.environ.get("ACE_DICE_RECORDS") or os.path.join(SITE, "server", "saved", "dice_records.json")
_rec_lock = threading.Lock()
BONUS_AT, BONUS = 63, 35
ACE_BONUS = 100
# What a box is "worth" on average, so a bot doesn't throw a 6 into Chance on turn one.
PAR = {"ones": 2.1, "twos": 5.3, "threes": 8.6, "fours": 12.2, "fives": 15.7, "sixes": 19.2, "three": 15.2,
       "four": 5.6, "house": 16, "small": 20, "large": 13, "ace": 8, "chance": 22}


def face_of(cat):
    return UPPER.index(cat) + 1 if cat in UPPER else None


def raw_score(cat, dice):
    """What these dice score in this box under the normal rules."""
    c = Counter(dice)
    total = sum(dice)
    top = max(c.values())
    f = face_of(cat)
    if f:
        return f * c[f]
    if cat == "three":
        return total if top >= 3 else 0
    if cat == "four":
        return total if top >= 4 else 0
    if cat == "house":
        return 25 if sorted(c.values()) == [2, 3] else 0
    if cat == "small":
        s = set(dice)
        return 30 if any({a, a + 1, a + 2, a + 3} <= s for a in (1, 2, 3)) else 0
    if cat == "large":
        return 40 if sorted(dice) in ([1, 2, 3, 4, 5], [2, 3, 4, 5, 6]) else 0
    if cat == "ace":
        return 50 if top == 5 else 0
    if cat == "chance":
        return total
    return 0


JOKER = {"house": 25, "small": 30, "large": 40}


def choices(card, dice):
    """{box: score} for every box these dice may go in right now (the joker rule can force a box)."""
    open_ = [k for k in CATS if card.get(k) is None]
    if not dice:
        return {}
    five = len(set(dice)) == 1
    if five and card.get("ace") is not None:          # joker
        up = UPPER[dice[0] - 1]
        if card.get(up) is None:
            return {up: raw_score(up, dice)}
        lower = [k for k in LOWER if k in open_]
        if lower:
            return {k: JOKER.get(k, sum(dice)) for k in lower}
        return {k: 0 for k in open_}
    return {k: raw_score(k, dice) for k in open_}


def totals(card, aces):
    upper = sum(card.get(k) or 0 for k in UPPER)
    lower = sum(card.get(k) or 0 for k in LOWER)
    bonus = BONUS if upper >= BONUS_AT else 0
    return {"upper": upper, "bonus": bonus, "lower": lower, "aces": aces * ACE_BONUS,
            "total": upper + bonus + lower + aces * ACE_BONUS}


# ---- Records: the all-time best scores, kept on the PC (server/saved/dice_records.json) ----------
_rec_cache = {"mtime": None, "data": None}


def load_records():
    try:
        mtime = os.path.getmtime(RECORDS)
        if mtime == _rec_cache["mtime"] and _rec_cache["data"] is not None:
            return json.loads(json.dumps(_rec_cache["data"]))
        with open(RECORDS, encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            data.setdefault("top", [])
            data.setdefault("players", {})
            _rec_cache.update(mtime=mtime, data=data)
            return json.loads(json.dumps(data))
    except (OSError, ValueError):
        pass
    return {"top": [], "players": {}}


def save_records(data):
    try:
        os.makedirs(os.path.dirname(RECORDS), exist_ok=True)
        tmp = RECORDS + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, RECORDS)
    except OSError:
        pass


def record_game(rows):
    """rows: [{"pid", "name", "score", "aces", "bonus", "won", "players"}] for the people (not bots) in a finished
    game. Returns {pid: "best" | "top"} for anyone who set a personal best or made the all-time top 10."""
    news = {}
    with _rec_lock:
        data = load_records()
        day = time.strftime("%Y-%m-%d")
        for r in rows:
            me = data["players"].setdefault(r["pid"], {"games": 0, "best": 0, "wins": 0, "aces": 0, "bonus": 0, "sum": 0})
            first = me["games"] == 0
            if "lost" in r:                       # points left on the table (Dec 29 review), for the average
                me["lost"] = me.get("lost", 0) + r["lost"]
                me["rated"] = me.get("rated", 0) + 1
            me.update(name=r["name"], games=me["games"] + 1, wins=me["wins"] + bool(r["won"]),
                      aces=me["aces"] + r["aces"], bonus=me["bonus"] + bool(r["bonus"]), sum=me["sum"] + r["score"])
            if r["score"] > me["best"]:
                me["best"] = r["score"]
                if not first:
                    news[r["pid"]] = "best"
            data["top"].append({"pid": r["pid"], "name": r["name"], "score": r["score"], "day": day, "players": r["players"]})
        data["top"].sort(key=lambda x: -x["score"])
        del data["top"][50:]
        for i, x in enumerate(data["top"][:10] if len(data["top"]) > 5 else []):      # brag only once there's a table
            if x["day"] == day and any(x["pid"] == r["pid"] and x["score"] == r["score"] for r in rows):
                news[x["pid"]] = "top" if i else "first"
        save_records(data)
    return news


def records_view(pid=None):
    data = load_records()
    me = data["players"].get(pid) if pid else None
    out = {"top": [{k: x[k] for k in ("name", "score", "day")} for x in data["top"][:10]]}
    if me:
        out["me"] = {k: me.get(k, 0) for k in ("games", "best", "wins", "aces", "bonus")}
        out["me"]["avg"] = round(me["sum"] / me["games"]) if me.get("games") else 0
        if me.get("rated"):
            out["me"]["lost"] = round(me["lost"] / me["rated"], 1)
    return out


# ---- Bot brain -----------------------------------------------------------------------------------
def _outcomes(k):
    """Every way k dice can land, as (sorted tuple, probability)."""
    out = []
    for combo in itertools.combinations_with_replacement(range(1, 7), k):
        c = Counter(combo)
        ways = math.factorial(k)
        for n in c.values():
            ways //= math.factorial(n)
        out.append((combo, ways / 6 ** k))
    return out


OUTCOMES = {k: _outcomes(k) for k in range(6)}


def box_value(card, cat, score):
    """How good it is to put `score` in `cat` now, compared with what that box usually brings."""
    v = score - PAR[cat]
    f = face_of(cat)
    if f:
        upper = sum(card.get(k) or 0 for k in UPPER)
        if upper < BONUS_AT:
            v += (score - 3 * f) * 0.9          # beating "three of each" keeps the bonus alive
            if upper + score >= BONUS_AT:
                v += 25
    if cat == "ace" and score == 0:
        v -= 12
    return v


def best_box(card, dice):
    opts = choices(card, list(dice))
    return max(opts.items(), key=lambda kv: (box_value(card, kv[0], kv[1]), kv[1]))


def hand_value(card, dice):
    cat, score = best_box(card, dice)
    return box_value(card, cat, score)


def best_hold(card, dice, rolls_left):
    """Which dice to keep: the hold with the best expected value after one more roll (with a little
    look-ahead when two rolls are left, by valuing the next roll a bit more for chasing hands)."""
    dice = list(dice)
    best, best_v = None, None
    seen = set()
    for mask in range(32):
        keep = tuple(sorted(d for i, d in enumerate(dice) if mask >> i & 1))
        if keep in seen:
            continue
        seen.add(keep)
        k = 5 - len(keep)
        v = 0.0
        for combo, p in OUTCOMES[k]:
            v += p * hand_value(card, keep + combo)
        if rolls_left > 1 and k:
            v += 1.5 * k / 5                 # more dice to roll again = more chances
        if best_v is None or v > best_v:
            best, best_v = keep, v
    return best, best_v


class Dice(SeatedGame):
    id = "dice"
    name = "ACE Dice"
    min_players = 1
    max_players = 8
    bots = True
    stand_in = True       # the house plays an away player's turn ("away" option, base.py)
    lobby_text = "Take a seat (1 to 8 players), then the leader starts the game."
    options = {
        "bots": [("good", "Bots play well"), ("perfect", "Bots play perfectly"), ("easy", "Bots play casually")],
        "dice": [("own", "Everyone rolls their own dice"),
                 ("same", "Same dice: hold the same, roll the same (a duel of decisions)")],
    }

    # ---- Setup ----------------------------------------------------------------------------------
    def begin(self, room, s):
        n = len(s["seats"])
        s.update({
            "cards": [{k: None for k in CATS} for _ in range(n)], "aces": [0] * n,
            "turn": 0, "phase": "roll", "dice": [], "held": [False] * 5, "rollsLeft": 3,
            "rollN": 0, "rolled": [], "last": None, "lastN": 0, "turnN": 0,
            # Coach switches (per seat) and the review tally against perfect play (see _judge / _end)
            "coach": [False] * n, "rev": [self._new_rev() for _ in range(n)],
            # Same dice: 13 rounds x 15 values; a turn's rolls take values in order (drawn = how many used so far)
            "deck": [[random.randint(1, 6) for _ in range(15)] for _ in range(13)], "drawn": 0,
        })
        self._log(s, f"Let's roll! {self.seat_name(room, s, 0)} goes first.", "go")
        return None

    @staticmethod
    def _new_rev():
        """One seat's review tally. loss = points given away vs perfect play by their own decisions; house = the same
        for turns the house played for them (not their fault, but it still counts towards the luck sum)."""
        return {"loss": 0.0, "house": 0.0, "n": 0, "clean": 0, "worst": None, "last": None}

    def _judge(self, room, s, seat, picked, best, what):
        """Note one decision for the review. picked/best: values in expected final points; what: the slip's text."""
        rev = s.get("rev")
        if not rev or seat >= len(rev):
            return
        r = rev[seat]
        loss = max(0.0, best - picked)
        if s.get("_auto"):                       # the house played this one (Skip / away): not theirs
            r["house"] += loss
            return
        r["loss"] += loss
        r["n"] += 1
        if loss < 0.05:
            r["clean"] += 1
        rnd = sum(v is not None for v in s["cards"][seat].values()) + 1
        r["last"] = {"loss": round(loss, 1), "round": rnd, "n": r["n"]}
        if loss >= 0.05 and (r["worst"] is None or loss > r["worst"]["loss"]):
            r["worst"] = {"loss": round(loss, 1), "round": rnd, "what": what[0], "better": what[1]}

    @staticmethod
    def _say_best(best, card, dice):
        """Plain words for the coach's pick: "hold 6 6 6", "roll all five again" or "score 18 in Sixes"."""
        if best["kind"] == "hold":
            k = best["keep"]
            return "hold " + " ".join(map(str, k)) if k else "roll all five again"
        return f"score {choices(card, dice)[best['cat']]} in {NAMES[best['cat']]}"

    def _solver(self):
        from . import dice_solver           # imported here: dice_solver imports this file for the rules
        return dice_solver

    # ---- Moves ----------------------------------------------------------------------------------
    def _roll(self, room, s, seat, held=None):
        if s["rollsLeft"] <= 0:
            return "No rolls left. Pick a box to score."
        if held is not None and s["dice"]:
            s["held"] = [bool(h) for h in list(held)[:5]] + [False] * (5 - len(list(held)[:5]))
        if not s["dice"]:
            s["held"] = [False] * 5
        if s["dice"] and all(s["held"]):
            return "You're holding every die. Let one go, or pick a box to score."
        if s["dice"]:                            # a hold decision: compare it with perfect play
            try:
                S = self._solver()
                card = s["cards"][seat]
                keep = [d for d, h in zip(s["dice"], s["held"]) if h]
                adv = S.advise(card, s["dice"], s["rollsLeft"])
                mine = S.hold_value(card, s["dice"], s["rollsLeft"], keep)
                said = "held " + " ".join(map(str, sorted(keep))) if keep else "rolled all five again"
                self._judge(room, s, seat, mine, adv["bestValue"],
                            (said, self._say_best(adv["best"], card, s["dice"])))
            except (OSError, ValueError, KeyError):
                pass                             # no table on this machine: the game still plays, just no review
        dice = s["dice"] or [1] * 5
        rolled = [i for i in range(5) if not s["dice"] or not s["held"][i]]
        same = s["options"].get("dice") == "same" and "deck" in s
        rnd = min(12, sum(v is not None for v in s["cards"][seat].values()))
        for i in rolled:
            if same and s["drawn"] < 15:         # Same dice: next values from this round's shared stream
                dice[i] = s["deck"][rnd][s["drawn"]]
                s["drawn"] += 1
            else:
                dice[i] = random.randint(1, 6)
        s["dice"] = dice
        s["rolled"] = rolled
        s["rollsLeft"] -= 1
        s["rollN"] += 1
        s["phase"] = "pick" if s["rollsLeft"] == 0 else "hold"
        if len(set(dice)) == 1:
            name = self.seat_name(room, s, seat)
            self._log(s, f"ACE! {name} rolled five {dice[0]}s!", "win")
        return None

    def _score(self, room, s, seat, cat):
        if not s["dice"]:
            return "Roll the dice first."
        card = s["cards"][seat]
        opts = choices(card, s["dice"])
        if cat not in CATS:
            return "Pick a box on your scorecard."
        if card.get(cat) is not None:
            return f"You've already filled {NAMES[cat]}."
        if cat not in opts:
            up = UPPER[s["dice"][0] - 1]
            return (f"Five of a kind with the ACE box filled: it has to go in {NAMES[up]}."
                    if list(opts) == [up] else "Those dice can't go there.")
        try:                                     # how good was this box? (for the review)
            S = self._solver()
            adv = S.advise(card, s["dice"], s["rollsLeft"])
            self._judge(room, s, seat, adv["boxes"][cat], adv["bestValue"],
                        (f"scored {opts[cat]} in {NAMES[cat]}", self._say_best(adv["best"], card, s["dice"])))
        except (OSError, ValueError, KeyError):
            pass
        name = self.seat_name(room, s, seat)
        bonus = len(set(s["dice"])) == 1 and card.get("ace") == 50
        if bonus:
            s["aces"][seat] += 1
        before = totals(card, 0)["bonus"]
        card[cat] = opts[cat]
        s["lastN"] += 1
        s["last"] = {"seat": seat, "cat": cat, "score": opts[cat], "n": s["lastN"], "aceBonus": bonus}
        pts = opts[cat]
        line = f"{name} scored {pts} in {NAMES[cat]}." if pts else f"{name} put a zero in {NAMES[cat]}."
        kind = "good" if pts >= 25 or (cat == "ace" and pts) else ("bad" if not pts else "")
        if cat == "ace" and pts:
            line = f"{name} scored an ACE! 50 points."
            kind = "win"
        self._log(s, line, kind)
        if bonus:
            self._log(s, f"Extra ACE! {name} gets a {ACE_BONUS} point bonus.", "win")
        if not before and totals(card, 0)["bonus"]:
            self._log(s, f"{name} made 63 in the top half: +{BONUS} bonus!", "good")
        self._next(room, s)
        return None

    def _next(self, room, s):
        if all(all(v is not None for v in c.values()) for c in s["cards"]):
            self._end(room, s)
            return
        n = len(s["seats"])
        for _ in range(n):
            s["turn"] = (s["turn"] + 1) % n
            if any(v is None for v in s["cards"][s["turn"]].values()):
                break
        s["phase"] = "roll"
        s["dice"] = []
        s["held"] = [False] * 5
        s["rolled"] = []
        s["rollsLeft"] = 3
        s["turnN"] += 1
        s["drawn"] = 0

    def _end(self, room, s):
        s["phase"] = "done"
        scores = [totals(c, a)["total"] for c, a in zip(s["cards"], s["aces"])]
        top = max(scores)
        win = [i for i, v in enumerate(scores) if v == top]
        s["winners"] = win
        rows = []
        for i, pid in enumerate(s["seats"]):
            if self.is_bot(room, pid):
                continue
            t = totals(s["cards"][i], s["aces"][i])
            rows.append({"pid": pid, "name": self.seat_name(room, s, i), "score": t["total"],
                         "aces": int(s["cards"][i].get("ace") == 50) + s["aces"][i], "bonus": bool(t["bonus"]),
                         "won": i in win and len(s["seats"]) > 1, "players": len(s["seats"])})
        # The review: accuracy, points left on the table, biggest slip and luck, for every seat
        try:
            par = self._solver().future(0, 0, 0)     # 254.59: what perfect play averages over a whole game
        except (OSError, ValueError):
            par = None
        review = []
        for i, r in enumerate(s.get("rev") or []):
            total = totals(s["cards"][i], s["aces"][i])["total"]
            review.append({
                "seat": i, "loss": round(r["loss"], 1), "n": r["n"],
                "acc": round(100 * r["clean"] / r["n"]) if r["n"] else None, "worst": r["worst"],
                # luck: the score minus what these decisions would average (perfect average minus what was given away)
                "luck": round(total - par + r["loss"] + r["house"]) if par is not None and r["n"] else None,
            })
        s["review"] = review if par is not None else []
        for row in rows:
            rv = next((x for x in s["review"] if s["seats"][x["seat"]] == row["pid"]), None)
            if rv and rv["n"]:
                row["lost"] = rv["loss"]
        news = record_game(rows) if rows else {}
        s["news"] = news
        for pid, what in news.items():
            seat = s["seats"].index(pid)
            nm = self.seat_name(room, s, seat)
            score = totals(s["cards"][seat], s["aces"][seat])["total"]
            if what == "first":
                self._log(s, f"New all-time ACE Dice record! {nm} scored {score}.", "win")
            elif what == "top":
                self._log(s, f"{nm}'s {score} makes the ACE Dice top 10!", "good")
            else:
                self._log(s, f"Personal best for {nm}: {score}!", "good")
        s["records_at"] = 0
        names = [self.seat_name(room, s, i) for i in win]
        if len(s["seats"]) == 1:
            text = f"{names[0]} finished with {top} points."
        elif len(win) > 1:
            text = f"{' and '.join(names)} tie for the win with {top} points!"
        else:
            text = f"{names[0]} wins with {top} points!"
        self.finish(s, win[0], text)

    def play(self, room, s, seat, action, data):
        if action == "coach":                    # your own Coach switch, any time (only you see its advice)
            if "coach" in s and seat is not None and seat < len(s["coach"]):
                s["coach"][seat] = bool(data.get("on"))
            return None
        if seat != s["turn"]:
            return f"It's {self.seat_name(room, s, s['turn'])}'s turn."
        if action == "roll":
            held = data.get("held")
            if held is not None and not isinstance(held, list):
                held = None
            return self._roll(room, s, seat, held)
        if action == "hold":
            if not s["dice"] or s["rollsLeft"] <= 0:
                return None
            held = data.get("held")
            if isinstance(held, list):
                s["held"] = [bool(h) for h in held[:5]] + [False] * (5 - len(held[:5]))
            return None
        if action == "score":
            return self._score(room, s, seat, str(data.get("cat", "")))
        return "Unknown action."

    # ---- Bots and skips ---------------------------------------------------------------------------
    def _auto(self, room, s, seat, level="good"):
        """One move for a bot (or an away player). level: "perfect" asks dice_solver, "easy" plays like someone
        who only chases what's in front of them, "good" is the expected-value heuristic below."""
        card = s["cards"][seat]
        if not s["dice"]:
            return self._roll(room, s, seat)
        if level == "perfect":
            try:
                return self._auto_perfect(room, s, seat)
            except (OSError, ValueError, KeyError):
                pass                             # no table: fall back to the heuristic
        if level == "easy":
            return self._auto_easy(room, s, seat)
        cat, score = best_box(card, s["dice"])
        if s["rollsLeft"] <= 0:
            return self._score(room, s, seat, cat)
        if cat in ("large", "ace") and score or (cat == "house" and score and s["rollsLeft"] < 2):
            return self._score(room, s, seat, cat)
        keep, v = best_hold(card, s["dice"], s["rollsLeft"])
        if len(keep) == 5 or box_value(card, cat, score) >= v:
            return self._score(room, s, seat, cat)
        want = Counter(keep)
        held = []
        for d in s["dice"]:
            held.append(want[d] > 0)
            if want[d] > 0:
                want[d] -= 1
        if held != s["held"]:                    # show the holds first, roll on the next move
            s["held"] = held
            s["botHoldN"] = s.get("botHoldN", 0) + 1
            return None
        return self._roll(room, s, seat, held)

    def _show_then_roll(self, room, s, seat, held):
        """Bots show their holds first (one move) and roll on the next, so people can see what they kept."""
        if held != s["held"]:
            s["held"] = held
            s["botHoldN"] = s.get("botHoldN", 0) + 1
            return None
        return self._roll(room, s, seat, held)

    def _auto_perfect(self, room, s, seat):
        S = self._solver()
        adv = S.advise(s["cards"][seat], s["dice"], s["rollsLeft"])
        if adv["best"]["kind"] == "score":
            return self._score(room, s, seat, adv["best"]["cat"])
        return self._show_then_roll(room, s, seat, S.keep_to_held(s["dice"], adv["best"]["keep"], s["held"]))

    def _auto_easy(self, room, s, seat):
        """Casual: keep the most common face (or a run if there's a straight brewing), take the biggest score."""
        card, dice = s["cards"][seat], s["dice"]
        opts = choices(card, dice)
        big = max(opts.items(), key=lambda kv: (kv[1], -CATS.index(kv[0])))
        if s["rollsLeft"] <= 0 or big[1] >= 25 or random.random() < .08:
            return self._score(room, s, seat, big[0] if big[1] or random.random() < .5 else min(opts, key=lambda c: PAR[c]))
        face, n = Counter(dice).most_common(1)[0]
        run = sorted(set(dice))
        if n <= 2 and len(run) >= 4:
            keep = run[:4] if run[3] - run[0] == 3 else run[-4:]
        else:
            keep = [face] * n
        return self._show_then_roll(room, s, seat, self._solver().keep_to_held(dice, keep) if keep else [False] * 5)

    def bot_move(self, room, s, seat):
        return self._auto(room, s, seat, str(s["options"].get("bots", "good")))

    def stand_in_move(self, room, s, seat):
        """An away player's turn, played by the house with the good heuristic; not counted in their review."""
        s["_auto"] = True
        try:
            return self._auto(room, s, seat)
        finally:
            s.pop("_auto", None)

    def skip(self, room, s):
        seat = s["turn"]
        name = self.seat_name(room, s, seat)
        start = s["turnN"]
        s["_auto"] = True                       # not their decisions: kept out of their review
        for _ in range(10):                     # play the turn out: roll, then score the best box
            if s["turnN"] != start or not self.in_game(s):
                break
            if not s["dice"]:
                self._roll(room, s, seat)
            else:
                cat, _ = best_box(s["cards"][seat], s["dice"])
                self._score(room, s, seat, cat)
        s.pop("_auto", None)
        self._log(s, f"{name}'s turn was played for them.")
        return None

    # ---- View -----------------------------------------------------------------------------------
    def view(self, room, pid):
        out = super().view(room, pid)
        s = room.state
        if not s["started"] or s["over"]:                # the record board shows in the lobby and after a game
            out["records"] = records_view(pid)
        return out

    def game_view(self, room, s, seat):
        out = {"cats": [{"key": k, "name": NAMES[k], "upper": k in UPPER} for k in CATS],
               "bonusAt": BONUS_AT, "bonus": BONUS, "aceBonus": ACE_BONUS}
        if not s["started"]:
            return out
        out["news"] = s.get("news", {})
        turn = s["turn"]
        opts = choices(s["cards"][turn], s["dice"]) if s["dice"] and self.in_game(s) else {}
        joker = bool(s["dice"]) and len(set(s["dice"])) == 1 and s["cards"][turn].get("ace") is not None
        out.update({
            "phase": s["phase"], "turn": turn, "dice": s["dice"], "held": s["held"], "rollsLeft": s["rollsLeft"],
            "rollN": s["rollN"], "rolled": s["rolled"], "turnN": s["turnN"],
            "cards": s["cards"], "aces": s["aces"],
            "totals": [totals(c, a) for c, a in zip(s["cards"], s["aces"])],
            "can": opts, "joker": joker, "last": s["last"],
            "round": min(13, min(sum(v is not None for v in c.values()) for c in s["cards"]) + 1),
            "winners": s.get("winners", []),
            "review": s.get("review", []),
        })
        out.update(self._coach_view(s, seat, turn))
        return out

    def _coach_view(self, s, seat, turn):
        """The Coach, for this viewer only: their switch, how their last decision rated and, on their own turn with dice
        on the table, the perfect pick plus what every other choice would cost (in expected final points)."""
        if seat is None or not isinstance(seat, int) or seat >= len(s.get("coach") or []):
            return {}
        out = {"coachOn": s["coach"][seat]}
        rev = s["rev"][seat] if seat < len(s.get("rev") or []) else None
        if rev and rev.get("last"):
            out["coachLast"] = rev["last"]
        if not s["coach"][seat] or seat != turn or not self.in_game(s):
            return out
        card = s["cards"][seat]
        try:
            S = self._solver()
            now = totals(card, s["aces"][seat])["total"]
            if not s["dice"]:
                out["coach"] = {"expect": round(now + S.start_value(card))}
                return out
            adv = S.advise(card, s["dice"], s["rollsLeft"])
        except (OSError, ValueError, KeyError):
            return out
        bv = adv["bestValue"]
        c = {"expect": round(now + bv), "best": adv["best"],
             "say": self._say_best(adv["best"], card, s["dice"]),
             "boxes": {k: round(bv - v, 1) for k, v in adv["boxes"].items()},
             "holds": [{"keep": h["keep"], "loss": round(bv - h["value"], 1)} for h in adv["holds"][:4]]}
        if adv["best"]["kind"] == "hold":
            c["held"] = S.keep_to_held(s["dice"], adv["best"]["keep"], s["held"])
        out["coach"] = c
        return out
