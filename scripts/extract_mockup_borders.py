from PIL import Image
import numpy as np
from pathlib import Path

SRC = Path(r"C:\Users\harle\.gemini\antigravity\brain\c4ec88d0-6eee-46d9-b65d-cac3726a585f\.user_uploaded\media_1796966817980_36c77f2b.webp")
OUT_DIR = Path(r"C:\Users\harle\skybench\worker\public\ui-frames")
SCRATCH = Path(r"C:\Users\harle\.gemini\antigravity\brain\c4ec88d0-6eee-46d9-b65d-cac3726a585f\scratch")
OUT_DIR.mkdir(parents=True, exist_ok=True)
SCRATCH.mkdir(parents=True, exist_ok=True)

im = Image.open(SRC).convert("RGBA")

def flood_outer_bg(rgba_arr, bg_rgb=(17, 23, 33), tol=26):
    h, w, _ = rgba_arr.shape
    out = rgba_arr.copy()
    visited = np.zeros((h, w), dtype=bool)
    stack = []
    for y in range(h):
        for x in (0, w - 1):
            stack.append((y, x))
    for x in range(w):
        for y in (0, h - 1):
            stack.append((y, x))
    bg = np.array(bg_rgb, dtype=np.int16)
    while stack:
        y, x = stack.pop()
        if y < 0 or y >= h or x < 0 or x >= w or visited[y, x]:
            continue
        rgb = out[y, x, :3].astype(np.int16)
        if np.max(np.abs(rgb - bg)) <= tol:
            visited[y, x] = True
            out[y, x, 3] = 0
            stack.append((y - 1, x))
            stack.append((y + 1, x))
            stack.append((y, x - 1))
            stack.append((y, x + 1))
    return out

def make_9slice_frame(crop_box, bt, br, bb, bl, corner_keep=20, bg_rgb=(17, 23, 33), tol=24, fill_rgba=(16, 23, 34, 250)):
    sub = im.crop(crop_box)
    a = np.array(sub)
    h, w, _ = a.shape
    a = flood_outer_bg(a, bg_rgb=bg_rgb, tol=tol)
    yy, xx = np.mgrid[0:h, 0:w]
    in_rect = (xx >= bl) & (xx < w - br) & (yy >= bt) & (yy < h - bb)
    c_tl = (xx + yy) < corner_keep
    c_tr = ((w - 1 - xx) + yy) < corner_keep
    c_bl = (xx + (h - 1 - yy)) < corner_keep
    c_br = ((w - 1 - xx) + (h - 1 - yy)) < corner_keep
    interior = in_rect & ~(c_tl | c_tr | c_bl | c_br)
    a[interior] = fill_rgba
    return Image.fromarray(a, "RGBA").resize((w * 2, h * 2), Image.Resampling.LANCZOS)

# 1. Card Active (Horizon Drive): exact outer border x=4..340, y=285..509
card_act = make_9slice_frame((4, 285, 340, 509), bt=7, br=7, bb=7, bl=7, corner_keep=19, tol=25, fill_rgba=(17, 24, 36, 252))
card_act.save(OUT_DIR / "card-act.webp", quality=94)

# 2. Card Standard (The Golden Line): exact outer border x=344..680, y=285..509
card_std = make_9slice_frame((344, 285, 680, 509), bt=7, br=7, bb=7, bl=7, corner_keep=19, tol=25, fill_rgba=(15, 22, 33, 252))
card_std.save(OUT_DIR / "card-std.webp", quality=94)

# 3. Main Control Console Deck: x=0..1024, y=139..232
console_sub = im.crop((0, 139, 1024, 232))
ca = np.array(console_sub)
ch, cw, _ = ca.shape
yy, xx = np.mgrid[0:ch, 0:cw]
# Make the harbor sky/water ABOVE the recessed center top rail (between the left & right jutting hazard-striped ears!) transparent
# Left jutting ear ends around x=116; right jutting ear starts around x=896; recessed center top rim starts at y=6
center_top_cut = (xx >= 116) & (xx <= 896) & (yy < 8)
ca[center_top_cut, 3] = 0
# Also clean angled outer top-left & top-right chamfers outside the jutting ears
out_tl = (xx + yy) < 12
out_tr = ((cw - 1 - xx) + yy) < 12
out_bl = (xx + (ch - 1 - yy)) < 11
out_br = ((cw - 1 - xx) + (ch - 1 - yy)) < 11
ca[out_tl | out_tr | out_bl | out_br, 3] = 0
# Clean interior (leaving exact top 11px rim/ears, left/right 11px armored flanks, bottom 6px beveled rail)
in_c = (xx >= 11) & (xx < cw - 11) & (yy >= 11) & (yy < ch - 6)
c_tl = (xx + yy) < 22
c_tr = ((cw - 1 - xx) + yy) < 22
c_bl = (xx + (ch - 1 - yy)) < 20
c_br = ((cw - 1 - xx) + (ch - 1 - yy)) < 20
ca[in_c & ~(c_tl | c_tr | c_bl | c_br)] = (15, 22, 33, 248)
console_img = Image.fromarray(ca, "RGBA").resize((cw * 2, ch * 2), Image.Resampling.LANCZOS)
console_img.save(OUT_DIR / "console-deck.webp", quality=94)

