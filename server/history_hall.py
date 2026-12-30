"""The Hangout's History Hall (hangout/rooms/history.js): the clan's League history month by month.

Asked for at /api/hangout/lookup/history. Everything comes from the RIOT API on this PC (riot.aceclan.lol), using
endpoints it already has, so nothing there needs to change:
  - /v1/members                       who is in the clan
  - /v1/members/<id>/year?year=Y      #yearinlol for each year they have games in: games, wins and hours per month,
                                      first game, game of the year, champions, new champions, best and busiest month
  - /player/<Riot ID>                 the saved rank history (one row per rank or LP change), solo and flex

Riot keeps no LP history, so real LP only exists from when the RIOT API started saving it (18 Nov 2026). Months
before that show games, wins, hours and champions; the LP ribbons start where the saved ranks do.

Building it asks the RIOT API for a few dozen things (the year recaps are the slow part), so it's built on a
background thread, kept for an hour, and the old copy is served while a new one is built.
"""
import collections
import json
import threading
import time
import urllib.parse
import urllib.request

KEEP_SECONDS = 60 * 60           # rebuild at most hourly: history only grows at the edge
RETRY_SECONDS = 2 * 60           # after a failed build
TIERS = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"]
APEX = 7                         # Master and up have no divisions
MILESTONES = (100, 250, 500, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000)
CLAN_MILESTONES = (1000, 2500, 5000, 7500, 10000, 15000, 20000, 30000, 40000, 50000)
COLORS = ["#ffd43b", "#4dabf7", "#ff6b6b", "#69db7c", "#da77f2", "#ffa94d", "#38d9a9", "#f783ac", "#a9e34b", "#748ffc",
          "#ffe066", "#63e6be", "#e599f7", "#ff8787", "#91a7ff", "#ced4da"]


def score(tier, division, lp):
    """One number for a rank: 100 per division, so a ribbon climbs smoothly through promotions."""
    t = TIERS.index(tier) if tier in TIERS else 0
    return t * 400 + (0 if t >= APEX else (4 - (division or 4)) * 100) + (lp or 0)


def rank_name(tier, division):
    if tier not in TIERS:
        return ""
    return tier.capitalize() if TIERS.index(tier) >= APEX else f"{tier.capitalize()} {['', 'I', 'II', 'III', 'IV'][division or 4]}"


def month_of(at):
    lt = time.localtime(at)
    return lt.tm_year, lt.tm_mon


class HistoryHall:
    def __init__(self, get):
        self._get = get                      # get("/v1/...") -> parsed JSON (the hangout's RIOT API helper)
        self._lock = threading.Lock()
        self._data = None
        self._at = 0.0
        self._failed = 0.0
        self._error = None
        self._building = False

    def lookup(self):
        """The newest history there is. Starts a rebuild when it's old; never waits for one."""
        now = time.time()
        with self._lock:
            stale = not self._data or now - self._at > KEEP_SECONDS
            if stale and not self._building and now - self._failed > (RETRY_SECONDS if self._error else 0):
                self._building = True
                threading.Thread(target=self._build_safe, name="history-hall", daemon=True).start()
            if self._data:
                return self._data
            if self._error and not self._building:
                return {"error": self._error}
            return {"building": True}

    def _build_safe(self):
        try:
            data = self.build()
            with self._lock:
                self._data, self._at, self._error = data, time.time(), None
        except Exception as e:               # the RIOT API is off or answered something odd: keep the last copy
            with self._lock:
                self._failed = time.time()
                self._error = f"The clan stats API isn't answering ({type(e).__name__})."
        finally:
            with self._lock:
                self._building = False

    # ---- Asking the RIOT API ---------------------------------------------------------------------------------
    def build(self):
        raw = self._get("/v1/members")
        roster = raw if isinstance(raw, list) else raw.get("members", [])
        people = []
        for i, m in enumerate(roster):
            if "league" not in (m.get("games") or ["league"]):
                continue
            mid, rid = m.get("id"), m.get("riotId")
            if not mid or not rid:
                continue
            years = {}
            try:
                first = self._get(f"/v1/members/{urllib.parse.quote(mid)}/year")
            except Exception:
                first = None
            if first and not first.get("error"):
                years[first.get("year")] = first
                for y in first.get("years") or []:
                    if y not in years:
                        try:
                            years[y] = self._get(f"/v1/members/{urllib.parse.quote(mid)}/year?year={int(y)}")
                        except Exception:
                            pass
            ranks = []
            try:
                p = self._get("/player/" + urllib.parse.quote(rid, safe=""))
                ranks = ((p or {}).get("history") or {}).get("solo") or []
            except Exception:
                pass
            people.append({"id": mid, "name": (m.get("name") or mid), "riotId": rid,
                           "years": {int(y): d for y, d in years.items() if y and d and not d.get("error")},
                           "ranks": ranks})
        return shape(people)


