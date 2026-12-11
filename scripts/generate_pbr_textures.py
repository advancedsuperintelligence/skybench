r"""
SkyBench 3D Sky Plaza - Procedural 1024x1024 Tileable PBR Texture Synthesizer
Generates 3 seamlessly tileable PBR texture sets (Albedo, Tangent-Space Normal, Roughness)
into C:\Users\harle\skybench\scripts\textures\:
  1. rock_albedo.png, rock_normal.png, rock_roughness.png
  2. steel_albedo.png, steel_normal.png, steel_roughness.png
  3. brass_albedo.png, brass_normal.png, brass_roughness.png
"""

import os
import math
import numpy as np
from PIL import Image

OUT_DIR = r"C:\Users\harle\skybench\scripts\textures"
os.makedirs(OUT_DIR, exist_ok=True)
SIZE = 1024


def tileable_value_noise(size, freq_x, freq_y, rng):
    """Fast vectorized seamlessly tileable 2D value noise with quintic interpolation."""
    grid = rng.random((freq_y, freq_x), dtype=np.float32)
    y = np.linspace(0.0, freq_y, size, endpoint=False, dtype=np.float32)
    x = np.linspace(0.0, freq_x, size, endpoint=False, dtype=np.float32)

    yi = np.floor(y).astype(np.int32)
    xi = np.floor(x).astype(np.int32)
    yf = y - yi
    xf = x - xi

    # Quintic smoothstep
    u = xf * xf * xf * (xf * (xf * 6.0 - 15.0) + 10.0)
    v = yf * yf * yf * (yf * (yf * 6.0 - 15.0) + 10.0)

    yi0 = yi % freq_y
    yi1 = (yi + 1) % freq_y
    xi0 = xi % freq_x
    xi1 = (xi + 1) % freq_x

    c00 = grid[np.ix_(yi0, xi0)]
    c10 = grid[np.ix_(yi0, xi1)]
    c01 = grid[np.ix_(yi1, xi0)]
    c11 = grid[np.ix_(yi1, xi1)]

    nx0 = c00 + (c10 - c00) * u[None, :]
    nx1 = c01 + (c11 - c01) * u[None, :]
    return nx0 + (nx1 - nx0) * v[:, None]


def tileable_fbm(size, base_freq, octaves, persistence, rng, freq_aspect=(1, 1)):
    """Seamlessly tileable multi-octave FBM normalized to [0, 1]."""
    total = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    amp_sum = 0.0
    fx = base_freq * freq_aspect[0]
    fy = base_freq * freq_aspect[1]
    for _ in range(octaves):
        if fx > size // 2 or fy > size // 2:
            break
        total += tileable_value_noise(size, fx, fy, rng) * amp
        amp_sum += amp
        amp *= persistence
        fx *= 2
        fy *= 2
    return total / max(amp_sum, 1e-6)


def tileable_ridged_fbm(size, base_freq, octaves, persistence, rng, freq_aspect=(1, 1)):
    """Ridged multifractal noise for sharp basalt cliff edges and rock facets."""
    total = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    amp_sum = 0.0
    fx = base_freq * freq_aspect[0]
    fy = base_freq * freq_aspect[1]
    for _ in range(octaves):
        if fx > size // 2 or fy > size // 2:
            break
        n = tileable_value_noise(size, fx, fy, rng) * 2.0 - 1.0
        ridge = 1.0 - np.abs(n)
        ridge = ridge * ridge
        total += ridge * amp
        amp_sum += amp
        amp *= persistence
        fx *= 2
        fy *= 2
    return total / max(amp_sum, 1e-6)


