"""Read a game's word/question files once, and again only when one of them changes.

Pages ask for a fresh view of the room after every move, and the views list the packs; parsing trivia/questions.js
or whoami/packs.txt for every player on every update used most of the server's time in a busy game night.
Callers must treat what they get back as read-only (it's shared)."""
import functools
import os
import threading


def by_mtime(*paths):
    """Decorator: cache a no-argument loader until any of these files changes (or appears / goes away)."""
    def wrap(fn):
        cache = {"key": object(), "value": None}
        lock = threading.Lock()

        @functools.wraps(fn)
        def load():
            key = []
            for p in paths:
                try:
                    st = os.stat(p)
                    key.append((st.st_mtime_ns, st.st_size))
                except OSError:
                    key.append(None)
            key = tuple(key)
            with lock:
                if cache["key"] == key:
                    return cache["value"]
            value = fn()
            with lock:
                cache["key"], cache["value"] = key, value
            return value
        load.uncached = fn
        load.forget = lambda: cache.update(key=object())     # after writing one of the files ourselves
        return load
    return wrap
