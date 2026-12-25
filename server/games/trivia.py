"""Clan Trivia rules for live rooms.

Multiple-choice questions against the clock. The server keeps the right answer to itself until
time is up (or everyone has answered), then reveals it and scores: 500 points for being right
plus up to 500 more for being quick. Questions come from trivia/questions.js, which the website
uses too, so packs are edited in one place.

Anyone can take a seat while a game is running and starts on 0 points.
"""
import os
import random
import re
import time

from .base import SeatedGame
from .paths import game_dir
from . import showbook
from .filecache import by_mtime

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
QUESTIONS_JS = os.path.join(game_dir("trivia"), "questions.js")
NUMBERS_TXT = os.path.join(game_dir("trivia"), "numbers.txt")
READY_SECONDS = 4
WAGER_SECONDS = 15
NUMBER_EVERY = 4           # show format: every 4th question is a "closest number" question
STREAK_STEP = 100          # show format: +100 for the 3rd right answer in a row, +200 for the 4th, ...
STREAK_MAX = 300
CLOSEST_BONUS = 250        # number questions: the closest guess gets this on top
EXACT_BONUS = 500          # ...and spot on gets this
NO_POINTS_FINAL = 500      # the Final for someone with nothing to bet: a right answer is worth this
REVEAL_SECONDS = 6
LETTERS = "ABCD"


