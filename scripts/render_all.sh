#!/usr/bin/env bash
# Render every ship in ../sc-ship-models/ships.tsv into .tmp/renders/<entity>/ (only views not rendered yet).
# Source per ship: .tmp/fixed/<entity>.glb (trimesh re-export) if present, the STL for Idris-M, else the export GLB.
# Env: MODELS_DIR (default ../sc-ship-models/models), JOBS (default 3), RES (default 512).
set -euo pipefail
cd "$(dirname "$0")/.."
MODELS_DIR=${MODELS_DIR:-../sc-ship-models/models}
JOBS=${JOBS:-3}; RES=${RES:-512}
LAST_VIEW=climb   # last key in VIEWS (render_ships.py): present = ship done
mkdir -p .tmp/renders
export MODELS_DIR RES
tail -n +2 ../sc-ship-models/ships.tsv | cut -f1 | while read -r e; do
  [[ -f .tmp/renders/$e/${LAST_VIEW}_holo.png ]] || echo "$e"
done | xargs -P "$JOBS" -I{} bash -c '
  e={}; extra=""
  if [[ -f .tmp/fixed/$e.glb ]]; then src=.tmp/fixed/$e.glb
  elif [[ $e == AEGS_Idris_M ]]; then src=$MODELS_DIR/stl/$e.stl; extra=yup
  else src=$MODELS_DIR/glb/$e.glb; fi
  mkdir -p .tmp/renders/$e
  blender -b -P scripts/render_ships.py -- "$src" .tmp/renders/$e "$RES" $extra --missing 2>&1 | grep -E "RENDER_OK|Error" | tail -1 | sed "s|^|$e: |"'
