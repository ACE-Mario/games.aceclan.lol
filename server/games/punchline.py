"""ACE Punchline rules for live rooms.

Everyone gets prompts and writes the funniest answer they can. Each prompt goes to two players,
then everyone else votes for the answer they like best without knowing who wrote which. Votes
are worth more each round. The last round, the Last Laugh, gives one prompt to everybody, and
everyone votes for their favourite.

The Last Laugh comes in three styles (option "final"): one answer each (classic), Three of a kind (three
short answers to one list prompt) or Initials (a phrase whose words start with three given letters). In the
Last Laugh everyone picks up to three favourites in order (gold, silver, bronze), so a small group still spreads
the points and one voter can't hand the whole final to one person.

Once a game, each player may swap one of their prompts for a new one (only before either writer has answered).
Every matchup is kept for the end screen ("Every matchup") along with a few awards.

The server keeps who wrote what to itself until each matchup is revealed. Players who aren't
seated (watchers) can vote too. Prompts come from punchline/prompts.txt; the leader can also
let players add their own prompts in the lobby. {player} in a prompt becomes someone's name.
"""
import json
import os
import random
import re
import time

from .base import SeatedGame
from .util import clean          # typed text on one line, trimmed to a limit
from .paths import game_dir
from . import showbook
from .filecache import by_mtime

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PROMPTS_TXT = os.path.join(game_dir("punchline"), "prompts.txt")
SAVE_DIR = os.environ.get("ACE_PUNCHLINE_DIR") or os.path.join(SITE, "server", "saved", "punchline")
OWN_FILE = os.path.join(SAVE_DIR, "ace-custom.json")    # the ACE Custom pack (not in git)
OWN_KEY = "own"
OWN_NAME = "ACE Custom"
MAX_OWN = 1000
READY_SECONDS = 4
VOTE_SECONDS = 20
FINAL_VOTE_SECONDS = 30
REVEAL_SECONDS = 8
SCORES_SECONDS = 7
MAX_ANSWER = 80
MAX_CUSTOM = 60
POINTS = 1000                 # shared out by votes in each matchup, times the round number
SWEEP = 250                   # extra for getting every vote, times the round number
MEDALS = (300, 200, 100)      # Last Laugh picks: gold, silver, bronze (each voter hands out up to three)
FINAL_KINDS = ("classic", "three", "letters")
THREE_MAX = 40                # each of the three answers in Three of a kind
SWAPS = 1                     # prompt swaps per player per game
# Initials: letters are drawn from these (no J/K/Q/V/X/Y/Z: too hard to write funny words for), and a few
# combinations that spell something nasty are never dealt.
LETTERS = "AABBCCDDEEFFGGHHIILLMMNNOOPPRRSSSTTWW"
NO_LETTERS = {"KKK", "FAG", "NIG", "RAP", "SEX", "ASS", "TIT", "CUM", "DIK", "FML", "STD", "SOB"}
FILLERS = {"a", "an", "the", "of", "and", "to", "in", "on", "for", "with", "my", "your", "at", "by", "or", "is"}
# "Pick for me" for Initials: a stock word for each letter that can be dealt.
LETTER_WORDS = {
    "A": ["Angry", "Awkward", "Avocado", "Absolutely"], "B": ["Big", "Bald", "Banana", "Bitter"],
    "C": ["Cursed", "Crunchy", "Clown", "Chaotic"], "D": ["Damp", "Dramatic", "Dinosaur", "Dodgy"],
    "E": ["Extra", "Evil", "Emotional", "Eggs"], "F": ["Feral", "Fluffy", "Forgotten", "Fries"],
    "G": ["Goblin", "Greasy", "Gremlin", "Grumpy"], "H": ["Haunted", "Hungry", "Hamster", "Honk"],
    "I": ["Illegal", "Itchy", "Iconic", "Idiot"], "L": ["Lazy", "Lost", "Lukewarm", "Llama"],
    "M": ["Moist", "Mild", "Mystery", "Meatball"], "N": ["Naughty", "Noisy", "Nugget", "Nap"],
    "O": ["Oily", "Overdue", "Ostrich", "Oops"], "P": ["Panicking", "Pickled", "Potato", "Pigeon"],
    "R": ["Rusty", "Rogue", "Raccoon", "Regret"], "S": ["Sweaty", "Spicy", "Soggy", "Snacks"],
    "T": ["Tiny", "Toxic", "Toast", "Trouble"], "W": ["Wobbly", "Weird", "Waffle", "Whoops"],
}
# Built-in prompts for the Last Laugh styles if the [_three] / [_letters] packs in prompts.txt are missing.
THREE_DEFAULT = ["Three things you should never say to {player}", "Three items in a villain's lunchbox",
                 "Three rejected names for a new energy drink"]
