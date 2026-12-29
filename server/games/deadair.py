"""Dead Air: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

The idea: a haunted late-night radio quiz. Everyone answers the same multiple-choice question on their phone.
Get it wrong (or don't answer) and you're dragged into the Static Room for a quick survival minigame. Lose that and
you become a ghost on the line. Ghosts are never out of the game: they keep answering, they haunt the living
(a ghost who gets a question right curses a living player for the next one), and they rig the minigames. At the
end everyone, living and dead, races the Sign-Off: a run of two-choice questions to reach the exit first. The
living start closer, but a ghost who gets there first comes back to life and wins.

How a game flows (each phase's end_<phase> hook sets up the next one):

    question   everyone answers at once (living + ghosts). Ghosts also pick who to haunt.
    reveal     the answer, who's headed for the Static Room, which curses land next question
    static     only the players in the Static Room and the ghosts move: one of four minigames
    aftermath  who made it out, who's a ghost now
    ... back to question, until the questions run out or one living player (or none) is left ...
    final      Sign-Off: two-choice questions, every right answer is one step nearer the exit
    finalshow  after each Sign-Off question: the steps, then the next one or the winner

Extras on top of that loop (Dec 29 pass):
    no repeats    questions already asked in earlier games are dealt last (server/saved/deadair_seen.json), so
                  the same group doesn't see the same questions night after night until the whole bank is used
    back on air   if everyone is a ghost in the first half of the show, the station rescues them all ONCE
                  (points kept), so a game never ends three minutes in
    the last door a player one step from the exit gets the four-answer version of the Sign-Off question
    stolen life   in the Sign-Off, a ghost who moves onto a living player's step swaps places with them: the
                  ghost lives again and the living player becomes a ghost
    listeners     people watching (no seat) answer along; the reveal shows how the listeners did
    show log      per-player numbers (right answers, haunts that landed, escapes...) for the end-of-show card

Who sees what:
    s["pub"]               everyone: the scoreboard bits, ghosts, curses, reveals, minigame boards
    s["hidden"][seat]["q"] the question as THAT player sees it (a cursed player's copy is blacked out or garbled),
                           so a haunted player can't dodge a curse by reading someone else's copy
    s["deck"], s["mini"]   server only: the answers, which dial is dead, which channels are jammed

Files: questions.txt next to the page ("question | right answer | wrong | wrong | wrong" per line; edit it while
the server runs). Settings and rules text: game.json. Page: party/deadair/deadair.js.
"""
import json
import os
import random
import threading
import time

from .kit import KitGame, move, shuffled

# ---- Questions already asked in earlier games ---------------------------------------------------------------------
# A small group plays the same bank again and again, so every asked question is remembered here and dealt last next
# time. Once every question in the bank has been asked, the list starts over. ACE_DEADAIR_SEEN moves the file (tests).
_SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SEEN = os.environ.get("ACE_DEADAIR_SEEN") or os.path.join(_SITE, "server", "saved", "deadair_seen.json")
_seen_lock = threading.Lock()


def seen_questions():
    """The question texts asked in earlier games (a set; empty if the file is missing or broken)."""
    with _seen_lock:
        try:
            with open(SEEN, encoding="utf-8") as f:
                data = json.load(f)
            return set(data) if isinstance(data, list) else set()
        except (OSError, ValueError):
            return set()


def mark_seen(texts, bank_texts):
    """Add `texts` to the asked list. Questions edited out of the bank are forgotten, and once the whole bank has
    been asked the list starts again from just these. Never raises: a read-only disk only means repeats."""
    with _seen_lock:
        try:
            with open(SEEN, encoding="utf-8") as f:
                old = json.load(f)
            seen = set(old) if isinstance(old, list) else set()
        except (OSError, ValueError):
            seen = set()
        seen &= bank_texts
        if bank_texts and bank_texts <= seen | set(texts):
            seen = set()                                   # every question has had its turn: start over
        seen |= set(texts)
        try:
            os.makedirs(os.path.dirname(SEEN), exist_ok=True)
            tmp = SEEN + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(sorted(seen), f)
            os.replace(tmp, SEEN)
        except OSError:
            pass

