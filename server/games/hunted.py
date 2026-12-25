"""ACE Hunted rules for live rooms: a quiz game show where the contestants try to outrun the Hunter.

One contestant at a time:
  1. Cash Builder: answer as many quick questions as you can against the clock. £1,000 for each.
  2. The offer: take your Cash Builder money from 3 steps ahead of the Hunter, step closer for the
     Hunter's big offer, or step back for a small one.
  3. Head to head: you and the Hunter answer the same question (three options). Right answers move
     you one step down the board. Reach home and your money goes in the team pot. If the Hunter
     lands on your step, you're caught and out.
Then the Final Hunt: everyone who got home plays together for the pot. One step head start each,
then every right answer in the time is another step. The Hunter gets the same time to catch the
total. When the Hunter gets one wrong the clock stops and the team can push them back a step.

The Hunter is the computer (The Fox, The Wolf or The Viper) or one of the players.
Questions: hunted/questions.js (three options each) plus ACE Crown Quest's bank (crown/questions.js).
"""
import os
import random
import re
import time

from .base import SeatedGame
from .paths import game_dir
from .crown import load_crown_packs
from . import showbook

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HUNTED_JS = os.path.join(game_dir("hunted"), "questions.js")

HOME = 8                  # board steps 0-7, the Hunter starts on 0, home is past step 7
START = {"high": 2, "mid": 3, "low": 4}
CASH_PER = 1000
H2H_LIMIT = 15            # seconds to answer a head-to-head question
GRACE = 1.5               # extra time while the card flips in
REVEAL = 4.6              # contestant's answer, then the Hunter's, then the right one
MOVE = 1.6                # counters step down the board
CASH_END = 4.0
OFFER_LIMIT = 30
HUNTER_OFFER_LIMIT = 20
H2H_END = 5.5
FINAL_INTRO = 7.0
FINAL_BREAK = 7.0
PUSHBACK = 10.0
NOBODY_HOME_POT = 10000
WRONG_PENALTY = 5.0       # seconds off the clock for a wrong answer in the Cash Builder and the Final

LEVELS = {
    # name, head-to-head accuracy, final accuracy, seconds per final question
    "wolf": ("The Wolf", 0.78, 0.80, 3.9),
    "fox": ("The Fox", 0.66, 0.70, 4.8),
    "viper": ("The Viper", 0.88, 0.88, 3.2),
}

LINES = {
    "intro": ["Lovely to meet you. Shame it won't last.", "I've read every book in the library. Twice.",
              "Run if you like. I enjoy the exercise.", "Nobody gets home on my watch.",
              "I've been looking forward to this all week."],
    "offer_high": ["Step closer. The money's worth it.", "Big money for a brave player. Are you brave?",
                   "Go on. Live a little.", "That's life-changing money. If you get home."],
    "offer_low": ["Or play it safe and take the crumbs.", "A small offer for a small risk.",
                  "Step back if you're scared. I won't judge. Much."],
    "caught": ["Caught. It was never close.", "And that's the end of that.", "Thank you for playing. Goodbye.",
               "Back to the green room with you.", "Gotcha."],
    "home": ["Fine. Enjoy it while it lasts.", "Lucky. I'll see you in the Final.", "You won't be so lucky again.",
             "Well played. That's all I'll say."],
    "final_start": ["That target? I've beaten bigger before breakfast.", "Is that it? Settle in.",
                    "Two minutes is plenty. Watch."],
    "win": ["Caught the lot of you. Better luck next time.", "The Hunter always gets home first.",
            "Another pot that stays with me."],
    "lose": ["You beat me. Don't let it go to your heads.", "Well, well. Enjoy the money.",
             "I'll be back. Count on it."],
}


def money(n):
    return ("-£" if n < 0 else "£") + f"{abs(int(n)):,}"


# ---- Questions -----------------------------------------------------------------------------------
_cache = {"key": None, "qs": []}


