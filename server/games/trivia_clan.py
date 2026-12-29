"""Clan Trivia's "ACE Clan (live stats)" pack: questions written on the spot from the clan's own League stats.

Everything comes from the clan stats API on this PC (the RIOT API, riot.aceclan.lol/v1):
    /v1/members   who is in ACE: solo queue rank, summoner level, top mastery champions, VALORANT rank
    /v1/stats     clan records (most kills in a game...), the who's-best-at-what table, bans, milestones,
                  pairs that kill together, roles

So the questions are about the people playing: "Who holds ACE's record for most kills in one game?",
"Which champion has Dan got the most mastery points on?", "How many pentakills has ACE got in total?".
They change as the stats change (asked again at most every REFRESH_SECONDS), so the pack never goes stale.

    pack = ClanPack()          # one per server (trivia.py keeps it)
    pack.warm()                # start fetching in the background (never waits)
    pack.get()                 # {"choice": [{"q", "right", "wrong"}], "number": [{"q", "answer", "unit"}],
                               #  "at": when it was built} or None while there's nothing yet
    pack.status()              # "ready" / "loading" / "off" (the API isn't answering) for the lobby

Tests (and the cloud, which can't reach the PC) can point ACE_TRIVIA_CLAN_FILES at a folder holding
members.json and stats.json (copies of the two answers) instead of asking the API.
"""
import json
import os
import random
import threading
import time
import urllib.request

CLAN_API = os.environ.get("ACE_CLAN_API", "http://127.0.0.1:5080")    # same default as the Hangout's
FILES = os.environ.get("ACE_TRIVIA_CLAN_FILES")                         # test stand-in for the API
REFRESH_SECONDS = 10 * 60          # ask the API again at most this often
RETRY_SECONDS = 60                 # after a failed ask, wait this long before trying again
TIMEOUT = 20

ROLE_NAMES = {"TOP": "Top", "JUNGLE": "Jungle", "MIDDLE": "Mid", "BOTTOM": "Bot", "UTILITY": "Support"}
TIERS = ["Iron", "Bronze", "Silver", "Gold", "Platinum", "Emerald", "Diamond", "Master", "Grandmaster", "Challenger"]
VAL_TIERS = ["Iron", "Bronze", "Silver", "Gold", "Platinum", "Diamond", "Ascendant", "Immortal", "Radiant"]

# Records (best single game): how to ask "who" and, for counts, "how many". Keys are /v1/stats record keys.
# (who-question phrase, number question or None, unit, value -> number shown/asked)
MINUTES = lambda v: round(v / 60)
RECORDS = {
    "kills":       ("most kills in one game", "What is ACE's record for most kills in one game?", "kills", None),
    "deaths":      ("most deaths in one game", "What is ACE's record for most deaths in one game?", "deaths", None),
    "assists":     ("most assists in one game", "What is ACE's record for most assists in one game?", "assists", None),
    "damage":      ("most damage to champions in one game", None, "damage", None),
    "cs":          ("most CS in one game", "What is ACE's record for most CS (minions and monsters) in one game?", "CS", None),
    "csPerMin":    ("best CS per minute in a game", None, "CS a minute", None),
    "gold":        ("most gold in one game", None, "gold", None),
    "vision":      ("highest vision score in one game", "What is ACE's record vision score in one game?", "vision score", None),
    "kda":         ("best KDA in one game", None, "KDA", None),
    "longest":     ("the longest game", "How many minutes did ACE's longest ever game last?", "minutes", MINUTES),
    "shortestWin": ("the fastest win", "How many minutes did ACE's fastest win take?", "minutes", MINUTES),
    "taken":       ("most damage taken in one game", None, "damage taken", None),
    "healShield":  ("most healing and shielding for the team in one game", None, "healing", None),
    "pings":       ("most pings in one game", "What is ACE's record for most pings in one game?", "pings", None),
    "timeDead":    ("the longest time spent dead in one game", "In ACE's record game for time spent dead, how many minutes were they dead?", "minutes", MINUTES),
    "spree":       ("the biggest killing spree", "What is ACE's biggest ever killing spree (kills without dying)?", "kills", None),
    "casts":       ("most abilities cast in one game", "What is ACE's record for most abilities cast in one game?", "casts", None),
    "crit":        ("the biggest critical strike", "What is ACE's biggest ever critical strike (damage)?", "damage", None),
    "ccDealt":     ("most crowd control dealt in one game", None, "seconds", None),
    "soloKills":   ("most solo kills in one game", "What is ACE's record for most solo kills in one game?", "solo kills", None),
    "comeback":    ("the biggest comeback (most gold behind and still won)", "In ACE's biggest comeback, how much gold were they behind?", "gold", None),
    "throw":       ("the biggest throw (most gold ahead and still lost)", "In ACE's biggest throw, how much gold were they ahead?", "gold", None),
}

