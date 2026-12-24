"""ACE Summit rules for live rooms: a fifteen-step money-ladder quiz with lifelines, climbed as a team.

Everyone with a seat climbs together. Each question, every climber taps the answer they'd go for (or
"Walk away"); everyone sees who picked what and can change their mind. When the whole team agrees, it
locks in. If the team can't agree, the clock decides: when time runs out the most popular pick wins
(with no clock, a 20 second "decide now" countdown starts once everyone has voted). A tie goes to
whichever of the tied picks was made first.

The ladder runs from 100 to 1,000,000 points for the team. Rungs 5 and 10 are Base Camps: once past one,
the team can't fall below it. A wrong answer drops the team to its last Base Camp and ends the climb;
walking away keeps what's banked. With "two climbs" or "three climbs", the team climbs again from the
bottom and the climbs add up.

Four lifelines, once each per climb, which any climber can call:
    Split the Path    two wrong answers vanish.
    Ask the Camp      everyone watching votes, and a crowd of bots fills small rooms (they're right more
                      often on easy questions, like a real audience).
    Radio a Climber   someone watching (picked by the caller) answers privately with how sure they are.
                      With nobody watching, Base Camp radio answers.
    Swap the Question the question is thrown away for a fresh one of the same difficulty, with a full
                      clock. Advice from a Camp poll or a radio call on the old question goes with it.

People who arrive mid-show can take a seat and join the climb straight away.
Questions: summit/questions.js, five difficulty tiers (rungs 1-3, 4-6, 7-9, 10-12, 13-15).
"""
import os
import random
import time

from .showtime import ShowGame, load_bank, SITE, LETTERS
from .paths import game_dir
from . import showbook

QUESTIONS_JS = os.path.join(game_dir("summit"), "questions.js")
LADDER = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000, 500000, 1000000]
SAFE = (5, 10)                    # rungs (1-based) that are Base Camps
TIERS = ["t1", "t2", "t3", "t4", "t5"]
WALK = 4                          # the "Walk away" vote
OPENING_SECONDS = 4
INTRO_SECONDS = 4.5
AGREE_SECONDS = 1.4               # everyone agrees: a beat before it locks, in case someone changes their mind
DECIDE_SECONDS = 20               # no clock and everyone has voted but disagrees
REVEAL_SECONDS = 3.8
RESULT_SECONDS = 6
POLL_SECONDS = 15
RADIO_SECONDS = 30
BOT_RIGHT = [0.96, 0.85, 0.68, 0.5, 0.33]        # chance a bot knows a question, by tier
CONFIDENCE = {"sure": "I'm sure", "think": "I think", "guess": "Total guess"}


