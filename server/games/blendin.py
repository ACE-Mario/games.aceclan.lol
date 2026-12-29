"""Blend In: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

An original social-deduction word game. Each round:

  1. answer  Everyone gets a secret question on their own screen ("Name something you find in a garage"). All
             but one get the SAME question. The imposter gets a close decoy ("...under a bed"). Everyone answers
             against the clock. Most questions take a short typed answer; "point" questions ("Who here would win
             a dance-off?") are answered by picking a player.
             Leader's option "mode":
               secret  the imposter isn't told; they just answer their own question and may not realise
               told    the imposter is told they're the imposter and sees only the topic, so they bluff
  2. vote    Every answer goes up with its name. People talk it over (voice, or a short comment box) and each
             votes for who they think had the other question.
               secret  the crew's real question is shown, so a secret imposter finds out it's them right here
               told    the question stays hidden from the imposter (crew see it on their own card), so the
                       imposter has to keep bluffing through the talk, like the party classic
  3. guess   (told mode only) A CAUGHT imposter gets one last chance: pick the crew's real question out of four.
             Right = they steal +3 back. Wrong = nothing.
  4. result  Who the imposter was, their question, the votes and the points.

Twist rounds (leader's option "twists", on by default): one round in a 5-round game (two in 8) is secretly a twist.
Nobody is told until the result:
  - "none"    nobody is the imposter: everyone has the same question. "Nobody" is the right vote.
  - "double"  (6+ players) two imposters, both with the decoy.
While twists are on, every vote screen has a "Nobody" button, so seeing the button gives nothing away.

Scoring (balanced with `gamekit.py sim blendin`):
  - every crew player who voted for an imposter (or for "Nobody" in a no-imposter round): +2
  - an imposter is caught if they have more votes than anyone who isn't an imposter (and than "Nobody"). A tie at
    the top lets them slip away.
  - an imposter who slips away: +3, plus +1 for every crew vote that went to someone else (or to "Nobody")
  - told mode: a caught imposter who then guesses the crew's question: +3

The prompt pairs are in party/blendin/prompts.txt ("topic | crew question | decoy question | crew answers |
decoy answers"; answer lists "@" = a point question). The answer lists are only for bots; players never see them.
Edit the file while the server runs.
"""
import random

from .kit import KitGame, move, shuffled

ANSWER_LIMIT = 40        # characters in one answer (it has to fit a card on a phone)
TALK_LIMIT = 90          # characters in one comment during the vote
TALK_PER_ROUND = 4       # comments each player can post in one vote phase (keeps the list readable)
RESULT_SECONDS = 12      # how long the result stays up before the next round (the votes count up for ~3 s first)
GUESS_SECONDS = 25       # a caught told imposter's last chance
GUESS_CHOICES = 4        # the real question + 3 near misses
GUESS_POINTS = 3         # what a right last-chance guess steals back
NOBODY = -1              # the vote for "there's no imposter this round" (only offered while twists are on)
DOUBLE_MIN = 6           # live players needed for a two-imposter twist (fewer: the twist becomes "none")


