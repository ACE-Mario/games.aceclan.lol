"""Static checks for a no-build static website: catches the mistakes a browser only shows you once it's live.

    python -I tools/test/site_check.py            # check the whole repo (exit 1 if anything is wrong)
    python -I tools/test/site_check.py --list     # also print each check's counts

What it checks (all offline, standard library + the `node` command):
  1. links:   every local href/src in every .html page points at a file that exists (a folder needs an index.html).
              Addresses built in JavaScript ("' + x + '", ${...}) and other sites (https://...) are skipped.
  2. json:    every .json file parses.
  3. js:      every .js/.mjs/.cjs file, and every inline <script> in a page, is valid JavaScript (`node --check`).
              Bundled libraries (vendor/ folders, *.min.js) are skipped: they're other people's code.
  4. python:  every .py file compiles.
The same file is copied into each of the three ACE repos (games, aceclan.lol, hypixel), so keep it free of anything
repo-specific. Exceptions for one repo go in tools/test/site_check.json next to it:
    {"ignore_links": [["<page regex>", "<address regex>", "why"], ...]}
and each repo's tools/test/run.py adds its own extra checks on top.
"""
import argparse
import html.parser
import json
import os
import py_compile
import re
import subprocess
import sys
import tempfile

# The repo root: this file lives in <root>/tools/test/.
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Folders never looked in: git's own files, installed packages, caches and the games server's saved data.
SKIP_DIRS = {".git", "node_modules", "__pycache__", "saved", ".venv", "venv"}

# Script types that hold data rather than code (e.g. <script type="application/json">), so `node --check` skips them.
CODE_TYPES = {"", "text/javascript", "application/javascript", "module"}


def walk(exts):
    """Every file under ROOT whose name ends in one of `exts`, as a path relative to ROOT with / separators."""
    for folder, dirs, files in os.walk(ROOT):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(files):
            if name.endswith(exts):
                yield os.path.relpath(os.path.join(folder, name), ROOT).replace(os.sep, "/")


def is_vendor(rel):
    """Bundled third-party code: not ours to lint."""
    return "/vendor/" in "/" + rel or rel.endswith(".min.js")


class Page(html.parser.HTMLParser):
    """Collects the local addresses (href/src) and the inline scripts of one HTML page."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.refs = []          # (line, address)
        self.scripts = []       # (line, is_module, code)
        self._script = None     # (line, type) while inside an inline <script>
        self._buf = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        for key in ("href", "src"):
            if a.get(key):
                self.refs.append((self.getpos()[0], a[key]))
        if tag == "script" and not a.get("src"):
            self._script = (self.getpos()[0], (a.get("type") or "").strip().lower())
            self._buf = []

    def handle_data(self, data):
        if self._script:
            self._buf.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self._script:
            line, kind = self._script
            if kind in CODE_TYPES:
                self.scripts.append((line, kind == "module", "".join(self._buf)))
            self._script = None


def local_target(page_rel, ref):
    """The repo file an address points at, or None when it isn't a plain local address we can check."""
    ref = ref.strip()
    if not ref or ref.startswith(("#", "data:", "mailto:", "tel:", "javascript:", "blob:", "about:")):
        return None
    if re.match(r"^[a-z][a-z0-9+.-]*:", ref, re.I) or ref.startswith("//"):
        return None                                    # another site (https://, steam://, //cdn...)
    if any(s in ref for s in ("${", "'", '"', "+", "{{", "<", "\\")):
        return None                                    # built by JavaScript, can't know the real address here
    path = ref.split("#", 1)[0].split("?", 1)[0]
    if not path:
        return None
    from urllib.parse import unquote
    path = unquote(path)
    if path.startswith("/"):
        full = os.path.normpath(os.path.join(ROOT, path.lstrip("/")))
    else:
        full = os.path.normpath(os.path.join(ROOT, os.path.dirname(page_rel), path))
    return full


def exists(full):
    """A file, or a folder GitHub Pages can serve (it has an index.html)."""
    if os.path.isfile(full):
        return True
    return os.path.isdir(full) and os.path.isfile(os.path.join(full, "index.html"))


