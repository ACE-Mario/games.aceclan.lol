"""ACE Summit rules for live rooms: a fifteen-step money-ladder quiz with lifelines.

One player at a time is the Climber. They answer up to fifteen multiple-choice questions, each worth
more points, from 100 up to 1,000,000 at the Summit. Rungs 5 and 10 are Base Camps: once you pass one,
you can't fall below it. A wrong answer drops you to your last Base Camp; you can walk away with what
you've banked at any time before you lock in. Running out of time (if the clock is on) counts as
walking away.

Three lifelines, once each per climb:
    Split the Path    two wrong answers vanish.
    Ask the Camp      everyone else in the room votes; the climber sees the percentages. With fewer than
                      three people voting, the Camp's bots make up the numbers (they're right more often
                      on easy questions, like a real crowd).
    Radio a Climber   pick someone in the room. They see the question privately and send back an answer
                      and how sure they are. With nobody else around, Base Camp radio answers.

Everyone who isn't climbing plays along: they can tap a secret guess on every question and earn
Camp points for each right one (just for bragging rights; the winner is whoever banks the most).

Questions: summit/questions.js, five difficulty tiers (rungs 1-3, 4-6, 7-9, 10-12, 13-15).
"""
import os
import random
import time

from .showtime import ShowGame, load_bank, SITE, LETTERS

QUESTIONS_JS = os.path.join(SITE, "summit", "questions.js")
LADDER = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000, 500000, 1000000]
SAFE = (5, 10)                    # rungs (1-based) that are Base Camps
TIERS = ["t1", "t2", "t3", "t4", "t5"]
INTRO_SECONDS = 4.5
REVEAL_SECONDS = 3.8
RESULT_SECONDS = 6
POLL_SECONDS = 15
RADIO_SECONDS = 30
BOT_RIGHT = [0.96, 0.85, 0.68, 0.5, 0.33]        # chance a bot knows a question, by tier
CONFIDENCE = {"sure": "I'm sure", "think": "I think", "guess": "Total guess"}