# ---- Turning it into the hall ------------------------------------------------------------------------------------
def shape(people, now=None):
    """people: [{id, name, years: {year: #yearinlol answer}, ranks: [{at, tier, division, lp, rank}]}] -> the hall."""
    now = now or time.time()
    clean = lambda n: n[4:] if n.lower().startswith("ace ") else n
    members, by_month, moments = [], collections.defaultdict(dict), []
    lp, lp_start = {}, None
    lp_month = {}                                                  # ((y, m), member) -> {lp, rank, rankLp}
    years_out = collections.defaultdict(dict)                      # year -> member -> #yearinlol summary

    def moment(at_or_ym, kind, member, title, big, sub="", weight=1, at=None):
        y, mo = month_of(at_or_ym) if isinstance(at_or_ym, (int, float)) else at_or_ym
        moments.append({"y": y, "m": mo, "kind": kind, "member": member, "title": title, "big": big, "sub": sub,
                        "w": weight, "at": at})

    for i, p in enumerate(people):
        mid, name = p["id"], clean(p["name"])
        members.append({"id": mid, "name": name, "color": COLORS[i % len(COLORS)]})
        mine = {}                                                  # (y, m) -> row
        for y, d in sorted(p["years"].items()):
            for r in d.get("months") or []:
                if not r.get("games"):
                    continue
                row = {"g": r["games"], "w": r.get("wins") or 0, "h": r.get("hours") or 0, "kda": r.get("kda")}
                mine[(y, r["month"])] = row
                by_month[(y, r["month"])][mid] = row
            # #yearinlol moments, placed in the month they happened
            g = d.get("bestGame")
            if g and g.get("at"):
                moment(g["at"], "goty", mid, f"{name}'s game of {y}", (g.get("champ") or {}).get("name") or g.get("line") or "",
                       f"{g.get('line', '')} · {'Won' if g.get('win') else 'Lost'} · {g.get('queue', '')}".strip(" ·"), 3, g["at"])
            bc = d.get("bestChampion") or {}
            top = (d.get("champions") or [{}])[0] or {}
            years_out[y][mid] = {"games": d.get("games") or 0, "hours": d.get("hours"), "winRate": d.get("winRate"),
                                 "champ": bc.get("name") or top.get("name"), "champGames": bc.get("games") or top.get("games"),
                                 "champWr": bc.get("winRate") if bc else top.get("winRate"), "newChamps": d.get("newChampions"),
                                 "peak": ((d.get("rank") or {}).get("peak") or {}).get("rank")}
        if not mine:
            continue
        months = sorted(mine)
        # Debut: the first saved game
        y0 = months[0][0]
        fg = (p["years"].get(y0) or {}).get("firstGame") or {}
        moment(months[0], "debut", mid, f"{name}'s first game on record", (fg.get("champ") or {}).get("name") or "Debut",
               " · ".join(x for x in (fg.get("line"), "Won" if fg.get("win") else ("Lost" if fg else ""), fg.get("queue")) if x), 4, fg.get("at"))
        # Lifetime games milestones
        total, ms = 0, list(MILESTONES)
        for ym in months:
            total += mine[ym]["g"]
            while ms and total >= ms[0]:
                moment(ym, "milestone", mid, f"{name}'s {ms[0]:,}th game", f"{ms[0]:,}", "games on record", 2)
                ms.pop(0)
        # Busiest month each year
        for y in sorted({ym[0] for ym in months}):
            ys = [ym for ym in months if ym[0] == y]
            busy = max(ys, key=lambda ym: mine[ym]["g"])
            if mine[busy]["g"] >= 15:
                moment(busy, "busiest", mid, f"{name}'s busiest month of {y}", f"{mine[busy]['g']} games", f"{mine[busy]['h']} hours", 2)
        # Turnarounds: the biggest month-on-month win rate swing up and down (8+ games both months)
        swings = []
        for a, b in zip(months, months[1:]):
            ra, rb = mine[a], mine[b]
            if ra["g"] >= 8 and rb["g"] >= 8:
                swings.append((rb["w"] / rb["g"] - ra["w"] / ra["g"], a, b))
        if swings:
            up = max(swings)
            if up[0] >= 0.12:
                moment(up[2], "turnaround", mid, f"{name}'s turnaround", f"{pct(mine[up[1]])} → {pct(mine[up[2]])}",
                       "win rate, from the month before", 3)
            down = min(swings)
            if down[0] <= -0.15:
                moment(down[2], "slump", mid, f"{name}'s rough month", f"{pct(mine[down[1]])} → {pct(mine[down[2]])}",
                       "win rate, from the month before", 1)
        # Best month ever (10+ games)
        best = max((ym for ym in months if mine[ym]["g"] >= 10), key=lambda ym: (mine[ym]["w"] / mine[ym]["g"], mine[ym]["g"]), default=None)
        if best:
            moment(best, "bestmonth", mid, f"{name}'s best month ever", pct(mine[best]), f"{mine[best]['w']} wins in {mine[best]['g']} games", 3)

        # LP: the saved rank rows, as ladder scores
        pts = []
        for r in sorted(p.get("ranks") or [], key=lambda r: r.get("at") or 0):
            if not r.get("at") or r.get("tier") not in TIERS:
                continue
            pts.append([round(r["at"]), score(r["tier"], r.get("division"), r.get("lp")), rank_name(r["tier"], r.get("division")), r.get("lp") or 0])
        if pts:
            lp[mid] = pts
            lp_start = min(lp_start or pts[0][0], pts[0][0])
            peak_tier = TIERS.index(pts[0][2].split()[0].upper())
            peak = pts[0][1]
            for a, b in zip(pts, pts[1:]):
                t = TIERS.index(b[2].split()[0].upper())
                if t > peak_tier:
                    moment(b[0], "promo", mid, f"{name} reached {b[2].split()[0]}", b[2], f"{b[3]} LP", 4, b[0])
                    peak_tier = t
                peak = max(peak, b[1])
            # Biggest climb inside one calendar month: lowest point to the highest after it
            per = collections.defaultdict(list)
            for q in pts:
                per[month_of(q[0])].append(q)
            for ym, qs in per.items():
                lo, gain, best_pair = qs[0], 0, None
                for q in qs:
                    if q[1] - lo[1] > gain:
                        gain, best_pair = q[1] - lo[1], (lo, q)
                    if q[1] < lo[1]:
                        lo = q
                if gain >= 75:
                    moment(ym, "climb", mid, f"{name}'s climb", f"+{gain} LP", f"{best_pair[0][2]} → {best_pair[1][2]}", 3)
            # Each month's net LP and the rank it ended on, for the month boards and panels. The month starts from
            # the last rank saved before it (so a month's first game counts), or its own first row for the first month.
            prev = None
            for ym in sorted(per):
                qs = per[ym]
                start = prev if prev is not None else qs[0]
                lp_month[(ym, mid)] = {"lp": qs[-1][1] - start[1], "rank": qs[-1][2], "rankLp": qs[-1][3]}
                prev = qs[-1]

    if not by_month:
        return {"members": members, "months": [], "moments": [], "years": {}, "lp": lp, "lpStart": lp_start, "updated": int(now)}

    # Every month from the first saved game to now, empty ones included, so the corridor keeps time
    first = min(by_month)
    last = max(max(by_month), month_of(now))
    months, (y, mo) = [], first
    clan_total, cm = 0, list(CLAN_MILESTONES)
    while (y, mo) <= last:
        rows = by_month.get((y, mo), {})
        g = sum(r["g"] for r in rows.values())
        w = sum(r["w"] for r in rows.values())
        by = {k: {"g": r["g"], "w": r["w"], "h": r["h"]} for k, r in rows.items()}
        for k, row in by.items():                                  # LP months: net LP and the rank the month ended on
            extra = lp_month.get(((y, mo), k))
            if extra:
                row.update(extra)
        months.append({"y": y, "m": mo, "games": g, "wins": w, "hours": round(sum(r["h"] for r in rows.values()), 1), "by": by})
        # The month's biggest LP gain in the clan (LP months only, and only a real gain)
        gains = [(r["lp"], k) for k, r in by.items() if r.get("lp", 0) > 0]
        if gains and len(by) >= 2:
            top = max(gains)
            who = next((m["name"] for m in members if m["id"] == top[1]), top[1])
            moment((y, mo), "lpmonth", top[1], f"{who}: most LP this month", f"+{top[0]} LP", f"ended on {by[top[1]]['rank']}", 2)
        clan_total += g
        while cm and clan_total >= cm[0]:
            moment((y, mo), "clanmilestone", None, f"The clan's {cm[0]:,}th game", f"{cm[0]:,}", "games between everyone, on record", 3)
            cm.pop(0)
        y, mo = (y + 1, 1) if mo == 12 else (y, mo + 1)
    moment(first, "archive", None, "The archive begins", "Month one", "the first saved game of anyone in the clan", 5)
    if lp_start:
        moment(lp_start, "lpera", None, "LP tracking starts", time.strftime("%d %b %Y", time.localtime(lp_start)).lstrip("0"),
               "Riot keeps no LP history: every rank from here on was saved by the clan PC", 5, lp_start)
    # The clan's busiest month each year
    for yr in sorted({m["y"] for m in months}):
        ys = [m for m in months if m["y"] == yr and m["games"]]
        if ys:
            b = max(ys, key=lambda m: m["games"])
            moment((yr, b["m"]), "clanbusiest", None, f"The clan's busiest month of {yr}", f"{b['games']} games", f"{b['hours']} hours between everyone", 3)
    moments.sort(key=lambda x: (x["y"], x["m"], -x["w"], x.get("at") or 0))
    return {"members": [m for m in members if any(m["id"] in mo["by"] for mo in months) or m["id"] in lp],
            "months": months, "moments": moments, "years": {str(y): v for y, v in sorted(years_out.items())}, "lp": lp, "lpStart": lp_start, "updated": int(now)}


def pct(row):
    return f"{round(100 * row['w'] / row['g'])}%" if row["g"] else "–"
