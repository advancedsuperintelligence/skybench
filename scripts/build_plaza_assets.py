r"""
SkyBench 3D Sky Plaza - AAA Blender 5.3 Hard-Surface & Organic Rock Asset Builder
Generates 3 photorealistic PBR glTF 2.0 binary (.glb) assets into
C:\Users\harle\skybench\worker\public\models\:
  1. sky_island_base.glb      (15k-25k tris, 1024x1024 PBR maps, <= 5.5 MB)
  2. screen_frame_armored.glb (1024x1024 PBR maps, <= 1.8 MB)
  3. harbor_helicopter.glb    (polished rotorcraft)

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
from mathutils import Vector, Matrix, Euler, noise

OUT_DIR = r"C:\Users\harle\skybench\worker\public\models"
TEX_DIR = r"C:\Users\harle\skybench\scripts\textures"
os.makedirs(OUT_DIR, exist_ok=True)


def gl(x, y, z):
    """Convert glTF Y-up (x, y, z) to Blender Z-up (x, -z, y)."""
    return Vector((x, -z, y))


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


# =============================================================================
# PBR TEXTURE & MATERIAL HELPERS
# =============================================================================

_IMAGE_CACHE = {}


def load_tex(filename, colorspace="sRGB"):
    """Load an image once per scene reset and set its colorspace."""
    key = (filename, colorspace)
    img = _IMAGE_CACHE.get(key)
    if img is not None:
        try:
            _ = img.name
            return img
        except ReferenceError:
            pass
    path = os.path.join(TEX_DIR, filename)
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    _IMAGE_CACHE[key] = img
    return img


def make_textured_pbr(
    name,
    albedo_file,
    normal_file,
    roughness_file,
    metallic=0.85,
    normal_strength=1.0,
    tint=None,
    uv_scale=(1.0, 1.0),
):
    """Create a Principled BSDF material wired to 1024x1024 PBR textures with zero emission."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links

    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    if "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 0.0

    # Shared UV mapping
    tex_coord = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    # Albedo (sRGB)
    tex_alb = nodes.new("ShaderNodeTexImage")
    tex_alb.image = load_tex(albedo_file, "sRGB")
    links.new(mapping.outputs["Vector"], tex_alb.inputs["Vector"])

    if tint is not None:
        mix_node = nodes.new("ShaderNodeMix")
        mix_node.data_type = "RGBA"
        mix_node.blend_type = "MULTIPLY"
        mix_node.inputs["Factor"].default_value = 1.0
        mix_node.inputs[7].default_value = (*tint, 1.0)
        links.new(tex_alb.outputs["Color"], mix_node.inputs[6])
        links.new(mix_node.outputs[2], bsdf.inputs["Base Color"])
    else:
        links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    # Roughness (Non-Color)
    tex_rough = nodes.new("ShaderNodeTexImage")
    tex_rough.image = load_tex(roughness_file, "Non-Color")
    links.new(mapping.outputs["Vector"], tex_rough.inputs["Vector"])
    links.new(tex_rough.outputs["Color"], bsdf.inputs["Roughness"])

    # Normal Map (Non-Color -> Normal Map node)
    tex_norm = nodes.new("ShaderNodeTexImage")
    tex_norm.image = load_tex(normal_file, "Non-Color")
    links.new(mapping.outputs["Vector"], tex_norm.inputs["Vector"])

    norm_map = nodes.new("ShaderNodeNormalMap")
    norm_map.inputs["Strength"].default_value = normal_strength
    links.new(tex_norm.outputs["Color"], norm_map.inputs["Color"])
    links.new(norm_map.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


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


def create_materials(include_rock=True):
    """Shared industrial shipyard + volcanic basalt PBR material palette."""
    _IMAGE_CACHE.clear()
    mats = {
        # Textured PBR metals (zero emission!)
        "gunmetal": make_textured_pbr(
            "GunmetalSteelPBR",
            "steel_albedo.png", "steel_normal.png", "steel_roughness.png",
            metallic=0.86, normal_strength=1.05, tint=(0.82, 0.85, 0.90),
        ),
        "deck_plate": make_textured_pbr(
            "DeckPlateSteelPBR",
            "steel_albedo.png", "steel_normal.png", "steel_roughness.png",
            metallic=0.82, normal_strength=1.15, tint=(0.95, 0.96, 0.98),
        ),
        "dark_iron": make_textured_pbr(
            "DarkIronPBR",
            "steel_albedo.png", "steel_normal.png", "steel_roughness.png",
            metallic=0.90, normal_strength=0.95, tint=(0.45, 0.48, 0.52),
        ),
        "titanium": make_textured_pbr(
            "DarkTitaniumPBR",
            "steel_albedo.png", "steel_normal.png", "steel_roughness.png",
            metallic=0.92, normal_strength=1.00, tint=(0.66, 0.70, 0.78),
        ),
        "brass": make_textured_pbr(
            "WeatheredBrassPBR",
            "brass_albedo.png", "brass_normal.png", "brass_roughness.png",
            metallic=0.93, normal_strength=0.90,
        ),
        "bronze": make_textured_pbr(
            "AgedBronzePBR",
            "brass_albedo.png", "brass_normal.png", "brass_roughness.png",
            metallic=0.88, normal_strength=0.95, tint=(0.64, 0.56, 0.46),
        ),
        # Non-textured utility accents (zero emission)
        "hazard_yellow": make_pbr("HazardYellow", (0.86, 0.60, 0.07), metallic=0.22, roughness=0.44),
        "hazard_black": make_pbr("HazardBlack", (0.038, 0.040, 0.045), metallic=0.28, roughness=0.52),
        "crate_olive": make_pbr("IndustrialCrate", (0.17, 0.20, 0.18), metallic=0.42, roughness=0.58),
        "pipe_copper": make_pbr("IndustrialCopper", (0.60, 0.33, 0.17), metallic=0.88, roughness=0.34),
        "glass": make_pbr("TintedCockpitGlass", (0.04, 0.08, 0.11), metallic=0.15, roughness=0.08),
        # Allowed emissive materials ONLY
        "thruster_glow": make_pbr(
            "ThrusterGlow",
            (1.0, 0.62, 0.16),
            metallic=0.0,
            roughness=0.22,
            emission=(1.0, 0.52, 0.08),
            emission_strength=6.0,
        ),
        "flood_glow": make_pbr(
            "FloodlightGlow",
            (1.0, 0.78, 0.38),
            metallic=0.0,
            roughness=0.20,
            emission=(1.0, 0.70, 0.25),
            emission_strength=3.8,
        ),
        "console_glow": make_pbr(
            "ConsoleScreen",
            (0.14, 0.78, 0.85),
            metallic=0.0,
            roughness=0.18,
            emission=(0.12, 0.82, 0.90),
            emission_strength=3.0,
        ),
        "frame_status": make_pbr(
            "FrameStatusLights",
            (1.0, 0.72, 0.24),
            metallic=0.0,
            roughness=0.18,
            emission=(1.0, 0.68, 0.20),
            emission_strength=3.5,
        ),
    }
    if include_rock:
        mats["basalt"] = make_textured_pbr(
            "CraggyBasaltRockPBR",
            "rock_albedo.png", "rock_normal.png", "rock_roughness.png",
            metallic=0.03, normal_strength=1.35,
        )
        mats["basalt_dark"] = make_textured_pbr(
            "CraggyBasaltDeepPBR",
            "rock_albedo.png", "rock_normal.png", "rock_roughness.png",
            metallic=0.03, normal_strength=1.45, tint=(0.68, 0.65, 0.63),
        )
    return mats


# =============================================================================
# GEOMETRY & UV HELPERS
# =============================================================================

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


def apply_box_uv(bm, scale=0.35):
    """Fast, seamless triplanar box-projection UV unwrap directly in bmesh."""
    uv_layer = bm.loops.layers.uv.verify()
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax and az >= ay:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * scale, co.y * scale)
        elif ax >= ay:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.y * scale, co.z * scale)
        else:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * scale, co.z * scale)


