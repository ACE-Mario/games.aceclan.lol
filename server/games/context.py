"""ACE Out of Context rules for live rooms.

Everyone answers an innocent prompt. Each answer is then handed to another player, who sees only the
answer (never the prompt) and writes the context that makes it sound as bad or as daft as possible.
The kind of context changes each round:

    question   "They were asked a question and said this. What was the question?"
    occasion   "They said this out loud. Where, or at what moment?"
    note       "This was written on a note. Where was it left, or who was it for?"

With the picture round on, one more round follows: everyone picks one of four stock photos for an innocent
reason ("pick a photo for your nan's birthday card"), and the next player, who sees only the photo, writes
the caption it was "posted" with.

The pairings are shown one by one, everyone votes for the most ridiculous one, and the twister scores
for every vote (the player whose words were twisted gets a smaller share for being a good sport).
Rounds are worth more as they go. The game ends with the Pile On: the quote that got off lightest
comes back and everyone twists that same quote, any way they like.

The server keeps the prompt and who twisted what to itself until the results. Players who aren't
seated (watchers) can vote too. Prompts come from party/context/prompts.txt, photos from
party/context/pictures.json (files in party/context/pictures/).

Phases (s["phase"]): "ready" -> per round "answer" (write, or pick a photo) -> "twist" (write the context) -> "show"
(the pairings one by one) -> "vote" -> "results" -> next round ... -> the Pile On ("twist" .. "results" with
s["pile"] True) -> "done".

State, besides base.py's (players kept by player id: it's late-join):
    pools, next     shuffled prompts per frame and how far through each we are
    round, rounds, writing, picture   round now / rounds in all (writing rounds + the picture round if on)
    frame           this round's kind of context (a FRAMES key)
    entries         answer phase: {pid: {"prompt", "text", "safe" (a stock answer), "choices" (photo ids)}}
    pairs           [{"victim", "twister", "answer", "prompt", "asafe", "frame", "twist", "tsafe", "votes": {pid: 1},
                      "tpts", "vpts", "top"}]: one answer and the context someone wrote for it
    si              how many pairings the show has got to
    scores, gained (this round), tops (times someone had the top pairing)
    hist            every quote so far with its votes (the Pile On picks from it); reel, best = end-screen highlights
    bot_due         {bot pid: [phase/round, when it acts]}

Page -> server: answer ({text} or {pick} for a photo), twist ({text}, Pile On also {frame}), pick_for_me, vote
({choice}), laugh ({choice}: a laugh at a pairing during the show or the vote, tap again to take it back; anyone
but its twister, watchers too). In the lobby: add_prompt ({text, frame}) and remove_prompt ({id}) for the room's own
prompts, which stay for the next game in the room.

Extras (Dec 29 deep pass):
    laughs          counted per pairing; shown live, they break a tie for the top bonus and give Crowd favourite
    clean sweep     every vote (3 or more) on one pairing: SWEEP_BONUS x the round number on top of the top bonus
    no repeats      built-in prompts and photos are picked through showbook.fresh, so ones the room hasn't had
                    lately come first, across games and restarts
    room prompts    players' own prompts (option "custom") are dealt before the built-in ones, never to whoever
                    wrote them while someone else can take them; the results say whose prompt it was
    awards          end screen: Most damage (top pairings), Best sport (points for being twisted), Crowd favourite
                    (laughs), worked out in _awards() The view shows a player only their own prompt (answer phase) or the quote they were handed (twist
phase); in the show and vote nobody sees who twisted what or the real prompt until the results.
"""
import json
import os
import random
import re
import time

from .base import SeatedGame
from .util import clean          # typed text on one line, trimmed to a limit
from .paths import game_dir
from .filecache import by_mtime
from . import showbook          # remembers which prompts/photos were played lately, so games don't repeat

PROMPTS_TXT = os.path.join(game_dir("context"), "prompts.txt")
PICTURES_JSON = os.path.join(game_dir("context"), "pictures.json")
PICK_FROM = 4                 # photos each player chooses between in the picture round
READY_SECONDS = 5
SHOW_SECONDS = 8              # each pairing on screen before the vote (the page shows the quote, then the context lands)
VOTE_SECONDS = 30
RESULTS_SECONDS = 9           # plus a little for each pairing
MAX_ANSWER = 90
MAX_TWIST = 110
TWIST_POINTS = 100            # the twister, per vote, times the round number
VICTIM_POINTS = 50            # whoever's words were twisted, per vote, times the round number
TOP_BONUS = 100               # the twister with the most votes outright, times the round number
PILE_POINTS = 300             # Pile On: the twister, per vote
PILE_TOP = 300                # Pile On: most votes outright
PILE_VICTIM = 100             # Pile On: the quote's owner, for every vote cast
RESULTS_PER_PAIR = 1.5        # the results stay up this much longer for each pairing...
RESULTS_PILE = 3              # ...and this much longer after the Pile On
BOT_THINK = (2, 6)            # bots write / vote this many seconds into a phase
SWEEP_BONUS = 100             # clean sweep (every vote, 3 or more) on top of the top bonus, times the round number
SWEEP_MIN = 3                 # votes a sweep needs, so two people agreeing isn't a sweep
MAX_CUSTOM = 40               # room prompts players may add in the lobby
MAX_PROMPT = 140              # longest room prompt

