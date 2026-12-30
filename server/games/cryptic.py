"""ACE Cryptic: numbered cryptic crosswords that a whole room solves together on one grid.

Everyone types into the same grid at once and sees each other's letters (in their own colour)
and where each other's cursor is. The server keeps the answers to itself.

Help is off unless it's switched on through Jerry, which writes server/saved/cryptic_settings.json
(env ACE_CRYPTIC_SETTINGS): {"ticks": bool, "check": bool, "reveal": bool, "hint": bool}.
ticks: a right answer gets a tick (and locks) straight away, with who solved it and how the clue
works. check: Check word / Check grid (marks wrong letters). reveal: Reveal letter / Reveal word.
hint: underlines the clue's definition. Rooms pick up a change within a few seconds.

Not help (so always on, Dec 29): pencil letters (a guess, drawn grey for everyone until someone
writes it in pen) and a short shared note on any clue ("anagram of TEACHERS?"), for groups that
solve across a few evenings or aren't all in voice.

Puzzles come from cryptic/puzzles.json, built from the clue bank by cryptic/tools/build_puzzles.py.
Progress on each puzzle is saved to server/saved/cryptic.json, so a puzzle half done can be picked
up again later (or after a restart), and finished puzzles are remembered with their time.
"""
import hashlib
import json
import os
import random
import re
import threading
import time

from .base import SeatedGame
from .paths import game_dir

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PUZZLES = os.path.join(game_dir("cryptic"), "puzzles.json")
SAVE = os.environ.get("ACE_CRYPTIC_SAVE") or os.path.join(SITE, "server", "saved", "cryptic.json")
SAVE_AFTER = 1
SETTINGS = os.environ.get("ACE_CRYPTIC_SETTINGS") or os.path.join(SITE, "server", "saved", "cryptic_settings.json")
HELP_KINDS = ("ticks", "check", "reveal", "hint")
_settings = {"mtime": None, "value": {k: False for k in HELP_KINDS}}


def help_settings():
    """What help Jerry has switched on: {"ticks", "check", "reveal", "hint"} -> bool (all off by default)."""
    try:
        mtime = os.path.getmtime(SETTINGS)
    except OSError:
        _settings.update(mtime=None, value={k: False for k in HELP_KINDS})
        return dict(_settings["value"])
    if mtime != _settings["mtime"]:
        try:
            with open(SETTINGS, encoding="utf-8") as f:
                data = json.load(f)
            _settings.update(mtime=mtime, value={k: data.get(k) is True for k in HELP_KINDS})
        except (OSError, ValueError, AttributeError):
            pass                                          # half-written file: keep what we had
    return dict(_settings["value"])
_lock = threading.Lock()
_cache = {"mtime": None, "puzzles": []}


def puzzles():
    try:
        mtime = os.path.getmtime(PUZZLES)
    except OSError:
        return []
    if _cache["mtime"] != mtime:
        try:
            with open(PUZZLES, encoding="utf-8") as f:
                _cache["puzzles"] = json.load(f)["puzzles"]
            _cache["mtime"] = mtime
        except (OSError, ValueError, KeyError):
            return _cache["puzzles"]
    return _cache["puzzles"]


def save_key(p):
    """Where a puzzle's progress is saved: its number plus a fingerprint of its answers, so a
    rebuilt puzzle with the same number never picks up progress or a finish time from the old one."""
    words = "|".join(f"{e['row']},{e['col']},{e['dir']},{e['answer']}" for e in p["entries"])
    return f"{p['no']}-{hashlib.sha1(words.encode()).hexdigest()[:10]}"


def load_save():
    try:
        with open(SAVE, encoding="utf-8") as f:
            data = json.load(f)
        return {"done": data.get("done", {}), "progress": data.get("progress", {})}
    except (OSError, ValueError):
        return {"done": {}, "progress": {}}


def write_save(data):
    with _lock:
        try:
            os.makedirs(os.path.dirname(SAVE), exist_ok=True)
            tmp = SAVE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f)
            os.replace(tmp, SAVE)
        except OSError as e:
            print(time.strftime("%H:%M:%S"), f"cryptic progress not saved: {e!r}", flush=True)


def clean_clue(text):
    return text.replace("[", "").replace("]", "")


def definitions(text):
    return re.findall(r"\[([^\]]+)\]", text)


def clock(secs):
    secs = int(secs)
    h, m, s = secs // 3600, secs // 60 % 60, secs % 60
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


