"""Builds ACE Senseless' recorded sounds: audio/sprite.ogg + sprite.json (one-shots) and audio/loops/*.ogg.

All sources are Kenney's CC0 audio packs (kenney.nl), fetched from the series-ai/jam-ready-assets mirror on GitHub
(the cloud can't reach kenney.nl). Run:  python -I party/senseless/audio/build.py  (needs ffmpeg; downloads ~10 MB into
a temp folder). Pick list below: group name -> pack file pattern and variant numbers. sounds.js plays a random variant.
"""
import json, os, subprocess, sys, tempfile, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
MIRROR = "https://media.githubusercontent.com/media/series-ai/jam-ready-assets/main/"
IMP, FOL, SCI, RPG, IFC, UIA = ("kenney-impact-sounds/audio/Audio/", "kenney-foley-sounds/audio/Audio/",
                                "kenney-sci-fi-sounds/audio/Audio/", "kenney-rpg-audio/audio/Audio/",
                                "kenney-interface-sounds/audio/Audio/", "kenney-ui-audio/audio/Audio/")
PICK = [  # (group, pattern with {i}, variants)
    ("step_concrete", IMP + "footstep_concrete_00{i}.ogg", range(5)),
    ("step_grass", IMP + "footstep_grass_00{i}.ogg", range(5)),
    ("step_wood", IMP + "footstep_wood_00{i}.ogg", range(5)),
    ("metal_light", IMP + "impactMetal_light_00{i}.ogg", range(5)),
    ("metal_medium", IMP + "impactMetal_medium_00{i}.ogg", range(5)),
    ("metal_heavy", IMP + "impactMetal_heavy_00{i}.ogg", range(5)),
    ("plate_light", IMP + "impactPlate_light_00{i}.ogg", range(5)),
    ("plate_heavy", IMP + "impactPlate_heavy_00{i}.ogg", range(5)),
    ("soft_heavy", IMP + "impactSoft_heavy_00{i}.ogg", range(5)),
    ("soft_medium", IMP + "impactSoft_medium_00{i}.ogg", range(3)),
    ("wood_medium", IMP + "impactWood_medium_00{i}.ogg", range(5)),
    ("plank", IMP + "impactPlank_medium_00{i}.ogg", range(5)),
    ("glass_light", IMP + "impactGlass_light_00{i}.ogg", range(5)),
    ("bell_heavy", IMP + "impactBell_heavy_00{i}.ogg", range(5)),
    ("stone_drag", FOL + "Rocks/stoneDrag{i}.ogg", range(1, 5)),
    ("stone_draghit", FOL + "Rocks/stoneDragHit{i}.ogg", range(1, 4)),
    ("drip", FOL + "Water/drip{i}.ogg", range(1, 5)),
    ("sink_water", FOL + "Water/sinkWater{i}.ogg", range(1, 5)),
    ("woosh", FOL + "Woosh/woosh{i}.ogg", range(1, 9)),
    ("plates_slide", FOL + "Plating/platesSlide{i}.ogg", range(2, 5)),
    ("forcefield", SCI + "forceField_00{i}.ogg", range(5)),
    ("sf_door", SCI + "doorOpen_00{i}.ogg", range(3)),
    ("sf_metal", SCI + "impactMetal_00{i}.ogg", range(5)),
    ("lowboom", SCI + "lowFrequency_explosion_00{i}.ogg", range(2)),
    ("laser_small", SCI + "laserSmall_00{i}.ogg", range(3)),
    ("rpg_door_close", RPG + "doorClose_{i}.ogg", range(1, 5)),
    ("creak", RPG + "creak{i}.ogg", range(1, 4)),
    ("metal_latch", RPG + "metalLatch.ogg", [None]),
    ("metal_click", RPG + "metalClick.ogg", [None]),
    ("ui_click", IFC + "click_00{i}.ogg", range(1, 6)),
    ("ui_switch", IFC + "switch_00{i}.ogg", range(3, 6)),
    ("ui_toggle", IFC + "toggle_00{i}.ogg", range(1, 5)),
    ("ui_tick", IFC + "tick_00{i}.ogg", [1, 2, 4]),
    ("ui_confirm", IFC + "confirmation_00{i}.ogg", range(1, 5)),
    ("ui_error", IFC + "error_00{i}.ogg", [1, 5, 6]),
    ("ui_glass", IFC + "glass_00{i}.ogg", range(1, 7)),
    ("ui_bong", IFC + "bong_00{i}.ogg", [1]),
    ("ui_pluck", IFC + "pluck_00{i}.ogg", [1, 2]),
    ("ui_select", IFC + "select_00{i}.ogg", [1, 2, 3]),
    ("ui_open", IFC + "open_00{i}.ogg", range(1, 5)),
    ("ui_close", IFC + "close_00{i}.ogg", range(1, 5)),
    ("ui_back", IFC + "back_00{i}.ogg", range(1, 5)),
    ("ui_drop", IFC + "drop_00{i}.ogg", [1, 2]),
    ("ui_rollover", UIA + "rollover{i}.ogg", [1, 2, 6]),
]
LOOPS = [("engine_low", SCI + "spaceEngineLow_000.ogg"), ("engine_circ", SCI + "engineCircular_000.ogg"),
         ("computer", SCI + "computerNoise_000.ogg"), ("computer2", SCI + "computerNoise_001.ogg")]
