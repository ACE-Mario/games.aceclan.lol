"""Discord sign-in for games played as a Discord Activity (ACEdle, and ACE Games, inside a voice call).

Inside Discord, a game page asks the Discord app for a one-time code (the Embedded App SDK's
authorize command). The page sends that code here; this swaps it for an access token using the
app's client secret (which must never be in the website), looks up who it belongs to, and gives the
page back the token plus a signed "ticket". The page shows the ticket to the live room, so the room
knows the player's Discord name is real without asking Discord again.

There are two Discord apps, each with its own id and secret. They come from environment variables, or from
server/discord.env (never committed):
    DISCORD_CLIENT_ID=123456789012345678          # ACEdle
    DISCORD_CLIENT_SECRET=...
    DISCORD_GAMES_CLIENT_ID=234567890123456789    # ACE Games (every party game, with a game picker)
    DISCORD_GAMES_CLIENT_SECRET=...
The page says which app it is with "app" ("acedle" when left out, or "games").
"""
import base64
import hashlib
import hmac
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from flask import jsonify, request

import local_only

API = "https://discord.com/api/v10"
UA = "ACE-Games (https://games.aceclan.lol, 1.0)"
TICKET_SECONDS = 12 * 60 * 60
WEB_REDIRECT = re.compile(r"https://games\.aceclan\.lol/signin/|http://(localhost|127\.0\.0\.1):5050/signin/")

CONFIG = {}
APPS = {"acedle": "DISCORD_", "games": "DISCORD_GAMES_"}     # app name -> start of its settings' names


def _app(name):
    """(client id, secret) for an app name, or ("", "") when that app isn't set up."""
    pre = APPS.get(name or "acedle")
    cid, secret = (CONFIG.get(pre + "CLIENT_ID", ""), CONFIG.get(pre + "CLIENT_SECRET", "")) if pre else ("", "")
    return (cid, secret) if cid and secret else ("", "")


def load(here):
    """Read the app ids and secrets. Returns the ids of the apps that are set up (pages inside Discord come
    from <app id>.discordsays.com, so the server lets those addresses in)."""
    path = os.path.join(here, "discord.env")
    if os.path.exists(path):
        with open(path, encoding="utf-8-sig") as f:
            for line in f:
                key, sep, value = line.strip().partition("=")
                if sep and not key.startswith("#"):
                    CONFIG[key.strip()] = value.strip().strip('"')
    for pre in APPS.values():
        for key in (pre + "CLIENT_ID", pre + "CLIENT_SECRET"):
            if os.environ.get(key):
                CONFIG[key] = os.environ[key]
    return [cid for cid in (_app(name)[0] for name in APPS) if cid]


def _secret():
    """The secret tickets are signed with: ACEdle's, or ACE Games' when only that one is set up."""
    return _app("acedle")[1] or _app("games")[1]


def _key():
    return hashlib.sha256(b"ace-activity-ticket:" + _secret().encode()).digest()


def make_ticket(user):
    body = base64.urlsafe_b64encode(json.dumps({**user, "exp": int(time.time()) + TICKET_SECONDS},
                                               separators=(",", ":")).encode()).decode().rstrip("=")
    sig = hmac.new(_key(), body.encode(), hashlib.sha256).hexdigest()
    return body + "." + sig


def read_ticket(ticket):
    """The Discord user a ticket was made for ({"id", "name", "avatar"}), or None if it's fake or old."""
    if not _secret() or not isinstance(ticket, str) or "." not in ticket:
        return None
    body, _, sig = ticket.rpartition(".")
    if not hmac.compare_digest(sig, hmac.new(_key(), body.encode(), hashlib.sha256).hexdigest()):
        return None
    try:
        user = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except ValueError:
        return None
    return user if user.get("exp", 0) > time.time() else None


def _call(url, data=None, token=None):
    headers = {"User-Agent": UA}
    if token:
        headers["Authorization"] = "Bearer " + token
    body = None
    if data is not None:
        body = urllib.parse.urlencode(data).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(url, data=body, headers=headers)
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read())


