"""Bring recorded host lines into the games.

    python tools/voice/import_lines.py <folder or .zip> [--dry-run]

Takes the Voice Booth download (games.aceclan.lol/booth), after you've Clammified it: files named
<game>/<line id>.<anything> (wav, mp3, ogg, m4a...). For each one it:
  1. finds the game's folder from shared/paths.js (party/sketch/, gameshows/summit/...),
  2. checks the id is in that game's voice/lines.json (unknown ids are skipped and listed),
  3. converts it to a small mono .ogg (Opus, 48 kbps) with ffmpeg if ffmpeg is installed, otherwise copies it as is,
  4. rewrites the game's voice/index.json: { "<id>": "<file>" } for every clip in the folder.
shared/voice-lines.js reads index.json, so the games only ever ask for clips that exist.
Run it from anywhere; paths are worked out from this file. Then commit the voice/ folders and push.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
AUDIO = (".wav", ".mp3", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".flac", ".webm")
# The PC runs everything hidden (no console windows popping up), so ffmpeg is started without a window on Windows.
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def categories():
    """game id -> category folder, read from shared/paths.js (the one list of where games live)."""
    text = open(os.path.join(ROOT, "shared", "paths.js"), encoding="utf-8").read()
    block = text[text.index("var CATS"):text.index("};", text.index("var CATS"))]
    out = {}
    for cat, ids in re.findall(r'"([\w-]+)":\s*\[([^\]]*)\]', block):
        for gid in re.findall(r'"([\w-]+)"', ids):
            out[gid] = cat
    return out


def ffmpeg_ok():
    return shutil.which("ffmpeg") is not None


def convert(src, dst_no_ext, use_ffmpeg):
    """Write the clip as <dst>.ogg (ffmpeg) or copy it with its own extension. Returns the file name written."""
    if use_ffmpeg:
        dst = dst_no_ext + ".ogg"
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", src, "-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "48k", dst]
        r = subprocess.run(cmd, capture_output=True, creationflags=NO_WINDOW)
        if r.returncode == 0:
            return os.path.basename(dst)
        print("  ffmpeg failed, copying instead:", r.stderr.decode(errors="replace").strip()[:200])
    ext = os.path.splitext(src)[1].lower()
    dst = dst_no_ext + ext
    shutil.copyfile(src, dst)
    return os.path.basename(dst)


def write_index(voice_dir):
    """index.json = every clip in the folder, newest format wins if an id has two files (ogg first)."""
    clips = {}
    order = {e: i for i, e in enumerate((".ogg", ".opus", ".mp3", ".m4a", ".wav", ".webm", ".flac", ".aac", ".oga"))}
    for f in sorted(os.listdir(voice_dir)):
        lid, ext = os.path.splitext(f)
        if ext.lower() not in AUDIO:
            continue
        if lid not in clips or order.get(ext.lower(), 99) < order.get(os.path.splitext(clips[lid])[1].lower(), 99):
            clips[lid] = f
    with open(os.path.join(voice_dir, "index.json"), "w", encoding="utf-8") as fh:
        json.dump(dict(sorted(clips.items())), fh, indent=1)
        fh.write("\n")
    return len(clips)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    if not args:
        print(__doc__)
        return 1
    src = args[0]
    tmp = None
    if zipfile.is_zipfile(src):
        tmp = tempfile.mkdtemp(prefix="ace-voice-")
        with zipfile.ZipFile(src) as z:
            z.extractall(tmp)
        src = tmp
    cats = categories()
    use_ffmpeg = ffmpeg_ok()
    if not use_ffmpeg:
        print("ffmpeg not found: clips are copied as they are (they still play, just bigger files).")
    done, skipped, touched = 0, [], set()
    for dirpath, _, files in os.walk(src):
        for f in files:
            lid, ext = os.path.splitext(f)
            if ext.lower() not in AUDIO:
                continue
            game = os.path.basename(dirpath)
            if "__" in lid and game not in cats:   # also accept flat names like sketch__howto-1.wav
                game, lid = lid.split("__", 1)
            if game not in cats:
                skipped.append(f"{game}/{f} (no game called {game})")
                continue
            vdir = os.path.join(ROOT, cats[game], game, "voice")
            try:
                ids = {l["id"] for l in json.load(open(os.path.join(vdir, "lines.json"), encoding="utf-8"))}
            except (OSError, ValueError):
                skipped.append(f"{game}/{f} (game has no voice/lines.json)")
                continue
            if lid not in ids:
                skipped.append(f"{game}/{f} (no line with id {lid})")
                continue
            if dry:
                print("would import", game, lid)
            else:
                # remove older files for this id so index.json never points at a stale take
                for old in os.listdir(vdir):
                    if os.path.splitext(old)[0] == lid and os.path.splitext(old)[1].lower() in AUDIO:
                        os.remove(os.path.join(vdir, old))
                name = convert(os.path.join(dirpath, f), os.path.join(vdir, lid), use_ffmpeg)
                print(f"  {game}/{name}")
            touched.add(vdir)
            done += 1
    if not dry:
        for v in sorted(touched):
            n = write_index(v)
            print(f"{os.path.relpath(v, ROOT)}: {n} clips in index.json")
    if skipped:
        print("Skipped:")
        for s in skipped:
            print("  " + s)
    print(f"{'Would import' if dry else 'Imported'} {done} clip(s).")
    if tmp:
        shutil.rmtree(tmp, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