# The three kinds of round, in order. "lead" is how a pairing is shown: lead + the twist, then the quote.
FRAMES = {
    "question": {"name": "The Question", "lead": "They were asked",
                 "ask": "They were asked a question, and this is what they said. What was the question?",
                 "eg": "e.g. What did you say to the police officer?"},
    "occasion": {"name": "The Occasion", "lead": "Said out loud",
                 "ask": "They said this out loud, in front of people. Where, or at what moment?",
                 "eg": "e.g. at Nan's 80th, right as the cake came out"},
    "note": {"name": "The Note", "lead": "A note left",
             "ask": "This was found written on a note. Where was it left, or who was it for?",
             "eg": "e.g. on the windscreen of a police car"},
    "picture": {"name": "The Picture", "lead": "Posted with the caption",
                "ask": "They posted this photo. You don't know why. What did they write underneath it?",
                "eg": "e.g. Day 3. Still nobody has noticed."},
}
ORDER = ["question", "occasion", "note"]      # the writing rounds; "picture" is the optional extra round

# "Pick for me" (and the bots, and anyone who runs out of time) use these.
SAFE_ANSWERS = {
    "question": ["Toast, mostly", "My mum", "About six", "A really big spoon", "Nothing, honestly", "The dog",
                 "Twice a day", "Cheese", "I'd rather not say", "Just vibes", "Whatever's in the fridge",
                 "A lie down"],
    "occasion": ["It was lovely, thanks for asking.", "Honestly, ten out of ten.", "You've all done so well.",
                 "I'm just happy to be here.", "Slow and steady, nice and gentle.", "Best day of my life.",
                 "Could do with a bit more salt.", "I knew you could do it!", "Warm, soft and a little bit crunchy.",
                 "Let's go again!"],
    "note": ["Thanks heaps, you're the best!", "Sorry, I'll replace it tomorrow.", "Don't forget to smile today.",
             "Wish you were here.", "Good luck, you'll smash it!", "Please don't touch. It's mine.",
             "Back in five minutes.", "Thinking of you. Enjoy!", "You earned this.", "See you tonight. Bring snacks."],
}
SAFE_TWISTS = {
    "picture": ["Day 3. Still nobody has noticed.", "My lawyer says I can't talk about it.", "For sale. No questions.",
                "This is why we can't go back there.", "Meet the new manager.", "Found the problem.",
                "Nan's going to be so proud.", "Not what I ordered.", "He knows what he did.",
                "Honeymoon is going great.", "My first day as a surgeon.", "Evidence."],
    "question": ["What did you tell the police officer?", "What's your excuse this time?",
                 "Why are you banned from Bunnings?", "What were your last words to the goldfish?",
                 "How did the job interview go?", "What did you whisper to the bride?",
                 "Why is the kitchen on fire?", "What happened to the neighbour's fence?",
                 "What do you want on your headstone?", "How are you going to pay for the damage?",
                 "What did you say to the dentist mid-filling?", "Why were you in the bin?"],
    "occasion": ["at Nan's 80th, right as the cake came out", "during a minute's silence",
                 "over the supermarket loudspeaker", "to the judge, just before sentencing",
                 "in a lift full of strangers", "on a first date, before the menus arrived",
                 "at school assembly", "while being handed a parking fine",
                 "halfway through someone else's wedding vows", "live on the local news",
                 "in the dentist's waiting room", "to the pilot, while boarding"],
    "note": ["on the windscreen of a police car", "taped to the office fridge", "inside a stranger's lunchbox",
             "for the new neighbours, with a casserole", "slipped under the principal's door",
             "in the suggestion box at the zoo", "pinned to a lost cat poster",
             "for the plumber, next to a very blocked sink", "tied to a wreath",
             "in a Valentine's card for the boss", "on a hospital bed", "stuck to the clan trophy"],
}