def add_box(bm, center_gl, size_gl, rot_gl=(0.0, 0.0, 0.0), bevel=0.0, segs=1):
    """Add a box in glTF coordinates (center_gl, size_gl) with optional glTF XYZ Euler rotation."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.scale(tmp, vec=Vector((size_gl[0], size_gl[2], size_gl[1])), verts=tmp.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(tmp, geom=tmp.edges[:], offset=bevel, segments=segs, affect="EDGES", clamp_overlap=True)
    if rot_gl != (0.0, 0.0, 0.0):
        mat_rot = Euler((rot_gl[0], -rot_gl[2], rot_gl[1]), "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=mat_rot, verts=tmp.verts)
    bmesh.ops.translate(tmp, vec=gl(*center_gl), verts=tmp.verts)
    merge_bmesh(bm, tmp)


def add_oriented_box(bm, center_gl, size_local, x_axis_gl, y_axis_gl, z_axis_gl, bevel=0.0):
    """Add a box aligned to an orthonormal glTF basis (x_axis_gl, y_axis_gl, z_axis_gl)."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.scale(tmp, vec=Vector((size_local[0], size_local[1], size_local[2])), verts=tmp.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(tmp, geom=tmp.edges[:], offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
    bx = gl(*x_axis_gl).normalized()
    by = gl(*y_axis_gl).normalized()
    bz = gl(*z_axis_gl).normalized()
    rot = Matrix((
        (bx.x, by.x, bz.x, 0.0),
        (bx.y, by.y, bz.y, 0.0),
        (bx.z, by.z, bz.z, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    ))
    mat = Matrix.Translation(gl(*center_gl)) @ rot
    bmesh.ops.transform(tmp, matrix=mat, verts=tmp.verts)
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


def add_ibeam(bm, p1_gl, p2_gl, width=0.16, depth=0.22, flange_t=0.042, web_t=0.048):
    """Build a true I-beam strut between two glTF points p1_gl and p2_gl."""
    v1 = Vector(p1_gl)
    v2 = Vector(p2_gl)
    diff = v2 - v1
    length = diff.length
    if length < 1e-4:
        return
    axis = diff.normalized()
    up_ref = Vector((0.0, 1.0, 0.0)) if abs(axis.y) < 0.92 else Vector((1.0, 0.0, 0.0))
    side = axis.cross(up_ref).normalized()
    perp = side.cross(axis).normalized()
    mid = (v1 + v2) * 0.5

    # Central web
    add_oriented_box(bm, tuple(mid), (web_t, depth - flange_t, length), tuple(side), tuple(perp), tuple(axis))
    # Top & bottom flanges
    add_oriented_box(
        bm,
        tuple(mid + perp * ((depth - flange_t) * 0.5)),
        (width, flange_t, length),
        tuple(side), tuple(perp), tuple(axis),
    )
    add_oriented_box(
        bm,
        tuple(mid - perp * ((depth - flange_t) * 0.5)),
        (width, flange_t, length),
        tuple(side), tuple(perp), tuple(axis),
    )


def finish_object(scene, name, bm, mat, location_gl=(0.0, 0.0, 0.0), parent=None, smooth=False, uv_scale=0.35):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.normal_update()
    if uv_scale is not None:
        apply_box_uv(bm, scale=uv_scale)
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
# SCULPTED ORGANIC CRAGGY VOLCANIC BASALT ROCK GENERATOR
# =============================================================================

def rock_ridged_disp(p_vec, seed_offset=Vector((0.0, 0.0, 0.0))):
    """3D multi-frequency ridged multifractal + Voronoi strata displacement for volcanic basalt."""
    q = p_vec + seed_offset
    # Macro ridged cliff facets
    r1 = noise.ridged_multi_fractal(q * 0.48, 0.85, 2.15, 4, 1.0, 1.6)
    # Medium angular fractures
    r2 = noise.ridged_multi_fractal(q * 1.15 + Vector((4.2, -2.7, 1.9)), 0.90, 2.1, 3, 0.9, 1.5)
    # Voronoi cell steps for jagged basalt blocks
    v_dists, _ = noise.voronoi(q * 0.72)
    vor_edge = min(1.0, max(0.0, v_dists[1] - v_dists[0]))
    vor_step = 0.55 * (1.0 - math.exp(-vor_edge * 5.5)) - 0.35
    # Horizontal sedimentary cliff strata shelves (using glTF Y = p_vec.y)
    strata = math.sin(p_vec.y * 5.4 + r1 * 1.4) * 0.14 + math.sin(p_vec.y * 11.2 - r2 * 0.9) * 0.06
    return (r1 - 0.85) * 0.38 + (r2 - 0.75) * 0.18 + vor_step * 0.24 + strata


def build_sculpted_rock_underside(bm_rock, bm_rock_dark, thrusters):
    """
    Build a high-poly (~14,000+ tris) sculpted craggy volcanic basalt underside:
      - High-subdivision icosphere (subdivisions=4 -> 5,120 tris) reshaped into
        a dramatic overhanging floating cliff island with stalactites down to Y = -3.9
      - Carved stone waterfall spillway lip at front-left (-2.55, -0.35, 2.35)
      - Carved rock pockets around the 3 thruster nozzle mouths
      - 8 overlapping sculpted jagged cliff-buttress formations (subdivisions=3 -> 1,280 tris each = 10,240 tris)
    """
    # --- 1. MAIN HIGH-POLY VOLCANIC CRAG MASS ---
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=4, radius=1.0)

    wf_pos = Vector((-2.55, -0.45, 2.35))

    for v in tmp.verts:
        # Start in unit sphere space; map to glTF (x, y, z)
        sx, sy, sz = v.co.x, v.co.z, -v.co.y  # note: keep isotropic unit sphere coords
        # t = 0 at top (sy = +1), t = 1 at bottom tip (sy = -1)
        t = (1.0 - sy) * 0.5

        if sy > 0.25:
            # Flatten upper dome so it tucks cleanly inside the steel deck collar (-0.32..-0.55)
            u_top = (sy - 0.25) / 0.75
            gx = sx * 4.05 * (1.0 - 0.14 * u_top)
            gz = sz * 2.95 * (1.0 - 0.14 * u_top)
            gy = -0.58 + u_top * 0.26
        else:
            # Dramatic cliff overhang bulge near top, tapering into jagged crag mass down to Y = -3.65
            u = (0.25 - sy) / 1.25  # 0 at shoulder, 1 at bottom pole
            # Stepped overhang profile
            bulge = 1.0 + 0.11 * math.sin(min(1.0, u * 3.2) * math.pi)
            taper = max(0.06, (1.0 - (u ** 1.32))) * bulge
            # Slight octagonal hug near upper rim
            ang = math.atan2(sz, sx)
            oct_hug = 1.0 + 0.055 * math.cos(ang * 4.0) * (1.0 - u)

            gx = sx * 4.18 * taper * oct_hug
            gz = sz * 3.04 * taper * oct_hug
            gy = -0.58 - (u ** 1.08) * 3.05

            # Apply 3D ridged multifractal + Voronoi strata displacement
            p_gl = Vector((gx, gy, gz))
            disp = rock_ridged_disp(p_gl)
            # Push outward radially + slightly downward on overhangs
            rad = Vector((sx, 0.0, sz))
            rlen = rad.length
            if rlen > 1e-4:
                rad /= rlen
            amp = 0.28 + 0.85 * math.sin(min(1.0, u * 1.15) * math.pi)
            gx += rad.x * disp * amp * 1.15
            gz += rad.z * disp * amp * 0.95
            gy += disp * 0.32 * u

            # Dramatic bottom stalactite spire taper near pole
            if u > 0.72:
                spire_t = (u - 0.72) / 0.28
                gy -= (spire_t ** 1.6) * 0.42

        # Carve recessed stone waterfall channel lip at front-left (-2.55, -0.35, 2.35)
        d_wf_xz = math.hypot(gx - wf_pos.x, gz - wf_pos.z)
        if d_wf_xz < 0.78 and gy > -1.35:
            # Channel trough runs along outward front-left direction
            wf_falloff = math.cos((d_wf_xz / 0.78) * (math.pi * 0.5)) ** 2
            y_falloff = max(0.0, 1.0 - abs(gy - (-0.52)) / 0.85)
            # Carve trough inward & downward in the center, raise lip slightly on sides
            if d_wf_xz < 0.42:
                carve = wf_falloff * y_falloff * 0.42
                gx -= (-0.65) * carve
                gz -= (0.76) * carve
                gy -= carve * 0.35
            else:
                # Raised rocky cheek walls framing the waterfall chute
                cheek = math.sin(((d_wf_xz - 0.42) / 0.36) * math.pi) * y_falloff * 0.16
                gx += (-0.65) * cheek
                gz += (0.76) * cheek

        # Carve rock pockets around the 3 thruster nozzle mouths so exhaust bells are never occluded
        for t_center, t_axis in thrusters:
            nozzle_mouth = t_center + t_axis * 0.25
            rel = Vector((gx, gy, gz)) - nozzle_mouth
            dist = rel.length
            if dist < 0.78:
                push = (1.0 - dist / 0.78) * 0.46
                # Push rock back up along -t_axis (behind the thruster collar)
                gx -= t_axis.x * push
                gy -= t_axis.y * push
                gz -= t_axis.z * push

        # Clamp strictly below steel deck top (Y <= -0.30)
        gy = min(gy, -0.30)
        v.co = gl(gx, gy, gz)

    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    merge_bmesh(bm_rock, tmp)

    # --- 2. 8 OVERLAPPING SCULPTED JAGGED CLIFF-BUTTRESS & STALACTITE FORMATIONS ---
    # Tucked deeper into the main rock body with sharp angular basalt terrace faceting
    buttress_specs = [
        # (center_gl, scale_gl, seed, is_dark)
        ((-2.25, -1.50, 1.05), (1.18, 1.15, 0.98), Vector((1.1, 2.3, 0.7)), False),
        ((2.22, -1.48, 1.00), (1.15, 1.12, 0.96), Vector((5.4, 1.2, 3.1)), False),
        ((-2.65, -1.20, -0.65), (1.22, 1.08, 1.08), Vector((8.2, -1.5, 4.4)), False),
        ((2.62, -1.22, -0.70), (1.20, 1.06, 1.05), Vector((2.7, 6.1, -2.2)), False),
        ((0.05, -1.62, 1.65), (1.35, 1.18, 0.96), Vector((-3.5, 4.8, 1.6)), False),
        ((-1.35, -1.95, -1.45), (1.12, 1.25, 1.02), Vector((7.1, -4.2, 2.8)), True),
        ((1.38, -1.92, -1.40), (1.10, 1.22, 1.00), Vector((-6.2, 1.9, 5.3)), True),
        ((0.06, -2.65, 0.12), (1.10, 1.18, 0.95), Vector((3.3, -7.4, -1.9)), True),
    ]

    for center, sc, seed, is_dark in buttress_specs:
        c_bm = bmesh.new()
        bmesh.ops.create_icosphere(c_bm, subdivisions=3, radius=1.0)
        cx, cy, cz = center
        sx, sy, sz = sc
        for v in c_bm.verts:
            ux, uy, uz = v.co.x, v.co.z, -v.co.y
            # Quantize angles slightly for sharp angular fractured basalt facets (not smooth teardrops)
            ang = math.atan2(uz, ux)
            facet = 0.88 + 0.22 * math.cos(ang * 5.0 + seed.x) + 0.12 * math.sin(ang * 7.0 + seed.z)
            if uy < 0.0:
                taper = max(0.14, (1.0 + uy * 0.72) ** 1.15)
                px = ux * sx * taper * facet
                pz = uz * sz * taper * facet
                py = uy * sy * 1.15
            else:
                px = ux * sx * (1.0 - uy * 0.18) * facet
                pz = uz * sz * (1.0 - uy * 0.18) * facet
                py = uy * sy * 0.70

            world_p = Vector((cx + px, cy + py, cz + pz))
            d = rock_ridged_disp(world_p * 1.10, seed_offset=seed)
            # Strong stepped angular basalt cliff displacement
            world_p.x += ux * d * 0.46
            world_p.z += uz * d * 0.46
            # Terraced vertical cliff steps
            world_p.y += d * 0.28 + math.sin(world_p.y * 6.5) * 0.06

            # Keep clear of deck top and thruster exhaust mouths
            world_p.y = min(world_p.y, -0.35)
            world_p.y = max(world_p.y, -3.92)
            for t_center, t_axis in thrusters:
                nozzle_mouth = t_center + t_axis * 0.28
                if (world_p - nozzle_mouth).length < 0.76:
                    world_p -= t_axis * 0.45

            v.co = gl(world_p.x, world_p.y, world_p.z)

        bmesh.ops.recalc_face_normals(c_bm, faces=c_bm.faces[:])
        merge_bmesh(bm_rock_dark if is_dark else bm_rock, c_bm)