def tier_of(rung):
    """Rung 1-15 -> tier index 0-4."""
    return min(4, (rung - 1) // 3)


def fmt(n):
    return f"{n:,}"


def safe_amount(reached):
    """Points kept after a wrong answer when the last rung won was `reached` (0-15)."""
    kept = 0
    for r in SAFE:
        if reached >= r:
            kept = LADDER[r - 1]
    return kept


def clock_for(rung):
    return 30 if rung <= 5 else 45 if rung <= 10 else 60


class Summit(ShowGame):
    id = "summit"
    name = "ACE Summit"
    min_players = 1
    max_players = 12
    bots = True
    lobby_text = "Take a seat to climb. Everyone gets a turn in the Climber's chair; the rest of the room plays along."
    options = {
        "climbs": [("1", "One climb each"), ("2", "Two climbs each")],
        "clock": [("on", "Clock on (30 / 45 / 60 seconds)"), ("off", "No clock (classic)")],
    }

    # ---- Setup ------------------------------------------------------------------------------
    def begin(self, room, s):
        bank = load_bank(QUESTIONS_JS)
        if any(not bank.get(t, {}).get("questions") for t in TIERS):
            return "The ACE Summit questions are missing. Check summit/questions.js."
        n = len(s["seats"])
        s.update({
            "order": list(range(n)) * int(s["options"]["climbs"]), "turn_i": -1, "turn": None,
            "banked": [0] * n, "best": [0] * n, "climbs": [[] for _ in range(n)],
            "camp": {}, "used_q": [], "rung": 0, "q": None, "hidden": [], "pick": None,
            "lifelines": {}, "poll": None, "radio": None, "along": {}, "outcome": None,
            "paused": None,
        })
        self.cue(s, sound="fanfare", light="win", host="Welcome to ACE Summit! Fifteen questions between you and a million points.")
        self.phase(s, "opening", 4)
        self._log(s, "ACE Summit is on! Fifteen questions to the top.", "go")
        return None

    def _climber_pid(self, s):
        return s["seats"][s["turn"]] if isinstance(s.get("turn"), int) else None

    def _next_climber(self, room, s):
        s["turn_i"] += 1
        if s["turn_i"] >= len(s["order"]):
            self._end(room, s)
            return
        s["turn"] = s["order"][s["turn_i"]]
        s.update({"rung": 0, "q": None, "hidden": [], "pick": None, "poll": None, "radio": None,
                  "lifelines": {"split": False, "camp": False, "radio": False}, "outcome": None, "along": {},
                  "paused": None})
        name = self.seat_name(room, s, s["turn"])
        again = s["turn_i"] >= len(s["seats"])
        self.cue(s, sound="sting", light="reveal",
                 host=f"{'Back in the chair for another go' if again else 'Into the Climber’s chair'}: {name}! Let's climb.")
        self.phase(s, "intro", INTRO_SECONDS)

    def _draw(self, s, rung):
        bank = load_bank(QUESTIONS_JS)
        t = tier_of(rung)
        for k in [t] + [x for x in (t - 1, t + 1, t - 2, t + 2) if 0 <= x < 5]:
            pool = [q for q in bank[TIERS[k]]["questions"] if q["q"] not in s["used_q"] and len(q["wrong"]) >= 3]
            if pool:
                q = random.choice(pool)
                s["used_q"].append(q["q"])
                answers = [q["right"]] + q["wrong"][:3]
                random.shuffle(answers)
                return {"q": q["q"], "answers": answers, "right": answers.index(q["right"])}
        s["used_q"] = []
        return self._draw(s, rung)

    def _ask(self, room, s):
        s["rung"] += 1
        s["q"] = self._draw(s, s["rung"])
        s["hidden"], s["pick"], s["poll"], s["radio"], s["along"], s["paused"] = [], None, None, None, {}, None
        r = s["rung"]
        lines = {1: "Question one. Nice and gentle to start.",
                 5: f"Question five. Get this right and {fmt(LADDER[4])} is safe at Base Camp One.",
                 10: f"Question ten. Base Camp Two: {fmt(LADDER[9])} points, locked in if you get it.",
                 15: "This is it. The Summit question. For one million points."}
        self.cue(s, sound="whoosh" if r < 11 else "heartbeat", light="tension" if r >= 11 else "idle",
                 host=lines.get(r, f"Question {r}, for {fmt(LADDER[r - 1])} points."))
        self.phase(s, "question", clock_for(r) if s["options"]["clock"] == "on" else None)

    def _reveal(self, room, s):
        q, r = s["q"], s["rung"]
        name = self.seat_name(room, s, s["turn"])
        right = s["pick"] == q["right"]
        for pid, choice in s["along"].items():                       # play-along guesses
            if choice == q["right"]:
                s["camp"][pid] = s["camp"].get(pid, 0) + 1
        if right:
            s["outcome"] = "right"
            if r == len(LADDER):
                self._finish_climb(room, s, LADDER[-1], "summit")
                self.cue(s, sound="correct,fanfare", light="win", host=f"{name} has reached the SUMMIT! One million points!")
                self._log(s, f"{name} reached the Summit: 1,000,000 points!", "win")
                self.phase(s, "result", RESULT_SECONDS + 2)
                return
            safe = r in SAFE
            self.cue(s, sound="correct" + (",applause" if safe or r >= 10 else ""), light="right",
                     host=(f"Right! You're at Base Camp {'One' if r == 5 else 'Two'} with {fmt(LADDER[r - 1])} points safe."
                           if safe else f"That's right! {fmt(LADDER[r - 1])} points."))
            self._log(s, f"{name} is right on Q{r}: {fmt(LADDER[r - 1])} points.", "good")
            self.phase(s, "reveal", REVEAL_SECONDS)
        else:
            s["outcome"] = "wrong"
            kept = safe_amount(r - 1)
            self._finish_climb(room, s, kept, "fell")
            self.cue(s, sound="wrong", light="wrong",
                     host=f"Oh no. The answer was {LETTERS[q['right']]}: {q['answers'][q['right']]}. {name} falls back to {fmt(kept)} points.")
            self._log(s, f"{name} got Q{r} wrong ({q['answers'][q['right']]}) and leaves with {fmt(kept)}.", "bad")
            self.phase(s, "result", RESULT_SECONDS)

    def _finish_climb(self, room, s, points, how):
        seat = s["turn"]
        s["banked"][seat] += points
        s["best"][seat] = max(s["best"][seat], points)
        s["climbs"][seat].append({"points": points, "how": how, "rung": s["rung"]})
        s["kept"] = points
        s["how"] = how

    def _walk(self, room, s, why="walk"):
        name = self.seat_name(room, s, s["turn"])
        kept = LADDER[s["rung"] - 2] if s["rung"] >= 2 else 0
        q = s["q"]
        s["pick"] = None
        s["outcome"] = "walk"
        self._finish_climb(room, s, kept, why)
        msg = "Time's up!" if why == "time" else f"{name} walks away."
        self.cue(s, sound="buzzer" if why == "time" else "applause", light="reveal",
                 host=f"{msg} {fmt(kept)} points banked. The answer was {LETTERS[q['right']]}: {q['answers'][q['right']]}.")
        self._log(s, f"{msg} {name} banks {fmt(kept)} points.", "")
        self.phase(s, "result", RESULT_SECONDS)

    def _end(self, room, s):
        s["turn"] = None
        self.phase(s, "done")
        ranked = sorted(range(len(s["seats"])), key=lambda i: (-s["banked"][i], -s["best"][i]))
        top = s["banked"][ranked[0]] if ranked else 0
        winners = [i for i in ranked if s["banked"][i] == top]
        if not top:
            winners = []
        names = " and ".join(self.seat_name(room, s, i) for i in winners)
        s["winners"] = [s["seats"][i] for i in winners]
        if not winners:
            self.cue(s, sound="wrong", light="dark", host="Nobody banked a single point. The mountain wins this time!")
            self.finish(s, None, "Nobody banked a point. The mountain wins!", "bad")
            return
        self.cue(s, sound="fanfare", light="win", host=f"That's the show! {names} {'top' if len(winners) > 1 else 'tops'} the mountain with {fmt(top)} points.")
        self.finish(s, winners[0] if winners else None, f"{names} {'win' if len(winners) > 1 else 'wins'} with {fmt(top)} points!")

    # ---- Lifelines ------------------------------------------------------------------------------
    def _pause(self, s):
        if s.get("until") is not None:
            s["paused"] = max(3.0, s["until"] - time.time())
        else:
            s["paused"] = None

    def _resume(self, s):
        s["phase"] = "question"
        s["limit"] = s.get("limit_q", s.get("limit"))
        s["until"] = time.time() + s["paused"] if s.get("paused") else None
        s["paused"] = None

    def _voters(self, room, s):
        climber = self._climber_pid(s)
        return [pid for pid, p in room.players.items() if pid != climber and not p.get("bot") and self.present(room, pid)]

    def _close_poll(self, room, s):
        q, poll = s["q"], s["poll"]
        counts = [0, 0, 0, 0]
        for c in poll["votes"].values():
            counts[c] += 1
        real = sum(counts)
        fill = max(0, 20 - real) if real < 3 else 0                  # a crowd for small rooms
        p = BOT_RIGHT[tier_of(s["rung"])] * 0.85 + 0.1
        live = [i for i in range(4) if i not in s["hidden"]]
        for _ in range(fill):
            if random.random() < p:
                counts[q["right"]] += 1
            else:
                counts[random.choice(live)] += 1
        total = sum(counts) or 1
        pct = [round(100 * c / total) for c in counts]
        drift = 100 - sum(pct)
        pct[max(range(4), key=lambda i: counts[i])] += drift
        poll["result"] = pct
        poll["real"] = real
        top = max(range(4), key=lambda i: pct[i])
        self.cue(s, sound="reveal", light="idle", host=f"The Camp has spoken: {pct[top]}% say {LETTERS[top]}.")
        self._log(s, f"Ask the Camp: {', '.join(f'{LETTERS[i]} {pct[i]}%' for i in live)}.")
        self._resume(s)

    def _radio_auto(self, s):
        """Base Camp's (or a bot's) advice."""
        q = s["q"]
        live = [i for i in range(4) if i not in s["hidden"]]
        know = random.random() < BOT_RIGHT[tier_of(s["rung"])] + 0.05
        if know:
            return q["right"], random.choice(["sure", "sure", "think"])
        return random.choice(live), random.choice(["think", "guess", "guess"])

    def _radio_answer(self, room, s, choice, conf):
        r = s["radio"]
        r["choice"], r["conf"] = choice, conf
        name = r["name"]
        if choice is None:
            line = f"{name} doesn't know. Sorry!"
        else:
            line = f"{name}: \"{CONFIDENCE.get(conf, 'I think')} it's {LETTERS[choice]}, {s['q']['answers'][choice]}.\""
        self.cue(s, sound="reveal", light="idle", host=line)
        self._log(s, f"Radio a Climber: {line}")
        self._resume(s)

    # ---- Clock --------------------------------------------------------------------------------
    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        ph = s.get("phase")
        if ph == "opening" and self.due(s, now):
            self._next_climber(room, s)
            return True
        if ph == "intro" and self.due(s, now):
            self._ask(room, s)
            return True
        if ph == "question":
            if self.due(s, now):
                self._walk(room, s, "time")
                return True
            return self._bot_climb(room, s, now)
        if ph == "suspense" and self.due(s, now):
            self._reveal(room, s)
            return True
        if ph == "reveal" and self.due(s, now):
            self._ask(room, s)
            return True
        if ph == "result" and self.due(s, now):
            self._next_climber(room, s)
            return True
        if ph == "poll":
            voters = self._voters(room, s)
            self._bot_votes(room, s, now)
            if self.due(s, now) or (voters and all(v in s["poll"]["votes"] for v in voters)):
                self._close_poll(room, s)
                return True
        if ph == "radio":
            r = s["radio"]
            friend = r.get("pid")
            if friend and (self.is_bot(room, friend) or not self.present(room, friend)) and now - s["phase_at"] > 3:
                c, conf = self._radio_auto(s)
                self._radio_answer(room, s, c, conf)
                return True
            if not friend and now - s["phase_at"] > 3:
                c, conf = self._radio_auto(s)
                self._radio_answer(room, s, c, conf)
                return True
            if self.due(s, now):
                self._radio_answer(room, s, None, None)
                return True
        return False

    # ---- Bots ---------------------------------------------------------------------------------
    def _bot_votes(self, room, s, now):
        for pid, p in room.players.items():
            if p.get("bot") and pid != self._climber_pid(s) and pid not in s["poll"]["votes"] and now - s["phase_at"] > 2:
                s["poll"]["votes"][pid] = self._bot_guess(s)

    def _bot_guess(self, s):
        q = s["q"]
        live = [i for i in range(4) if i not in s["hidden"]]
        return q["right"] if random.random() < BOT_RIGHT[tier_of(s["rung"])] else random.choice(live)

    def _bot_climb(self, room, s, now):
        pid = self._climber_pid(s)
        if not pid or not self.is_bot(room, pid):
            return False
        think = now - s["phase_at"]
        if think < 3.5:
            return False
        t = tier_of(s["rung"])
        ll = s["lifelines"]
        if t >= 2 and not s.get("bot_ll_tried"):
            s["bot_ll_tried"] = True
            free = [k for k, used in ll.items() if not used and k != "radio"]
            if free and random.random() < 0.5:
                self._use(room, s, random.choice(free))
                return True
        s.pop("bot_ll_tried", None)
        know = random.random() < BOT_RIGHT[t]
        if not know and s["rung"] >= 8 and random.random() < 0.55:
            self._walk(room, s)
            return True
        live = [i for i in range(4) if i not in s["hidden"]]
        if s.get("poll") and s["poll"].get("result"):
            guess = max(live, key=lambda i: s["poll"]["result"][i])
        else:
            guess = s["q"]["right"] if know else random.choice(live)
        self._lock(room, s, guess)
        return True

    # ---- Moves --------------------------------------------------------------------------------
    def _lock(self, room, s, choice):
        s["pick"] = choice
        r = s["rung"]
        name = self.seat_name(room, s, s["turn"])
        self.cue(s, sound="lockin,suspense" if r >= 6 else "lockin", light="tension",
                 host=f"{name} says {LETTERS[choice]}. Final answer, locked in...")
        self.phase(s, "suspense", min(5.0, 1.6 + r * 0.25))

    def _use(self, room, s, which, data=None):
        ll = s["lifelines"]
        if which not in ll:
            return "That's not a lifeline."
        if ll[which]:
            return "You've used that lifeline on this climb."
        name = self.seat_name(room, s, s["turn"])
        q = s["q"]
        if which == "split":
            wrong = [i for i in range(4) if i != q["right"] and i not in s["hidden"]]
            random.shuffle(wrong)
            s["hidden"] = sorted(s["hidden"] + wrong[:2])
            ll["split"] = True
            self.cue(s, sound="whoosh", host="Split the Path: two wrong answers gone. Two left.")
            self._log(s, f"{name} used Split the Path.")
            return None
        if which == "camp":
            ll["camp"] = True
            self._pause(s)
            s["limit_q"] = s.get("limit")
            s["poll"] = {"votes": {}, "result": None}
            self.cue(s, sound="sting", light="reveal", host="Ask the Camp! Everyone, vote now: which answer is right?")
            self._log(s, f"{name} asked the Camp.")
            self.phase(s, "poll", POLL_SECONDS)
            return None
        if which == "radio":
            fid = str((data or {}).get("friend") or "")
            climber = self._climber_pid(s)
            if fid and (fid == climber or fid not in room.players):
                return "Pick someone in the room."
            ll["radio"] = True
            self._pause(s)
            s["limit_q"] = s.get("limit")
            fname = self.name_of(room, fid) if fid else "Base Camp"
            s["radio"] = {"pid": fid or None, "name": fname, "choice": None, "conf": None}
            self.cue(s, sound="sting", host=f"Radio a Climber: {name} is calling {fname}. {RADIO_SECONDS} seconds, starting now!")
            self._log(s, f"{name} radioed {fname}.")
            self.phase(s, "radio", RADIO_SECONDS)
            return None
        return "That's not a lifeline."

    def play(self, room, s, seat, action, data):
        # Climber moves come from the seat in the chair; play-along, Camp votes and radio answers can
        # come from anyone (watchers too), so they're handled in handle() below.
        if seat != s.get("turn"):
            return "It's not your climb. Play along with your own guess instead."
        ph = s.get("phase")
        if action == "lock":
            if ph != "question":
                return "Wait for the question."
            try:
                choice = int(data.get("choice"))
            except (TypeError, ValueError):
                return "Pick an answer."
            if not 0 <= choice < 4 or choice in s["hidden"]:
                return "Pick one of the answers on the board."
            self._lock(room, s, choice)
            return None
        if action == "lifeline":
            if ph != "question":
                return "Lifelines are for when a question is up."
            return self._use(room, s, str(data.get("which", "")), data)
        if action == "walk":
            if ph != "question":
                return "You can walk away while a question is up."
            self._walk(room, s)
            return None
        return "Unknown action."

    def handle(self, room, pid, action, data):
        s = room.state
        if action in ("along", "vote", "radio_reply") and self.in_game(s):
            if pid == self._climber_pid(s):
                return "You're climbing!"
            ph = s.get("phase")
            try:
                choice = int(data.get("choice"))
            except (TypeError, ValueError):
                choice = None
            if action == "along":
                if ph != "question":
                    return "Wait for the next question."
                if choice is None or not 0 <= choice < 4 or choice in s["hidden"]:
                    return "Pick an answer."
                if pid in s["along"]:
                    return "You've already guessed this one."
                s["along"][pid] = choice
                return None
            if action == "vote":
                if ph != "poll":
                    return "The Camp isn't voting right now."
                if choice is None or not 0 <= choice < 4 or choice in s["hidden"]:
                    return "Pick an answer."
                s["poll"]["votes"][pid] = choice
                s["along"].setdefault(pid, choice)
                return None
            if action == "radio_reply":
                r = s.get("radio")
                if ph != "radio" or not r or r.get("pid") != pid:
                    return "Nobody's radioing you."
                if choice is not None and (not 0 <= choice < 4 or choice in s["hidden"]):
                    return "Pick an answer."
                conf = str(data.get("conf", "think"))
                self._radio_answer(room, s, choice, conf if conf in CONFIDENCE else "think")
                return None
        return super().handle(room, pid, action, data)

    def skip(self, room, s):
        ph = s.get("phase")
        if ph == "question":
            self._walk(room, s, "time")
        elif ph == "poll":
            self._close_poll(room, s)
        elif ph == "radio":
            self._radio_answer(room, s, None, None)
        elif ph in ("intro", "reveal"):
            s["until"] = time.time()
        else:
            s["until"] = time.time()
        return None

    def skip_label(self, room, s):
        return {"question": "the climber (they walk away)", "poll": "the Camp vote", "radio": "the radio call"}.get(
            s.get("phase"), "ahead")

    # ---- View ---------------------------------------------------------------------------------
    def game_view(self, room, s, seat):
        out = {"ladder": LADDER, "safe": list(SAFE)}
        if not s["started"]:
            return out
        out.update(self.show_view(s))
        ph = s.get("phase")
        q = s.get("q")
        climber = self._climber_pid(s)
        reveal = ph in ("result", "reveal") or (ph == "done" and q)
        poll = s.get("poll")
        radio = s.get("radio")
        me_pid = s["seats"][seat] if isinstance(seat, int) and seat < len(s["seats"]) else None
        contestants = []
        for i, pid in enumerate(s["seats"]):
            p = room.players.get(pid, {})
            contestants.append({"id": pid, "seat": i, "name": p.get("name", "?"), "banked": s["banked"][i],
                                "best": s["best"][i], "climbs": s["climbs"][i], "camp": s["camp"].get(pid, 0),
                                "online": bool(p.get("sids")) or bool(p.get("bot")), "bot": bool(p.get("bot"))})
        out.update({
            "turn": s.get("turn"), "climber": climber, "rung": s.get("rung", 0),
            "climbNo": s.get("turn_i", 0) + 1, "climbTotal": len(s.get("order", [])),
            "question": {"q": q["q"], "answers": q["answers"]} if q and ph in ("question", "poll", "radio", "suspense", "reveal", "result") else None,
            "hidden": s.get("hidden", []), "pick": s.get("pick") if ph in ("suspense", "reveal", "result") else None,
            "right": q["right"] if q and reveal and s.get("outcome") else None,
            "outcome": s.get("outcome") if ph in ("reveal", "result") else None,
            "lifelines": s.get("lifelines", {}),
            "poll": {"result": poll.get("result"), "voted": len(poll["votes"]),
                     "mine": poll["votes"].get(me_pid) if me_pid else None} if poll else None,
            "radio": {"pid": radio.get("pid"), "name": radio.get("name"), "choice": radio.get("choice"),
                      "conf": radio.get("conf"), "confText": CONFIDENCE.get(radio.get("conf"), "")} if radio else None,
            "contestants": contestants, "winners": s.get("winners", []),
            "kept": s.get("kept") if ph == "result" else None, "how": s.get("how") if ph == "result" else None,
            "alongCount": len(s.get("along", {})),
        })
        return out

    def view(self, room, pid):
        out = super().view(room, pid)
        s = room.state
        if s["started"]:
            out["myAlong"] = s.get("along", {}).get(pid)
            if s.get("poll"):
                out["myVote"] = s["poll"]["votes"].get(pid)
        return out