LETTERS_DEFAULT = ["ACE's new clan motto", "A new show on TV tonight", "The name of {player}'s autobiography"]
SAFETY = [                    # "Pick for me": a stock answer for half points (bots use these too)
    "My mum", "A suspiciously large potato", "Ranked anxiety", "Three raccoons in a trench coat",
    "Free Wi-Fi", "A strongly worded email", "Crying in the shower", "Absolutely nothing", "Pineapple",
    "The lag", "A haunted printer", "Uninstalling", "Jerry the bot", "Twelve energy drinks", "Mid",
    "Skill issue", "Literally just vibes", "A tax return", "The final boss of Bunnings",
    "A goose with a grudge", "Discord Nitro", "An unpaid intern", "Grandma's slipper", "Soggy toast",
    "The respawn timer", "Socks with sandals", "A participation trophy", "One (1) brain cell",
]


def load_own():
    """The ACE Custom pack: prompts the leader types in on the site, kept for every game."""
    try:
        with open(OWN_FILE, encoding="utf-8") as f:
            data = json.load(f)
        return [{"id": str(p["id"]), "text": str(p["text"])[:200]} for p in data.get("prompts", []) if p.get("text")]
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return []


def save_own(prompts):
    os.makedirs(SAVE_DIR, exist_ok=True)
    tmp = OWN_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"prompts": prompts}, f, ensure_ascii=False, indent=1)
    os.replace(tmp, OWN_FILE)
    load_packs.forget()