GAP = 0.06  # seconds of silence between clips in the sprite
SR = 44100


def fetch(rel, tmp):
    out = os.path.join(tmp, rel)
    if not os.path.exists(out):
        os.makedirs(os.path.dirname(out), exist_ok=True)
        urllib.request.urlretrieve(MIRROR + urllib.parse.quote(rel), out)
    return out


def pcm(path, af):
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-af", af, "-f", "f32le", "-"],
                       capture_output=True, check=True)
    import array
    a = array.array("f"); a.frombytes(r.stdout)
    return a


def main():
    import array
    tmp = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "senseless-kenney")
    sprite, groups, t = array.array("f"), {}, 0.0
    trim = "areverse,silenceremove=start_periods=1:start_threshold=-60dB,areverse,loudnorm=I=-18:TP=-1.5:LRA=11"
    for name, pat, variants in PICK:
        for i in variants:
            a = pcm(fetch(pat.replace("{i}", str(i)) if i is not None else pat, tmp), trim)
            groups.setdefault(name, []).append([round(t, 5), round(len(a) / SR, 5)])
            sprite.extend(a); sprite.extend([0.0] * int(GAP * SR))
            t = len(sprite) / SR
    raw = os.path.join(tmp, "sprite.f32")
    with open(raw, "wb") as f: sprite.tofile(f)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", raw,
                    "-c:a", "libvorbis", "-q:a", "3", os.path.join(HERE, "sprite.ogg")], check=True)
    with open(os.path.join(HERE, "sprite.json"), "w") as f:
        json.dump({"groups": groups}, f, separators=(",", ":"))
    os.makedirs(os.path.join(HERE, "loops"), exist_ok=True)
    for name, rel in LOOPS:   # make each loop seamless: fold the last 0.6 s over the start with a crossfade
        a = pcm(fetch(rel, tmp), "volume=0dB")
        x = int(0.6 * SR); n = len(a) - x
        out = array.array("f", a[:n])
        for k in range(x):
            w = k / x
            out[k] = a[k] * w + a[n + k] * (1 - w)
        p = os.path.join(tmp, name + ".f32")
        with open(p, "wb") as f: out.tofile(f)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", p,
                        "-c:a", "libvorbis", "-q:a", "3", os.path.join(HERE, "loops", name + ".ogg")], check=True)
    print("sprite", round(t, 1), "s,", sum(len(v) for v in groups.values()), "clips")


if __name__ == "__main__":
    main()
