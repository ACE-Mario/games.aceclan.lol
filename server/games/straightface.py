"""Straight Face: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

A bluffing party game played on phones. Each round shows a strange but TRUE fact with one bit missing:

    "Wombats are famous for doing poos shaped like ___."

1. Write  (everyone at once): each player writes a fake answer that sounds true ("tiny stars"). Writing the real
          answer is refused ("that's the truth, write a fake!") but earns a small Know-it-all bonus.
2. Vote   (everyone at once): every fake plus the truth are shown in a shuffled list. With only a few players the
          game adds house fibs from the question bank, so there are always at least four choices. Everyone picks
          the one they think is real (never their own). A player can also Bet on their pick once per game:
          right doubles what the truth is worth, wrong costs points.
3. Reveal: who fell for what, then the truth.

Scoring (the last round counts double when that option is on):
    picked the truth              +1000          (+1000 more if you bet on it, -500 if you bet and were wrong)
    each player fooled by you     +500
    knew the real answer          +250 once a round (you still have to write a fake)

Questions live in questions.txt next to the page (format at the top of that file). The server reads it again
whenever it changes. Settings (rounds, clocks, double last round) and the rules text are in game.json.
"""
import random
import re

from .kit import KitGame, move, shuffled

# ---- Points (kept together so they're easy to tune with `gamekit.py sim straightface`) --------------------------
TRUTH = 1000          # you found the real answer
FOOLED = 500          # per player who picked your fake
KNOW_IT_ALL = 250     # you typed the real answer while writing (once per round)
BET_LOSS = 500        # you bet on a fake

MIN_CHOICES = 4       # house fibs top the vote list up to this many choices
MAX_FIB = 60          # longest fake answer, in characters

# Words that don't change what an answer means: "the moon" = "moon", "a pig" = "pig".
_FILLER = {"a", "an", "the", "some", "of", "its", "their", "his", "her"}


def norm(text):
    """Text cut down to what matters for "is this the same answer?": lower case, letters and digits only, no
    little filler words, simple plurals folded ("cubes" -> "cube")."""
    words = re.sub(r"[^a-z0-9 ]+", " ", str(text).lower().replace("&", " and ")).split()
    out = []
    for w in words:
        if w in _FILLER:
            continue
        if len(w) > 3 and w.endswith("es") and not w.endswith("ses"):
            w = w[:-2]
        elif len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
            w = w[:-1]
        out.append(w)
    return " ".join(out)


def parse_question(line):
    """One questions.txt line -> a question dict, or None when the line doesn't read right.
    topic | fact with ___ | real answer | other ways to write it (;) | house fibs (;)"""
    parts = [p.strip() for p in line.split("|")]
    if len(parts) != 5 or "___" not in parts[1] or not parts[2]:
        return None
    topic, fact, truth, alts, fibs = parts
    alts = [a.strip() for a in alts.split(";") if a.strip()]
    fibs = [f.strip() for f in fibs.split(";") if f.strip()]
    same = {norm(truth)} | {norm(a) for a in alts}
    fibs = [f for f in fibs if norm(f) not in same]       # a house fib that's secretly the truth would be unfair
    if len(fibs) < 2:
        return None
    return {"topic": topic, "fact": fact, "truth": truth, "same": sorted(same), "fibs": fibs}