@by_mtime(QUESTIONS_JS)
def load_packs():
    """Read the packs from trivia/questions.js (one question per line, right answer first)."""
    try:
        with open(QUESTIONS_JS, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return {}
    packs = {}
    for m in re.finditer(r'(\w+)\s*:\s*\{\s*name:\s*"([^"]+)"\s*,\s*questions:\s*`([^`]*)`', text):
        qs = []
        for line in m.group(3).splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = [p.strip() for p in line.split("|")]
            if len(parts) >= 3 and all(parts):
                qs.append({"q": parts[0][:300], "right": parts[1][:120], "wrong": [w[:120] for w in parts[2:5]]})
        if qs:
            packs[m.group(1)] = {"name": m.group(2), "questions": qs}
    return packs


_numbers = {"mtime": None, "qs": []}


def load_numbers():
    """trivia/numbers.txt: `Question? | answer | unit` (unit optional). Cached until the file changes."""
    try:
        mtime = os.path.getmtime(NUMBERS_TXT)
    except OSError:
        return []
    if _numbers["mtime"] == mtime:
        return _numbers["qs"]
    qs = []
    with open(NUMBERS_TXT, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = [x.strip() for x in line.split("|")]
            if len(parts) < 2:
                continue
            try:
                ans = float(parts[1].replace(",", ""))
            except ValueError:
                continue
            qs.append({"q": parts[0][:300], "answer": ans, "unit": parts[2][:30] if len(parts) > 2 else ""})
    _numbers.update(mtime=mtime, qs=qs)
    return qs


def number_points(guess, answer, year=False):
    """Up to 1,000 for being close: the share of the answer you were out by comes off.
    Years are marked on their own scale: 100 years out scores nothing."""
    err = abs(guess - answer) / (100 if year else max(abs(answer), 1))
    return round(1000 * max(0.0, 1 - err))


def fmt_num(v):
    return f"{int(v):,}" if float(v).is_integer() else f"{v:,.2f}".rstrip("0").rstrip(".")


class Trivia(SeatedGame):
    id = "trivia"
    name = "Clan Trivia"
    min_players = 1
    max_players = 30
    late_join = True
    bots = True
    bot_fill = 3
    bot_right = 0.6          # how often a bot knows the answer
    multi = ("pack",)
    lobby_text = "Take a seat to play. The leader picks the questions and starts the quiz."

    @property
    def options(self):
        packs = load_packs()
        choices = [(k, f"{p['name']} ({len(p['questions'])})") for k, p in packs.items()]
        return {
            "pack": choices or [("none", "No questions found")],
            "count": [("10", "10 questions"), ("5", "5 questions"), ("15", "15 questions"), ("20", "20 questions"),
                      ("30", "30 questions")],
            "time": [("20", "20 seconds each"), ("10", "10 seconds each"), ("15", "15 seconds each"),
                     ("30", "30 seconds each")],
            "format": [("show", "Show: streak bonuses, closest-number questions and a Final wager"),
                       ("classic", "Classic: multiple choice only")],
        }

    # ---- Game flow -------------------------------------------------------------------------
    def begin(self, room, s):
        packs = load_packs()
        pick = [k for k in s["options"]["pack"].split(",") if k in packs]
        pool = [q for k in pick for q in packs[k]["questions"]]
        if not pool:
            return "There are no questions in those packs. Add some to trivia/questions.js."
        count = min(int(s["options"]["count"]), len(pool))
        quiz = []
        pack_of = {id(q): packs[k]["name"] for k in pick for q in packs[k]["questions"]}
        for q in showbook.fresh("trivia", pool, key=lambda q: q["q"].lower(), want=count):
            answers = [q["right"]] + q["wrong"]
            random.shuffle(answers)
            quiz.append({"kind": "choice", "q": q["q"], "answers": answers, "right": answers.index(q["right"]),
                         "pack": pack_of.get(id(q), "")})
        show = s["options"].get("format", "show") == "show"
        if show and count >= 5:
            # Every NUMBER_EVERY-th question becomes a closest-number question; the last one is the Final.
            slots = [i for i in range(NUMBER_EVERY - 1, count - 1, NUMBER_EVERY)]
            nums = showbook.fresh("trivia-num", load_numbers(), key=lambda q: q["q"].lower(), want=len(slots))
            for i, nq in zip(slots, nums):
                quiz[i] = {"kind": "number", "q": nq["q"], "answer": nq["answer"], "unit": nq["unit"]}
            quiz[-1]["kind"] = "final"
        s.update({
            "quiz": quiz, "index": -1, "phase": "ready", "until": time.time() + READY_SECONDS,
            "limit": int(s["options"]["time"]), "scores": {pid: 0 for pid in s["seats"]},
            "streaks": {}, "answers": {}, "gained": {}, "correct": {}, "show": show, "wagers": {}, "bonus": {},
        })
        names = [packs[k]["name"] for k in pick]
        pack_name = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
        self._log(s, f"Quiz started: {count} questions from {pack_name}. Get ready!", "go")
        return None

    def joined(self, room, s, pid):
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
            s["scores"].setdefault(pid, 0)
            self._log(s, f"{room.players[pid]['name']} joined the quiz.")

    def _answering(self, room, s):
        """Players the quiz waits for: seated, still playing, and online."""
        return [pid for pid in s["seats"]
                if room.players.get(pid, {}).get("role") == "player" and self.present(room, pid)]

    def _ask_next(self, room, s, now):
        s["index"] += 1
        if s["index"] >= len(s["quiz"]):
            self._end(room, s)
            return
        q = s["quiz"][s["index"]]
        s["answers"] = {}
        s["gained"] = {}
        s["bonus"] = {}
        s["bot_plan"] = {}
        if q.get("kind") == "final" and s.get("phase") != "wager":
            s["phase"] = "wager"
            s["index"] -= 1                       # _ask_next runs again when the wagers are in
            s["wager_q"] = q
            s["wagers"] = {}
            s["until"] = now + WAGER_SECONDS
            self._log(s, f"The Final! Category: {q.get('pack') or 'General'}. Bet some or all of your points.", "go")
            return
        s["phase"] = "question"
        showbook.mark("trivia-num" if q.get("kind") == "number" else "trivia", [q["q"].lower()])
        s["asked"] = now
        s["until"] = now + s["limit"] * (1.5 if q.get("kind") == "final" else 1.25 if q.get("kind") == "number" else 1)

    def _limit(self, s):
        q = s["quiz"][s["index"]]
        return s["limit"] * (1.5 if q.get("kind") == "final" else 1.25 if q.get("kind") == "number" else 1)

    def _reveal(self, room, s, now):
        q = s["quiz"][s["index"]]
        s["phase"] = "reveal"
        s["until"] = now + REVEAL_SECONDS + (2 if q.get("kind") in ("number", "final") else 0)
        if q.get("kind") == "number":
            return self._reveal_number(room, s, q)
        if q.get("kind") == "final":
            return self._reveal_final(room, s, q)
        right = 0
        for pid, (choice, taken) in s["answers"].items():
            if choice == q["right"]:
                speed = max(0.0, 1 - taken / s["limit"])
                pts = 500 + round(500 * speed)
                s["streaks"][pid] = s["streaks"].get(pid, 0) + 1
                if s.get("show") and s["streaks"][pid] >= 3:
                    s["bonus"][pid] = min(STREAK_MAX, STREAK_STEP * (s["streaks"][pid] - 2))
                    pts += s["bonus"][pid]
                s["correct"][pid] = s["correct"].get(pid, 0) + 1
                right += 1
            else:
                pts = 0
                s["streaks"][pid] = 0
            s["gained"][pid] = pts
            s["scores"][pid] = s["scores"].get(pid, 0) + pts
        for pid in s["seats"]:
            if pid not in s["answers"]:
                s["streaks"][pid] = 0
        n = len(s["answers"])
        self._log(s, f"Q{s['index'] + 1}: the answer was {LETTERS[q['right']]}. {q['answers'][q['right']]} "
                     f"({right} of {n} got it).", "good" if right else "")

    def _reveal_number(self, room, s, q):
        guesses = {pid: v for pid, (v, _) in s["answers"].items()}
        if guesses:
            best = min(abs(v - q["answer"]) for v in guesses.values())
        for pid, v in guesses.items():
            year = not q.get("unit") and float(q["answer"]).is_integer() and 1000 <= q["answer"] <= 2100
            pts = number_points(v, q["answer"], year)
            bonus = 0
            if abs(v - q["answer"]) == best:
                bonus += CLOSEST_BONUS
            if abs(v - q["answer"]) < 1e-9:
                bonus += EXACT_BONUS
            s["bonus"][pid] = bonus
            s["gained"][pid] = pts + bonus
            s["scores"][pid] = s["scores"].get(pid, 0) + pts + bonus
        closest = [room.players.get(p, {}).get("name", "?") for p, v in guesses.items() if abs(v - q["answer"]) == best] if guesses else []
        unit = f" {q['unit']}" if q.get("unit") else ""
        self._log(s, f"Q{s['index'] + 1}: the answer was {fmt_num(q['answer'])}{unit}."
                     + (f" Closest: {' and '.join(closest)}." if closest else ""), "good" if closest else "")

    def _reveal_final(self, room, s, q):
        right = 0
        for pid in s["seats"]:
            if pid not in s["answers"] and pid not in s["wagers"]:
                continue
            choice = s["answers"].get(pid, (None, 0))[0]
            bet = s["wagers"].get(pid, 0)
            ok = choice == q["right"]
            if s["scores"].get(pid, 0) <= 0 and not bet:
                pts = NO_POINTS_FINAL if ok else 0
            else:
                pts = bet if ok else -bet
            right += ok
            if ok:
                s["correct"][pid] = s["correct"].get(pid, 0) + 1
            s["gained"][pid] = pts
            s["scores"][pid] = s["scores"].get(pid, 0) + pts
        self._log(s, f"The Final: the answer was {LETTERS[q['right']]}. {q['answers'][q['right']]} "
                     f"({right} got it).", "good" if right else "")

    def _wager(self, room, s, pid, data):
        if s["phase"] != "wager":
            return "It's not time to bet."
        have = max(0, s["scores"].get(pid, 0))
        try:
            bet = int(data.get("bet"))
        except (TypeError, ValueError):
            return "Pick how much to bet."
        s["wagers"][pid] = max(0, min(have, bet))
        return None

    def _end(self, room, s):
        s["phase"] = "done"
        ranked = sorted(s["seats"], key=lambda p: -s["scores"].get(p, 0))
        top = s["scores"].get(ranked[0], 0) if ranked else 0
        winners = [p for p in ranked if s["scores"].get(p, 0) == top]
        names = " and ".join(room.players.get(p, {}).get("name", "?") for p in winners)
        s["winners"] = winners
        showbook.save_show("trivia", room, s, {p: s["scores"].get(p, 0) for p in s["seats"]}, winners)
        self.finish(s, winners[0] if winners else None,
                    f"{names} {'win' if len(winners) > 1 else 'wins'} with {top:,} points!" if winners else "Quiz over.")

    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        changed = False
        for pid, p in room.players.items():          # people who sat down since the last tick
            if p.get("role") == "player" and pid not in s["seats"]:
                self.joined(room, s, pid)
                changed = True
        if s["phase"] == "ready" and now >= s["until"]:
            self._ask_next(room, s, now)
            return True
        if s["phase"] == "wager":
            for pid in s["seats"]:                     # bots bet a sensible share
                if self.is_bot(room, pid) and pid not in s["wagers"] and now >= s["until"] - WAGER_SECONDS + 3:
                    have = max(0, s["scores"].get(pid, 0))
                    s["wagers"][pid] = int(have * random.choice([0.25, 0.5, 0.5, 0.75, 1.0]))
                    changed = True
            waiting = [p for p in self._answering(room, s) if s["scores"].get(p, 0) > 0]
            if now >= s["until"] or (waiting and all(p in s["wagers"] for p in waiting)) or not waiting:
                self._ask_next(room, s, now)
                return True
            return changed
        if s["phase"] == "question":
            changed = self._bots_answer(room, s, now) or changed
            waiting = self._answering(room, s)
            if now >= s["until"] or (waiting and all(p in s["answers"] for p in waiting)):
                self._reveal(room, s, now)
                return True
        if s["phase"] == "reveal" and now >= s["until"]:
            self._ask_next(room, s, now)
            return True
        return changed

    def _bots_answer(self, room, s, now):
        """Bots think for a few seconds, then answer: right about 60% of the time, quicker when they know it."""
        q = s["quiz"][s["index"]]
        plan = s.setdefault("bot_plan", {})
        moved = False
        for pid in s["seats"]:
            if not self.is_bot(room, pid) or pid in s["answers"]:
                continue
            if pid not in plan and q.get("kind") == "number":
                spread = random.choice([0.03, 0.1, 0.2, 0.35, 0.6])
                guess = q["answer"] * (1 + random.uniform(-spread, spread))
                guess = round(guess) if abs(q["answer"]) >= 20 or float(q["answer"]).is_integer() else round(guess, 1)
                plan[pid] = [s["asked"] + random.uniform(4, max(5, self._limit(s) - 2)), guess]
            if pid not in plan:
                knows = random.random() < self.bot_right
                wrong = [i for i in range(len(q["answers"])) if i != q["right"]]
                pick = q["right"] if knows or not wrong else random.choice(wrong)
                think = random.uniform(0.15, 0.5) if knows else random.uniform(0.35, 0.85)
                plan[pid] = [s["asked"] + 1.5 + think * max(1, self._limit(s) - 2), pick]
            at, pick = plan[pid]
            if now >= at:
                s["answers"][pid] = (pick, max(0.0, now - s["asked"]))
                moved = True
        return moved

    # ---- Actions ---------------------------------------------------------------------------
    def play(self, room, s, pid, action, data):
        if action == "wager":
            if pid not in s["seats"]:
                return "Take a seat to play."
            return self._wager(room, s, pid, data)
        if action != "answer":
            return "Unknown action."
        if room.players[pid].get("role") != "player":
            return "Take a seat to answer."
        if pid not in s["seats"]:
            self.joined(room, s, pid)
        if s["phase"] != "question":
            return "Wait for the next question."
        if pid in s["answers"]:
            return "You've already answered this one."
        if s["quiz"][s["index"]].get("kind") == "number":
            try:
                val = float(str(data.get("value", "")).replace(",", "").strip())
            except ValueError:
                return "Type a number."
            if val != val or abs(val) > 1e12:
                return "Type a number."
            s["answers"][pid] = (val, max(0.0, time.time() - s["asked"]))
            return None
        try:
            choice = int(data.get("choice"))
        except (TypeError, ValueError):
            return "Pick an answer."
        if not 0 <= choice < len(s["quiz"][s["index"]]["answers"]):
            return "Pick an answer."
        s["answers"][pid] = (choice, max(0.0, time.time() - s["asked"]))
        return None

    def skip(self, room, s):
        now = time.time()
        if s["phase"] == "wager":
            self._ask_next(room, s, now)
            return None
        if s["phase"] == "question":
            self._reveal(room, s, now)
        else:
            self._ask_next(room, s, now)
        return None

    def skip_label(self, room, s):
        return {"question": "the question", "wager": "the betting"}.get(s.get("phase"), "ahead to the next question")

    # ---- View ------------------------------------------------------------------------------
    def game_view(self, room, s, pid):
        out = {"packs": {k: p["name"] for k, p in load_packs().items()}, **showbook.view("trivia", s)}
        if not s["started"]:
            return out
        now = time.time()
        idx = s["index"]
        q = s["quiz"][idx] if 0 <= idx < len(s["quiz"]) else None
        phase = s["phase"]
        board = []
        for p in s["seats"]:
            ans = s["answers"].get(p)
            board.append({
                "id": p, "name": room.players.get(p, {}).get("name", "?"), "score": s["scores"].get(p, 0),
                "online": bool(room.players.get(p, {}).get("sids")) or self.is_bot(room, p),
                "bot": self.is_bot(room, p),
                "playing": room.players.get(p, {}).get("role") == "player",
                "answered": ans is not None,
                "choice": ans[0] if ans and phase in ("reveal", "done") else None,
                "gained": s["gained"].get(p) if phase in ("reveal", "done") else None,
                "streak": s["streaks"].get(p, 0), "correct": s["correct"].get(p, 0),
            })
        board.sort(key=lambda r: -r["score"])
        mine = s["answers"].get(pid)
        kind = q.get("kind", "choice") if q else None
        shown = q and phase in ("question", "reveal", "done")
        revealed = phase in ("reveal", "done")
        num = kind == "number"
        for r in board:
            r["bonus"] = s["bonus"].get(r["id"]) if revealed else None
            if kind == "final" and revealed:
                r["wager"] = s["wagers"].get(r["id"], 0)
            if num:
                r["choice"] = None
                if revealed and r["id"] in s["answers"]:
                    r["guess"] = s["answers"][r["id"]][0]
        out.update({
            "phase": phase, "index": idx, "total": len(s["quiz"]), "limit": self._limit(s) if q else s["limit"],
            "show": bool(s.get("show")),
            "remaining": max(0.0, round(s["until"] - now, 2)) if phase != "done" else 0,
            "kind": kind,
            "question": ({"q": q["q"], "unit": q.get("unit", "")} if num else {"q": q["q"], "answers": q["answers"]})
                        if shown else None,
            "right": q["right"] if q and revealed and not num else None,
            "answer": q["answer"] if num and revealed else None,
            "myChoice": mine[0] if mine and not num else None, "myGuess": mine[0] if mine and num else None,
            "myGained": s["gained"].get(pid),
            "board": board, "winners": s.get("winners", []),
            "counts": [sum(1 for c, _ in s["answers"].values() if c == i) for i in range(4)]
                      if revealed and not num else None,
        })
        if phase == "wager":
            wq = s.get("wager_q") or {}
            out["wager"] = {"pack": wq.get("pack") or "General knowledge", "have": max(0, s["scores"].get(pid, 0)),
                            "mine": s["wagers"].get(pid), "in": len(s["wagers"]),
                            "of": len([p for p in self._answering(room, s) if s["scores"].get(p, 0) > 0])}
            out["limit"] = WAGER_SECONDS
        if kind == "final":
            out["myWager"] = s["wagers"].get(pid)
        return out
