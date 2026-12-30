"""Test for the ACE host's admin panel (games.aceclan.lol/admin, server/admin.py) on a throwaway games server.

    python server/playtest/admin_panel_check.py              # API checks, then the page in a browser (if Playwright)
    python server/playtest/admin_panel_check.py --no-browser # API checks only
    python server/playtest/admin_panel_check.py --shots /tmp/admin-shots

What it does: copies the repo to a temporary folder (so the real server/saved/ is never touched), starts
`server/server.py --local` there on a free port with a made-up Discord secret and ADMIN_DISCORD_IDS, and makes an
admin token for that id the same way admin.make_token does. Fake players join an ACE Who Am I? room and an ACE
Agents room over Socket.IO, then every admin action is tried: status, room messages (normal + warning banner),
make leader, remove a player (ban list), let them back in, remove from ACE Agents (a team game: this was broken
before Dec 29), switch games off + all back on, the pause message being kept while not paused, the people-on graph,
and a bad token being refused. Then server/playtest/admin_panel_browsers.js opens the page itself.

Needs the server's requirements plus python-socketio[client]. Nothing here needs the clan PC or the internet.
"""
import argparse
import base64
import hashlib
import hmac
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

import socketio

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SECRET = "test-secret-not-real"
ADMIN_ID = "111111111111111111"
HIDDEN = {"creationflags": 0x08000000} if os.name == "nt" else {}     # no console windows on the clan PC
problems = []


def check(ok, what):
    print("  ok  " if ok else "  FAIL", what, flush=True)
    if not ok:
        problems.append(what)


