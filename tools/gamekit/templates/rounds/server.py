"""__NAME__: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

Starter game: everyone answers at once. Each round shows a question with a number for an answer ("How many
champions were in League at launch?"). Everyone types a guess before the clock runs out; nobody sees the others'
guesses until the reveal. Closest guess scores 3, second closest 1, spot on scores 5. Most points after the last
round wins.

The questions are in questions.txt next to the page ("question | answer" per line). Edit it while the server is
running: the next round reads the new file. Settings (rounds, clock, rules text) are in game.json.
"""
import random

from .kit import KitGame, move, shuffled


class __CLASS__(KitGame):
    id = "__ID__"            # the folder name; never change it once people have played (rejoin links use it)
    REVEAL_SECONDS = 8       # how long the answers stay up before the next question

    # ---- Questions ---------------------------------------------------------------------------------------------
    def questions(self):
        """questions.txt as [(question, answer number)], skipping lines that don't read right."""
        out = []
        for line in self.lines("questions.txt"):
            q, _, a = line.rpartition("|")
            try:
                out.append((q.strip(), float(a.strip().replace(",", ""))))
            except ValueError:
                continue                     # a typo in the file shouldn't stop the game
        return out

    # ---- Start of a game -------------------------------------------------------------------------------------
    def setup(self, room, s):
        bank = self.questions()
        rounds = int(self.option(s, "rounds"))
        if len(bank) < rounds:
            return f"There are only {len(bank)} questions in questions.txt. Add more, or pick fewer rounds."
        s["deck"] = shuffled(bank)[:rounds]  # kept out of s["pub"], so nobody can read ahead
        s["pub"]["rounds"] = rounds
        self.ask(room, s)

    def ask(self, room, s):
        """Show the next question and start the clock: everyone answers at once (the "guess" phase)."""
        q, _ = s["deck"][s["round"] - 1]
        s["pub"].update(question=q, reveal=None)
        self.phase(s, "guess", seconds=int(self.option(s, "clock")), everyone=True)

    # ---- Moves -------------------------------------------------------------------------------------------------
    @move("guess", phase="guess")
    def guess(self, room, s, seat, data):
        """A guess goes into s["answers"]. The kit sends nobody what anyone else typed until we reveal it."""
        value = self.num(data, "value", -10 ** 12, 10 ** 12)
        if value is None:
            return "Type a whole number."
        return self.answer(s, seat, value)    # changing your mind is fine until the clock runs out

    # ---- Phase ends --------------------------------------------------------------------------------------------
    def end_guess(self, room, s):
        """Everyone answered, or the clock ran out (or the leader pressed Skip): score the round."""
        _, right = s["deck"][s["round"] - 1]
        got = self.answers(s)                 # {seat: guess}
        order = sorted(got, key=lambda seat: abs(got[seat] - right))
        gains = {}
        for place, seat in enumerate(order):
            off = abs(got[seat] - right)
            gain = 5 if off == 0 else 3 if place == 0 else 1 if place == 1 else 0
            if place > 0 and off == abs(got[order[place - 1]] - right):
                gain = gains[order[place - 1]]   # a tie scores the same as the one it tied with
            gains[seat] = gain
            self.points(s, seat, gain)
        best = order[0] if order else None
        s["pub"]["reveal"] = {
            "answer": right,
            "guesses": [{"seat": seat, "guess": got[seat], "gain": gains[seat]} for seat in order],
        }
        if best is None:
            self.say(s, f"Nobody guessed. The answer was {fmt(right)}.")
        else:
            self.say(s, f"The answer was {fmt(right)}. {self.who(room, s, best)} was closest with {fmt(got[best])}.", "good")
        self.phase(s, "reveal", seconds=self.REVEAL_SECONDS)

    def end_reveal(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.ask(room, s)

    # ---- Bots --------------------------------------------------------------------------------------------------
    def bot(self, room, s, seat):
        """A bot's guess: somewhere near the answer (it isn't a very good bot)."""
        if s["phase"] != "guess":
            return None
        _, right = s["deck"][s["round"] - 1]
        return "guess", {"value": round(right * random.uniform(.6, 1.4))}


def fmt(n):
    """12000.0 -> "12,000", 2011.0 -> "2011" (no comma under 10,000, so years read right)."""
    text = f"{n:,.0f}" if float(n).is_integer() else f"{n:,}"
    return text if abs(n) >= 10000 else text.replace(",", "")