def register(app, log):
    @app.route("/api/discord/app")
    def discord_app():
        """The page asks which Discord app it's running in (the app id is public, the secret is not)."""
        return jsonify(client_id=_app(request.args.get("app"))[0])

    @app.route("/api/discord/token", methods=["POST"])
    def discord_token():
        body = request.get_json(silent=True)
        body = body if isinstance(body, dict) else {}
        cid, secret = _app(str(body.get("app") or "acedle"))
        if not cid:
            return jsonify(error="Discord sign-in isn't set up on the games server (server/discord.env)."), 503
        code = str(body.get("code", ""))[:200]
        if not code:
            return jsonify(error="No sign-in code."), 400
        try:
            tok = _call(API + "/oauth2/token", {
                "client_id": cid, "client_secret": secret,
                "grant_type": "authorization_code", "code": code})
            me = _call(API + "/users/@me", token=tok["access_token"])
        except (OSError, KeyError, ValueError, TypeError) as e:   # URLError, and a timeout while reading
            detail = e.read().decode(errors="replace")[:200] if isinstance(e, urllib.error.HTTPError) else repr(e)
            log(f"discord sign-in failed: {detail}")
            return jsonify(error="Discord didn't accept the sign-in. Close the activity and open it again."), 400   # not 5xx: Cloudflare would swap in its own page
        user = {"id": str(me["id"]), "name": (me.get("global_name") or me.get("username") or "Player")[:32],
                "avatar": me.get("avatar") or ""}
        log(f"discord sign-in: {user['name']}")
        return jsonify(access_token=tok["access_token"], user=user, ticket=make_ticket(user))

    @app.route("/api/discord/web-signin", methods=["POST"])
    def discord_web_signin():
        """"Sign in with Discord" on the website (games.aceclan.lol/signin/): the page was sent back here by Discord
        with a code. From now on the browser plays as "d" + Discord id, the same player as inside Discord, and
        the casino money its old website id had moves into that one wallet."""
        body = local_only.json_body()       # text/plain from the website: no CORS preflight
        cid, secret = _app("games")
        if not cid:
            cid, secret = _app("acedle")
        if not cid:
            return jsonify(error="Discord sign-in isn't set up on the games server (server/discord.env)."), 503
        redirect = str(body.get("redirect", ""))
        if not WEB_REDIRECT.fullmatch(redirect):
            return jsonify(error="That sign-in page isn't one of ours."), 400
        code = str(body.get("code", ""))[:200]
        if not code:
            return jsonify(error="No sign-in code."), 400
        try:
            tok = _call(API + "/oauth2/token", {
                "client_id": cid, "client_secret": secret, "grant_type": "authorization_code",
                "code": code, "redirect_uri": redirect})
            me = _call(API + "/users/@me", token=tok["access_token"])
        except (OSError, KeyError, ValueError, TypeError) as e:   # URLError, and a timeout while reading
            detail = e.read().decode(errors="replace")[:200] if isinstance(e, urllib.error.HTTPError) else repr(e)
            log(f"discord web sign-in failed: {detail}")
            return jsonify(error="Discord didn't accept the sign-in. Try again."), 400
        user = {"id": str(me["id"]), "name": (me.get("global_name") or me.get("username") or "Player")[:20],
                "avatar": me.get("avatar") or ""}
        pid = "d" + user["id"]
        old = str(body.get("playerId", ""))
        merged = 0
        try:
            import wallet                                   # one wallet per person: the website one joins the Discord one
            wallet.touch(pid, user["name"])
            merged = wallet.merge_web(old, pid)             # only this browser's own plain website wallet
        except Exception as e:                              # the sign-in still works without the casino
            log(f"discord web sign-in: wallet merge failed: {e!r}")
        log(f"discord web sign-in: {user['name']}" + (f" (merged ${merged:,} from the website wallet)" if merged else ""))
        out = {"user": user, "playerId": pid, "merged": merged, "ticket": make_ticket(user)}
        if body.get("admin"):                               # signing in for games.aceclan.lol/admin
            import admin
            token = admin.make_token(user)
            out["admin"] = bool(token)
            if token:
                out["adminToken"] = token
                log(f"admin sign-in: {user['name']}")
            else:
                log(f"admin sign-in refused: {user['name']} ({user['id']}) isn't in ADMIN_DISCORD_IDS")
        return jsonify(out)