# The who's-best table: what to ask about whoever has the HIGHEST number in each column, then the LOWEST
# (None = don't ask that end). Written by number, not by "best", so lower-is-better columns read right too.
BOARDS = {
    "winRate":           ("has the highest win rate", "has the lowest win rate"),
    "kda":               ("has the best KDA", "has the worst KDA"),
    "csPerMin":          ("farms the most CS per minute", "farms the fewest CS per minute"),
    "damageShare":       ("does the biggest share of their team's damage", "does the smallest share of their team's damage"),
    "killParticipation": ("has the highest kill participation", "has the lowest kill participation"),
    "per1000Gold":       ("does the most damage per 1,000 gold", None),
    "visionPerMin":      ("has the most vision score per minute", "has the least vision score per minute"),
    "firstBlood":        ("is in on first blood most often", None),
    "deathsBefore10":    ("dies the most before 10 minutes", "dies the least before 10 minutes"),
    "laneGold15":        ("has the biggest lane gold lead at 15 minutes", "is furthest behind in lane gold at 15 minutes"),
    "throwRate":         ("throws the most (loses most often when ahead at 15)", "throws the least (loses least often when ahead at 15)"),
    "comebackRate":      ("comes back the most (wins most often when behind at 15)", None),
    "dragon":            ("is in on the most dragons", None),
    "pings":             ("pings the most per game", "pings the least per game"),
    "timeDeadShare":     ("spends the biggest share of the game dead", "spends the smallest share of the game dead"),
    "pool":              ("plays the most different champions", "plays the fewest different champions (one-trick energy)"),
    "bestWin":           ("has the longest win streak", None),
}


def short(name):
    """'ACE Mario' -> 'Mario' (everyone's in ACE, so the tag only takes up room)."""
    name = str(name or "").strip()
    return name[4:] if name.lower().startswith("ace ") else name


def nice(v):
    """A number as people say it: 1,234 / 9.8 / 32."""
    if isinstance(v, float) and not v.is_integer():
        return f"{v:,.1f}".rstrip("0").rstrip(".") if abs(v) < 100 else f"{round(v):,}"
    return f"{int(v):,}"


def pick_wrong(right, pool, n=3, rng=random):
    """Up to n wrong answers from pool: different from the right one and from each other (case-blind)."""
    seen = {str(right).lower()}
    out = []
    pool = list(pool)
    rng.shuffle(pool)
    for p in pool:
        k = str(p).lower()
        if p and k not in seen:
            seen.add(k)
            out.append(str(p))
        if len(out) >= n:
            break
    return out


def rank_score(solo):
    """{"rank": "Gold 2"} -> a number to sort by (higher = better), None for unranked / odd ranks."""
    parts = str((solo or {}).get("rank") or "").split() if isinstance(solo, dict) else []
    if not parts or parts[0] not in TIERS:
        return None
    div = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 0
    return TIERS.index(parts[0]) * 10 - div          # Gold 1 (-1) beats Gold 2 (-2)


