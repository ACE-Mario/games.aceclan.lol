"""Blend In: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

An original social-deduction word game. Each round:

  1. answer  Everyone gets a secret question on their own screen ("Name something you find in a garage"). All
             but one get the SAME question. The imposter gets a close decoy ("...under a bed"). Everyone types
             a short answer against the clock.
             Leader's option "mode":
               secret  the imposter isn't told; they just answer their own question and may not realise
               told    the imposter is told they're the imposter and sees only the topic ("home"), so they bluff
  2. vote    Every answer goes up with its name, and the crew's real question is shown. People talk it over
             (voice, or a short comment box) and each votes for who they think had the other question.
  3. result  Who the imposter was, their question, the votes and the points.

Scoring (balanced with `gamekit.py sim blendin`):
  - every player who voted for the imposter: +2
  - the imposter is caught if they alone have the most votes. A tie at the top lets them slip away.
  - an imposter who slips away: +3, plus +1 for every vote that went to someone else

The prompt pairs are in party/blendin/prompts.txt ("topic | crew question | decoy question | crew answers |
decoy answers"). The answer lists are only for bots; players never see them. Edit the file while the server runs.
"""
import random

from .kit import KitGame, move, shuffled

ANSWER_LIMIT = 40        # characters in one answer (it has to fit a card on a phone)
TALK_LIMIT = 90          # characters in one comment during the vote
TALK_PER_ROUND = 4       # comments each player can post in one vote phase (keeps the list readable)
RESULT_SECONDS = 10      # how long the result stays up before the next round