@by_mtime(PROMPTS_TXT)
def load_prompts():
    """Read prompts.txt: a [question] / [occasion] / [note] line, then one prompt per line."""
    out = {k: [] for k in FRAMES}
    try:
        with open(PROMPTS_TXT, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except OSError:
        return out
    cur = None
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        m = re.match(r"^\[(\w+)\]", line)
        if m:
            cur = out.get(m.group(1))
            continue
        if cur is not None:
            cur.append(line[:200])
    return out


@by_mtime(PICTURES_JSON)
def load_pictures():
    """pictures.json: [{"id", "file", "alt", "by"}, ...] for the picture round ("by" = the photographer, shown
    with the results; full credits in pictures/credits.html). {id: picture}."""
    try:
        with open(PICTURES_JSON, encoding="utf-8") as f:
            data = json.load(f)
        return {str(p["id"]): {"id": str(p["id"]), "file": str(p["file"]), "alt": str(p.get("alt") or ""),
                                 "by": str(p.get("by") or "")}
                for p in data if re.fullmatch(r"[\w.-]+", str(p.get("file") or ""))}
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return {}


def _pair(victim, twister, entry, frame):
    """A new pairing: `victim`'s answer (an entries row: text, prompt, safe) handed to `twister` to write context for."""
    return {"victim": victim, "twister": twister, "answer": entry["text"], "prompt": entry["prompt"],
            "asafe": entry["safe"], "frame": frame, "twist": "", "tsafe": False, "votes": {}, "tpts": 0, "vpts": 0,
            "top": False, "sweep": False, "laughs": {}, "pby": entry.get("pby")}


class OutOfContext(SeatedGame):
    id = "context"
    name = "ACE Out of Context"
    min_players = 3
    max_players = 10
    late_join = True              # sit down mid-game: you're dealt in from the next round
    bots = True
    lobby_text = "Take a seat to play. Answer an innocent prompt, then twist someone else's answer."
    options = {
        "rounds": [("2", "2 rounds + the Pile On"), ("3", "3 rounds + the Pile On"), ("1", "1 round + the Pile On")],
        "time": [("75", "75 seconds to write"), ("50", "50 seconds"), ("100", "100 seconds"), ("130", "130 seconds")],
        "picture": [("on", "Picture round before the Pile On"), ("off", "No picture round")],
        "custom": [("on", "Use prompts players add"), ("off", "Only the built-in prompts")],
    }

    def new_state(self, options=None, old=None):
        """A fresh lobby; the room's own prompts carry over from the last game."""
        s = super().new_state(options, old)
        s["custom"] = list(old.get("custom", [])) if old else []
        return s

    # ---- Lobby: the room's own prompts ---------------------------------------------------------
    def handle(self, room, pid, action, data):
        """add_prompt / remove_prompt (any time; they're used from the next game), everything else as usual."""
        s = room.state
        s.setdefault("custom", [])                    # a room made before room prompts existed
        data = data if isinstance(data, dict) else {}
        if action == "add_prompt":
            text = clean(data.get("text"), MAX_PROMPT)
            frame = str(data.get("frame") or "question")
            if frame not in ORDER:
                return "Pick a kind of round for the prompt."
            if len(text) < 3:
                return "Write a prompt first."
            if len(s["custom"]) >= MAX_CUSTOM:
                return f"There are already {MAX_CUSTOM} room prompts."
            norm = re.sub(r"[^a-z0-9]", "", text.lower())
            if any(re.sub(r"[^a-z0-9]", "", c["text"].lower()) == norm for c in s["custom"]):
                return "That prompt is already in."
            s["custom"].append({"id": "c" + "".join(random.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(8)),
                                "text": text, "frame": frame, "by": pid})
            return None
        if action == "remove_prompt":
            c = next((c for c in s["custom"] if c["id"] == data.get("id")), None)
            if not c:
                return "That prompt has gone already."
            if c["by"] != pid and not room.is_host(pid):
                return "Only whoever wrote it (or the leader) can remove a prompt."
            s["custom"].remove(c)
            return None
        return super().handle(room, pid, action, data)

    # ---- Game flow -------------------------------------------------------------------------
    def begin(self, room, s):
        """Shuffle the prompts and set up the scoreboard. The picture round only happens if there are photos."""
        bank = load_prompts()
        pools = {}
        mine = s.setdefault("custom", []) if s["options"].get("custom") != "off" else []
        for k in FRAMES:
            built_in = list(bank.get(k) or [])
            if not built_in and k in ORDER:
                return "The prompts file is missing (party/context/prompts.txt)."
            # Built-in prompts the room hasn't had lately come first (showbook remembers across games and restarts).
            # (fresh() shuffles what it returns, so ask it only for what one game needs and keep the rest after it.)
            need = min(len(built_in), self.max_players + 2)
            first = showbook.fresh(f"context-{k}", built_in, key=str.lower, want=need)
            rest = [x for x in built_in if x not in set(first)]
            random.shuffle(rest)
            built_in = first + rest
            own = [c["text"] for c in mine if c["frame"] == k]
            random.shuffle(own)
            pools[k] = own + built_in             # the room's own prompts are dealt first, so they really get played
        writing = int(s["options"]["rounds"])
        picture = s["options"]["picture"] == "on" and bool(pools["picture"]) and len(load_pictures()) >= PICK_FROM
        s.update({
            "pools": pools, "next": {k: 0 for k in FRAMES}, "round": 0, "rounds": writing + int(picture),
            "writing": writing, "picture": picture,
            "limit": int(s["options"]["time"]), "scores": {pid: 0 for pid in s["seats"]},
            "phase": "ready", "until": time.time() + READY_SECONDS, "frame": ORDER[0], "pile": False,
            "entries": {}, "pairs": [], "si": 0, "hist": [], "gained": {}, "tops": {}, "bot_due": {},
            "best": None, "reel": [], "laughs_got": {}, "sport": {}, "sweeps": {}, "awards": [],
            # who wrote each room prompt (text -> pid), for "their prompt" on the results and to not deal it to them
            "pby": {c["text"]: c["by"] for c in mine},
        })
        self._log(s, f"ACE Out of Context: {writing} round{'s' if writing > 1 else ''}"
                     f"{', the picture round' if picture else ''} and the Pile On. "
                     f"Keep your answers innocent!", "go")
        return None

    def joined(self, room, s, pid):
        """Someone sat down mid-game: they start on 0 and get a prompt next round."""
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
            s["scores"].setdefault(pid, 0)
            self._log(s, f"{room.players[pid]['name']} joined. They're dealt in from the next round.")

    def _name(self, room, pid):
        """A player's name ("Someone" if they've gone)."""
        return room.players.get(pid, {}).get("name", "Someone")

    def _writers(self, room, s):
        """Seated players who are still playing and still here (or only just dropped out: a reload). Someone who
        has gone isn't dealt a new prompt, so the vote isn't padded with stock lines nobody wrote."""
        return [pid for pid in s["seats"] if room.players.get(pid, {}).get("role") == "player"
                and self.present(room, pid)]

    def _prompt(self, room, s, frame, pid):
        """The next prompt for this kind of round. {player} becomes someone else in the game."""
        pool = s["pools"][frame]
        if s["next"][frame] >= len(pool):
            random.shuffle(pool)
            s["next"][frame] = 0
        i = s["next"][frame]
        # A room prompt is never dealt back to whoever wrote it while a later one will do: swap that one in.
        if s.get("pby", {}).get(pool[i]) == pid:
            j = next((j for j in range(i + 1, len(pool)) if s["pby"].get(pool[j]) != pid), None)
            if j is not None:
                pool[i], pool[j] = pool[j], pool[i]
        text = pool[i]
        s["next"][frame] += 1
        s.setdefault("dealt", []).append((frame, text))      # marked as played in showbook once the round is dealt
        s["last_by"] = s.get("pby", {}).get(text)              # who wrote it, if it's a room prompt
        names = [q for q in self._writers(room, s) if q != pid] or list(s["seats"])
        while "{player}" in text:
            text = text.replace("{player}", self._name(room, random.choice(names)), 1)
        return text

    def _mark_played(self, s):
        """Tell showbook which built-in prompts were just dealt (room prompts aren't in its lists, so skip them)."""
        by_frame = {}
        for frame, text in s.pop("dealt", []):
            if text not in s.get("pby", {}):
                by_frame.setdefault(frame, []).append(text.lower())
        for frame, keys in by_frame.items():
            showbook.mark(f"context-{frame}", keys)

    def _start_round(self, room, s, now):
        """Deal everyone here a prompt for the next round (or start the Pile On after the last round)."""
        writers = self._writers(room, s)
        if len(writers) < 2:
            self._log(s, "Not enough players left to carry on.")
            self._end(room, s)
            return
        s["round"] += 1
        s["gained"] = {}
        s["pairs"] = []
        s["si"] = 0
        if s["round"] > s["rounds"]:
            self._start_pile(room, s, now, writers)
            return
        frame = "picture" if s["round"] > s["writing"] else ORDER[(s["round"] - 1) % len(ORDER)]
        s["frame"] = frame
        s["entries"] = {}
        for pid in writers:
            prompt = self._prompt(room, s, frame, pid)
            s["entries"][pid] = {"prompt": prompt, "text": "", "safe": False, "pby": s.get("last_by")}
        self._mark_played(s)
        s["phase"] = "answer"
        s["until"] = now + s["limit"]
        if frame == "picture":                        # everyone picks from their own four photos
            ids = list(load_pictures())               # photos the room hasn't seen lately first
            need = min(len(ids), PICK_FROM * len(s["entries"]))
            first = showbook.fresh("context-pictures", ids, key=str, want=need)
            rest = [x for x in ids if x not in set(first)]
            random.shuffle(rest)
            ids = first + rest
            for k, e in enumerate(s["entries"].values()):     # a different four each while there are enough photos
                e["choices"] = [ids[(k * PICK_FROM + j) % len(ids)] for j in range(PICK_FROM)]
            showbook.mark("context-pictures", [c for e in s["entries"].values() for c in e["choices"]])
            self._log(s, f"Round {s['round']}: The Picture. Pick a photo, for perfectly innocent reasons.", "go")
            return
        self._log(s, f"Round {s['round']}: {FRAMES[frame]['name']}. Answer your prompt, nice and innocent.", "go")

    def _to_twist(self, room, s, now):
        """Pens down: every answer goes to the next player round a shuffled ring, who never sees the prompt."""
        frame = s["frame"]
        order = [pid for pid in s["entries"]]
        random.shuffle(order)
        for pid in order:
            e = s["entries"][pid]
            if not e["text"]:                         # ran out of time: a stock answer, and nothing for being twisted
                e["text"] = random.choice(e["choices"] if frame == "picture" else SAFE_ANSWERS[frame])
                e["safe"] = True
        n = len(order)
        s["pairs"] = [_pair(order[i], order[(i + 1) % n], s["entries"][order[i]], frame) for i in range(n)]
        s["phase"] = "twist"
        s["until"] = now + s["limit"]
        self._log(s, "Photos are in. Now caption the one you've been handed." if frame == "picture"
                  else "Answers are in. Now twist the one you've been handed.", "go")

    def _start_pile(self, room, s, now, writers):
        """The Pile On: the quote that got the fewest votes all game comes back, and everyone else twists it."""
        pool = [h for h in s["hist"] if h["victim"] in writers]
        real = [h for h in pool if not h["asafe"] and not self.is_bot(room, h["victim"])] or \
               [h for h in pool if not h["asafe"]] or pool
        if not real or len(writers) < 3:
            self._end(room, s)
            return
        low = min(h["votes"] for h in real)
        pick = random.choice([h for h in real if h["votes"] == low])
        twisters = [pid for pid in writers if pid != pick["victim"]]
        random.shuffle(twisters)
        s["pile"] = True
        s["frame"] = "question"
        s["entries"] = {}
        quote = {"text": pick["answer"], "prompt": pick["prompt"], "safe": pick["asafe"], "pby": pick.get("pby")}
        s["pairs"] = [_pair(pick["victim"], t, quote, "question") for t in twisters]
        s["phase"] = "twist"
        s["until"] = now + s["limit"]
        self._log(s, f"The Pile On! {self._name(room, pick['victim'])} got off lightly earlier. Everyone twists "
                     f"the same quote.", "go")

    def _to_show(self, room, s, now):
        """Pens down on the twists: fill in blanks with stock lines and start showing the pairings in a random order."""
        for p in s["pairs"]:
            if not p["twist"]:                        # ran out of time: a stock twist for half points
                p["twist"] = random.choice(SAFE_TWISTS[p["frame"]])
                p["tsafe"] = True
        random.shuffle(s["pairs"])
        s["si"] = 0
        s["phase"] = "show"
        s["until"] = now + SHOW_SECONDS
        self._log(s, "Pens down! Here's what they supposedly said.")

    def _options(self, s, pid):
        """Pairings this person may vote for: any but the one they twisted."""
        return [i for i, p in enumerate(s["pairs"]) if p["twister"] != pid]

    def _voters(self, room, s):
        """Online people (seated or watching) who may vote."""
        return [pid for pid, p in room.players.items()
                if self.present(room, pid) and not p.get("spectator")
                and (p.get("role") == "player" or not p.get("bot")) and self._options(s, pid)]

    def _add(self, s, pid, pts):
        """Give a player points (counted in this round's "gained" too)."""
        if pts:
            s["scores"][pid] = s["scores"].get(pid, 0) + pts
            s["gained"][pid] = s["gained"].get(pid, 0) + pts

    def _results(self, room, s, now):
        """Count the votes and score them. Normal rounds: the twister gets TWIST_POINTS per vote and the quote's owner
        VICTIM_POINTS, both times the round number; the outright top pairing earns a bonus. Stock lines (someone ran out
        of time) score half for a twist and nothing for an answer. The Pile On has flat points instead."""
        pairs = s["pairs"]
        r = s["round"]
        counts = [len(p["votes"]) for p in pairs]
        total = sum(counts)
        top = max(counts) if counts else 0
        tied = [i for i, c in enumerate(counts) if top and c == top]
        winner = tied[0] if len(tied) == 1 else None
        if len(tied) > 1:                             # a tie on votes: the one the room laughed at most takes it
            most = max(len(pairs[i]["laughs"]) for i in tied)
            loudest = [i for i in tied if len(pairs[i]["laughs"]) == most]
            if most and len(loudest) == 1:
                winner = loudest[0]
                self._log(s, "A tie on votes. The laughs decided it.")
        for i, (p, c) in enumerate(zip(pairs, counts)):
            p["top"] = i == winner                     # outright (or by laughs): no bonus for a dead heat
            p["sweep"] = p["top"] and c == total and total >= SWEEP_MIN
            if p["laughs"]:
                s["laughs_got"][p["twister"]] = s["laughs_got"].get(p["twister"], 0) + len(p["laughs"])
            if p["sweep"]:
                s["sweeps"][p["twister"]] = s["sweeps"].get(p["twister"], 0) + 1
            if s["pile"]:
                pts = PILE_POINTS * c + (PILE_TOP if p["top"] else 0) + (SWEEP_BONUS * 3 if p["sweep"] else 0)
            else:
                pts = TWIST_POINTS * r * c + (TOP_BONUS * r if p["top"] else 0) + (SWEEP_BONUS * r if p["sweep"] else 0)
                p["vpts"] = 0 if p["asafe"] else VICTIM_POINTS * r * c
                self._add(s, p["victim"], p["vpts"])
                s["sport"][p["victim"]] = s["sport"].get(p["victim"], 0) + p["vpts"]
                if p["frame"] != "picture":            # the Pile On brings back a quote, never a photo
                    s["hist"].append({"victim": p["victim"], "answer": p["answer"], "prompt": p["prompt"],
                                      "asafe": p["asafe"], "votes": c, "pby": p.get("pby")})
            p["tpts"] = pts // 2 if p["tsafe"] else pts
            self._add(s, p["twister"], p["tpts"])
            if p["top"]:
                s["tops"][p["twister"]] = s["tops"].get(p["twister"], 0) + 1
                self._log(s, f"{self._name(room, p['twister'])} did the most damage to "
                             f"{self._name(room, p['victim'])} ({c} of {total} votes)"
                             f"{'. Clean sweep!' if p['sweep'] else '.'}", "good")
                self._keep_best(room, s, p, c, total)
        if s["pile"] and pairs:
            v = pairs[0]["victim"]
            pts = 0 if pairs[0]["asafe"] else PILE_VICTIM * total
            for p in pairs:
                p["vpts"] = pts
            self._add(s, v, pts)
            s["sport"][v] = s["sport"].get(v, 0) + pts
        self._add_to_reel(room, s, pairs, counts, total)
        if not total:
            self._log(s, "Nobody voted on that lot.")
        s["phase"] = "results"
        s["until"] = now + RESULTS_SECONDS + RESULTS_PER_PAIR * len(pairs) + (RESULTS_PILE if s["pile"] else 0)

    def _add_to_reel(self, room, s, pairs, counts, total):
        """The night's highlights: each round's most-voted pairing (people's own words first), shown at the end."""
        if not total:
            return
        ranked = sorted(zip(pairs, counts), key=lambda pc: (-pc[1], pc[0]["tsafe"] or pc[0]["asafe"]))
        p, c = ranked[0]
        if not c:
            return
        s.setdefault("reel", []).append({
            "round": s["round"], "pile": s["pile"], "frame": p["frame"], "twist": p["twist"], "answer": p["answer"],
            "prompt": p["prompt"], "pic": self._pic(p["answer"]) if p["frame"] == "picture" else None,
            "victim": self._name(room, p["victim"]), "twister": self._name(room, p["twister"]),
            "votes": c, "total": total, "joint": counts.count(c) > 1, "stock": bool(p["tsafe"] or p["asafe"])})

    def _keep_best(self, room, s, p, votes, total):
        """Remember the most convincing winner for the end screen (people's own words only)."""
        if p["tsafe"] or p["asafe"] or total < 2:
            return
        best = s.get("best")
        share = votes / total
        if not best or (share, votes) > (best["votes"] / best["total"], best["votes"]):
            s["best"] = {"frame": p["frame"], "twist": p["twist"], "answer": p["answer"], "prompt": p["prompt"],
                         "pic": self._pic(p["answer"]) if p["frame"] == "picture" else None,
                         "victim": self._name(room, p["victim"]), "twister": self._name(room, p["twister"]),
                         "votes": votes, "total": total}

    def _end(self, room, s):
        """Game over: the top score wins (nobody, if nobody scored)."""
        s["phase"] = "done"
        ranked = sorted(s["seats"], key=lambda p: -s["scores"].get(p, 0))
        top = s["scores"].get(ranked[0], 0) if ranked else 0
        winners = [p for p in ranked if s["scores"].get(p, 0) == top] if top > 0 else []
        s["winners"] = winners
        s["awards"] = self._awards(room, s)
        names = " and ".join(self._name(room, p) for p in winners)
        self.finish(s, winners[0] if winners and top else None,
                    f"{names} {'win' if len(winners) > 1 else 'wins'} with {top} points!" if winners and top
                    else "Game over. Nobody scored this time.")

    def _awards(self, room, s):
        """The end screen's three awards: [{"key", "title", "names", "detail"}], only those someone actually earned.
        Ties share an award."""
        out = []

        def give(key, title, tally, detail):
            best = max(tally.values(), default=0)
            if best <= 0:
                return
            who = [pid for pid, v in tally.items() if v == best and pid in s["seats"]]
            if who:
                out.append({"key": key, "title": title, "names": [self._name(room, p) for p in who],
                            "ids": who, "detail": detail(best)})

        give("damage", "Most damage", s.get("tops", {}),
             lambda n: f"Top pairing {n} time{'s' if n != 1 else ''}")
        give("sport", "Best sport", s.get("sport", {}), lambda n: f"{n} points for being twisted")
        give("laughs", "Crowd favourite", s.get("laughs_got", {}), lambda n: f"{n} laugh{'s' if n != 1 else ''}")
        return out

    def _advance(self, room, s, now):
        """Move on from the current phase (time's up, everyone's done, or the leader skipped)."""
        ph = s["phase"]
        if ph == "ready":
            self._start_round(room, s, now)
        elif ph == "answer":
            self._to_twist(room, s, now)
        elif ph == "twist":
            self._to_show(room, s, now)
        elif ph == "show":
            s["si"] += 1
            if s["si"] >= len(s["pairs"]):
                s["si"] = max(0, len(s["pairs"]) - 1)
                if self._voters(room, s):
                    s["phase"] = "vote"
                    s["until"] = now + VOTE_SECONDS
                else:
                    self._results(room, s, now)
            else:
                s["until"] = now + SHOW_SECONDS
        elif ph == "vote":
            self._results(room, s, now)
        elif ph == "results":
            if s["pile"]:
                self._end(room, s)
            else:
                self._start_round(room, s, now)

    def _todo(self, s, pid):
        """Has this player still got something to write?"""
        if s["phase"] == "answer":
            e = s["entries"].get(pid)
            return int(bool(e) and not e["text"])
        if s["phase"] == "twist":
            return int(any(p["twister"] == pid and not p["twist"] for p in s["pairs"]))
        return 0

    def tick(self, room, now):
        """Seats newcomers, runs the bots, and moves on when time's up or nobody still here has anything left to do."""
        s = room.state
        if not self.in_game(s):
            return False
        changed = False
        for pid, p in room.players.items():          # people who sat down since the last tick
            if p.get("role") == "player" and pid not in s["seats"]:
                self.joined(room, s, pid)
                changed = True
        changed |= self._bots(room, s, now)
        ph = s["phase"]
        done = False
        if ph in ("answer", "twist"):
            busy = [pid for pid in s["seats"] if self._todo(s, pid)]
            done = not any(self.present(room, pid) for pid in busy)
        elif ph == "vote":
            voters = self._voters(room, s)
            voted = {v for p in s["pairs"] for v in p["votes"]}
            done = bool(voters) and all(v in voted for v in voters)
        if now >= s["until"] or done:
            self._advance(room, s, now)
            return True
        return changed

    # ---- Bots ------------------------------------------------------------------------------
    def _bots(self, room, s, now):
        """Bots write a stock line a few seconds in, and vote at random."""
        changed = False
        due = s["bot_due"]
        key = f"{s['phase']}/{s['round']}"
        for pid, p in room.players.items():
            if not p.get("bot") or p.get("role") != "player":
                continue
            when = due.get(pid)
            if not when or when[0] != key:
                due[pid] = [key, now + random.uniform(*BOT_THINK)]
                continue
            if now < when[1]:
                continue
            due[pid] = [key, float("inf")]           # done for this phase
            if s["phase"] in ("answer", "twist"):
                if self._todo(s, pid) and self.play(room, s, pid, "pick_for_me", {}) is None:
                    changed = True
            elif s["phase"] == "vote":
                opts = self._options(s, pid)
                if opts and self.play(room, s, pid, "vote", {"choice": random.choice(opts)}) is None:
                    changed = True
        return changed

    # ---- Actions ---------------------------------------------------------------------------
    def _my_pair(self, s, pid):
        """The pairing this player is twisting, or None."""
        return next((p for p in s["pairs"] if p["twister"] == pid), None)

    def play(self, room, s, pid, action, data):
        """A player's answer, twist, Pick for me or vote (see the top of the file)."""
        data = data if isinstance(data, dict) else {}
        ph = s["phase"]
        if action in ("answer", "twist", "pick_for_me"):
            if ph == "answer" and action != "twist":
                e = s["entries"].get(pid)
                if not e:
                    return "You're dealt in from the next round."
                if s["frame"] == "picture":
                    if action == "answer":
                        try:
                            pick = int(data.get("pick"))
                        except (TypeError, ValueError):
                            return "Pick a photo."
                        if not 0 <= pick < len(e["choices"]):
                            return "Pick a photo."
                        e["text"], e["safe"] = e["choices"][pick], False
                    else:
                        e["text"], e["safe"] = random.choice(e["choices"]), True
                    return None
                if action == "answer":
                    text = clean(data.get("text"), MAX_ANSWER)
                    if not text:
                        return "Write an answer first (or press Pick for me)."
                    e["text"], e["safe"] = text, False
                else:
                    e["text"], e["safe"] = random.choice(SAFE_ANSWERS[s["frame"]]), True
                return None
            if ph == "twist" and action != "answer":
                p = self._my_pair(s, pid)
                if not p:
                    return "It's your words being twisted this time. Sit tight." if s["pile"] \
                        else "You're dealt in from the next round."
                if s["pile"]:                         # in the Pile On the twister picks the kind of context
                    frame = str(data.get("frame") or p["frame"])
                    p["frame"] = frame if frame in ORDER else p["frame"]
                if action == "twist":
                    text = clean(data.get("text"), MAX_TWIST)
                    if not text:
                        return "Write the context first (or press Pick for me)."
                    p["twist"], p["tsafe"] = text, False
                else:
                    taken = {q["twist"] for q in s["pairs"]}
                    p["twist"] = random.choice([t for t in SAFE_TWISTS[p["frame"]] if t not in taken]
                                               or SAFE_TWISTS[p["frame"]])
                    p["tsafe"] = True
                return None
            return "Writing time is over." if ph not in ("answer", "twist") else "Not that, not right now."
        if action == "laugh":                        # during the show (pairings shown so far) or the vote
            if ph not in ("show", "vote"):
                return "Save it for the reveal."
            try:
                choice = int(data.get("choice"))
            except (TypeError, ValueError):
                return "Pick one."
            seen = s["si"] + 1 if ph == "show" else len(s["pairs"])
            if not 0 <= choice < min(seen, len(s["pairs"])):
                return "Pick one."
            p = s["pairs"][choice]
            if p["twister"] == pid:
                return "Laughing at your own joke? Let the others decide."
            if pid in p["laughs"]:                    # tap again to take it back
                del p["laughs"][pid]
            else:
                p["laughs"][pid] = 1
            return None
        if action == "vote":
            if ph != "vote":
                return "There's nothing to vote on right now."
            try:
                choice = int(data.get("choice"))
            except (TypeError, ValueError):
                return "Pick one."
            if not 0 <= choice < len(s["pairs"]):
                return "Pick one."
            if s["pairs"][choice]["twister"] == pid:
                return "That one's your own work. Pick another."
            for p in s["pairs"]:                      # one vote each: voting again moves it
                p["votes"].pop(pid, None)
            s["pairs"][choice]["votes"][pid] = 1
            return None
        return "Unknown action."

    def skip(self, room, s):
        """Leader's Skip: move on from this phase now."""
        self._advance(room, s, time.time())
        return None

    def skip_label(self, room, s):
        return {"answer": "the rest of the writing time", "twist": "the rest of the writing time",
                "vote": "the vote"}.get(s.get("phase"), "ahead")

    # ---- View ------------------------------------------------------------------------------
    @staticmethod
    def _pic(pic_id):
        """A photo as the page needs it (file name and a description for screen readers)."""
        p = load_pictures().get(pic_id)
        return {"file": p["file"], "alt": p["alt"], "by": p["by"]} if p else {"file": "", "alt": "A photo", "by": ""}

    def _pair_view(self, room, s, i, pid, full):
        """One pairing as the page may see it: who twisted it, the votes and the real prompt only at the results."""
        p = s["pairs"][i]
        row = {"i": i, "frame": p["frame"], "lead": FRAMES[p["frame"]]["lead"], "twist": p["twist"],
               "answer": p["answer"], "pic": self._pic(p["answer"]) if p["frame"] == "picture" else None, "victim": p["victim"], "victimName": self._name(room, p["victim"]),
               "mine": p["twister"] == pid, "myVote": pid in p["votes"],
               "laughs": len(p["laughs"]), "myLaugh": pid in p["laughs"]}
        if full:
            row.update({"twister": p["twister"], "twisterName": self._name(room, p["twister"]),
                        "prompt": p["prompt"], "tsafe": p["tsafe"], "asafe": p["asafe"], "tpts": p["tpts"],
                        "vpts": p["vpts"], "top": p["top"], "sweep": p["sweep"],
                        "pby": self._name(room, p["pby"]) if p.get("pby") else None,
                        "voters": [self._name(room, v) for v in p["votes"]]})
        return row

    def game_view(self, room, s, pid):
        """Scoreboard and timings for all; the player's own task while writing; pairings without their secrets
        during the show and vote, in full at the results."""
        out = {"frames": {k: {"name": f["name"], "lead": f["lead"], "ask": f["ask"], "eg": f["eg"]}
                          for k, f in FRAMES.items()}, "order": ORDER,
               "custom": [{"id": c["id"], "text": c["text"], "frame": c["frame"], "mine": c["by"] == pid,
                           "by": self._name(room, c["by"])} for c in s.get("custom", [])]}
        if not s["started"]:
            return out
        now = time.time()
        ph = s["phase"]
        board = [{
            "id": p, "name": self._name(room, p), "score": s["scores"].get(p, 0),
            "online": bool(room.players.get(p, {}).get("sids")) or self.is_bot(room, p),
            "playing": room.players.get(p, {}).get("role") == "player",
            "todo": self._todo(s, p), "gained": s["gained"].get(p) if ph in ("results", "done") else None,
            "tops": s["tops"].get(p, 0),
        } for p in s["seats"]]
        board.sort(key=lambda r: -r["score"])
        out.update({
            "phase": ph, "round": s["round"], "rounds": s["rounds"], "limit": s["limit"], "pile": s["pile"],
            "picture": s["picture"],
            "frame": s["frame"], "remaining": max(0.0, round(s["until"] - now, 2)) if ph != "done" else 0,
            "board": board, "winners": s.get("winners", []), "best": s.get("best") if s["over"] else None,
            "reel": s.get("reel", []) if s["over"] else None,
            "awards": s.get("awards", []) if s["over"] else None,
            "writing": sum(1 for p in s["seats"] if self._todo(s, p)),
        })
        if ph == "answer":
            e = s["entries"].get(pid)
            out["mine"] = {"prompt": e["prompt"], "text": e["text"], "safe": e["safe"],
                           "choices": [self._pic(c) for c in e["choices"]] if "choices" in e else None,
                           "pick": e["choices"].index(e["text"]) if e.get("choices") and e["text"] in e["choices"]
                           else None} if e else None
        elif ph == "twist":
            p = self._my_pair(s, pid)
            out["mine"] = {"quote": p["answer"], "pic": self._pic(p["answer"]) if p["frame"] == "picture" else None,
                           "by": self._name(room, p["victim"]), "frame": p["frame"],
                           "text": p["twist"], "safe": p["tsafe"]} if p else None
            if s["pile"] and s["pairs"]:
                v = s["pairs"][0]
                out["pileQuote"] = {"quote": v["answer"], "by": self._name(room, v["victim"]),
                                    "me": v["victim"] == pid}
        elif ph == "show":
            out["pairs"] = [self._pair_view(room, s, i, pid, False) for i in range(min(s["si"] + 1, len(s["pairs"])))]
            out["si"] = s["si"]
            out["of"] = len(s["pairs"])
        elif ph == "vote":
            out["pairs"] = [self._pair_view(room, s, i, pid, False) for i in range(len(s["pairs"]))]
            voted = {v for p in s["pairs"] for v in p["votes"]}
            out["voted"] = len(voted)
            out["votedIds"] = [v for v in voted if v in s["seats"]]     # avatars of who's in (never what they picked)
            out["voters"] = len(self._voters(room, s))
        elif ph in ("results", "done"):
            out["pairs"] = [self._pair_view(room, s, i, pid, True) for i in range(len(s["pairs"]))]
        return out
