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
VIEWS = ["iso", "side", "top", "front", "head", "head_lo", "fq_hi", "fq_lo", "rq", "rq_lo", "rear", "belly",
         "head_hi", "aft", "tail_lo", "rq_hi", "beam_hi", "beam_lo", "dive", "climb"]
STYLES = ["sil", "holo"]

MFR = {
    "aegs": "Aegis Dynamics", "anvl": "Anvil Aerospace", "argo": "ARGO Astronautics",
    "banu": "Banu", "cnou": "Consolidated Outland", "crus": "Crusader Industries",
    "drak": "Drake Interplanetary", "espr": "Esperia", "gama": "Gatac Manufacture",
    "grey": "Grey's Market", "grin": "Greycat Industrial", "krig": "Kruger Intergalactic",
    "misc": "MISC", "mrai": "Mirai", "orig": "Origin Jumpworks", "rsi": "Roberts Space Industries",
    "tmbl": "Tumbril", "vncl": "Vanduul", "xnaa": "Aopoa",
}
# ---------- hull lines (ported from rsi-plus src/lib/items.ts: family / line / familyLabel) ----------
# family = first word of the name (manufacturer dropped) that is a whole ship name on its own, skipping generic words
#          and model codes (F7C, A2, C8R): "F7C-M Super Hornet Mk II" -> hornet, "L-22 Alpha Wolf" -> wolf.
# line   = family + mark: "Constellation Mk IV Aquila" -> constellation mk iv, "... Mk V Centaurus" -> constellation mk v.
# A line with 2+ ships collapses to one quiz answer in "Base hull only" mode. `family` also keeps lookalike
# distractors off the answer's own family unless the "variants" hard setting is on.
MFR_PREFIX = re.compile(r"^(Aegis|Anvil|Aopoa|Argo|Banu|C\.O\.|Crusader|Drake|Esperia|Gatac|Grey's|Greycat|Kruger|MISC|Mirai|Origin|RSI|Tumbril|Vanduul)\s+")
GENERIC = set("mk ii iii iv v black red blue white green gold silver grey gray edition series paint livery skin pack "
              "bundle the and of with for best show limited special warbond standard lti wb plus".split())
MARK = re.compile(r"\bmk (iv|iii|ii|i|v)\b")
# Model lines sold as one (rsi-plus SERIES): first-word regex -> family key, display label.
SERIES = [(re.compile(r"^1\d\d[a-z]$"), "100 series", "100 Series"),
          (re.compile(r"^3\d\d[a-z]$"), "300 series", "300 Series"),
          (re.compile(r"^(mtc|mdc|mxc)$"), "m series", "M-Series")]
# Variants sold under their own name, on another ship's hull: same family, so neither is a lookalike
# wrong answer for the other (Fortune is a Prospector, Glaive a Scythe). Each stays its own quiz answer.
KIN = {"fortune": "prospector", "glaive": "scythe"}
# Families whose letter-suffixed members are different hulls, not variants: Hull A / B / C differ in size and shape.
LETTER_HULLS = {"hull"}


def ship_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", name.lower()).strip()


def bare(name: str) -> str:
    return MFR_PREFIX.sub("", name)


def core_tokens(name: str) -> list[str]:
    return [t for t in ship_key(bare(name)).split()
            if len(t) >= 3 and t not in GENERIC and not re.fullmatch(r"[a-z]\d+[a-z]?", t)]


def family_of(name: str, bases: set[str], codes: set[str]) -> str:
    words = ship_key(bare(name)).split()
    first = words[0] if words else ""
    for rx, key, _ in SERIES:
        if rx.match(first):
            return key
    if first in codes:
        return first  # "X1 Force" -> x1: a ship is called just "X1" (otherwise "force" would name its own family)
    toks = core_tokens(name)
    hit = next((t for t in toks if t in bases), None)
    return hit or (toks[0] if toks else first)


def line_of(name: str, fam: str) -> str:
    key = ship_key(bare(name))
    if fam in LETTER_HULLS:
        m = re.search(rf"\b{re.escape(fam)} ([a-z])\b", key)
        if m:
            return f"{fam} {m.group(1)}"
    mk = MARK.search(key)
    return f"{fam} mk {mk.group(1)}" if mk else fam


def line_label(line: str, members: list[dict]) -> str:
    """Manufacturer + the run of words every member shares around the family word, plus the mark."""
    fam, _, mk = line.partition(" mk ")
    for _, key, label in SERIES:
        if fam == key:
            return f"{members[0]['name'].split()[0]} {label}"
    word_lists = [re.split(r"[\s-]+", bare(m["name"])) for m in members]
    first = word_lists[0]
    keys = [ship_key(w) for w in first]
    if fam not in keys:
        run = [fam.title()]
    else:
        i = keys.index(fam)
        shared = lambda ws: [ship_key(w) for w in ws]
        lo, hi = i, i + 1
        def common(a, b):
            seq = keys[a:b]
            return all(" ".join(seq) in " ".join(shared(ws)) for ws in word_lists[1:])
        while lo > 0 and common(lo - 1, hi):
            lo -= 1
        while hi < len(first) and common(lo, hi + 1):
            hi += 1
        run = first[lo:hi]
    label = " ".join(run)
    if mk and f"mk {mk}" not in ship_key(label):
        label += f" Mk {mk.upper()}"
    prefix = MFR_PREFIX.match(members[0]["name"])
    return (prefix.group(0) if prefix else "") + label


def assign_lines(ships: list[dict]) -> dict:
    bases = {t[0] for t in (core_tokens(s["name"]) for s in ships) if len(t) == 1}
    codes = {ship_key(bare(s["name"])) for s in ships if not core_tokens(s["name"])}  # code-only names: X1, M80
    for s in ships:
        s["family"] = family_of(s["name"], bases, codes)
        s["hull"] = line_of(s["name"], s["family"])
        s["family"] = KIN.get(s["family"], s["family"])
    groups: dict[str, list[dict]] = {}
    for s in ships:
        groups.setdefault(s["hull"], []).append(s)
    hulls = {}
    for key, ms in groups.items():
        if len(ms) < 2:
            continue
        rep = min(ms, key=lambda m: (len(bare(m["name"])), m["name"]))  # base ship: shortest name
        hulls[key] = {"name": line_label(key, ms), "rep": rep["id"]}
    return hulls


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
    hulls = assign_lines(ships)
    out = SITE / "data/ships.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"build": gd.get("_build"), "ships": ships, "hulls": hulls}, separators=(",", ":")))
    print(f"wrote {len(ships)} ships -> {out.relative_to(ROOT)}; build {gd.get('_build')}")
    if skipped:
        print(f"skipped {len(skipped)} without full renders: {' '.join(skipped)}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