# ---- Tuning: balanced with a 1,500-game bot sim per player count (bots know 60% of questions, 70% in the
# Sign-Off). With these numbers a ghost wins about 1 game in 4 (3-5 players) or 1 in 6 (8 players), and the Sign-Off
# lasts about 6 questions. Re-check with `python tools/gamekit/gamekit.py sim deadair --players 5` after changing them.
REVEAL_SECONDS = 6        # how long the answer stays up
STATIC_SECONDS = 14       # time to play a Static Room minigame
AFTER_SECONDS = 6         # how long the minigame result stays up
FINAL_SECONDS = 10        # time per Sign-Off question
FINAL_SHOW_SECONDS = 4    # pause after each Sign-Off question
FINAL_MAX = 12            # Sign-Off questions before the closest player wins anyway
RUSH_CUT = 8              # a "rush" curse takes this many seconds off the cursed player's clock

LIVING_START = 6          # Sign-Off steps from the exit for a living player ...
LIVING_LEADER_START = 5   # ... the living player with the most points
GHOST_START = 7           # ... a ghost
GHOST_LEADER_START = 6    # ... the ghost with the most points
LIVING_SLIP = True        # a living player who misses a Sign-Off question slips back a step (not past their start)
LAST_DOOR = 1             # a player this many steps from the exit gets all four answers instead of two
STEAL = True              # a ghost who moves onto a living player's step in the Sign-Off swaps places with them
RESCUE_BY = 0.5           # everyone a ghost by this share of the questions: the station brings them all back (once)
CALL_SHOW = 4             # seconds the Call Sign is on screen before it vanishes
CALL_LEN = 5              # how many symbols in a Call Sign

# The four Static Room minigames. Two are rigged by the ghosts, two are quick skill checks the ghosts bet on.
MINIGAMES = {
    "dial": "Dead Dial",          # pick one of three dials; the ghosts secretly choose which one is dead
    "lines": "Crossed Lines",     # pick a channel; jammed by a ghost, or shared with someone else = you're gone
    "count": "Count the Clicks",  # count one symbol in a burst of static
    "odd": "Odd Signal",          # tap the one cell that's different
    "call": "Call Sign",          # a short run of symbols flashes up, then tap it back in the same order
}

# What a ghost's haunt does to a living player's next question (the page explains each).
CURSES = {
    "blackout": "Blackout: the question is blacked out, only the answers show",
    "garble": "Garble: the answers come through half static",
    "rush": f"Rush: {RUSH_CUT} seconds less to answer",
}

COUNT_SYMBOLS = ["▲", "●", "■", "◆"]
CALL_SYMBOLS = ["▲", "●", "■", "◆", "★"]   # Call Sign's keypad, in this order (the page draws the same five)
# Odd Signal pairs: (the many, the odd one). Close enough to need a proper look on a phone screen.
ODD_PAIRS = [("O", "Q"), ("E", "F"), ("8", "B"), ("M", "N"), ("6", "G"), ("P", "R"), ("V", "Y"), ("C", "G"),
             ("I", "l"), ("5", "S"), ("W", "VV"), ("0", "O")]