class BlendIn(KitGame):
    id = "blendin"       # the folder name; never change it (rejoin links, hidden.json and Jerry use it)

    # ---- The prompt bank ---------------------------------------------------------------------------------------
    def prompts(self):
        """prompts.txt as a list of dicts. Lines that don't have the five parts are skipped, so a typo in the
        file can't stop a game. A line whose crew answers are just "@" is a point question (answer = a player)."""
        out = []
        for line in self.lines("prompts.txt"):
            parts = [p.strip() for p in line.split("|")]
            if len(parts) != 5 or not all(parts[:3]):
                continue
            topic, crew, decoy, crew_words, decoy_words = parts
            point = crew_words == "@"
            out.append({"topic": topic, "crew": crew, "decoy": decoy, "kind": "point" if point else "text",
                        "crew_words": [] if point else words(crew_words),
                        "decoy_words": [] if point else words(decoy_words)})
        return out

    # ---- Start of a game -----------------------------------------------------------------------------------------
    def setup(self, room, s):
        bank = self.prompts()
        rounds = int(self.option(s, "rounds"))
        if len(bank) < rounds:
            return f"There are only {len(bank)} prompts in prompts.txt. Add more, or pick fewer rounds."
        s["bank"] = bank                              # server-only: the near-miss choices for the last-chance guess
        s["deck"] = deal_deck(bank, rounds)           # server-only: nobody can read ahead
        s["times_imposter"] = [0] * len(s["seats"])   # spreads the imposter role round the table
        s["imposters"] = []
        s["kinds"] = twist_plan(rounds) if self.option(s, "twists") == "on" else ["normal"] * rounds
        n = len(s["seats"])
        s["pub"].update(rounds=rounds, mode=self.option(s, "mode"), twists=self.option(s, "twists") == "on",
                        history=[],
                        # Running totals for the end-of-game awards (one number per seat).
                        stats={"spotted": [0] * n, "escaped": [0] * n, "suspected": [0] * n, "stole": [0] * n})
        self.deal(room, s)

    def pick_imposters(self, s, count):
        """`count` imposters, each from those who've had the role the fewest times, never last round's imposter
        again (unless there's no one else), random among those."""
        live = self.in_seats(s)
        last = set(s["imposters"])
        chosen = []
        for _ in range(count):
            free = [i for i in live if i not in chosen]
            if not free:
                break
            fewest = min(s["times_imposter"][i] for i in free)
            pool = [i for i in free if s["times_imposter"][i] == fewest and i not in last] or \
                   [i for i in free if i not in last] or free
            pick = random.choice(pool)
            chosen.append(pick)
            s["times_imposter"][pick] += 1
        return chosen

    def deal(self, room, s):
        """Start a round: pick the imposter(s), give everyone their question, open the answer phase."""
        p = s["deck"][s["round"] - 1]
        kind = s["kinds"][s["round"] - 1]
        if kind == "double" and len(self.in_seats(s)) < DOUBLE_MIN:
            kind = "none"                             # too few players left for two imposters
        s["kind"] = kind                              # server-only until the result
        s["imposters"] = [] if kind == "none" else self.pick_imposters(s, 2 if kind == "double" else 1)
        told = self.option(s, "mode") == "told"
        for seat in range(len(s["seats"])):
            if seat in s["imposters"]:
                # "secret": the imposter sees a normal-looking question and nothing else.
                # "told": they're told, and get only the topic to bluff with.
                s["hidden"][seat] = {"imposter": True, "topic": p["topic"]} if told else {"question": p["decoy"]}
            else:
                s["hidden"][seat] = {"question": p["crew"], "imposter": False} if told else {"question": p["crew"]}
        s["pub"].update(topic=p["topic"], kind=p["kind"], answers=None, question=None, talk=[], result=None,
                        guess=None)
        self.phase(s, "answer", seconds=int(self.option(s, "clock")), everyone=True)

    def extra_view(self, room, s, seat):
        """Watchers can't see anyone's card, so in told mode (where the crew's question is kept off the shared
        screen during the vote) they get it here, to follow along."""
        if seat is None and s.get("started") and not s.get("over") and s.get("phase") in ("vote", "guess") \
                and self.option(s, "mode") == "told":
            return {"watchQuestion": s["deck"][s["round"] - 1]["crew"]}
        return {}

    # ---- Moves -------------------------------------------------------------------------------------------------------
    @move("answer", phase="answer")
    def give_answer(self, room, s, seat, data):
        """A short answer, or (point questions) a player's seat. Kept in s["answers"] (hidden from everyone else)
        until the phase ends. A point answer is stored as "@<seat>" so the page can show that player's name."""
        if s["pub"].get("kind") == "point":
            target = self.num(data, "seat", 0, len(s["seats"]) - 1)
            if target is None or target in s["out"]:
                return "Pick a player."
            return self.answer(s, seat, f"@{target}")
        text = self.text(data, "text", ANSWER_LIMIT)
        if text is None:
            return "Type an answer first."
        return self.answer(s, seat, text)

    @move("vote", phase="vote")
    def vote(self, room, s, seat, data):
        """A vote for who had the other question (or "Nobody", seat -1, while twists are on). You can change it
        until the vote closes."""
        target = self.num(data, "seat", NOBODY, len(s["seats"]) - 1)
        if target == NOBODY:
            if not s["pub"].get("twists"):
                return "Pick a player."
            return self.answer(s, seat, NOBODY)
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

    @move("guess", phase="guess", turn=True)
    def guess(self, room, s, seat, data):
        """A caught told imposter's last chance: which of the four is the crew's question? One go only."""
        g = s["pub"]["guess"]
        pick = self.num(data, "pick", 0, len(g["choices"]) - 1)
        if pick is None:
            return "Pick one of the questions."
        g["picks"][str(seat)] = pick
        right = g["choices"][pick] == s["deck"][s["round"] - 1]["crew"]
        name = self.who(room, s, seat)
        if right:
            self.points(s, seat, GUESS_POINTS)
            s["result_gains"][seat] += GUESS_POINTS
            s["pub"]["stats"]["stole"][seat] += 1
            self.say(s, f"{name} worked out the question and steals +{GUESS_POINTS} back!", "bad")
        else:
            self.say(s, f"{name} guessed \"{g['choices'][pick]}\". Wrong!", "good")
        self.next_guesser(room, s)
        return None

    # ---- Phase ends --------------------------------------------------------------------------------------------------
    def end_answer(self, room, s):
        """Answers are in (or the clock ran out): put them all up with names. In secret mode the crew's question
        goes up too; in told mode it stays on the crew's own cards so the imposter can't read it."""
        p = s["deck"][s["round"] - 1]
        got = self.answers(s)
        s["pub"]["answers"] = [{"seat": i, "text": got.get(i)} for i in self.in_seats(s)]   # None = didn't answer
        told = self.option(s, "mode") == "told"
        s["pub"]["question"] = None if told else p["crew"]
        if told:
            self.say(s, f"Round {s['round']}: answers are in. Who's bluffing?")
        else:
            self.say(s, f"Round {s['round']}: the crew's question was \"{p['crew']}\". Who doesn't fit?")
        self.phase(s, "vote", seconds=int(self.option(s, "vote_clock")), everyone=True)

    def end_vote(self, room, s):
        """Count the votes, score the round. A caught told imposter gets a last-chance guess before the result."""
        imps = s["imposters"]
        votes = self.answers(s)                                   # {voter: target}, target -1 = Nobody
        tally = {}
        for target in votes.values():
            tally[target] = tally.get(target, 0) + 1
        crew_top = max([n for t, n in tally.items() if t not in imps] or [0])
        caught = [i for i in imps if tally.get(i, 0) > crew_top]

        gains = {i: 0 for i in range(len(s["seats"]))}
        stats = s["pub"]["stats"]
        for voter, target in votes.items():
            if voter in imps:
                continue                                          # an imposter's vote never scores
            if target in imps or (not imps and target == NOBODY):
                gains[voter] += 2                                 # spotted them (or spotted that nobody was)
                stats["spotted"][voter] += 1
            elif target >= 0:
                stats["suspected"][target] += 1                   # crew who got voted for: "most suspected"
        missed = sum(1 for voter, target in votes.items() if voter not in imps and target not in imps)
        for imp in imps:
            if imp not in caught:
                gains[imp] += 3 + missed                          # slipped away, and every wrong vote helps
                stats["escaped"][imp] += 1
        for seat, n in gains.items():
            if n:
                self.points(s, seat, n)

        s["result_gains"] = gains
        s["round_tally"] = tally
        s["round_votes"] = votes
        s["round_caught"] = caught
        if self.option(s, "mode") == "told" and caught:
            # Last chance: each caught imposter, in turn, picks the real question out of four.
            p = s["deck"][s["round"] - 1]
            s["guessers"] = list(caught)
            s["pub"]["guess"] = {"choices": guess_choices(p, s["bank"]), "seats": list(caught), "picks": {}}
            names = " and ".join(self.who(room, s, i) for i in caught)
            self.say(s, f"Caught! {names} get{'s' if len(caught) == 1 else ''} one last chance to guess the question.")
            self.next_guesser(room, s)
            return
        self.reveal(room, s)

    def next_guesser(self, room, s):
        """Hand the last-chance guess to the next caught imposter, or show the result once they've all gone."""
        if s.get("guessers"):
            seat = s["guessers"].pop(0)
            self.start_turn(room, s, seat, phase="guess", seconds=GUESS_SECONDS)
            return
        s["turn"] = None
        self.reveal(room, s)

    def end_guess(self, room, s):
        """The guess clock ran out: that imposter loses their chance; the next one goes (or the result shows)."""
        self.next_guesser(room, s)

    def reveal(self, room, s):
        """The round's result: who it was, their question, the votes and the points."""
        p = s["deck"][s["round"] - 1]
        imps, caught, gains, votes = s["imposters"], s["round_caught"], s["result_gains"], s["round_votes"]
        g = s["pub"].get("guess")
        stole = [i for i in imps if g and str(i) in g["picks"] and g["choices"][g["picks"][str(i)]] == p["crew"]]
        result = {
            "imposters": imps, "caught": caught, "kind": s["kind"], "stole": stole,
            "imposter": imps[0] if imps else None,                # old field: the first imposter (or none)
            "decoy": p["decoy"], "crew": p["crew"], "topic": p["topic"],
            "votes": [{"voter": v, "target": t} for v, t in sorted(votes.items())],
            "tally": {str(t): n for t, n in s["round_tally"].items()},
            "gains": [gains[i] for i in range(len(s["seats"]))],
        }
        s["pub"]["result"] = result
        s["pub"]["question"] = p["crew"]
        s["pub"]["history"].append({"round": s["round"], "imposters": imps, "imposter": result["imposter"],
                                    "caught": caught, "kind": s["kind"], "stole": stole,
                                    "crew": p["crew"], "decoy": p["decoy"]})
        if not imps:
            right = sum(1 for t in votes.values() if t == NOBODY)
            self.say(s, f"Twist! There was no imposter this round. {right} spotted it.", "good" if right else "bad")
        else:
            for imp in imps:
                name = self.who(room, s, imp)
                if imp in caught:
                    self.say(s, f"Caught! {name} was an imposter (their question: \"{p['decoy']}\").", "good")
                else:
                    self.say(s, f"{name} was an imposter and slipped away (their question: \"{p['decoy']}\").", "bad")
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
        imps = s["imposters"]
        told = self.option(s, "mode") == "told"
        if s["phase"] == "answer":
            if p["kind"] == "point":
                # A point question: crew bots lean towards whoever the other crew bots picked (people tend to
                # agree on "who here would..."), imposters just pick someone.
                live = self.in_seats(s)
                taken = [int(a[1:]) for a in s["answers"].values() if str(a).startswith("@")]
                if taken and seat not in imps and random.random() < .6:
                    return "answer", {"seat": random.choice(taken)}
                return "answer", {"seat": random.choice(live)}
            if seat in imps and told:
                # Bluffing on the topic alone: sometimes a lucky guess from the real list, else a near miss.
                pool = p["crew_words"] if random.random() < .45 else p["decoy_words"]
            else:
                pool = p["decoy_words"] if seat in imps else p["crew_words"]
            taken = {norm(a) for a in s["answers"].values()}
            fresh = [w for w in pool if norm(w) not in taken] or pool or ["not sure"]
            return "answer", {"text": random.choice(fresh)}
        if s["phase"] == "vote":
            others = [a for a in s["pub"]["answers"] or [] if a["seat"] != seat]
            if not others:
                return None
            if seat in imps and told:
                # A told imposter frames whoever looks oddest, or anyone (never their partner in a double round).
                framed = [a for a in others if a["seat"] not in imps] or others
                return "vote", {"seat": random.choice(framed)["seat"]}
            # Everyone else (a secret imposter thinks they're crew too) scores each answer against the question
            # they were given: an answer from the other list looks suspicious, no answer looks worse.
            mine = p["decoy_words"] if seat in imps else p["crew_words"]
            theirs = p["crew_words"] if seat in imps else p["decoy_words"]
            picks = [a["text"] for a in s["pub"]["answers"] or [] if a["text"]]
            common = max(set(picks), key=picks.count) if picks else None

            def odd(a):
                w = norm(a["text"] or "")
                if not w:
                    return 2.0
                score = 0.0
                if p["kind"] == "point":
                    score += 1.0 if a["text"] != common else 0.0   # the odd one out of the pointing
                if w in theirs:
                    score += 1.5
                if w in mine:
                    score -= 1.0
                return score + random.random() * 2.6            # bots aren't perfect detectives
            best = max(others, key=odd)
            # While twists are on, a bot that finds nothing odd sometimes calls "Nobody".
            if s["pub"].get("twists") and odd(best) < 1.2 and random.random() < .5:
                return "vote", {"seat": NOBODY}
            return "vote", {"seat": best["seat"]}
        if s["phase"] == "guess" and s.get("turn") == seat:
            g = s["pub"]["guess"]
            # A bot imposter who heard the talk does a bit better than chance.
            right = g["choices"].index(p["crew"])
            pick = right if random.random() < .4 else random.randrange(len(g["choices"]))
            return "guess", {"pick": pick}
        return None


