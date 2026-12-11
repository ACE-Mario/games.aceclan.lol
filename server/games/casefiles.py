"""ACE Case Files: a co-op detective game. The whole room works one case together.

Every player is dealt different evidence (witness statements, camera stills, receipts, texts, logs) that only
they can see. They talk it through on the call, pin the cards that matter to the shared board (the board only
has so much room), cross suspects off the shared notebook, and can open sealed leads at a cost. When everyone
has locked in the same accusation (who, how and why), the server reveals the answer one part at a time and
scores it: 50 for who, 25 each for how and why, minus 10 for each lead opened.

Cases are in case/cases.json (check them with case/tools/check_cases.py). Nothing a player shouldn't see
leaves the server: other players' cards, which cards are key, sealed leads and the answer stay here until the
reveal. Best scores are saved to server/saved/case.json (env ACE_CASE_SAVE).
"""
import json
import os
import random
import threading
import time

from .base import SeatedGame
from .paths import game_dir

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CASES = os.path.join(game_dir("case"), "cases.json")
SAVE = os.environ.get("ACE_CASE_SAVE") or os.path.join(SITE, "server", "saved", "case.json")
PARTS = ("who", "how", "why")
POINTS = {"who": 50, "how": 25, "why": 25}
LEAD_COST = 10
REVEAL_GAP = 3.2              # seconds between each part of the reveal
BOARD = {"normal": 0.4, "tight": 0.25, "open": 1.0}

_lock = threading.Lock()
_cache = {"mtime": None, "cases": []}


def cases():
    try:
        mtime = os.path.getmtime(CASES)
    except OSError:
        return []
    if _cache["mtime"] != mtime:
        try:
            with open(CASES, encoding="utf-8") as f:
                _cache["cases"] = sorted(json.load(f)["cases"], key=lambda c: c.get("no", 0))
            _cache["mtime"] = mtime
        except (OSError, ValueError, KeyError):
            return _cache["cases"]
    return _cache["cases"]


def find(case_id):
    return next((c for c in cases() if c["id"] == case_id), None)


def load_save():
    try:
        with open(SAVE, encoding="utf-8") as f:
            data = json.load(f)
        return {"solved": data.get("solved", {})}
    except (OSError, ValueError):
        return {"solved": {}}


def write_save(data):
    with _lock:
        try:
            os.makedirs(os.path.dirname(SAVE), exist_ok=True)
            tmp = SAVE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f)
            os.replace(tmp, SAVE)
        except OSError as e:
            print(time.strftime("%H:%M:%S"), f"case files score not saved: {e!r}", flush=True)


def stars_for(score):
    return 3 if score >= 100 else 2 if score >= 75 else 1 if score >= 50 else 0


def clock(secs):
    secs = int(secs)
    h, m, s = secs // 3600, secs // 60 % 60, secs % 60
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def public_card(card):
    """A card as players see it: never whether it's a key card."""
    return {k: v for k, v in card.items() if k != "key"}


