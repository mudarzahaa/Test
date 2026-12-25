"""
RaceGap car generator — retro-cyberpunk wedge (Blender 5.3, headless).

Crisp angular 80s-futurist coupe: flat wedge nose, fastback with fitted
louvers, rear wing, side strakes, fender flares, deep-dish wheels with neon
rim rings, underglow sill, emissive light bars.

Blender axes: X = length (+X is the front), Y = width, Z = up.
Exports GLB (Y-up for three.js) + Cycles preview renders.

Run:
  flatpak run --command=blender org.blender.Blender -b -P build_car_cyber.py
"""
import bpy
import bmesh
import math
import os

OUT_DIR = os.environ.get("RACEGAP_CAR_OUT", os.path.dirname(os.path.abspath(__file__)))
os.makedirs(OUT_DIR, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'

BODY_HALF_W = 0.93
BELT_Z = 0.80
ROOF_Z = 1.16
TUMBLE = 0.24

WHEEL_X = 1.42
WHEEL_Z = 0.335
TIRE_R = 0.335
ARCH_R = 0.378
FLARE_R = 0.396
WHEEL_Y = 0.795


# ── materials ───────────────────────────────────────────────────────────────
def set_in(node, names, value):
    for n in names:
        if n in node.inputs:
            node.inputs[n].default_value = value
            return True
    return False


def principled(name, color, metallic=0.0, roughness=0.5, coat=0.0, coat_rough=0.05,
               emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    set_in(bsdf, ["Coat Weight", "Clearcoat"], coat)
    set_in(bsdf, ["Coat Roughness", "Clearcoat Roughness"], coat_rough)
    if emission is not None:
        set_in(bsdf, ["Emission Color", "Emission"], (*emission, 1.0))
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


MAT_BODY = principled("body", (0.10, 0.11, 0.20), metallic=0.72, roughness=0.24, coat=1.0, coat_rough=0.035)
MAT_GLASS = principled("glass", (0.006, 0.009, 0.018), metallic=0.65, roughness=0.03, coat=1.0, coat_rough=0.015)
MAT_TRIM = principled("trim", (0.016, 0.018, 0.024), metallic=0.45, roughness=0.36)
MAT_TIRE = principled("tire", (0.010, 0.010, 0.012), metallic=0.0, roughness=0.93)
MAT_RIM = principled("rim", (0.72, 0.75, 0.80), metallic=0.97, roughness=0.16)
MAT_RIM_DARK = principled("rimDark", (0.035, 0.04, 0.055), metallic=0.85, roughness=0.30)
MAT_LIGHT_F = principled("lightFront", (0.8, 0.94, 1.0), roughness=0.25,
                         emission=(0.62, 0.92, 1.0), emission_strength=10.0)
MAT_LIGHT_R = principled("lightRear", (1.0, 0.08, 0.05), roughness=0.25,
                         emission=(1.0, 0.05, 0.03), emission_strength=11.0)
MAT_CALIPER = principled("caliper", (0.95, 0.28, 0.05), metallic=0.3, roughness=0.35)
MAT_NEON = principled("neon", (0.7, 0.95, 1.0), roughness=0.3,
                      emission=(0.45, 0.92, 1.0), emission_strength=6.0)


# ── deformation model (shared with glass placement) ─────────────────────────
def deform_factors(x, z):
    t = max(0.0, min(1.0, (z - BELT_Z) / (ROOF_Z - BELT_Z)))
    fz = 1.0 - TUMBLE * (t ** 1.15)
    fx = 1.0
    if x > 1.55:
        fx = 1.0 - 0.10 * (((x - 1.55) / (2.40 - 1.55)) ** 1.5)
    if x < -1.80:
        fx = 1.0 - 0.10 * (((-1.80 - x) / (2.40 - 1.80)) ** 1.5)
    return fx, fz


def half_width_at(x, z):
    fx, fz = deform_factors(x, z)
    return BODY_HALF_W * fx * fz


# ── helpers ─────────────────────────────────────────────────────────────────
def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    for mod in list(obj.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception as exc:
            print("apply failed", obj.name, mod.name, exc)


def shade_smooth(obj):
    for poly in obj.data.polygons:
        poly.use_smooth = True


def add_cylinder(name, radius, depth, location, rotation, material, vertices=32):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth,
                                        location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(material)
    shade_smooth(obj)
    return obj


def add_torus(name, major, minor, location, rotation, material, maj_seg=32, min_seg=8):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=maj_seg,
                                     minor_segments=min_seg, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(material)
    shade_smooth(obj)
    return obj


def add_cube(name, location, scale, material, bevel=0.0, rotation=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", 'BEVEL')
        mod.width = bevel
        mod.segments = 2
        apply_modifiers(obj)
    obj.data.materials.append(material)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def add_quad(name, verts, material):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    return obj


# ── body: angular wedge side profile, crisp bevel, deform, wheel arches ─────
# Low pointed nose -> rising hood -> raked screen -> short roof -> long
# fastback -> kamm tail. The front fender crown sits just above the front
# wheel so the wheel arch never pokes through the bodywork.
PROFILE = [
    (2.36, 0.33),
    (2.38, 0.46),
    (2.22, 0.50),
    (2.02, 0.555),
    (1.72, 0.665),
    (1.42, 0.755),
    (1.10, 0.765),
    (0.86, 0.800),
    (0.22, 1.125),
    (-0.34, 1.160),
    (-0.98, 1.045),
    (-1.48, 0.955),
    (-1.95, 0.905),
    (-2.28, 0.875),
    (-2.36, 0.780),
    (-2.37, 0.420),
    (-2.24, 0.255),
    (-1.80, 0.160),
    (1.78, 0.160),
    (2.05, 0.205),
    (2.26, 0.265),
]


def build_body():
    mesh = bpy.data.meshes.new("Body")
    bm = bmesh.new()
    W = BODY_HALF_W
    left = [bm.verts.new((x, -W, z)) for (x, z) in PROFILE]
    right = [bm.verts.new((x, W, z)) for (x, z) in PROFILE]
    bm.faces.new(list(reversed(left)))
    bm.faces.new(right)
    n = len(PROFILE)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((left[i], right[i], right[j], left[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Body", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(MAT_BODY)
    return obj


body = build_body()
bev = body.modifiers.new("Bevel", 'BEVEL')
bev.width = 0.042
bev.segments = 2
bev.profile = 0.5
apply_modifiers(body)

for v in body.data.vertices:
    fx, fz = deform_factors(v.co.x, v.co.z)
    v.co.y *= fx * fz


def carve_arch(xc, radius=ARCH_R, zc=WHEEL_Z):
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=radius, depth=3.0,
                                        location=(xc, 0.0, zc), rotation=(math.pi / 2, 0, 0))
    cutter = bpy.context.active_object
    cutter.name = "arch_cutter"
    mod = body.modifiers.new("ArchBool", 'BOOLEAN')
    mod.operation = 'DIFFERENCE'
    mod.object = cutter
    try:
        mod.solver = 'EXACT'
    except Exception:
        pass
    apply_modifiers(body)
    bpy.data.objects.remove(cutter, do_unlink=True)


carve_arch(WHEEL_X)
carve_arch(-WHEEL_X)
shade_smooth(body)


# ── glass: angular windshield, side windows, rear glass ─────────────────────
# Windshield lies on the cowl->roof-front plane, inset from the A-pillars.
ws = [
    (0.800, 0.690, 0.810),
    (0.800, -0.690, 0.810),
    (0.262, -0.555, 1.102),
    (0.262, 0.555, 1.102),
]
add_quad("windshield", ws, MAT_GLASS)

# Rear glass lies on the fastback plane, inset from the C-pillars.
rg = [
    (-0.385, 0.605, 1.150),
    (-0.385, -0.605, 1.150),
    (-1.150, -0.700, 1.006),
    (-1.150, 0.700, 1.006),
]
add_quad("rearGlass", rg, MAT_GLASS)

SIDE_WINDOW = [
    (0.600, 0.835),
    (0.265, 1.062),
    (-0.230, 1.078),
    (-0.800, 0.952),
    (-0.910, 0.835),
]


def build_side_window(side):
    verts = []
    for (x, z) in SIDE_WINDOW:
        y = half_width_at(x, z) + 0.013
        verts.append((x, side * y, z))
    if side < 0:
        verts = list(reversed(verts))
    add_quad(f"sideGlass_{'R' if side > 0 else 'L'}", verts, MAT_GLASS)


build_side_window(1)
build_side_window(-1)


# ── rear-window louvers: slats sitting directly on the fastback glass ───────
# Fastback plane: x = -0.34 - 1.14 t, z = 1.16 - 0.205 t (t in [0, 1]).
FASTBACK_SLOPE = 0.205 / 1.14
louver_tilt = -math.atan(FASTBACK_SLOPE)
for i, t in enumerate([0.15, 0.31, 0.47, 0.63]):
    lx = -0.34 - 1.14 * t
    lz = 1.16 - 0.205 * t
    hw = half_width_at(lx, lz)
    slat_half_w = max(hw * 0.94 - 0.055, 0.30)
    add_cube(f"louver_{i}", (lx, 0.0, lz + 0.022),
             (0.058, slat_half_w * 2, 0.020), MAT_TRIM,
             bevel=0.007, rotation=(0, louver_tilt, 0))


# ── wheels: deep dish + 5 spokes + neon rim ring + caliper ──────────────────
def build_wheel(x, y, side, name):
    zc = WHEEL_Z
    rot = (math.pi / 2, 0, 0)
    # Torus tire: hollow centre so the rim is actually visible.
    add_torus(f"{name}_tire", TIRE_R - 0.088, 0.088, (x, y, zc), rot, MAT_TIRE, 36, 10)
    outer_face = y + side * 0.088
    # bright rim lip at the sidewall
    add_torus(f"{name}_lip", 0.250, 0.020, (x, outer_face, zc), rot, MAT_RIM, 32, 8)
    # dark deep-dish barrel, recessed behind the spokes
    add_cylinder(f"{name}_dish", 0.232, 0.140, (x, y - side * 0.020, zc), rot, MAT_RIM_DARK, 28)
    # centre hub cap sitting proud of the spokes
    add_cylinder(f"{name}_hub", 0.050, 0.190, (x, y + side * 0.005, zc), rot, MAT_RIM, 16)
    # five flat spokes, standing in front of the dish
    spoke_y = y + side * 0.070
    for k in range(5):
        ang = 2 * math.pi * k / 5
        loc = (x + math.cos(ang) * 0.126, spoke_y, zc + math.sin(ang) * 0.126)
        sp = add_cube(f"{name}_spoke{k}", loc, (0.188, 0.032, 0.048), MAT_RIM)
        sp.rotation_euler = (0, -ang, 0)
    # neon rim ring floating just proud of the lip
    add_torus(f"{name}_neon", 0.264, 0.0065, (x, y + side * 0.105, zc), rot,
              MAT_NEON, 32, 6)
    # brake caliper, painted in the car's accent colour by the renderer
    add_cube(f"{name}_caliper", (x - 0.145, y + side * 0.058, zc + 0.125),
             (0.070, 0.036, 0.145), MAT_CALIPER, bevel=0.008)


for wx in (WHEEL_X, -WHEEL_X):
    tag = "F" if wx > 0 else "R"
    for (wy, side, stag) in [(WHEEL_Y, 1, "R"), (-WHEEL_Y, -1, "L")]:
        build_wheel(wx, wy, side, f"wheel_{tag}{stag}")


# ── fender flare lips: half rings hugging the carved arches ─────────────────
def add_flare(xc, side, name, z_min=WHEEL_Z - 0.02):
    bpy.ops.mesh.primitive_torus_add(major_radius=FLARE_R, minor_radius=0.021,
                                     major_segments=36, minor_segments=6,
                                     location=(xc, side * 0.930, WHEEL_Z),
                                     rotation=(math.pi / 2, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    bpy.context.view_layer.update()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mw = obj.matrix_world
    doomed = [v for v in bm.verts if (mw @ v.co).z < z_min]
    bmesh.ops.delete(bm, geom=doomed, context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.materials.append(MAT_TRIM)
    shade_smooth(obj)
    return obj


for wx in (WHEEL_X, -WHEEL_X):
    tag = "F" if wx > 0 else "R"
    for side in (-1, 1):
        add_flare(wx, side, f"arch_{tag}{'R' if side > 0 else 'L'}")


# ── aero: splitter, skirts, diffuser, wing ──────────────────────────────────
add_cube("splitter", (2.27, 0.0, 0.135), (0.36, 1.48, 0.028), MAT_TRIM,
         bevel=0.010, rotation=(0, math.radians(3), 0))
add_cube("skirt_L", (0.0, -0.925, 0.145), (1.88, 0.07, 0.04), MAT_TRIM, bevel=0.012)
add_cube("skirt_R", (0.0, 0.925, 0.145), (1.88, 0.07, 0.04), MAT_TRIM, bevel=0.012)
add_cube("diffuser", (-2.26, 0.0, 0.235), (0.22, 1.22, 0.06), MAT_TRIM, bevel=0.010)
for i, fy in enumerate([-0.42, -0.14, 0.14, 0.42]):
    add_cube(f"diffuser_fin_{i}", (-2.275, fy, 0.200), (0.24, 0.022, 0.090), MAT_TRIM)

# rear wing: blade + endplates + struts + emissive trailing edge
wing_tilt = math.radians(3.2)  # trailing edge slightly up
add_cube("wing_blade", (-2.20, 0.0, 1.060), (0.32, 1.60, 0.036), MAT_BODY,
         bevel=0.012, rotation=(0, wing_tilt, 0))
add_cube("wing_end_L", (-2.19, -0.800, 1.040), (0.42, 0.032, 0.135), MAT_BODY,
         bevel=0.010, rotation=(0, wing_tilt, 0))
add_cube("wing_end_R", (-2.19, 0.800, 1.040), (0.42, 0.032, 0.135), MAT_BODY,
         bevel=0.010, rotation=(0, wing_tilt, 0))
add_cube("wing_strut_L", (-2.02, -0.42, 0.975), (0.070, 0.040, 0.200), MAT_TRIM,
         rotation=(0, math.radians(14), 0))
add_cube("wing_strut_R", (-2.02, 0.42, 0.975), (0.070, 0.040, 0.200), MAT_TRIM,
         rotation=(0, math.radians(14), 0))
add_cube("wing_light", (-2.362, 0.0, 1.068), (0.020, 1.52, 0.022), MAT_LIGHT_R,
         bevel=0.006, rotation=(0, wing_tilt, 0))


# ── retro details: side strakes, hood vents, mirrors ────────────────────────
for side in (-1, 1):
    stag = 'R' if side > 0 else 'L'
    # dark intake panel ahead of the rear wheel
    add_cube(f"intake_{stag}", (-0.850, side * 0.928, 0.630),
             (0.330, 0.012, 0.255), MAT_TRIM, bevel=0.006)
    # three body-coloured strakes across the intake
    for i in range(3):
        z = 0.545 + i * 0.085
        add_cube(f"strake_{stag}{i}", (-0.850, side * 0.945, z),
                 (0.360, 0.028, 0.034), MAT_BODY, bevel=0.007,
                 rotation=(0, math.radians(-4), 0))

# hood vents following the hood slope
hood_slope = math.atan2(0.555 - 0.665, 2.02 - 1.72)  # negative: falls toward nose
for side in (-1, 1):
    add_cube(f"hood_vent_{'R' if side > 0 else 'L'}", (1.86, side * 0.34, 0.588),
             (0.27, 0.15, 0.020), MAT_TRIM, bevel=0.006, rotation=(0, -hood_slope, 0))

# door mirrors on short stalks
for side in (-1, 1):
    tag = 'R' if side > 0 else 'L'
    mx, mz = 0.60, 0.870
    my = half_width_at(mx, 0.80) + 0.075
    add_cube(f"mirror_{tag}", (mx - 0.02, side * my, mz), (0.140, 0.095, 0.050), MAT_BODY,
             bevel=0.014, rotation=(0, 0, math.radians(-10 * side)))
    add_cube(f"mirror_stalk_{tag}", (mx, side * (my - 0.045), mz - 0.030),
             (0.050, 0.070, 0.028), MAT_TRIM)


# ── emissive light bars + neon sill strips ──────────────────────────────────
add_cube("headlightBar", (2.380, 0.0, 0.432), (0.034, 1.18, 0.034), MAT_LIGHT_F, bevel=0.008)
add_cube("grille", (2.368, 0.0, 0.330), (0.036, 1.00, 0.085), MAT_TRIM, bevel=0.010)
add_cube("taillightBar", (-2.386, 0.0, 0.720), (0.038, 1.30, 0.055), MAT_LIGHT_R, bevel=0.008)
add_cube("rear_panel", (-2.372, 0.0, 0.560), (0.030, 1.24, 0.190), MAT_TRIM, bevel=0.008)

for side in (-1, 1):
    tag = 'R' if side > 0 else 'L'
    # DRL wrap on the front fender shoulder
    dx, dz = 2.17, 0.512
    dy = half_width_at(dx, dz) + 0.006
    add_cube(f"drl_{tag}", (dx, side * dy, dz), (0.19, 0.022, 0.026), MAT_LIGHT_F,
             bevel=0.006, rotation=(0, math.radians(15), 0))
    # tail wrap on the rear quarter
    tx, tz = -2.12, 0.815
    ty = half_width_at(tx, tz) + 0.006
    add_cube(f"tail_{tag}", (tx, side * ty, tz), (0.21, 0.022, 0.036), MAT_LIGHT_R,
             bevel=0.006, rotation=(0, math.radians(-5), 0))
    # neon sill strip (underglow)
    add_cube(f"sill_neon_{tag}", (0.0, side * 0.952, 0.112), (1.80, 0.018, 0.016), MAT_NEON,
             bevel=0.005)


# ── export GLB ──────────────────────────────────────────────────────────────
car_objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
xs = []
for o in car_objs:
    for v in o.data.vertices:
        xs.append((o.matrix_world @ v.co).x)
print("CAR BOUNDS X:", round(min(xs), 3), round(max(xs), 3), "length", round(max(xs) - min(xs), 3))
print("CAR OBJECTS:", len(car_objs), "TRIS:", sum(len(o.data.polygons) for o in car_objs))

bpy.ops.object.select_all(action='DESELECT')
for o in car_objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = car_objs[0]
glb_path = os.path.join(OUT_DIR, "racegap_car.glb")
bpy.ops.export_scene.gltf(
    filepath=glb_path,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_materials='EXPORT',
    export_cameras=False,
    export_lights=False,
    export_animations=False,
)
print("EXPORTED", glb_path, os.path.getsize(glb_path), "bytes")

# ── preview renders ─────────────────────────────────────────────────────────
world = bpy.data.worlds.new("PreviewWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.008, 0.009, 0.016, 1.0)
bg.inputs[1].default_value = 1.0

bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, 0))
ground = bpy.context.active_object
ground.name = "PreviewGround"
gmat = principled("previewGround", (0.012, 0.013, 0.018), metallic=0.0, roughness=0.22)
ground.data.materials.append(gmat)


def area(name, loc, rot, energy, color, size):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy
    ld.color = color
    ld.size = size
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    ob.rotation_euler = rot
    bpy.context.collection.objects.link(ob)


area("key", (4.5, 3.5, 4.8), (math.radians(46), 0, math.radians(130)), 950, (0.95, 0.97, 1.0), 3.0)
area("rim_magenta", (-3.5, 4.5, 2.5), (math.radians(70), 0, math.radians(-140)), 800, (1.0, 0.14, 0.45), 2.5)
area("rim_cyan", (-2.5, -4.5, 2.8), (math.radians(70), 0, math.radians(220)), 750, (0.10, 0.55, 1.0), 2.5)
area("fill", (0.0, 0.0, 2.8), (0, 0, 0), 70, (0.75, 0.85, 1.0), 2.5)

cam_data = bpy.data.cameras.new("PreviewCam")
cam_data.lens = 60
cam = bpy.data.objects.new("PreviewCam", cam_data)
cam.location = (5.6, 4.9, 1.70)
bpy.context.collection.objects.link(cam)
scene.camera = cam
target = bpy.data.objects.new("PreviewTarget", None)
target.location = (0.0, 0.0, 0.58)
bpy.context.collection.objects.link(target)
con = cam.constraints.new('TRACK_TO')
con.target = target
con.track_axis = 'TRACK_NEGATIVE_Z'
con.up_axis = 'UP_Y'

scene.render.engine = 'CYCLES'
scene.cycles.samples = 48
scene.cycles.use_denoising = True
try:
    scene.cycles.device = 'CPU'
except Exception:
    pass
scene.render.resolution_x = 1100
scene.render.resolution_y = 680
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = os.path.join(OUT_DIR, "preview.png")
bpy.ops.render.render(write_still=True)
print("RENDERED", scene.render.filepath)

# side elevation preview (similar to the in-app camera)
cam2_data = bpy.data.cameras.new("SideCam")
cam2_data.type = 'ORTHO'
cam2_data.ortho_scale = 7.2
cam2 = bpy.data.objects.new("SideCam", cam2_data)
cam2.location = (-0.1, 14.0, 5.4)
bpy.context.collection.objects.link(cam2)
tgt2 = bpy.data.objects.new("SideTarget", None)
tgt2.location = (-0.1, 0.0, 0.58)
bpy.context.collection.objects.link(tgt2)
con2 = cam2.constraints.new('TRACK_TO')
con2.target = tgt2
con2.track_axis = 'TRACK_NEGATIVE_Z'
con2.up_axis = 'UP_Y'
scene.camera = cam2
scene.render.resolution_x = 1100
scene.render.resolution_y = 440
scene.render.filepath = os.path.join(OUT_DIR, "sideview.png")
bpy.ops.render.render(write_still=True)
print("RENDERED", scene.render.filepath)