def near_ranks(rank, tiers, rng=random):
    """Three believable wrong ranks next to `rank` ('Gold 2' -> 'Gold 1', 'Gold 3', 'Platinum 4'...)."""
    parts = str(rank).split()
    if not parts or parts[0] not in tiers:
        return []
    t = tiers.index(parts[0])
    div = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else None
    out = []
    for dt in (-1, 0, 1):
        tt = t + dt
        if not 0 <= tt < len(tiers):
            continue
        if div is None:
            out.append(tiers[tt])
            continue
        for d in (1, 2, 3, 4) if tiers is TIERS else (1, 2, 3):
            out.append(f"{tiers[tt]} {d}")
    return pick_wrong(rank, out, 3, rng)


def build(members_raw, stats, rng=random):
    """The two API answers -> {"choice": [...], "number": [...]}. Anything missing is skipped, never an error."""
    roster = members_raw if isinstance(members_raw, list) else (members_raw or {}).get("members", [])
    roster = [m for m in roster if isinstance(m, dict) and m.get("name")]
    by_riot = {m.get("riotId"): short(m["name"]) for m in roster if m.get("riotId")}
    by_id = {m.get("id"): short(m["name"]) for m in roster if m.get("id")}
    name_of = lambda r: by_id.get(r.get("member")) or by_riot.get(r.get("riotId")) or short(str(r.get("riotId", "")).split("#")[0])
    stats = stats if isinstance(stats, dict) else {}
    leaguers = [m for m in roster if isinstance(m.get("league"), dict)]
    league_names = [short(m["name"]) for m in leaguers]
    choice, number = [], []

    def ask(q, right, wrong):
        if right and len(wrong) >= 1:
            choice.append({"q": q[:300], "right": str(right)[:120], "wrong": [str(w)[:120] for w in wrong[:3]]})

    def ask_num(q, answer, unit):
        if answer is not None:
            number.append({"q": q[:300], "answer": float(answer), "unit": unit or "points"})

    # ---- Clan records -------------------------------------------------------------------------------------
    records = [r for r in stats.get("records") or [] if isinstance(r, dict) and r.get("key") in RECORDS]
    rec_champs = [(r.get("champ") or {}).get("name") for r in records]
    for r in records:
        phrase, num_q, unit, conv = RECORDS[r["key"]]
        who = name_of(r)
        champ = (r.get("champ") or {}).get("name")
        value = r.get("value")
        if value is None:
            continue
        shown = conv(value) if conv else value
        ask(f"Who holds ACE's record for {phrase}?", who, pick_wrong(who, league_names, rng=rng))
        if champ:
            mains = [c.get("name") for m in leaguers for c in (m["league"].get("topChamps") or [])]
            ask(f"{who} holds ACE's record for {phrase}: {nice(shown)} {unit}. Which champion were they playing?",
                champ, pick_wrong(champ, rec_champs + mains, rng=rng))
        if num_q:
            ask_num(num_q, shown, unit)

    # ---- Who's best (and worst) at what --------------------------------------------------------------------
    for b in stats.get("leaderboard") or []:
        if not isinstance(b, dict) or b.get("key") not in BOARDS:
            continue
        rows = [r for r in b.get("rows") or [] if isinstance(r, dict) and isinstance(r.get("value"), (int, float))]
        if len(rows) < 3:
            continue
        rows.sort(key=lambda r: r["value"], reverse=True)
        top_phrase, low_phrase = BOARDS[b["key"]]
        names = [name_of(r) for r in rows]
        # Only ask when the top (or bottom) is clear: a tie would make two answers right.
        if top_phrase and rows[0]["value"] != rows[1]["value"]:
            ask(f"Who in ACE {top_phrase}?", names[0], pick_wrong(names[0], names[1:], rng=rng))
        if low_phrase and rows[-1]["value"] != rows[-2]["value"]:
            ask(f"Who in ACE {low_phrase}?", names[-1], pick_wrong(names[-1], names[:-1], rng=rng))
        if b["key"] == "bestWin":
            ask_num(f"What is the longest win streak anyone in ACE has had? ({names[0]} has it)", rows[0]["value"], "wins")

    # ---- The people: mains, ranks, levels ------------------------------------------------------------------
    for m in leaguers:
        lg, who = m["league"], short(m["name"])
        champs = [c.get("name") for c in lg.get("topChamps") or [] if c.get("name")]
        others = [c.get("name") for o in leaguers if o is not m for c in (o["league"].get("topChamps") or [])[:1]]
        if champs:
            # Their own 2nd and 3rd best champions make the best wrong answers (they play those too).
            ask(f"Which champion has {who} got the most mastery points on?", champs[0],
                pick_wrong(champs[0], champs[1:3], 2, rng) + pick_wrong(champs[0], others, 1, rng))
            pts = (lg.get("topChamps") or [{}])[0].get("points")
            if pts:
                ask_num(f"How many mastery points has {who} got on {champs[0]} (their top mastery champion)?", pts, "points")
        solo = (lg.get("solo") or {}).get("rank") if isinstance(lg.get("solo"), dict) else None
        if solo:
            ask(f"What solo queue rank is {who} right now?", solo, near_ranks(solo, TIERS, rng))
        if lg.get("level"):
            ask_num(f"What summoner level is {who}?", lg["level"], "level")
    levels = [(m["league"].get("level"), short(m["name"])) for m in leaguers if m["league"].get("level")]
    levels.sort(reverse=True)
    if len(levels) >= 3 and levels[0][0] != levels[1][0]:
        ask("Who has the highest summoner level in ACE?", levels[0][1], pick_wrong(levels[0][1], [n for _, n in levels[1:]], rng=rng))
    ranked = [(rank_score(m["league"].get("solo")), short(m["name"])) for m in leaguers]
    ranked = sorted((r for r in ranked if r[0] is not None), reverse=True)
    if len(ranked) >= 3 and ranked[0][0] != ranked[1][0]:
        ask("Who is ACE's highest ranked player in solo queue?", ranked[0][1], pick_wrong(ranked[0][1], [n for _, n in ranked[1:]], rng=rng))
    for m in roster:
        val = m.get("valorant") if isinstance(m.get("valorant"), dict) else None
        if val and val.get("rank") and str(val["rank"]).split()[0] in VAL_TIERS:
            ask(f"What VALORANT rank is {short(m['name'])}?", val["rank"], near_ranks(val["rank"], VAL_TIERS, rng))

    # ---- Roles, bans, milestones, pairs ---------------------------------------------------------------------
    more = stats.get("more") if isinstance(stats.get("more"), dict) else {}
    for r in more.get("roles") or []:
        roles = [x for x in r.get("roles") or [] if x.get("role") in ROLE_NAMES and x.get("games")]
        roles.sort(key=lambda x: -x["games"])
        if len(roles) >= 2 and roles[0]["games"] != roles[1]["games"]:
            right = ROLE_NAMES[roles[0]["role"]]
            ask(f"Which role does {name_of(r)} play the most on Summoner's Rift?", right,
                pick_wrong(right, list(ROLE_NAMES.values()), rng=rng))
    bans = [b for b in stats.get("bans") or [] if isinstance(b, dict) and b.get("name") and b.get("total")]
    if len(bans) >= 4 and bans[0]["total"] != bans[1]["total"]:
        ask("Which champion does ACE ban the most?", bans[0]["name"], [b["name"] for b in bans[1:4]])
        ask_num(f"How many times has ACE banned {bans[0]['name']}? (It's the clan's most banned champion)", bans[0]["total"], "bans")
        for b in bans[:6]:                                   # who bans each of the top few the most
            by = sorted(((v, k) for k, v in (b.get("by") or {}).items() if v), reverse=True)
            if len(by) >= 3 and by[0][0] != by[1][0]:
                right = by_id.get(by[0][1]) or short(by[0][1])
                ask(f"Who in ACE bans {b['name']} the most?", right, pick_wrong(right, [by_id.get(k) or short(k) for _, k in by[1:]], rng=rng))
    ms = more.get("milestones") if isinstance(more.get("milestones"), dict) else {}
    for key, q, unit in (("pentas", "How many pentakills has ACE got in total on Summoner's Rift?", "pentakills"),
                         ("games", "How many Summoner's Rift games has ACE played in total (every member added up)?", "games"),
                         ("wins", "How many Summoner's Rift games has ACE won in total (every member added up)?", "wins"),
                         ("hours", "How many hours has ACE spent on Summoner's Rift in total?", "hours"),
                         ("kills", "How many kills has ACE got on Summoner's Rift in total?", "kills"),
                         ("deaths", "How many times has ACE died on Summoner's Rift in total?", "deaths")):
        if ms.get(key):
            ask_num(q, ms[key], unit)
    if ms.get("games") and ms.get("wins"):
        ask_num("What is ACE's overall win rate on Summoner's Rift (every member's games together)?",
                round(100 * ms["wins"] / ms["games"]), "%")
    mk = stats.get("multikills") if isinstance(stats.get("multikills"), dict) else {}
    for key, word in (("quadra", "quadra kills"), ("triple", "triple kills")):
        if mk.get(key):
            ask_num(f"How many {word} has ACE got in total on Summoner's Rift?", mk[key], word)
    pairs = [p for p in more.get("pairKills") or [] if p.get("a") and p.get("b") and p.get("killsTogether")]
    pair_name = lambda p: " & ".join(sorted([by_riot.get(p["a"]) or short(p["a"].split("#")[0]), by_riot.get(p["b"]) or short(p["b"].split("#")[0])]))
    pairs.sort(key=lambda p: -p["killsTogether"])
    if len(pairs) >= 4 and pairs[0]["killsTogether"] != pairs[1]["killsTogether"]:
        ask("Which ACE pair gets the most kills together per game?", pair_name(pairs[0]), [pair_name(p) for p in pairs[1:4]])

    # Same question text twice (two records held by the same person and champion...) would repeat: keep the first.
    seen = set()
    choice = [q for q in choice if not (q["q"].lower() in seen or seen.add(q["q"].lower()))]
    seen = set()
    number = [q for q in number if not (q["q"].lower() in seen or seen.add(q["q"].lower()))]
    return {"choice": choice, "number": number}


