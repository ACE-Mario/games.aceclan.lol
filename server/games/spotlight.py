"""ACE Spotlight rules for live rooms: a one-at-a-time quiz in the spotlight chair.

Each contestant picks a specialist subject in the lobby. Round 1: one by one they take the chair and answer
as many questions on their subject as they can before the clock runs out. Round 2: general knowledge, lowest
score first. Answers are typed. A contestant can pass (the answer is shown and the next question comes); the
passes count against them only in a tie. When the clock runs out mid-question they may still finish that one
("I've started, so I'll finish"). Everyone else watches the contestant type live, and can play along quietly
on their own screen. The leader can overrule the answer checker (allow a near miss, or take one back).

Questions live in spotlight/subjects/*.txt (one subject per file, see the README there). general.txt is the
general knowledge round and is not a specialist subject. The server reads them; the page never sees answers
before they are given.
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
SUBJECT_DIR = os.path.join(game_dir("spotlight"), "subjects")
GENERAL = "general"

ROUND_INTRO = 5          # the round's title card
WALK = 6                 # "Your name, your specialist subject..." before the clock starts
FINISH = 12              # time to finish the question that was on screen when the clock ran out
TALLY = 8                # the contestant's score after their turn
SHOW_LAST = 4            # how long the last verdict stays up (page side only)
AWAY_WAIT = 20           # a contestant who isn't here when called is skipped after this


# ---- Question bank --------------------------------------------------------------------------
_cache = {"stamp": None, "subjects": {}}


def load_subjects():
    """{id: {"name", "group", "blurb", "questions": [{"q", "a": [answers...]}]}} from spotlight/subjects."""
    try:
        files = sorted(f for f in os.listdir(SUBJECT_DIR) if f.endswith(".txt"))
        stamp = tuple((f, os.path.getmtime(os.path.join(SUBJECT_DIR, f))) for f in files)
    except OSError:
        return {}
    if stamp == _cache["stamp"]:
        return _cache["subjects"]
    subjects = {}
    for f in files:
        sid = f[:-4]
        info = {"name": sid.replace("-", " ").title(), "group": "Other", "blurb": "", "questions": []}
        try:
            with open(os.path.join(SUBJECT_DIR, f), encoding="utf-8") as fh:
                lines = fh.read().splitlines()
        except OSError:
            continue
        for line in lines:
            line = line.strip()
            if not line:
                continue
            if line.startswith("#"):
                m = re.match(r"#\s*(name|group|blurb)\s*:\s*(.+)", line, re.I)
                if m:
                    info[m.group(1).lower()] = m.group(2).strip()
                continue
            parts = [p.strip() for p in line.split("|")]
            if len(parts) >= 2 and parts[0] and parts[1]:
                info["questions"].append({"q": parts[0][:300], "a": [p[:120] for p in parts[1:] if p]})
        if info["questions"]:
            subjects[sid] = info
    _cache["stamp"], _cache["subjects"] = stamp, subjects
    return subjects


# ---- Answer checking ------------------------------------------------------------------------
NUMBERS = {w: str(i) for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
    "seventeen eighteen nineteen twenty".split())}
NUMBERS.update({"thirty": "30", "forty": "40", "fifty": "50", "sixty": "60", "seventy": "70", "eighty": "80",
                "ninety": "90", "hundred": "100", "thousand": "1000", "first": "1st", "second": "2nd",
                "third": "3rd", "fourth": "4th", "fifth": "5th", "sixth": "6th", "seventh": "7th", "eighth": "8th",
                "ninth": "9th", "tenth": "10th"})
FILLER = {"the", "a", "an", "of", "and", "mr", "mrs", "dr", "st", "saint", "mount", "mt", "lake", "river", "sir"}


def norm(text):
    text = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode().lower()
    text = text.replace("&", " and ").replace("'", "").replace("’", "")
    text = re.sub(r"(\d),(\d)", r"\1\2", text)            # 1,440 -> 1440
    text = re.sub(r"[^a-z0-9.]+", " ", text)
    text = re.sub(r"(?<!\d)\.|\.(?!\d)", " ", text)       # keep decimal points only
    words = [NUMBERS.get(w, w) for w in text.split()]
    return " ".join(words)


def core(text):
    """The words that matter: no articles or 'river', 'mount' and the like."""
    words = [w for w in norm(text).split() if w not in FILLER]
    return " ".join(words) or norm(text)


def distance(a, b, cap=3):
    if abs(len(a) - len(b)) > cap:
        return cap + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def allowed_slip(answer):
    """How many typos an answer can take: none for numbers or short words."""
    if re.search(r"\d", answer):
        return 0
    n = len(answer.replace(" ", ""))
    return 0 if n < 5 else 1 if n < 10 else 2 if n < 16 else 3


def is_right(given, answers):
    g = core(given)
    if not g:
        return False
    gs = g.replace(" ", "")
    for ans in answers:
        a = core(ans)
        if not a:
            continue
        a_s = a.replace(" ", "")
        if g == a or gs == a_s:
            return True
        slip = allowed_slip(a)
        if slip and gs[:1] == a_s[:1] and distance(gs, a_s, slip) <= slip:
            return True
        # "Canberra, I think" / "the year 1066": the answer said in full with a couple of extra words.
        gw, aw = g.split(), a.split()
        if len(gw) <= len(aw) + 2 and len(aw) >= 1 and any(gw[i:i + len(aw)] == aw for i in range(len(gw))):
            if not ({"not", "no", "never"} & set(gw)):
                return True
    return False


class Spotlight(SeatedGame):
    id = "spotlight"
    name = "ACE Spotlight"
    min_players = 1
    max_players = 8
    bots = True
    bot_fill = 3
    lobby_text = "Take a seat and pick your specialist subject. The leader starts the show."
    options = {
        "spec": [("90", "90 seconds"), ("60", "60 seconds"), ("120", "2 minutes")],
        "general": [("120", "2 minutes"), ("90", "90 seconds"), ("150", "2½ minutes"), ("0", "No general knowledge round")],
    }

    # ---- State ---------------------------------------------------------------------------
    def new_state(self, options=None, old=None):
        s = super().new_state(options, old)
        s["picks"] = dict((old or {}).get("picks", {}))       # player id -> subject id, kept between games
        s["used"] = dict((old or {}).get("used", {}))         # subject id -> question numbers already asked here
        s["along"] = {}
        return s

    def subject_name(self, sid):
        sub = load_subjects().get(sid)
        return sub["name"] if sub else "General knowledge" if sid == GENERAL else sid

    def _draw(self, s, sid):
        """A question from this subject nobody in this room has had yet (starts over once all have been asked)."""
        sub = load_subjects().get(sid)
        if not sub:
            return None
        used = set(s["used"].get(sid, []))
        free = [i for i in range(len(sub["questions"])) if i not in used]
        if not free:
            used, free = set(), list(range(len(sub["questions"])))
        q = showbook.fresh("spotlight-" + sid, [sub["questions"][j] for j in free],
                           key=lambda q: q["q"].lower(), want=1)[0]
        showbook.mark("spotlight-" + sid, [q["q"].lower()])
        i = sub["questions"].index(q)
        used.add(i)
        s["used"][sid] = sorted(used)
        q = sub["questions"][i]
        return {"q": q["q"], "a": q["a"]}

    # ---- Lobby ---------------------------------------------------------------------------
    def handle(self, room, pid, action, data):
        s = room.state
        if action == "subject":
            if self.in_game(s):
                return "Subjects are locked once the show starts."
            sid = str(data.get("subject", ""))
            if sid == "":
                s["picks"].pop(pid, None)
                return None
            if sid == GENERAL or sid not in load_subjects():
                return "Pick a subject from the list."
            s["picks"][pid] = sid
            return None
        if action == "overrule":
            return self._overrule(room, s, pid, data)
        if action == "along":
            return self._along(room, s, pid, data)
        return super().handle(room, pid, action, data)

    def begin(self, room, s):
        subjects = load_subjects()
        spec = [k for k in subjects if k != GENERAL]
        if not spec:
            return "There are no subjects. Add some to spotlight/subjects."
        if s["options"]["general"] != "0" and GENERAL not in subjects:
            return "The general knowledge questions are missing (spotlight/subjects/general.txt)."
        for pid in s["seats"]:
            if s["picks"].get(pid) not in spec:
                s["picks"][pid] = random.choice(spec)
                self._log(s, f"{room.players[pid]['name']} didn't pick a subject, so got "
                             f"{self.subject_name(s['picks'][pid])} at random.")
        s["seat_subject"] = [s["picks"][pid] for pid in s["seats"]]   # stays with the seat if someone takes it over
        s.update({
            "round": "spec", "order": list(range(len(s["seats"]))), "pos": 0,
            "phase": "intro", "until": time.time() + ROUND_INTRO,
            "turn": None, "q": None, "qn": 0, "last": None, "answers": [], "along": {},
            "scores": [{"spec": 0, "general": 0, "passes": 0, "spec_passes": 0, "asked": 0} for _ in s["seats"]],
        })
        self._log(s, "Round 1: specialist subjects. One at a time in the spotlight chair.", "go")
        return None

    # ---- Flow ----------------------------------------------------------------------------
    def _clock(self, s):
        return int(s["options"]["spec" if s["round"] == "spec" else "general"])

    def _call_next(self, room, s, now):
        """Bring the next contestant to the chair, or move on to the next round / the end."""
        if s["pos"] >= len(s["order"]):
            if s["round"] == "spec" and s["options"]["general"] != "0":
                s["round"] = "general"
                # Lowest score goes first, so the leader sits down last knowing what they need.
                s["order"] = sorted(range(len(s["seats"])),
                                    key=lambda i: (s["scores"][i]["spec"], -s["scores"][i]["passes"], i))
                s["pos"] = 0
                s["phase"], s["until"], s["turn"], s["q"], s["last"] = "intro", now + ROUND_INTRO, None, None, None
                self._log(s, "Round 2: general knowledge. Lowest score goes first.", "go")
                return
            self._end(room, s)
            return
        s["turn"] = s["order"][s["pos"]]
        s["phase"], s["until"], s["q"], s["last"] = "walk", now + WALK, None, None
        s["called"] = now

    def _start_clock(self, s, now):
        s["phase"] = "ask"
        s["clock_end"] = now + self._clock(s)
        s["until"] = s["clock_end"]
        self._next_question(s, now)

    def seat_subject(self, s, seat):
        """The subject of the player in this seat. Someone given the seat mid-game (Give seat, a bot taking over)
        never picked one, so they carry on with the subject the seat started with."""
        pid = s["seats"][seat]
        sid = s["picks"].get(pid)
        if sid not in load_subjects():
            start = s.get("seat_subject") or []
            sid = start[seat] if seat < len(start) else None
        return sid if sid in load_subjects() else GENERAL

    def _next_question(self, s, now):
        sid = self.seat_subject(s, s["turn"]) if s["round"] == "spec" else GENERAL
        s["q"] = self._draw(s, sid)
        s["qn"] += 1
        s["q_at"] = now

    def _record(self, room, s, given, passed, now, timeout=False):
        q = s["q"]
        seat = s["turn"]
        ok = (not passed) and is_right(given, q["a"])
        sc = s["scores"][seat]
        sc["asked"] += 1
        if ok:
            sc[s["round"]] += 1
        if passed and not timeout:                       # running out of time on the last one isn't a pass
            sc["passes"] += 1
            if s["round"] == "spec":
                sc["spec_passes"] += 1
        entry = {"n": len(s["answers"]), "seat": seat, "round": s["round"], "q": q["q"], "a": q["a"][0],
                 "given": "" if passed else given, "ok": ok, "pass": passed, "over": s["phase"] == "finish",
                 "qn": s["qn"], "ruled": None}
        s["answers"].append(entry)
        s["last"] = {**entry, "at": now}

    def _tally(self, room, s, now, skipped=False):
        seat = s["turn"]
        sc = s["scores"][seat]
        name = self.seat_name(room, s, seat)
        s["phase"], s["until"], s["q"] = "tally", now + TALLY, None
        pts = sc[s["round"]]
        mine = [a for a in s["answers"] if a["seat"] == seat and a["round"] == s["round"]]
        passes = sum(1 for a in mine if a["pass"] and not a.get("timeout"))
        if skipped and not mine:
            self._log(s, f"{name} wasn't here, so their turn was skipped.", "bad")
        else:
            total = sc["spec"] + sc["general"]
            what = "on " + self.subject_name(self.seat_subject(s, seat)) if s["round"] == "spec" else "in general knowledge"
            self._log(s, f"{name} scored {pts} {what}, {passes} pass{'es' if passes != 1 else ''}"
                         + (f". {total} in total." if s["round"] == "general" else "."), "good" if pts else "")
            sid = self.seat_subject(s, seat) if s["round"] == "spec" else GENERAL
            if pts > 0 and sid and not self.is_bot(room, s["seats"][seat]):
                key = f"{sid}@{self._clock(s)}"
                if showbook.best_of("spotlight", key, name, pts):
                    self._log(s, f"That's a new ACE Spotlight record for {self.subject_name(sid)}!", "win")

    def _end(self, room, s, quiet=False):
        s["phase"], s["turn"], s["q"] = "done", None, None
        rank = self.ranking(s)
        if not rank:
            self.finish(s, None, "The show is over.")
            return
        best = rank[0]
        key = lambda i: (self.total(s, i), -s["scores"][i]["passes"])
        champs = [i for i in rank if key(i) == key(best)]
        s["winners"] = [s["seats"][i] for i in champs]
        names = " and ".join(self.seat_name(room, s, i) for i in champs)
        pts = self.total(s, best)
        tie = ""
        tied_on_points = [i for i in rank if self.total(s, i) == pts]
        if len(tied_on_points) > len(champs):
            tie = " (fewest passes broke the tie)"
        if len(champs) > 1:
            result = f"{names} are joint champions with {pts} points!"
        elif len(rank) == 1:
            result = f"{names} finished with {pts} point{'s' if pts != 1 else ''}."
        else:
            result = f"{names} is the ACE Spotlight champion with {pts} points{tie}!"
        showbook.save_show("spotlight", room, s, {s["seats"][i]: self.total(s, i) for i in rank},
                           s["winners"] if pts > 0 else [],
                           detail={s["seats"][i]: self.subject_name(self.seat_subject(s, i)) for i in rank})
        if quiet:
            s["over"], s["winner"], s["result"] = True, best, result
        else:
            self.finish(s, best, result)

    def total(self, s, seat):
        sc = s["scores"][seat]
        return sc["spec"] + sc["general"]

    def ranking(self, s):
        return sorted(range(len(s["seats"])), key=lambda i: (-self.total(s, i), s["scores"][i]["passes"], i))

    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        ph = s["phase"]
        if ph == "intro" and now >= s["until"]:
            self._call_next(room, s, now)
            return True
        if ph == "walk" and now >= s["until"]:
            pid = s["seats"][s["turn"]]
            if self.present(room, pid):
                self._start_clock(s, now)
                return True
            if now - s.get("called", now) >= WALK + AWAY_WAIT:
                self._tally(room, s, now, skipped=True)
                return True
            return False
        if ph in ("ask", "finish") and self.is_bot(room, s["seats"][s["turn"]]) and self._bot_turn(room, s, now):
            return True
        if ph == "ask" and now >= s["clock_end"]:
            # The clock's gone: they may finish the question on screen.
            s["phase"], s["until"] = "finish", now + FINISH
            return True
        if ph == "finish" and now >= s["until"]:
            self._record(room, s, "", True, now, timeout=True)
            s["answers"][-1]["timeout"] = True
            self._tally(room, s, now)
            return True
        if ph == "tally" and now >= s["until"]:
            s["pos"] += 1
            self._call_next(room, s, now)
            return True
        return False

    def _bot_turn(self, room, s, now):
        """A bot in the chair: a few seconds per question, right a bit over half the time, otherwise it passes."""
        if s.get("bot_qn") != s["qn"]:
            s["bot_qn"] = s["qn"]
            knows = random.random() < (0.6 if s["round"] == "spec" else 0.5)
            s["bot_at"] = now + (random.uniform(4, 7) if knows else random.uniform(6, 9))
            s["bot_knows"] = knows
            return False
        if now < s.get("bot_at", 0):
            return False
        seat, q = s["turn"], s["q"]
        if s.get("bot_knows") and q:
            self.play(room, s, seat, "answer", {"qn": s["qn"], "text": q["a"][0]})
        else:
            self.play(room, s, seat, "pass", {"qn": s["qn"]})
        return True

    # ---- Moves ---------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        if action not in ("answer", "pass"):
            return "Unknown action."
        if s["phase"] not in ("ask", "finish") or seat != s["turn"]:
            return "It isn't your turn in the chair."
        try:
            if int(data.get("qn", -1)) != s["qn"]:
                return None                                # a stale tap for a question that's gone
        except (TypeError, ValueError):
            return None
        now = time.time()
        given = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:80]
        if action == "answer" and not given:
            return "Type an answer, or pass."
        self._record(room, s, given, action == "pass", now)
        if s["phase"] == "finish" or now >= s["clock_end"]:
            self._tally(room, s, now)
        else:
            self._next_question(s, now)
        return None

    def _along(self, room, s, pid, data):
        """Someone not in the chair answers quietly on their own screen."""
        if not self.in_game(s) or s["phase"] not in ("ask", "finish") or not s.get("q"):
            return "Wait for the next question."
        if s["seats"][s["turn"]] == pid:
            return "You're in the chair. Answer in the big box."
        try:
            qn = int(data.get("qn", -1))
        except (TypeError, ValueError):
            return None
        me = s["along"].setdefault(pid, {"right": 0, "tried": 0, "qn": 0, "last": None})
        if qn != s["qn"] or me["qn"] == qn:
            return None
        given = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:80]
        if not given:
            return None
        ok = is_right(given, s["q"]["a"])
        me["qn"], me["tried"] = qn, me["tried"] + 1
        me["right"] += ok
        me["last"] = {"qn": qn, "ok": ok}
        return None

    def _overrule(self, room, s, pid, data):
        if not room.is_host(pid):
            return "Only the leader can overrule the answer checker."
        if not s.get("started") or not s.get("answers"):
            return "There's nothing to overrule."
        try:
            n = int(data.get("n"))
            entry = s["answers"][n]
        except (TypeError, ValueError, IndexError):
            return "That answer isn't there."
        if entry["pass"]:
            return "A pass can't be overruled."
        sc = s["scores"][entry["seat"]]
        entry["ok"] = not entry["ok"]
        entry["ruled"] = entry["ok"]
        sc[entry["round"]] += 1 if entry["ok"] else -1
        if s.get("last") and s["last"]["n"] == n:
            s["last"].update(ok=entry["ok"], ruled=entry["ruled"])
        who = self.seat_name(room, s, entry["seat"])
        verdict = "allowed" if entry["ok"] else "took back"
        self._log(s, f"[Leader] {room.players[pid]['name']} {verdict} {who}'s answer “{entry['given']}” "
                     f"({entry['a']}).", "admin")
        if s["over"]:
            self._end(room, s, quiet=True)                # the winner may have changed
        return None

    def skip(self, room, s):
        now = time.time()
        ph = s["phase"]
        if ph in ("walk", "ask", "finish"):
            self._tally(room, s, now, skipped=ph == "walk")
        elif ph == "tally":
            s["pos"] += 1
            self._call_next(room, s, now)
        elif ph == "intro":
            self._call_next(room, s, now)
        return None

    def skip_label(self, room, s):
        if s.get("phase") in ("walk", "ask", "finish"):
            return f"{self.seat_name(room, s, s['turn'])}'s turn in the chair"
        return "ahead"

    # ---- Live typing ---------------------------------------------------------------------
    def relay(self, room, pid, data):
        s = room.state
        if data.get("type") != "typing" or not self.in_game(s) or s.get("phase") not in ("ask", "finish"):
            return None
        if s["seats"][s["turn"]] != pid:
            return None
        return {"type": "typing", "qn": s["qn"], "text": str(data.get("text", ""))[:80]}

    # ---- View ----------------------------------------------------------------------------
    def game_view(self, room, s, seat):
        subjects = load_subjects()
        out = {
            **showbook.view("spotlight", s),
            "subjects": [{"id": k, "name": v["name"], "group": v["group"], "blurb": v["blurb"], "count": len(v["questions"])}
                         for k, v in subjects.items() if k != GENERAL],
            "picks": {pid: sid for pid, sid in s["picks"].items() if sid in subjects},
        }
        if not s["started"] or s["over"]:
            secs = s["options"]["spec"]
            out["subjectRecords"] = {k.split("@")[0]: v for k, v in showbook.bests("spotlight").items()
                                     if k.endswith("@" + secs)}
        if not s["started"]:
            return out
        now = time.time()
        ph = s["phase"]
        board = []
        for i, pid in enumerate(s["seats"]):
            sc = s["scores"][i]
            board.append({"seat": i, "id": pid, "name": room.players.get(pid, {}).get("name", "?"),
                          "subject": self.subject_name(self.seat_subject(s, i)),
                          "spec": sc["spec"], "general": sc["general"], "total": sc["spec"] + sc["general"],
                          "passes": sc["passes"], "asked": sc["asked"],
                          "online": bool(room.players.get(pid, {}).get("sids")) or self.is_bot(room, pid),
                          "bot": self.is_bot(room, pid),
                          "done": {"spec": s["round"] == "general" or ph == "done" or (i in s["order"][:s["pos"]]),
                                   "general": ph == "done" or (s["round"] == "general" and i in s["order"][:s["pos"]])}})
        turn = s.get("turn")
        # Everyone sees every answer once it's given: a game show is watched live.
        answers = [{k: a[k] for k in ("n", "seat", "round", "q", "a", "given", "ok", "pass", "over", "ruled")}
                   | {"timeout": bool(a.get("timeout"))} for a in s["answers"]]
        out.update({
            "round": s["round"], "phase": ph, "turn": turn,
            "remaining": max(0.0, round(s["until"] - now, 2)) if ph != "done" else 0,
            "clock": self._clock(s),
            "clockLeft": max(0.0, round(s["clock_end"] - now, 2)) if ph == "ask" else 0 if ph in ("finish", "tally") else None,
            "qn": s["qn"],
            "question": s["q"]["q"] if s.get("q") and ph in ("ask", "finish") else None,
            "last": ({k: s["last"][k] for k in ("n", "seat", "q", "a", "given", "ok", "pass", "ruled", "qn")}
                     | {"age": round(now - s["last"]["at"], 2)}) if s.get("last") else None,
            "order": s["order"], "pos": s["pos"],
            "board": board, "ranking": self.ranking(s),
            "answers": answers,
            "winners": s.get("winners", []),
            "alongAll": [{"name": room.players.get(p, {}).get("name", "?"), "right": v["right"], "tried": v["tried"]}
                         for p, v in s["along"].items() if v["tried"]],
        })
        return out

    def view(self, room, pid):
        out = super().view(room, pid)
        s = room.state
        out["myPick"] = s["picks"].get(pid)
        out["along"] = s.get("along", {}).get(pid)        # play-along is per person, watchers included
        return out