# =============================================================================
# 1. SKY ISLAND BASE (sky_island_base.glb)
# =============================================================================

def build_sky_island_base():
    scene = reset_scene()
    mats = create_materials(include_rock=True)
    root = bpy.data.objects.new("SkyIslandRoot", None)
    scene.collection.objects.link(root)

    bm_gun = bmesh.new()
    bm_deck = bmesh.new()
    bm_iron = bmesh.new()
    bm_ti = bmesh.new()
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

    # Exact thruster nozzle exhaust center coordinates (contract with skyplaza.js)
    thrusters = [
        (Vector((-1.6, -2.9, 0.9)), Vector((-0.20, -0.95, 0.22)).normalized()),
        (Vector((1.6, -2.9, 0.9)), Vector((0.20, -0.95, 0.22)).normalized()),
        (Vector((0.0, -3.2, -1.3)), Vector((0.0, -0.94, -0.34)).normalized()),
    ]

    # --- A. HEAVY TIERED OCTAGONAL STEEL DECK (X: -4.4..+4.4, Z: -3.2..+3.2, Y: -0.75..0.0) ---
    # Upper main armored deck slab
    add_oct_slab(bm_gun, -0.18, 0.0, 4.40, 3.20, 4.40, 3.20, 1.05, 1.05)
    # Recessed mid armored apron skirt
    add_oct_slab(bm_iron, -0.50, -0.18, 4.02, 2.88, 4.34, 3.14, 0.96, 1.04)
    # Heavy lower structural bulkhead collar down to Y = -0.75
    add_oct_slab(bm_ti, -0.75, -0.50, 3.60, 2.54, 3.96, 2.82, 0.88, 0.94)

    # Bolted diamond-plate deck panels on top (Y = 0.002..0.024)
    plate_rows = [
        (-2.6, 0.012, -1.8, 2.3, 0.024, 1.5),
        (0.0, 0.012, -1.8, 2.5, 0.024, 1.5),
        (2.6, 0.012, -1.8, 2.3, 0.024, 1.5),
        (-2.7, 0.012, 0.0, 2.4, 0.024, 1.7),
        (0.0, 0.012, 0.0, 2.6, 0.024, 1.7),
        (2.7, 0.012, 0.0, 2.4, 0.024, 1.7),
        (-2.1, 0.012, 1.85, 2.0, 0.024, 1.5),
        (0.0, 0.012, 1.85, 2.0, 0.024, 1.5),
        (2.1, 0.012, 1.85, 2.0, 0.024, 1.5),
    ]
    for cx, cy, cz, sx, sy, sz in plate_rows:
        add_box(bm_deck, (cx, cy, cz), (sx, sy, sz), bevel=0.010, segs=1)
        for rx in (-sx * 0.44, sx * 0.44):
            for rz in (-sz * 0.44, sz * 0.44):
                add_cyl(bm_brass, (cx + rx, 0.022, cz + rz), (cx + rx, 0.038, cz + rz), 0.034, 0.026, segs=6)

    # Perimeter armored apron ribs, brass trim rails, corner gussets
    perim_outer = oct_perimeter(4.42, 3.22, 1.06)
    perim_mid = oct_perimeter(4.36, 3.16, 1.04)
    n_p = len(perim_outer)
    for i in range(n_p):
        p1 = perim_outer[i]
        p2 = perim_outer[(i + 1) % n_p]
        dx, dz = p2[0] - p1[0], p2[1] - p1[1]
        edge_len = math.hypot(dx, dz)

        # Upper brass trim rail right under top lip
        add_cyl(bm_brass, (p1[0], -0.04, p1[1]), (p2[0], -0.04, p2[1]), 0.046, 0.046, segs=6)
        # Mid bronze trim rail at skirt step
        q1 = perim_mid[i]
        q2 = perim_mid[(i + 1) % n_p]
        add_cyl(bm_bronze, (q1[0] * 0.965, -0.21, q1[1] * 0.965), (q2[0] * 0.965, -0.21, q2[1] * 0.965), 0.038, 0.038, segs=6)
        # Lower iron armor belt
        add_cyl(bm_iron, (q1[0] * 0.90, -0.52, q1[1] * 0.90), (q2[0] * 0.90, -0.52, q2[1] * 0.90), 0.042, 0.042, segs=6)

        # Heavy bolted steel ribs along each apron face
        num_ribs = max(2, int(edge_len / 0.78))
        for k in range(1, num_ribs + 1):
            t = k / (num_ribs + 1)
            rx = p1[0] + dx * t
            rz = p1[1] + dz * t
            yaw = math.atan2(dx, dz)
            add_box(bm_gun, (rx * 0.982, -0.35, rz * 0.982), (0.15, 0.64, 0.25), rot_gl=(0.0, yaw, 0.0), bevel=0.016)
            add_box(bm_brass, (rx * 0.996, -0.14, rz * 0.996), (0.17, 0.075, 0.15), rot_gl=(0.0, yaw, 0.0))
            add_box(bm_iron, (rx * 0.962, -0.56, rz * 0.962), (0.16, 0.09, 0.18), rot_gl=(0.0, yaw, 0.0))

        # Armored corner bumper gussets at vertices
        add_box(bm_brass, (p1[0] * 0.995, -0.12, p1[1] * 0.995), (0.28, 0.24, 0.28), bevel=0.025)
        add_box(bm_ti, (p1[0] * 0.965, -0.44, p1[1] * 0.965), (0.24, 0.38, 0.24), bevel=0.02)

    # Front observation deck inset trim + industrial waterfall spillway culvert at (-2.55, -0.35, 2.35)
    add_box(bm_brass, (0.0, 0.020, 3.06), (2.75, 0.040, 0.15), bevel=0.01)
    add_box(bm_iron, (0.0, -0.36, 3.16), (2.44, 0.36, 0.18), bevel=0.02)
    # Waterfall sluice culvert box & stone-lip side walls at front-left (-2.55, -0.35, 2.35)
    wf_yaw = math.atan2(-0.65, 0.76)
    add_box(bm_iron, (-2.55, -0.32, 2.35), (0.76, 0.32, 0.56), rot_gl=(0.0, wf_yaw, 0.0), bevel=0.02)
    add_box(bm_brass, (-2.55, -0.15, 2.35), (0.82, 0.07, 0.60), rot_gl=(0.0, wf_yaw, 0.0), bevel=0.01)

    # --- 12 HEAVY ANGLED STEEL I-BEAM SUPPORT BUTTRESSES ANCHORED INTO ROCK LEDGES ---
    buttress_angles = [i * (math.tau / 12.0) + 0.14 for i in range(12)]
    for ang in buttress_angles:
        ca, sa = math.cos(ang), math.sin(ang)
        # Top attachment bolted under deck rim
        top_pt = (ca * 3.85, -0.58, sa * 2.75)
        # Bottom anchor deep into rock cliff ledge
        bot_pt = (ca * 2.35, -1.92, sa * 1.68)
        add_ibeam(bm_ti, top_pt, bot_pt, width=0.18, depth=0.22, flange_t=0.044, web_t=0.050)
        # Upper brass bolted gusset bracket under deck apron
        add_box(bm_brass, (ca * 3.82, -0.60, sa * 2.72), (0.28, 0.14, 0.28), rot_gl=(0.0, ang, 0.0), bevel=0.015)
        # Heavy forged iron rock-anchor foot biting into cliff
        add_box(bm_iron, bot_pt, (0.34, 0.24, 0.34), rot_gl=(0.0, ang, 0.0), bevel=0.02)

    # --- B. SCULPTED HIGH-POLY CRAGGY BASALT ROCK UNDERSIDE ---
    bm_rock = bmesh.new()
    bm_rock_dark = bmesh.new()
    build_sculpted_rock_underside(bm_rock, bm_rock_dark, thrusters)

    # --- C. HYPER-DETAILED 3 ARMORED JET-THRUSTER ENGINE PODS ---
    for center, axis in thrusters:
        up_ref = Vector((0.0, 0.0, 1.0)) if abs(axis.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        u_vec = axis.cross(up_ref).normalized()
        v_vec = axis.cross(u_vec).normalized()

        # 1. Heavy octagonal bolted rock-mounting collar flange biting into the basalt cliff
        p_mount0 = center - axis * 0.92
        p_mount1 = center - axis * 0.66
        add_cyl(bm_iron, tuple(p_mount0), tuple(p_mount1), 0.78, 0.74, segs=8)
        # 8 heavy hex anchor bolts on the mounting flange
        for b_i in range(8):
            bang = (b_i / 8.0) * math.tau + math.pi / 8.0
            rdir = u_vec * math.cos(bang) + v_vec * math.sin(bang)
            bp1 = p_mount1 + rdir * 0.67
            bp2 = p_mount1 + axis * 0.10 + rdir * 0.67
            add_cyl(bm_brass, tuple(bp1), tuple(bp2), 0.055, 0.048, segs=6)

        # 2. Ribbed turbine barrel with 12 circumferential cooling-fin rings
        p_bar0 = center - axis * 0.66
        p_bar1 = center + axis * 0.14
        add_cyl(bm_gun, tuple(p_bar0), tuple(p_bar1), 0.56, 0.59, segs=18)
        for ring_i in range(12):
            rt = ring_i / 11.0
            rp0 = p_bar0 + axis * (0.04 + rt * 0.70)
            rp1 = rp0 + axis * 0.032
            ring_r = 0.625 + 0.025 * math.sin(rt * math.pi)
            add_cyl(bm_iron, tuple(rp0), tuple(rp1), ring_r, ring_r, segs=18)

        # 8 radial hydraulic fuel pipes running along the barrel into an actuator manifold
        for h_i in range(8):
            hang = (h_i / 8.0) * math.tau
            rdir = u_vec * math.cos(hang) + v_vec * math.sin(hang)
            hp0 = p_mount1 + rdir * 0.64
            hp1 = center - axis * 0.12 + rdir * 0.68
            hp2 = center + axis * 0.14 + rdir * 0.64
            add_cyl(bm_pipe, tuple(hp0), tuple(hp1), 0.026, 0.026, segs=6)
            add_cyl(bm_pipe, tuple(hp1), tuple(hp2), 0.026, 0.022, segs=6)
            # Hydraulic actuator joint sleeve
            add_cyl(bm_brass, tuple(hp1 - axis * 0.04), tuple(hp1 + axis * 0.04), 0.038, 0.038, segs=6)

        # 3. Outer armored cowling shroud (Dark Titanium + Weathered Brass trim bands)
        p_shroud0 = center - axis * 0.34
        p_shroud1 = center + axis * 0.16
        add_cyl(bm_ti, tuple(p_shroud0), tuple(p_shroud1), 0.66, 0.70, segs=16)
        # Upper & lower weathered brass trim bands
        add_cyl(bm_brass, tuple(center - axis * 0.32), tuple(center - axis * 0.22), 0.695, 0.705, segs=16)
        add_cyl(bm_brass, tuple(center + axis * 0.06), tuple(center + axis * 0.16), 0.72, 0.72, segs=16)
        # 4 heavy longitudinal armored cowling ribs
        for rib_i in range(4):
            rang = (rib_i / 4.0) * math.tau + math.pi / 4.0
            rdir = u_vec * math.cos(rang) + v_vec * math.sin(rang)
            tdir = -u_vec * math.sin(rang) + v_vec * math.cos(rang)
            rcenter = (p_shroud0 + p_shroud1) * 0.5 + rdir * 0.69
            add_oriented_box(
                bm_iron,
                tuple(rcenter),
                (0.11, 0.09, 0.54),
                tuple(tdir), tuple(rdir), tuple(axis),
                bevel=0.012,
            )

        # 4. 16 overlapping angled titanium vectoring nozzle petals forming exhaust bell
        p_petal_base = center + axis * 0.15
        for p_i in range(16):
            pang = (p_i / 16.0) * math.tau
            rdir = u_vec * math.cos(pang) + v_vec * math.sin(pang)
            tdir = -u_vec * math.sin(pang) + v_vec * math.cos(pang)
            # Alternate inner/outer overlap radius so petals layer like real jet afterburner leaves
            r_layer = 0.64 if (p_i % 2 == 0) else 0.605
            # Tilt petal inward toward nozzle mouth (converging exhaust bell)
            p_axis = (axis - rdir * 0.24).normalized()
            p_norm = tdir.cross(p_axis).normalized()
            p_mid = p_petal_base + rdir * r_layer + p_axis * 0.22
            petal_bm = bm_ti if (p_i % 2 == 0) else bm_iron
            add_oriented_box(
                petal_bm,
                tuple(p_mid),
                (0.24, 0.042, 0.44),
                tuple(tdir), tuple(p_norm), tuple(p_axis),
                bevel=0.008,
            )
            # Small brass hinge knuckle at base of every outer petal
            if p_i % 2 == 0:
                h_pt = p_petal_base + rdir * 0.69
                add_oriented_box(
                    bm_brass,
                    tuple(h_pt),
                    (0.09, 0.06, 0.11),
                    tuple(tdir), tuple(rdir), tuple(axis),
                )

        # 5. Deep recessed glowing orange-gold ceramic combustion core INSIDE nozzle throat
        # Inner glowing liner ring + flame-holder cone + central core
        add_cyl(bm_thruster_glow, tuple(center + axis * 0.16), tuple(center + axis * 0.44), 0.50, 0.43, segs=18)
        add_cyl(bm_thruster_glow, tuple(center + axis * 0.08), tuple(center + axis * 0.36), 0.30, 0.16, segs=14)
        # Dark turbine center spinner hub tucked inside glow for contrast
        add_cyl(bm_iron, tuple(center + axis * 0.04), tuple(center + axis * 0.22), 0.16, 0.08, segs=10)

    # --- D. LAYERED MECHANICAL SAFETY RAILINGS & PERIMETER MARKER LIGHTS (Y = 0..0.60) ---
    rail_perim = oct_perimeter(4.22, 3.04, 1.00)
    for i in range(len(rail_perim)):
        p1 = rail_perim[i]
        p2 = rail_perim[(i + 1) % len(rail_perim)]
        # Leave front center (-1.35..+1.35) open
        if i == 0:
            segments_to_build = [
                (p1, (-1.35, p1[1])),
                ((1.35, p2[1]), p2),
            ]
        else:
            segments_to_build = [(p1, p2)]

        # Corner amber perimeter marker light on each octagonal vertex stanchion
        add_cyl(bm_iron, (p1[0], 0.58, p1[1]), (p1[0], 0.65, p1[1]), 0.036, 0.032, segs=8)
        add_cyl(bm_flood_glow, (p1[0], 0.65, p1[1]), (p1[0], 0.72, p1[1]), 0.030, 0.026, segs=8)
        add_cyl(bm_brass, (p1[0], 0.72, p1[1]), (p1[0], 0.75, p1[1]), 0.036, 0.020, segs=8)

        for s1, s2 in segments_to_build:
            dx, dz = s2[0] - s1[0], s2[1] - s1[1]
            elen = math.hypot(dx, dz)
            yaw = math.atan2(dx, dz)
            steps = max(2, int(elen / 0.78))
            for k in range(steps + 1):
                t = k / steps
                sx = s1[0] + dx * t
                sz = s1[1] + dz * t
                # Heavy bolted stanchion base plate + vertical post + brass collar
                add_box(bm_iron, (sx, 0.025, sz), (0.11, 0.05, 0.11), rot_gl=(0.0, yaw, 0.0))
                add_cyl(bm_ti, (sx, 0.04, sz), (sx, 0.60, sz), 0.026, 0.024, segs=6)
                add_cyl(bm_brass, (sx, 0.56, sz), (sx, 0.61, sz), 0.032, 0.030, segs=6)

            # Double horizontal rails (top rail Y=0.58, mid rail Y=0.32)
            add_cyl(bm_gun, (s1[0], 0.58, s1[1]), (s2[0], 0.58, s2[1]), 0.026, 0.026, segs=6)
            add_cyl(bm_iron, (s1[0], 0.32, s1[1]), (s2[0], 0.32, s2[1]), 0.018, 0.018, segs=6)

            # Yellow-and-black hazard warning curb plates along the base
            curb_segs = max(2, int(elen / 0.42))
            for k in range(curb_segs):
                t0 = k / curb_segs
                t1 = (k + 1) / curb_segs
                tm = 0.5 * (t0 + t1)
                seg_l = elen / curb_segs
                cx_c = s1[0] + dx * tm
                cz_c = s1[1] + dz * tm
                bm_c = bm_yellow if (k % 2 == 0) else bm_black
                add_box(bm_c, (cx_c, 0.065, cz_c), (0.055, 0.11, seg_l * 0.98), rot_gl=(0.0, yaw, 0.0))

    # --- E. TWIN DETAILED MINIATURE LATTICE SHIPYARD CRANES AT (-3.75, 0, -0.3) AND (+3.75, 0, -0.3) ---
    for side in (-1, 1):
        cx = side * 3.75
        cz = -0.30
        # Heavy bolted pedestal base + slewing ring gear
        add_box(bm_gun, (cx, 0.22, cz), (0.72, 0.44, 0.72), bevel=0.03)
        add_cyl(bm_brass, (cx, 0.44, cz), (cx, 0.52, cz), 0.32, 0.32, segs=12)
        for bx in (-0.28, 0.28):
            for bz in (-0.28, 0.28):
                add_cyl(bm_iron, (cx + bx, 0.0, cz + bz), (cx + bx, 0.08, cz + bz), 0.042, 0.036, segs=6)

        # Open-frame 4-chord cross-braced lattice mast from Y = 0.50 to Y = 3.30 (6 bays)
        mast_bays = 6
        mast_y0, mast_y1 = 0.50, 3.30
        def mast_corners(y_val):
            frac = (y_val - mast_y0) / (mast_y1 - mast_y0)
            hw = 0.24 - 0.065 * frac
            return [
                (cx - hw, y_val, cz - hw),
                (cx + hw, y_val, cz - hw),
                (cx + hw, y_val, cz + hw),
                (cx - hw, y_val, cz + hw),
            ]

        for lvl in range(mast_bays):
            y_a = mast_y0 + (mast_y1 - mast_y0) * (lvl / mast_bays)
            y_b = mast_y0 + (mast_y1 - mast_y0) * ((lvl + 1) / mast_bays)
            c_bot = mast_corners(y_a)
            c_top = mast_corners(y_b)
            for j in range(4):
                jn = (j + 1) % 4
                # Main corner chords
                add_cyl(bm_bronze, c_bot[j], c_top[j], 0.032, 0.028, segs=6)
                # Horizontal girt
                add_cyl(bm_gun, c_top[j], c_top[jn], 0.018, 0.018, segs=5)
                # X cross-bracing on every face
                add_cyl(bm_iron, c_bot[j], c_top[jn], 0.013, 0.013, segs=4)
                add_cyl(bm_iron, c_bot[jn], c_top[j], 0.013, 0.013, segs=4)

        # Slewing turret cab with tinted glass windshield + counterweight block
        add_cyl(bm_brass, (cx, 3.06, cz), (cx, 3.20, cz), 0.30, 0.30, segs=12)
        add_box(bm_ti, (cx - side * 0.12, 3.42, cz + 0.14), (0.50, 0.44, 0.58), bevel=0.028)
        add_box(bm_glass, (cx - side * 0.24, 3.45, cz + 0.38), (0.30, 0.25, 0.12))
        add_box(bm_glass, (cx - side * 0.36, 3.45, cz + 0.16), (0.06, 0.24, 0.32))

        # Upper A-frame apex gantry rising to exact Y = 4.80
        apex = (cx, 4.80, cz)
        c_top = mast_corners(mast_y1)
        for pt in c_top:
            add_cyl(bm_bronze, pt, apex, 0.024, 0.020, segs=6)
        add_cyl(bm_flood_glow, (cx, 4.78, cz), (cx, 4.86, cz), 0.044, 0.034, segs=8)

        # Angled cross-braced lattice jib boom framing the screen cleanly (slightly outward/upward, zero screen occlusion!)
        jib_dir = Vector((side * 0.42, 0.78, 0.36)).normalized()
        jib_base = Vector((cx, 3.38, cz))
        jib_len = 2.05
        jib_tip = jib_base + jib_dir * jib_len
        side_perp = jib_dir.cross(Vector((0.0, 1.0, 0.0))).normalized()
        up_perp = side_perp.cross(jib_dir).normalized()

        jib_steps = 7
        for k in range(jib_steps):
            t0 = k / jib_steps
            t1 = (k + 1) / jib_steps
            w0 = 0.17 * (1.0 - 0.58 * t0)
            w1 = 0.17 * (1.0 - 0.58 * t1)
            h0 = 0.21 * (1.0 - 0.52 * t0)
            h1 = 0.21 * (1.0 - 0.52 * t1)
            p0 = jib_base + jib_dir * (jib_len * t0)
            p1 = jib_base + jib_dir * (jib_len * t1)
            b0_l, b0_r, b0_t = p0 - side_perp * w0, p0 + side_perp * w0, p0 + up_perp * h0
            b1_l, b1_r, b1_t = p1 - side_perp * w1, p1 + side_perp * w1, p1 + up_perp * h1
            add_cyl(bm_bronze, tuple(b0_l), tuple(b1_l), 0.020, 0.017, segs=5)
            add_cyl(bm_bronze, tuple(b0_r), tuple(b1_r), 0.020, 0.017, segs=5)
            add_cyl(bm_yellow, tuple(b0_t), tuple(b1_t), 0.022, 0.018, segs=5)
            add_cyl(bm_gun, tuple(b0_l), tuple(b1_t), 0.011, 0.011, segs=4)
            add_cyl(bm_gun, tuple(b0_r), tuple(b1_t), 0.011, 0.011, segs=4)
            add_cyl(bm_gun, tuple(b1_l), tuple(b1_r), 0.011, 0.011, segs=4)

        # Pulley sheave wheel at boom tip
        add_cyl(bm_brass, tuple(jib_tip - side_perp * 0.05), tuple(jib_tip + side_perp * 0.05), 0.09, 0.09, segs=10)

        # Rear counterweight boom + stacked counterweight blocks (behind mast, clear of screen)
        cw_tip = jib_base + Vector((-side * 0.24, 0.06, -0.78))
        add_cyl(bm_gun, tuple(jib_base), tuple(cw_tip), 0.058, 0.048, segs=6)
        add_box(bm_iron, tuple(cw_tip), (0.38, 0.34, 0.40), bevel=0.025)
        add_box(bm_brass, (cw_tip.x, cw_tip.y + 0.18, cw_tip.z), (0.40, 0.06, 0.42))
        add_box(bm_yellow, (cw_tip.x, cw_tip.y - 0.04, cw_tip.z), (0.41, 0.05, 0.41))

        # Tension cables from apex to jib tip and counterweight
        add_cyl(bm_iron, apex, tuple(jib_tip), 0.011, 0.011, segs=4)
        add_cyl(bm_iron, apex, tuple(cw_tip + Vector((0.0, 0.18, 0.0))), 0.011, 0.011, segs=4)

        # Steel hoist cable + pulley block + suspended brass hook
        hook_pos = Vector((jib_tip.x, jib_tip.y - 1.20, jib_tip.z))
        add_cyl(bm_iron, tuple(jib_tip), tuple(hook_pos), 0.009, 0.009, segs=4)
        add_box(bm_yellow, tuple(hook_pos), (0.13, 0.18, 0.09), bevel=0.018)
        add_box(bm_black, (hook_pos.x, hook_pos.y, hook_pos.z), (0.14, 0.05, 0.095))
        add_cyl(bm_brass, (hook_pos.x, hook_pos.y - 0.09, hook_pos.z), (hook_pos.x, hook_pos.y - 0.24, hook_pos.z), 0.024, 0.014, segs=6)

    # --- F. RICH DECK PROPS ---
    # 1. Angled armored control terminal console at (-2.7, 0, 1.35)
    con_x, con_z = -2.7, 1.35
    con_yaw = 0.42
    add_box(bm_ti, (con_x, 0.42, con_z), (0.60, 0.84, 0.48), rot_gl=(0.0, con_yaw, 0.0), bevel=0.028)
    add_box(bm_brass, (con_x, 0.05, con_z), (0.72, 0.10, 0.58), rot_gl=(0.0, con_yaw, 0.0), bevel=0.018)
    add_box(bm_gun, (con_x + 0.04, 0.96, con_z + 0.06), (0.66, 0.44, 0.12), rot_gl=(-0.42, con_yaw, 0.0), bevel=0.022)
    add_box(bm_console_glow, (con_x + 0.07, 0.97, con_z + 0.11), (0.52, 0.32, 0.03), rot_gl=(-0.42, con_yaw, 0.0))
    add_box(bm_iron, (con_x + 0.10, 0.72, con_z + 0.22), (0.56, 0.08, 0.24), rot_gl=(0.25, con_yaw, 0.0), bevel=0.012)
    # Side power cable into deck
    add_cyl(bm_pipe, (con_x - 0.24, 0.42, con_z - 0.10), (con_x - 0.42, 0.18, con_z - 0.18), 0.032, 0.032, segs=6)
    add_cyl(bm_pipe, (con_x - 0.42, 0.18, con_z - 0.18), (con_x - 0.42, 0.02, con_z - 0.18), 0.032, 0.032, segs=6)

    # 2. Riveted cargo containers / crates with corner protectors & latches
    crates = [
        ((2.65, 0.27, 1.55), (0.68, 0.54, 0.56), -0.18),
        ((3.24, 0.21, 0.96), (0.50, 0.42, 0.48), 0.24),
        ((2.75, 0.69, 1.50), (0.44, 0.30, 0.40), 0.12),
        ((-3.18, 0.23, 0.62), (0.56, 0.46, 0.50), 0.32),
    ]
    for pos, sz, yaw in crates:
        add_box(bm_crate, pos, sz, rot_gl=(0.0, yaw, 0.0), bevel=0.022)
        add_box(bm_brass, (pos[0], pos[1] + sz[1] * 0.48, pos[2]), (sz[0] * 1.04, 0.048, sz[2] * 1.04), rot_gl=(0.0, yaw, 0.0))
        add_box(bm_iron, (pos[0], pos[1] - sz[1] * 0.44, pos[2]), (sz[0] * 1.05, 0.065, sz[2] * 1.05), rot_gl=(0.0, yaw, 0.0))
        add_box(bm_iron, (pos[0], pos[1], pos[2]), (sz[0] * 1.03, 0.04, sz[2] * 0.22), rot_gl=(0.0, yaw, 0.0))

    # 3. Coiled pressurized pipes with brass flange collars & spoked valves
    pipe_runs = [
        ((-3.6, 0.10, -1.9), (-1.8, 0.10, -2.75)),
        ((-3.5, 0.24, -1.8), (-1.75, 0.24, -2.65)),
        ((3.6, 0.10, -1.9), (1.8, 0.10, -2.75)),
        ((3.5, 0.24, -1.8), (1.75, 0.24, -2.65)),
    ]
    for p1, p2 in pipe_runs:
        add_cyl(bm_pipe, p1, p2, 0.056, 0.056, segs=8)
        dx, dz = p2[0] - p1[0], p2[2] - p1[2]
        elen = math.hypot(dx, dz)
        ux, uz = dx / elen, dz / elen
        for t in (0.15, 0.50, 0.85):
            fx = p1[0] + dx * t
            fy = p1[1]
            fz = p1[2] + dz * t
            add_cyl(bm_brass, (fx - ux * 0.045, fy, fz - uz * 0.045), (fx + ux * 0.045, fy, fz + uz * 0.045), 0.078, 0.078, segs=8)
        # Brass pressure valve handwheel at midpoint of upper pipes
        if p1[1] > 0.18:
            mx = 0.5 * (p1[0] + p2[0])
            mz = 0.5 * (p1[2] + p2[2])
            add_cyl(bm_brass, (mx, p1[1] + 0.04, mz), (mx, p1[1] + 0.18, mz), 0.024, 0.024, segs=6)
            add_cyl(bm_yellow, (mx, p1[1] + 0.16, mz), (mx, p1[1] + 0.20, mz), 0.095, 0.095, segs=10)

    # 4. Industrial Cable Drums on rear deck flanks
    for side in (-1, 1):
        dx_d = side * 3.15
        dz_d = -1.45
        # Drum flanges + wound cable core
        add_cyl(bm_iron, (dx_d - 0.18, 0.28, dz_d), (dx_d - 0.14, 0.28, dz_d), 0.28, 0.28, segs=12)
        add_cyl(bm_iron, (dx_d + 0.14, 0.28, dz_d), (dx_d + 0.18, 0.28, dz_d), 0.28, 0.28, segs=12)
        add_cyl(bm_pipe, (dx_d - 0.14, 0.28, dz_d), (dx_d + 0.14, 0.28, dz_d), 0.21, 0.21, segs=12)
        add_box(bm_brass, (dx_d, 0.04, dz_d), (0.44, 0.08, 0.34), bevel=0.01)

    # 5. 4 detailed caged warm floodlight bollards around the deck edge
    bollards = [
        (-1.55, 0.0, 2.84),
        (1.55, 0.0, 2.84),
        (-3.75, 0.0, 1.75),
        (3.75, 0.0, 1.75),
    ]
    for bx, by, bz in bollards:
        add_cyl(bm_iron, (bx, 0.0, bz), (bx, 0.06, bz), 0.13, 0.12, segs=8)
        add_cyl(bm_ti, (bx, 0.06, bz), (bx, 0.44, bz), 0.095, 0.078, segs=8)
        add_cyl(bm_flood_glow, (bx, 0.44, bz), (bx, 0.58, bz), 0.066, 0.066, segs=10)
        add_cyl(bm_brass, (bx, 0.58, bz), (bx, 0.65, bz), 0.105, 0.055, segs=8)
        # 4 protective metal cage bars around the glowing lens
        for c_i in range(4):
            cang = (c_i / 4.0) * math.tau + math.pi / 4.0
            cx_b = bx + math.cos(cang) * 0.082
            cz_b = bz + math.sin(cang) * 0.082
            add_cyl(bm_iron, (cx_b, 0.43, cz_b), (cx_b, 0.59, cz_b), 0.011, 0.011, segs=4)

    # Link all meshes to scene with crisp UVs
    finish_object(scene, "DeckStructure", bm_gun, mats["gunmetal"], parent=root, uv_scale=0.38)
    finish_object(scene, "DeckPlates", bm_deck, mats["deck_plate"], parent=root, uv_scale=0.45)
    finish_object(scene, "DeckIronDetails", bm_iron, mats["dark_iron"], parent=root, uv_scale=0.42)
    finish_object(scene, "TitaniumArmorAndBeams", bm_ti, mats["titanium"], parent=root, uv_scale=0.40)
    finish_object(scene, "BrassTrimAndClamps", bm_brass, mats["brass"], parent=root, uv_scale=0.50)
    finish_object(scene, "CraneLatticeBronze", bm_bronze, mats["bronze"], parent=root, uv_scale=0.50)
    finish_object(scene, "SafetyRailsYellow", bm_yellow, mats["hazard_yellow"], parent=root, uv_scale=None)
    finish_object(scene, "SafetyRailsBlack", bm_black, mats["hazard_black"], parent=root, uv_scale=None)
    finish_object(scene, "CargoCrates", bm_crate, mats["crate_olive"], parent=root, uv_scale=None)
    finish_object(scene, "HazardPipes", bm_pipe, mats["pipe_copper"], parent=root, uv_scale=None)
    finish_object(scene, "CraneCabGlass", bm_glass, mats["glass"], parent=root, uv_scale=None)
    # Sculpted rock: smooth-shaded + box-UV mapped to 1024x1024 rock PBR maps!
    finish_object(scene, "BasaltUndersideRock", bm_rock, mats["basalt"], parent=root, smooth=True, uv_scale=0.28)
    finish_object(scene, "BasaltCragSpires", bm_rock_dark, mats["basalt_dark"], parent=root, smooth=True, uv_scale=0.32)
    # Allowed emissives ONLY
    finish_object(scene, "ThrusterGlowRings", bm_thruster_glow, mats["thruster_glow"], parent=root, smooth=True, uv_scale=None)
    finish_object(scene, "FloodlightLenses", bm_flood_glow, mats["flood_glow"], parent=root, smooth=True, uv_scale=None)
    finish_object(scene, "ConsoleDisplay", bm_console_glow, mats["console_glow"], parent=root, uv_scale=None)

    tri_count = sum(len(o.data.polygons) for o in scene.objects if o.type == "MESH")
    # Exact triangle count (splitting quads/ngons)
    exact_tris = 0
    for o in scene.objects:
        if o.type == "MESH":
            for p in o.data.polygons:
                exact_tris += max(1, len(p.vertices) - 2)

    out_path = os.path.join(OUT_DIR, "sky_island_base.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_image_format="JPEG",
        export_image_quality=85,
    )
    return out_path, exact_tris


# =============================================================================
# 2. ARMORED SCREEN FRAME (screen_frame_armored.glb)
# =============================================================================

def build_screen_frame_armored():
    scene = reset_scene()
    mats = create_materials(include_rock=False)
    root = bpy.data.objects.new("ScreenFrameRoot", None)
    scene.collection.objects.link(root)

    bm_ti = bmesh.new()
    bm_steel = bmesh.new()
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
    add_box(bm_iron, (0.0, ap_y_mid, -0.26), (6.48, 3.76, 0.16))
    # Rear structural stiffening grid behind backing plate (Z = -0.46..-0.34)
    for rx in (-2.3, -1.15, 0.0, 1.15, 2.3):
        add_box(bm_ti, (rx, ap_y_mid, -0.40), (0.18, 3.66, 0.12), bevel=0.018)
    for ry in (1.30, 2.35, 3.40):
        add_box(bm_steel, (0.0, ry, -0.40), (6.36, 0.18, 0.12), bevel=0.018)

    # 2. Multi-beveled heavy dark titanium & steel perimeter frame around exact aperture
    pillar_w = 0.44
    pillar_h = 4.26
    for side in (-1, 1):
        px = side * (ap_x + pillar_w * 0.5)
        add_box(bm_ti, (px, ap_y_mid, -0.05), (pillar_w, pillar_h, 0.54), bevel=0.050, segs=2)
        # Outer layered armor rib plates
        add_box(bm_steel, (side * (ap_x + pillar_w * 0.72), ap_y_mid, 0.02), (0.24, 3.40, 0.44), bevel=0.025)
        # Inner brass bezel liner (stays strictly outside +/-3.10)
        bx = side * (ap_x + 0.055)
        add_box(bm_brass, (bx, ap_y_mid, 0.12), (0.11, 3.56, 0.19), bevel=0.018)
        # Side armor ribs & hex bolt bosses
        for ry in (1.05, 1.70, 2.35, 3.00, 3.65):
            add_box(bm_bronze, (side * (ap_x + pillar_w + 0.04), ry, -0.04), (0.12, 0.24, 0.36), bevel=0.018)
            add_cyl(bm_iron, (px, ry, 0.21), (px, ry, 0.27), 0.042, 0.036, segs=6)

    # Top & bottom horizontal armored beams (Y strictly outside [0.605, 4.095])
    beam_h_top = 0.38
    beam_h_bot = 0.40
    frame_full_w = (ap_x + pillar_w) * 2.0
    add_box(bm_ti, (0.0, ap_y_top + beam_h_top * 0.5, -0.04), (frame_full_w, beam_h_top, 0.56), bevel=0.050, segs=2)
    add_box(bm_ti, (0.0, ap_y_bot - beam_h_bot * 0.5, -0.04), (frame_full_w, beam_h_bot, 0.56), bevel=0.050, segs=2)
    # Front riveted trim plates along top & bottom beams
    add_box(bm_steel, (0.0, ap_y_top + beam_h_top * 0.55, 0.16), (5.50, 0.22, 0.18), bevel=0.02)
    add_box(bm_steel, (0.0, ap_y_bot - beam_h_bot * 0.55, 0.16), (5.50, 0.24, 0.18), bevel=0.02)
    # Inner brass bezel liners (strictly outside [0.605, 4.095])
    add_box(bm_brass, (0.0, ap_y_top + 0.055, 0.12), (6.36, 0.11, 0.19), bevel=0.018)
    add_box(bm_brass, (0.0, ap_y_bot - 0.055, 0.12), (6.36, 0.11, 0.19), bevel=0.018)
    # Hex bolts along top & bottom front beams
    for bx in (-2.2, -1.1, 0.0, 1.1, 2.2):
        add_cyl(bm_brass, (bx, ap_y_top + 0.22, 0.24), (bx, ap_y_top + 0.22, 0.30), 0.042, 0.036, segs=6)
        add_cyl(bm_brass, (bx, ap_y_bot - 0.22, 0.24), (bx, ap_y_bot - 0.22, 0.30), 0.042, 0.036, segs=6)

    # 3. Heavy bolted weathered brass corner armor clamps at all 4 corners
    corners = [
        (-1, -1, -(ap_x + 0.23), ap_y_bot - 0.20),
        (1, -1, +(ap_x + 0.23), ap_y_bot - 0.20),
        (-1, 1, -(ap_x + 0.23), ap_y_top + 0.20),
        (1, 1, +(ap_x + 0.23), ap_y_top + 0.20),
    ]
    for sx, sy, cx, cy in corners:
        add_box(bm_brass, (cx, cy, 0.02), (0.60, 0.52, 0.66), bevel=0.045, segs=2)
        add_box(bm_brass, (cx - sx * 0.38, cy, 0.15), (0.36, 0.24, 0.34), bevel=0.028)
        add_box(bm_brass, (cx, cy - sy * 0.36, 0.15), (0.26, 0.36, 0.34), bevel=0.028)
        # Dual hex bolts on each corner clamp
        add_cyl(bm_iron, (cx, cy, 0.32), (cx, cy, 0.40), 0.068, 0.056, segs=6)
        add_cyl(bm_iron, (cx - sx * 0.38, cy, 0.30), (cx - sx * 0.38, cy, 0.36), 0.044, 0.038, segs=6)
        add_cyl(bm_iron, (cx, cy - sy * 0.36, 0.30), (cx, cy - sy * 0.36, 0.36), 0.044, 0.038, segs=6)
        # Tiny corner amber status light
        add_box(bm_glow, (cx + sx * 0.19, cy + sy * 0.15, 0.26), (0.065, 0.065, 0.065))

    # 4. Heavy diagonal rear A-frame steel trusses, side hydraulic struts & braided conduits
    for side in (-1, 1):
        # Main deck anchor pedestal feet under lower beam
        fx = side * 2.55
        add_box(bm_iron, (fx, 0.14, -0.04), (0.80, 0.28, 0.82), bevel=0.03)
        add_box(bm_brass, (fx, 0.03, -0.04), (0.92, 0.06, 0.94), bevel=0.018)
        for bx in (-0.36, 0.36):
            for bz in (-0.36, 0.36):
                add_cyl(bm_iron, (fx + bx, 0.05, -0.04 + bz), (fx + bx, 0.13, -0.04 + bz), 0.044, 0.038, segs=6)

        # Dual-stage outer angled side hydraulic buttress struts
        add_box(bm_iron, (side * 3.92, 0.08, -0.04), (0.38, 0.16, 0.48), bevel=0.025)
        add_cyl(bm_ti, (side * 3.92, 0.12, -0.04), (side * 3.68, 0.95, -0.04), 0.11, 0.10, segs=10)
        add_cyl(bm_brass, (side * 3.70, 0.86, -0.04), (side * 3.65, 1.04, -0.04), 0.135, 0.135, segs=10)
        add_cyl(bm_steel, (side * 3.67, 0.98, -0.04), (side * 3.48, 1.68, -0.04), 0.068, 0.065, segs=10)
        add_box(bm_brass, (side * 3.52, 1.66, -0.04), (0.20, 0.24, 0.28), bevel=0.02)

        # Heavy diagonal rear A-frame steel I-beam trusses anchored to deck
        add_box(bm_iron, (side * 2.35, 0.08, -1.24), (0.40, 0.16, 0.42), bevel=0.025)
        add_ibeam(bm_ti, (side * 2.35, 0.12, -1.24), (side * 2.35, 3.35, -0.38), width=0.14, depth=0.18)
        add_cyl(bm_bronze, (side * 2.35, 0.95, -0.98), (side * 2.35, 0.95, -0.36), 0.048, 0.048, segs=8)
        add_cyl(bm_bronze, (side * 2.35, 2.05, -0.68), (side * 2.35, 2.05, -0.36), 0.042, 0.042, segs=8)

        # Multi-segment braided power conduit cables looping into deck junction box
        add_box(bm_iron, (side * 3.70, 0.14, -0.38), (0.28, 0.28, 0.28), bevel=0.022)
        for c_off in (-0.06, 0.06):
            pts = [
                (side * 3.50, 1.08 + c_off, -0.18),
                (side * 3.76, 0.82 + c_off, -0.25),
                (side * 3.82, 0.48 + c_off, -0.32),
                (side * 3.70, 0.20, -0.38 + c_off),
            ]
            for j in range(len(pts) - 1):
                add_cyl(bm_pipe, pts[j], pts[j + 1], 0.036, 0.036, segs=8)
            add_cyl(bm_brass, pts[1], (pts[1][0], pts[1][1] - 0.06, pts[1][2]), 0.052, 0.052, segs=8)

    # 5. Heavy chamfered top header sign gantry (Y = 4.28..5.18, backing front at exact Z = 0.0)
    # Neck pylons bridging main top beam into gantry
    for side in (-1, 1):
        add_box(bm_ti, (side * 1.95, 4.44, -0.08), (0.30, 0.34, 0.28), bevel=0.025)
        add_box(bm_brass, (side * 1.95, 4.46, 0.01), (0.34, 0.13, 0.14), bevel=0.015)

    # Dark steel backing plate with front surface at exact Z = 0.0 (Z = -0.14..0.0)
    # Leaves Z = 0.14 completely clear for crisp Three.js canvas sign!
    add_box(bm_iron, (0.0, 4.78, -0.07), (4.68, 0.68, 0.14))

    # Chamfered outer gantry frame perimeter around header sign (Y = 4.38..5.18)
    add_box(bm_ti, (0.0, 4.41, -0.05), (4.98, 0.15, 0.26), bevel=0.024)
    add_box(bm_ti, (0.0, 5.14, -0.05), (4.78, 0.15, 0.26), bevel=0.024)
    for side in (-1, 1):
        add_box(bm_ti, (side * 2.43, 4.78, -0.05), (0.20, 0.80, 0.26), bevel=0.024)
        add_box(bm_brass, (side * 2.45, 5.10, -0.02), (0.26, 0.20, 0.30), bevel=0.024)
        add_box(bm_brass, (side * 2.45, 4.44, -0.02), (0.26, 0.20, 0.30), bevel=0.024)
    # Top center weathered brass crest accent
    add_box(bm_brass, (0.0, 5.21, -0.04), (1.38, 0.10, 0.20), bevel=0.018)

    finish_object(scene, "ArmoredFrameTitanium", bm_ti, mats["titanium"], parent=root, uv_scale=0.42)
    finish_object(scene, "ArmoredFrameSteelPlates", bm_steel, mats["gunmetal"], parent=root, uv_scale=0.45)
    finish_object(scene, "BackingPlateAndMounts", bm_iron, mats["dark_iron"], parent=root, uv_scale=0.40)
    finish_object(scene, "BrassArmorClamps", bm_brass, mats["brass"], parent=root, uv_scale=0.52)
    finish_object(scene, "BronzeRibs", bm_bronze, mats["bronze"], parent=root, uv_scale=0.50)
    finish_object(scene, "CableConduits", bm_pipe, mats["pipe_copper"], parent=root, uv_scale=None)
    finish_object(scene, "FrameStatusLights", bm_glow, mats["frame_status"], parent=root, uv_scale=None)

    exact_tris = 0
    for o in scene.objects:
        if o.type == "MESH":
            for p in o.data.polygons:
                exact_tris += max(1, len(p.vertices) - 2)

    out_path = os.path.join(OUT_DIR, "screen_frame_armored.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_image_format="JPEG",
        export_image_quality=85,
    )
    return out_path, exact_tris


# =============================================================================
# 3. HARBOR HELICOPTER (harbor_helicopter.glb)
# =============================================================================

def build_harbor_helicopter():
    scene = reset_scene()
    mats = {
        "gunmetal": make_pbr("HeliGunmetal", (0.10, 0.11, 0.13), metallic=0.88, roughness=0.34),
        "dark_iron": make_pbr("HeliDarkIron", (0.055, 0.060, 0.070), metallic=0.90, roughness=0.44),
        "brass": make_pbr("HeliBrass", (0.76, 0.56, 0.24), metallic=0.94, roughness=0.26),
        "hazard_yellow": make_pbr("HeliAmber", (0.86, 0.62, 0.08), metallic=0.25, roughness=0.40),
        "glass": make_pbr("HeliGlass", (0.04, 0.08, 0.11), metallic=0.15, roughness=0.08),
    }

    bm_body = bmesh.new()
    bm_amber = bmesh.new()
    bm_iron = bmesh.new()
    bm_brass = bmesh.new()
    bm_glass = bmesh.new()

    # Fuselage Cabin (Z: -0.65..+1.28)
    add_box(bm_body, (0.0, 0.08, 0.15), (0.76, 0.64, 1.38), bevel=0.12, segs=2)
    add_cyl(bm_body, (0.0, -0.02, 0.72), (0.0, -0.08, 1.30), 0.36, 0.14, segs=12)
    add_box(bm_amber, (0.0, -0.14, 0.45), (0.78, 0.12, 1.12), bevel=0.03)
    add_cyl(bm_amber, (0.0, -0.08, 1.14), (0.0, -0.09, 1.32), 0.21, 0.12, segs=10)

    # Cockpit windshield & side windows
    add_box(bm_glass, (0.0, 0.18, 0.86), (0.62, 0.34, 0.46), rot_gl=(0.55, 0.0, 0.0), bevel=0.05)
    add_box(bm_glass, (0.0, 0.16, 0.32), (0.79, 0.26, 0.62), bevel=0.02)
    add_box(bm_iron, (0.0, 0.20, 0.92), (0.05, 0.34, 0.44), rot_gl=(0.55, 0.0, 0.0))

    # Twin Overhead Turbine Nacelles + Rotor Mast
    for side in (-1, 1):
        add_cyl(bm_body, (side * 0.19, 0.46, -0.45), (side * 0.19, 0.48, 0.48), 0.16, 0.15, segs=12)
        add_cyl(bm_brass, (side * 0.19, 0.46, -0.45), (side * 0.19, 0.46, -0.60), 0.13, 0.10, segs=10)
        add_cyl(bm_iron, (side * 0.19, 0.48, 0.46), (side * 0.19, 0.48, 0.56), 0.14, 0.12, segs=10)
    add_box(bm_amber, (0.0, 0.50, 0.02), (0.56, 0.14, 0.48), bevel=0.03)
    add_cyl(bm_iron, (0.0, 0.45, 0.0), (0.0, 0.84, 0.0), 0.10, 0.075, segs=10)

    # Tubular Landing Skids
    for side in (-1, 1):
        sx = side * 0.46
        add_cyl(bm_iron, (sx, -0.46, -0.62), (sx, -0.46, 0.84), 0.032, 0.032, segs=8)
        add_cyl(bm_iron, (sx, -0.46, 0.84), (sx, -0.34, 1.02), 0.032, 0.026, segs=8)
        add_cyl(bm_iron, (sx, -0.45, 0.52), (side * 0.26, -0.18, 0.46), 0.024, 0.024, segs=6)
        add_cyl(bm_iron, (sx, -0.45, -0.26), (side * 0.26, -0.18, -0.24), 0.024, 0.024, segs=6)
        add_box(bm_brass, (side * 0.39, -0.34, 0.14), (0.09, 0.025, 0.44))

    # Tapered Tail Boom & Stabilizer Fins (Z: -0.52..-1.92)
    add_cyl(bm_body, (0.0, 0.20, -0.48), (0.0, 0.34, -1.88), 0.24, 0.085, segs=8)
    add_box(bm_body, (0.0, 0.30, -1.42), (0.82, 0.045, 0.22), bevel=0.01)
    add_box(bm_amber, (0.0, 0.30, -1.42), (0.86, 0.035, 0.08))
    add_box(bm_body, (0.0, 0.46, -1.82), (0.065, 0.56, 0.30), rot_gl=(-0.32, 0.0, 0.0), bevel=0.015)
    add_box(bm_amber, (0.0, 0.68, -1.88), (0.072, 0.14, 0.26), rot_gl=(-0.32, 0.0, 0.0))
    add_cyl(bm_iron, (0.0, 0.52, -1.85), (0.12, 0.52, -1.85), 0.055, 0.042, segs=8)

    body_obj = finish_object(scene, "HelicopterBody", bm_body, mats["gunmetal"], uv_scale=None)
    finish_object(scene, "HelicopterAmberLivery", bm_amber, mats["hazard_yellow"], parent=body_obj, uv_scale=None)
    finish_object(scene, "HelicopterSkidsAndHardware", bm_iron, mats["dark_iron"], parent=body_obj, uv_scale=None)
    finish_object(scene, "HelicopterBrassTrim", bm_brass, mats["brass"], parent=body_obj, uv_scale=None)
    finish_object(scene, "HelicopterCockpitGlass", bm_glass, mats["glass"], parent=body_obj, uv_scale=None)

    # MainRotor pivoting around (0, 0.85, 0)
    bm_mr = bmesh.new()
    add_cyl(bm_mr, (0.0, -0.05, 0.0), (0.0, 0.08, 0.0), 0.12, 0.09, segs=12)
    for i in range(4):
        yaw = (i / 4) * math.tau
        bx = math.cos(yaw) * 0.82
        bz = math.sin(yaw) * 0.82
        add_box(bm_mr, (bx, 0.01, bz), (1.56, 0.022, 0.11), rot_gl=(0.08, -yaw, 0.0), bevel=0.006)
    finish_object(scene, "MainRotor", bm_mr, mats["dark_iron"], location_gl=(0.0, 0.85, 0.0), parent=body_obj, uv_scale=None)

    # TailRotor pivoting around (0.12, 0.52, -1.85)
    bm_tr = bmesh.new()
    add_cyl(bm_tr, (-0.02, 0.0, 0.0), (0.04, 0.0, 0.0), 0.042, 0.032, segs=8)
    for i in range(4):
        ang = (i / 4) * math.tau
        by = math.cos(ang) * 0.15
        bz = math.sin(ang) * 0.15
        add_box(bm_tr, (0.015, by, bz), (0.014, 0.26, 0.042), rot_gl=(ang, 0.0, 0.0), bevel=0.003)
    finish_object(scene, "TailRotor", bm_tr, mats["hazard_yellow"], location_gl=(0.12, 0.52, -1.85), parent=body_obj, uv_scale=None)

    exact_tris = 0
    for o in scene.objects:
        if o.type == "MESH":
            for p in o.data.polygons:
                exact_tris += max(1, len(p.vertices) - 2)

    out_path = os.path.join(OUT_DIR, "harbor_helicopter.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_apply=True, export_yup=True)
    return out_path, exact_tris


def main():
    results = [
        build_sky_island_base(),
        build_screen_frame_armored(),
        build_harbor_helicopter(),
    ]
    print("\n=== SkyBench Plaza AAA PBR GLB Build Complete ===")
    for p, tris in results:
        sz = os.path.getsize(p)
        print(f"  {os.path.basename(p)}: {sz:,} bytes ({sz / (1024 * 1024):.2f} MB) | {tris:,} tris")


if __name__ == "__main__":
    main()
