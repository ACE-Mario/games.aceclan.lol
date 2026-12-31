"""Test for aceclan.lol/admin's server side (server/suite.py) on a throwaway games server.

    python server/playtest/site_admin_check.py

Starts server/server.py --local on a copy of the repo (admin_panel_check.Server: made-up Discord secret and admin
id, nothing real touched), then checks:
  - /api/presence: pings from the sites' own origins show up in /api/admin/suite with the right site, page, name and
    device; pings from other origins, with bad ids, or too big are ignored; "off" makes a tab drop off within seconds;
    a new page in the same tab keeps "on the site" and counts pages; too many pings from one address are ignored;
  - /api/admin/suite and /api/admin/pc need the admin token; suite has every part the page reads (presence, games,
    pc, helpers, repos, todo, control); off the clan PC it says ACE Status isn't there instead of failing;
  - /api/admin/pc refuses programs and verbs it doesn't know, and the games server itself (that has its own restart);
  - aceclan.lol may call the admin routes (CORS), a random site may not.
Nothing here needs the clan PC or the internet.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import admin_panel_check as base   # noqa: E402  (the throwaway server, tokens and check())

check, problems = base.check, base.problems


def post(url, body, origin=None, raw=None):
    """(status, headers, body bytes) for a text/plain POST, like sendBeacon / the admin page send."""
    data = raw if raw is not None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "text/plain", **({"Origin": origin} if origin else {})},
                                 method="POST")
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


def ping(srv, origin, tab, path="/", **extra):
    return post(srv.base + "/api/presence", {"k": "on", "tab": tab, "v": "visitor" + tab[-6:], "path": path,
                                             "title": "Page " + path, **extra}, origin)[0]


def suite(srv, token):
    st, _, body = post(srv.base + "/api/admin/suite", {"token": token})
    return st, json.loads(body or b"{}")


def run(srv):
    token = base.make_token()
    # ---- presence ----
    check(ping(srv, "https://aceclan.lol", "tabAAAAAAAA1", "/stats/#mario", name="", phone=True) == 204, "a ping answers 204")
    ping(srv, "https://hypixel.aceclan.lol", "tabBBBBBBBB1", "/codex/", phone=False)
    ping(srv, "https://games.aceclan.lol", "tabCCCCCCCC1", "/hangout/", name="Mario")
    ping(srv, "https://evil.example", "tabDDDDDDDD1", "/x")                      # not one of ours
    ping(srv, "https://aceclan.lol", "bad id!", "/x")                            # broken tab id
    post(srv.base + "/api/presence", None, "https://aceclan.lol", raw=b"{" + b"x" * 5000)   # too big
    st, d = suite(srv, token)
    check(st == 200, "suite answers with the admin token")
    p = d.get("presence", {})
    sites = {r["site"]: r for r in p.get("people", [])}
    check(p.get("total") == 3, f"three tabs on (got {p.get('total')})")
    check(set(sites) == {"aceclan.lol", "hypixel", "games"}, f"sites from the Origin header ({sorted(sites)})")
    check(sites.get("aceclan.lol", {}).get("path") == "/stats/#mario" and sites["aceclan.lol"]["phone"], "page and phone kept")
    check(sites.get("games", {}).get("name") == "Mario", "the games site name is shown")
    check(all("visitor" not in r and r.get("who", "").startswith("visitor ") for r in p.get("people", [])), "rows carry a short label, not the browser id")
    check(p.get("counts") == {"aceclan.lol": 1, "hypixel": 1, "games": 1}, f"counts per site ({p.get('counts')})")
    check(p.get("today", {}).get("aceclan.lol") == 1, "today's browsers counted")

    # same tab, next page: still one row, two pages, "on the site" kept
    time.sleep(1.1)
    ping(srv, "https://aceclan.lol", "tabAAAAAAAA1", "/valorant/")
    _, d = suite(srv, token)
    row = next(r for r in d["presence"]["people"] if r["site"] == "aceclan.lol")
    check(row["pages"] == 2 and row["path"] == "/valorant/" and row["on"] >= 1 and row["onPage"] < row["on"] + 1,
          "a new page in the same tab counts as page 2 and keeps the time on the site")

    # off: drops within a few seconds (kept 8 s so the next page in that tab carries on)
    post(srv.base + "/api/presence", {"k": "off", "tab": "tabBBBBBBBB1", "v": "visitorBBBBB1"}, "https://hypixel.aceclan.lol")
    _, d = suite(srv, token)
    row = next((r for r in d["presence"]["people"] if r["site"] == "hypixel"), None)
    check(row is not None and row["seen"] >= d["presence"]["ttl"] - 9, "a closed tab is about to drop off")

    # one address pinging far too often: extra pings ignored, server fine
    for i in range(50):
        ping(srv, "https://games.aceclan.lol", f"tabFLOOD{i:04d}", "/")
    _, d = suite(srv, token)
    flood = sum(1 for r in d["presence"]["people"] if r["path"] == "/" and r["site"] == "games")
    check(flood < 45, f"pings past the per-minute limit are ignored ({flood} flood tabs kept)")

    # ---- the rest of the suite answer ----
    for key in ("presence", "games", "pc", "helpers", "repos", "todo", "control", "now"):
        check(key in d, f"suite has '{key}'")
    check("rooms" in d.get("games", {}) and "server" in d.get("games", {}), "suite carries the games admin status")
    check(bool(d.get("pc", {}).get("error")) or d.get("pc", {}).get("data") is not None, "pc part says what ACE Status said, or why not")
    check("games" not in d.get("control", []) and "riot" in d.get("control", []), "control list (games has its own restart)")

    # ---- tokens ----
    st, _ = suite(srv, "nope.nope")
    check(st == 401, "suite refuses a made-up token")
    st, _, _ = post(srv.base + "/api/admin/pc", {"token": "nope.nope", "key": "riot", "verb": "restart"})
    check(st == 401, "pc refuses a made-up token")
    st, _, b = post(srv.base + "/api/admin/pc", {"token": token, "key": "games", "verb": "stop"})
    check(st == 400, "pc won't touch the games server (games admin does that)")
    st, _, b = post(srv.base + "/api/admin/pc", {"token": token, "key": "riot", "verb": "explode"})
    check(st == 400, "pc refuses an unknown verb")

    # ---- CORS ----
    _, h, _ = post(srv.base + "/api/admin/suite", {"token": token}, "https://aceclan.lol")
    check(h.get("Access-Control-Allow-Origin") == "https://aceclan.lol", "aceclan.lol may read the admin answers")
    st, h, _ = post(srv.base + "/api/admin/suite", {"token": token}, "https://evil.example")
    check(st == 403 and "Access-Control-Allow-Origin" not in h, "another site may not")


def main():
    srv = base.Server()
    try:
        run(srv)
    except Exception as e:                     # show the server's log with whatever broke
        problems.append(repr(e))
        print("server log:\n" + srv.tail())
        raise
    finally:
        srv.stop()
    print("\n" + ("All good." if not problems else f"{len(problems)} problem(s):\n  " + "\n  ".join(problems)))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
