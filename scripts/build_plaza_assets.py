r"""
SkyBench 3D Sky Plaza - Blender 5.3 Ultra-Detailed PBR Asset Builder
Generates 3 glTF 2.0 binary (.glb) assets into C:\Users\harle\skybench\worker\public\models\:
  1. sky_island_base.glb      (<= 1.2 MB)
  2. screen_frame_armored.glb (<= 500 KB)
  3. harbor_helicopter.glb    (<= 250 KB)

Coordinate convention:
  All builder coordinates are specified in glTF / Three.js Y-up space:
    +X = right, +Y = up, +Z = front (toward viewer)
  Helper gl(x, y, z) converts to Blender Z-up space (x, -z, y) so that
  bpy.ops.export_scene.gltf(export_yup=True) outputs exact coordinates.
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

OUT_DIR = r"C:\Users\harle\skybench\worker\public\models"
os.makedirs(OUT_DIR, exist_ok=True)


def gl(x, y, z):
    """Convert glTF Y-up (x, y, z) to Blender Z-up (x, -z, y)."""
    return Vector((x, -z, y))


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def make_pbr(name, color, metallic=0.85, roughness=0.35, emission=None, emission_strength=0.0):
    """Create a clean Principled BSDF material with zero stray emissive on dark metals."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Emission Strength" in bsdf.inputs:
        if emission is not None and emission_strength > 0.0:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        else:
            bsdf.inputs["Emission Color"].default_value = (0.0, 0.0, 0.0, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 0.0
    return mat


def create_materials():
    """Shared industrial shipyard PBR material palette."""
    return {
        "gunmetal": make_pbr("GunmetalSteel", (0.095, 0.105, 0.120), metallic=0.88, roughness=0.36),
        "deck_plate": make_pbr("DeckPlateSteel", (0.135, 0.145, 0.160), metallic=0.82, roughness=0.44),
        "dark_iron": make_pbr("DarkIron", (0.055, 0.060, 0.070), metallic=0.90, roughness=0.46),
        "titanium": make_pbr("DarkTitanium", (0.110, 0.122, 0.142), metallic=0.92, roughness=0.30),
        "brass": make_pbr("BrushedBrass", (0.76, 0.56, 0.24), metallic=0.94, roughness=0.26),
        "bronze": make_pbr("AgedBronze", (0.44, 0.31, 0.16), metallic=0.88, roughness=0.38),
        "basalt": make_pbr("DarkBasaltRock", (0.085, 0.080, 0.076), metallic=0.04, roughness=0.90),
        "basalt_dark": make_pbr("BasaltCrevice", (0.048, 0.045, 0.044), metallic=0.04, roughness=0.94),
        "hazard_yellow": make_pbr("HazardYellow", (0.86, 0.62, 0.08), metallic=0.25, roughness=0.42),
        "hazard_black": make_pbr("HazardBlack", (0.035, 0.038, 0.042), metallic=0.30, roughness=0.50),
        "crate_olive": make_pbr("IndustrialCrate", (0.18, 0.21, 0.19), metallic=0.45, roughness=0.58),
        "pipe_copper": make_pbr("IndustrialCopper", (0.62, 0.34, 0.18), metallic=0.88, roughness=0.34),
        "glass": make_pbr("TintedCockpitGlass", (0.04, 0.08, 0.11), metallic=0.15, roughness=0.08),
        "thruster_glow": make_pbr(
            "ThrusterGlow",
            (1.0, 0.62, 0.16),
            metallic=0.0,
            roughness=0.25,
            emission=(1.0, 0.54, 0.10),
            emission_strength=5.0,
        ),
        "flood_glow": make_pbr(
            "FloodlightGlow",
            (1.0, 0.78, 0.38),
            metallic=0.0,
            roughness=0.20,
            emission=(1.0, 0.72, 0.28),
            emission_strength=3.5,
        ),
        "console_glow": make_pbr(
            "ConsoleScreen",
            (0.14, 0.78, 0.85),
            metallic=0.0,
            roughness=0.18,
            emission=(0.12, 0.82, 0.90),
            emission_strength=2.8,
        ),
    }


def add_box(bm, center_gl, size_gl, rot_gl=(0.0, 0.0, 0.0), bevel=0.0, segs=1):
    """Add a box in glTF coordinates (center_gl, size_gl) with optional glTF XYZ Euler rotation."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.scale(tmp, vec=Vector((size_gl[0], size_gl[2], size_gl[1])), verts=tmp.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(tmp, geom=tmp.edges[:], offset=bevel, segments=segs, affect="EDGES", clamp_overlap=True)
    # Apply rotation: glTF (rx, ry, rz) maps to Blender (rx, -rz, ry)
    if rot_gl != (0.0, 0.0, 0.0):
        mat_rot = Euler((rot_gl[0], -rot_gl[2], rot_gl[1]), "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=mat_rot, verts=tmp.verts)
    bmesh.ops.translate(tmp, vec=gl(*center_gl), verts=tmp.verts)
    merge_bmesh(bm, tmp)


def add_cyl(bm, p1_gl, p2_gl, r1, r2=None, segs=10, cap=True):
    """Add a cylinder/frustum between two glTF points p1_gl and p2_gl."""
    if r2 is None:
        r2 = r1
    v1 = gl(*p1_gl)
    v2 = gl(*p2_gl)
    diff = v2 - v1
    length = diff.length
    if length < 1e-5:
        return
    mid = (v1 + v2) * 0.5
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=cap,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=length,
    )
    mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=mat, verts=tmp.verts)
    merge_bmesh(bm, tmp)


def add_oct_slab(bm, y_bot, y_top, hx_bot, hz_bot, hx_top, hz_top, ch_bot, ch_top):
    """Create a chamfered octagonal slab between glTF y_bot and y_top."""
    def oct_pts(hx, hz, ch, y):
        pts_xz = [
            (-hx + ch, +hz),
            (+hx - ch, +hz),
            (+hx, +hz - ch),
            (+hx, -hz + ch),
            (+hx - ch, -hz),
            (-hx + ch, -hz),
            (-hx, -hz + ch),
            (-hx, +hz - ch),
        ]
        return [gl(x, y, z) for x, z in pts_xz]

    tmp = bmesh.new()
    top_v = [tmp.verts.new(p) for p in oct_pts(hx_top, hz_top, ch_top, y_top)]
    bot_v = [tmp.verts.new(p) for p in oct_pts(hx_bot, hz_bot, ch_bot, y_bot)]
    n = len(top_v)
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new((bot_v[i], bot_v[j], top_v[j], top_v[i]))
    tmp.faces.new(top_v)
    tmp.faces.new(list(reversed(bot_v)))
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    merge_bmesh(bm, tmp)


def merge_bmesh(dst, src):
    """Merge src bmesh into dst bmesh and free src."""
    vmap = [dst.verts.new(v.co) for v in src.verts]
    dst.verts.ensure_lookup_table()
    for f in src.faces:
        try:
            dst.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    src.free()


def finish_object(scene, name, bm, mat, location_gl=(0.0, 0.0, 0.0), parent=None, smooth=False):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    obj.location = gl(*location_gl)
    scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def oct_perimeter(hx, hz, ch):
    return [
        (-hx + ch, +hz),
        (+hx - ch, +hz),
        (+hx, +hz - ch),
        (+hx, -hz + ch),
        (+hx - ch, -hz),
        (-hx + ch, -hz),
        (-hx, -hz + ch),
        (-hx, +hz - ch),
    ]


# =============================================================================
# 1. SKY ISLAND BASE (sky_island_base.glb)
# =============================================================================

def build_sky_island_base():
    scene = reset_scene()
    mats = create_materials()
    root = bpy.data.objects.new("SkyIslandRoot", None)
    scene.collection.objects.link(root)

    bm_gun = bmesh.new()
    bm_deck = bmesh.new()
    bm_iron = bmesh.new()
    bm_brass = bmesh.new()
    bm_bronze = bmesh.new()
    bm_yellow = bmesh.new()
    bm_black = bmesh.new()
    bm_crate = bmesh.new()
    bm_pipe = bmesh.new()
    bm_glass = bmesh.new()
    bm_thruster_glow = bmesh.new()
    bm_flood_glow = bmesh.new()
    bm_console_glow = bmesh.new()

    # --- A. HEAVY TIERED OCTAGONAL STEEL DECK (X: -4.4..+4.4, Z: -3.2..+3.2, Y: -0.65..0.0) ---
    # Upper main deck flange
    add_oct_slab(bm_gun, -0.18, 0.0, 4.40, 3.20, 4.40, 3.20, 1.05, 1.05)
    # Mid tapered apron skirt
    add_oct_slab(bm_iron, -0.46, -0.18, 4.02, 2.88, 4.34, 3.14, 0.96, 1.04)
    # Lower structural collar
    add_oct_slab(bm_gun, -0.65, -0.46, 3.62, 2.56, 3.96, 2.82, 0.88, 0.94)

    # Recessed bolted deck plating panels on top (Y = 0.002..0.022)
    plate_rows = [
        (-2.6, 0.012, -1.8, 2.3, 0.022, 1.5),
        (0.0, 0.012, -1.8, 2.5, 0.022, 1.5),
        (2.6, 0.012, -1.8, 2.3, 0.022, 1.5),
        (-2.7, 0.012, 0.0, 2.4, 0.022, 1.7),
        (0.0, 0.012, 0.0, 2.6, 0.022, 1.7),
        (2.7, 0.012, 0.0, 2.4, 0.022, 1.7),
        (-2.1, 0.012, 1.85, 2.0, 0.022, 1.5),
        (0.0, 0.012, 1.85, 2.0, 0.022, 1.5),
        (2.1, 0.012, 1.85, 2.0, 0.022, 1.5),
    ]
    for cx, cy, cz, sx, sy, sz in plate_rows:
        add_box(bm_deck, (cx, cy, cz), (sx, sy, sz), bevel=0.008, segs=1)
        # Corner rivets on each plate
        for rx in (-sx * 0.44, sx * 0.44):
            for rz in (-sz * 0.44, sz * 0.44):
                add_cyl(bm_brass, (cx + rx, 0.022, cz + rz), (cx + rx, 0.036, cz + rz), 0.032, 0.026, segs=6)

    # Perimeter raised deck curb & warm brass trim strips
    perim_outer = oct_perimeter(4.42, 3.22, 1.06)
    perim_mid = oct_perimeter(4.36, 3.16, 1.04)
    n_p = len(perim_outer)
    for i in range(n_p):
        p1 = perim_outer[i]
        p2 = perim_outer[(i + 1) % n_p]
        dx, dz = p2[0] - p1[0], p2[1] - p1[1]
        edge_len = math.hypot(dx, dz)
        nx, nz = dz / edge_len, -dx / edge_len
        # Upper brass trim rail right under top lip
        add_cyl(bm_brass, (p1[0], -0.04, p1[1]), (p2[0], -0.04, p2[1]), 0.045, 0.045, segs=6)
        # Lower brass trim strip at skirt transition
        q1 = perim_mid[i]
        q2 = perim_mid[(i + 1) % n_p]
        add_cyl(bm_bronze, (q1[0] * 0.965, -0.21, q1[1] * 0.965), (q2[0] * 0.965, -0.21, q2[1] * 0.965), 0.036, 0.036, segs=6)

        # Heavy bolted steel ribs along each apron face
        num_ribs = max(2, int(edge_len / 0.85))
        for k in range(1, num_ribs + 1):
            t = k / (num_ribs + 1)
            rx = p1[0] + dx * t
            rz = p1[1] + dz * t
            yaw = math.atan2(dx, dz)
            add_box(bm_gun, (rx * 0.985, -0.32, rz * 0.985), (0.14, 0.56, 0.24), rot_gl=(0.0, yaw, 0.0), bevel=0.015)
            add_box(bm_brass, (rx * 0.995, -0.14, rz * 0.995), (0.16, 0.07, 0.14), rot_gl=(0.0, yaw, 0.0))

        # Armored corner bumper gussets at vertices
        add_box(bm_brass, (p1[0] * 0.995, -0.12, p1[1] * 0.995), (0.26, 0.22, 0.26), bevel=0.02)

    # Front observation deck inset trim (dramatic front lip)
    add_box(bm_brass, (0.0, 0.018, 3.06), (2.75, 0.036, 0.14), bevel=0.008)
    add_box(bm_iron, (0.0, -0.34, 3.16), (2.40, 0.34, 0.16), bevel=0.02)

    # --- B. SCULPTED JAGGED DARK-BASALT FLOATING ROCK UNDERSIDE (Y: -0.35..-3.8) ---
    bm_rock = bmesh.new()
    rings = 14
    segs = 28
    ring_verts = []

    def rock_noise(angle, t):
        # Deterministic multi-frequency stratified volcanic rock displacement
        n1 = math.sin(angle * 3.0 + 0.6) * 0.22
        n2 = math.cos(angle * 5.0 - t * 4.2) * 0.16
        n3 = math.sin(angle * 8.0 + t * 7.5 + 1.2) * 0.11
        n4 = math.cos(angle * 13.0 - t * 9.0) * 0.06
        strata = math.sin(t * math.pi * 6.5) * 0.12
        return n1 + n2 + n3 + n4 + strata

    for r_idx in range(rings):
        t = r_idx / (rings - 1)  # 0 at top (-0.35), 1 near bottom (-3.55)
        y = -0.35 - t * 3.15
        # Profile: overhang bulge at t=0.15, then craggy taper to tip
        if t < 0.18:
            profile = 1.0 + 0.08 * math.sin((t / 0.18) * math.pi)
        else:
            u = (t - 0.18) / 0.82
            profile = max(0.10, (1.0 - u ** 1.38))

        base_rx = 3.92 * profile
        base_rz = 2.80 * profile
        row = []
        for s_idx in range(segs):
            a = (s_idx / segs) * math.tau
            # Octagonal bias near top so rock hugs the steel collar cleanly
            oct_mod = 1.0 + 0.05 * math.cos(a * 4.0) * (1.0 - t)
            disp = 1.0 + rock_noise(a, t) * (0.28 + 0.72 * t)
            # Carve slight rock pockets around the 3 thruster positions so bells sit nestled cleanly
            px = math.cos(a) * base_rx * oct_mod * disp
            pz = math.sin(a) * base_rz * oct_mod * disp
            # Stratified vertical crag offset
            py = y + math.sin(a * 6.0 + r_idx * 1.1) * 0.11 * t
            row.append(bm_rock.verts.new(gl(px, py, pz)))
        ring_verts.append(row)

    # Side rock faces
    for r_idx in range(rings - 1):
        row_a = ring_verts[r_idx]
        row_b = ring_verts[r_idx + 1]
        for s_idx in range(segs):
            nxt = (s_idx + 1) % segs
            bm_rock.faces.new((row_a[s_idx], row_b[s_idx], row_b[nxt], row_a[nxt]))

    # Top cap (tucked inside deck) and jagged bottom spire tip at Y = -3.80
    top_center = bm_rock.verts.new(gl(0.0, -0.35, 0.0))
    bot_tip = bm_rock.verts.new(gl(0.08, -3.80, -0.05))
    for s_idx in range(segs):
        nxt = (s_idx + 1) % segs
        bm_rock.faces.new((top_center, ring_verts[0][s_idx], ring_verts[0][nxt]))
        bm_rock.faces.new((bot_tip, ring_verts[-1][nxt], ring_verts[-1][s_idx]))

    # Add jagged secondary basalt crag spires/overhangs around the rock mass
    bm_rock_dark = bmesh.new()
    crags = [
        ((-2.6, -1.55, 1.4), (-2.9, -2.55, 1.55), 0.75, 0.14),
        ((2.55, -1.50, 1.35), (2.85, -2.50, 1.48), 0.72, 0.12),
        ((-3.0, -1.25, -0.8), (-3.25, -2.35, -0.95), 0.82, 0.16),
        ((3.0, -1.30, -0.85), (3.20, -2.40, -1.0), 0.80, 0.15),
        ((0.0, -1.60, 2.05), (0.05, -2.95, 2.15), 0.88, 0.15),
        ((-1.45, -1.85, -1.65), (-1.55, -3.20, -1.75), 0.78, 0.14),
        ((1.50, -1.90, -1.60), (1.60, -3.15, -1.70), 0.76, 0.14),
        ((-0.75, -2.55, 0.65), (-0.82, -3.65, 0.72), 0.52, 0.08),
        ((0.85, -2.45, 0.55), (0.90, -3.58, 0.60), 0.50, 0.08),
    ]
    for p1, p2, r1, r2 in crags:
        add_cyl(bm_rock_dark, p1, p2, r1, r2, segs=6, cap=True)

    # --- C. 3 HEAVY ANGLED INDUSTRIAL JET-THRUSTER BELLS ---
    # Positions required: (-1.6, -2.9, 0.9), (1.6, -2.9, 0.9), (0, -3.2, -1.3)
    thrusters = [
        (Vector((-1.6, -2.9, 0.9)), Vector((-0.20, -0.95, 0.22)).normalized()),
        (Vector((1.6, -2.9, 0.9)), Vector((0.20, -0.95, 0.22)).normalized()),
        (Vector((0.0, -3.2, -1.3)), Vector((0.0, -0.94, -0.34)).normalized()),
    ]
    for center, axis in thrusters:
        # Upper mounting collar embedded into rock
        p_top = center - axis * 0.75
        p_mid1 = center - axis * 0.28
        p_mid2 = center + axis * 0.12
        p_mouth = center + axis * 0.42
        add_cyl(bm_iron, tuple(p_top), tuple(p_mid1), 0.64, 0.56, segs=16)
        add_cyl(bm_gun, tuple(p_mid1), tuple(p_mid2), 0.56, 0.66, segs=16)
        add_cyl(bm_iron, tuple(p_mid2), tuple(p_mouth), 0.66, 0.58, segs=16)

        # Brushed brass pressure ring around mid-bell
        add_cyl(bm_brass, tuple(center - axis * 0.06), tuple(center + axis * 0.08), 0.68, 0.68, segs=16)

        # 12 external radial cooling fins around the thruster bell
        up_ref = Vector((0.0, 0.0, 1.0)) if abs(axis.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        u_vec = axis.cross(up_ref).normalized()
        v_vec = axis.cross(u_vec).normalized()
        for f_i in range(12):
            ang = (f_i / 12) * math.tau
            rad_dir = u_vec * math.cos(ang) + v_vec * math.sin(ang)
            f_start = p_mid1 + rad_dir * 0.60
            f_end = p_mouth + rad_dir * 0.62
            add_cyl(bm_gun, tuple(f_start), tuple(f_end), 0.045, 0.032, segs=4)

        # Warm glowing amber inner nozzle ring & core (ThrusterGlow)
        add_cyl(bm_thruster_glow, tuple(center + axis * 0.22), tuple(center + axis * 0.43), 0.48, 0.44, segs=16)
        add_cyl(bm_thruster_glow, tuple(center + axis * 0.10), tuple(center + axis * 0.34), 0.28, 0.18, segs=12)

    # --- D. YELLOW-AND-BLACK INDUSTRIAL SAFETY HANDRAILS (Y = 0..0.58) ---
    rail_perim = oct_perimeter(4.22, 3.04, 1.00)
    for i in range(len(rail_perim)):
        p1 = rail_perim[i]
        p2 = rail_perim[(i + 1) % len(rail_perim)]
        # Edge 0 is the front edge (+Z = 3.04, from X=-3.22 to +3.22). Leave front center (-1.35..+1.35) open!
        if i == 0:
            segments_to_build = [
                (p1, (-1.35, p1[1])),
                ((1.35, p2[1]), p2),
            ]
        else:
            segments_to_build = [(p1, p2)]

        for s1, s2 in segments_to_build:
            dx, dz = s2[0] - s1[0], s2[1] - s1[1]
            elen = math.hypot(dx, dz)
            steps = max(2, int(elen / 0.80))
            for k in range(steps + 1):
                t = k / steps
                sx = s1[0] + dx * t
                sz = s1[1] + dz * t
                bm_post = bm_yellow if (k % 2 == 0) else bm_black
                add_cyl(bm_post, (sx, 0.0, sz), (sx, 0.58, sz), 0.026, 0.024, segs=6)
                add_box(bm_iron, (sx, 0.02, sz), (0.09, 0.04, 0.09))
            # Alternating yellow/black top rail segments + dark mid rail + kickplate
            rail_segs = max(2, int(elen / 0.48))
            for k in range(rail_segs):
                t0 = k / rail_segs
                t1 = (k + 1) / rail_segs
                a = (s1[0] + dx * t0, 0.56, s1[1] + dz * t0)
                b = (s1[0] + dx * t1, 0.56, s1[1] + dz * t1)
                bm_r = bm_yellow if (k % 2 == 0) else bm_black
                add_cyl(bm_r, a, b, 0.028, 0.028, segs=6)
            add_cyl(bm_black, (s1[0], 0.30, s1[1]), (s2[0], 0.30, s2[1]), 0.018, 0.018, segs=6)
            add_cyl(bm_iron, (s1[0], 0.07, s1[1]), (s2[0], 0.07, s2[1]), 0.032, 0.032, segs=4)

    # --- E. TWIN MINIATURE LATTICE SHIPYARD CRANES AT (-3.7, 0, -0.3) AND (+3.7, 0, -0.3) ---
    for side in (-1, 1):
        cx = side * 3.7
        cz = -0.3
        # Heavy bolted pedestal base
        add_box(bm_gun, (cx, 0.22, cz), (0.68, 0.44, 0.68), bevel=0.03)
        add_box(bm_brass, (cx, 0.45, cz), (0.56, 0.06, 0.56), bevel=0.01)

        # 4-post tapered lattice mast from Y = 0.45 to Y = 3.15
        mast_levels = [0.45, 1.12, 1.80, 2.48, 3.15]
        def mast_corners(y_val):
            frac = (y_val - 0.45) / (3.15 - 0.45)
            hw = 0.24 - 0.07 * frac
            return [
                (cx - hw, y_val, cz - hw),
                (cx + hw, y_val, cz - hw),
                (cx + hw, y_val, cz + hw),
                (cx - hw, y_val, cz + hw),
            ]

        for lvl in range(len(mast_levels) - 1):
            c_bot = mast_corners(mast_levels[lvl])
            c_top = mast_corners(mast_levels[lvl + 1])
            for j in range(4):
                jn = (j + 1) % 4
                # Corner posts
                add_cyl(bm_bronze, c_bot[j], c_top[j], 0.032, 0.028, segs=6)
                # Horizontal ring
                add_cyl(bm_gun, c_top[j], c_top[jn], 0.020, 0.020, segs=5)
                # Diagonal lattice brace
                add_cyl(bm_gun, c_bot[j], c_top[jn], 0.015, 0.015, segs=4)

        # Operator cab & slew turret at Y = 2.95..3.45
        add_box(bm_gun, (cx - side * 0.10, 3.22, cz + 0.14), (0.48, 0.42, 0.54), bevel=0.025)
        add_box(bm_glass, (cx - side * 0.22, 3.24, cz + 0.36), (0.28, 0.24, 0.12))
        add_box(bm_brass, (cx, 3.00, cz), (0.50, 0.12, 0.50), bevel=0.015)

        # Upper A-frame apex gantry rising to exact Y = 4.60
        apex = (cx, 4.60, cz)
        c_top = mast_corners(3.15)
        for pt in c_top:
            add_cyl(bm_bronze, pt, apex, 0.024, 0.020, segs=6)
        add_cyl(bm_flood_glow, (cx, 4.58, cz), (cx, 4.66, cz), 0.045, 0.035, segs=8)

        # Angled lattice jib boom pointing inward & slightly forward
        jib_dir = Vector((-side * 0.88, 0.56, 0.34)).normalized()
        jib_base = Vector((cx, 3.20, cz))
        jib_len = 2.05
        jib_tip = jib_base + jib_dir * jib_len
        side_perp = jib_dir.cross(Vector((0.0, 1.0, 0.0))).normalized()
        up_perp = side_perp.cross(jib_dir).normalized()

        jib_steps = 5
        for k in range(jib_steps):
            t0 = k / jib_steps
            t1 = (k + 1) / jib_steps
            w0 = 0.16 * (1.0 - 0.55 * t0)
            w1 = 0.16 * (1.0 - 0.55 * t1)
            h0 = 0.20 * (1.0 - 0.50 * t0)
            h1 = 0.20 * (1.0 - 0.50 * t1)
            p0 = jib_base + jib_dir * (jib_len * t0)
            p1 = jib_base + jib_dir * (jib_len * t1)
            b0_l, b0_r, b0_t = p0 - side_perp * w0, p0 + side_perp * w0, p0 + up_perp * h0
            b1_l, b1_r, b1_t = p1 - side_perp * w1, p1 + side_perp * w1, p1 + up_perp * h1
            # 3 main chords
            add_cyl(bm_bronze, tuple(b0_l), tuple(b1_l), 0.020, 0.017, segs=5)
            add_cyl(bm_bronze, tuple(b0_r), tuple(b1_r), 0.020, 0.017, segs=5)
            add_cyl(bm_yellow, tuple(b0_t), tuple(b1_t), 0.022, 0.018, segs=5)
            # Cross bracing
            add_cyl(bm_gun, tuple(b0_l), tuple(b1_t), 0.012, 0.012, segs=4)
            add_cyl(bm_gun, tuple(b0_r), tuple(b1_t), 0.012, 0.012, segs=4)
            add_cyl(bm_gun, tuple(b1_l), tuple(b1_r), 0.012, 0.012, segs=4)

        # Rear counterweight boom + brass/steel counterweight blocks
        cw_tip = jib_base + Vector((side * 0.78, 0.08, -0.22))
        add_cyl(bm_gun, tuple(jib_base), tuple(cw_tip), 0.055, 0.045, segs=6)
        add_box(bm_iron, tuple(cw_tip), (0.34, 0.30, 0.36), bevel=0.02)
        add_box(bm_brass, (cw_tip.x, cw_tip.y + 0.16, cw_tip.z), (0.36, 0.06, 0.38))

        # Tension cables from apex to jib tip and counterweight
        add_cyl(bm_iron, apex, tuple(jib_tip), 0.010, 0.010, segs=4)
        add_cyl(bm_iron, apex, tuple(cw_tip + Vector((0.0, 0.15, 0.0))), 0.010, 0.010, segs=4)

        # Hanging hoist cable + pulley block + tiny brass hook
        hook_pos = Vector((jib_tip.x, jib_tip.y - 1.15, jib_tip.z))
        add_cyl(bm_iron, tuple(jib_tip), tuple(hook_pos), 0.008, 0.008, segs=4)
        add_box(bm_yellow, tuple(hook_pos), (0.12, 0.16, 0.08), bevel=0.015)
        add_cyl(bm_brass, (hook_pos.x, hook_pos.y - 0.08, hook_pos.z), (hook_pos.x, hook_pos.y - 0.22, hook_pos.z), 0.022, 0.014, segs=6)

    # --- F. DECK PROPS ---
    # 1. Angled holographic/armored control terminal console at (-2.7, 0, 1.35)
    con_x, con_z = -2.7, 1.35
    con_yaw = 0.42
    add_box(bm_gun, (con_x, 0.42, con_z), (0.58, 0.84, 0.46), rot_gl=(0.0, con_yaw, 0.0), bevel=0.025)
    add_box(bm_brass, (con_x, 0.05, con_z), (0.68, 0.10, 0.56), rot_gl=(0.0, con_yaw, 0.0), bevel=0.015)
    # Tilted armored screen hood & glowing cyan display
    add_box(bm_titanium := bm_gun, (con_x + 0.04, 0.96, con_z + 0.06), (0.62, 0.42, 0.10), rot_gl=(-0.42, con_yaw, 0.0), bevel=0.02)
    add_box(bm_console_glow, (con_x + 0.07, 0.97, con_z + 0.10), (0.50, 0.30, 0.03), rot_gl=(-0.42, con_yaw, 0.0))
    # Keypad deck ledge
    add_box(bm_iron, (con_x + 0.10, 0.72, con_z + 0.22), (0.54, 0.08, 0.22), rot_gl=(0.25, con_yaw, 0.0), bevel=0.01)

    # 2. Riveted industrial cargo crates
    crates = [
        ((2.65, 0.26, 1.55), (0.66, 0.52, 0.54), -0.18),
        ((3.22, 0.20, 0.96), (0.48, 0.40, 0.46), 0.24),
        ((2.75, 0.66, 1.50), (0.42, 0.30, 0.38), 0.12),
        ((-3.15, 0.22, 0.62), (0.54, 0.44, 0.48), 0.32),
    ]
    for pos, sz, yaw in crates:
        add_box(bm_crate, pos, sz, rot_gl=(0.0, yaw, 0.0), bevel=0.02)
        add_box(bm_brass, (pos[0], pos[1] + sz[1] * 0.48, pos[2]), (sz[0] * 1.03, 0.045, sz[2] * 1.03), rot_gl=(0.0, yaw, 0.0))
        add_box(bm_iron, (pos[0], pos[1] - sz[1] * 0.44, pos[2]), (sz[0] * 1.04, 0.06, sz[2] * 1.04), rot_gl=(0.0, yaw, 0.0))

    # 3. Coiled / segmented hazard pipes along deck edges
    pipe_runs = [
        ((-3.6, 0.10, -1.9), (-1.8, 0.10, -2.75)),
        ((-3.5, 0.22, -1.8), (-1.75, 0.22, -2.65)),
        ((3.6, 0.10, -1.9), (1.8, 0.10, -2.75)),
        ((3.5, 0.22, -1.8), (1.75, 0.22, -2.65)),
    ]
    for p1, p2 in pipe_runs:
        add_cyl(bm_pipe, p1, p2, 0.055, 0.055, segs=8)
        # Pipe flange collars
        for t in (0.15, 0.50, 0.85):
            fx = p1[0] + (p2[0] - p1[0]) * t
            fy = p1[1] + (p2[1] - p1[1]) * t
            fz = p1[2] + (p2[2] - p1[2]) * t
            dx, dz = p2[0] - p1[0], p2[2] - p1[2]
            elen = math.hypot(dx, dz)
            ux, uz = dx / elen, dz / elen
            add_cyl(bm_brass, (fx - ux * 0.04, fy, fz - uz * 0.04), (fx + ux * 0.04, fy, fz + uz * 0.04), 0.075, 0.075, segs=8)

    # 4. 4 small warm floodlight bollards around the deck edge
    bollards = [
        (-1.55, 0.0, 2.84),
        (1.55, 0.0, 2.84),
        (-3.75, 0.0, 1.75),
        (3.75, 0.0, 1.75),
    ]
    for bx, by, bz in bollards:
        add_cyl(bm_iron, (bx, 0.0, bz), (bx, 0.44, bz), 0.095, 0.075, segs=8)
        add_cyl(bm_flood_glow, (bx, 0.44, bz), (bx, 0.56, bz), 0.068, 0.068, segs=8)
        add_cyl(bm_brass, (bx, 0.56, bz), (bx, 0.62, bz), 0.092, 0.050, segs=8)

    # Link all meshes to scene
    finish_object(scene, "DeckStructure", bm_gun, mats["gunmetal"], parent=root)
    finish_object(scene, "DeckPlates", bm_deck, mats["deck_plate"], parent=root)
    finish_object(scene, "DeckIronDetails", bm_iron, mats["dark_iron"], parent=root)
    finish_object(scene, "BrassTrimAndClamps", bm_brass, mats["brass"], parent=root)
    finish_object(scene, "CraneLatticeBronze", bm_bronze, mats["bronze"], parent=root)
    finish_object(scene, "SafetyRailsYellow", bm_yellow, mats["hazard_yellow"], parent=root)
    finish_object(scene, "SafetyRailsBlack", bm_black, mats["hazard_black"], parent=root)
    finish_object(scene, "CargoCrates", bm_crate, mats["crate_olive"], parent=root)
    finish_object(scene, "HazardPipes", bm_pipe, mats["pipe_copper"], parent=root)
    finish_object(scene, "CraneCabGlass", bm_glass, mats["glass"], parent=root)
    finish_object(scene, "BasaltUndersideRock", bm_rock, mats["basalt"], parent=root, smooth=False)
    finish_object(scene, "BasaltCragSpires", bm_rock_dark, mats["basalt_dark"], parent=root, smooth=False)
    finish_object(scene, "ThrusterGlowRings", bm_thruster_glow, mats["thruster_glow"], parent=root)
    finish_object(scene, "FloodlightLenses", bm_flood_glow, mats["flood_glow"], parent=root)
    finish_object(scene, "ConsoleDisplay", bm_console_glow, mats["console_glow"], parent=root)

    out_path = os.path.join(OUT_DIR, "sky_island_base.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_apply=True, export_yup=True)
    return out_path


# =============================================================================
# 2. ARMORED SCREEN FRAME (screen_frame_armored.glb)
# =============================================================================

def build_screen_frame_armored():
    scene = reset_scene()
    mats = create_materials()
    root = bpy.data.objects.new("ScreenFrameRoot", None)
    scene.collection.objects.link(root)

    bm_ti = bmesh.new()
    bm_iron = bmesh.new()
    bm_brass = bmesh.new()
    bm_bronze = bmesh.new()
    bm_pipe = bmesh.new()
    bm_glow = bmesh.new()

    # Exact 16:9 inner aperture centered at (0, 2.35, 0.08):
    #   Width = 6.20 -> X in [-3.10, +3.10]
    #   Height = 3.49 -> Y in [0.605, 4.095]
    #   Aperture Z = 0.08..0.14 MUST BE 100% CLEAR!
    #   Dark recessed backing plate behind at Z = -0.18 (occupies Z = -0.34..-0.18).
    ap_x = 3.10
    ap_y_bot = 0.605
    ap_y_top = 4.095
    ap_y_mid = 2.35

    # 1. Dark recessed backing plate (front face at exact Z = -0.18)
    add_box(bm_iron, (0.0, ap_y_mid, -0.26), (6.46, 3.74, 0.16))
    # Rear structural stiffening ribs behind the backing plate (Z = -0.44..-0.34)
    for rx in (-2.2, -0.75, 0.75, 2.2):
        add_box(bm_ti, (rx, ap_y_mid, -0.39), (0.18, 3.60, 0.10), bevel=0.015)
    for ry in (1.45, 2.35, 3.25):
        add_box(bm_ti, (0.0, ry, -0.39), (6.30, 0.16, 0.10), bevel=0.015)

    # 2. Heavy chamfered dark-titanium perimeter frame around exact aperture
    # Left & right vertical pillars (X outside [-3.10, +3.10])
    pillar_w = 0.42
    pillar_h = 4.22
    for side in (-1, 1):
        px = side * (ap_x + pillar_w * 0.5)
        add_box(bm_ti, (px, ap_y_mid, -0.05), (pillar_w, pillar_h, 0.52), bevel=0.045, segs=2)
        # Inner brass bezel liner (stays strictly outside +/-3.10)
        bx = side * (ap_x + 0.055)
        add_box(bm_brass, (bx, ap_y_mid, 0.12), (0.11, 3.56, 0.18), bevel=0.015)
        # Side armor ribs & bolt bosses
        for ry in (1.15, 1.95, 2.75, 3.55):
            add_box(bm_bronze, (side * (ap_x + pillar_w + 0.04), ry, -0.04), (0.10, 0.24, 0.34), bevel=0.015)

    # Top & bottom horizontal beams (Y outside [0.605, 4.095])
    beam_h_top = 0.36
    beam_h_bot = 0.38
    frame_full_w = (ap_x + pillar_w) * 2.0
    add_box(bm_ti, (0.0, ap_y_top + beam_h_top * 0.5, -0.04), (frame_full_w, beam_h_top, 0.54), bevel=0.045, segs=2)
    add_box(bm_ti, (0.0, ap_y_bot - beam_h_bot * 0.5, -0.04), (frame_full_w, beam_h_bot, 0.54), bevel=0.045, segs=2)
    # Top & bottom inner brass bezel liners (outside [0.605, 4.095])
    add_box(bm_brass, (0.0, ap_y_top + 0.055, 0.12), (6.36, 0.11, 0.18), bevel=0.015)
    add_box(bm_brass, (0.0, ap_y_bot - 0.055, 0.12), (6.36, 0.11, 0.18), bevel=0.015)

    # 3. Sculpted protruding brushed-brass corner armor clamps at all 4 corners
    corners = [
        (-1, -1, -(ap_x + 0.22), ap_y_bot - 0.19),
        (1, -1, +(ap_x + 0.22), ap_y_bot - 0.19),
        (-1, 1, -(ap_x + 0.22), ap_y_top + 0.19),
        (1, 1, +(ap_x + 0.22), ap_y_top + 0.19),
    ]
    for sx, sy, cx, cy in corners:
        # L-shaped heavy armor clamp block
        add_box(bm_brass, (cx, cy, 0.02), (0.56, 0.48, 0.64), bevel=0.04, segs=2)
        add_box(bm_brass, (cx - sx * 0.36, cy, 0.14), (0.34, 0.22, 0.32), bevel=0.025)
        add_box(bm_brass, (cx, cy - sy * 0.34, 0.14), (0.24, 0.34, 0.32), bevel=0.025)
        # Corner hex bolts on front face
        add_cyl(bm_iron, (cx, cy, 0.30), (cx, cy, 0.38), 0.065, 0.055, segs=6)
        # Tiny corner amber status lens
        add_box(bm_glow, (cx + sx * 0.18, cy + sy * 0.14, 0.24), (0.06, 0.06, 0.06))

    # 4. Bolted steel side struts & pedestal mounts anchored to deck (Y = 0.0)
    for side in (-1, 1):
        # Main deck anchor feet under lower beam
        fx = side * 2.55
        add_box(bm_iron, (fx, 0.14, -0.04), (0.76, 0.28, 0.78), bevel=0.03)
        add_box(bm_brass, (fx, 0.03, -0.04), (0.88, 0.06, 0.90), bevel=0.015)
        for bx in (-0.34, 0.34):
            for bz in (-0.34, 0.34):
                add_cyl(bm_iron, (fx + bx, 0.05, -0.04 + bz), (fx + bx, 0.12, -0.04 + bz), 0.042, 0.036, segs=6)

        # Outer angled side hydraulic buttress struts anchored to deck
        add_box(bm_iron, (side * 3.86, 0.07, -0.04), (0.34, 0.14, 0.44), bevel=0.02)
        add_cyl(bm_ti, (side * 3.86, 0.10, -0.04), (side * 3.48, 1.55, -0.04), 0.095, 0.075, segs=8)
        add_cyl(bm_brass, (side * 3.68, 0.78, -0.04), (side * 3.64, 0.94, -0.04), 0.125, 0.125, segs=8)

        # Rear diagonal A-frame support braces
        add_box(bm_iron, (side * 2.35, 0.07, -1.18), (0.34, 0.14, 0.38), bevel=0.02)
        add_cyl(bm_ti, (side * 2.35, 0.10, -1.18), (side * 2.35, 3.15, -0.36), 0.075, 0.065, segs=8)
        add_cyl(bm_bronze, (side * 2.35, 0.85, -0.94), (side * 2.35, 0.85, -0.34), 0.045, 0.045, segs=6)

        # Industrial cable conduits looping from lower side pillars into deck junction box
        add_box(bm_iron, (side * 3.66, 0.12, -0.34), (0.24, 0.24, 0.24), bevel=0.02)
        add_cyl(bm_pipe, (side * 3.48, 0.95, -0.18), (side * 3.74, 0.58, -0.28), 0.042, 0.042, segs=8)
        add_cyl(bm_pipe, (side * 3.74, 0.58, -0.28), (side * 3.66, 0.18, -0.34), 0.042, 0.042, segs=8)

    # 5. Chamfered top header sign gantry bracket (Y = 4.28..5.18, backing plate front at Z = 0.0)
    # Neck pylons bridging main top beam into gantry
    for side in (-1, 1):
        add_box(bm_ti, (side * 1.95, 4.44, -0.08), (0.28, 0.32, 0.26), bevel=0.02)
        add_box(bm_brass, (side * 1.95, 4.46, 0.01), (0.32, 0.12, 0.12), bevel=0.01)

    # Dark steel backing plate with front surface at exact Z = 0.0 (Z = -0.14..0.0)
    # Leaves Z = 0.14 completely clear for crisp Three.js canvas sign!
    add_box(bm_iron, (0.0, 4.78, -0.07), (4.68, 0.68, 0.14))

    # Chamfered outer gantry frame perimeter around the header sign (Y = 4.38..5.18)
    # Bottom & top gantry bars
    add_box(bm_ti, (0.0, 4.41, -0.05), (4.96, 0.14, 0.24), bevel=0.02)
    add_box(bm_ti, (0.0, 5.14, -0.05), (4.76, 0.14, 0.24), bevel=0.02)
    # Left & right angled gantry end brackets
    for side in (-1, 1):
        add_box(bm_ti, (side * 2.42, 4.78, -0.05), (0.18, 0.78, 0.24), bevel=0.02)
        add_box(bm_brass, (side * 2.44, 5.10, -0.02), (0.24, 0.18, 0.28), bevel=0.02)
        add_box(bm_brass, (side * 2.44, 4.44, -0.02), (0.24, 0.18, 0.28), bevel=0.02)
    # Top center brass crest accent
    add_box(bm_brass, (0.0, 5.20, -0.04), (1.30, 0.09, 0.18), bevel=0.015)

    finish_object(scene, "ArmoredFrameTitanium", bm_ti, mats["titanium"], parent=root)
    finish_object(scene, "BackingPlateAndMounts", bm_iron, mats["dark_iron"], parent=root)
    finish_object(scene, "BrassArmorClamps", bm_brass, mats["brass"], parent=root)
    finish_object(scene, "BronzeRibs", bm_bronze, mats["bronze"], parent=root)
    finish_object(scene, "CableConduits", bm_pipe, mats["pipe_copper"], parent=root)
    finish_object(scene, "FrameStatusLights", bm_glow, mats["flood_glow"], parent=root)

    out_path = os.path.join(OUT_DIR, "screen_frame_armored.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_apply=True, export_yup=True)
    return out_path


# =============================================================================
# 3. HARBOR HELICOPTER (harbor_helicopter.glb)
# =============================================================================

def build_harbor_helicopter():
    scene = reset_scene()
    mats = create_materials()

    # Main helicopter fuselage root centered at (0, 0, 0), length ~3.2 facing +Z
    bm_body = bmesh.new()
    bm_amber = bmesh.new()
    bm_iron = bmesh.new()
    bm_brass = bmesh.new()
    bm_glass = bmesh.new()

    # --- Fuselage Cabin (Z: -0.65..+1.28) ---
    # Main central cabin box with generous bevel
    add_box(bm_body, (0.0, 0.08, 0.15), (0.76, 0.64, 1.38), bevel=0.12, segs=2)
    # Tapered aerodynamic nose cone (+Z)
    add_cyl(bm_body, (0.0, -0.02, 0.72), (0.0, -0.08, 1.30), 0.36, 0.14, segs=12)
    # Lower nose chin fairing with amber hazard stripe
    add_box(bm_amber, (0.0, -0.14, 0.45), (0.78, 0.12, 1.12), bevel=0.03)
    add_cyl(bm_amber, (0.0, -0.08, 1.14), (0.0, -0.09, 1.32), 0.21, 0.12, segs=10)

    # Sloped dark-tinted cockpit windshield & side windows
    add_box(bm_glass, (0.0, 0.18, 0.86), (0.62, 0.34, 0.46), rot_gl=(0.55, 0.0, 0.0), bevel=0.05)
    add_box(bm_glass, (0.0, 0.16, 0.32), (0.79, 0.26, 0.62), bevel=0.02)
    # Window center mullion strut
    add_box(bm_iron, (0.0, 0.20, 0.92), (0.05, 0.34, 0.44), rot_gl=(0.55, 0.0, 0.0))

    # --- Twin Overhead Turbine Nacelles + Rotor Mast ---
    for side in (-1, 1):
        add_cyl(bm_body, (side * 0.19, 0.46, -0.45), (side * 0.19, 0.48, 0.48), 0.16, 0.15, segs=12)
        add_cyl(bm_brass, (side * 0.19, 0.46, -0.45), (side * 0.19, 0.46, -0.60), 0.13, 0.10, segs=10)
        add_cyl(bm_iron, (side * 0.19, 0.48, 0.46), (side * 0.19, 0.48, 0.56), 0.14, 0.12, segs=10)
    # Amber turbine cowling trim band
    add_box(bm_amber, (0.0, 0.50, 0.02), (0.56, 0.14, 0.48), bevel=0.03)
    # Main rotor drive shaft housing up to Y = 0.85
    add_cyl(bm_iron, (0.0, 0.45, 0.0), (0.0, 0.84, 0.0), 0.10, 0.075, segs=10)

    # --- Tubular Landing Skids ---
    for side in (-1, 1):
        sx = side * 0.46
        # Main skid tube
        add_cyl(bm_iron, (sx, -0.46, -0.62), (sx, -0.46, 0.84), 0.032, 0.032, segs=8)
        # Upturned front skid tip
        add_cyl(bm_iron, (sx, -0.46, 0.84), (sx, -0.34, 1.02), 0.032, 0.026, segs=8)
        # Front & rear diagonal struts into belly
        add_cyl(bm_iron, (sx, -0.45, 0.52), (side * 0.26, -0.18, 0.46), 0.024, 0.024, segs=6)
        add_cyl(bm_iron, (sx, -0.45, -0.26), (side * 0.26, -0.18, -0.24), 0.024, 0.024, segs=6)
        # Brass step plate on skid strut
        add_box(bm_brass, (side * 0.39, -0.34, 0.14), (0.09, 0.025, 0.44))

    # --- Tapered Tail Boom & Stabilizer Fins (Z: -0.52..-1.92) ---
    add_cyl(bm_body, (0.0, 0.20, -0.48), (0.0, 0.34, -1.88), 0.24, 0.085, segs=8)
    # Horizontal tailplane stabilizers
    add_box(bm_body, (0.0, 0.30, -1.42), (0.82, 0.045, 0.22), bevel=0.01)
    add_box(bm_amber, (0.0, 0.30, -1.42), (0.86, 0.035, 0.08))
    # Swept vertical tail fin
    add_box(bm_body, (0.0, 0.46, -1.82), (0.065, 0.56, 0.30), rot_gl=(-0.32, 0.0, 0.0), bevel=0.015)
    add_box(bm_amber, (0.0, 0.68, -1.88), (0.072, 0.14, 0.26), rot_gl=(-0.32, 0.0, 0.0))
    # Tail rotor gearbox housing at (0.06, 0.52, -1.85)
    add_cyl(bm_iron, (0.0, 0.52, -1.85), (0.12, 0.52, -1.85), 0.055, 0.042, segs=8)

    body_obj = finish_object(scene, "HelicopterBody", bm_body, mats["gunmetal"])
    finish_object(scene, "HelicopterAmberLivery", bm_amber, mats["hazard_yellow"], parent=body_obj)
    finish_object(scene, "HelicopterSkidsAndHardware", bm_iron, mats["dark_iron"], parent=body_obj)
    finish_object(scene, "HelicopterBrassTrim", bm_brass, mats["brass"], parent=body_obj)
    finish_object(scene, "HelicopterCockpitGlass", bm_glass, mats["glass"], parent=body_obj)

    # --- Distinct child mesh: MainRotor pivoting around (0, 0.85, 0) ---
    bm_mr = bmesh.new()
    # Central rotor hub cap at local (0, 0, 0)
    add_cyl(bm_mr, (0.0, -0.05, 0.0), (0.0, 0.08, 0.0), 0.12, 0.09, segs=12)
    # 4 pitched main rotor blades (radius ~1.58)
    for i in range(4):
        yaw = (i / 4) * math.tau
        # Blade arm + airfoil plank
        bx = math.cos(yaw) * 0.82
        bz = math.sin(yaw) * 0.82
        add_box(bm_mr, (bx, 0.01, bz), (1.56, 0.022, 0.11), rot_gl=(0.08, -yaw, 0.0), bevel=0.006)
    finish_object(scene, "MainRotor", bm_mr, mats["dark_iron"], location_gl=(0.0, 0.85, 0.0), parent=body_obj)

    # --- Distinct child mesh: TailRotor pivoting around (0.12, 0.52, -1.85) ---
    bm_tr = bmesh.new()
    add_cyl(bm_tr, (-0.02, 0.0, 0.0), (0.04, 0.0, 0.0), 0.042, 0.032, segs=8)
    # 4 tail rotor blades in local YZ plane (rotating around local X)
    for i in range(4):
        ang = (i / 4) * math.tau
        by = math.cos(ang) * 0.15
        bz = math.sin(ang) * 0.15
        add_box(bm_tr, (0.015, by, bz), (0.014, 0.26, 0.042), rot_gl=(ang, 0.0, 0.0), bevel=0.003)
    finish_object(scene, "TailRotor", bm_tr, mats["hazard_yellow"], location_gl=(0.12, 0.52, -1.85), parent=body_obj)

    out_path = os.path.join(OUT_DIR, "harbor_helicopter.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_apply=True, export_yup=True)
    return out_path


def main():
    outputs = [
        build_sky_island_base(),
        build_screen_frame_armored(),
        build_harbor_helicopter(),
    ]
    print("\n=== SkyBench Plaza GLB Build Complete ===")
    for p in outputs:
        sz = os.path.getsize(p)
        print(f"  {os.path.basename(p)}: {sz:,} bytes ({sz / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
