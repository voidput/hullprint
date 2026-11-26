#!/usr/bin/env bash
# Render every ship in ../sc-ship-models/ships.tsv into .tmp/renders/<entity>/ (skips done ones).
# Env: MODELS_DIR (default ../sc-ship-models/models/glb), JOBS (default 3), RES (default 512).
set -euo pipefail
cd "$(dirname "$0")/.."
MODELS_DIR=${MODELS_DIR:-../sc-ship-models/models/glb}
JOBS=${JOBS:-3}; RES=${RES:-512}
mkdir -p .tmp/renders
tail -n +2 ../sc-ship-models/ships.tsv | cut -f1 | while read -r e; do
  [[ -f .tmp/renders/$e/top_holo.png ]] || echo "$e"
done | xargs -P "$JOBS" -I{} sh -c \
  'mkdir -p .tmp/renders/{} && blender -b -P scripts/render_ships.py -- "'"$MODELS_DIR"'/{}.glb" .tmp/renders/{} '"$RES"' 2>&1 | grep -E "RENDER_OK|Error" || echo "FAIL {}"'
