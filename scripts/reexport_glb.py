# Re-save a GLB that Blender's glTF importer chokes on as one flat mesh (glTF coords kept).
#   uv run --no-project --with trimesh --with numpy scripts/reexport_glb.py <in.glb> <out.glb>
import sys

import trimesh

scene = trimesh.load(sys.argv[1], force="scene")
scene.to_geometry().export(sys.argv[2])
print("REEXPORT_OK", sys.argv[2])