def tileable_voronoi_cracks(size, cells_x, cells_y, rng, warp_x=None, warp_y=None):
    """
    Seamlessly tileable domain-warped Voronoi returning (f1, f2_minus_f1, cell_id_val).
    Domain warping breaks straight polygon edges into jagged natural rock fractures.
    """
    px = rng.uniform(0.10, 0.90, size=(cells_y, cells_x)).astype(np.float32)
    py = rng.uniform(0.10, 0.90, size=(cells_y, cells_x)).astype(np.float32)
    cval = rng.uniform(0.0, 1.0, size=(cells_y, cells_x)).astype(np.float32)

    gy = np.linspace(0.0, cells_y, size, endpoint=False, dtype=np.float32)[:, None]
    gx = np.linspace(0.0, cells_x, size, endpoint=False, dtype=np.float32)[None, :]
    if warp_x is not None:
        gx = (gx + warp_x * cells_x) % cells_x
    else:
        gx = np.broadcast_to(gx, (size, size))
    if warp_y is not None:
        gy = (gy + warp_y * cells_y) % cells_y
    else:
        gy = np.broadcast_to(gy, (size, size))

    cy = np.floor(gy).astype(np.int32)
    cx = np.floor(gx).astype(np.int32)
    fy = gy - cy
    fx = gx - cx

    f1 = np.full((size, size), 1e9, dtype=np.float32)
    f2 = np.full((size, size), 1e9, dtype=np.float32)
    cid = np.zeros((size, size), dtype=np.float32)

    for dy in (-1, 0, 1):
        ny = (cy + dy) % cells_y
        for dx in (-1, 0, 1):
            nx = (cx + dx) % cells_x
            rx = (dx + px[ny, nx]) - fx
            ry = (dy + py[ny, nx]) - fy
            dist = np.sqrt(rx * rx + ry * ry)

            mask1 = dist < f1
            f2 = np.where(mask1, f1, np.minimum(f2, dist))
            f1 = np.where(mask1, dist, f1)
            cid = np.where(mask1, cval[ny, nx], cid)

    return f1, np.clip(f2 - f1, 0.0, 1.0), cid


def height_to_normal(height, strength=6.0):
    """
    Convert a seamless [0, 1] heightfield to a glTF / OpenGL tangent-space normal map.
    Uses periodic central differences (np.roll) so edges tile with zero seam.
    """
    # Sobel-like periodic gradient for crisp, alias-free normals
    dx = (
        np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
        + 0.5 * (np.roll(np.roll(height, -1, axis=0), -1, axis=1) - np.roll(np.roll(height, -1, axis=0), 1, axis=1))
        + 0.5 * (np.roll(np.roll(height, 1, axis=0), -1, axis=1) - np.roll(np.roll(height, 1, axis=0), 1, axis=1))
    ) * 0.25

    dy = (
        np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
        + 0.5 * (np.roll(np.roll(height, -1, axis=0), -1, axis=1) - np.roll(np.roll(height, 1, axis=0), -1, axis=1))
        + 0.5 * (np.roll(np.roll(height, -1, axis=0), 1, axis=1) - np.roll(np.roll(height, 1, axis=0), 1, axis=1))
    ) * 0.25

    nx = -dx * strength
    # Image Y increases downward; OpenGL normal +G points upward (+V), so +dy lifts normal up
    ny = dy * strength
    nz = np.ones_like(height, dtype=np.float32)

    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    rgb = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def save_rgb(arr_float01, filename):
    img = Image.fromarray(np.clip(arr_float01 * 255.0, 0, 255).astype(np.uint8), mode="RGB")
    path = os.path.join(OUT_DIR, filename)
    img.save(path, optimize=True)
    return path


def save_gray(arr_float01, filename):
    img = Image.fromarray(np.clip(arr_float01 * 255.0, 0, 255).astype(np.uint8), mode="L")
    path = os.path.join(OUT_DIR, filename)
    img.save(path, optimize=True)
    return path


