# blender -b -P scripts/render_ships.py -- <in.glb|in.stl> <out_dir> [res] [yup]
# STL input is for ships the glTF importer and trimesh both fail on (Idris-M). Pass `yup` when the
# STL kept glTF's Y-up axes (sc-ship-models' trimesh fallback); it is rotated to Blender's Z-up.
# Render one ship GLB into 2D quiz images (no 3D geometry leaves this machine):
#   <out_dir>/<view>_sil.png   flat white mask on transparent (silhouette)
#   <out_dir>/<view>_holo.png  see-through shaded greyscale (in-game target hologram look)
# Views: iso (3/4 front-above, like the target hologram), side, top, front.
import bpy, sys, math
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, out = argv[0], argv[1]
res = int(argv[2]) if len(argv) > 2 else 640

bpy.ops.wm.read_factory_settings(use_empty=True)
if src.lower().endswith(".stl"):
    bpy.ops.wm.stl_import(filepath=src)
    if "yup" in argv[3:]:
        for o in bpy.context.scene.objects:
            o.rotation_euler[0] += math.pi / 2  # glTF (x, y, z) -> Blender (x, -z, y), as the glTF importer does
        bpy.context.view_layer.update()
else:
    bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene

meshes = [o for o in scene.objects if o.type == "MESH" and len(o.data.polygons) > 0]
if not meshes:
    sys.exit(f"no mesh geometry in {src}")

# World-space bounds over every mesh.
lo = Vector((math.inf,) * 3)
hi = Vector((-math.inf,) * 3)
for o in meshes:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        lo = Vector(map(min, lo, w))
        hi = Vector(map(max, hi, w))
center = (lo + hi) / 2
size = hi - lo
radius = size.length / 2

# StarBreaker GLB after Blender's glTF import: nose points -Y, up is +Z (verified on test renders).
NOSE = Vector((0, -1, 0))
VIEWS = {
    "iso": Vector((-0.55, -0.75, 0.38)),    # front-left, slightly above (target hologram cam)
    "side": Vector((-1, 0, 0)),              # port side
    "top": Vector((0, 0, 1)),
    "front": NOSE,
    # Radar ID: nearly head-on, the way a contact closes on you.
    "head": Vector((-0.12, -1, 0.1)),
    "head_lo": Vector((0.15, -1, -0.22)),
    # Obliques
    "fq_hi": Vector((0.5, -0.6, 0.62)),      # front-right, steep from above
    "fq_lo": Vector((-0.6, -0.65, -0.42)),   # front-left from below
    "rq": Vector((-0.6, 0.7, 0.35)),         # rear-left quarter
    "rq_lo": Vector((0.65, 0.6, -0.4)),      # rear-right from below
    "rear": Vector((0.1, 1, 0.12)),
    "belly": Vector((0.05, -0.15, -1)),
    # Harder set: steep, astern and off-beam looks that hide the planform.
    "head_hi": Vector((0.1, -1, 0.42)),      # head-on, diving at you
    "aft": Vector((0, 1, 0)),                # dead astern
    "tail_lo": Vector((-0.18, 1, -0.3)),     # tail chase from below
    "rq_hi": Vector((0.5, 0.6, 0.7)),        # rear-right, steep from above
    "beam_hi": Vector((1, -0.12, 0.5)),      # starboard beam from above
    "beam_lo": Vector((-1, 0.1, -0.45)),     # port beam from below
    "dive": Vector((0.1, -0.5, 1)),          # overhead, ahead of the nose
    "climb": Vector((-0.1, 0.55, -1)),       # underneath, behind the tail
}

cam_data = bpy.data.cameras.new("cam")
cam_data.type = "ORTHO"
cam_data.clip_start = 0.1
cam_data.clip_end = radius * 6
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

r = scene.render
r.engine = "BLENDER_WORKBENCH"
r.film_transparent = True
r.resolution_x = r.resolution_y = res
r.image_settings.file_format = "PNG"
r.image_settings.color_mode = "RGBA"
scene.display_settings.display_device = "sRGB"
scene.view_settings.view_transform = "Standard"
sh = scene.display.shading
sh.color_type = "SINGLE"
sh.single_color = (1, 1, 1)
sh.show_shadows = False


def aim(direction):
    d = direction.normalized()
    cam.location = center + d * radius * 3
    up = Vector((0, 0, 1)) if abs(d.z) < 0.95 else -NOSE
    rot = (-d).to_track_quat("-Z", "Y")
    # to_track_quat with Y-up can roll; rebuild from look + up to keep the horizon level.
    z = d
    x = up.cross(z).normalized()
    y = z.cross(x)
    from mathutils import Matrix
    m = Matrix((x, y, z)).transposed()
    cam.rotation_euler = m.to_euler()
    # Fit ortho scale to the projected box corners.
    corners = [Vector((a, b, c)) for a in (lo.x, hi.x) for b in (lo.y, hi.y) for c in (lo.z, hi.z)]
    us = [(p - center).dot(x) for p in corners]
    vs = [(p - center).dot(y) for p in corners]
    cam_data.ortho_scale = max(max(us) - min(us), max(vs) - min(vs)) * 1.06


import os
only = [v for v in VIEWS if not os.path.exists(f"{out}/{v}_holo.png")] if "--missing" in argv else list(VIEWS)
for view in only:
    d = VIEWS[view]
    aim(d)
    # Silhouette: flat white mask.
    sh.light = "FLAT"
    sh.show_xray = False
    sh.show_cavity = False
    r.filepath = f"{out}/{view}_sil.png"
    bpy.ops.render.render(write_still=True)
    # Hologram: studio-lit, see-through, cavity edges.
    sh.light = "STUDIO"
    sh.show_xray = True
    sh.xray_alpha = 0.35
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    r.filepath = f"{out}/{view}_holo.png"
    bpy.ops.render.render(write_still=True)

print(f"RENDER_OK {src} size_m={size.x:.2f}x{size.y:.2f}x{size.z:.2f}")