# 4. Inline Submit Drop Bar: x=3..1021, y=245..284
drop_bar = make_9slice_frame((3, 245, 1021, 284), bt=5, br=8, bb=6, bl=8, corner_keep=16, tol=24, fill_rgba=(15, 22, 33, 248))
drop_bar.save(OUT_DIR / "drop-bar.webp", quality=94)

# 5. Exact golden winged crest emblem (x=4..64, y=2..48)
crest = im.crop((4, 2, 64, 48))
crest_a = flood_outer_bg(np.array(crest), bg_rgb=(21, 28, 39), tol=20)
Image.fromarray(crest_a, "RGBA").resize((120, 92), Image.Resampling.LANCZOS).save(OUT_DIR / "crest-emblem.webp", quality=95)

# 6. Exact top-left plaque housing (x=0..274, y=0..54)
plaque_sub = im.crop((0, 0, 274, 54))
pa = np.array(plaque_sub)
ph, pw, _ = pa.shape
yy, xx = np.mgrid[0:ph, 0:pw]
in_p = (xx >= 2) & (xx < pw - 15) & (yy >= 2) & (yy < ph - 9)
chamfer_keep = ((pw - 1 - xx) + (ph - 1 - yy)) < 33
pa[in_p & ~chamfer_keep] = (17, 24, 36, 248)
outside_chamfer = ((pw - 1 - xx) + (ph - 1 - yy)) < 17
pa[outside_chamfer, 3] = 0
Image.fromarray(pa, "RGBA").resize((pw * 2, ph * 2), Image.Resampling.LANCZOS).save(OUT_DIR / "plaque-box.webp", quality=95)

# 7. Exact Hero Banner directly from the mockup (x=0..1024, y=0..150)
# Cleanly blend only the top nav-pill strip (x=475..1018, y=0..34) from the clean sky directly below (y=36..44)
# so no ghost nav text ever peeks out behind live HTML buttons on any viewport width, while preserving 100% of
# the exact clouds, sky, gantry trusses, cargo ship, cranes, Colossus robot, and bridge!
from PIL import ImageFilter
banner_rgb = im.crop((0, 0, 1024, 150)).convert("RGB")
ba = np.array(banner_rgb, dtype=np.float32)
# Fill behind top-left plaque (x=0..278, y=0..55) using the clean gantry truss & sky right below it (y=56..78)
# so on 1920px+ wide screens no ghost plaque ever peeks out beneath our live HTML .brand-plaque!
ref_left = ba[56:78, 0:278, :]
for row in range(56):
    src_r = min(21, max(0, (55 - row) // 3))
    shade = 0.72 + 0.28 * (row / 55.0)
    ba[row, 0:278, :] = ref_left[src_r] * shade

# Fill behind top-right nav bar (x=478..1016, y=0..35) using vertical mirror/fade from clean sky at y=36..52
ref_strip = ba[37:52, 478:1016, :]  # clean sky + truss top right below nav
for row in range(36):
    src_r = min(14, max(0, (35 - row) // 2))
    # Slightly darken top edge for natural sky zenith gradient
    shade = 0.86 + 0.14 * (row / 35.0)
    ba[row, 478:1016, :] = ref_strip[src_r] * shade
# Soften the 4px seams
seam = Image.fromarray(np.clip(ba, 0, 255).astype(np.uint8))
seam_blur = seam.filter(ImageFilter.GaussianBlur(radius=1.8))
ba2 = np.array(seam, dtype=np.float32)
bb2 = np.array(seam_blur, dtype=np.float32)
ba2[32:40, 476:1018, :] = ba2[32:40, 476:1018, :] * 0.4 + bb2[32:40, 476:1018, :] * 0.6
ba2[52:60, 0:280, :] = ba2[52:60, 0:280, :] * 0.35 + bb2[52:60, 0:280, :] * 0.65
ba2[0:58, 273:282, :] = ba2[0:58, 273:282, :] * 0.35 + bb2[0:58, 273:282, :] * 0.65
banner_final = Image.fromarray(np.clip(ba2, 0, 255).astype(np.uint8)).resize((2048, 300), Image.Resampling.LANCZOS)
banner_final = banner_final.filter(ImageFilter.UnsharpMask(radius=1.1, percent=95, threshold=2))
banner_final.save(OUT_DIR.parent / "skybench-banner.webp", quality=92)
print("SAVED EXACT MOCKUP HERO BANNER:", (OUT_DIR.parent / "skybench-banner.webp").stat().st_size, "bytes")

# Preview contact sheet
sheet = Image.new("RGBA", (1100, 480), (34, 46, 62, 255))
sheet.alpha_composite(card_act.resize((340, 226)), (20, 20))
sheet.alpha_composite(card_std.resize((340, 226)), (380, 20))
sheet.alpha_composite(Image.open(OUT_DIR / "plaque-box.webp").resize((300, 60)), (740, 20))
sheet.alpha_composite(Image.open(OUT_DIR / "crest-emblem.webp").resize((90, 69)), (740, 100))
sheet.alpha_composite(console_img.resize((1040, 96)), (20, 270))
sheet.alpha_composite(drop_bar.resize((1040, 44)), (20, 390))
sheet.save(SCRATCH / "extracted_frames_preview.png")
print("RE-EXTRACTED ALL 6 CLEAN MOCKUP FRAMES")