def tier_of(rung):
    return min(4, (rung - 1) // 3)


def fmt(n):
    return f"{n:,}"


def safe_amount(reached):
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
    max_players = 16
    late_join = True
    bots = True
    lobby_text = "Take a seat to join the climb. The whole team climbs together: agree on every answer to reach the Summit."
    options = {
        "climbs": [("1", "One climb"), ("2", "Two climbs (scores add up)"), ("3", "Three climbs (scores add up)")],
        "clock": [("on", "Clock on (30 / 45 / 60 seconds)"), ("off", "No clock (decide together)")],
    }

    # ---- Setup ------------------------------------------------------------------------------
    def begin(self, room, s):
        bank = load_bank(QUESTIONS_JS)
        if any(not bank.get(t, {}).get("questions") for t in TIERS):
            return "The ACE Summit questions are missing. Check summit/questions.js."
        s.update({
            "climb": 0, "climbs_total": int(s["options"]["climbs"]), "banked": 0, "history": [],
            "used_q": [], "rung": 0, "q": None, "hidden": [], "pick": None, "votes": {}, "vote_at": {},
            "lifelines": {}, "poll": None, "radio": None, "outcome": None, "paused": None,
            "spot": {}, "agree_at": None, "deciding": False,
        })
        self.cue(s, sound="fanfare", light="win",
                 host="Welcome to ACE Summit! Fifteen questions between this team and a million points. Agree on every answer to climb.")
        self.phase(s, "opening", OPENING_SECONDS)
        self._log(s, "ACE Summit is on! The whole team climbs together.", "go")
        return None

    def joined(self, room, s, pid):
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
            self._log(s, f"{self.name_of(room, pid)} joined the climb.")

    def _team(self, room, s):
        """Climbers the team waits for: seated, still playing, and here."""
        return [pid for pid in s["seats"]
                if room.players.get(pid, {}).get("role") == "player" and self.present(room, pid)]

    def _start_climb(self, room, s):
        s["climb"] += 1
        if s["climb"] > s["climbs_total"]:
            self._end(room, s)
            return
        s.update({"rung": 0, "q": None, "hidden": [], "pick": None, "poll": None, "radio": None, "votes": {},
                  "lifelines": {"split": False, "camp": False, "radio": False, "swap": False}, "outcome": None, "paused": None})
        n = s["climbs_total"]
        line = ("Boots on, everyone. Let's climb!" if n == 1 else
                f"Climb {s['climb']} of {n}. {'Fresh lifelines, back to the bottom.' if s['climb'] > 1 else 'Boots on, everyone!'}")
        self.cue(s, sound="sting", light="reveal", host=line)
        self.phase(s, "intro", INTRO_SECONDS)

    def _draw(self, s, rung):
        bank = load_bank(QUESTIONS_JS)
        t = tier_of(rung)
        for k in [t] + [x for x in (t - 1, t + 1, t - 2, t + 2) if 0 <= x < 5]:
            pool = [q for q in bank[TIERS[k]]["questions"] if q["q"] not in s["used_q"] and len(q["wrong"]) >= 3]
            if pool:
                q = showbook.fresh("summit", pool, key=lambda q: q["q"].lower(), want=1)[0]
                showbook.mark("summit", [q["q"].lower()])
                s["used_q"].append(q["q"])
                answers = [q["right"]] + q["wrong"][:3]
                random.shuffle(answers)
                return {"q": q["q"], "answers": answers, "right": answers.index(q["right"])}
        s["used_q"] = []
        return self._draw(s, rung)

    def _ask(self, room, s):
        s["rung"] += 1
        s["q"] = self._draw(s, s["rung"])
        s.update({"hidden": [], "pick": None, "poll": None, "radio": None, "votes": {}, "vote_at": {},
                  "paused": None, "agree_at": None, "deciding": False})
        r = s["rung"]
        lines = {1: "Question one. Nice and gentle to start.",
                 5: f"Question five. Get this right and {fmt(LADDER[4])} is safe at Base Camp One.",
                 10: f"Question ten. Base Camp Two: {fmt(LADDER[9])} points, locked in if you get it.",
                 15: "This is it. The Summit question. For one million points."}
        self.cue(s, sound="whoosh" if r < 11 else "heartbeat", light="tension" if r >= 11 else "idle",
                 host=lines.get(r, f"Question {r}, for {fmt(LADDER[r - 1])} points."))
        self.phase(s, "question", clock_for(r) if s["options"]["clock"] == "on" else None)

    def _won(self, s):
        return LADDER[s["rung"] - 2] if s["rung"] >= 2 else 0

    # ---- The team's decision ------------------------------------------------------------------
    def _tally(self, s):
        counts = {}
        for c in s["votes"].values():
            counts[c] = counts.get(c, 0) + 1
        return counts

    def _plurality(self, s):
        counts = self._tally(s)
        if not counts:
            return None
        top = max(counts.values())
        tied = [c for c, n in counts.items() if n == top]
        if len(tied) == 1:
            return tied[0]
        first = {c: min(t for p, t in s["vote_at"].items() if s["votes"].get(p) == c) for c in tied}
        return min(tied, key=lambda c: first[c])

    def _decide(self, room, s, choice, how):
        if choice == WALK:
            self._walk(room, s, "team")
        else:
            self._lock(room, s, choice, how)

    def _check_votes(self, room, s, now):
        """Everyone voted and agrees: lock in after a short beat. Everyone voted but split: with no clock, start
        the decide-now countdown."""
        team = self._team(room, s)
        if not team or not all(p in s["votes"] for p in team):
            s["agree_at"] = None
            return False
        picks = {s["votes"][p] for p in team}
        if len(picks) == 1:
            if s["agree_at"] is None:
                s["agree_at"] = now
                return True
            if now - s["agree_at"] >= AGREE_SECONDS:
                self._decide(room, s, picks.pop(), "agreed")
                return True
            return False
        s["agree_at"] = None
        if s.get("until") is None and not s["deciding"]:
            s["deciding"] = True
            s["limit"] = DECIDE_SECONDS
            s["until"] = now + DECIDE_SECONDS
            self.cue(s, sound="heartbeat", host=f"The team is split! {DECIDE_SECONDS} seconds to agree, then the most popular pick goes in.")
            return True
        return False

    def _timeout(self, room, s):
        choice = self._plurality(s)
        if choice is None:
            self._walk(room, s, "time")
        else:
            self._decide(room, s, choice, "majority")

    # ---- Results ------------------------------------------------------------------------------
    def _lock(self, room, s, choice, how="agreed"):
        s["pick"] = choice
        r = s["rung"]
        n = sum(1 for c in s["votes"].values() if c == choice)
        total = len(s["votes"])
        said = ("The team agrees" if how == "agreed" else f"{n} of {total} say") if total > 1 else "You say"
        self.cue(s, sound="lockin,suspense" if r >= 6 else "lockin", light="tension",
                 host=f"{said}: {LETTERS[choice]}. Final answer, locked in...")
        self.phase(s, "suspense", min(5.0, 1.6 + r * 0.25))

    def _reveal(self, room, s):
        q, r = s["q"], s["rung"]
        right = s["pick"] == q["right"]
        for pid, c in s["votes"].items():                  # who backed the right answer
            if c == q["right"]:
                s["spot"][pid] = s["spot"].get(pid, 0) + 1
        if right:
            s["outcome"] = "right"
            if r == len(LADDER):
                self._finish_climb(room, s, LADDER[-1], "summit")
                self.cue(s, sound="correct,fanfare", light="win", host="You've reached the SUMMIT! One million points!")
                self._log(s, "The team reached the Summit: 1,000,000 points!", "win")
                self.phase(s, "result", RESULT_SECONDS + 2)
                return
            safe = r in SAFE
            self.cue(s, sound="correct" + (",applause" if safe or r >= 10 else ""), light="right",
                     host=(f"Right! Base Camp {'One' if r == 5 else 'Two'}: {fmt(LADDER[r - 1])} points are safe."
                           if safe else f"That's right! {fmt(LADDER[r - 1])} points."))
            self._log(s, f"Q{r} right: {fmt(LADDER[r - 1])} points.", "good")
            self.phase(s, "reveal", REVEAL_SECONDS)
        else:
            s["outcome"] = "wrong"
            kept = safe_amount(r - 1)
            self._finish_climb(room, s, kept, "fell")
            self.cue(s, sound="wrong", light="wrong",
                     host=f"Oh no. The answer was {LETTERS[q['right']]}: {q['answers'][q['right']]}. The team falls back to {fmt(kept)} points.")
            self._log(s, f"Q{r} wrong ({q['answers'][q['right']]}). The team leaves with {fmt(kept)}.", "bad")
            self.phase(s, "result", RESULT_SECONDS)

    def _finish_climb(self, room, s, points, how):
        s["banked"] += points
        s["history"].append({"points": points, "how": how, "rung": s["rung"]})
        s["kept"] = points
        s["how"] = how

    def _walk(self, room, s, why="team"):
        kept = self._won(s)
        q = s["q"]
        s["pick"] = None
        s["outcome"] = "walk"
        self._finish_climb(room, s, kept, why)
        msg = "Time's up!" if why == "time" else "The team walks away."
        self.cue(s, sound="buzzer" if why == "time" else "applause", light="reveal",
                 host=f"{msg} {fmt(kept)} points banked. The answer was {LETTERS[q['right']]}: {q['answers'][q['right']]}.")
        self._log(s, f"{msg} {fmt(kept)} points banked.", "")
        self.phase(s, "result", RESULT_SECONDS)

    def _end(self, room, s):
        self.phase(s, "done")
        total = s["banked"]
        s["winners"] = list(s["seats"]) if total else []
        if total >= LADDER[-1]:
            line, kind = f"That's the show! The team banks {fmt(total)} points. Legends of the mountain!", "win"
        elif total:
            line, kind = f"That's the show! The team banks {fmt(total)} points.", "win"
        else:
            line, kind = "Nobody banked a single point. The mountain wins this time!", "bad"
        self.cue(s, sound="fanfare" if total else "wrong", light="win" if total else "dark", host=line)
        team = [self.name_of(room, p) for p in showbook.people(room, s["seats"])]
        if team:
            s["team_name"] = " & ".join(team) if len(team) < 3 else ", ".join(team[:-1]) + " & " + team[-1]
            showbook.save_show("summit", room, s, {"team": total}, ["team"] if total else [], label="points",
                               names={"team": s["team_name"]})
        self.finish(s, None, f"The team banked {fmt(total)} points!" if total else "The mountain wins this time.", kind)

    # ---- Lifelines ------------------------------------------------------------------------------
    def _pause(self, s):
        s["paused"] = max(3.0, s["until"] - time.time()) if s.get("until") is not None else None
        s["limit_q"] = s.get("limit")

    def _resume(self, s):
        s["phase"] = "question"
        s["phase_at"] = time.time()
        s["limit"] = s.get("limit_q")
        s["until"] = time.time() + s["paused"] if s.get("paused") else None
        s["paused"] = None

    def _watchers(self, room, s):
        return [pid for pid, p in room.players.items()
                if p.get("role") != "player" and not p.get("bot") and not p.get("spectator") and self.present(room, pid)]

    def _close_poll(self, room, s):
        q, poll = s["q"], s["poll"]
        counts = [0, 0, 0, 0]
        for c in poll["votes"].values():
            counts[c] += 1
        real = sum(counts)
        fill = max(0, 20 - real) if real < 3 else 0
        p = BOT_RIGHT[tier_of(s["rung"])] * 0.85 + 0.1
        live = [i for i in range(4) if i not in s["hidden"]]
        for _ in range(fill):
            counts[q["right"] if random.random() < p else random.choice(live)] += 1
        total = sum(counts) or 1
        pct = [round(100 * c / total) for c in counts]
        pct[max(range(4), key=lambda i: counts[i])] += 100 - sum(pct)
        poll["result"] = pct
        top = max(range(4), key=lambda i: pct[i])
        self.cue(s, sound="reveal", light="idle", host=f"The Camp has spoken: {pct[top]}% say {LETTERS[top]}.")
        self._log(s, f"Ask the Camp: {', '.join(f'{LETTERS[i]} {pct[i]}%' for i in live)}.")
        self._resume(s)

    def _radio_auto(self, s):
        q = s["q"]
        live = [i for i in range(4) if i not in s["hidden"]]
        if random.random() < BOT_RIGHT[tier_of(s["rung"])] + 0.05:
            return q["right"], random.choice(["sure", "sure", "think"])
        return random.choice(live), random.choice(["think", "guess", "guess"])

    def _radio_answer(self, room, s, choice, conf):
        r = s["radio"]
        r["choice"], r["conf"] = choice, conf
        if choice is None:
            line = f"{r['name']} doesn't know. Sorry!"
        else:
            line = f"{r['name']}: \"{CONFIDENCE.get(conf, 'I think')} it's {LETTERS[choice]}, {s['q']['answers'][choice]}.\""
        self.cue(s, sound="reveal", light="idle", host=line)
        self._log(s, f"Radio a Climber: {line}")
        self._resume(s)

    def _use(self, room, s, pid, which, data=None):
        ll = s["lifelines"]
        if which not in ll:
            return "That's not a lifeline."
        if ll[which]:
            return "The team has used that lifeline on this climb."
        name = self.name_of(room, pid)
        q = s["q"]
        if which == "split":
            wrong = [i for i in range(4) if i != q["right"] and i not in s["hidden"]]
            random.shuffle(wrong)
            gone = wrong[:2]
            s["hidden"] = sorted(s["hidden"] + gone)
            for p, c in list(s["votes"].items()):         # votes on a vanished answer are cleared
                if c in gone:
                    del s["votes"][p]
            ll["split"] = True
            self.cue(s, sound="whoosh", host=f"{name} calls Split the Path: two wrong answers gone.")
            self._log(s, f"{name} used Split the Path.")
            return None
        if which == "swap":
            ll["swap"] = True
            old = q
            s["q"] = self._draw(s, s["rung"])
            s.update({"hidden": [], "poll": None, "radio": None, "votes": {}, "vote_at": {},
                      "agree_at": None, "deciding": False})
            self.cue(s, sound="whoosh", light="reveal",
                     host=f"{name} swaps the question! Out goes that one, and here's a fresh question for {fmt(LADDER[s['rung'] - 1])}.")
            self._log(s, f"{name} used Swap the Question (the old answer was {old['answers'][old['right']]}).")
            self.phase(s, "question", clock_for(s["rung"]) if s["options"]["clock"] == "on" else None)
            return None
        if which == "camp":
            ll["camp"] = True
            self._pause(s)
            s["poll"] = {"votes": {}, "result": None}
            self.cue(s, sound="sting", light="reveal", host=f"{name} asks the Camp! Everyone watching, vote now.")
            self._log(s, f"{name} asked the Camp.")
            self.phase(s, "poll", POLL_SECONDS)
            return None
        if which == "radio":
            fid = str((data or {}).get("friend") or "")
            if fid and (fid not in room.players or room.players[fid].get("role") == "player"):
                return "Pick someone who's watching (not climbing)."
            ll["radio"] = True
            self._pause(s)
            fname = self.name_of(room, fid) if fid else "Base Camp"
            s["radio"] = {"pid": fid or None, "name": fname, "choice": None, "conf": None}
            self.cue(s, sound="sting", host=f"{name} radios {fname}. {RADIO_SECONDS} seconds, starting now!")
            self._log(s, f"{name} radioed {fname}.")
            self.phase(s, "radio", RADIO_SECONDS)
            return None
        return "That's not a lifeline."

    # ---- Clock --------------------------------------------------------------------------------
    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        changed = False
        for pid, p in room.players.items():               # people who sat down since the last tick
            if p.get("role") == "player" and pid not in s["seats"]:
                self.joined(room, s, pid)
                changed = True
        ph = s.get("phase")
        if ph == "opening" and self.due(s, now):
            self._start_climb(room, s)
            return True
        if ph == "intro" and self.due(s, now):
            self._ask(room, s)
            return True
        if ph == "question":
            if self.due(s, now):
                self._timeout(room, s)
                return True
            changed = self._bot_votes(room, s, now) or changed
            if s.get("phase") == "question":
                changed = self._check_votes(room, s, now) or changed
            return changed
        if ph == "suspense" and self.due(s, now):
            self._reveal(room, s)
            return True
        if ph == "reveal" and self.due(s, now):
            self._ask(room, s)
            return True
        if ph == "result" and self.due(s, now):
            self._start_climb(room, s)
            return True
        if ph == "poll":
            voters = self._watchers(room, s)
            if self.due(s, now) or (voters and all(v in s["poll"]["votes"] for v in voters)) or \
                    (not voters and now - s["phase_at"] > 3):
                self._close_poll(room, s)
                return True
        if ph == "radio":
            r = s["radio"]
            friend = r.get("pid")
            if (not friend or not self.present(room, friend)) and now - s["phase_at"] > 3:
                c, conf = self._radio_auto(s)
                self._radio_answer(room, s, c, conf)
                return True
            if self.due(s, now):
                self._radio_answer(room, s, None, None)
                return True
        return changed

    # ---- Bots ---------------------------------------------------------------------------------
    def _bot_votes(self, room, s, now):
        """Bot climbers vote after a moment's thought; they follow a Camp poll or radio advice if there is one."""
        if now - s.get("phase_at", now) < 2.5:
            return False
        changed = False
        live = [i for i in range(4) if i not in s["hidden"]]
        for pid in s["seats"]:
            p = room.players.get(pid, {})
            if not p.get("bot") or p.get("role") != "player" or pid in s["votes"]:
                continue
            if random.random() > 0.35:                       # not all at once
                continue
            t = tier_of(s["rung"])
            if s.get("poll") and s["poll"].get("result"):
                pick = max(live, key=lambda i: s["poll"]["result"][i])
            elif s.get("radio") and s["radio"].get("choice") is not None and s["radio"]["conf"] == "sure":
                pick = s["radio"]["choice"]
            elif random.random() < BOT_RIGHT[t]:
                pick = s["q"]["right"]
            elif s["rung"] >= 8 and random.random() < 0.4:
                pick = WALK
            else:
                humans = [c for q, c in s["votes"].items() if not room.players.get(q, {}).get("bot")]
                pick = random.choice(humans) if humans and random.random() < 0.6 else random.choice(live)
            self._vote(s, pid, pick, now)
            changed = True
        return changed

    def _vote(self, s, pid, choice, now):
        if s["votes"].get(pid) != choice:
            s["votes"][pid] = choice
            s["vote_at"][pid] = now

    # ---- Moves --------------------------------------------------------------------------------
    def play(self, room, s, pid, action, data):
        if room.players[pid].get("role") != "player":
            return "Take a seat to join the climb."
        if pid not in s["seats"]:
            self.joined(room, s, pid)
        ph = s.get("phase")
        if action == "vote":
            if ph != "question":
                return "Wait for the question."
            try:
                choice = int(data.get("choice"))
            except (TypeError, ValueError):
                return "Pick an answer."
            if choice != WALK and (not 0 <= choice < 4 or choice in s["hidden"]):
                return "Pick one of the answers on the board."
            self._vote(s, pid, choice, time.time())
            s["agree_at"] = None
            return None
        if action == "unvote":
            if ph != "question":
                return None                              # the answer is already locked in
            s["votes"].pop(pid, None)
            s["agree_at"] = None
            return None
        if action == "lifeline":
            if ph != "question":
                return "Lifelines are for when a question is up."
            return self._use(room, s, pid, str(data.get("which", "")), data)
        return "Unknown action."

    def handle(self, room, pid, action, data):
        s = room.state
        if action in ("camp_vote", "radio_reply") and self.in_game(s):
            ph = s.get("phase")
            try:
                choice = int(data.get("choice"))
            except (TypeError, ValueError):
                choice = None
            if action == "camp_vote":
                if ph != "poll":
                    return "The Camp isn't voting right now."
                if room.players.get(pid, {}).get("role") == "player":
                    return "You're climbing! The Camp is everyone watching."
                if choice is None or not 0 <= choice < 4 or choice in s["hidden"]:
                    return "Pick an answer."
                s["poll"]["votes"][pid] = choice
                return None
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
            self._timeout(room, s)
        elif ph == "poll":
            self._close_poll(room, s)
        elif ph == "radio":
            self._radio_answer(room, s, None, None)
        else:
            s["until"] = time.time()
        return None

    def skip_label(self, room, s):
        return {"question": "the vote (the most popular pick goes in)", "poll": "the Camp vote",
                "radio": "the radio call"}.get(s.get("phase"), "ahead")

    # ---- View ---------------------------------------------------------------------------------
    def game_view(self, room, s, pid):
        out = {"ladder": LADDER, "safe": list(SAFE), **showbook.view("summit", s)}
        if not s["started"]:
            return out
        out.update(self.show_view(s))
        ph = s.get("phase")
        q = s.get("q")
        reveal = ph in ("result", "reveal") and s.get("outcome")
        poll, radio = s.get("poll"), s.get("radio")
        team = self._team(room, s)
        climbers = []
        for i, p_id in enumerate(s["seats"]):
            p = room.players.get(p_id, {})
            climbers.append({"id": p_id, "seat": i, "name": p.get("name", "?"), "spot": s["spot"].get(p_id, 0),
                             "playing": p.get("role") == "player", "here": p_id in team,
                             "online": bool(p.get("sids")) or bool(p.get("bot")), "bot": bool(p.get("bot")),
                             "vote": s["votes"].get(p_id) if ph in ("question", "suspense", "reveal", "result") else None})
        out.update({
            "rung": s.get("rung", 0), "climb": s.get("climb", 0), "climbsTotal": s.get("climbs_total", 1),
            "banked": s.get("banked", 0), "history": s.get("history", []), "walk": WALK,
            "question": {"q": q["q"], "answers": q["answers"]} if q and ph in ("question", "poll", "radio", "suspense", "reveal", "result") else None,
            "hidden": s.get("hidden", []), "pick": s.get("pick") if ph in ("suspense", "reveal", "result") else None,
            "right": q["right"] if q and reveal else None, "outcome": s.get("outcome") if ph in ("reveal", "result") else None,
            "lifelines": s.get("lifelines", {}), "deciding": bool(s.get("deciding")),
            "agreeing": s.get("agree_at") is not None and ph == "question",
            "poll": {"result": poll.get("result"), "voted": len(poll["votes"]), "mine": poll["votes"].get(pid)} if poll else None,
            "radio": {"pid": radio.get("pid"), "name": radio.get("name"), "choice": radio.get("choice"),
                      "conf": radio.get("conf"), "confText": CONFIDENCE.get(radio.get("conf"), "")} if radio else None,
            "climbers": climbers, "teamSize": len(team), "winners": s.get("winners", []),
            "myVote": s["votes"].get(pid), "kept": s.get("kept") if ph == "result" else None,
            "how": s.get("how") if ph == "result" else None,
            "watchers": [{"id": w, "name": self.name_of(room, w)} for w in self._watchers(room, s)],
        })
        return out