class Cryptic(SeatedGame):
    id = "cryptic"
    name = "ACE Cryptic"
    min_players = 1
    max_players = 30
    late_join = True
    lobby_text = "Pick a crossword and start. Everyone in the room fills in the same grid."

    @property
    def options(self):
        saved = load_save()
        pick = [("next", "Next one we haven't finished"), ("random", "A random unfinished one")]
        for p in puzzles():
            no, key = str(p["no"]), save_key(p)
            tag = ""
            if key in saved["done"]:
                continue                                  # finished puzzles are never played again
            if key in saved["progress"] and saved["progress"][key].get("fill"):
                tag = " (half done)"
            pick.append((no, f"No. {no}{tag}"))
        return {"puzzle": pick}

    # ---- Starting a puzzle ---------------------------------------------------------------
    def begin(self, room, s):
        all_p = puzzles()
        if not all_p:
            return "No puzzles found. Build them with cryptic/tools/build_puzzles.py."
        saved = load_save()
        pick = s["options"]["puzzle"]
        todo = [p for p in all_p if save_key(p) not in saved["done"]]
        if not todo:
            return "You've finished every crossword. New ones are on the way."
        if pick in ("next", "random"):
            started = [p for p in todo if saved["progress"].get(save_key(p), {}).get("fill")]
            puzzle = (started or todo)[0] if pick == "next" else random.choice(todo)
        else:
            puzzle = next((p for p in all_p if str(p["no"]) == pick), None)
            if puzzle is None:
                return "That crossword isn't on the shelf."
            if save_key(puzzle) in saved["done"]:
                # Finished crosswords are never played again. Play again after a finish (or a
                # stale shelf) still names it, so carry on with the next one nobody has finished.
                started = [p for p in todo if saved["progress"].get(save_key(p), {}).get("fill")]
                puzzle = (started or todo)[0]
        no, key = str(puzzle["no"]), save_key(puzzle)
        prog = saved["progress"].get(key, {})
        size = puzzle["size"]
        answer = {}
        for e in puzzle["entries"]:
            for i, ch in enumerate(e["answer"]):
                r, c = (e["row"], e["col"] + i) if e["dir"] == "a" else (e["row"] + i, e["col"])
                answer[f"{r},{c}"] = ch
        s.update({
            "phase": "solving", "no": no, "key": key, "size": size, "answer": answer,
            "entries": puzzle["entries"],
            "fill": {k: v for k, v in prog.get("fill", {}).items() if k in answer},
            "by": {k: v for k, v in prog.get("by", {}).items() if k in answer},
            "names": dict(prog.get("names", {})),
            "revealed": [k for k in prog.get("revealed", []) if k in answer],
            # Dec 29: squares whose letter is only pencilled in, and the shared notes on clues
            "pencil": [k for k in prog.get("pencil", []) if k in answer],
            "notes": {k: v for k, v in prog.get("notes", {}).items()
                      if isinstance(v, dict) and str(k).isdigit() and int(k) < len(puzzle["entries"])},
            "hints": [i for i in prog.get("hints", []) if isinstance(i, int)],
            "solved": {int(k): v for k, v in prog.get("solved", {}).items()},
            "wrong": [], "checks": int(prog.get("checks", 0)), "reveals": int(prog.get("reveals", 0)),
            "secs": float(prog.get("secs", 0)), "t0": time.time(), "dirty": 0,
        })
        for pid in s["seats"]:
            s["names"][pid] = room.players.get(pid, {}).get("name", "Someone")
        self._tick_solved(room, s, None)
        if prog.get("fill"):
            if help_settings()["ticks"]:
                done = f"{len(s['solved'])} of {len(s['entries'])} answers in"
            else:                                         # no ticks: count what's filled in, not what's right
                full = sum(1 for e in s["entries"] if all(k in s["fill"] for k in self.cells_of(e)))
                done = f"{full} of {len(s['entries'])} filled in"
            self._log(s, f"Back to Cryptic No. {no}, where you left off ({done}). Good luck!", "go")
        else:
            self._log(s, f"Cryptic No. {no}: {len(s['entries'])} clues. Good luck!", "go")
        self._save(s, now=True)
        return None

    def joined(self, room, s, pid):
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
        if self.in_game(s):
            s["names"][pid] = room.players.get(pid, {}).get("name", "Someone")

    # ---- Helpers -------------------------------------------------------------------------
    @staticmethod
    def cells_of(e):
        return [f"{e['row']},{e['col'] + i}" if e["dir"] == "a" else f"{e['row'] + i},{e['col']}"
                for i in range(len(e["answer"]))]

    def _locked(self, s, key):
        if key in s["revealed"]:
            return True
        if help_settings()["ticks"]:
            return any(key in self.cells_of(s["entries"][i]) for i in s["solved"])
        return False

    def _tick_solved(self, room, s, pid):
        """Note entries that are now completely right (and who finished them)."""
        newly = []
        for i, e in enumerate(s["entries"]):
            if i in s["solved"]:
                continue
            if all(s["fill"].get(k) == s["answer"][k] for k in self.cells_of(e)):
                who = pid or s["by"].get(self.cells_of(e)[-1]) or ""
                revealed = all(k in s["revealed"] for k in self.cells_of(e))
                s["solved"][i] = "" if revealed else who
                newly.append(i)
        return newly

    def _elapsed(self, s):
        return s["secs"] + (time.time() - s["t0"] if self.in_game(s) else 0)

    def _save(self, s, now=False):
        s["dirty"] = time.time() if not now else 0
        if not now:
            return
        data = load_save()
        no = s.get("key")
        if not no:
            return
        if s.get("phase") == "done" and s.get("finished"):
            data["done"][no] = {"secs": round(s["final_secs"]), "when": int(time.time()),
                                "players": sorted(set(s["names"].values())),
                                "checks": s["checks"], "reveals": s["reveals"]}
            data["progress"].pop(no, None)
        else:
            data["progress"][no] = {"fill": s["fill"], "by": s["by"], "names": s["names"],
                                    "revealed": s["revealed"], "hints": s["hints"],
                                    "pencil": s["pencil"], "notes": s["notes"],
                                    "solved": {str(k): v for k, v in s["solved"].items()},
                                    "checks": s["checks"], "reveals": s["reveals"],
                                    "secs": round(self._elapsed(s)), "when": int(time.time())}
        write_save(data)

    def tick(self, room, now):
        s = room.state
        if s.get("dirty") and now - s["dirty"] > SAVE_AFTER:
            self._save(s, now=True)
        allowed = help_settings()                         # Jerry switched help on or off: show it now
        if s.get("no") and s.get("allowed") != allowed:
            changed = s.get("allowed") is not None
            s["allowed"] = allowed
            return changed
        return False

    def _finish(self, room, s):
        s["final_secs"] = round(self._elapsed(s))
        s["secs"] = s["final_secs"]
        s["phase"] = "done"
        s["finished"] = True
        # Dec 29: credit is counted in letters in the finished grid, not whole answers. Without
        # ticks an "answer" went to whoever typed its last letter, which said more about luck.
        counts = {}
        for key, who in s["by"].items():
            if who and key not in s["revealed"]:
                counts[who] = counts.get(who, 0) + 1
        best = max(counts.values()) if counts else 0
        stars = [s["names"].get(p, "Someone") for p, n in counts.items() if n == best and best]
        extra = []
        if s["checks"]:
            extra.append(f"{s['checks']} check{'s' if s['checks'] != 1 else ''}")
        if s["reveals"]:
            extra.append(f"{s['reveals']} reveal{'s' if s['reveals'] != 1 else ''}")
        how = f" with {' and '.join(extra)}" if extra else " with no help"
        star = f" Most letters: {' and '.join(stars)} ({best})." if stars else ""
        self.finish(s, None, f"Cryptic No. {s['no']} solved in {clock(s['final_secs'])}{how}!{star}", "win")
        self._save(s, now=True)

    # ---- Moves ---------------------------------------------------------------------------
    def play(self, room, s, pid, action, data):
        if s.get("phase") != "solving":
            return "The puzzle is finished."
        name = room.players[pid]["name"]
        s["names"][pid] = name
        allowed = help_settings()

        if action == "fill":
            changes = data.get("cells")
            if not isinstance(changes, list) or not changes or len(changes) > 15:
                return "Nothing to fill."
            changed = False
            for item in changes:
                # [key, letter] writes in pen; [key, letter, "p"] pencils it in (a guess). "" clears.
                if not isinstance(item, (list, tuple)) or len(item) not in (2, 3):
                    continue
                key, ch = str(item[0]), str(item[1] or "").upper()[:1]
                pencil = len(item) == 3 and item[2] == "p"
                if key not in s["answer"] or (ch and not (ch.isascii() and ch.isalpha())) or self._locked(s, key):
                    continue
                if ch:
                    was_pencil = key in s["pencil"]
                    if s["fill"].get(key) != ch or was_pencil != pencil:
                        s["fill"][key] = ch
                        s["by"][key] = pid
                        if pencil and not was_pencil:
                            s["pencil"].append(key)
                        elif not pencil and was_pencil:
                            s["pencil"].remove(key)
                        changed = True
                elif key in s["fill"]:
                    s["fill"].pop(key)
                    s["by"].pop(key, None)
                    if key in s["pencil"]:
                        s["pencil"].remove(key)
                    changed = True
                if key in s["wrong"]:
                    s["wrong"].remove(key)
            if not changed:
                return None
            newly = self._tick_solved(room, s, pid)
            if allowed["ticks"]:
                for i in newly:
                    e = s["entries"][i]
                    self._log(s, f"{name} got {e['num']} {'across' if e['dir'] == 'a' else 'down'}: "
                                 f"{e['answer']}.", "good")
            self._save(s)
            if all(s["fill"].get(k) == v for k, v in s["answer"].items()):
                self._finish(room, s)
            elif len(s["fill"]) == len(s["answer"]) and not s.get("told_full"):
                s["told_full"] = True                     # say it once, so a full grid that's wrong isn't a dead end
                self._log(s, "The grid's full, but something isn't right yet.", "bad")
            elif len(s["fill"]) < len(s["answer"]):
                s["told_full"] = False
            return None

        if action in ("check", "reveal", "hint") and not allowed[action]:
            return "That help isn't switched on."

        if action == "check":
            keys = self._target(s, data)
            if keys is None:
                return "Pick a clue to check."
            wrong = [k for k in keys if s["fill"].get(k) and s["fill"][k] != s["answer"][k]]
            s["wrong"] = sorted(set(s["wrong"]) | set(wrong))
            s["checks"] += 1
            what = "the whole grid" if data.get("all") else self._label(s, data)
            if wrong:
                self._log(s, f"{name} checked {what}: {len(wrong)} wrong letter{'s' if len(wrong) != 1 else ''}.", "bad")
            else:
                self._log(s, f"{name} checked {what}: nothing wrong so far.", "good")
            self._save(s)
            return None

        if action == "reveal":
            if data.get("cell") is not None:
                key = str(data.get("cell"))
                if key not in s["answer"]:
                    return "Pick a square to reveal."
                keys = [key]
                what = "a letter"
            else:
                keys = self._target(s, data)
                if keys is None:
                    return "Pick a clue to reveal."
                what = self._label(s, data)
            keys = [k for k in keys if s["fill"].get(k) != s["answer"][k] or k not in s["revealed"]]
            if not keys:
                return None
            for k in keys:
                s["fill"][k] = s["answer"][k]
                s["by"][k] = pid
                if k in s["pencil"]:
                    s["pencil"].remove(k)
                if k not in s["revealed"]:
                    s["revealed"].append(k)
                if k in s["wrong"]:
                    s["wrong"].remove(k)
            s["reveals"] += 1
            self._log(s, f"{name} revealed {what}.", "admin")
            self._tick_solved(room, s, None)
            self._save(s)
            if all(s["fill"].get(k) == v for k, v in s["answer"].items()):
                self._finish(room, s)
            return None

        if action == "hint":
            i = self._index(s, data)
            if i is None:
                return "Pick a clue for a hint."
            if i not in s["hints"]:
                s["hints"].append(i)
                e = s["entries"][i]
                self._log(s, f"{name} asked for a hint on {e['num']} {'across' if e['dir'] == 'a' else 'down'}.", "admin")
                self._save(s)
            return None

        if action == "note":
            # A short note on a clue that everyone sees (and that's saved with the puzzle).
            i = self._index(s, data)
            if i is None:
                return "Pick a clue to write a note on."
            text = " ".join(str(data.get("text") or "").split())[:90]
            if text:
                s["notes"][str(i)] = {"text": text, "by": pid}
            elif str(i) in s["notes"]:
                s["notes"].pop(str(i))
            else:
                return None
            self._save(s)
            return None

        if action == "clear_wrong":
            s["wrong"] = []
            return None

        return "Unknown move."

    def _index(self, s, data):
        try:
            i = int(data.get("entry"))
        except (TypeError, ValueError):
            return None
        return i if 0 <= i < len(s["entries"]) else None

    def _target(self, s, data):
        if data.get("all"):
            return list(s["answer"])
        i = self._index(s, data)
        return self.cells_of(s["entries"][i]) if i is not None else None

    def _label(self, s, data):
        i = self._index(s, data)
        if i is None:
            return "the grid"
        e = s["entries"][i]
        return f"{e['num']} {'across' if e['dir'] == 'a' else 'down'}"

    def skip(self, room, s):
        return "There are no turns in a crossword."

    def handle(self, room, pid, action, data):
        if action == "admin_end" and self.in_game(room.state) and room.is_host(pid):
            s = room.state
            s["secs"] = self._elapsed(s)
            self._save(s, now=True)                    # keep progress: it can be carried on later
            s["phase"] = "done"
            s["over"] = True
            s["result"] = f"Stopped for now. Pick No. {s['no']} again (or Next) to carry on."
            self._log(s, f"[Admin] {room.players[pid]['name']} stopped the puzzle. Progress is saved.", "admin")
            return None
        if action == "admin_reveal_all":
            s = room.state
            if not room.is_host(pid):
                return "Only the leader can reveal the whole grid."
            if not self.in_game(s):
                return "There's no puzzle on."
            for k, v in s["answer"].items():
                if s["fill"].get(k) != v:
                    s["fill"][k] = v
                    s["by"][k] = pid
                    if k not in s["revealed"]:               # Dec 29: never list a square twice
                        s["revealed"].append(k)
            s["pencil"] = []
            s["reveals"] += 1
            self._tick_solved(room, s, None)
            self._log(s, f"[Admin] {room.players[pid]['name']} revealed the whole grid.", "admin")
            s["final_secs"] = self._elapsed(s)
            s["secs"] = s["final_secs"]
            s["phase"] = "done"
            s["dirty"] = 0                            # a pending save would write it back as half done
            self.finish(s, None, f"Cryptic No. {s['no']}: the leader revealed the answers after "
                                 f"{clock(s['final_secs'])}.", "")
            data_ = load_save()                       # seen the answers: it's finished, never to be played again
            data_["progress"].pop(s.get("key"), None)
            data_["done"][s["key"]] = {"secs": round(s["final_secs"]), "when": int(time.time()), "revealed": True,
                                       "players": sorted(set(s["names"].values())),
                                       "checks": s["checks"], "reveals": s["reveals"]}
            write_save(data_)
            return None
        return super().handle(room, pid, action, data)

    # ---- Live cursors --------------------------------------------------------------------
    def relay(self, room, pid, data):
        if data.get("type") != "cursor" or not self.in_game(room.state):
            return None
        key = str(data.get("cell", ""))[:8]
        d = "d" if data.get("dir") == "d" else "a"
        return {"type": "cursor", "id": pid, "cell": key, "dir": d}

    # ---- What players see ----------------------------------------------------------------
    def game_view(self, room, s, pid):
        shelf = None
        if not self.in_game(s):
            saved = load_save()
            ticks = help_settings()["ticks"]
            shelf = []
            for p in puzzles():
                key = save_key(p)
                d, g = saved["done"].get(key), saved["progress"].get(key)
                half = None
                if g and g.get("fill") and not d:         # without ticks, count what's filled in, not what's right
                    half = len(g.get("solved", {})) if ticks else sum(
                        1 for e in p["entries"] if all(k in g["fill"] for k in self.cells_of(e)))
                shelf.append({"no": p["no"], "clues": len(p["entries"]),
                              "done": round(d["secs"]) if d else None, "half": half})
        saved_now = load_save()
        left = sum(1 for p in puzzles() if save_key(p) not in saved_now["done"])
        if not s.get("no"):
            return {"phase": "lobby", "shelf": shelf, "left": left}
        allowed = help_settings()
        ticks = allowed["ticks"]
        over = s.get("phase") == "done"
        shown_solved = {i: who for i, who in s["solved"].items()} if (ticks or over) else {}
        entries = []
        for i, e in enumerate(s["entries"]):
            item = {"num": e["num"], "dir": e["dir"], "row": e["row"], "col": e["col"],
                    "len": len(e["answer"]), "clue": clean_clue(e["clue"]), "enum": e["enum"]}
            if i in s["hints"] or over:
                item["defs"] = definitions(e["clue"])
            if i in shown_solved:
                who = shown_solved[i]
                item["solved"] = True
                item["by"] = s["names"].get(who, "") if who else ""
                item["how"] = e["how"]
                item["answer"] = e["answer"]
            entries.append(item)
        cells = sorted(s["answer"])
        out = {
            "phase": s["phase"], "no": s["no"], "size": s["size"], "cells": cells, "entries": entries,
            "fill": s["fill"], "by": s["by"], "revealed": s["revealed"], "wrong": s["wrong"],
            "pencil": s.get("pencil", []), "notes": s.get("notes", {}),
            "names": s["names"], "checks": s["checks"], "reveals": s["reveals"],
            "elapsed": round(self._elapsed(s), 1), "running": self.in_game(s),
            "ticks": ticks, "allow": {k: allowed[k] for k in ("check", "reveal", "hint")}, "shelf": shelf, "left": left,
        }
        if over and s.get("finished"):
            out["finalSecs"] = round(s["final_secs"])
        return out