class StraightFace(KitGame):
    id = "straightface"      # the folder name; never change it once people have played (rejoin links use it)
    spectate = True          # watchers can follow along (they see the vote list and the reveal, not who wrote what)
    REVEAL_BASE = 7          # seconds the reveal stays up, plus a little per choice so long lists can be read
    REVEAL_PER = 1.2
    REVEAL_MAX = 18

    # ---- Questions ---------------------------------------------------------------------------------------------
    def questions(self):
        """questions.txt as a list of question dicts, skipping lines that don't read right."""
        out = []
        for line in self.lines("questions.txt"):
            q = parse_question(line)
            if q:
                out.append(q)
        return out

    def is_truth(self, q, text):
        """Is this typed answer really the true one? Exact match after norm(), or the truth's main words inside
        it ("a big lobster" for "lobster"), so a player can't sneak the truth in as a "fake"."""
        n = norm(text)
        if not n:
            return False
        for same in q["same"]:
            if n == same:
                return True
            if len(same) >= 4 and re.search(rf"\b{re.escape(same)}\b", n):
                return True
        return False

    # ---- Start of a game -------------------------------------------------------------------------------------
    def setup(self, room, s):
        bank = self.questions()
        rounds = int(self.option(s, "rounds"))
        if len(bank) < rounds:
            return f"There are only {len(bank)} questions in questions.txt. Add more, or pick fewer rounds."
        n = len(s["seats"])
        s["deck"] = shuffled(bank)[:rounds]      # kept out of s["pub"], so nobody can read ahead
        s["pub"]["rounds"] = rounds
        s["pub"]["double"] = self.option(s, "double") == "on"
        s["bets_left"] = [1] * n                 # one Bet per player per game
        # Running totals for the end-of-game awards.
        s["stats"] = {"fooled": [0] * n, "found": [0] * n, "fell": [0] * n}
        for i in range(n):
            s["hidden"][i]["bets"] = 1
        self.ask(room, s)

    def question(self, s):
        return s["deck"][s["round"] - 1]

    def worth(self, s):
        """This round's multiplier: 2 on the last round when "Last round counts double" is on."""
        last = s["round"] >= s["pub"]["rounds"]
        return 2 if (last and s["pub"]["double"]) else 1

    def ask(self, room, s):
        """Show the next fact and start the writing clock."""
        q = self.question(s)
        s["pub"].update(topic=q["topic"], fact=q["fact"], worth=self.worth(s), choices=None, reveal=None,
                        last=s["round"] >= s["pub"]["rounds"])
        for h in s["hidden"]:
            h.pop("own", None)                   # last round's "this one is yours" mark
            h.pop("knew", None)
        self.phase(s, "write", seconds=int(self.option(s, "write_clock")), everyone=True)

    # ---- Moves -------------------------------------------------------------------------------------------------
    @move("fib", phase="write")
    def fib(self, room, s, seat, data):
        """A player's fake answer. Kept in s["answers"], so nobody else sees it until the vote (and even then
        nobody sees whose it is until the reveal)."""
        text = self.text(data, "value", MAX_FIB)
        if not text:
            return "Write a fake answer first."
        q = self.question(s)
        if self.is_truth(q, text):
            # They know it! A small reward, once a round, but they still have to bluff.
            if not s["hidden"][seat].get("knew"):
                s["hidden"][seat]["knew"] = True
                self.points(s, seat, KNOW_IT_ALL)
                self.say(s, f"{self.who(room, s, seat)} knows the real answer (+{KNOW_IT_ALL}). Now they have to fake one.", "good")
            return "That's the real answer! Nice. Now write a fake one to fool everybody."
        return self.answer(s, seat, text)        # changing your fake is fine until the clock runs out

    @move("vote", phase="vote")
    def vote(self, room, s, seat, data):
        """Pick the choice you think is true. data: {pick: choice number, bet: true/false}."""
        choices = s["choice_rows"]
        pick = self.num(data, "pick", 0, len(choices) - 1)
        if pick is None:
            return "Pick one of the answers."
        if seat in choices[pick]["by"]:
            return "That one's yours! Pick the one you think is real."
        bet = bool(data.get("bet")) if isinstance(data, dict) else False
        if bet and s["bets_left"][seat] <= 0:
            return "You've already used your Bet this game."
        return self.answer(s, seat, {"pick": pick, "bet": bet})

    # ---- Phase ends --------------------------------------------------------------------------------------------
    def end_write(self, room, s):
        """Writing is over: build the vote list. Same fakes from two players become one choice (both get credit),
        then house fibs fill it up to MIN_CHOICES, then the truth goes in and everything is shuffled."""
        q = self.question(s)
        rows, seen = [], {}
        for seat, text in sorted(self.answers(s).items()):
            key = norm(text)
            if key in seen:
                seen[key]["by"].append(seat)
                continue
            row = {"text": text, "by": [seat], "kind": "fib"}
            seen[key] = row
            rows.append(row)
        house = [f for f in shuffled(q["fibs"]) if norm(f) not in seen]
        while len(rows) + 1 < MIN_CHOICES and house:
            rows.append({"text": house.pop(), "by": [], "kind": "house"})
        rows.append({"text": q["truth"], "by": [], "kind": "truth"})
        random.shuffle(rows)
        s["choice_rows"] = rows                  # who wrote what stays on the server until the reveal
        s["pub"]["choices"] = [r["text"] for r in rows]
        for seat in range(len(s["seats"])):      # each writer sees which choice is their own (so it's greyed out)
            s["hidden"][seat]["own"] = next((i for i, r in enumerate(rows) if seat in r["by"]), None)
        wrote = sum(len(r["by"]) for r in rows)
        if wrote == 0:
            self.say(s, "Nobody wrote a fake, so the house wrote them all.")
        self.phase(s, "vote", seconds=int(self.option(s, "vote_clock")), everyone=True)

    def end_vote(self, room, s):
        """Score the round and show who fell for what."""
        rows, mult = s["choice_rows"], s["pub"]["worth"]
        votes = self.answers(s)                  # {seat: {"pick": i, "bet": bool}}
        gains = {i: 0 for i in range(len(s["seats"]))}
        pickers = [[] for _ in rows]
        bets = []
        for seat, v in votes.items():
            row = rows[v["pick"]]
            pickers[v["pick"]].append(seat)
            if v["bet"]:
                s["bets_left"][seat] -= 1
                s["hidden"][seat]["bets"] = s["bets_left"][seat]
                bets.append(seat)
            if row["kind"] == "truth":
                gains[seat] += TRUTH * mult * (2 if v["bet"] else 1)
                s["stats"]["found"][seat] += 1
            else:
                s["stats"]["fell"][seat] += 1
                if v["bet"]:
                    gains[seat] -= BET_LOSS * mult
                for author in row["by"]:         # everyone who wrote this fake scores for each player fooled
                    gains[author] += FOOLED * mult
                    s["stats"]["fooled"][author] += 1
        for seat, g in gains.items():
            if g:
                self.points(s, seat, g)
        # The reveal list: fakes first (most fooled at the end, for drama), then the truth last.
        order = sorted(range(len(rows)), key=lambda i: (rows[i]["kind"] == "truth", len(pickers[i])))
        s["pub"]["reveal"] = {
            "rows": [{"text": rows[i]["text"], "kind": rows[i]["kind"], "by": rows[i]["by"], "picked": pickers[i]}
                     for i in order],
            "gains": gains, "bets": bets,
        }
        found = [self.who(room, s, i) for i in pickers[next(i for i, r in enumerate(rows) if r["kind"] == "truth")]]
        q = self.question(s)
        self.say(s, f"The truth: {q['fact'].replace('___', q['truth'].upper())}"
                    + (f" Found by {', '.join(found)}." if found else " Nobody found it!"), "good" if found else "")
        secs = min(self.REVEAL_MAX, self.REVEAL_BASE + self.REVEAL_PER * len(rows))
        self.phase(s, "reveal", seconds=secs)

    def end_reveal(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            s["pub"]["awards"] = self.awards(room, s)
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.ask(room, s)

    def awards(self, room, s):
        """End screen awards: the best liar, the best lie detector and the most gullible. Ties share it; nobody
        gets an award for a total of 0."""
        out = []
        for key, title, line in (("fooled", "Best liar", "fooled people {n} time{s}"),
                                 ("found", "Lie detector", "found the truth {n} time{s}"),
                                 ("fell", "Believes anything", "fell for {n} fake{s}")):
            vals = s["stats"][key]
            best = max(vals) if vals else 0
            if best <= 0:
                continue
            seats = [i for i, v in enumerate(vals) if v == best]
            out.append({"title": title, "seats": seats, "text": line.format(n=best, s="" if best == 1 else "s")})
        return out

    # ---- Bots --------------------------------------------------------------------------------------------------
    def bot(self, room, s, seat):
        """Bots write a house fib from the bank (one nobody else has used) and vote with a fair nose for the
        truth: 45% of the time they spot it, otherwise they fall for something. Now and then they Bet."""
        q = self.question(s)
        if s["phase"] == "write":
            used = {norm(t) for t in self.answers(s).values()}
            free = [f for f in q["fibs"] if norm(f) not in used]
            if not free:                         # a big table ran the bank dry: borrow a fib from another fact
                free = [random.choice(random.choice(s["deck"])["fibs"])]
            return "fib", {"value": random.choice(free)}
        if s["phase"] == "vote":
            rows = s["choice_rows"]
            mine = [i for i, r in enumerate(rows) if seat in r["by"]]
            truth = next(i for i, r in enumerate(rows) if r["kind"] == "truth")
            others = [i for i in range(len(rows)) if i not in mine and i != truth]
            pick = truth if (random.random() < .45 or not others) else random.choice(others)
            bet = s["bets_left"][seat] > 0 and random.random() < .2
            return "vote", {"pick": pick, "bet": bet}
        return None