class DeadAir(KitGame):
    id = "deadair"           # the folder name; never change it once people have played (rejoin links use it)

    # ======================================================================================================
    # Questions
    # ======================================================================================================
    def questions(self):
        """questions.txt as [(question, right, [wrongs])]. Lines without a right answer + 3 wrong ones are skipped,
        so a typo in the file never stops a game."""
        out = []
        for line in self.lines("questions.txt"):
            parts = [p.strip() for p in line.split("|")]
            if len(parts) == 5 and all(parts):
                out.append((parts[0], parts[1], parts[2:]))
        return out

    # ======================================================================================================
    # Start of a game
    # ======================================================================================================
    def setup(self, room, s):
        rounds = int(self.option(s, "rounds"))
        bank = self.questions()
        if len(bank) < rounds + FINAL_MAX:
            return f"questions.txt only has {len(bank)} questions; this length needs {rounds + FINAL_MAX}."
        # Fresh questions first, ones asked in earlier games after them (only reached if the fresh ones run out).
        seen = seen_questions()
        deck = shuffled([q for q in bank if q[0] not in seen]) + shuffled([q for q in bank if q[0] in seen])
        s["deck"] = deck[:rounds]                    # main questions (server only)
        s["final_deck"] = deck[rounds:rounds + FINAL_MAX]
        s["bank_texts"] = sorted(q[0] for q in bank)  # for the asked list (questions edited away are forgotten)
        s["minis"] = shuffled(list(MINIGAMES))       # minigames come round in a shuffled order, no repeats till all played
        s["listen"] = {}                             # watchers' answers to the current question: {player id: pick}
        s["pub"].update(
            rounds=rounds, qno=0,
            ghosts=[],          # seats that are ghosts now (they never leave s["seats"], they just play differently)
            curses={},          # {"seat": {"type", "by"}} on the question being asked
            next_curses={},     # curses won this question, applied to the next one
            reveal=None, static=None, final=None,
            rescued=False,      # the once-a-show "back on air" rescue has been used
            listeners={"answers": 0, "right": 0},    # watchers' running total for the night
            # The show log, one per seat, for the end-of-show card. ghosted = the question they died on.
            log=[{"right": 0, "haunts": 0, "escapes": 0, "ghosted": None, "steals": 0, "rigs": 0}
                 for _ in s["seats"]],
        )
        self.next_question(room, s)

    def remember(self, s, text):
        """Note a question as asked, for the no-repeats list."""
        mark_seen([text], set(s.get("bank_texts") or []))

    def living(self, s):
        """Seats still alive, in seat order."""
        return [i for i in range(len(s["seats"])) if i not in s["pub"]["ghosts"]]

    def is_ghost(self, s, seat):
        return seat in s["pub"]["ghosts"]

    # ======================================================================================================
    # The question round
    # ======================================================================================================
    def next_question(self, room, s):
        """Ask the next question, or go to the Sign-Off when the questions are used up or the living are down to
        one (or none)."""
        pub = s["pub"]
        if pub["qno"] >= pub["rounds"] or len(self.living(s)) <= 1:
            self.start_final(room, s)
            return
        pub["qno"] += 1
        s["round"] = pub["qno"]
        text, right, wrongs = s["deck"][pub["qno"] - 1]
        choices = shuffled([right] + wrongs)
        s["q"] = {"text": text, "choices": choices, "right": choices.index(right)}   # server copy with the answer
        s["listen"] = {}
        self.remember(s, text)

        # Curses won last question land now, but only on players who are still alive.
        pub["curses"] = {k: v for k, v in pub["next_curses"].items() if int(k) in self.living(s)}
        pub["next_curses"] = {}
        pub["reveal"] = pub["static"] = None

        # Each player's own copy of the question, with their curse applied.
        for seat in range(len(s["seats"])):
            curse = pub["curses"].get(str(seat), {}).get("type")
            view = {"text": text, "choices": list(choices)}
            if curse == "blackout":
                view["text"] = None                  # the page shows a blacked-out bar instead
            elif curse == "garble":
                view["choices"] = [garble(c) for c in choices]
            s["hidden"][seat]["q"] = view
        s["clock"] = int(self.option(s, "clock"))
        s["must"] = list(range(len(s["seats"])))     # everyone answers a question, ghosts too
        self.phase(s, "question", seconds=s["clock"], everyone=True)

    def rush_deadline(self, s, seat):
        """When a "rush"-cursed player's line goes dead (time.time() seconds), or None."""
        if s["pub"]["curses"].get(str(seat), {}).get("type") != "rush":
            return None
        return s["phase_at"] + max(3, s["clock"] - RUSH_CUT)

    @move("answer", phase="question")
    def answer_move(self, room, s, seat, data):
        """{pick: 0-3, target: a living seat (ghosts only, optional)}. First answer counts: speed scores."""
        pick = self.num(data, "pick", 0, 3)
        if pick is None:
            return "Pick one of the four answers."
        dead = self.rush_deadline(s, seat)
        if dead and time.time() > dead:
            return "Too late: a ghost rushed you and your line went dead."
        target = None
        if self.is_ghost(s, seat):
            target = self.num(data, "target", 0, len(s["seats"]) - 1)
            if target is not None and target not in self.living(s):
                target = None                        # a stale page naming someone who's already a ghost
        return self.answer(s, seat, {"pick": pick, "t": round(time.time() - s["phase_at"], 2), "target": target},
                           change=False)

    @move("listen", phase=("question", "final"), watchers=True)
    def listen_move(self, room, s, seat, data):
        """A watcher answering along at home: {pick}. Scores nothing for the players, but the reveal shows how the
        listeners did. Seated players answer with "answer" / "final" instead."""
        if seat is not None:
            return "You're on the air: answer with the buttons above."
        hi = 3 if s.get("phase") == "question" else 1
        pick = self.num(data, "pick", 0, hi)
        if pick is None:
            return "Pick an answer."
        pid = getattr(room, "current_pid", None) or f"w{len(s['listen'])}"
        if pid in s["listen"]:
            return "You've already answered this one."
        s["listen"][pid] = pick
        return None

    def handle(self, room, pid, action, data):
        # Kit moves get a seat, not a player id; note who sent it so one listener counts once per question.
        room.current_pid = pid
        try:
            return super().handle(room, pid, action, data)
        finally:
            room.current_pid = None

    def end_question(self, room, s):
        """Score the question: living right = points (quicker = more), living wrong = Static Room, ghosts right =
        a curse on someone next question."""
        pub, q = s["pub"], s["q"]
        got = self.answers(s)
        picks, sent = [], []
        for seat in range(len(s["seats"])):
            a = got.get(seat)
            right = bool(a) and a["pick"] == q["right"]
            gain = 0
            if right:
                pub["log"][seat]["right"] += 1
            if self.is_ghost(s, seat):
                if right:
                    gain = 300
                    tgt = a.get("target")
                    if tgt is not None and tgt in self.living(s) and str(tgt) not in pub["next_curses"]:
                        kind = random.choice(list(CURSES))
                        pub["next_curses"][str(tgt)] = {"type": kind, "by": seat}
            else:
                if right:
                    # 500 for being right, up to 500 more for being quick
                    gain = 500 + round(500 * max(0.0, 1 - a["t"] / max(1, s["clock"])))
                else:
                    sent.append(seat)
                    # A curse that worked pays the ghost who cast it
                    c = pub["curses"].get(str(seat))
                    if c:
                        self.points(s, c["by"], 250)
                        pub["log"][c["by"]]["haunts"] += 1
            if gain:
                self.points(s, seat, gain)
            picks.append({"seat": seat, "pick": a["pick"] if a else None, "right": right, "gain": gain,
                          "ghost": self.is_ghost(s, seat)})
        # The listeners at home (watchers who answered along): how many, how many right, what they picked most.
        heard = list(s.get("listen", {}).values())
        listeners = None
        if heard:
            n_right = sum(1 for p in heard if p == q["right"])
            pub["listeners"]["answers"] += len(heard)
            pub["listeners"]["right"] += n_right
            listeners = {"n": len(heard), "right": n_right, "top": max(set(heard), key=heard.count)}
        pub["reveal"] = {"text": q["text"], "choices": q["choices"], "right": q["right"], "picks": picks,
                         "sent": sent, "curses": dict(pub["next_curses"]), "listeners": listeners}
        answer = q["choices"][q["right"]]
        if sent:
            names = ", ".join(self.who(room, s, i) for i in sent)
            self.say(s, f"It was {answer}. Into the Static Room: {names}.", "bad")
        else:
            self.say(s, f"It was {answer}. Every living player got it.", "good")
        for k, c in pub["next_curses"].items():
            self.say(s, f"{self.who(room, s, c['by'])} haunts {self.who(room, s, int(k))} next question.")
        self.phase(s, "reveal", seconds=REVEAL_SECONDS)

    def end_reveal(self, room, s):
        sent = s["pub"]["reveal"]["sent"] if s["pub"]["reveal"] else []
        if sent:
            self.start_static(room, s, sent)
        else:
            self.next_question(room, s)

    # ======================================================================================================
    # The Static Room: one minigame for everyone who got the question wrong
    # ======================================================================================================
    def start_static(self, room, s, players):
        if not s["minis"]:
            s["minis"] = shuffled(list(MINIGAMES))
        kind = s["minis"].pop()
        ghosts = list(s["pub"]["ghosts"])
        board = {"kind": kind, "name": MINIGAMES[kind], "players": players, "ghosts": ghosts, "result": None}
        mini = {"kind": kind}                         # the secret half (server only)
        if kind == "dial":
            board["dials"] = 3
        elif kind == "lines":
            # Enough channels that it's a gamble, not a certainty, however many are in the room
            board["channels"] = max(5, len(players) + len(ghosts) + 2)
        elif kind == "count":
            sym = random.choice(COUNT_SYMBOLS)
            row = [random.choice(COUNT_SYMBOLS) for _ in range(random.randint(20, 26))]
            board.update(row=row, symbol=sym)
            mini["answer"] = row.count(sym)
        elif kind == "odd":
            many, odd = random.choice(ODD_PAIRS)
            size = 25                                  # a 5 x 5 grid
            at = random.randrange(size)
            board["grid"] = [odd if i == at else many for i in range(size)]
            mini["answer"] = at
        elif kind == "call":
            # The run itself is secret: extra_view shows it only for the first CALL_SHOW seconds, so a page that
            # reloads (or a slow phone) can't keep reading it.
            mini["answer"] = [random.randrange(len(CALL_SYMBOLS)) for _ in range(CALL_LEN)]
            board.update(length=CALL_LEN, symbols=CALL_SYMBOLS, show=CALL_SHOW)
        s["mini"] = mini
        s["pub"]["static"] = board
        s["must"] = players + ghosts                   # only these two groups move in the Static Room
        self.phase(s, "static", seconds=STATIC_SECONDS, everyone=True)

    @move("play", phase="static")
    def play_move(self, room, s, seat, data):
        """A Static Room player's go: {value} (a dial, a channel, a count or a grid cell)."""
        board = s["pub"]["static"]
        if seat not in board["players"]:
            return "You're not in the Static Room this time."
        kind = board["kind"]
        if kind == "call":
            # {seq: [symbol index, ...]} the whole run at once (the page collects the taps)
            seq = data.get("seq")
            if not isinstance(seq, list) or len(seq) != board["length"]:
                return f"Tap all {board['length']} symbols."
            try:
                seq = [int(x) for x in seq]
            except (TypeError, ValueError):
                return "That isn't a Call Sign."
            if any(x < 0 or x >= len(CALL_SYMBOLS) for x in seq):
                return "That isn't a Call Sign."
            return self.answer(s, seat, {"value": seq}, change=False)
        hi = {"dial": board.get("dials", 3) - 1, "lines": board.get("channels", 5) - 1, "count": 99, "odd": 24}[kind]
        value = self.num(data, "value", 0, hi)
        if value is None:
            return "That doesn't fit this minigame."
        return self.answer(s, seat, {"value": value}, change=False)

    @move("rig", phase="static")
    def rig_move(self, room, s, seat, data):
        """A ghost's go: in Dead Dial / Crossed Lines {value} = the dial to kill / channel to jam; in the two skill
        games {target} = which player they bet will drop."""
        board = s["pub"]["static"]
        if not self.is_ghost(s, seat) or seat not in board["ghosts"]:
            return "Only ghosts rig the Static Room."
        if board["kind"] in ("dial", "lines"):
            hi = board["dials"] - 1 if board["kind"] == "dial" else board["channels"] - 1
            value = self.num(data, "value", 0, hi)
            if value is None:
                return "Pick one to jam."
            return self.answer(s, seat, {"value": value}, change=False)
        target = self.num(data, "target", 0, len(s["seats"]) - 1)
        if target not in board["players"]:
            return "Bet on someone in the Static Room."
        return self.answer(s, seat, {"target": target}, change=False)

    def end_static(self, room, s):
        """Work out who escapes the Static Room. The losers become ghosts."""
        board, mini = s["pub"]["static"], s["mini"]
        got = self.answers(s)
        kind = board["kind"]
        plays = {seat: got[seat]["value"] for seat in board["players"] if seat in got}
        rigs = {seat: got[seat] for seat in board["ghosts"] if seat in got}
        lost, why = [], {}

        if kind == "dial":
            # The ghosts' most-picked dial is dead. No ghost votes (or no ghosts): the station picks one.
            votes = [r["value"] for r in rigs.values()]
            if votes:
                top = max(votes.count(v) for v in set(votes))
                dead = random.choice(sorted({v for v in votes if votes.count(v) == top}))
            else:
                dead = random.randrange(board["dials"])
            board["dead"] = dead
            for seat in board["players"]:
                if seat not in plays:
                    lost.append(seat); why[seat] = "froze"
                elif plays[seat] == dead:
                    lost.append(seat); why[seat] = "dead dial"
            for g, r in rigs.items():                   # ghosts whose dial took someone get paid
                n = sum(1 for p in lost if plays.get(p) == r["value"])
                if n:
                    self.points(s, g, 300 * n)
                    s["pub"]["log"][g]["rigs"] += n
        elif kind == "lines":
            jammed = sorted({r["value"] for r in rigs.values()})
            if not jammed:                              # no ghosts yet: the station jams one channel itself
                jammed = [random.randrange(board["channels"])]
            board["jammed"] = jammed
            for seat in board["players"]:
                ch = plays.get(seat)
                if ch is None:
                    lost.append(seat); why[seat] = "froze"
                elif ch in jammed:
                    lost.append(seat); why[seat] = "jammed"
                elif list(plays.values()).count(ch) > 1:
                    lost.append(seat); why[seat] = "crossed lines"
            for g, r in rigs.items():
                n = sum(1 for p in lost if plays.get(p) == r["value"] and why[p] == "jammed")
                if n:
                    self.points(s, g, 300 * n)
                    s["pub"]["log"][g]["rigs"] += n
        else:                                           # count / odd / call: right answer escapes
            board["answer"] = mini["answer"]
            for seat in board["players"]:
                if plays.get(seat) != mini["answer"]:
                    lost.append(seat); why[seat] = "froze" if seat not in plays else "wrong"
            for g, r in rigs.items():                   # a ghost's bet that came in
                if r.get("target") in lost:
                    self.points(s, g, 300)
                    s["pub"]["log"][g]["rigs"] += 1

        pub = s["pub"]
        for seat in board["players"]:
            if seat not in lost:
                self.points(s, seat, 200)               # a little something for getting out alive
                pub["log"][seat]["escapes"] += 1
        for seat in lost:
            pub["ghosts"].append(seat)
            pub["log"][seat]["ghosted"] = pub["qno"]
        board["result"] = {
            "plays": {str(k): v for k, v in plays.items()},
            "rigs": {str(k): v for k, v in rigs.items()},
            "lost": lost, "why": {str(k): v for k, v in why.items()},
            "rescue": False,
        }
        if kind == "call":
            board["answer"] = mini["answer"]            # now everyone may see the run
        if lost:
            self.say(s, f"{board['name']}: {', '.join(self.who(room, s, i) for i in lost)} "
                        f"{'is' if len(lost) == 1 else 'are'} a ghost now.", "bad")
        else:
            self.say(s, f"{board['name']}: everyone made it out.", "good")

        # Back on air: everyone is dead in the first half of the show. Once per game the station pulls them all
        # back (points kept) instead of jumping straight to a Sign-Off with nobody alive.
        if not self.living(s) and not pub["rescued"] and pub["qno"] < pub["rounds"] * RESCUE_BY:
            pub["rescued"] = True
            pub["ghosts"] = []
            pub["next_curses"] = {}
            for seat in lost:
                pub["log"][seat]["ghosted"] = None
            board["result"]["rescue"] = True
            self.say(s, "Everyone's dead this early? The station pulls you all back on air. Once.", "good")
        self.phase(s, "aftermath", seconds=AFTER_SECONDS)

    def end_aftermath(self, room, s):
        self.next_question(room, s)

    # ======================================================================================================
    # The Sign-Off: everyone races to the exit
    # ======================================================================================================
    def start_final(self, room, s):
        pub = s["pub"]
        living, ghosts = self.living(s), list(pub["ghosts"])
        pos = {}

        def leader(group):
            return max(group, key=lambda i: (s["scores"][i], -i)) if group else None
        lead_l, lead_g = leader(living), leader(ghosts)
        for i in living:
            pos[str(i)] = LIVING_LEADER_START if i == lead_l and len(living) > 1 else LIVING_START
        if len(living) == 1:
            pos[str(living[0])] = LIVING_LEADER_START  # the last one standing earned the head start
        for i in ghosts:
            pos[str(i)] = GHOST_LEADER_START if i == lead_g and len(ghosts) > 1 else GHOST_START
        if not living:                                  # everyone died: a level race, best score a step ahead
            for i in ghosts:
                pos[str(i)] = GHOST_LEADER_START if i == lead_g else GHOST_START
        pub["final"] = {"pos": pos, "start": dict(pos), "n": 0, "max": FINAL_MAX, "q": None, "last": None,
                        "dead": ghosts,    # who was a ghost when the Sign-Off began (for "came back from the dead")
                        "door": [],        # who faces the last door (four answers) on this question
                        "far": max(pos.values()) if pos else GHOST_START}   # track length for the page
        pub["reveal"] = pub["static"] = None
        pub["curses"] = pub["next_curses"] = {}
        self.say(s, "Sign-Off: first to the exit wins. A ghost who gets there first comes back to life.", "good")
        self.final_question(room, s)

    def final_question(self, room, s):
        f = s["pub"]["final"]
        text, right, wrongs = s["final_deck"][f["n"]]
        f["n"] += 1
        self.remember(s, text)
        choices = shuffled([right, random.choice(wrongs)])     # two choices: quick to read, quick to tap
        s["q"] = {"text": text, "choices": choices, "right": choices.index(right)}
        f["q"] = {"text": text, "choices": choices}               # no curses here, so everyone can see the same copy
        f["last"] = None
        s["listen"] = {}
        # The last door: anyone one step from the exit gets the same question with all four answers, so the
        # leader can't coast through on a coin flip. Their copy goes in their own hidden slot.
        four = shuffled([right] + list(wrongs))
        s["q4"] = {"choices": four, "right": four.index(right)}
        f["door"] = [i for i in range(len(s["seats"])) if 0 < f["pos"][str(i)] <= LAST_DOOR]
        for seat in range(len(s["seats"])):
            s["hidden"][seat]["fq"] = {"text": text, "choices": four} if seat in f["door"] else None
        s["must"] = list(range(len(s["seats"])))
        self.phase(s, "final", seconds=FINAL_SECONDS, everyone=True)

    @move("final", phase="final")
    def final_move(self, room, s, seat, data):
        at_door = seat in s["pub"]["final"]["door"]
        pick = self.num(data, "pick", 0, 3 if at_door else 1)
        if pick is None:
            return "Pick one of the four." if at_door else "Pick one of the two."
        return self.answer(s, seat, {"pick": pick, "t": round(time.time() - s["phase_at"], 2)}, change=False)

    def end_final(self, room, s):
        f, q, pub = s["pub"]["final"], s["q"], s["pub"]
        got = self.answers(s)
        moved, slipped = [], []
        before = dict(f["pos"])                       # where everyone stood before this question (for catches)
        for seat in range(len(s["seats"])):
            a = got.get(seat)
            key = str(seat)
            right = q["right"] if seat not in f["door"] else s["q4"]["right"]
            if a and a["pick"] == right:
                f["pos"][key] = max(0, f["pos"][key] - 1)
                moved.append(seat)
            elif not self.is_ghost(s, seat) and LIVING_SLIP and f["pos"][key] < f["start"][key]:
                # The living lose their footing on a miss (never further back than where they started); the dead
                # just float. This is what gives the ghosts a real chance to catch up.
                f["pos"][key] += 1
                slipped.append(seat)

        # Stolen life: a ghost who was behind a living player, and draws level with or passes them on a question that
        # player MISSED, has caught them: the two swap who's alive (each keeps their own step). Each living player
        # can only be taken once a question, someone who just lost their life can't steal it straight back, and a
        # ghost on the exit has already won so it doesn't bother.
        steals = []
        if STEAL:
            taken = set()
            for g in moved:
                if not self.is_ghost(s, g) or f["pos"][str(g)] == 0 or g in f.get("robbed", []):
                    continue
                gk = str(g)
                prey = [i for i in self.living(s) if i not in taken and i not in moved
                        and before[gk] > before[str(i)] and f["pos"][gk] <= f["pos"][str(i)]]
                if not prey:
                    continue
                victim = max(prey, key=lambda i: (s["scores"][i], -i))   # the richest one on that step
                taken.add(victim)
                pub["ghosts"] = [victim if x == g else x for x in pub["ghosts"]]
                # The new ghost floats from here; the one who came back can slip from here on (not further back
                # than where they are now, so the swap itself never costs anyone a step).
                f["start"][str(victim)] = f["start"][str(g)] = f["pos"][str(g)]
                pub["log"][g]["steals"] += 1
                steals.append([g, victim])
                self.say(s, f"{self.who(room, s, g)} stole {self.who(room, s, victim)}'s life!", "bad")
        f["robbed"] = [v for g, v in steals]           # can't steal back on the very next question

        heard = list(s.get("listen", {}).values())
        f["last"] = {"right": q["right"], "moved": moved, "slipped": slipped, "steals": steals,
                     "door": list(f["door"]), "right4": s["q4"]["right"],
                     "picks": {str(k): v["pick"] for k, v in got.items()},
                     "listeners": {"n": len(heard), "right": sum(1 for p in heard if p == q["right"])} if heard else None}
        self.phase(s, "finalshow", seconds=FINAL_SHOW_SECONDS)

    def end_finalshow(self, room, s):
        f = s["pub"]["final"]
        out = [i for i in range(len(s["seats"])) if f["pos"][str(i)] == 0]
        if out or f["n"] >= f["max"] or f["n"] >= len(s["final_deck"]):
            if not out:                                # nobody made it: closest wins
                best = min(f["pos"].values())
                out = [i for i in range(len(s["seats"])) if f["pos"][str(i)] == best]
            # Several at the exit at once: the living beat the ghosts, then the most points
            alive = [i for i in out if not self.is_ghost(s, i)]
            pool = alive or out
            top = max(s["scores"][i] for i in pool)
            winners = [i for i in pool if s["scores"][i] == top]
            names = " and ".join(self.who(room, s, i) for i in winners)
            # A ghost at the exit, or someone who stole their way back to life, "came back from the dead".
            f["risen"] = [i for i in winners if self.is_ghost(s, i) or i in f.get("dead", [])]
            if f["risen"]:
                text = f"{names} came back from the dead and won!"
            else:
                text = f"{names} signed off alive and won!"
            self.win(room, s, winners, text)
            return
        self.final_question(room, s)

    # ======================================================================================================
    # Who the "everyone" phases wait for
    # ======================================================================================================
    def waiting_on(self, room, s):
        """Only the players who have a move in this phase (the Static Room doesn't wait for the safe living
        players), and not a rushed player whose line has gone dead."""
        base = super().waiting_on(room, s)
        must = s.get("must")
        now = time.time()
        out = []
        for i in base:
            if must is not None and i not in must:
                continue
            if s.get("phase") == "question":
                dead = self.rush_deadline(s, i)
                if dead and now > dead:
                    continue
            out.append(i)
        return out

    def extra_view(self, room, s, seat):
        """Tell each page who still has to move (the kit's own list counts everyone). Watchers get the plain
        question so they can follow along (they can't answer, so a curse means nothing to them)."""
        if not s.get("started"):
            return {}
        out = {"must": s.get("must") or [], "waitingOn": self.waiting_on(room, s)}
        if seat is None and s.get("phase") == "question" and s.get("q"):
            out["watchQ"] = {"text": s["q"]["text"], "choices": s["q"]["choices"]}
        if s.get("phase") == "static" and (s["pub"].get("static") or {}).get("kind") == "call":
            left = s["phase_at"] + CALL_SHOW - time.time()
            if left > 0:                                 # the run is only sent while it's meant to be on screen
                out["callSign"] = s["mini"]["answer"]
                out["callLeft"] = round(left, 2)
        if seat is not None:
            dead = self.rush_deadline(s, seat) if s.get("phase") == "question" else None
            out["rushLeft"] = round(max(0.0, dead - time.time()), 1) if dead else None
        return out

    # ======================================================================================================
    # Bots
    # ======================================================================================================
    BOT_SKILL = 0.6          # chance a bot knows a main question (else it guesses)

    def bot(self, room, s, seat):
        ph = s["phase"]
        if ph == "question":
            q = s["q"]
            know = random.random() < self.BOT_SKILL
            pick = q["right"] if know else random.randrange(4)
            data = {"pick": pick}
            if self.is_ghost(s, seat):
                alive = self.living(s)
                if alive:                               # haunt whoever's winning (bots are petty)
                    data["target"] = max(alive, key=lambda i: s["scores"][i])
            return "answer", data
        if ph == "static":
            board = s["pub"]["static"]
            kind = board["kind"]
            if seat in board["players"]:
                if kind == "dial":
                    return "play", {"value": random.randrange(board["dials"])}
                if kind == "lines":
                    return "play", {"value": random.randrange(board["channels"])}
                if kind == "count":
                    ans = s["mini"]["answer"]
                    return "play", {"value": ans if random.random() < .6 else max(0, ans + random.choice([-1, 1]))}
                if kind == "call":
                    seq = list(s["mini"]["answer"])
                    if random.random() >= .6:            # a bot that misremembers one symbol
                        k = random.randrange(len(seq))
                        seq[k] = (seq[k] + 1) % len(CALL_SYMBOLS)
                    return "play", {"seq": seq}
                ans = s["mini"]["answer"]
                return "play", {"value": ans if random.random() < .65 else random.randrange(25)}
            if seat in board["ghosts"]:
                if kind == "dial":
                    return "rig", {"value": random.randrange(board["dials"])}
                if kind == "lines":
                    return "rig", {"value": random.randrange(board["channels"])}
                return "rig", {"target": random.choice(board["players"])}
            return None
        if ph == "final":
            if seat in s["pub"]["final"]["door"]:          # the last door: four answers, so a guess is 1 in 4
                return "final", {"pick": s["q4"]["right"] if random.random() < .7 else random.randrange(4)}
            right = s["q"]["right"]
            return "final", {"pick": right if random.random() < .7 else random.randrange(2)}
        return None


def garble(text):
    """Turn about half the letters of an answer into static: 'Mount Everest' -> 'M▒u▒t ▒ve▒e▒t'."""
    out = []
    for i, ch in enumerate(text):
        out.append("▒" if ch.isalnum() and i > 0 and random.random() < .45 else ch)
    return "".join(out)
