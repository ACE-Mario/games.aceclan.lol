"""ACE Long Shot rules for live rooms: a game show where the most obscure right answer wins.

Each question has lots of right answers ("Name a country beginning with B"). Before the show,
100 people were asked it, and every right answer has a score: how many of the 100 gave it.
Everyone types one answer in secret. Then the answers are revealed one by one on the big
column, which drops from 100 to the answer's score. A wrong answer (or none) scores the full
100. A right answer nobody in the survey gave scores 0: a Long Shot. Lowest total wins.

The surveys are our own estimates (there's no real panel), kept in longshot/questions.txt:

    [geo] Geography                       starts a pack
    ? Countries beginning with B | Name any country whose name begins with the letter B.
    Brazil 41                             one right answer per line, score last
    Bosnia and Herzegovina / Bosnia 5     other accepted spellings after " / "

Typed answers are matched leniently: case, accents, punctuation, "the" and small typos are
forgiven (but never a different number, so Toy Story 2 isn't Toy Story 3). If someone gives a
right answer the list is missing, the leader can press Allow it: it then counts as a Long Shot.
"""
import os
import random
import re
import time
import unicodedata

from .base import SeatedGame
from .paths import game_dir
from . import showbook

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
QUESTIONS_TXT = os.path.join(game_dir("longshot"), "questions.txt")
READY_SECONDS = 4
BEST_SECONDS = 9          # the "you could have said" board between questions
MISS = 100                # score for a wrong answer or no answer
MAX_ANSWER = 60
JACKPOT_BASE = 2500       # the Jackpot (points, never money) starts here...
JACKPOT_GROW = 1000       # ...and grows this much every show nobody wins it (kept between games, see showbook)
JP_INTRO = 6
JP_PICK = 20
JP_ANSWER = 45
JP_END = 9

_cache = {"mtime": None, "packs": {}}


# ---- Questions ------------------------------------------------------------------------------
def norm(text):
    """Lower case, no accents, no punctuation, '&' as 'and', no leading 'the', single spaces."""
    text = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode()
    text = text.lower().replace("&", " and ").replace("'", "").replace("’", "")
    text = re.sub(r"[^a-z0-9]+", " ", text).strip()
    text = re.sub(r"^(the|a|an) ", "", text)
    return text


def load_packs():
    """Read longshot/questions.txt (cached until the file changes)."""
    try:
        mtime = os.path.getmtime(QUESTIONS_TXT)
    except OSError:
        return {}
    if _cache["mtime"] == mtime:
        return _cache["packs"]
    packs, pack, q = {}, None, None
    with open(QUESTIONS_TXT, encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            m = re.match(r"^\[(\w+)\]\s*(.+)$", line)
            if m:
                pack = packs.setdefault(m.group(1), {"name": m.group(2).strip(), "questions": []})
                q = None
                continue
            if line.startswith("?") and pack is not None:
                title, _, prompt = line[1:].partition("|")
                q = {"id": f"{len(pack['questions'])}", "title": title.strip(), "prompt": prompt.strip() or title.strip(),
                     "answers": []}
                pack["questions"].append(q)
                continue
            m = re.match(r"^(.+?)\s+(\d{1,3})$", line)
            if m and q is not None:
                names = [n.strip() for n in m.group(1).split(" / ") if n.strip()]
                q["answers"].append({"show": names[0], "keys": [norm(n) for n in names], "score": min(100, int(m.group(2)))})
    for key, p in packs.items():
        p["questions"] = [q for q in p["questions"] if len(q["answers"]) >= 4]
        for q in p["questions"]:
            q["id"] = f"{key}:{q['title']}"
    packs = {k: p for k, p in packs.items() if p["questions"]}
    _cache.update(mtime=mtime, packs=packs)
    return packs


def _dist(a, b, cap):
    """Edit distance (with swapped neighbours counting as one), giving up past `cap`."""
    if abs(len(a) - len(b)) > cap:
        return cap + 1
    prev2, prev = None, list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i] + [0] * len(b)
        for j, cb in enumerate(b, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb))
            if i > 1 and j > 1 and ca == b[j - 2] and a[i - 2] == cb:
                cur[j] = min(cur[j], prev2[j - 2] + 1)
        if min(cur) > cap:
            return cap + 1
        prev2, prev = prev, cur
    return prev[-1]