def save_normal(height, strength, filename):
    img = Image.fromarray(height_to_normal(height, strength=strength), mode="RGB")
    path = os.path.join(OUT_DIR, filename)
    img.save(path, optimize=True)
    return path


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / max(edge1 - edge0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


# =============================================================================
# 1. CRAGGY VOLCANIC BASALT CLIFF ROCK
# =============================================================================

def generate_rock_pbr():
    rng = np.random.default_rng(1042)
    y_norm = np.linspace(0.0, 1.0, SIZE, endpoint=False, dtype=np.float32)[:, None]

    # Multi-scale domain warp fields to shatter straight lines into jagged volcanic rock
    warp_x = (tileable_fbm(SIZE, 4, 5, 0.58, rng) - 0.5) * 0.14
    warp_y = (tileable_fbm(SIZE, 4, 5, 0.58, rng) - 0.5) * 0.14
    warp_x2 = (tileable_fbm(SIZE, 8, 4, 0.55, rng) - 0.5) * 0.08
    warp_y2 = (tileable_fbm(SIZE, 8, 4, 0.55, rng) - 0.5) * 0.08

    # Domain-warped jagged fracture networks (subtle, natural rock fissures)
    _, edge_large, cid_large = tileable_voronoi_cracks(SIZE, 5, 4, rng, warp_x, warp_y)
    _, edge_med, cid_med = tileable_voronoi_cracks(SIZE, 11, 9, rng, warp_x2, warp_y2)

    # Ridged multifractal cliff facets + turbulent FBM + fine mineral grain
    ridged_macro = tileable_ridged_fbm(SIZE, 4, 6, 0.56, rng)
    ridged_detail = tileable_ridged_fbm(SIZE, 16, 4, 0.54, rng)
    fbm_macro = tileable_fbm(SIZE, 4, 6, 0.55, rng)
    fbm_micro = tileable_fbm(SIZE, 32, 5, 0.58, rng)
    grit = rng.normal(0.0, 0.035, size=(SIZE, SIZE)).astype(np.float32)

    # Warped horizontal sedimentary strata ledges & fissures
    strata_warp = (fbm_macro - 0.5) * 0.18 + (ridged_macro - 0.5) * 0.07
    strata_phase = (y_norm + strata_warp) * (math.tau * 8.0)
    # Terraced cliff profile (sharper shelves)
    strata_shelf = 0.5 + 0.5 * np.sin(strata_phase + 0.45 * np.sin(strata_phase))
    strata_crack = smoothstep(0.0, 0.11, np.abs(np.sin(strata_phase * 0.5 + 0.3)))

    # Natural jagged rock cracks (thin, discontinuous, modulated by fbm so not a uniform net)
    crack_breakup = smoothstep(0.32, 0.72, fbm_macro)
    crack_large = 1.0 - (1.0 - smoothstep(0.008, 0.055, edge_large)) * (0.45 + 0.55 * crack_breakup)
    crack_med = 1.0 - (1.0 - smoothstep(0.006, 0.038, edge_med)) * (0.35 + 0.65 * (1.0 - crack_breakup))
    crevice_mask = np.clip(crack_large * (0.60 + 0.40 * crack_med) * (0.48 + 0.52 * strata_crack), 0.0, 1.0)

    # Combined volcanic basalt heightfield
    height = (
        0.30 * ridged_macro
        + 0.18 * ridged_detail
        + 0.18 * strata_shelf
        + 0.14 * fbm_macro
        + 0.08 * cid_large
        + 0.12 * fbm_micro
        + grit
    )
    height = height * (0.35 + 0.65 * crevice_mask)
    height = (height - height.min()) / max(height.max() - height.min(), 1e-6)

    # Rich volcanic charcoal-brown basalt palette:
    #   Deep crevice:  #181512 (0.094, 0.082, 0.071)
    #   Dark basalt:   #3c3631 (0.235, 0.212, 0.192)
    #   Mid basalt:    #5e5348 (0.369, 0.325, 0.282)
    #   Warm ochre:    #826a4f (0.510, 0.416, 0.310)
    c_crev = np.array([0.094, 0.082, 0.071], dtype=np.float32)
    c_dark = np.array([0.235, 0.212, 0.192], dtype=np.float32)
    c_mid = np.array([0.369, 0.325, 0.282], dtype=np.float32)
    c_ochre = np.array([0.510, 0.416, 0.310], dtype=np.float32)

    base_t = np.clip(0.45 * ridged_macro + 0.25 * ridged_detail + 0.20 * fbm_macro + 0.10 * cid_large, 0.0, 1.0)
    albedo = c_dark[None, None, :] * (1.0 - base_t[:, :, None]) + c_mid[None, None, :] * base_t[:, :, None]

    # Warm ochre mineral dust highlights on upper strata ledges and sharp ridges
    ochre_mask = smoothstep(0.56, 0.88, ridged_macro * 0.55 + strata_shelf * 0.45) * crevice_mask * 0.58
    albedo = albedo * (1.0 - ochre_mask[:, :, None]) + c_ochre[None, None, :] * ochre_mask[:, :, None]

    # Subtle vertical wet dark streaks (water runoff on floating island cliff)
    wet_streaks = tileable_fbm(SIZE, 4, 5, 0.55, rng, freq_aspect=(4, 1))
    wet_mask = smoothstep(0.64, 0.88, wet_streaks) * 0.36
    albedo *= (1.0 - wet_mask[:, :, None])

    # Deep occluded crevices
    ao = np.clip(0.16 + 0.84 * crevice_mask, 0.0, 1.0)
    albedo = c_crev[None, None, :] * (1.0 - ao[:, :, None]) + albedo * ao[:, :, None]

    # Crisp mineral stone grain
    albedo *= (0.86 + 0.28 * fbm_micro[:, :, None] + grit[:, :, None])
    albedo = np.clip(albedo, 0.0, 1.0)

    # Roughness: 0.55..0.95
    roughness = 0.86 - 0.18 * ridged_macro - 0.22 * wet_mask + 0.12 * (1.0 - crevice_mask) + 0.08 * (fbm_micro - 0.5)
    roughness = np.clip(roughness, 0.55, 0.95)

    return [
        save_rgb(albedo, "rock_albedo.png"),
        save_normal(height, strength=12.0, filename="rock_normal.png"),
        save_gray(roughness, "rock_roughness.png"),
    ]


# =============================================================================
# 2. WEATHERED RIVETED INDUSTRIAL STEEL & DIAMOND PLATE
# =============================================================================

def generate_steel_pbr():
    rng = np.random.default_rng(2088)
    grid_n = 4  # 4x4 steel panels per tile

    u = np.linspace(0.0, grid_n, SIZE, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, grid_n, SIZE, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(u, v)

    # Cell local coords in [0, 1)
    cu = uu - np.floor(uu)
    cv = vv - np.floor(vv)
    cell_x = np.floor(uu).astype(np.int32) % grid_n
    cell_y = np.floor(vv).astype(np.int32) % grid_n

    # Per-panel subtle tone variation
    panel_tone_grid = rng.uniform(-0.045, 0.045, size=(grid_n, grid_n)).astype(np.float32)
    panel_tone = panel_tone_grid[cell_y, cell_x]

    # Distance to nearest panel seam
    du = np.minimum(cu, 1.0 - cu)
    dv = np.minimum(cv, 1.0 - cv)
    seam_dist = np.minimum(du, dv)

    # Recessed beveled seam groove
    seam_groove = smoothstep(0.010, 0.026, seam_dist)
    edge_bevel = smoothstep(0.022, 0.055, seam_dist)
    edge_wear_zone = smoothstep(0.018, 0.032, seam_dist) * (1.0 - smoothstep(0.032, 0.062, seam_dist))

    # Raised domed rivets along every panel border
    rivet_h = np.zeros((SIZE, SIZE), dtype=np.float32)
    rivet_margin = 0.075
    rivet_r = 0.024
    rivet_positions = []
    rivet_steps = np.linspace(rivet_margin, 1.0 - rivet_margin, 6)
    for pos in rivet_steps:
        rivet_positions.append((pos, rivet_margin))
        rivet_positions.append((pos, 1.0 - rivet_margin))
    for pos in rivet_steps[1:-1]:
        rivet_positions.append((rivet_margin, pos))
        rivet_positions.append((1.0 - rivet_margin, pos))

    for rx, ry in rivet_positions:
        d2 = (cu - rx) ** 2 + (cv - ry) ** 2
        dome = np.clip(1.0 - d2 / (rivet_r * rivet_r), 0.0, 1.0)
        rivet_h = np.maximum(rivet_h, np.sqrt(dome))

    # Subtle industrial diamond-tread bump inside each panel
    inner_mask = smoothstep(0.11, 0.15, seam_dist)
    tread_freq = 28.0
    tu = uu * tread_freq
    tv = vv * tread_freq
    # Alternating 45-degree raised lozenges
    diag1 = np.abs(((tu + tv) % 1.0) - 0.5)
    diag2 = np.abs(((tu - tv) % 1.0) - 0.5)
    alt = ((np.floor(tu + tv) + np.floor(tu - tv)).astype(np.int32) & 1) == 0
    loz_a = np.clip(1.0 - (diag1 / 0.16) ** 2 - (diag2 / 0.34) ** 2, 0.0, 1.0)
    loz_b = np.clip(1.0 - (diag2 / 0.16) ** 2 - (diag1 / 0.34) ** 2, 0.0, 1.0)
    diamond_tread = np.where(alt, loz_a, loz_b) * inner_mask

    # Directional brushed metal grain + grime/rust noise
    brush_h = tileable_fbm(SIZE, 4, 5, 0.55, rng, freq_aspect=(1, 8))
    grime_fbm = tileable_fbm(SIZE, 6, 5, 0.55, rng)
    rust_fbm = tileable_fbm(SIZE, 12, 5, 0.58, rng)
    micro_noise = tileable_fbm(SIZE, 32, 3, 0.5, rng)

    # Combined steel heightfield
    height = (
        0.35 * seam_groove
        + 0.08 * edge_bevel
        + 0.28 * rivet_h
        + 0.11 * diamond_tread
        + 0.06 * brush_h
        + 0.04 * micro_noise
    )
    height = (height - height.min()) / max(height.max() - height.min(), 1e-6)

    # Albedo: dark weathered industrial gunmetal steel
    c_steel = np.array([0.23, 0.25, 0.28], dtype=np.float32)
    c_bright = np.array([0.52, 0.55, 0.59], dtype=np.float32)
    c_grime = np.array([0.075, 0.072, 0.068], dtype=np.float32)
    c_rust = np.array([0.38, 0.19, 0.09], dtype=np.float32)

    albedo = np.broadcast_to(c_steel, (SIZE, SIZE, 3)).copy()
    albedo += panel_tone[:, :, None]
    albedo *= (0.88 + 0.24 * brush_h[:, :, None])

    # Subtle highlight on diamond tread crests and rivet domes
    crest_hl = np.clip(diamond_tread * 0.22 + rivet_h * 0.28, 0.0, 0.45)
    albedo = albedo * (1.0 - crest_hl[:, :, None]) + c_bright[None, None, :] * crest_hl[:, :, None]

    # Chipped metallic edge wear along panel borders
    chip_mask = edge_wear_zone * smoothstep(0.42, 0.72, grime_fbm) * 0.55
    albedo = albedo * (1.0 - chip_mask[:, :, None]) + c_bright[None, None, :] * chip_mask[:, :, None]

    # Oil/grime accumulation in seams and around rivets
    rivet_halo = smoothstep(0.0, 0.35, rivet_h) * (1.0 - smoothstep(0.35, 0.85, rivet_h))
    grime_mask = np.clip((1.0 - seam_groove) * 0.85 + (1.0 - edge_bevel) * 0.35 * grime_fbm + rivet_halo * 0.30, 0.0, 0.92)
    albedo = albedo * (1.0 - grime_mask[:, :, None]) + c_grime[None, None, :] * grime_mask[:, :, None]

    # Subtle rust patina specks near seams and weathered pockets
    rust_mask = smoothstep(0.66, 0.84, rust_fbm) * (0.30 + 0.70 * (1.0 - edge_bevel)) * 0.65
    albedo = albedo * (1.0 - rust_mask[:, :, None]) + c_rust[None, None, :] * rust_mask[:, :, None]
    albedo = np.clip(albedo, 0.0, 1.0)

    # Roughness: 0.28..0.72
    roughness = (
        0.44
        + 0.14 * (grime_fbm - 0.5)
        + 0.24 * grime_mask
        + 0.22 * rust_mask
        - 0.16 * chip_mask
        - 0.10 * rivet_h
        - 0.06 * diamond_tread
    )
    roughness = np.clip(roughness, 0.28, 0.72)

    return [
        save_rgb(albedo, "steel_albedo.png"),
        save_normal(height, strength=7.5, filename="steel_normal.png"),
        save_gray(roughness, "steel_roughness.png"),
    ]


# =============================================================================
# 3. WEATHERED ANTIQUE BRASS / BRONZE ARMOR
# =============================================================================

def generate_brass_pbr():
    rng = np.random.default_rng(3099)
    grid_n = 2

    u = np.linspace(0.0, grid_n, SIZE, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, grid_n, SIZE, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(u, v)
    cu = uu - np.floor(uu)
    cv = vv - np.floor(vv)

    seam_dist = np.minimum(np.minimum(cu, 1.0 - cu), np.minimum(cv, 1.0 - cv))
    seam_groove = smoothstep(0.008, 0.022, seam_dist)
    edge_hl = smoothstep(0.016, 0.032, seam_dist) * (1.0 - smoothstep(0.032, 0.070, seam_dist))

    # Fine brushed metal streaks & micro-scratches
    brush = tileable_fbm(SIZE, 4, 6, 0.56, rng, freq_aspect=(1, 10))
    scratches = tileable_ridged_fbm(SIZE, 8, 4, 0.50, rng, freq_aspect=(2, 6))
    scratch_lines = smoothstep(0.76, 0.94, scratches)
    patina_fbm = tileable_fbm(SIZE, 6, 5, 0.56, rng)
    hammered = tileable_fbm(SIZE, 16, 3, 0.50, rng)

    height = (
        0.42 * seam_groove
        + 0.16 * brush
        + 0.12 * hammered
        - 0.10 * scratch_lines
    )
    height = (height - height.min()) / max(height.max() - height.min(), 1e-6)

    # Palette: #b58b42 (0.710, 0.545, 0.259) to #705222 (0.439, 0.322, 0.133)
    c_brass_hi = np.array([0.745, 0.580, 0.282], dtype=np.float32)
    c_brass_mid = np.array([0.640, 0.475, 0.215], dtype=np.float32)
    c_brass_lo = np.array([0.420, 0.305, 0.128], dtype=np.float32)
    c_patina = np.array([0.155, 0.135, 0.085], dtype=np.float32)

    t_tone = np.clip(0.55 * brush + 0.45 * patina_fbm, 0.0, 1.0)
    albedo = c_brass_lo[None, None, :] * (1.0 - t_tone[:, :, None]) + c_brass_mid[None, None, :] * t_tone[:, :, None]

    # Specular edge brightness & micro-scratch glint
    bright_mask = np.clip(edge_hl * 0.65 + scratch_lines * 0.45, 0.0, 0.85)
    albedo = albedo * (1.0 - bright_mask[:, :, None]) + c_brass_hi[None, None, :] * bright_mask[:, :, None]

    # Dark recessed patina in seams and tarnished pockets
    patina_mask = np.clip((1.0 - seam_groove) * 0.88 + smoothstep(0.64, 0.88, 1.0 - patina_fbm) * 0.42, 0.0, 0.90)
    albedo = albedo * (1.0 - patina_mask[:, :, None]) + c_patina[None, None, :] * patina_mask[:, :, None]
    albedo = np.clip(albedo, 0.0, 1.0)

    # Roughness: 0.22..0.62
    roughness = 0.34 + 0.12 * (1.0 - brush) + 0.26 * patina_mask - 0.12 * bright_mask
    roughness = np.clip(roughness, 0.22, 0.62)

    return [
        save_rgb(albedo, "brass_albedo.png"),
        save_normal(height, strength=4.5, filename="brass_normal.png"),
        save_gray(roughness, "brass_roughness.png"),
    ]


def main():
    files = []
    files.extend(generate_rock_pbr())
    files.extend(generate_steel_pbr())
    files.extend(generate_brass_pbr())
    print("=== Generated 1024x1024 PBR Textures ===")
    for p in files:
        sz = os.path.getsize(p)
        print(f"  {os.path.basename(p)}: {sz / 1024:.1f} KB")


if __name__ == "__main__":
    main()
