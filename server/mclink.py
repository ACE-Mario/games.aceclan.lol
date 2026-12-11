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

from flask import jsonify, request

MAX_BODY = 8_000_000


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