def match(question, text):
    """The index of the right answer `text` means, or None."""
    t = norm(text)
    if not t:
        return None
    flat = t.replace(" ", "")
    digits = re.sub(r"\D", "", t)
    best, best_d = None, 99
    for i, a in enumerate(question["answers"]):
        for k in a["keys"]:
            if t == k or flat == k.replace(" ", ""):
                return i
            if re.sub(r"\D", "", k) != digits:
                continue
            kf = k.replace(" ", "")
            n = min(len(flat), len(kf))
            cap = 0 if n <= 4 else 1 if n <= 7 else 2
            if not cap:
                continue
            d = _dist(flat, kf, cap)
            if d <= cap and d < best_d:
                best, best_d = i, d
    return best


# ---- The game -------------------------------------------------------------------------------
class LongShot(SeatedGame):
    id = "longshot"
    name = "ACE Long Shot"
    min_players = 1
    max_players = 30
    late_join = True
    bots = True
    bot_fill = 3
    multi = ("pack",)
    lobby_text = "Take a seat to play. The leader picks the categories and starts the show."

    @property
    def options(self):
        packs = load_packs()
        choices = [(k, f"{p['name']} ({len(p['questions'])})") for k, p in packs.items()]
        return {
            "pack": choices or [("none", "No questions found")],
            "count": [("8", "8 questions"), ("5", "5 questions"), ("10", "10 questions"), ("12", "12 questions"),
                      ("15", "15 questions")],
            "time": [("30", "30 seconds to answer"), ("20", "20 seconds"), ("45", "45 seconds"), ("60", "60 seconds")],
            "jackpot": [("on", "Jackpot round for the winner"), ("off", "No Jackpot round")],
        }

    def new_state(self, options=None, old=None):
        s = super().new_state(options, old)
        s["used"] = list((old or {}).get("used", []))[-300:]     # questions this room has had lately
        return s

    # ---- Flow ---------------------------------------------------------------------------
    def begin(self, room, s):
        packs = load_packs()
        pick = [k for k in s["options"]["pack"].split(",") if k in packs]
        pool = [q for k in pick for q in packs[k]["questions"]]
        if not pool:
            return "There are no questions in those categories. Add some to longshot/questions.txt."
        count = min(int(s["options"]["count"]), len(pool))
        # Questions this show hasn't asked lately first (remembered between games and restarts).
        quiz = showbook.fresh("longshot", pool, key=lambda q: q["title"].lower(), want=count)
        showbook.mark("longshot", [q["title"].lower() for q in quiz])
        names = {k: packs[k]["name"] for k in pick}
        s.update({
            "quiz": [{**q, "pack": next(names[k] for k in pick if q in packs[k]["questions"])} for q in quiz],
            "index": -1, "phase": "ready", "until": time.time() + READY_SECONDS,
            "limit": int(s["options"]["time"]),
            "totals": {pid: 0 for pid in s["seats"]}, "longshots": {}, "history": [],
            "answers": {}, "groups": [], "step": -1, "step_at": 0,
        })
        self._log(s, f"The show starts: {count} questions. Lowest score wins!", "go")
        return None

    def joined(self, room, s, pid):
        if not self.in_game(s) or pid in s["seats"]:
            return
        s["seats"].append(pid)
        # Arriving late with 0 would put you in the lead, so you start level with whoever's last.
        worst = max((s["totals"].get(p, 0) for p in s["seats"] if p != pid), default=0)
        s["totals"][pid] = worst if s["history"] or s["phase"] in ("reveal", "best") else 0
        self._log(s, f"{room.players[pid]['name']} joined the show on {s['totals'][pid]} points.")

    def _answering(self, room, s):
        return [pid for pid in s["seats"]
                if room.players.get(pid, {}).get("role") == "player" and self.present(room, pid)]

    def _ask_next(self, room, s, now):
        s["index"] += 1
        if s["index"] >= len(s["quiz"]):
            self._end(room, s)
            return
        s.update(phase="question", asked=now, until=now + s["limit"], answers={}, groups=[], step=-1, bot_plan={})

    @staticmethod
    def step_seconds(g):
        if g["kind"] == "blank":
            return 2.4
        if g["kind"] == "wrong":
            return 3.6
        fall = 0.8 + (MISS - g["score"]) * 0.022            # the column drops at a steady speed
        return fall + (3.6 if g["score"] == 0 else 2.2)

    def _reveal(self, room, s, now):
        """Mark every answer and line them up for the column: misses first, then right answers
        from most to least popular, so the best is saved for last."""
        q = s["quiz"][s["index"]]
        groups = {}
        for pid in s["seats"]:
            if room.players.get(pid, {}).get("role") != "player" and pid not in s["answers"]:
                continue                               # sat out this one
            text = s["answers"].get(pid, {}).get("text", "")
            i = match(q, text) if text else None
            if not text:
                key, g = "blank", {"kind": "blank", "show": "No answer", "score": MISS}
            elif i is None:
                key, g = "x:" + norm(text), {"kind": "wrong", "show": text, "score": MISS}
            else:
                a = q["answers"][i]
                key, g = f"a{i}", {"kind": "right", "show": a["show"], "score": a["score"]}
            groups.setdefault(key, {**g, "pids": [], "typed": []})
            groups[key]["pids"].append(pid)
            if text and text not in groups[key]["typed"]:
                groups[key]["typed"].append(text)
        order = {"blank": 0, "wrong": 1, "right": 2}
        s["groups"] = sorted(groups.values(), key=lambda g: (order[g["kind"]], -g["score"], g["show"].lower()))
        s["round"] = {}
        for g in s["groups"]:
            for pid in g["pids"]:
                s["round"][pid] = g["score"]
                s["totals"][pid] = s["totals"].get(pid, 0) + g["score"]
                if g["kind"] == "right" and g["score"] == 0:
                    s["longshots"][pid] = s["longshots"].get(pid, 0) + 1
        s["phase"] = "reveal"
        s["step"] = 0 if s["groups"] else -1
        s["step_at"] = now
        if not s["groups"]:
            self._best(room, s, now)

    def _best(self, room, s, now):
        """Between questions: the round's result and the rare answers people could have given."""
        q = s["quiz"][s["index"]]
        s["phase"] = "best"
        s["until"] = now + BEST_SECONDS
        given = {g["show"] for g in s["groups"] if g["kind"] == "right"}
        low = sorted((a for a in q["answers"] if a["show"] not in given), key=lambda a: (a["score"], random.random()))
        s["best"] = [{"show": a["show"], "score": a["score"]} for a in low[:6]]
        s["best"].sort(key=lambda a: (a["score"], a["show"]))
        right = [g for g in s["groups"] if g["kind"] == "right"]
        top = min(right, key=lambda g: g["score"]) if right else None
        if top:
            who = " and ".join(room.players.get(p, {}).get("name", "?") for p in top["pids"])
            what = "a Long Shot!" if top["score"] == 0 else f"{top['score']} points"
            self._log(s, f"Q{s['index'] + 1}: best answer {top['show']} by {who}, {what}", "good")
        else:
            self._log(s, f"Q{s['index'] + 1}: nobody found a right answer.", "bad")
        s["history"].append({"title": q["title"], "best": top["show"] if top else None})

    def _end(self, room, s):
        s["phase"] = "done"
        ranked = sorted(s["seats"], key=lambda p: (s["totals"].get(p, 0), -s["longshots"].get(p, 0)))
        if not ranked:
            self.finish(s, None, "The show is over.")
            return
        key = lambda p: (s["totals"].get(p, 0), -s["longshots"].get(p, 0))
        winners = [p for p in ranked if key(p) == key(ranked[0])]
        names = " and ".join(room.players.get(p, {}).get("name", "?") for p in winners)
        s["winners"] = winners
        pts = s["totals"].get(winners[0], 0)
        n = max(1, len(s["quiz"]))
        s["main_result"] = f"{names} {'win' if len(winners) > 1 else 'wins'} with just {pts} points!"
        showbook.save_show("longshot", room, s, {p: round(s["totals"].get(p, 0) / n, 1) for p in s["seats"]},
                           winners, label="average per question", low=True,
                           detail={p: f"{s['totals'].get(p, 0)} over {n} questions" for p in s["seats"]})
        # The best-placed person (never a bot) goes for the Jackpot.
        chaser = next((p for p in ranked if not self.is_bot(room, p) and self.present(room, p)), None)
        if s["options"].get("jackpot", "on") == "on" and chaser and self._jp_start(room, s, chaser):
            return
        self.finish(s, winners[0], s["main_result"])

    # ---- The Jackpot ----------------------------------------------------------------------
    def _jp_start(self, room, s, pid):
        packs = load_packs()
        pick = [k for k in s["options"]["pack"].split(",") if k in packs] or list(packs)
        asked = {q["id"] for q in s["quiz"]}
        pool = [dict(q, pack=packs[k]["name"]) for k in pick for q in packs[k]["questions"] if q["id"] not in asked]
        if len(pool) < 3:
            pool = [dict(q, pack=p["name"]) for p in packs.values() for q in p["questions"] if q["id"] not in asked]
        # Questions with plenty of rare answers make a fair Jackpot.
        pool = [q for q in pool if sum(1 for a in q["answers"] if a["score"] <= 3) >= 3] or pool
        cats = showbook.fresh("longshot", pool, key=lambda q: q["title"].lower(), want=3)
        if len(cats) < 3:
            return False
        value = showbook.jackpot("longshot", JACKPOT_BASE)
        s["jp"] = {"pid": pid, "cats": cats, "pick": None, "answers": None, "value": value, "won": None,
                   "next": None, "typing": ""}
        s.update(phase="jp_intro", until=time.time() + JP_INTRO, groups=[], step=-1)
        name = room.players.get(pid, {}).get("name", "?")
        self._log(s, f"{s['main_result']} {name} goes for the Jackpot: {value:,} points!", "go")
        return True

    def _jp_q(self, s):
        jp = s.get("jp")
        return jp["cats"][jp["pick"]] if jp and jp["pick"] is not None else None

    def _jp_reveal(self, room, s, now):
        jp, q = s["jp"], self._jp_q(s)
        texts = [t for t in (jp["answers"] or []) if norm(t)]
        groups, seen = [], set()
        for text in texts:
            i = match(q, text)
            key = f"a{i}" if i is not None else "x:" + norm(text)
            if key in seen:
                continue
            seen.add(key)
            if i is None:
                groups.append({"kind": "wrong", "show": text, "score": MISS, "pids": [jp["pid"]], "typed": [text]})
            else:
                a = q["answers"][i]
                groups.append({"kind": "right", "show": a["show"], "score": a["score"], "pids": [jp["pid"]], "typed": [text]})
        if not groups:
            groups = [{"kind": "blank", "show": "No answer", "score": MISS, "pids": [jp["pid"]], "typed": []}]
        order = {"blank": 0, "wrong": 1, "right": 2}
        s["groups"] = sorted(groups, key=lambda g: (order[g["kind"]], -g["score"], g["show"].lower()))
        s.update(phase="jp_reveal", step=0, step_at=now, until=None)

    def _jp_end(self, room, s, now):
        jp = s["jp"]
        name = room.players.get(jp["pid"], {}).get("name", "?")
        won = any(g["kind"] == "right" and g["score"] == 0 for g in s["groups"])
        jp["won"] = won
        if won:
            jp["next"] = showbook.jackpot_result("longshot", JACKPOT_BASE, JACKPOT_GROW, name, jp["value"])
            self._log(s, f"{name} found a Long Shot and wins the Jackpot: {jp['value']:,} points!", "win")
        else:
            jp["next"] = showbook.jackpot_result("longshot", JACKPOT_BASE, JACKPOT_GROW)
            self._log(s, f"No Long Shot this time. The Jackpot rolls over to {jp['next']:,}.", "bad")
        s.update(phase="jp_end", until=now + JP_END)

    def _jp_finish(self, room, s):
        jp = s["jp"]
        name = room.players.get(jp["pid"], {}).get("name", "?")
        extra = f" {name} won the {jp['value']:,} point Jackpot!" if jp["won"] else ""
        self.finish(s, s["winners"][0] if s.get("winners") else None, s["main_result"] + extra)

    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        changed = False
        for pid, p in room.players.items():
            if p.get("role") == "player" and pid not in s["seats"]:
                self.joined(room, s, pid)
                changed = True
        ph = s["phase"]
        if ph == "ready" and now >= s["until"]:
            self._ask_next(room, s, now)
            return True
        if ph == "question":
            changed = self._bots_answer(room, s, now) or changed
            waiting = self._answering(room, s)
            if now >= s["until"] or (waiting and all(p in s["answers"] for p in waiting)):
                self._reveal(room, s, now)
                return True
        if ph in ("reveal", "jp_reveal"):
            g = s["groups"][s["step"]]
            if now >= s["step_at"] + self.step_seconds(g):
                if s["step"] + 1 < len(s["groups"]):
                    s["step"] += 1
                    s["step_at"] = now
                elif ph == "jp_reveal":
                    self._jp_end(room, s, now)
                else:
                    self._best(room, s, now)
                return True
        if ph == "jp_intro" and now >= s["until"]:
            s.update(phase="jp_pick", until=now + JP_PICK)
            return True
        if ph == "jp_pick" and now >= s["until"]:
            s["jp"]["pick"] = random.randrange(3)
            s.update(phase="jp_answer", until=now + JP_ANSWER)
            showbook.mark("longshot", [self._jp_q(s)["title"].lower()])
            return True
        if ph == "jp_answer" and now >= s["until"]:
            if s["jp"]["answers"] is None and s["jp"].get("typing"):
                s["jp"]["answers"] = [x for x in s["jp"]["typing"] if x][:3]
            self._jp_reveal(room, s, now)
            return True
        if ph == "jp_end" and now >= s["until"]:
            self._jp_finish(room, s)
            return True
        if ph == "best" and now >= s["until"]:
            self._ask_next(room, s, now)
            return True
        return changed

    def _bots_answer(self, room, s, now):
        """Bots answer like a person from the survey would: mostly popular answers, sometimes a rare one,
        now and then a miss."""
        q = s["quiz"][s["index"]]
        plan = s.setdefault("bot_plan", {})
        moved = False
        for pid in s["seats"]:
            if not self.is_bot(room, pid) or pid in s["answers"]:
                continue
            if pid not in plan:
                r = random.random()
                rare = [a for a in q["answers"] if a["score"] <= 5]
                others = [a["show"] for o in s["quiz"] if o is not q for a in o.get("answers", [])
                          if match(q, a["show"]) is None] if r < 0.1 else []
                if r < 0.1 and others:                  # a miss: a real answer to a different question
                    text = random.choice(others)
                elif r < 0.1:
                    text = "Pass"
                elif r < 0.3 and rare:
                    text = random.choice(rare)["show"]
                else:
                    text = random.choices(q["answers"], weights=[a["score"] + 4 for a in q["answers"]])[0]["show"]
                plan[pid] = [s["asked"] + random.uniform(3, max(4, s["limit"] * 0.7)), text]
            at, text = plan[pid]
            if now >= at:
                s["answers"][pid] = {"text": text, "at": now}
                moved = True
        return moved

    # ---- Actions --------------------------------------------------------------------------
    def play(self, room, s, pid, action, data):
        if action == "answer":
            return self._answer(room, s, pid, data)
        if action == "allow":
            return self._allow(room, s, pid, data)
        if action in ("jp_pick", "jp_answer", "jp_typing"):
            return self._jp_action(room, s, pid, action, data)
        return "Unknown action."

    def _jp_action(self, room, s, pid, action, data):
        jp = s.get("jp")
        if not jp or pid != jp["pid"]:
            return "Only the Jackpot player can do that."
        now = time.time()
        if action == "jp_pick":
            if s["phase"] != "jp_pick":
                return "It's not time to pick."
            try:
                i = int(data.get("i"))
            except (TypeError, ValueError):
                return "Pick a category."
            if not 0 <= i < 3:
                return "Pick a category."
            jp["pick"] = i
            s.update(phase="jp_answer", until=now + JP_ANSWER)
            showbook.mark("longshot", [self._jp_q(s)["title"].lower()])
            return None
        if s["phase"] != "jp_answer":
            return "It's not time to answer."
        raw = data.get("texts") if isinstance(data.get("texts"), list) else []
        if not raw and isinstance(data.get("text"), str):     # Roblox / Minecraft menus: one line, commas between
            raw = re.split(r"[,;]", data["text"])[:3]
        texts = [re.sub(r"\s+", " ", str(x or "")).strip()[:MAX_ANSWER] for x in raw[:3]]
        if action == "jp_typing":                     # saved as they type, so time running out keeps them
            jp["typing"] = texts
            return None
        if not any(norm(x) for x in texts):
            return "Type at least one answer."
        jp["answers"] = texts
        self._jp_reveal(room, s, now)
        return None

    def _answer(self, room, s, pid, data):
        if room.players[pid].get("role") != "player":
            return "Take a seat to answer."
        if pid not in s["seats"]:
            self.joined(room, s, pid)
        if s["phase"] != "question":
            return "Wait for the next question."
        if pid in s["answers"]:
            return "You've already locked in an answer."
        text = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:MAX_ANSWER]
        if not norm(text):
            return "Type an answer first."
        s["answers"][pid] = {"text": text, "at": time.time()}
        return None

    def _allow(self, room, s, pid, data):
        """The leader counts a wrong-looking answer as right (one the survey list is missing).
        Nobody in the survey gave it, so it scores 0: a Long Shot."""
        if not room.is_host(pid):
            return "Only the leader can allow an answer."
        if s["phase"] in ("jp_reveal", "jp_end"):
            return self._jp_allow(room, s, pid, data)
        if s["phase"] not in ("reveal", "best"):
            return "You can allow an answer while it's on screen."
        try:
            gi = int(data.get("group"))
        except (TypeError, ValueError):
            return "Pick the answer to allow."
        if not 0 <= gi < len(s["groups"]) or (s["phase"] == "reveal" and gi > s["step"]):
            return "Pick the answer to allow."
        g = s["groups"][gi]
        if g["kind"] != "wrong":
            return "Only a wrong answer can be allowed."
        g.update(kind="right", score=0, allowed=True)
        for p in g["pids"]:
            s["totals"][p] = s["totals"].get(p, 0) - MISS
            s["round"][p] = 0
            s["longshots"][p] = s["longshots"].get(p, 0) + 1
        names = " and ".join(room.players.get(p, {}).get("name", "?") for p in g["pids"])
        self._log(s, f"{room.players[pid]['name']} allowed \"{g['show']}\" for {names}: a Long Shot!", "good")
        return None

    def _jp_allow(self, room, s, pid, data):
        try:
            gi = int(data.get("group"))
        except (TypeError, ValueError):
            return "Pick the answer to allow."
        if not 0 <= gi < len(s["groups"]) or (s["phase"] == "jp_reveal" and gi > s["step"]):
            return "Pick the answer to allow."
        g = s["groups"][gi]
        if g["kind"] != "wrong":
            return "Only a wrong answer can be allowed."
        g.update(kind="right", score=0, allowed=True)
        self._log(s, f"{room.players[pid]['name']} allowed \"{g['show']}\": a Long Shot!", "good")
        jp = s["jp"]
        if s["phase"] == "jp_end" and not jp["won"]:          # already rolled over: put it right
            name = room.players.get(jp["pid"], {}).get("name", "?")
            jp["won"] = True
            jp["next"] = showbook.jackpot_result("longshot", JACKPOT_BASE, 0, name, jp["value"])
            self._log(s, f"{name} wins the Jackpot after all: {jp['value']:,} points!", "win")
            s["until"] = time.time() + JP_END
        return None

    def skip(self, room, s):
        now = time.time()
        if s["phase"] == "jp_intro":
            s.update(phase="jp_pick", until=now + JP_PICK)
            return None
        if s["phase"] in ("jp_pick", "jp_answer"):
            s["until"] = now
            return None
        if s["phase"] == "jp_reveal":
            s["step"] = len(s["groups"]) - 1
            self._jp_end(room, s, now)
            return None
        if s["phase"] == "jp_end":
            self._jp_finish(room, s)
            return None
        if s["phase"] == "question":
            self._reveal(room, s, now)
        elif s["phase"] == "reveal":
            s["step"] = len(s["groups"]) - 1
            self._best(room, s, now)
        else:
            self._ask_next(room, s, now)
        return None

    def skip_label(self, room, s):
        return {"question": "the question", "reveal": "the reveal", "jp_reveal": "the Jackpot reveal",
                "jp_pick": "the Jackpot pick", "jp_answer": "the Jackpot answers", "jp_intro": "the Jackpot intro",
                "jp_end": "to the end of the show"}.get(s.get("phase"), "ahead to the next question")

    # ---- View ------------------------------------------------------------------------------
    def game_view(self, room, s, pid):
        out = {"packs": {k: p["name"] for k, p in load_packs().items()}, **showbook.view("longshot", s)}
        if not s["started"]:
            out["jackpotNow"] = showbook.jackpot("longshot", JACKPOT_BASE)
            return out
        now = time.time()
        idx, ph = s["index"], s["phase"]
        jp_on = ph.startswith("jp_") or (ph == "done" and s.get("jp"))
        q = (self._jp_q(s) if jp_on else s["quiz"][idx] if 0 <= idx < len(s["quiz"]) else None)
        shown = (s["step"] + 1 if ph in ("reveal", "jp_reveal") else
                 len(s["groups"]) if ph in ("best", "done", "jp_end") else 0)
        groups = []
        for i, g in enumerate(s["groups"][:shown]):
            groups.append({"i": i, "kind": g["kind"], "show": g["show"], "score": g["score"], "pids": g["pids"],
                           "typed": g["typed"][:3], "allowed": bool(g.get("allowed"))})
        # Totals on the desks only take in this round's scores once each answer is on the column.
        pending = {}
        if ph == "reveal":
            for g in s["groups"][shown:]:
                for p in g["pids"]:
                    pending[p] = g["score"]
        cur = s["groups"][s["step"]] if ph in ("reveal", "jp_reveal") and s["step"] >= 0 else None
        board = []
        for p in s["seats"]:
            pl = room.players.get(p, {})
            board.append({
                "id": p, "name": pl.get("name", "?"), "total": s["totals"].get(p, 0) - pending.get(p, 0),
                "online": bool(pl.get("sids")) or bool(pl.get("bot")), "bot": bool(pl.get("bot")),
                "playing": pl.get("role") == "player",
                "locked": p in s["answers"], "longshots": s["longshots"].get(p, 0),
                "round": s.get("round", {}).get(p) if ph in ("best", "done") or (ph == "reveal" and p not in pending) else None,
            })
        board.sort(key=lambda r: (r["total"], -r["longshots"]))
        mine = s["answers"].get(pid)
        out.update({
            "phase": ph, "index": idx, "total": len(s["quiz"]), "limit": s["limit"],
            "remaining": max(0.0, round(s["until"] - now, 2)) if ph in ("ready", "question", "best", "jp_intro", "jp_pick", "jp_answer", "jp_end") else 0,
            "question": {"title": q["title"], "prompt": q["prompt"], "pack": q["pack"], "size": len(q["answers"])} if q and ph != "ready" else None,
            "myAnswer": mine["text"] if mine else None,
            "groups": groups,
            "step": s["step"] if ph in ("reveal", "jp_reveal") else None,
            "stepElapsed": round(now - s["step_at"], 2) if cur else None,
            "stepSeconds": self.step_seconds(cur) if cur else None,
            "best": s.get("best", []) if ph in ("best", "done") else [],
            "board": board, "winners": s.get("winners", []),
            "history": s["history"] if ph == "done" else [],
            "jackpotNow": showbook.jackpot("longshot", JACKPOT_BASE) if ph == "done" else None,
        })
        jp = s.get("jp")
        if jp:
            mine = jp["pid"] == pid
            out["jp"] = {
                "pid": jp["pid"], "name": room.players.get(jp["pid"], {}).get("name", "?"), "value": jp["value"],
                "cats": [{"title": c["title"], "prompt": c["prompt"], "pack": c["pack"]} for c in jp["cats"]],
                "pick": jp["pick"], "locked": jp["answers"] is not None, "won": jp["won"], "next": jp["next"],
                "mine": mine,
                # Everyone sees what the Jackpot player is typing (it's a show!), once they've picked.
                "typing": jp.get("typing") if ph == "jp_answer" and jp["answers"] is None else None,
            }
        return out