class ClanPack:
    def __init__(self, get=None):
        self._get = get or self._ask
        self._lock = threading.Lock()
        self._data = None
        self._at = 0.0
        self._failed = 0.0
        self._busy = False

    @staticmethod
    def _ask(path):
        if FILES:                                    # tests / cloud: saved copies of the answers
            name = "members.json" if path.startswith("/v1/members") else "stats.json"
            with open(os.path.join(FILES, name), encoding="utf-8") as f:
                return json.load(f)
        req = urllib.request.Request(CLAN_API + path, headers={"User-Agent": "ACE-Trivia"})
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            return json.loads(r.read().decode("utf-8"))

    def refresh(self):
        """Ask the API now and rebuild (runs on a background thread from warm(); tests call it directly)."""
        try:
            data = build(self._get("/v1/members"), self._get("/v1/stats"))
            if not data["choice"]:
                raise ValueError("no questions")
            with self._lock:
                self._data, self._at, self._failed = dict(data, at=time.time()), time.time(), 0.0
        except Exception:                            # API off / odd answer: keep the last good pack
            with self._lock:
                self._failed = time.time()
        finally:
            with self._lock:
                self._busy = False

    def warm(self):
        """Start a rebuild if the pack is old (or missing) and one isn't running. Never waits."""
        now = time.time()
        with self._lock:
            old = not self._data or now - self._at > REFRESH_SECONDS
            if not old or self._busy or (self._failed and now - self._failed < RETRY_SECONDS):
                return
            self._busy = True
        threading.Thread(target=self.refresh, name="trivia-clan", daemon=True).start()

    def get(self):
        with self._lock:
            return self._data

    def status(self):
        with self._lock:
            if self._data:
                return "ready"
            return "loading" if self._busy or not self._failed else "off"
