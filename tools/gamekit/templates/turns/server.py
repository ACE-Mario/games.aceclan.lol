"""__NAME__: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

Starter game: push your luck with one die. On your turn you roll as often as you like, adding each roll to your
turn's total. Bank it and it's added to your score; roll a 1 and you lose the turn's total and the die passes on.
First to the target score wins.

Going first is an edge, so each later seat starts a little ahead (HEAD_START). Found and tuned with
"python tools/gamekit/gamekit.py sim <id>", which plays a few thousand bot games in a second or two:
    no head start:   seat 1 won 34% of 4-player games, seat 4 only 18% (fair is 25%)
    "last round" rule (everyone after the first to the target gets one more go): seat 1 12%, seat 4 41%
    head start of 4% of the target per seat (2 points at 50): 27%, 24%, 23%, 27%

Change anything below: it's yours. The settings (name, players, options, rules text) are in game.json next to
the page, so the server and the page read the same file.
"""
import random

from .kit import KitGame, move


class __CLASS__(KitGame):
    id = "__ID__"            # the folder name; never change it once people have played (rejoin links use it)
    HEAD_START = 0.04        # each seat after the first starts this share of the target ahead (see the top)

    # ---- Start of a game -------------------------------------------------------------------------------------
    def setup(self, room, s):
        """The leader pressed Start. s["seats"] is already in a random order; seat 0 goes first."""
        s["pub"]["target"] = int(self.option(s, "target"))   # the leader's pick from game.json "options"
        s["pub"]["total"] = 0           # what the player whose turn it is has piled up this turn
        s["pub"]["rolls"] = []          # this turn's rolls, for the page to show
        s["pub"]["last"] = None         # the newest roll (the page spins the die when it changes)
        step = round(s["pub"]["target"] * self.HEAD_START)
        for seat in range(len(s["seats"])):
            s["scores"][seat] = seat * step                 # seat 0: 0, seat 1: 2, seat 2: 4 ... (target 50)
        s["pub"]["headStart"] = step
        self.start_turn(room, s, 0)     # seat 0 goes first, in the "play" phase

    def new_turn(self, room, s, seat):
        """Every turn starts with an empty pile (the kit calls this from start_turn / next_turn)."""
        s["pub"]["total"] = 0
        s["pub"]["rolls"] = []

    # ---- Moves: each @move is a button on the page (ui.send("roll")) ---------------------------------------
    @move("roll", turn=True)
    def roll(self, room, s, seat, data):
        n = random.randint(1, 6)        # the server rolls, so nobody can choose their own number
        pub = s["pub"]
        pub["last"] = {"n": n, "by": seat, "id": random.random()}   # id: so two 4s in a row still animate
        if n == 1:
            self.say(s, f"{self.who(room, s, seat)} rolled a 1 and lost {pub['total']} points.", "bad")
            self.next_turn(room, s)
            return None
        pub["rolls"].append(n)
        pub["total"] += n
        if s["scores"][seat] + pub["total"] >= pub["target"]:      # no need to bank: they've won
            self.points(s, seat, pub["total"])
            self.win(room, s, seat, f"{self.who(room, s, seat)} reached {s['scores'][seat]} and wins!")
        return None

    @move("bank", turn=True)
    def bank(self, room, s, seat, data):
        pub = s["pub"]
        if not pub["rolls"]:
            return "Roll at least once before you bank."
        self.points(s, seat, pub["total"])
        self.say(s, f"{self.who(room, s, seat)} banked {pub['total']} (now {s['scores'][seat]}).", "good")
        self.next_turn(room, s)
        return None

    # ---- Bots (and the house, for a player who's away) ------------------------------------------------------
    def bot(self, room, s, seat):
        """Return the move a bot makes now: (move name, data). Bots go through the same checks as people."""
        pub = s["pub"]
        if pub["rolls"] and pub["total"] >= 20:                    # the classic "stop at 20" plan
            return "bank", {}
        return "roll", {}

    def stand_in_move(self, room, s, seat):
        """For someone away the house plays it safe: bank whatever's there, else roll once."""
        return self.play(room, s, seat, "bank" if s["pub"]["rolls"] else "roll", {})