# ---- Helpers ---------------------------------------------------------------------------------------------------------
def deal_deck(bank, rounds, rng=random):
    """Pick the round's prompts: a spread of topics (no topic twice in a row when it can be helped) and at most
    one point question in every three rounds, so a game is mostly typed answers."""
    pool = shuffled(bank, rng)
    deck = []
    max_point = max(1, rounds // 3)
    while len(deck) < rounds and pool:
        last = deck[-1]["topic"] if deck else None
        points = sum(1 for d in deck if d["kind"] == "point")
        pick = next((p for p in pool if p["topic"] != last and (p["kind"] != "point" or points < max_point)), None)
        pick = pick or pool[0]
        pool.remove(pick)
        deck.append(pick)
    return deck


def twist_plan(rounds, rng=random):
    """Which rounds are twists: one in a short game, two in 8. Never round 1 (people learn the game first) and,
    with two, never back to back. Half are "none", half "double" (which becomes "none" with under 6 players)."""
    kinds = ["normal"] * rounds
    if rounds < 3:
        return kinds
    want = 2 if rounds >= 8 else 1
    spots = list(range(1, rounds))
    rng.shuffle(spots)
    chosen = []
    for i in spots:
        if all(abs(i - c) > 1 for c in chosen):
            chosen.append(i)
        if len(chosen) == want:
            break
    for i in chosen:
        kinds[i] = rng.choice(["none", "double"])
    return kinds


def guess_choices(p, bank, rng=random):
    """The four questions a caught told imposter picks from: the real one, the decoy (the closest miss), and two
    other crew questions, from the same topic when there are some (so it's a real choice)."""
    same = [b["crew"] for b in bank if b["topic"] == p["topic"] and b["crew"] not in (p["crew"], p["decoy"])
            and b["kind"] == p["kind"]]
    rest = [b["crew"] for b in bank if b["crew"] not in (p["crew"], p["decoy"]) and b["kind"] == p["kind"]]
    picks = [p["crew"], p["decoy"]]
    for q in shuffled(same, rng) + shuffled(rest, rng):
        if len(picks) >= GUESS_CHOICES:
            break
        if q not in picks:
            picks.append(q)
    return shuffled(picks, rng)


def words(text):
    """'pepperoni, Mushroom ,  ham' -> ['pepperoni', 'mushroom', 'ham'] (the bots' answer lists)."""
    return [norm(w) for w in text.split(",") if w.strip()]


def norm(text):
    """Lower case, single spaces: so "  Peanut  Butter" and "peanut butter" count as the same answer."""
    return " ".join(str(text).lower().split())