def make_token(epoch=1, admin_id=ADMIN_ID):
    """The same token admin.make_token gives the host after a Discord sign-in."""
    key = hashlib.sha256(b"ace-admin-token:" + SECRET.encode()).digest()
    body = base64.urlsafe_b64encode(json.dumps({"id": admin_id, "name": "Test host", "epoch": epoch,
                                                "exp": int(time.time()) + 3600}).encode()).decode().rstrip("=")
    return body + "." + hmac.new(key, body.encode(), hashlib.sha256).hexdigest()


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Server:
    """server/server.py --local on a copy of the repo, with a test Discord secret and admin id."""

    def __init__(self):
        self.dir = tempfile.mkdtemp(prefix="ace-admin-test-")
        self.site = os.path.join(self.dir, "site")
        shutil.copytree(REPO, self.site, ignore=shutil.ignore_patterns(".git", "saved", "node_modules", "__pycache__"))
        self.port = free_port()
        self.base = f"http://localhost:{self.port}"
        env = dict(os.environ, ACE_GAMES_PORT=str(self.port), PYTHONUNBUFFERED="1", DISCORD_CLIENT_ID="1",
                   DISCORD_CLIENT_SECRET=SECRET, ADMIN_DISCORD_IDS=ADMIN_ID)
        self.log = open(os.path.join(self.dir, "server.log"), "w", encoding="utf-8")
        self.proc = subprocess.Popen([sys.executable, "server/server.py", "--local"], cwd=self.site, env=env,
                                     stdout=self.log, stderr=subprocess.STDOUT, **HIDDEN)
        end = time.time() + 60
        while time.time() < end:
            if self.proc.poll() is not None:
                raise RuntimeError("the test server stopped straight away:\n" + self.tail())
            try:
                with urllib.request.urlopen(self.base + "/health", timeout=2):
                    return
            except OSError:
                time.sleep(0.4)
        raise RuntimeError("the test server didn't answer /health")

    def tail(self, n=30):
        self.log.flush()
        with open(os.path.join(self.dir, "server.log"), encoding="utf-8", errors="replace") as f:
            return "".join(f.readlines()[-n:])

    def stop(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.log.close()
        shutil.rmtree(self.dir, ignore_errors=True)


def api(base, path, body, token):
    """POST /api/admin/<path> like the page does: text/plain JSON with the token in it. (status code, answer)."""
    req = urllib.request.Request(base + "/api/admin/" + path, data=json.dumps({**body, "token": token}).encode(),
                                 headers={"Content-Type": "text/plain"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


class Player:
    """A fake player: one Socket.IO connection that remembers banners (ace-notice) and being sent out (kicked)."""

    def __init__(self, base, pid, name):
        self.pid, self.name, self.notices, self.kicked = pid, name, [], []
        self.sio = socketio.Client(reconnection=False)
        self.sio.on("ace-notice", lambda m: self.notices.append(m))
        self.sio.on("kicked", lambda m: self.kicked.append(m))
        self.sio.connect(base, transports=["websocket"], wait_timeout=10)

    def create(self, game):
        return self.sio.call("create", {"playerId": self.pid, "game": game, "name": self.name}, timeout=10)

    def join(self, room):
        return self.sio.call("join", {"playerId": self.pid, "room": room, "name": self.name}, timeout=10)


def room_of(status, code):
    return next((r for r in status["rooms"] if r["room"] == code), None)


def run_api(base, token):
    st, me = api(base, "me", {}, token)
    check(st == 200 and me.get("user", {}).get("id") == ADMIN_ID, "me: the test token signs in")
    st, d = api(base, "status", {}, "nope.nope")
    check(st == 401, "a made-up token is refused")
    st, d = api(base, "status", {}, make_token(admin_id="222222222222222222"))
    check(st == 401, "a token for someone not in ADMIN_DISCORD_IDS is refused")

    ann, bo, cy = Player(base, "annplayer01", "Ann"), Player(base, "boplayer001", "Bo"), Player(base, "cyplayer001", "Cy")
    made = ann.create("whoami")
    code = made.get("room")
    check(bool(code), f"Ann made an ACE Who Am I? room ({made})")
    check(not bo.join(code).get("error") and not cy.join(code).get("error"), "Bo and Cy joined")
    time.sleep(0.3)

    st, s = api(base, "status", {}, token)
    r = room_of(s, code)
    check(st == 200 and r and len(r["people"]) == 3, "status: the room shows its 3 people")
    check(isinstance(s.get("graph"), list) and isinstance(s.get("now"), int), "status: graph + server time are sent")
    check(r is not None and r.get("bans") == [], "status: no one removed yet")
    leader = next((p["name"] for p in r["people"] if p["host"]), None) if r else None
    check(leader == "Ann", f"Ann starts as leader (got {leader})")

    # Messages: one room, warning colour; everyone, normal colour.
    st, d = api(base, "action", {"op": "notice", "room": code, "text": "Room test", "kind": "warn"}, token)
    time.sleep(0.4)
    check(st == 200 and any(n.get("text") == "Room test" and n.get("kind") == "warn" for n in bo.notices),
          "room message arrives in the room as a warning banner")
    st, d = api(base, "action", {"op": "notice", "text": "Everyone test"}, token)
    time.sleep(0.4)
    check(any(n.get("text") == "Everyone test" and n.get("kind") == "info" for n in cy.notices),
          "message to everyone arrives as a normal banner")

    # Make leader
    st, d = api(base, "action", {"op": "leader", "room": code, "player": bo.pid}, token)
    r = room_of(d["status"], code)
    check(st == 200 and next(p for p in r["people"] if p["id"] == bo.pid)["host"], "make leader: Bo is the leader")
    st, d = api(base, "action", {"op": "leader", "room": code, "player": bo.pid}, token)
    check(st == 400 and "already" in d.get("error", ""), "make leader twice says they already are")

    # Remove Cy, see the ban, let him back in early.
    st, d = api(base, "action", {"op": "kick", "room": code, "player": cy.pid}, token)
    time.sleep(0.4)
    r = room_of(d["status"], code)
    check(st == 200 and cy.kicked, "remove: Cy's page is sent out")
    bans = r["bans"] if r else []
    check(len(bans) == 1 and bans[0]["name"] == "Cy" and 0 < bans[0]["left"] <= 600, f"remove: ban list shows Cy ({bans})")
    check("error" in cy.join(code), "Cy can't come back in while removed")
    st, d = api(base, "action", {"op": "unban", "room": code, "player": cy.pid}, token)
    check(st == 200 and room_of(d["status"], code)["bans"] == [], "let back in: the ban list is empty")
    check(not cy.join(code).get("error"), "Cy can come back in after Let back in")
    st, d = api(base, "action", {"op": "unban", "room": code, "player": cy.pid}, token)
    check(st == 400, "let back in twice says they already can")

    # ACE Agents is a team game (no seats): removing someone from the admin page used to fail ("Only the leader
    # can kick people") because the admin page isn't the leader.
    dee, eve = Player(base, "deeplayer01", "Dee"), Player(base, "eveplayer01", "Eve")
    acode = dee.create("agents").get("room")
    check(bool(acode) and not eve.join(acode).get("error"), "Dee and Eve are in an ACE Agents room")
    st, d = api(base, "action", {"op": "kick", "room": acode, "player": eve.pid}, token)
    ar = room_of(d.get("status", {"rooms": []}), acode)
    check(st == 200 and ar and all(p["id"] != eve.pid for p in ar["people"]),
          f"remove works in ACE Agents ({d.get('error', 'ok')})")
    st, d = api(base, "action", {"op": "kick", "room": acode, "player": dee.pid}, token)
    ar = room_of(d.get("status", {"rooms": []}), acode)
    check(st == 200 and ar is not None, f"remove the ACE Agents leader works too ({d.get('error', 'ok')})")

    # Games off, then all back on.
    for g in ("kaboom", "sketch"):
        api(base, "action", {"op": "game_off", "game": g, "on": True}, token)
    st, s = api(base, "status", {}, token)
    check(sorted(g["id"] for g in s["games"] if g["off"]) == ["kaboom", "sketch"], "two games switched off")
    check("error" in ann.create("kaboom"), "a switched-off game can't make a room")
    st, d = api(base, "action", {"op": "all_on"}, token)
    check(st == 200 and not any(g["off"] for g in d["status"]["games"]), "Turn all back on: none are off")
    st, d = api(base, "action", {"op": "all_on"}, token)
    check(st == 400, "Turn all back on with none off says so")

    # Pause message kept while not paused (the page now saves it when you leave the box).
    st, d = api(base, "action", {"op": "pause", "on": False, "text": "Dinner break"}, token)
    check(st == 200 and d["status"]["pauseText"] == "Dinner break" and not d["status"]["paused"],
          "pause message is saved without pausing")

    # Action log reads back newest first with names.
    st, s = api(base, "status", {}, token)
    ops = [a["op"] for a in s["actions"]]
    check(ops[:3] == ["pause", "all_on", "game_off"], f"action log newest first ({ops[:5]})")
    check(any(a["op"] == "kick" and a.get("name") == "Cy" for a in s["actions"]), "action log names who was removed")

    # Leave Ann + Bo + Cy in the room for the browser test.
    for p in (dee, eve):
        p.sio.disconnect()
    return [ann, bo, cy], code


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--no-browser", action="store_true", help="API checks only")
    ap.add_argument("--shots", default=os.environ.get("SHOTDIR", os.path.join(tempfile.gettempdir(), "admin-shots")))
    args = ap.parse_args()
    server = Server()
    print("test server", server.base, flush=True)
    players = []
    try:
        token = make_token()
        players, code = run_api(server.base, token)
        if not args.no_browser:
            env = dict(os.environ, ACE_BASE=server.base, ACE_ADMIN_TOKEN=token, ACE_ADMIN_ROOM=code,
                       SHOTDIR=args.shots)
            out = subprocess.run(["node", os.path.join(HERE, "admin_panel_browsers.js")], env=env, **HIDDEN)
            if out.returncode == 3:
                print("  skip browser part (no Playwright)")
            elif out.returncode:
                problems.append("browser part (see above)")
    except Exception as e:
        problems.append(f"crashed: {e!r}")
        print(server.tail())
    finally:
        for p in players:
            try:
                p.sio.disconnect()
            except Exception:
                pass
        if problems:
            print(server.tail(40))
        server.stop()
    print(("\nFAILED: " + "; ".join(problems)) if problems else "\nall admin panel checks passed")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