class BlendIn(KitGame):
    id = "blendin"       # the folder name; never change it (rejoin links, hidden.json and Jerry use it)

    # ---- The prompt bank ---------------------------------------------------------------------------------------
    def prompts(self):
        """prompts.txt as a list of dicts. Lines that don't have the five parts are skipped, so a typo in the
        file can't stop a game."""
        out = []
        for line in self.lines("prompts.txt"):
            parts = [p.strip() for p in line.split("|")]
            if len(parts) != 5 or not all(parts[:3]):
                continue
            topic, crew, decoy, crew_words, decoy_words = parts
            out.append({"topic": topic, "crew": crew, "decoy": decoy,
                        "crew_words": words(crew_words), "decoy_words": words(decoy_words)})
        return out

    # ---- Start of a game -----------------------------------------------------------------------------------------
    def setup(self, room, s):
        bank = self.prompts()
        rounds = int(self.option(s, "rounds"))
        if len(bank) < rounds:
            return f"There are only {len(bank)} prompts in prompts.txt. Add more, or pick fewer rounds."
        s["deck"] = shuffled(bank)[:rounds]          # server-only: nobody can read ahead
        s["times_imposter"] = [0] * len(s["seats"])  # spreads the imposter role round the table
        s["imposter"] = None
        s["pub"].update(rounds=rounds, mode=self.option(s, "mode"), history=[])
        self.deal(room, s)

    def deal(self, room, s):
        """Start a round: pick the imposter, give everyone their question, open the answer phase."""
        p = s["deck"][s["round"] - 1]
        live = self.in_seats(s)
        # The imposter is someone who's had the role the fewest times, never the same seat twice in a row
        # (unless there's no one else), picked at random among those.
        fewest = min(s["times_imposter"][i] for i in live)
        pool = [i for i in live if s["times_imposter"][i] == fewest and i != s["imposter"]] or \
               [i for i in live if i != s["imposter"]] or live
        imp = random.choice(pool)
        s["imposter"] = imp
        s["times_imposter"][imp] += 1
        told = self.option(s, "mode") == "told"
        for seat in range(len(s["seats"])):
            if seat == imp:
                # "secret": the imposter sees a normal-looking question and nothing else.
                # "told": they're told, and get only the topic to bluff with.
                s["hidden"][seat] = {"imposter": True, "topic": p["topic"]} if told else {"question": p["decoy"]}
            else:
                s["hidden"][seat] = {"question": p["crew"], "imposter": False} if told else {"question": p["crew"]}
        s["pub"].update(topic=p["topic"], answers=None, question=None, talk=[], result=None)
        self.phase(s, "answer", seconds=int(self.option(s, "clock")), everyone=True)

    # ---- Moves -------------------------------------------------------------------------------------------------------
    @move("answer", phase="answer")
    def give_answer(self, room, s, seat, data):
        """A short answer. Kept in s["answers"] (hidden from everyone else) until the phase ends."""
        text = self.text(data, "text", ANSWER_LIMIT)
        if text is None:
            return "Type an answer first."
        return self.answer(s, seat, text)

    @move("vote", phase="vote")
    def vote(self, room, s, seat, data):
        """A vote for who had the other question. You can change it until the vote closes."""
        target = self.num(data, "seat", 0, len(s["seats"]) - 1)
        if target is None or target in s["out"]:
            return "Pick a player."
        if target == seat:
            return "You can't vote for yourself."
        return self.answer(s, seat, target)

    @move("talk", phase="vote")
    def talk(self, room, s, seat, data):
        """A short comment everyone sees during the vote ("mine fits, a fridge is in a garage!"). For when not
        everyone's on voice."""
        text = self.text(data, "text", TALK_LIMIT)
        if text is None:
            return "Type something first."
        if sum(1 for t in s["pub"]["talk"] if t["seat"] == seat) >= TALK_PER_ROUND:
            return f"That's your {TALK_PER_ROUND} comments for this round."
        s["pub"]["talk"].append({"seat": seat, "text": text})
        return None

    # ---- Phase ends --------------------------------------------------------------------------------------------------
    def end_answer(self, room, s):
        """Answers are in (or the clock ran out): put them all up with names and show the crew's question."""
        p = s["deck"][s["round"] - 1]
        got = self.answers(s)
        s["pub"]["answers"] = [{"seat": i, "text": got.get(i)} for i in self.in_seats(s)]   # None = didn't answer
        s["pub"]["question"] = p["crew"]
        self.say(s, f"Round {s['round']}: the crew's question was \"{p['crew']}\". Who doesn't fit?")
        self.phase(s, "vote", seconds=int(self.option(s, "vote_clock")), everyone=True)

    def end_vote(self, room, s):
        """Count the votes, score the round and show who the imposter was."""
        p = s["deck"][s["round"] - 1]
        imp = s["imposter"]
        votes = self.answers(s)                                   # {voter: target}
        tally = {}
        for target in votes.values():
            tally[target] = tally.get(target, 0) + 1
        most = max(tally.values()) if tally else 0
        leaders = [t for t, n in tally.items() if n == most]
        caught = most > 0 and leaders == [imp]

        gains = {i: 0 for i in range(len(s["seats"]))}
        for voter, target in votes.items():
            if voter != imp and target == imp:
                gains[voter] += 2                                 # spotted them
        if not caught:
            missed = sum(1 for voter, target in votes.items() if voter != imp and target != imp)
            gains[imp] += 3 + missed                              # slipped away, and every wrong vote helps
        for seat, n in gains.items():
            if n:
                self.points(s, seat, n)

        result = {
            "imposter": imp, "caught": caught, "decoy": p["decoy"], "crew": p["crew"], "topic": p["topic"],
            "votes": [{"voter": v, "target": t} for v, t in sorted(votes.items())],
            "tally": {str(t): n for t, n in tally.items()},
            "gains": [gains[i] for i in range(len(s["seats"]))],
        }
        s["pub"]["result"] = result
        s["pub"]["history"].append({"round": s["round"], "imposter": imp, "caught": caught,
                                    "crew": p["crew"], "decoy": p["decoy"]})
        name = self.who(room, s, imp)
        if caught:
            self.say(s, f"Caught! {name} was the imposter (their question: \"{p['decoy']}\").", "good")
        else:
            self.say(s, f"{name} was the imposter and slipped away (their question: \"{p['decoy']}\").", "bad")
        self.phase(s, "result", seconds=RESULT_SECONDS)

    def end_result(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.deal(room, s)

    # ---- Bots ----------------------------------------------------------------------------------------------------------
    def bot(self, room, s, seat):
        p = s["deck"][s["round"] - 1]
        imp = s["imposter"]
        if s["phase"] == "answer":
            told = self.option(s, "mode") == "told"
            if seat == imp and told:
                # Bluffing on the topic alone: sometimes a lucky guess from the real list, else a near miss.
                pool = p["crew_words"] if random.random() < .45 else p["decoy_words"]
            else:
                pool = p["decoy_words"] if seat == imp else p["crew_words"]
            taken = {norm(a) for a in s["answers"].values()}
            fresh = [w for w in pool if norm(w) not in taken] or pool or ["not sure"]
            return "answer", {"text": random.choice(fresh)}
        if s["phase"] == "vote":
            others = [a for a in s["pub"]["answers"] or [] if a["seat"] != seat]
            if not others:
                return None
            if seat == imp and self.option(s, "mode") == "told":
                # A told imposter frames whoever looks oddest, or anyone.
                return "vote", {"seat": random.choice(others)["seat"]}
            # Everyone else (a secret imposter thinks they're crew too) scores each answer against the question
            # they were given: an answer from the other list looks suspicious, no answer looks worse.
            mine = p["decoy_words"] if seat == imp else p["crew_words"]
            theirs = p["crew_words"] if seat == imp else p["decoy_words"]

            def odd(a):
                w = norm(a["text"] or "")
                if not w:
                    return 2.0
                score = 0.0
                if w in theirs:
                    score += 1.5
                if w in mine:
                    score -= 1.0
                return score + random.random() * 2.6            # bots aren't perfect detectives
            return "vote", {"seat": max(others, key=odd)["seat"]}
        return None


def words(text):
    """'pepperoni, Mushroom ,  ham' -> ['pepperoni', 'mushroom', 'ham'] (the bots' answer lists)."""
    return [norm(w) for w in text.split(",") if w.strip()]


def norm(text):
    """Lower case, single spaces: so "  Peanut  Butter" and "peanut butter" count as the same answer."""
    return " ".join(str(text).lower().split())