def node_check(path):
    """`node --check` one file. Returns the error text, or "" when it's valid."""
    r = subprocess.run(["node", "--check", path], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode == 0:
        return ""
    # Node prints the file:line, the line itself, a ^ marker, then the error: keep the first and last useful lines.
    lines = [x for x in (r.stderr or r.stdout).splitlines() if x.strip()]
    msg = next((x for x in lines if re.match(r"^\w*Error", x)), lines[-1] if lines else "invalid")
    where = lines[0] if lines else ""
    return f"{msg} ({where.strip()})"


def run(show_counts=False, ignore_links=()):
    """Run every check. Returns a list of problems (strings); empty means all good.

    ignore_links: (page regex, address regex) pairs for links that are fine although the file isn't in this repo,
    e.g. a page that another server hosts with its own routes. Each repo's run.py passes its own list."""
    problems, counts = [], {}
    has_node = subprocess.run(["node", "--version"], capture_output=True).returncode == 0 if _which("node") else False

    # 1 + 3b: pages, their links and inline scripts
    pages = list(walk((".html",)))
    n_refs = n_inline = 0
    tmp = tempfile.mkdtemp(prefix="ace-site-check-")
    for rel in pages:
        with open(os.path.join(ROOT, rel), encoding="utf-8", errors="replace") as f:
            text = f.read()
        page = Page()
        try:
            page.feed(text)
        except Exception as e:                         # html.parser is forgiving; this is very unlikely
            problems.append(f"{rel}: can't read the HTML ({e})")
            continue
        for line, ref in page.refs:
            full = local_target(rel, ref)
            if full is None:
                continue
            n_refs += 1
            if not exists(full) and not any(re.search(pp, rel) and re.search(rp, ref) for pp, rp in ignore_links):
                problems.append(f"{rel}:{line}: link to a missing file: {ref}")
        if has_node:
            for i, (line, module, code) in enumerate(page.scripts):
                if not code.strip():
                    continue
                n_inline += 1
                # Pad with blank lines so node's line numbers match the page's.
                ext = ".mjs" if module else ".js"
                path = os.path.join(tmp, f"inline{i}{ext}")
                with open(path, "w", encoding="utf-8") as f:
                    f.write("\n" * (line - 1) + code)
                err = node_check(path)
                if err:
                    problems.append(f"{rel}: inline <script> near line {line}: {err.replace(path, rel)}")
    counts["pages"], counts["local links"], counts["inline scripts"] = len(pages), n_refs, n_inline

    # 2: JSON
    n = 0
    for rel in walk((".json",)):
        n += 1
        try:
            with open(os.path.join(ROOT, rel), encoding="utf-8-sig") as f:
                json.load(f)
        except Exception as e:
            problems.append(f"{rel}: not valid JSON ({e})")
    counts["json files"] = n

    # 3a: JavaScript files
    n = 0
    if has_node:
        for rel in walk((".js", ".mjs", ".cjs")):
            if is_vendor(rel):
                continue
            n += 1
            err = node_check(os.path.join(ROOT, rel))
            if err:
                problems.append(f"{rel}: {err}")
    else:
        problems.append("node isn't installed, so JavaScript wasn't checked")
    counts["js files"] = n

    # 4: Python
    n = 0
    for rel in walk((".py", ".pyw")):
        n += 1
        try:
            py_compile.compile(os.path.join(ROOT, rel), cfile=os.path.join(tmp, "x.pyc"), doraise=True)
        except py_compile.PyCompileError as e:
            problems.append(f"{rel}: Python doesn't compile: {e.msg.strip().splitlines()[-1]}")
    counts["python files"] = n

    if show_counts:
        print("  " + ", ".join(f"{v} {k}" for k, v in counts.items()))
    return problems


def _which(cmd):
    from shutil import which
    return which(cmd)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--list", action="store_true", help="print how many of each thing were checked")
    args = ap.parse_args()
    # Per-repo exceptions live next to this file, so the script itself stays the same in all three repos.
    cfg_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "site_check.json")
    cfg = {}
    if os.path.isfile(cfg_path):
        with open(cfg_path, encoding="utf-8") as f:
            cfg = json.load(f)
    problems = run(show_counts=args.list, ignore_links=[tuple(x[:2]) for x in cfg.get("ignore_links", [])])
    for p in problems:
        print("FAIL " + p)
    print(f"{len(problems)} problem(s)" if problems else "site check OK")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
