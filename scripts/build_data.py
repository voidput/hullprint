#!/usr/bin/env python3
"""Join renders + game data into the static site.

Reads:
  ../sc-ship-models/ships.tsv              entity list (flyable ships + ground vehicles)
  ../sc-gamedata/data/game-ships.json      stats (size, role, crew, cross-section)
  .tmp/renders/<entity>/<view>_<style>.png Blender output (scripts/render_all.sh)
  caps/<entity>.<png|jpg|webp>             optional real in-game hologram captures
Writes:
  site/ships/<entity>/<view>_<style>.webp
  site/caps/<entity>.webp
  site/data/ships.json

Run: uv run --no-project scripts/build_data.py   (needs ImageMagick `magick`)
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TSV = Path(ROOT, "../sc-ship-models/ships.tsv").resolve()
GAMEDATA = Path(ROOT, "../sc-gamedata/data/game-ships.json").resolve()
RENDERS = ROOT / ".tmp/renders"
CAPS = ROOT / "caps"
SITE = ROOT / "site"
VIEWS = ["iso", "side", "top", "front"]
STYLES = ["sil", "holo"]

MFR = {
    "aegs": "Aegis Dynamics", "anvl": "Anvil Aerospace", "argo": "ARGO Astronautics",
    "banu": "Banu", "cnou": "Consolidated Outland", "crus": "Crusader Industries",
    "drak": "Drake Interplanetary", "espr": "Esperia", "gama": "Gatac Manufacture",
    "grey": "Grey's Market", "grin": "Greycat Industrial", "krig": "Kruger Intergalactic",
    "misc": "MISC", "mrai": "Mirai", "orig": "Origin Jumpworks", "rsi": "Roberts Space Industries",
    "tmbl": "Tumbril", "vncl": "Vanduul", "xnaa": "Aopoa",
}
# Same-hull groups the "second token" rule misses. Distractors avoid the answer's family
# unless the "variants" hard setting is on.
FAMILY_OVERRIDE = {
    "ORIG_100i": "ORIG_100", "ORIG_125a": "ORIG_100", "ORIG_135c": "ORIG_100",
    "ORIG_300i": "ORIG_300", "ORIG_315p": "ORIG_300", "ORIG_325a": "ORIG_300", "ORIG_350r": "ORIG_300",
    "KRIG_L21_Wolf": "KRIG_Wolf", "KRIG_L22_AlphaWolf": "KRIG_Wolf",
    "ANVL_C8_Pisces": "ANVL_Pisces", "ANVL_C8R_Pisces": "ANVL_Pisces", "ANVL_C8X_Pisces_Expedition": "ANVL_Pisces",
    "ANVL_Lightning_F8": "ANVL_Lightning", "ANVL_Lightning_F8C": "ANVL_Lightning",
    "ARGO_MPUV": "ARGO_MPUV", "ARGO_MPUV_Transport": "ARGO_MPUV", "ARGO_MPUV_1T": "ARGO_MPUV",
}


# Hulls: variants that share one silhouette collapse to a single quiz entry in "Base hull only" mode.
# Key = family unless HULL_SPLIT says otherwise; value = (display name, representative entity).
HULL_SPLIT = {
    "ANVL_Hornet": lambda e: "ANVL_Hornet_Mk2" if "Mk2" in e else "ANVL_Hornet",
    "RSI_Aurora": lambda e: "RSI_Aurora_Mk2" if e.endswith("Mk2") else "RSI_Aurora",
    "RSI_Constellation": lambda e: e if "Mk5" in e else "RSI_Constellation",
    "MISC_Hull": lambda e: e,  # A/B/C differ in length enough to tell apart
}
HULLS = {
    "AEGS_Avenger": ("Aegis Avenger", "AEGS_Avenger_Titan"), "AEGS_Gladius": ("Aegis Gladius", "AEGS_Gladius"),
    "AEGS_Idris": ("Aegis Idris", "AEGS_Idris_P"), "AEGS_Sabre": ("Aegis Sabre", "AEGS_Sabre"),
    "AEGS_Vanguard": ("Aegis Vanguard", "AEGS_Vanguard"), "ANVL_Ballista": ("Anvil Ballista", "ANVL_Ballista"),
    "ANVL_Carrack": ("Anvil Carrack", "ANVL_Carrack"),
    "ANVL_Hornet": ("Anvil F7 Hornet Mk I", "ANVL_Hornet_F7C"), "ANVL_Hornet_Mk2": ("Anvil F7 Hornet Mk II", "ANVL_Hornet_F7C_Mk2"),
    "ANVL_Lightning": ("Anvil F8 Lightning", "ANVL_Lightning_F8"), "ANVL_Pisces": ("Anvil C8 Pisces", "ANVL_C8_Pisces"),
    "ANVL_Terrapin": ("Anvil Terrapin", "ANVL_Terrapin"), "ARGO_MPUV": ("Argo MPUV", "ARGO_MPUV"),
    "CNOU_Mustang": ("C.O. Mustang", "CNOU_Mustang_Alpha"), "CRUS_Spirit": ("Crusader Spirit", "CRUS_Spirit_C1"),
    "CRUS_Starfighter": ("Crusader Ares Star Fighter", "CRUS_Starfighter_Ion"),
    "CRUS_Starlifter": ("Crusader Hercules Starlifter", "CRUS_Starlifter_C2"),
    "DRAK_Cutlass": ("Drake Cutlass", "DRAK_Cutlass_Black"), "DRAK_Cutter": ("Drake Cutter", "DRAK_Cutter"),
    "DRAK_Dragonfly": ("Drake Dragonfly", "DRAK_Dragonfly"), "DRAK_Golem": ("Drake Golem", "DRAK_Golem"),
    "DRAK_Ironclad": ("Drake Ironclad", "DRAK_Ironclad"), "ESPR_Prowler": ("Esperia Prowler", "ESPR_Prowler"),
    "ESPR_Talon": ("Esperia Talon", "ESPR_Talon"), "GRIN_ROC": ("Greycat ROC", "GRIN_ROC"),
    "KRIG_Wolf": ("Kruger Wolf", "KRIG_L21_Wolf"), "MISC_Freelancer": ("MISC Freelancer", "MISC_Freelancer"),
    "MISC_Fury": ("Mirai Fury", "MISC_Fury"), "MISC_Razor": ("Mirai Razor", "MISC_Razor"),
    "MISC_Reliant": ("MISC Reliant", "MISC_Reliant"), "MISC_Starfarer": ("MISC Starfarer", "MISC_Starfarer"),
    "MISC_Starlancer": ("MISC Starlancer", "MISC_Starlancer_Max"), "MRAI_Guardian": ("Mirai Guardian", "MRAI_Guardian"),
    "MRAI_Pulse": ("Mirai Pulse", "MRAI_Pulse"), "ORIG_100": ("Origin 100 series", "ORIG_100i"),
    "ORIG_300": ("Origin 300 series", "ORIG_300i"), "ORIG_600i": ("Origin 600i", "ORIG_600i"),
    "ORIG_X1": ("Origin X1", "ORIG_X1"), "RSI_Apollo": ("RSI Apollo", "RSI_Apollo_Triage"),
    "RSI_Aurora": ("RSI Aurora Mk I", "RSI_Aurora_GS_LN"),
    "RSI_Constellation": ("RSI Constellation Mk IV", "RSI_Constellation_Andromeda"),
    "RSI_Scorpius": ("RSI Scorpius", "RSI_Scorpius"), "RSI_Ursa": ("RSI Ursa", "RSI_Ursa_Rover"),
    "RSI_Zeus": ("RSI Zeus Mk II", "RSI_Zeus_ES"), "TMBL_Cyclone": ("Tumbril Cyclone", "TMBL_Cyclone"),
    "TMBL_Storm": ("Tumbril Storm", "TMBL_Storm"), "XIAN_Nox": ("Aopoa Nox", "XIAN_Nox"),
}


def hull(entity: str, fam: str) -> str:
    split = HULL_SPLIT.get(fam)
    return split(entity) if split else fam


def family(entity: str) -> str:
    if entity in FAMILY_OVERRIDE:
        return FAMILY_OVERRIDE[entity]
    parts = entity.split("_")
    return "_".join(parts[:2])


def magick(src: Path, dst: Path, *args: str) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
        return
    subprocess.run(["magick", str(src), *args, "-quality", "80", "-define", "webp:alpha-quality=90",
                    str(dst)], check=True)


def main() -> int:
    rows = [l.split("\t") for l in TSV.read_text().splitlines()[1:] if l.strip()]
    gd = json.loads(GAMEDATA.read_text())
    idx = {r["recordName"].split(".", 1)[1]: r for r in gd["vehicles"]}

    ships, seen_names, skipped = [], set(), []
    for entity, display, movement in rows:
        name = re.sub(r"\s+", " ", display.replace("\\n", " ")).strip()
        rdir = RENDERS / entity
        if not all((rdir / f"{v}_{s}.png").exists() for v in VIEWS for s in STYLES):
            skipped.append(entity)
            continue
        if name in seen_names:  # GS / Swarm duplicates render the same hull under the same name
            continue
        seen_names.add(name)
        for v in VIEWS:
            for s in STYLES:
                magick(rdir / f"{v}_{s}.png", SITE / "ships" / entity / f"{v}_{s}.webp")

        r = idx.get(entity, {})
        code = re.sub(r"_\d{4}$", "", r.get("manufacturer", entity.split("_")[0].lower()))
        bb = r.get("boundingBox") or {}
        cs = r.get("crossSection") or {}
        ship = {
            "id": entity,
            "name": name,
            "family": family(entity),
            "hull": hull(entity, family(entity)),
            "mfr": MFR.get(code, code.upper()),
            "ground": movement != "Spaceship",
            "role": r.get("role"),
            "career": r.get("career"),
            "size": r.get("size"),
            "crew": r.get("crewSize"),
            "dims": [bb.get("y"), bb.get("x"), bb.get("z")] if bb else None,  # L, W, H (m)
            "cs": round(max(cs.values())) if cs else None,
        }
        for ext in ("png", "jpg", "jpeg", "webp"):
            cap = CAPS / f"{entity}.{ext}"
            if cap.exists():
                magick(cap, SITE / "caps" / f"{entity}.webp", "-resize", "800x800>")
                ship["cap"] = True
                break
        ships.append(ship)

    ships.sort(key=lambda s: s["name"])
    members: dict[str, list[str]] = {}
    for sh in ships:
        members.setdefault(sh["hull"], []).append(sh["id"])
    hulls = {}
    for key, ids in members.items():
        if len(ids) < 2:
            continue
        name, rep = HULLS.get(key, (None, None))
        if rep not in ids:
            print(f"hull {key}: rep {rep} missing, using {ids[0]}", file=sys.stderr)
            rep = ids[0]
        if not name:
            print(f"hull {key}: no display name, using {rep}", file=sys.stderr)
            name = next(x["name"] for x in ships if x["id"] == rep)
        hulls[key] = {"name": name, "rep": rep}
    out = SITE / "data/ships.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"build": gd.get("_build"), "ships": ships, "hulls": hulls}, separators=(",", ":")))
    print(f"wrote {len(ships)} ships -> {out.relative_to(ROOT)}; build {gd.get('_build')}")
    if skipped:
        print(f"skipped {len(skipped)} without full renders: {' '.join(skipped)}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
