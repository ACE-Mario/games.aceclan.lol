"""Made-up clan League history for testing the Hangout's History Hall without the clan PC.

Two ways to use it:
  - import it: `people()` gives the same shape server/history_hall.py builds from the RIOT API, `answer(path)` answers
    a RIOT API path the way the real one would (history_hall_check.py uses both)
  - run it: `python server/playtest/history_fake.py 5080` serves those answers on http://127.0.0.1:5080, so a local
    games server (`python server/server.py --local`) opens the History Hall with this data

Everything is seeded, so the same run gives the same hall every time.
"""
import json
import random
import sys
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

NAMES = ["ACE Mario", "ACE Kev", "ACE Dom", "ACE Jerry", "ACE Sam", "ACE Nova"]
FIRST_YEAR = 2024
LP_START = int(time.mktime((2026, 11, 18, 12, 0, 0, 0, 0, -1)))   # the clan PC started saving ranks on 18 Nov 2026
TIERS = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND"]


def _slug(name):
    return name.lower().replace("ace ", "").replace(" ", "-")


def _member(i, name):
    rnd = random.Random(i * 7919)
    start = (FIRST_YEAR, 1 + rnd.randrange(6)) if i else (FIRST_YEAR, 1)    # Mario's game is the archive's first
    now = time.localtime()
    years = {}
    y, m = start
    while (y, m) <= (now.tm_year, now.tm_mon):
        busy = rnd.random()
        g = 0 if busy < 0.12 else int(rnd.uniform(3, 70))                    # some quiet months
        w = int(g * rnd.uniform(0.38, 0.62))
        years.setdefault(y, []).append({"month": m, "games": g, "wins": w, "hours": round(g * 0.55, 1)})
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    out = {}
    for yr, months in years.items():
        games = sum(r["games"] for r in months)
        best_at = int(time.mktime((yr, months[-1]["month"], 10, 20, 0, 0, 0, 0, -1)))
        out[yr] = {"year": yr, "years": sorted(years), "months": months, "games": games,
                   "hours": round(sum(r["hours"] for r in months), 1), "winRate": 50,
                   "bestGame": {"at": best_at, "champ": {"name": rnd.choice(["Ahri", "Jinx", "Lee Sin", "Thresh"])},
                                "line": "12/2/9", "win": True, "queue": "Ranked Solo"},
                   "firstGame": {"at": int(time.mktime((yr, months[0]["month"], 2, 19, 0, 0, 0, 0, -1))),
                                 "champ": {"name": "Garen"}, "line": "4/6/3", "win": False, "queue": "Normal"},
                   "champions": [{"name": "Ahri", "games": games // 5, "winRate": 54}],
                   "bestChampion": {"name": "Ahri", "games": games // 5, "winRate": 54},
                   "newChampions": rnd.randrange(3, 20), "rank": {"peak": {"rank": "Gold II"}}}
    # saved ranks from LP_START to now: a random walk, one row every half a day or so
    ranks, s, at = [], 400 * (1 + i % 4) + rnd.randrange(300), LP_START
    while at < time.time():
        s = max(0, s + rnd.choice([-19, -21, 18, 22, 25, -16]))
        t = min(len(TIERS) - 1, s // 400)
        div = 4 - (s % 400) // 100
        ranks.append({"at": at, "tier": TIERS[t], "division": div, "lp": s % 100})
        at += int(rnd.uniform(5, 30) * 3600)
    return {"id": _slug(name), "name": name, "riotId": f"{name}#ACE", "years": out, "ranks": ranks}


_PEOPLE = None


def people():
    global _PEOPLE
    if _PEOPLE is None:
        _PEOPLE = [_member(i, n) for i, n in enumerate(NAMES)]
    return _PEOPLE


def answer(path):
    """The RIOT API's answer to a path (the parts history_hall.py asks for), or None for a 404."""
    u = urllib.parse.urlparse(path)
    q = urllib.parse.parse_qs(u.query)
    bits = [urllib.parse.unquote(b) for b in u.path.strip("/").split("/")]
    if bits == ["v1", "members"]:
        return [{"id": p["id"], "name": p["name"], "riotId": p["riotId"], "games": ["league"]} for p in people()]
    if len(bits) == 4 and bits[:2] == ["v1", "members"] and bits[3] == "year":
        p = next((p for p in people() if p["id"] == bits[2]), None)
        if not p:
            return {"error": "no such member"}
        yr = int(q["year"][0]) if "year" in q else max(p["years"])
        return p["years"].get(yr) or {"error": "no games"}
    if len(bits) == 2 and bits[0] == "player":
        p = next((p for p in people() if p["riotId"] == bits[1]), None)
        return {"history": {"solo": p["ranks"]}} if p else None
    return None


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = answer(self.path)
        data = json.dumps(body if body is not None else {"error": "not found"}).encode()
        self.send_response(200 if body is not None else 404)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5080
    print(f"fake RIOT API for the History Hall on http://127.0.0.1:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), _Handler).serve_forever()
