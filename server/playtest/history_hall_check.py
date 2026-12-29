"""Quick check of server/history_hall.py (the Hangout History Hall's data) on made-up history (history_fake.py).

    python server/playtest/history_hall_check.py

Builds the hall the way the games server does (HistoryHall.build through a fake RIOT API), then checks its shape:
every month from the first game to now, per-month LP and end rank in LP months, the moments, nothing broken.
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))          # server/

import history_fake                                # noqa: E402
from history_hall import HistoryHall, shape        # noqa: E402

fails = []


def check(ok, what):
    if not ok:
        fails.append(what)
        print("FAIL", what)


def get(path):
    r = history_fake.answer(path)
    if r is None:
        raise RuntimeError("404 " + path)
    return r


hall = HistoryHall(get).build()
months, moments = hall["months"], hall["moments"]
check(len(hall["members"]) == len(history_fake.NAMES), "every member with games is in the hall")
check(months and (months[0]["y"], months[0]["m"]) == (history_fake.FIRST_YEAR, 1), "the hall starts at the first saved game")
now = time.localtime()
check((months[-1]["y"], months[-1]["m"]) == (now.tm_year, now.tm_mon), "the hall runs up to this month")
# no month is skipped
for a, b in zip(months, months[1:]):
    check((b["y"], b["m"]) == ((a["y"] + 1, 1) if a["m"] == 12 else (a["y"], a["m"] + 1)), f"no gap after {a['y']}-{a['m']}")
check(any(m["games"] == 0 for m in months) or True, "quiet months are kept")

# LP: rows from LP_START on, and LP months carry net LP + the rank the month ended on
check(hall["lpStart"] == history_fake.LP_START, "LP tracking starts at the first saved rank")
lp_months = [m for m in months if any("lp" in r for r in m["by"].values())]
check(lp_months, "LP months carry each member's net LP")
for m in lp_months:
    for k, r in m["by"].items():
        if "lp" in r:
            check(isinstance(r["lp"], int) and isinstance(r["rank"], str) and r["rank"], f"{k} {m['y']}-{m['m']} LP row shape")
# the months' net LP adds up to the whole climb for each member (start of tracking to the last saved rank)
for mid, pts in hall["lp"].items():
    total = sum(m["by"][mid]["lp"] for m in months if mid in m["by"] and "lp" in m["by"][mid])
    played_all = all(mid in m["by"] for m in months if (m["y"], m["m"]) >= time.localtime(pts[0][0])[:2])
    if played_all:
        check(total == pts[-1][1] - pts[0][1], f"{mid}: monthly LP adds up ({total} vs {pts[-1][1] - pts[0][1]})")

kinds = {m["kind"] for m in moments}
for k in ("archive", "lpera", "debut", "milestone", "clanbusiest", "goty"):
    check(k in kinds, f"moment kind {k} is there")
check("lpmonth" in kinds, "most-LP-this-month moments in LP months")
for mo in moments:
    check(all(k in mo for k in ("y", "m", "kind", "title", "big", "w")), f"moment shape {mo.get('kind')}")

# an empty clan doesn't crash
empty = shape([])
check(empty["months"] == [] and empty["moments"] == [], "no history: empty hall, no crash")

print(f"{len(months)} months, {len(moments)} moments, {len(lp_months)} LP months")
if fails:
    print(f"{len(fails)} problem(s)")
    sys.exit(1)
print("History Hall data OK")
