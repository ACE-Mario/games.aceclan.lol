"""__NAME__: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

Starter game: write, then vote. Each round shows a prompt ("A terrible name for a pet goldfish"). Everyone writes
an answer before the clock runs out. Then the answers go up with no names on them and everyone votes for their
favourite (never their own). Each vote is worth 100, the round's top answer gets +200, the last round counts
double. Most points at the end wins, and the end screen hands out a few awards.

This is the shape most party games have (write / draw something, then vote), so it shows off the kit's helpers:
draw() deals prompts with no repeats (even across rematches), rows() reads the prompts file, hurry= cuts the
clock when only one person is still writing, tally() counts votes, and award() fills the end screen.
(For "vote for a PLAYER" games use self.vote() on the server and ui.vote() on the page instead.)

The prompts are in prompts.txt next to the page ("prompt | bot answer | bot answer ..." per line). Edit it while
the server is running: the next round reads the new file. Settings (rounds, clock, rules text) are in game.json.
"""
import random

from .kit import KitGame, move


class __CLASS__(KitGame):
    id = "__ID__"            # the folder name; never change it once people have played (rejoin links use it)
    VOTE_SECONDS = 30        # how long the vote lasts
    REVEAL_SECONDS = 9       # how long "who wrote what" stays up
    HURRY = 12               # once only one player is still writing (or voting), they get at most this long
    PER_VOTE = 100
    TOP_BONUS = 200

    # ---- Prompts -----------------------------------------------------------------------------------------------
    def prompts(self):
        """prompts.txt as [[prompt, bot answer, ...]]. rows() skips lines without at least a prompt + 1 answer."""
        return self.rows("prompts.txt", 2)

    # ---- Start of a game -------------------------------------------------------------------------------------
    def setup(self, room, s):
        rounds = int(self.option(s, "rounds"))
        if len(self.prompts()) < rounds:
            return f"There are only {len(self.prompts())} prompts in prompts.txt. Add more, or pick fewer rounds."
        n = len(s["seats"])
        s["pub"]["rounds"] = rounds
        s["stats"] = {"votes": [0] * n, "tops": [0] * n, "nobody": [0] * n}   # for the awards at the end
        self.ask(room, s)

    def worth(self, s):
        """This round's multiplier: the last round counts double."""
        return 2 if s["round"] >= s["pub"]["rounds"] else 1

    def ask(self, room, s):
        """Deal the next prompt and open the writing phase (everyone at once, with a clock)."""
        row = self.draw(room, s, "prompts", self.prompts())   # no prompt twice, and rematches get fresh ones
        s["prompt"] = row                                     # the whole row stays here: the bot answers are secret
        s["pub"].update(prompt=row[0], worth=self.worth(s), ballot=None, reveal=None)
        self.phase(s, "write", seconds=int(self.option(s, "clock")), everyone=True, hurry=self.HURRY)

    # ---- Moves -------------------------------------------------------------------------------------------------
    @move("write", phase="write")
    def write(self, room, s, seat, data):
        """An answer goes into s["answers"]: nobody else sees it until the vote (and then without your name)."""
        text = self.text(data, "value", 80)
        if not text:
            return "Write something first."
        return self.answer(s, seat, text)        # you can change it until the clock runs out

    @move("vote", phase="vote")
    def vote_move(self, room, s, seat, data):
        """{slot: which answer on the ballot (0, 1, 2 ...)}. The vote is kept as the SLOT, not the writer's seat, so
        your own page (which sees your answer as s.myAnswer) never finds out who wrote the one you picked."""
        slot = self.num(data, "slot", 0, len(s["slots"]) - 1)
        if slot is None:
            return "Pick one of the answers."
        if s["slots"][slot] == seat:
            return "You can't vote for your own answer."
        return self.answer(s, seat, slot)

    # ---- Phase ends --------------------------------------------------------------------------------------------
    def end_write(self, room, s):
        """Writing's over: put the answers up in a random order, without names, and open the vote."""
        got = self.answers(s)
        s["written"] = got                                   # {seat: text}, kept here until the reveal
        if len(got) < 2:
            self.say(s, "Not enough answers to vote on. On to the next one.")
            s["pub"]["reveal"] = {"answers": [{"seat": seat, "text": text, "votes": 0, "gain": 0} for seat, text in got.items()]}
            self.phase(s, "reveal", seconds=4)
            return
        order = list(got)
        random.shuffle(order)
        # The ballot shows the answers only, in a shuffled order. s["slots"][n] = who wrote answer n, kept on the
        # server; each writer is told only which slot is their own (so their page can grey it out).
        s["slots"] = order
        s["pub"]["ballot"] = [got[seat] for seat in order]
        for slot, seat in enumerate(order):
            s["hidden"][seat]["mine"] = slot
        self.phase(s, "vote", seconds=self.VOTE_SECONDS, everyone=True, hurry=self.HURRY)

    def end_vote(self, room, s):
        """Count the votes, score them, and show who wrote what."""
        worth = self.worth(s)
        written = s["written"]
        votes_for = {voter: s["slots"][slot] for voter, slot in self.answers(s).items()}   # slot -> writer's seat
        tally = dict(self.tally(s, votes_for))                # {writer seat: [voters]}
        best = max((len(v) for v in tally.values()), default=0)
        rows = []
        for seat, text in written.items():
            votes = len(tally.get(seat, []))
            gain = votes * self.PER_VOTE * worth
            if best and votes == best:
                gain += self.TOP_BONUS * worth
                s["stats"]["tops"][seat] += 1
            if not votes:
                s["stats"]["nobody"][seat] += 1
            s["stats"]["votes"][seat] += votes
            self.points(s, seat, gain)
            rows.append({"seat": seat, "text": text, "votes": votes, "gain": gain, "top": bool(best and votes == best)})
        rows.sort(key=lambda r: -r["votes"])
        s["pub"].update(ballot=None, reveal={"answers": rows})
        for h in s["hidden"]:
            h.pop("mine", None)
        if best:
            names = " and ".join(self.who(room, s, r["seat"]) for r in rows if r["top"])
            self.say(s, f"Top answer: {names} with {best} vote{'s' if best != 1 else ''}.", "good")
        self.phase(s, "reveal", seconds=self.REVEAL_SECONDS)

    def end_reveal(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            self.award(s, "Crowd favourite", s["stats"]["votes"], "{n} vote{s} over the game")
            self.award(s, "Top of the round", s["stats"]["tops"], "the best answer {n} time{s}")
            self.award(s, "Ahead of their time", s["stats"]["nobody"], "{n} answer{s} nobody voted for")
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.ask(room, s)

    # ---- Bots --------------------------------------------------------------------------------------------------
    def bot(self, room, s, seat):
        """Bots write one of the prompt's listed answers (one nobody's written yet, if there is one), and vote for a
        random answer that isn't theirs."""
        if s["phase"] == "write":
            taken = list(self.answers(s).values())
            unused = [a for a in s["prompt"][1:] if not any(self.same(a, t) for t in taken)]
            return "write", {"value": random.choice(unused or s["prompt"][1:])}
        if s["phase"] == "vote":
            others = [n for n, writer in enumerate(s["slots"]) if writer != seat]
            return ("vote", {"slot": random.choice(others)}) if others else None
        return None