class CaseFiles(SeatedGame):
    id = "case"
    name = "ACE Case Files"
    min_players = 1
    max_players = 8
    lobby_text = "Take a seat. The leader picks a case from the shelf."

    @property
    def options(self):
        pick = [("next", "Next case we haven't solved")]
        for c in cases():
            pick.append((c["id"], f"No. {c['no']}: {c['title']}"))
        return {
            "case": pick,
            "board": [("normal", "Normal board"), ("tight", "Tight board (harder)"), ("open", "Open board (every card fits)")],
        }

    # ---- Starting a case -------------------------------------------------------------------
    def begin(self, room, s):
        all_c = cases()
        if not all_c:
            return "No cases found. Check case/cases.json."
        pick = s["options"]["case"]
        if pick == "next":
            solved = load_save()["solved"]
            case = next((c for c in all_c if c["id"] not in solved), None) or all_c[0]
        else:
            case = find(pick)
            if not case:
                return "That case isn't on the shelf."
        seats = len(s["seats"])
        private = [c for c in case["cards"] if not c.get("public")]
        keys = [c["id"] for c in private if c.get("key")]
        rest = [c["id"] for c in private if not c.get("key")]
        random.shuffle(keys)
        random.shuffle(rest)
        hands = [[] for _ in range(seats)]
        for i, cid in enumerate(keys + rest):            # key cards first, so they spread round the table
            hands[i % seats].append(cid)
        for h in hands:
            random.shuffle(h)
        limit = len(private) if s["options"]["board"] == "open" else max(3, round(len(private) * BOARD[s["options"]["board"]]))
        if seats == 1:
            limit = len(private)
        s.update({
            "phase": "investigating", "case": case["id"], "hands": hands, "limit": limit,
            "pinned": [], "opened": [], "picks": {p: None for p in PARTS}, "pick_by": {},
            "crossed": {p: [] for p in PARTS}, "ready": [], "t0": time.time(), "secs": None,
            "step": 0, "step_at": 0, "score": None, "names": {},
        })
        for i, pid in enumerate(s["seats"]):
            s["names"][str(i)] = room.players.get(pid, {}).get("name", "Someone")
        each = f"{len(private) // seats}" + ("+" if len(private) % seats else "")
        self._log(s, f"Case No. {case['no']}: {case['title']}. {each} pieces of evidence each. "
                     f"The board has room for {limit}.", "go")
        return None

    # ---- Helpers ---------------------------------------------------------------------------
    def _case(self, s):
        return find(s.get("case") or "")

    def _card(self, case, cid):
        for c in case["cards"]:
            if c["id"] == cid:
                return c
        for lead in case.get("leads", []):
            if lead["card"]["id"] == cid:
                return lead["card"]
        return None

    def _elapsed(self, s):
        if s.get("secs") is not None:
            return s["secs"]
        return time.time() - s.get("t0", time.time())

    def _name(self, room, s, seat):
        return self.seat_name(room, s, seat) if seat is not None else "Someone"

    def _unready(self, s):
        s["ready"] = []

    def _all_ready(self, room, s):
        need = [i for i, pid in enumerate(s["seats"]) if self.present(room, pid)]
        return bool(s["ready"]) and all(i in s["ready"] for i in need)

    # ---- Moves -----------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        if s.get("phase") != "investigating":
            return "The accusation is in. Wait for the reveal."
        case = self._case(s)
        if not case:
            return "This case has gone missing from the shelf."
        name = self.seat_name(room, s, seat)

        if action == "pin":
            cid = str(data.get("card", ""))
            if cid not in s["hands"][seat]:
                return "That card isn't in your hand."
            if any(p["id"] == cid for p in s["pinned"]):
                return None
            if len(s["pinned"]) >= s["limit"]:
                return f"The board is full ({s['limit']} cards). Unpin one of yours to make room."
            s["pinned"].append({"id": cid, "seat": seat})
            self._log(s, f"{name} pinned \"{self._card(case, cid)['title']}\" to the board.", "good")
            return None

        if action == "unpin":
            cid = str(data.get("card", ""))
            hit = next((p for p in s["pinned"] if p["id"] == cid), None)
            if not hit:
                return None
            if hit["seat"] != seat:
                return "Only the person who pinned a card can take it down."
            s["pinned"].remove(hit)
            self._log(s, f"{name} took \"{self._card(case, cid)['title']}\" off the board.")
            return None

        if action == "lead":
            lid = str(data.get("lead", ""))
            lead = next((l for l in case.get("leads", []) if l["id"] == lid), None)
            if not lead:
                return "There's no such lead."
            if any(o["id"] == lid for o in s["opened"]):
                return None
            s["opened"].append({"id": lid, "seat": seat})
            self._log(s, f"{name} followed a lead: {lead['title']} (-{LEAD_COST} points).", "admin")
            return None

        if action == "pick":
            part = data.get("part")
            if part not in PARTS:
                return "Pick who, how or why."
            value = data.get("value")
            choices = case["suspects"] if part == "who" else case[part]
            if value is not None and value not in {c["id"] for c in choices}:
                return "That isn't one of the choices."
            if s["picks"][part] == value:
                return None
            s["picks"][part] = value
            s["pick_by"][part] = seat
            if value in s["crossed"][part]:
                s["crossed"][part].remove(value)
            if s["ready"]:
                self._unready(s)
            return None

        if action == "cross":
            part = data.get("part")
            if part not in PARTS:
                return "Cross off a who, how or why."
            value = data.get("value")
            choices = case["suspects"] if part == "who" else case[part]
            if value not in {c["id"] for c in choices}:
                return "That isn't one of the choices."
            crossed = s["crossed"][part]
            if value in crossed:
                crossed.remove(value)
            else:
                crossed.append(value)
                if s["picks"][part] == value:
                    s["picks"][part] = None
                    if s["ready"]:
                        self._unready(s)
            return None

        if action == "ready":
            on = bool(data.get("on"))
            if on:
                if any(s["picks"][p] is None for p in PARTS):
                    return "Pick a who, a how and a why first."
                if seat not in s["ready"]:
                    s["ready"].append(seat)
                    self._log(s, f"{name} is ready to accuse.", "go")
                if self._all_ready(room, s):
                    self._accuse(room, s, case)
            elif seat in s["ready"]:
                s["ready"].remove(seat)
            return None

        return "Unknown move."

    def _accuse(self, room, s, case):
        s["phase"] = "reveal"
        s["secs"] = round(time.time() - s["t0"])
        s["step"] = 0
        s["step_at"] = time.time()
        ans = case["answer"]
        score = sum(POINTS[p] for p in PARTS if s["picks"][p] == ans[p])
        s["got"] = {p: s["picks"][p] == ans[p] for p in PARTS}
        s["raw"] = score
        s["score"] = max(0, score - LEAD_COST * len(s["opened"]))
        self._log(s, "Everyone's locked in. The accusation is made...", "go")

    def tick(self, room, now):
        s = room.state
        if s.get("phase") != "reveal" or s.get("over"):
            # someone who was holding things up dropped out: the rest can go ahead
            if s.get("phase") == "investigating" and self.in_game(s) and s.get("ready") and self._all_ready(room, s):
                case = self._case(s)
                if case:
                    self._accuse(room, s, case)
                    return True
            return False
        if now - s["step_at"] < REVEAL_GAP:
            return False
        s["step"] += 1
        s["step_at"] = now
        if s["step"] >= 4:
            self._close(room, s)
        return True

    def _close(self, room, s):
        case = self._case(s)
        score, stars = s["score"], stars_for(s["score"])
        culprit = next(x["name"] for x in case["suspects"] if x["id"] == case["answer"]["who"])
        s["phase"] = "done"
        if s["got"]["who"] and s["got"]["how"] and s["got"]["why"]:
            text = f"Case closed! It was {culprit}. Score {score}/100 in {clock(s['secs'])}."
        elif s["got"]["who"]:
            text = f"Right culprit: {culprit}. Score {score}/100."
        else:
            text = f"Wrong person. It was {culprit} all along. Score {score}/100."
        self.finish(s, None, text, "win" if s["got"]["who"] else "bad")
        data = load_save()
        old = data["solved"].get(case["id"])
        if s["got"]["who"] and (not old or score > old.get("best", -1)):     # only a caught culprit counts as solved
            data["solved"][case["id"]] = {"best": score, "stars": stars, "secs": s["secs"], "when": int(time.time()),
                                          "players": sorted(set(s["names"].values()))}
            write_save(data)

    def skip(self, room, s):
        return "There are no turns in Case Files."

    def handle(self, room, pid, action, data):
        s = room.state
        if action == "admin_accuse":
            if not room.is_host(pid):
                return "Only the leader can do that."
            if s.get("phase") != "investigating" or not self.in_game(s):
                return "There's no case on."
            if any(s["picks"][p] is None for p in PARTS):
                return "Pick a who, a how and a why first."
            self._log(s, f"[Admin] {room.players[pid]['name']} made the accusation for the team.", "admin")
            self._accuse(room, s, self._case(s))
            return None
        return super().handle(room, pid, action, data)

    # ---- Live pointing ("look at this one") ------------------------------------------------
    def relay(self, room, pid, data):
        s = room.state
        if data.get("type") != "ping" or s.get("phase") not in ("investigating", "done"):
            return None
        target = str(data.get("target", ""))[:40]
        if not target:
            return None
        name = room.players.get(pid, {}).get("name", "Someone")
        seat = self.seat_of(s, pid)
        return {"type": "ping", "target": target, "name": name, "seat": seat if seat is not None else 8}

    # ---- What players see ------------------------------------------------------------------
    def shelf(self):
        solved = load_save()["solved"]
        out = []
        for c in cases():
            best = solved.get(c["id"])
            out.append({"id": c["id"], "no": c["no"], "title": c["title"], "tagline": c["tagline"],
                        "difficulty": c.get("difficulty", 2), "minutes": c.get("minutes", 25),
                        "colour": c.get("colour", "#e0b64a"), "cards": len(c["cards"]),
                        "best": best.get("best") if best else None, "stars": best.get("stars") if best else None})
        return out

    def game_view(self, room, s, seat):
        case = self._case(s) if s.get("case") else None
        if not case:
            return {"phase": "lobby", "shelf": self.shelf()}
        names = {i: self.seat_name(room, s, i) for i in range(len(s["seats"]))}
        done = s.get("phase") == "done"
        lead_ids = {o["id"]: o["seat"] for o in s["opened"]}
        board = [dict(public_card(c), on="case") for c in case["cards"] if c.get("public")]
        for p in s["pinned"]:
            board.append(dict(public_card(self._card(case, p["id"])), on="pin", by=names.get(p["seat"], "Someone"),
                              mine=p["seat"] == seat))
        for lead in case.get("leads", []):
            if lead["id"] in lead_ids:
                board.append(dict(public_card(lead["card"]), on="lead", by=names.get(lead_ids[lead["id"]], "Someone"),
                                  lead=lead["title"]))
        pinned = {p["id"] for p in s["pinned"]}
        hand = []
        if seat is not None and seat < len(s["hands"]):
            hand = [dict(public_card(self._card(case, cid)), pinned=cid in pinned) for cid in s["hands"][seat]]
        table = [{"seat": i, "name": names[i], "cards": len(s["hands"][i]) if i < len(s["hands"]) else 0,
                  "pinned": sum(1 for p in s["pinned"] if p["seat"] == i), "ready": i in s["ready"]}
                 for i in range(len(s["seats"]))]
        out = {
            "phase": s["phase"], "elapsed": round(self._elapsed(s), 1), "running": s["phase"] == "investigating",
            "case": {k: case[k] for k in ("id", "no", "title", "tagline", "setting", "intro", "question", "colour",
                                          "suspects", "how", "why", "difficulty")},
            "hand": hand, "board": board, "table": table, "limit": s["limit"], "used": len(s["pinned"]),
            "open": s["limit"] >= sum(len(h) for h in s["hands"]),
            "leads": [{"id": l["id"], "title": l["title"], "opened": l["id"] in lead_ids,
                       "by": names.get(lead_ids.get(l["id"]), "") if l["id"] in lead_ids else ""}
                      for l in case.get("leads", [])],
            "leadCost": LEAD_COST, "points": POINTS,
            "picks": s["picks"], "pickBy": {p: names.get(v, "") for p, v in s["pick_by"].items()},
            "crossed": s["crossed"], "ready": s["ready"], "step": s.get("step", 0),
        }
        if s["phase"] in ("reveal", "done"):
            ans = case["answer"]
            step = 4 if done else s["step"]
            parts = PARTS[:step]                              # what's been revealed so far
            out["verdict"] = {p: {"right": s["got"][p], "answer": ans[p]} for p in parts}
            if done:
                out["score"] = s["score"]
                out["raw"] = s["raw"]
                out["stars"] = stars_for(s["score"])
                out["secs"] = s["secs"]
                out["steps"] = case["steps"]
                out["story"] = case["story"]
                held = {}
                for i, h in enumerate(s["hands"]):
                    for cid in h:
                        held[cid] = names.get(i, "")
                out["file"] = [dict(public_card(c), heldBy=held.get(c["id"], ""), key=bool(c.get("key")))
                               for c in case["cards"]] + [dict(public_card(l["card"]), lead=l["title"]) for l in case.get("leads", [])]
                out["shelf"] = self.shelf()
        return out
