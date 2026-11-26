#!/usr/bin/env python3
"""Shape similarity between every pair of ships, from their silhouette renders.

Each ship = alpha masks of 4 views (iso, side, top, front), each fit to its own frame, downscaled to 48x48.
Similarity = mean IoU over the views (1.0 = same outline). For each pair in a ship's top 10 we also diff the
hologram renders (7 views, 160 px): a max view difference under SAME_DIFF means the two render as the same image
(paint-only editions, A2/C2/M2 Starlifter) and must never be offered together. Writes site/data/twins.json:
  {"same_diff": 0.015, "twins": {"<id>": [["<other id>", 0.91, 0|1 same], ...]}}   best first

Uses: tricky questions (options = the target's closest distinguishable twins) and lookalike wrong answers.

Run: uv run --no-project --with pillow --with numpy scripts/shape_sim.py
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
VIEWS = ["iso", "side", "top", "front"]
N = 48
TOP = 10
SAME_DIFF = 0.015  # calibrated: MOLE/MOTH 0.035, Hornet F7A/F7C 0.035 differ; Cutlass Black/Blue 0.0055, A2/C2 0.001 don't
DIFF_VIEWS = ["iso", "side", "top", "front", "head", "rq", "belly"]
_holo: dict = {}


def holo(ship_id: str, view: str) -> np.ndarray:
    k = (ship_id, view)
    if k not in _holo:
        a = np.asarray(Image.open(SITE / "ships" / ship_id / f"{view}_holo.webp").convert("LA").resize((160, 160), Image.BILINEAR)).astype(np.float32) / 255
        _holo[k] = a[:, :, 0] * a[:, :, 1]
    return _holo[k]


def looks_same(a: str, b: str) -> bool:
    return max(float(np.abs(holo(a, v) - holo(b, v)).mean()) for v in DIFF_VIEWS) < SAME_DIFF


def masks(ship_id: str) -> np.ndarray | None:
    out = []
    for v in VIEWS:
        p = SITE / "ships" / ship_id / f"{v}_sil.webp"
        if not p.exists():
            return None
        a = np.asarray(Image.open(p).convert("RGBA").resize((N, N), Image.BILINEAR))[:, :, 3] > 100
        out.append(a.reshape(-1))
    return np.stack(out)  # (views, N*N)


def main() -> int:
    data = json.loads((SITE / "data/ships.json").read_text())
    ships = [s for s in data["ships"] if not s.get("ground")]
    ids, stack = [], []
    for s in ships:
        m = masks(s["id"])
        if m is None:
            print(f"skip {s['id']}: missing sil renders", file=sys.stderr)
            continue
        ids.append(s["id"])
        stack.append(m)
    M = np.stack(stack).astype(np.float32)  # (S, V, P)
    S = len(ids)
    sim = np.zeros((S, S), dtype=np.float32)
    for v in range(len(VIEWS)):
        A = M[:, v, :]
        inter = A @ A.T
        area = A.sum(1)
        union = area[:, None] + area[None, :] - inter
        sim += inter / np.maximum(union, 1)
    sim /= len(VIEWS)
    np.fill_diagonal(sim, -1)
    out = {}
    for i, sid in enumerate(ids):
        order = np.argsort(-sim[i])[:TOP]
        out[sid] = [[ids[j], round(float(sim[i, j]), 3), int(sim[i, j] > 0.8 and looks_same(sid, ids[j]))] for j in order]
    (SITE / "data/twins.json").write_text(json.dumps({"same_diff": SAME_DIFF, "twins": out}, separators=(",", ":")))
    print(f"wrote twins for {S} ships -> site/data/twins.json")
    name = {s["id"]: s["name"] for s in ships}
    for probe in ("ARGO_MOLE", "CRUS_Starlifter_A2", "KRIG_P52_Merlin", "ANVL_Hornet_F7C", "DRAK_Cutlass_Black", "RSI_Constellation_Taurus"):
        if probe in out:
            print(f"  {name[probe]:<32} " + "; ".join(f"{name[j]} {s:.2f}{' =' if same else ''}" for j, s, same in out[probe][:4]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