@by_mtime(PROMPTS_TXT, OWN_FILE)
def load_packs():
    """Read punchline/prompts.txt ([key] Name lines start a pack, then one prompt per line), plus the
    saved ACE Custom pack, which is always listed so the leader can tick it."""
    try:
        with open(PROMPTS_TXT, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except OSError:
        return {}
    packs, cur = {}, None
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        m = re.match(r"^\[(\w+)\]\s*(.*)$", line)
        if m:
            cur = packs.setdefault(m.group(1), {"name": m.group(2) or m.group(1), "prompts": []})
            continue
        if cur is not None:
            cur["prompts"].append(line[:200])
    packs = {k: p for k, p in packs.items() if p["prompts"]}
    # Packs whose key starts with "_" ([_three], [_letters]) feed the Last Laugh styles; the leader never ticks them.
    packs[OWN_KEY] = {"name": OWN_NAME, "prompts": [p["text"] for p in load_own()]}
    return packs


def tickable(packs):
    """The packs the leader can tick (everything but the hidden Last Laugh style packs)."""
    return {k: p for k, p in packs.items() if not k.startswith("_")}


def initials(text):
    """The first letters of the words in an answer, both with and without small filler words ("the", "of"...)."""
    words = re.findall(r"[A-Za-z0-9']+", text)
    full = "".join(w[0].upper() for w in words)
    short = "".join(w[0].upper() for w in words if w.lower() not in FILLERS)
    return full, short


def deal_letters():
    """Three letters for an Initials Last Laugh, never one of the nasty combinations."""
    while True:
        out = "".join(random.choice(LETTERS) for _ in range(3))
        if out not in NO_LETTERS and len(set(out)) > 1:
            return out


def same(a, b):
    n = lambda t: re.sub(r"[^a-z0-9]", "", t.lower())
    return bool(a and b) and n(a) == n(b)


class Punchline(SeatedGame):
    id = "punchline"
    name = "ACE Punchline"
    min_players = 3
    max_players = 12
    late_join = True              # sit down mid-game: you get prompts from the next round
    bots = True
    multi = ("pack",)
    lobby_text = "Take a seat to play. Everyone writes answers to prompts, then votes for the funniest."

    @property
    def options(self):
        packs = tickable(load_packs())
        choices = [(k, f"{p['name']} ({len(p['prompts'])})" if k != OWN_KEY else f"{OWN_NAME} (your saved prompts)")
                   for k, p in packs.items()]
        return {
            "pack": choices or [("none", "No prompts found")],
            "rounds": [("2", "2 rounds + Last Laugh"), ("1", "1 round + Last Laugh"), ("3", "3 rounds + Last Laugh")],
            "time": [("90", "90 seconds to write"), ("60", "60 seconds"), ("120", "120 seconds"), ("150", "150 seconds")],
            "custom": [("on", "Use prompts players add"), ("off", "Only the built-in prompts")],
            "final": [("classic", "Last Laugh: one answer each"), ("three", "Last Laugh: Three of a kind"),
                      ("letters", "Last Laugh: Initials"), ("mix", "Last Laugh: surprise me")],
        }

    def new_state(self, options=None, old=None):
        s = super().new_state(options, old)
        s["custom"] = list(old.get("custom", [])) if old else []     # players' own prompts stay for the next game
        return s

    # ---- Lobby: players' own prompts ---------------------------------------------------------
    def handle(self, room, pid, action, data):
        s = room.state
        if action == "add_prompt":
            text = clean(data.get("text"), 160)
            if len(text) < 3:
                return "Write a prompt first."
            if len(s["custom"]) >= MAX_CUSTOM:
                return f"There are already {MAX_CUSTOM} player prompts."
            if any(same(text, c["text"]) for c in s["custom"]):
                return "That prompt is already in."
            s["custom"].append({"id": "c" + "".join(random.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(8)),
                                "text": text, "by": pid})
            return None
        if action in ("pack_add", "pack_edit", "pack_remove"):
            if not room.is_host(pid):
                return f"Only the leader can change the {OWN_NAME} pack."
            return self._edit_own(action, data)
        if action == "remove_prompt":
            c = next((c for c in s["custom"] if c["id"] == data.get("id")), None)
            if not c:
                return "That prompt has gone already."
            if c["by"] != pid and not room.is_host(pid):
                return "Only whoever wrote it (or the leader) can remove a prompt."
            s["custom"].remove(c)
            return None
        return super().handle(room, pid, action, data)

    def _edit_own(self, action, data):
        own = load_own()
        if action == "pack_add":                     # one prompt per line, so a whole list can be pasted in
            lines = [clean(x, 200) for x in str(data.get("text") or "").splitlines()]
            lines = [x for x in lines if len(x) >= 3]
            if not lines:
                return "Type a prompt first."
            have = {re.sub(r"[^a-z0-9]", "", p["text"].lower()) for p in own}
            added = 0
            for text in lines:
                k = re.sub(r"[^a-z0-9]", "", text.lower())
                if k in have:
                    continue
                if len(own) >= MAX_OWN:
                    break
                have.add(k)
                own.append({"id": "p" + "".join(random.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(10)),
                            "text": text})
                added += 1
            if not added:
                return "Those prompts are already in the pack." if len(own) < MAX_OWN else f"The pack is full ({MAX_OWN})."
        else:
            p = next((p for p in own if p["id"] == data.get("id")), None)
            if not p:
                return "That prompt isn't in the pack any more."
            if action == "pack_remove":
                own.remove(p)
            else:
                text = clean(data.get("text"), 200)
                if len(text) < 3:
                    return "Type the prompt first."
                p["text"] = text
        try:
            save_own(own)
        except OSError as e:
            return f"Couldn't save the pack ({e.strerror or e})."
        return None

    # ---- Game flow -------------------------------------------------------------------------
    def begin(self, room, s):
        packs = load_packs()
        pick = [k for k in s["options"]["pack"].split(",") if k in tickable(packs)]
        pool = [p for k in pick for p in packs[k]["prompts"]]
        # Prompts nobody has had lately first (enough for the whole game), so a night of games doesn't repeat.
        need = len(s["seats"]) * int(s["options"]["rounds"]) + 12
        pool = showbook.fresh("punchline", pool, key=lambda p: p.lower(), want=need)
        if s["options"]["custom"] == "on":
            pool += [c["text"] for c in s["custom"]]
        if len(pool) < 2:
            if pick == [OWN_KEY]:
                return f"The {OWN_NAME} pack needs at least 2 prompts. Add some in the lobby first."
            return "There aren't enough prompts. Tick another pack or add some of your own."
        random.shuffle(pool)
        s.update({
            "pool": pool, "next": 0, "round": 0, "rounds": int(s["options"]["rounds"]),
            "limit": int(s["options"]["time"]), "scores": {pid: 0 for pid in s["seats"]},
            "phase": "ready", "until": time.time() + READY_SECONDS, "matches": [], "mi": -1,
            "final": None, "gained": {}, "wins": {}, "bot_due": {},
            "swaps": {}, "history": [], "awards": [], "kind": self._final_kind(s),
        })
        self._log(s, f"ACE Punchline: {s['rounds']} round{'s' if s['rounds'] > 1 else ''} and the Last Laugh. "
                     f"Get your jokes ready!", "go")
        return None

    def joined(self, room, s, pid):
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
            s["scores"].setdefault(pid, 0)
            self._log(s, f"{room.players[pid]['name']} joined. They'll get prompts next round.")

    def _name(self, room, pid):
        return room.players.get(pid, {}).get("name", "Someone")

    def _writers(self, room, s):
        """Seated players who are still playing: they get prompts this round."""
        return [pid for pid in s["seats"] if room.players.get(pid, {}).get("role") == "player"]

    def _prompt(self, room, s, avoid):
        """The next prompt from the pool (it starts again, reshuffled, if a long game uses them all).
        {player} becomes someone in the game, not one of the people answering if possible."""
        if s["next"] >= len(s["pool"]):
            random.shuffle(s["pool"])
            s["next"] = 0
        text = s["pool"][s["next"]]
        s["next"] += 1
        showbook.mark("punchline", [text.lower()])
        return self._fill(room, s, text, avoid)

    def _fill(self, room, s, text, avoid):
        """{player} becomes the name of someone in the game (not one of the writers, if there's anyone else)."""
        names = [q for q in s["seats"] if q not in avoid] or list(s["seats"])
        while "{player}" in text:
            text = text.replace("{player}", self._name(room, random.choice(names)), 1)
        return text

    def _final_kind(self, s):
        k = s["options"].get("final", "classic")
        return random.choice(FINAL_KINDS) if k == "mix" else (k if k in FINAL_KINDS else "classic")

    def _final_prompt(self, room, s):
        """The Last Laugh's prompt, from the hidden pack for its style (or the normal pool for classic)."""
        kind = s.get("kind", "classic")
        if kind == "classic":
            return self._prompt(room, s, [])
        packs = load_packs()
        key, fallback = ("_three", THREE_DEFAULT) if kind == "three" else ("_letters", LETTERS_DEFAULT)
        pool = (packs.get(key) or {}).get("prompts") or fallback
        text = showbook.fresh("punchline", list(pool), key=lambda p: p.lower(), want=1)[0] if pool else fallback[0]
        showbook.mark("punchline", [text.lower()])
        return self._fill(room, s, text, [])

    def _start_round(self, room, s, now):
        s["round"] += 1
        writers = self._writers(room, s)
        random.shuffle(writers)
        s["gained"] = {}
        if s["round"] > s["rounds"]:                         # the Last Laugh
            s["phase"] = "final_write"
            s["until"] = now + s["limit"]
            kind = s.get("kind", "classic")
            s["final"] = {"prompt": self._final_prompt(room, s), "authors": writers, "ans": {}, "safe": [],
                          "order": [], "votes": {}, "pts": {}, "kind": kind,
                          "letters": deal_letters() if kind == "letters" else ""}
            s["matches"] = []
            how = {"three": " Three of a kind: write three answers.",
                   "letters": f" Initials: every word starts with {'. '.join(s['final']['letters'])}."}.get(kind, "")
            self._log(s, "The Last Laugh! One prompt for everyone." + how, "go")
            return
        # Each player answers two prompts, each against a different player (a ring: 1v2, 2v3 ... nv1).
        n = len(writers) if len(writers) >= 2 else 0     # one writer can't be matched against themselves
        s["matches"] = []
        for i in range(n):
            pair = [writers[i], writers[(i + 1) % n]]
            s["matches"].append({"prompt": self._prompt(room, s, pair), "authors": pair, "ans": {}, "safe": [],
                                 "order": [], "votes": {}, "pts": {}, "note": ""})
        s["mi"] = -1
        s["phase"] = "write"
        s["until"] = now + s["limit"]
        self._log(s, f"Round {s['round']}: write your answers! Votes are worth {s['round']}x this round.", "go")

    def _todo(self, s, pid):
        """How many prompts this player still has to answer."""
        if s["phase"] == "final_write":
            f = s["final"]
            return int(pid in f["authors"] and pid not in f["ans"])
        if s["phase"] == "write":
            return sum(1 for m in s["matches"] if pid in m["authors"] and pid not in m["ans"])
        return 0

    def _all_written(self, room, s):
        waiting = [pid for pid in self._writers(room, s) if self.present(room, pid)]
        return all(self._todo(s, pid) == 0 for pid in waiting)

    def _voters(self, room, s, authors):
        """Online people (seated or watching) who may vote: anyone who didn't write an answer."""
        return [pid for pid, p in room.players.items()
                if pid not in authors and self.present(room, pid) and not p.get("spectator")
                and (p.get("role") == "player" or not p.get("bot"))]

    def _next_match(self, room, s, now):
        s["mi"] += 1
        while s["mi"] < len(s["matches"]):
            m = s["matches"][s["mi"]]
            a, b = m["authors"]
            have = [p for p in (a, b) if m["ans"].get(p)]
            m["order"] = random.sample([a, b], 2)
            if len(have) == 2 and same(m["ans"][a], m["ans"][b]):
                m["note"] = "jinx"
                self._reveal(room, s, now)
                return
            if len(have) < 2:
                m["note"] = "walkover" if have else "empty"
                if not have:                  # nobody answered: nothing to show, move straight on
                    s["mi"] += 1
                    continue
                self._reveal(room, s, now)
                return
            s["phase"] = "vote"
            s["until"] = now + VOTE_SECONDS
            s["vote_at"] = now
            return
        self._scores(room, s, now)

    def _add(self, s, pid, pts):
        s["scores"][pid] = s["scores"].get(pid, 0) + pts
        s["gained"][pid] = s["gained"].get(pid, 0) + pts

    def _reveal(self, room, s, now):
        m = s["matches"][s["mi"]]
        r = s["round"]
        a, b = m["authors"]
        s["phase"] = "reveal"
        s["until"] = now + REVEAL_SECONDS
        if m["note"] == "jinx":
            s.setdefault("jinxes", []).extend([a, b])
            self._remember(room, s, m, None)
            self._log(s, f"Jinx! {self._name(room, a)} and {self._name(room, b)} wrote the same thing. No points.")
            return
        if m["note"] == "walkover":
            win = a if m["ans"].get(a) else b
            pts = POINTS * r // 2 // (2 if win in m["safe"] else 1)
            m["pts"] = {win: pts}
            self._add(s, win, pts)
            self._remember(room, s, m, win)
            self._log(s, f"{self._name(room, win)} wins by walkover (+{pts}).")
            return
        votes = {p: 0 for p in (a, b)}
        for v in m["votes"].values():
            votes[v] = votes.get(v, 0) + 1
        total = sum(votes.values())
        for p in (a, b):
            pts = round(POINTS * r * votes[p] / total) if total else 0
            if total and votes[p] == total:
                pts += SWEEP * r
            if p in m["safe"]:
                pts //= 2
            m["pts"][p] = pts
            self._add(s, p, pts)
        win = (a if votes[a] > votes[b] else b) if total and votes[a] != votes[b] else None
        if win and votes[win] == total and total > 1:
            s.setdefault("sweeps", []).append(win)
        self._remember(room, s, m, win)
        if win:
            s["wins"][win] = s["wins"].get(win, 0) + 1
            self._keep_line(room, s, m["prompt"], win, m["ans"].get(win), votes[win], total, win in m["safe"])
            sweep = " Clean sweep!" if votes[win] == total and total > 1 else ""
            self._log(s, f"{self._name(room, win)} took it {votes[win]} to {total - votes[win]}.{sweep}", "good")
        elif total:
            self._log(s, f"{self._name(room, a)} and {self._name(room, b)} tied {votes[a]} each.")
        else:
            self._log(s, "Nobody voted on that one.")

    def _remember(self, room, s, m, win, final=False):
        """Keep a finished matchup (or the Last Laugh) for the end screen's "Every matchup" recap."""
        rows = []
        for q in m["order"] or m["authors"]:
            if not m["ans"].get(q):
                continue
            if final:
                picks = [v.index(q) for v in m["votes"].values() if q in v]
                votes = len(picks)
            else:
                picks, votes = [], sum(1 for v in m["votes"].values() if v == q)
            rows.append({"name": self._name(room, q), "id": q, "text": m["ans"][q], "votes": votes,
                         "medals": [picks.count(i) for i in range(3)] if final else None,
                         "pts": m["pts"].get(q, 0), "safe": q in m["safe"], "win": q == win})
        if final:
            rows.sort(key=lambda x: -x["pts"])
        s.setdefault("history", []).append({"prompt": m["prompt"], "round": s.get("round", 0), "note": m.get("note", ""),
                                            "final": final, "kind": m.get("kind", ""), "answers": rows})

    def _keep_line(self, room, s, prompt, pid, text, votes, total, safe):
        """Remember a winning answer for the Line of the Night and the Hall of Laughs (people only, no Pick for me)."""
        if safe or not text or self.is_bot(room, pid):
            return
        s.setdefault("lines", []).append({"prompt": prompt, "text": text, "name": self._name(room, pid),
                                          "votes": votes, "total": total, "round": s.get("round", 0)})

    def _scores(self, room, s, now):
        s["phase"] = "scores"
        s["until"] = now + SCORES_SECONDS

    def _picks(self, s, pid):
        """How many favourites this person picks in the Last Laugh: up to three, never their own answer."""
        f = s["final"]
        return min(len(MEDALS), sum(1 for q in f["order"] if q != pid))

    def _final_vote(self, room, s, now):
        f = s["final"]
        have = [p for p in f["authors"] if f["ans"].get(p)]
        f["order"] = random.sample(have, len(have))
        if len(have) < 2:
            self._final_reveal(room, s, now)
            return
        s["phase"] = "final_vote"
        s["until"] = now + FINAL_VOTE_SECONDS
        s["vote_at"] = now

    def _final_reveal(self, room, s, now):
        f = s["final"]
        s["phase"] = "final_reveal"
        s["until"] = now + REVEAL_SECONDS + 2
        s["gained"] = {}
        # Each voter's picks are in order: gold, silver, bronze.
        raw = {p: 0 for p in f["order"]}
        for picks in f["votes"].values():
            for i, q in enumerate(picks[:len(MEDALS)]):
                if q in raw:
                    raw[q] += MEDALS[i]
        for p in f["order"]:
            pts = raw[p] // 2 if p in f["safe"] else raw[p]
            f["pts"][p] = pts
            self._add(s, p, pts)
        # The winner is whoever scored most once "Pick for me" answers are halved (what the screen shows).
        top = max(f["pts"].values()) if f["pts"] else 0
        best = [p for p, v in f["pts"].items() if v == top] if top else []
        self._remember(room, s, f, best[0] if len(best) == 1 else None, final=True)
        if best:
            self._log(s, f"Last Laugh: {' and '.join(self._name(room, p) for p in best)} "
                         f"{'take' if len(best) > 1 else 'takes'} it with {top:,} points.", "good")
            if len(best) == 1:
                golds = sum(1 for v in f["votes"].values() if v and v[0] == best[0])
                self._keep_line(room, s, f["prompt"], best[0], f["ans"].get(best[0]), golds, len(f["votes"]),
                                best[0] in f["safe"])

    def _end(self, room, s):
        s["phase"] = "done"
        ranked = sorted(s["seats"], key=lambda p: -s["scores"].get(p, 0))
        top = s["scores"].get(ranked[0], 0) if ranked else 0
        winners = [p for p in ranked if s["scores"].get(p, 0) == top]
        s["winners"] = winners
        names = " and ".join(self._name(room, p) for p in winners)
        showbook.save_show("punchline", room, s, {p: s["scores"].get(p, 0) for p in s["seats"]},
                           winners if top > 0 else [])
        # The Line of the Night: the answer that won its vote most convincingly (then by most votes).
        lines = sorted(s.get("lines", []), key=lambda x: (x["votes"] / max(1, x["total"]), x["votes"], x["round"]),
                       reverse=True)
        s["night"] = lines[0] if lines else None
        s["awards"] = self._awards(room, s)
        try:
            showbook.add_laughs("punchline", [x for x in lines[:3] if x["total"] >= 2 or len(lines) == 1])
        except Exception:
            pass
        self.finish(s, winners[0] if winners else None,
                    f"{names} {'win' if len(winners) > 1 else 'wins'} with {top:,} points!" if winners else "Game over.")

    def _awards(self, room, s):
        """A few end-of-show awards, worked out from every matchup. People only (bots don't get awards)."""
        people = [p for p in s["seats"] if not self.is_bot(room, p)]
        votes, safes = {p: 0 for p in people}, {p: 0 for p in people}
        for h in s.get("history", []):
            for a in h["answers"]:
                if a["id"] in votes:
                    votes[a["id"]] += a["votes"]
                    safes[a["id"]] += int(a["safe"])
        out = []

        got = {}                                   # awards each person has, so one person doesn't take them all

        def best(counts, title, why, least=1):
            top = max(counts.values()) if counts else 0
            who = [p for p, c in counts.items() if c == top]
            if top >= least and len(who) == 1 and got.get(who[0], 0) < 2:
                got[who[0]] = got.get(who[0], 0) + 1
                out.append({"title": title, "name": self._name(room, who[0]), "why": why(top)})

        best(votes, "Crowd favourite", lambda n: f"{n} vote{'s' if n != 1 else ''} across the night")
        sw = {p: s.get("sweeps", []).count(p) for p in people}
        best(sw, "Clean sweeper", lambda n: f"{n} clean sweep{'s' if n != 1 else ''}")
        wins = {p: s["wins"].get(p, 0) for p in people}
        best(wins, "Head-to-head champ", lambda n: f"won {n} matchup{'s' if n != 1 else ''}", least=2)
        best(safes, "Safety net", lambda n: f"pressed Pick for me {n} time{'s' if n != 1 else ''}")
        jx = [p for p in dict.fromkeys(s.get("jinxes", [])) if p in votes]
        if jx:
            out.append({"title": "Great minds", "name": " and ".join(self._name(room, p) for p in jx[:2]),
                        "why": "jinxed: wrote the very same answer"})
        return out[:5]

    def _advance(self, room, s, now):
        """Move on from the current phase (time's up, everyone's done, or the leader skipped)."""
        ph = s["phase"]
        if ph == "ready":
            self._start_round(room, s, now)
        elif ph == "write":
            self._log(s, "Pens down! Time to vote.")
            self._next_match(room, s, now)
        elif ph == "vote":
            self._reveal(room, s, now)
        elif ph == "reveal":
            self._next_match(room, s, now)
        elif ph == "scores":
            self._start_round(room, s, now)
        elif ph == "final_write":
            self._final_vote(room, s, now)
        elif ph == "final_vote":
            self._final_reveal(room, s, now)
        elif ph == "final_reveal":
            self._end(room, s)

    def tick(self, room, now):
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
        if ph in ("write", "final_write"):
            done = self._all_written(room, s)
        elif ph == "vote":
            m = s["matches"][s["mi"]]
            voters = self._voters(room, s, m["authors"])
            # Nobody who could vote is here (two writers left and no watchers): don't sit out the vote clock.
            done = all(v in m["votes"] for v in voters) if voters else now - s.get("vote_at", now) > 3
        elif ph == "final_vote":
            f = s["final"]
            voters = [p for p in self._voters(room, s, []) if self._picks(s, p)]
            # Done once everyone has handed out all their picks.
            done = all(len(f["votes"].get(v, [])) >= self._picks(s, v) for v in voters) if voters \
                else now - s.get("vote_at", now) > 3
        if now >= s["until"] or done:
            self._advance(room, s, now)
            return True
        return changed

    # ---- Bots ------------------------------------------------------------------------------
    def _bots(self, room, s, now):
        """Bots answer with a stock answer a few seconds in, and vote at random."""
        changed = False
        due = s["bot_due"]
        key = f"{s['phase']}/{s['round']}/{s['mi']}"
        for pid, p in room.players.items():
            if not p.get("bot"):
                continue
            when = due.get(pid)
            if not when or when[0] != key:
                due[pid] = [key, now + random.uniform(2, 6)]
                continue
            if now < when[1]:
                continue
            if self.play(room, s, pid, "pick_for_me", {"all": True}) is None:
                changed = True
            elif self._bot_vote(room, s, pid) is None:
                changed = True
            due[pid] = [key, float("inf")]
        return changed

    def _bot_choice(self, block, opts):
        """A bot leans towards answers a person wrote over stock "Pick for me" ones (bots can't read jokes)."""
        real = [i for i in opts if block["order"][i] not in block["safe"]]
        return random.choice(real if real and random.random() < 0.75 else opts)

    def _bot_vote(self, room, s, pid):
        if s["phase"] == "vote":
            m = s["matches"][s["mi"]]
            if pid in m["authors"]:
                return "no"
            return self.play(room, s, pid, "vote", {"choice": self._bot_choice(m, [0, 1])})
        if s["phase"] == "final_vote":
            f = s["final"]
            opts = [i for i, q in enumerate(f["order"]) if q != pid]
            err = "no"
            for _ in range(self._picks(s, pid)):
                left = [i for i in opts if f["order"][i] not in f["votes"].get(pid, [])]
                if not left:
                    break
                err = self.play(room, s, pid, "vote", {"choice": self._bot_choice(f, left)})
            return err
        return "no"

    # ---- Actions ---------------------------------------------------------------------------
    def _my_matches(self, s, pid):
        if s["phase"] == "final_write":
            return [s["final"]] if pid in s["final"]["authors"] else []
        if s["phase"] == "write":
            return [m for m in s["matches"] if pid in m["authors"]]
        return []

    def play(self, room, s, pid, action, data):
        if action in ("answer", "pick_for_me"):
            mine = self._my_matches(s, pid)
            if not mine:
                return "You have no prompts to answer right now." if s["phase"] in ("write", "final_write") \
                    else "Writing time is over."
            if action == "pick_for_me" and data.get("all"):
                targets = [m for m in mine if pid not in m["ans"]]
                if not targets:
                    return "Nothing left to answer."
            else:
                try:
                    k = int(data.get("prompt", 0))
                except (TypeError, ValueError):
                    return "Pick a prompt."
                if not 0 <= k < len(mine):
                    return "Pick a prompt."
                targets = [mine[k]]
            for m in targets:
                kind = m.get("kind", "classic")
                if action == "answer":
                    text, err = self._read_answer(m, kind, data)
                    if err:
                        return err
                    if pid in m["safe"]:
                        m["safe"].remove(pid)
                else:
                    text = self._stock_answer(m, kind)
                    if pid not in m["safe"]:
                        m["safe"].append(pid)
                m["ans"][pid] = text
            return None
        if action == "swap":
            return self._swap(room, s, pid, data)
        if action == "vote":
            try:
                choice = int(data.get("choice"))
            except (TypeError, ValueError):
                return "Pick an answer."
            if s["phase"] == "vote":
                m = s["matches"][s["mi"]]
                if pid in m["authors"]:
                    return "You wrote one of these. Sit back and enjoy it."
                if not 0 <= choice < 2:
                    return "Pick an answer."
                m["votes"][pid] = m["order"][choice]
                return None
            if s["phase"] == "final_vote":
                f = s["final"]
                if not 0 <= choice < len(f["order"]):
                    return "Pick an answer."
                q = f["order"][choice]
                if q == pid:
                    return "You can't vote for your own answer."
                # Tapping an answer gives it your next medal (gold, then silver, then bronze); tapping one you
                # already picked takes the medal back. With every medal given, a new tap moves the last one.
                picks = list(f["votes"].get(pid, []))
                if q in picks:
                    picks.remove(q)
                elif len(picks) < self._picks(s, pid):
                    picks.append(q)
                elif picks:
                    picks[-1] = q
                if picks:
                    f["votes"][pid] = picks
                else:
                    f["votes"].pop(pid, None)
                return None
            return "There's nothing to vote on right now."
        return "Unknown action."

    def _read_answer(self, m, kind, data):
        """A typed answer, checked against the Last Laugh style. Returns (text, error)."""
        if kind == "three":
            parts = data.get("parts")
            if not isinstance(parts, list):              # one line typed (e.g. from a chest menu): split it up
                parts = re.split(r"\s*(?:/|\n|;|,)\s*", str(data.get("text") or ""))
            parts = [clean(p, THREE_MAX) for p in parts[:3]]
            parts = [p for p in parts if p]
            if len(parts) < 3:
                return None, "Write all three answers (or press Pick for me)."
            return "\n".join(parts), None
        text = clean(data.get("text"), MAX_ANSWER)
        if not text:
            return None, "Write an answer first (or press Pick for me)."
        if kind == "letters":
            want = m.get("letters", "")
            full, short = initials(text)
            if want and want not in (full, short):
                return None, f"Start each word with {'. '.join(want)}. (you wrote {'. '.join(full) or 'nothing'})"
        return text, None

    def _stock_answer(self, m, kind):
        """The "Pick for me" answer: a stock line, three of them, or stock words for the letters."""
        taken = {v.lower() for v in m["ans"].values()}
        if kind == "three":
            return "\n".join(random.sample(SAFETY, 3))
        if kind == "letters":
            for _ in range(8):
                text = " ".join(random.choice(LETTER_WORDS.get(c, [c + "..."])) for c in m.get("letters", ""))
                if text.lower() not in taken:
                    return text
            return text
        return random.choice([t for t in SAFETY if t.lower() not in taken] or SAFETY)

    def _swap(self, room, s, pid, data):
        """Swap one of your prompts for a fresh one, once a game, while neither writer has answered it."""
        if s["phase"] != "write":
            return "You can only swap a prompt while writing (not in the Last Laugh)."
        mine = self._my_matches(s, pid)
        try:
            m = mine[int(data.get("prompt", 0))]
        except (TypeError, ValueError, IndexError):
            return "Pick a prompt."
        if s["swaps"].get(pid, 0) >= SWAPS:
            return "You've used your prompt swap this game."
        if m["ans"]:
            return "Someone has already answered that one, so it stays."
        m["prompt"] = self._prompt(room, s, m["authors"])
        m["swapped"] = m.get("swapped", 0) + 1
        s["swaps"][pid] = s["swaps"].get(pid, 0) + 1
        self._log(s, f"{self._name(room, pid)} swapped a prompt for a new one.")
        return None

    def skip(self, room, s):
        self._advance(room, s, time.time())
        return None

    def skip_label(self, room, s):
        return {"write": "the rest of the writing time", "final_write": "the rest of the writing time",
                "vote": "the vote", "final_vote": "the vote"}.get(s.get("phase"), "ahead")

    # ---- View ------------------------------------------------------------------------------
    def _answers(self, room, s, m, show):
        """The answers in a matchup, in their shuffled order; who wrote them and the votes only once shown."""
        out = []
        for q in m["order"]:
            row = {"text": m["ans"].get(q, ""), "safe": q in m["safe"] and show}
            if show:
                row.update({"by": q, "name": self._name(room, q), "pts": m["pts"].get(q, 0),
                            "voters": [self._name(room, v) for v, c in m["votes"].items() if c == q]})
            out.append(row)
        return out

    def game_view(self, room, s, pid):
        own = load_own()
        out = {"packs": {k: p["name"] for k, p in load_packs().items()},
               "own": own if room.is_host(pid) and not s["started"] else None, "ownCount": len(own),
               "custom": [{"id": c["id"], "text": c["text"], "mine": c["by"] == pid,
                           "by": self._name(room, c["by"])} for c in s.get("custom", [])],
               **showbook.view("punchline", s)}
        if not s["started"]:
            return out
        now = time.time()
        ph = s["phase"]
        board = [{
            "id": p, "name": self._name(room, p), "score": s["scores"].get(p, 0),
            "online": bool(room.players.get(p, {}).get("sids")) or self.is_bot(room, p),
            "playing": room.players.get(p, {}).get("role") == "player",
            "todo": self._todo(s, p), "gained": s["gained"].get(p) if ph in ("scores", "final_reveal", "done") else None,
            "wins": s["wins"].get(p, 0),
        } for p in s["seats"]]
        board.sort(key=lambda r: -r["score"])
        out.update({
            "phase": ph, "round": s["round"], "rounds": s["rounds"], "limit": s["limit"],
            "remaining": max(0.0, round(s["until"] - now, 2)) if ph != "done" else 0,
            "board": board, "winners": s.get("winners", []), "night": s.get("night") if s["over"] else None,
            "writing": sum(1 for p in self._writers(room, s) if self._todo(s, p)) if ph in ("write", "final_write") else 0,
        })
        out["kind"] = s.get("kind", "classic")
        if ph in ("write", "final_write"):
            out["mine"] = [{"prompt": m["prompt"], "answer": m["ans"].get(pid, ""), "safe": pid in m["safe"],
                            "kind": m.get("kind", "classic"), "letters": m.get("letters", ""),
                            "swapped": m.get("swapped", 0),
                            "canSwap": ph == "write" and not m["ans"] and s["swaps"].get(pid, 0) < SWAPS}
                           for m in self._my_matches(s, pid)]
            out["swapsLeft"] = max(0, SWAPS - s["swaps"].get(pid, 0))
        if ph in ("vote", "reveal"):
            m = s["matches"][s["mi"]]
            show = ph == "reveal"
            mine = m["votes"].get(pid)
            out["match"] = {
                "prompt": m["prompt"], "num": s["mi"] + 1, "of": len(s["matches"]), "note": m["note"],
                "answers": self._answers(room, s, m, show), "iWrote": pid in m["authors"],
                "myVote": m["order"].index(mine) if mine in m["order"] else None,
                "voted": len(m["votes"]), "voters": len(self._voters(room, s, m["authors"])),
            }
        if ph in ("final_vote", "final_reveal", "done") and s["final"]:
            f = s["final"]
            show = ph != "final_vote"
            picks = f["votes"].get(pid, [])
            answers = []
            for i, q in enumerate(f["order"]):
                row = {"text": f["ans"].get(q, ""), "safe": q in f["safe"] and show, "own": q == pid}
                if show:
                    given = [(v, lst.index(q)) for v, lst in f["votes"].items() if q in lst]
                    row.update({"by": q, "name": self._name(room, q), "pts": f["pts"].get(q, 0),
                                "voters": [self._name(room, v) for v, _ in sorted(given, key=lambda x: x[1])],
                                "medals": [sum(1 for _, k in given if k == j) for j in range(len(MEDALS))]})
                answers.append(row)
            voters = [p for p in self._voters(room, s, []) if self._picks(s, p)]
            out["final"] = {
                "prompt": f["prompt"], "answers": answers, "kind": f.get("kind", "classic"),
                "letters": f.get("letters", ""), "medals": list(MEDALS),
                # myVote (first pick) stays for older screens and the chest menus; myVotes is every pick in order.
                "myVote": f["order"].index(picks[0]) if picks and picks[0] in f["order"] else None,
                "myVotes": [f["order"].index(q) for q in picks if q in f["order"]],
                "myPicks": self._picks(s, pid),
                "voted": sum(1 for v in voters if len(f["votes"].get(v, [])) >= self._picks(s, v)),
                "voters": len(voters),
            }
        if s["over"]:
            out["history"] = s.get("history", [])
            out["awards"] = s.get("awards", [])
        return out