def _read_hunted():
    try:
        with open(HUNTED_JS, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return []
    out = []
    for m in re.finditer(r'(\w+)\s*:\s*\{\s*name:\s*"([^"]+)"\s*,\s*questions:\s*`([^`]*)`', text):
        for line in m.group(3).splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = [p.strip() for p in line.split("|")]
            if len(parts) >= 4 and all(parts[:4]):
                out.append({"q": parts[0][:300], "right": parts[1][:120], "wrong": [w[:120] for w in parts[2:4]]})
    return out


def load_questions():
    """Every question with exactly two wrong answers: the hunted bank, then Crown Quest's."""
    try:
        key = (os.path.getmtime(HUNTED_JS), os.path.getmtime(os.path.join(game_dir("crown"), "questions.js")))
    except OSError:
        key = None
    if key and _cache["key"] == key:
        return _cache["qs"]
    seen, qs = set(), []
    for q in _read_hunted():
        t = q["q"].lower()
        if t not in seen:
            seen.add(t)
            qs.append(q)
    for pack in load_crown_packs().values():
        for q in pack["questions"]:
            t = q["q"].lower()
            if t in seen or len(q["wrong"]) < 2:
                continue
            seen.add(t)
            # keep the two wrong answers that read most like the right one (closest length): the
            # third is usually the giveaway
            wrong = sorted(q["wrong"], key=lambda w: abs(len(w) - len(q["right"])))[:2]
            qs.append({"q": q["q"], "right": q["right"], "wrong": wrong})
    _cache.update(key=key, qs=qs)
    return qs


class Hunted(SeatedGame):
    id = "hunted"
    name = "ACE Hunted"
    min_players = 1
    max_players = 5
    bots = True
    lobby_text = "Take a seat (1 to 4 contestants, plus a Hunter if a player is hunting), then the leader starts the show."
    options = {
        "hunter": [("ai", "The computer is the Hunter"), ("player", "A player is the Hunter")],
        "level": [("wolf", "The Wolf (tough)"), ("fox", "The Fox (friendlier)"), ("viper", "The Viper (ruthless)")],
        "cash": [("60", "60 seconds"), ("45", "45 seconds"), ("90", "90 seconds")],
        "final": [("120", "2 minutes"), ("90", "90 seconds"), ("150", "2 minutes 30")],
    }

    # ---- Lobby: who wants to be the Hunter ---------------------------------------------------------
    def handle(self, room, pid, action, data):
        s = room.state
        if action == "volunteer":
            if s["started"] and not s["over"]:
                return "The show has started."
            if room.players.get(pid, {}).get("role") != "player":
                return "Take a seat first."
            s["volunteer"] = None if s.get("volunteer") == pid else pid
            name = room.players[pid]["name"]
            self._log(s, f"{name} wants to be the Hunter." if s["volunteer"] else f"{name} doesn't want to hunt after all.")
            return None
        return super().handle(room, pid, action, data)

    def new_state(self, options=None, old=None):
        s = super().new_state(options, old)
        s["volunteer"] = old.get("volunteer") if old else None
        return s

    def check_start(self, room, pids):
        player_hunter = room.state["options"]["hunter"] == "player"
        if player_hunter:
            if len(pids) < 2:
                return "With a player as the Hunter you need at least 2 seats taken (a Hunter and a contestant)."
            if not [q for q in pids if not self.is_bot(room, q)]:
                return "A person has to be the Hunter."
        elif len(pids) > 4:
            return "Up to 4 contestants can face the computer Hunter. Ask someone to watch, or let a player hunt."
        return super().check_start(room, pids)

    # ---- Setup -------------------------------------------------------------------------------------
    def begin(self, room, s):
        if len(load_questions()) < 50:
            return "No questions found. Check hunted/questions.js."
        o = s["options"]
        hunter = None
        if o["hunter"] == "player":
            vol = s.get("volunteer")
            if vol in s["seats"] and not self.is_bot(room, vol):
                hunter = s["seats"].index(vol)
            else:
                hunter = random.choice([i for i, q in enumerate(s["seats"]) if not self.is_bot(room, q)])
        order = [i for i in range(len(s["seats"])) if i != hunter]
        s.update({
            "hunter": hunter, "level": o["level"], "order": order, "cur": 0, "phase": None, "until": None,
            "cbLimit": int(o["cash"]), "finalLimit": int(o["final"]),
            "cash": {}, "res": {}, "used": [], "qn": 0, "q": None, "picks": {}, "cb": None,
            "offers": None, "board": None, "final": None, "line": None, "lineN": 0, "pushers": [],
        })
        hname = self.hunter_name(room, s)
        self.say(s, "intro")
        self._log(s, f"Welcome to ACE Hunted! Tonight's Hunter is {hname}.", "go")
        self._start_cash(room, s)
        return None

    def hunter_name(self, room, s):
        if s.get("hunter") is None:
            return LEVELS[s.get("level", "wolf")][0]
        return self.seat_name(room, s, s["hunter"])

    def say(self, s, kind):
        if s.get("hunter") is not None:            # a player Hunter does their own trash talk
            return
        s["lineN"] = s.get("lineN", 0) + 1
        s["line"] = {"text": random.choice(LINES[kind]), "n": s["lineN"]}

    def contestant(self, s):
        return s["order"][s["cur"]] if s["cur"] < len(s["order"]) else None

    def _question(self, s):
        pool = load_questions()
        used = set(s["used"])
        fresh = [i for i in range(len(pool)) if i not in used]
        if not fresh:
            s["used"] = []
            fresh = list(range(len(pool)))
        q = showbook.fresh("hunted", [pool[i] for i in fresh], key=lambda q: q["q"].lower(), want=1)[0]
        i = pool.index(q)
        s["used"].append(i)
        showbook.mark("hunted", [q["q"].lower()])
        answers = [q["right"]] + q["wrong"][:2]
        random.shuffle(answers)
        s["qn"] += 1
        return {"id": s["qn"], "q": q["q"], "answers": answers, "right": answers.index(q["right"])}

    # ---- 1. Cash Builder -----------------------------------------------------------------------------
    def _start_cash(self, room, s):
        seat = self.contestant(s)
        now = time.time()
        s["phase"] = "cash"
        s["cb"] = {"seat": seat, "right": 0, "asked": 0, "last": None, "q": self._question(s), "at": now}
        s["until"] = now + s["cbLimit"] + 3      # a three-second "get ready" before the clock starts
        s["cb"]["go"] = now + 3
        s["board"] = None
        s["offers"] = None
        self._log(s, f"{self.seat_name(room, s, seat)} steps up for the Cash Builder.", "go")

    def _cash_answer(self, room, s, choice):
        """choice None is a pass: no money, no penalty, straight on to the next question.
        A wrong answer takes WRONG_PENALTY seconds off the clock, so guessing fast doesn't pay."""
        cb = s["cb"]
        q = cb["q"]
        passed = choice is None
        right = not passed and choice == q["right"]
        cb["asked"] += 1
        if right:
            cb["right"] += 1
        elif not passed:
            cb["wrong"] = cb.get("wrong", 0) + 1
            s["until"] -= WRONG_PENALTY
        cb["last"] = {"id": q["id"], "right": right, "pass": passed, "answer": q["answers"][q["right"]], "q": q["q"],
                      "penalty": WRONG_PENALTY if not right and not passed else 0}
        cb["q"] = self._question(s)
        cb["at"] = time.time()

    def _end_cash(self, room, s):
        cb = s["cb"]
        seat = cb["seat"]
        amount = cb["right"] * CASH_PER
        s["cash"][str(seat)] = amount
        s["phase"] = "cash_end"
        s["until"] = time.time() + CASH_END
        cb["q"] = None
        self._log(s, f"{self.seat_name(room, s, seat)} banked {money(amount)} in the Cash Builder "
                     f"({cb['right']} right).", "good")

    # ---- 2. The offer ----------------------------------------------------------------------------------
    @staticmethod
    def _round(n, to):
        return int(round(n / to)) * to

    def _make_offers(self, s, amount):
        high = max(amount + 6000, self._round(amount * random.uniform(3.5, 7), 1000))
        if amount >= 4000:
            low = max(500, self._round(amount * random.uniform(0.1, 0.4), 500))
        else:
            low = -1000 * random.randint(1, 3)
        choices = sorted({max(amount + 4000, self._round(amount * k, 1000)) for k in (3, 5, 8)})
        while len(choices) < 3:
            choices.append(choices[-1] + 5000)
        return {"high": high, "mid": amount, "low": low, "highChoices": choices}

    def _start_offer(self, room, s):
        seat = s["cb"]["seat"]
        offers = self._make_offers(s, s["cash"][str(seat)])
        s["offers"] = offers
        s["pick"] = None
        now = time.time()
        if s["hunter"] is not None:
            s["phase"] = "hunter_offer"
            s["until"] = now + HUNTER_OFFER_LIMIT
            self._log(s, f"{self.hunter_name(room, s)} is deciding how much to tempt {self.seat_name(room, s, seat)} with.")
        else:
            s["phase"] = "offer"
            s["until"] = now + OFFER_LIMIT
            self.say(s, random.choice(["offer_high", "offer_low"]))
            self._log(s, f"{self.hunter_name(room, s)} offers {money(offers['high'])} to start a step closer, "
                         f"or {money(offers['low'])} to start a step back.")

    def _hunter_offer(self, room, s, amount):
        s["offers"]["high"] = amount
        s["phase"] = "offer"
        s["until"] = time.time() + OFFER_LIMIT
        o = s["offers"]
        self._log(s, f"{self.hunter_name(room, s)} offers {money(o['high'])} to start a step closer, "
                     f"or {money(o['low'])} to start a step back.")

    def _take_offer(self, room, s, which):
        seat = self.contestant(s)
        prize = s["offers"][which]
        s["board"] = {"seat": seat, "c": START[which], "h": 0, "took": which, "prize": prize, "steps": 0}
        s["res"][str(seat)] = {"took": which, "prize": prize, "out": None}
        what = {"high": "the high offer", "mid": "their Cash Builder money", "low": "the low offer"}[which]
        self._log(s, f"{self.seat_name(room, s, seat)} takes {what}: {money(prize)}, "
                     f"{START[which]} steps ahead of the Hunter.", "go")
        self._next_h2h(room, s)

    # ---- 3. Head to head --------------------------------------------------------------------------------
    def _next_h2h(self, room, s):
        now = time.time()
        s["phase"] = "h2h"
        s["q"] = self._question(s)
        s["picks"] = {}
        s["asked"] = now
        s["until"] = now + H2H_LIMIT + GRACE
        if s["hunter"] is None:                     # the computer decides now and keeps it to itself
            acc = LEVELS[s["level"]][1]
            q = s["q"]
            s["picks"]["h"] = q["right"] if random.random() < acc else random.choice(
                [i for i in range(3) if i != q["right"]])
            s["hunterAt"] = now + random.uniform(2.5, 6)
        else:
            s["hunterAt"] = None

    def _h2h_ready(self, s):
        p = s["picks"]
        return "c" in p and "h" in p and (s["hunter"] is not None or time.time() >= s.get("hunterAt", 0))

    def _h2h_reveal(self, room, s):
        s["phase"] = "h2h_reveal"
        s["until"] = time.time() + REVEAL
        s["picks"].setdefault("c", None)
        s["picks"].setdefault("h", None)

    def _h2h_move(self, room, s):
        b, q, p = s["board"], s["q"], s["picks"]
        c_right = p["c"] == q["right"]
        h_right = p["h"] == q["right"]
        if c_right:
            b["c"] += 1
            b["steps"] += 1
        if h_right:
            b["h"] += 1
        b["last"] = {"c": c_right, "h": h_right, "n": s["qn"]}
        name = self.seat_name(room, s, b["seat"])
        ans = q["answers"][q["right"]]
        self._log(s, f"{ans}. {name} {'right' if c_right else 'wrong'}, {self.hunter_name(room, s)} "
                     f"{'right' if h_right else 'wrong'}.", "good" if c_right and not h_right else "bad" if h_right and not c_right else "")
        s["phase"] = "h2h_move"
        s["until"] = time.time() + MOVE

    def _after_move(self, room, s):
        b = s["board"]
        seat = b["seat"]
        res = s["res"][str(seat)]
        name = self.seat_name(room, s, seat)
        if b["h"] >= b["c"]:
            res["out"] = "caught"
            s["phase"] = "h2h_end"
            s["until"] = time.time() + H2H_END
            s["q"] = None
            self.say(s, "caught")
            self._log(s, f"Caught! {self.hunter_name(room, s)} catches {name}.", "bad")
        elif b["c"] >= HOME:
            res["out"] = "home"
            s["phase"] = "h2h_end"
            s["until"] = time.time() + H2H_END
            s["q"] = None
            self.say(s, "home")
            self._log(s, f"{name} gets home and puts {money(b['prize'])} in the pot!", "good")
        else:
            self._next_h2h(room, s)

    def _after_h2h(self, room, s):
        s["cur"] += 1
        if s["cur"] < len(s["order"]):
            self._start_cash(room, s)
        else:
            self._start_final(room, s)

    # ---- 4. The Final Hunt --------------------------------------------------------------------------------
    def _start_final(self, room, s):
        home = [seat for seat in s["order"] if s["res"].get(str(seat), {}).get("out") == "home"]
        if home:
            team, pot, head = home, max(1000, sum(s["res"][str(x)]["prize"] for x in home)), len(home)
            msg = (f"{len(home)} made it home. They play the Final Hunt for {money(pot)} with a "
                   f"{head} step head start.")
        else:
            team, pot, head = list(s["order"]), NOBODY_HOME_POT, 0
            msg = f"Nobody made it home, so everyone plays the Final Hunt for {money(pot)} with no head start."
        s["final"] = {"team": team, "pot": pot, "head": head, "steps": head, "hsteps": 0, "asked": 0,
                      "hAsked": 0, "last": None, "clockEnd": None, "clockLeft": float(s["finalLimit"]),
                      "pushes": 0, "result": None}
        s["phase"] = "final_intro"
        s["until"] = time.time() + FINAL_INTRO
        s["q"] = None
        s["board"] = None
        self._log(s, msg, "go")

    def _run_clock(self, s):
        f = s["final"]
        f["clockEnd"] = time.time() + f["clockLeft"]

    def _stop_clock(self, s):
        f = s["final"]
        f["clockLeft"] = max(0.0, f["clockEnd"] - time.time())
        f["clockEnd"] = None

    def _final_team_answer(self, room, s, seat, choice):
        f, q = s["final"], s["q"]
        passed = choice is None
        right = not passed and choice == q["right"]
        f["asked"] += 1
        if right:
            f["steps"] += 1
        elif not passed and f["clockEnd"]:
            f["clockEnd"] -= WRONG_PENALTY
        f["last"] = {"id": q["id"], "right": right, "pass": passed, "answer": q["answers"][q["right"]], "q": q["q"],
                     "by": self.seat_name(room, s, seat) if seat is not None else None,
                     "penalty": WRONG_PENALTY if not right and not passed else 0}
        s["q"] = self._question(s)
        s["asked"] = time.time()

    def _final_break(self, room, s):
        f = s["final"]
        s["phase"] = "final_break"
        s["until"] = time.time() + FINAL_BREAK
        s["q"] = None
        f["clockLeft"] = float(s["finalLimit"])
        f["clockEnd"] = None
        f["last"] = None
        self.say(s, "final_start")
        self._log(s, f"The team set a target of {f['steps']} steps. {self.hunter_name(room, s)} has "
                     f"{s['finalLimit']} seconds to catch them.", "go")

    def _hunt_question(self, room, s):
        s["q"] = self._question(s)
        s["asked"] = time.time()
        if s["hunter"] is None:
            pace = LEVELS[s["level"]][3]
            s["hunterAt"] = time.time() + pace * random.uniform(0.7, 1.3)

    def _final_hunter_pass(self, room, s):
        """The Hunter passes: no step, no push back chance for the team, next question."""
        f, q = s["final"], s["q"]
        f["hAsked"] += 1
        f["last"] = {"id": q["id"], "right": False, "pass": True, "answer": q["answers"][q["right"]], "q": q["q"], "by": "hunter"}
        self._hunt_question(room, s)

    def _final_hunter_answer(self, room, s, choice):
        f, q = s["final"], s["q"]
        right = choice == q["right"]
        f["hAsked"] += 1
        if right:
            f["hsteps"] += 1
            f["last"] = {"id": q["id"], "right": True, "answer": q["answers"][q["right"]], "q": q["q"], "by": "hunter"}
            if f["hsteps"] >= f["steps"]:
                self._final_over(room, s, hunter_won=True)
                return
            self._hunt_question(room, s)
            return
        # Wrong: stop the clock and give the team a go at it, without the Hunter's answer.
        self._stop_clock(s)
        f["last"] = {"id": q["id"], "right": False, "answer": None, "q": q["q"], "by": "hunter"}
        s["phase"] = "pushback"
        s["until"] = time.time() + PUSHBACK
        s["pushWrong"] = choice
        s["asked"] = time.time()

    def _pushback(self, room, s, seat, choice):
        f, q = s["final"], s["q"]
        right = choice == q["right"]
        name = self.seat_name(room, s, seat) if seat is not None else "The team"
        if right:
            f["pushes"] += 1
            if f["hsteps"] > 0:
                f["hsteps"] -= 1
                self._log(s, f"{name} pushes the Hunter back a step!", "good")
            else:
                f["steps"] += 1
                self._log(s, f"{name} adds a step to the target!", "good")
        f["last"] = {"id": q["id"], "right": right, "answer": q["answers"][q["right"]], "q": q["q"], "by": "push",
                     "who": name if seat is not None else None, "picked": choice}
        s["pushWrong"] = None
        s["phase"] = "final_hunt"
        self._run_clock(s)
        self._hunt_question(room, s)

    def _final_over(self, room, s, hunter_won):
        f = s["final"]
        if f["clockEnd"]:
            f["clockLeft"] = max(0.0, f["clockEnd"] - time.time())
        f["clockEnd"] = None
        s["q"] = None
        s["phase"] = "done"
        team_names = ", ".join(self.seat_name(room, s, x) for x in f["team"])
        people = [self.seat_name(room, s, x) for x in f["team"] if not self.is_bot(room, s["seats"][x])]
        if people:
            label = " & ".join(people) if len(people) < 3 else ", ".join(people[:-1]) + " & " + people[-1]
            won = 0 if hunter_won else f["pot"]
            showbook.save_show("hunted", room, s, {"team": won}, ["team"] if won else [], label="£ prize money",
                               names={"team": label})
        if s.get("hunter") is None and people:
            showbook.tally("hunted", s.get("level", "wolf"), "caught" if hunter_won else "beaten")
        if hunter_won:
            f["result"] = "hunter"
            self.say(s, "win")
            winner = s["hunter"]
            self.finish(s, winner, f"{self.hunter_name(room, s)} caught the team with "
                                   f"{round(f['clockLeft'])} seconds left. The {money(f['pot'])} pot is gone!",
                        "bad")
        else:
            f["result"] = "team"
            self.say(s, "lose")
            share = f["pot"] // max(1, len(f["team"]))
            self.finish(s, None, f"{team_names} beat the Hunter and win {money(f['pot'])}"
                                 f"{f' ({money(share)} each)' if len(f['team']) > 1 else ''}!")

    # ---- Actions -----------------------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        phase = s["phase"]
        hunter = s["hunter"]
        try:
            qid = int(data.get("qid", 0))
        except (TypeError, ValueError):
            qid = 0
        try:
            choice = int(data.get("choice"))
        except (TypeError, ValueError):
            choice = None

        if action == "pass":
            if phase == "cash":
                if seat != s["cb"]["seat"]:
                    return "It's not your Cash Builder."
                if time.time() < s["cb"]["go"] or qid != s["cb"]["q"]["id"]:
                    return None
                self._cash_answer(room, s, None)
                return None
            if phase == "final":
                if seat not in s["final"]["team"]:
                    return "Only the team in the Final can pass."
                if qid != s["q"]["id"]:
                    return None
                self._final_team_answer(room, s, seat, None)
                return None
            if phase == "final_hunt":
                if hunter is None or seat != hunter:
                    return "It's the Hunter's turn."
                if qid != s["q"]["id"]:
                    return None
                self._final_hunter_pass(room, s)
                return None
            return "You can't pass right now."

        if action == "answer":
            if choice is None or not 0 <= choice < 3:
                return "Pick an answer."
            if phase == "cash":
                if seat != s["cb"]["seat"]:
                    return "It's not your Cash Builder."
                if time.time() < s["cb"]["go"]:
                    return None
                if qid != s["cb"]["q"]["id"]:
                    return None
                self._cash_answer(room, s, choice)
                return None
            if phase == "h2h":
                if qid != s["q"]["id"]:
                    return None
                if seat == s["board"]["seat"]:
                    if "c" in s["picks"]:
                        return "You've locked in."
                    s["picks"]["c"] = choice
                elif hunter is not None and seat == hunter:
                    if "h" in s["picks"]:
                        return "You've locked in."
                    s["picks"]["h"] = choice
                else:
                    return "You're watching this one. Guess along on your own screen."
                if self._h2h_ready(s):
                    self._h2h_reveal(room, s)
                return None
            if phase == "final":
                if seat not in s["final"]["team"]:
                    return "Only the team in the Final can answer."
                if qid != s["q"]["id"]:
                    return None                      # a teammate got there first
                self._final_team_answer(room, s, seat, choice)
                return None
            if phase == "final_hunt":
                if hunter is None or seat != hunter:
                    return "It's the Hunter's turn to answer."
                if qid != s["q"]["id"]:
                    return None
                self._final_hunter_answer(room, s, choice)
                return None
            if phase == "pushback":
                if seat not in s["final"]["team"]:
                    return "Only the team can push the Hunter back."
                if qid != s["q"]["id"] or choice == s.get("pushWrong"):
                    return None
                self._pushback(room, s, seat, choice)
                return None
            return "There's no question to answer right now."

        if action == "offer":
            if phase == "hunter_offer":
                if seat != hunter:
                    return "The Hunter is making the offer."
                try:
                    amount = int(data.get("amount"))
                except (TypeError, ValueError):
                    return "Pick an offer."
                if amount not in s["offers"]["highChoices"]:
                    return "Pick an offer."
                self._hunter_offer(room, s, amount)
                return None
            if phase == "offer":
                if seat != self.contestant(s):
                    return "It's not your offer to take."
                which = str(data.get("which") or "")
                if which not in START:
                    return "Pick an offer."
                self._take_offer(room, s, which)
                return None
            return "There's no offer on the table."
        return "Unknown action."

    # ---- The clock and the computer players ------------------------------------------------------------------
    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        phase = s["phase"]
        until = s.get("until")
        if phase == "cash":
            if now >= until:
                self._end_cash(room, s)
                return True
            if now >= s["cb"]["go"] and not s["cb"].get("went"):
                s["cb"]["went"] = True                # the "get ready" count is over: send the first question out
                return True
            seat = s["cb"]["seat"]
            if self.is_bot(room, s["seats"][seat]) and now >= s["cb"]["go"] and now - s["cb"]["at"] > s["cb"].setdefault("think", random.uniform(2.6, 5.2)):
                q = s["cb"]["q"]
                pick = q["right"] if random.random() < 0.62 else random.choice([i for i in range(3) if i != q["right"]])
                self._cash_answer(room, s, pick)
                s["cb"].pop("think", None)
                return True
            return False
        if phase == "cash_end" and now >= until:
            self._start_offer(room, s)
            return True
        if phase == "hunter_offer":
            if now >= until:
                self._hunter_offer(room, s, s["offers"]["highChoices"][1])
                return True
            return False
        if phase == "offer":
            seat = self.contestant(s)
            if now >= until:
                self._log(s, f"Time's up. {self.seat_name(room, s, seat)} plays for the Cash Builder money.")
                self._take_offer(room, s, "mid")
                return True
            if self.is_bot(room, s["seats"][seat]) and now >= until - OFFER_LIMIT + 4:
                self._take_offer(room, s, random.choices(["mid", "high", "low"], [6, 2, 2])[0])
                return True
            return False
        if phase == "h2h":
            changed = False
            b = s["board"]
            if "c" not in s["picks"] and self.is_bot(room, s["seats"][b["seat"]]) and now - s["asked"] > s.setdefault("botAt", random.uniform(3, 7)):
                q = s["q"]
                s["picks"]["c"] = q["right"] if random.random() < 0.66 else random.choice([i for i in range(3) if i != q["right"]])
                s.pop("botAt", None)
                changed = True
            if now >= until or self._h2h_ready(s):
                s.pop("botAt", None)
                self._h2h_reveal(room, s)
                return True
            return changed
        if phase == "h2h_reveal" and now >= until:
            self._h2h_move(room, s)
            return True
        if phase == "h2h_move" and now >= until:
            self._after_move(room, s)
            return True
        if phase == "h2h_end" and now >= until:
            self._after_h2h(room, s)
            return True
        if phase == "final_intro" and now >= until:
            s["phase"] = "final"
            s["q"] = self._question(s)
            s["asked"] = now
            self._run_clock(s)
            return True
        if phase == "final":
            f = s["final"]
            if now >= f["clockEnd"]:
                f["clockLeft"] = 0.0
                self._final_break(room, s)
                return True
            team_bots = [x for x in f["team"] if self.is_bot(room, s["seats"][x])]
            team_people = [x for x in f["team"] if not self.is_bot(room, s["seats"][x])
                           and self.present(room, s["seats"][x])]
            if team_bots and now - s["asked"] > s.setdefault("botAt", random.uniform(3.5, 6) if team_people else random.uniform(3.2, 5)):
                q = s["q"]
                pick = q["right"] if random.random() < 0.68 else random.choice([i for i in range(3) if i != q["right"]])
                s.pop("botAt", None)
                self._final_team_answer(room, s, random.choice(team_bots), pick)
                return True
            return False
        if phase == "final_break" and now >= until:
            f = s["final"]
            if f["hsteps"] >= f["steps"]:
                self._final_over(room, s, hunter_won=True)
                return True
            s["phase"] = "final_hunt"
            self._run_clock(s)
            self._hunt_question(room, s)
            return True
        if phase == "final_hunt":
            f = s["final"]
            if now >= f["clockEnd"]:
                f["clockLeft"] = 0.0
                self._final_over(room, s, hunter_won=False)
                return True
            if s["hunter"] is None and now >= s.get("hunterAt", 0):
                q = s["q"]
                acc = LEVELS[s["level"]][2]
                pick = q["right"] if random.random() < acc else random.choice([i for i in range(3) if i != q["right"]])
                self._final_hunter_answer(room, s, pick)
                return True
            return False
        if phase == "pushback":
            f = s["final"]
            team_bots = [x for x in f["team"] if self.is_bot(room, s["seats"][x])]
            if now >= until:
                self._pushback(room, s, None, None)
                return True
            if team_bots and now - s["asked"] > s.setdefault("botAt", random.uniform(3, 5)):
                q = s["q"]
                left = [i for i in range(3) if i != s.get("pushWrong")]
                pick = q["right"] if random.random() < 0.7 else random.choice(left)
                s.pop("botAt", None)
                self._pushback(room, s, random.choice(team_bots), pick)
                return True
            return False
        return False

    def skip(self, room, s):
        """The leader's skip: move the show on past whatever is stuck."""
        phase = s["phase"]
        if phase == "cash":
            self._end_cash(room, s)
        elif phase == "hunter_offer":
            self._hunter_offer(room, s, s["offers"]["highChoices"][1])
        elif phase == "offer":
            self._take_offer(room, s, "mid")
        elif phase == "h2h":
            self._h2h_reveal(room, s)
        elif phase == "final":
            s["final"]["clockLeft"] = 0.0
            self._final_break(room, s)
        elif phase in ("final_hunt", "pushback"):
            s["final"]["clockLeft"] = 0.0
            self._final_over(room, s, hunter_won=s["final"]["hsteps"] >= s["final"]["steps"])
        else:
            return "Nothing to skip right now."
        return None

    def skip_label(self, room, s):
        return {"cash": "the Cash Builder", "hunter_offer": "the Hunter's offer", "offer": "the offer",
                "h2h": "the question", "final": "the team's Final", "final_hunt": "the Hunter's Final",
                "pushback": "the push back"}.get(s.get("phase"), "a step")

    # ---- View ----------------------------------------------------------------------------------------------
    def game_view(self, room, s, seat):
        out = {"levels": {k: v[0] for k, v in LEVELS.items()}, "volunteer": s.get("volunteer"),
               "home": HOME, "start": START, **showbook.view("hunted", s),
               "hunterRecord": showbook.tallies("hunted") if not s["started"] or s["over"] else None}
        if not s["started"]:
            return out
        now = time.time()
        phase = s["phase"]
        hunter = s["hunter"]

        def qview(q, reveal=False):
            if not q:
                return None
            v = {"id": q["id"], "q": q["q"], "answers": q["answers"]}
            if reveal:
                v["right"] = q["right"]
            return v

        cb = None
        if s.get("cb"):
            c = s["cb"]
            cb = {"seat": c["seat"], "right": c["right"], "asked": c["asked"], "last": c["last"],
                  "q": qview(c["q"]), "go": max(0.0, round(c["go"] - now, 2))}
        board = None
        if s.get("board"):
            b = s["board"]
            board = {k: b.get(k) for k in ("seat", "c", "h", "took", "prize", "last")}
        picks = None
        if phase in ("h2h", "h2h_reveal", "h2h_move"):
            p = s["picks"]
            if phase == "h2h":
                picks = {"c": "c" in p, "h": "h" in p and (hunter is not None or now >= s.get("hunterAt", 0))}
                if seat is not None and board and seat == board["seat"] and "c" in p:
                    picks["mine"] = p["c"]
                if seat is not None and hunter is not None and seat == hunter and "h" in p:
                    picks["mine"] = p["h"]
            else:
                picks = {"c": p.get("c"), "h": p.get("h")}
        final = None
        if s.get("final"):
            f = s["final"]
            final = {k: f[k] for k in ("team", "pot", "head", "steps", "hsteps", "asked", "hAsked", "last", "pushes", "result")}
            final["clock"] = round(max(0.0, f["clockEnd"] - now), 2) if f["clockEnd"] else round(f["clockLeft"], 2)
            final["running"] = bool(f["clockEnd"])
        offers = None
        if s.get("offers"):
            o = s["offers"]
            offers = {"high": o["high"], "mid": o["mid"], "low": o["low"]}
            if phase == "hunter_offer":
                offers["choices"] = o["highChoices"]
        reveal_q = phase in ("h2h_reveal", "h2h_move")
        out.update({
            "phase": phase, "hunter": hunter, "hunterName": self.hunter_name(room, s), "level": s["level"],
            "order": s["order"], "cur": s["cur"], "cash": s["cash"], "res": s["res"], "cb": cb,
            "cbLimit": s["cbLimit"], "finalLimit": s["finalLimit"], "offers": offers, "board": board,
            "q": qview(s.get("q"), reveal_q) if phase not in ("cash",) else None,
            "picks": picks, "final": final, "line": s.get("line"), "pushWrong": s.get("pushWrong") if phase == "pushback" else None,
            "remaining": round(max(0.0, s["until"] - now), 2) if s.get("until") and phase not in ("final", "final_hunt") else None,
            "h2hLimit": H2H_LIMIT, "contestant": self.contestant(s), "penalty": WRONG_PENALTY,
        })
        return out
