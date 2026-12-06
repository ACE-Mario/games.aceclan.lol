"""Who may use the admin routes (Jerry's control panel): programs on this PC only.

Jerry calls them from this PC with no Origin. Anything through the tunnel has Cloudflare's headers, and a web page
trying to post to localhost has an Origin, so both are turned away. The Host check stops "DNS rebinding": a web page
on some other site whose name was pointed at 127.0.0.1 after it loaded. Its requests reach this PC from 127.0.0.1
and, for a plain GET, carry no Origin, but their Host is still that site's name, never localhost.
"""
from flask import request

LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]", "::1"}


def from_this_pc():
    host = (request.host or "").lower()
    host = host.split("]")[0] + "]" if host.startswith("[") else host.rsplit(":", 1)[0]
    return (request.remote_addr in ("127.0.0.1", "::1") and host in LOCAL_HOSTS
            and not request.headers.get("Cf-Ray") and not request.headers.get("Cf-Connecting-Ip")
            and not request.headers.get("Origin"))


def json_body():
    """The JSON object a page posted (often sent as text/plain, so there's no CORS preflight), or {} for anything
    else: a broken body, or JSON that isn't an object."""
    d = request.get_json(force=True, silent=True)
    return d if isinstance(d, dict) else {}
