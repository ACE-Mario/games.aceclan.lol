"""The Minecraft link: the ACE Link plugin on the clan's Minecraft server talks to this (POST /api/mclink/sync).

Each call carries the blocks that changed in Minecraft and who is where, and gets back the blocks people placed or
broke in the Hangout's Minecraft World room and where the Hangout people are. The first call after the plugin starts
also carries the whole region ("hello" + "snapshot"). The work is done by server/games/mcworld.py; this file checks
the key and passes the results on to everyone in the Hangout room ("hangout-mc").

The key is in server/saved/mclink/key.txt (made the first time the server starts), or ACE_MCLINK_KEY. Put the same
key in the plugin: /acelink key <key> in Minecraft, or plugins/ACELink/config.yml.
"""
import hmac
import json
import re

from flask import jsonify, request

MAX_BODY = 8_000_000


def _list(v):
    """A list from a request body, or an empty one if it sent anything else."""
    return v if isinstance(v, list) else []


def register(app, log, lock, rooms, restore_room, broadcast, socketio, game):
    from games.mcworld import ROOM, link_key
    from games import mcskin
    import worlds

    key = link_key()
    log("Minecraft link ready: the ACE Link plugin's key is in server/saved/mclink/key.txt")

    @app.route("/api/mclink/sync", methods=["POST"])
    def mclink_sync():
        given = request.headers.get("X-ACE-Key", "")
        if not given or not hmac.compare_digest(given.encode(), key.encode()):
            return jsonify(error="Wrong key. Copy server/saved/mclink/key.txt into the plugin (/acelink key ...)."), 403
        if (request.content_length or 0) > MAX_BODY:
            return jsonify(error="Too much at once."), 413
        try:
            body = json.loads(request.get_data(cache=False) or b"{}")
        except ValueError:
            return jsonify(error="That isn't JSON."), 400
        if not isinstance(body, dict):
            return jsonify(error="That isn't JSON."), 400
        answer, events, came_online = game.sync(body)
        if answer.get("ok"):
            answer.update(chat(body))
            if "everyone" in body:                   # ACE Link 1.1+: the Hangout map world (and who's where)
                answer.update(everyone(body))
        if body.get("hello") and answer.get("ok"):
            log(f"Minecraft link: {game.info.get('server') or 'the server'} sent its region "
                f"{'x'.join(map(str, game.info.get('size') or []))} (world {game.info.get('world')})")
        if events or came_online:
            with lock:
                room = rooms.get(ROOM)
                if room is not None and room.game is game:
                    for ev in events:
                        socketio.emit("live", ev, to=ROOM)
                    if came_online:
                        broadcast(room)
        return jsonify(answer), (400 if answer.get("error") else 200)

    def chat(body):
        """One chat everywhere (server/worlds.py): Minecraft lines go into the shared chat, and every line said in the
        Hangout or Roblox comes back for Minecraft. "chatAck" is the last line the plugin has (-1 when it has just
        started: it gets no old lines, only where to start)."""
        lines = body.get("chat") if isinstance(body.get("chat"), list) else []
        said = []
        for ln in lines[:10]:
            if not isinstance(ln, dict):
                continue
            text = re.sub(r"\s+", " ", str(ln.get("text", ""))).strip()[:140]
            name = re.sub(r"[^A-Za-z0-9_]", "", str(ln.get("n", "")))[:16]
            if text and name:
                said.append({"id": name, "name": name, "text": text, "area": str(ln.get("a") or "minecraft")})
        with lock:
            if said:
                worlds.chat_in("mc", said)
            out, ack = worlds.chat_since("mc", body.get("chatAck", -1))
        return {"chat": [{"n": c["n"], "by": c["by"], "text": c["text"], "src": c.get("src") or "web"} for c in out][-10:],
                "chatAck": ack}

    def everyone(body):
        """Minecraft's players for the other worlds (where they are in the Hangout map world, if they're in it), and
        everyone else for Minecraft to draw in its copy of the Hangout, plus the live game tables."""
        ppl = []
        for p in _list(body.get("everyone"))[:80]:
            if not isinstance(p, dict):
                continue
            q = {k: p[k] for k in ("id", "name", "area", "pos", "y", "m", "e", "en") if k in p}
            look = mcskin.look_for(p.get("skin"))
            if look:
                q["look"] = look
            ppl.append(q)
        with lock:
            worlds.set_outside("mc", ppl)
            return {"everyone": worlds.people("mc"), "tables": worlds.tables_cached()}
