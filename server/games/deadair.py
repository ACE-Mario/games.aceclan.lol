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

Who sees what:
    s["pub"]               everyone: the scoreboard bits, ghosts, curses, reveals, minigame boards
    s["hidden"][seat]["q"] the question as THAT player sees it (a cursed player's copy is blacked out or garbled),
                           so a haunted player can't dodge a curse by reading someone else's copy
    s["deck"], s["mini"]   server only: the answers, which dial is dead, which channels are jammed

Files: questions.txt next to the page ("question | right answer | wrong | wrong | wrong" per line; edit it while
the server runs). Settings and rules text: game.json. Page: party/deadair/deadair.js.
"""
import random
import time

from .kit import KitGame, move, shuffled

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

# The four Static Room minigames. Two are rigged by the ghosts, two are quick skill checks the ghosts bet on.
MINIGAMES = {
    "dial": "Dead Dial",          # pick one of three dials; the ghosts secretly choose which one is dead
    "lines": "Crossed Lines",     # pick a channel; jammed by a ghost, or shared with someone else = you're gone
    "count": "Count the Clicks",  # count one symbol in a burst of static
    "odd": "Odd Signal",          # tap the one cell that's different
}

# What a ghost's haunt does to a living player's next question (the page explains each).
CURSES = {
    "blackout": "Blackout: the question is blacked out, only the answers show",
    "garble": "Garble: the answers come through half static",
    "rush": f"Rush: {RUSH_CUT} seconds less to answer",
}

COUNT_SYMBOLS = ["▲", "●", "■", "◆"]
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
        deck = shuffled(bank)
        s["deck"] = deck[:rounds]                    # main questions (server only)
        s["final_deck"] = deck[rounds:rounds + FINAL_MAX]
        s["minis"] = shuffled(list(MINIGAMES))       # minigames come round in a shuffled order, no repeats till all played
        s["pub"].update(
            rounds=rounds, qno=0,
            ghosts=[],          # seats that are ghosts now (they never leave s["seats"], they just play differently)
            curses={},          # {"seat": {"type", "by"}} on the question being asked
            next_curses={},     # curses won this question, applied to the next one
            reveal=None, static=None, final=None,
        )
        self.next_question(room, s)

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
            if gain:
                self.points(s, seat, gain)
            picks.append({"seat": seat, "pick": a["pick"] if a else None, "right": right, "gain": gain,
                          "ghost": self.is_ghost(s, seat)})
        pub["reveal"] = {"text": q["text"], "choices": q["choices"], "right": q["right"], "picks": picks,
                         "sent": sent, "curses": dict(pub["next_curses"])}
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
        else:                                           # count / odd: right answer escapes
            board["answer"] = mini["answer"]
            for seat in board["players"]:
                if plays.get(seat) != mini["answer"]:
                    lost.append(seat); why[seat] = "froze" if seat not in plays else "wrong"
            for g, r in rigs.items():                   # a ghost's bet that came in
                if r.get("target") in lost:
                    self.points(s, g, 300)

        for seat in board["players"]:
            if seat not in lost:
                self.points(s, seat, 200)               # a little something for getting out alive
        for seat in lost:
            s["pub"]["ghosts"].append(seat)
        board["result"] = {
            "plays": {str(k): v for k, v in plays.items()},
            "rigs": {str(k): v for k, v in rigs.items()},
            "lost": lost, "why": {str(k): v for k, v in why.items()},
        }
        if lost:
            self.say(s, f"{board['name']}: {', '.join(self.who(room, s, i) for i in lost)} "
                        f"{'is' if len(lost) == 1 else 'are'} a ghost now.", "bad")
        else:
            self.say(s, f"{board['name']}: everyone made it out.", "good")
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
        pub["final"] = {"pos": pos, "start": dict(pos), "n": 0, "max": FINAL_MAX, "q": None, "last": None}
        pub["reveal"] = pub["static"] = None
        pub["curses"] = pub["next_curses"] = {}
        self.say(s, "Sign-Off: first to the exit wins. A ghost who gets there first comes back to life.", "good")
        self.final_question(room, s)

    def final_question(self, room, s):
        f = s["pub"]["final"]
        text, right, wrongs = s["final_deck"][f["n"]]
        f["n"] += 1
        choices = shuffled([right, random.choice(wrongs)])     # two choices: quick to read, quick to tap
        s["q"] = {"text": text, "choices": choices, "right": choices.index(right)}
        f["q"] = {"text": text, "choices": choices}               # no curses here, so everyone can see the same copy
        f["last"] = None
        s["must"] = list(range(len(s["seats"])))
        self.phase(s, "final", seconds=FINAL_SECONDS, everyone=True)

    @move("final", phase="final")
    def final_move(self, room, s, seat, data):
        pick = self.num(data, "pick", 0, 1)
        if pick is None:
            return "Pick one of the two."
        return self.answer(s, seat, {"pick": pick, "t": round(time.time() - s["phase_at"], 2)}, change=False)

    def end_final(self, room, s):
        f, q = s["pub"]["final"], s["q"]
        got = self.answers(s)
        moved, slipped = [], []
        for seat in range(len(s["seats"])):
            a = got.get(seat)
            key = str(seat)
            if a and a["pick"] == q["right"]:
                f["pos"][key] = max(0, f["pos"][key] - 1)
                moved.append(seat)
            elif not self.is_ghost(s, seat) and LIVING_SLIP and f["pos"][key] < f["start"][key]:
                # The living lose their footing on a miss (never further back than where they started); the dead
                # just float. This is what gives the ghosts a real chance to catch up.
                f["pos"][key] += 1
                slipped.append(seat)
        f["last"] = {"right": q["right"], "moved": moved, "slipped": slipped,
                     "picks": {str(k): v["pick"] for k, v in got.items()}}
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
            if not alive:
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
            right = s["q"]["right"]
            return "final", {"pick": right if random.random() < .7 else random.randrange(2)}
        return None


def garble(text):
    """Turn about half the letters of an answer into static: 'Mount Everest' -> 'M▒u▒t ▒ve▒e▒t'."""
    out = []
    for i, ch in enumerate(text):
        out.append("▒" if ch.isalnum() and i > 0 and random.random() < .45 else ch)
    return "".join(out)
