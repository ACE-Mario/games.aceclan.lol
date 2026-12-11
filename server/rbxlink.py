"""The Roblox link: the ACE Roblox experience joins the Hangout's shared build room ("Minecraft World", hangout-mc).

The experience's server script polls this (Roblox has no inbound connections or websockets, only HttpService):

    POST /api/rbxlink/sync      header X-ACE-Key: the shared link key (server/saved/mclink/key.txt)
    {"server": "<JobId>", "since": <last seq it has>, "epoch": <region epoch it has>,
     "changes": [[x, y, z, "minecraft:oak_planks"], ...],     blocks Roblox players placed ("minecraft:air" = broke)
     "players": [{"n": "Bob", "x": 10.5, "y": 4, "z": 3.2, "f": 90}, ...],     region block units, f = yaw like MC
     "world": true}                                            send the whole region (first call, or after a reload)

    -> {"ok": true, "online": <is the Minecraft server up>, "epoch": 3, "seq": 1796..., "edits": [[seq, x, y, z, state, by]],
        "refused": [[x, y, z, real state]], "people": [{n, x, y, z, f, src}], "placeable": [...],
        "world": {"size": [sx, sy, sz], "palette": [...], "rle": "..."}}     only when asked or the epoch changed

The world lives in server/games/mcworld.py (made by the Minecraft link). Minecraft owns it, so Roblox players can only
build while the Minecraft server is online, with the same block rules as the Hangout. Roblox players show in the
Hangout room (red avatars) and in Minecraft; Minecraft and Hangout players come back in "people".
"""
import hmac
import json
import re

from flask import jsonify, request

MAX_BODY = 400_000
NAME = re.compile(r"[^A-Za-z0-9_ .()-]")

def _list(v):
    """A list from a request body, or an empty one if it sent anything else."""
    return v if isinstance(v, list) else []



def _num(v, lo, hi):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0.0
    return max(lo, min(hi, f)) if f == f else 0.0


def register(app, log, lock, rooms, broadcast, socketio, games):
    @app.route("/api/rbxlink/sync", methods=["POST"])
    def rbxlink_sync():
        game = games.get("mcworld")
        if game is None:
            return jsonify(error="The shared build room isn't on this games server yet."), 503
        from games.mcworld import ROOM, PLACEABLE, link_key
        given = request.headers.get("X-ACE-Key", "")
        if not given or not hmac.compare_digest(given.encode(), link_key().encode()):
            return jsonify(error="Wrong link key."), 403
        if (request.content_length or 0) > MAX_BODY:
            return jsonify(error="Too much at once."), 413
        try:
            body = json.loads(request.get_data(cache=False) or b"{}")
        except ValueError:
            return jsonify(error="That isn't JSON."), 400
        if not isinstance(body, dict):
            return jsonify(error="That isn't JSON."), 400

        players = []
        for p in _list(body.get("players"))[:60]:
            if isinstance(p, dict):
                players.append({"n": NAME.sub("", str(p.get("n") or ""))[:20] or "Roblox player",
                                "x": round(_num(p.get("x"), -64, 320), 2), "y": round(_num(p.get("y"), -64, 256), 2),
                                "z": round(_num(p.get("z"), -64, 320), 2), "f": round(_num(p.get("f"), -720, 720), 1)})
        game.set_outside_players("rbx", players)

        applied, refused = [], []
        changes = [c for c in _list(body.get("changes"))[:200] if isinstance(c, list) and len(c) == 5]
        by_who = {}
        for c in changes:                               # [x, y, z, state, who]
            by_who.setdefault(str(c[4])[:20], []).append(c[:4])
        for who, chs in by_who.items():
            a, r = game.apply_changes(chs, NAME.sub("", who) or "Roblox", "rbx")
            applied += [(who, x) for x in a]
            refused += r

        try:
            since = int(body.get("since") or 0)
        except (TypeError, ValueError):
            since = 0
        status = game.status()
        want_world = bool(body.get("world")) or body.get("epoch") != status["epoch"]
        out = {"ok": True, "online": status["online"], "epoch": status["epoch"], "seq": game.seq,
               "edits": [] if want_world else game.edits_since(since, "rbx"), "refused": refused,
               "people": game.people("rbx"), "placeable": PLACEABLE, "size": status["size"]}
        if want_world:
            w = game.lookup("world", {})
            out["world"] = None if w.get("error") else {k: w[k] for k in ("size", "palette", "rle")}
        import worlds
        out = worlds.for_roblox(out)                    # no links in the names Roblox shows

        with lock:                                      # tell the Hangout room
            room = rooms.get(ROOM)
            if room is not None and room.game is game:
                for who, ch in applied:
                    socketio.emit("live", {"t": "blocks", "c": [ch], "by": who}, to=ROOM)
                socketio.emit("live", {"t": "mc", "p": game.outside_players(), "on": status["online"]}, to=ROOM)
        return jsonify(out)
