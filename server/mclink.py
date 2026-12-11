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
import time

from flask import jsonify, request

MAX_BODY = 8_000_000
HANGOUT = "hangout"                 # the website Hangout's one room (server/games/hangout.py): its chat lines
AREA = "Minecraft"                  # where Minecraft lines say they were said (the Hangout shows "(Minecraft)")


def register(app, log, lock, rooms, restore_room, broadcast, socketio, game):
    from games.mcworld import ROOM, link_key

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
        """One chat everywhere: Minecraft lines go into the Hangout's chat, and every line said in the Hangout (and by
        Roblox players) comes back for Minecraft. "chatAck" is the last line the plugin has (-1 when it has just
        started: it gets no old lines, only where to start). Uses server/worlds.py (the shared channel for every
        outside world) when it's there, otherwise the Hangout room's chat directly."""
        lines = body.get("chat") if isinstance(body.get("chat"), list) else []
        try:
            seen = int(body.get("chatAck", -1))
        except (TypeError, ValueError):
            seen = -1
        said = []
        for ln in lines[:10]:
            if not isinstance(ln, dict):
                continue
            text = re.sub(r"\s+", " ", str(ln.get("text", ""))).strip()[:140]
            name = re.sub(r"[^A-Za-z0-9_]", "", str(ln.get("n", "")))[:16]
            if text and name:
                said.append({"id": name, "name": name, "text": text, "area": AREA})
        worlds = _worlds()
        with lock:
            if worlds is not None:
                if said:
                    worlds.chat_in("mc", said)
                out, ack = worlds.chat_since("mc", max(seen, 0))
                out = [] if seen < 0 else [{"n": c.get("n"), "by": c.get("by"), "text": c.get("text"), "src": c.get("src") or "web"} for c in out]
                return {"chat": out[-10:], "chatAck": ack}
            room = rooms.get(HANGOUT)
            if room is None:
                return {"chatAck": seen}
            s = room.state
            if seen > s["chats"]:                    # the games server restarted since: its chat counts from 0 again
                seen = 0
            for ln in said:
                s["chats"] += 1
                s["chat"].append({"n": s["chats"], "id": "mc:" + ln["id"], "by": ln["name"], "text": ln["text"], "area": AREA,
                                  "src": "mc", "at": time.time()})
                del s["chat"][:-30]
            out = [] if seen < 0 else [{"n": c["n"], "by": c["by"], "text": c["text"], "src": c.get("src") or "web"}
                                       for c in s["chat"] if c["n"] > seen and c.get("src") != "mc"]
            if said:
                broadcast(room)
            return {"chat": out[-10:], "chatAck": s["chats"]}


def _worlds():
    try:
        import worlds
        return worlds if hasattr(worlds, "chat_in") else None
    except ImportError:
        return None
