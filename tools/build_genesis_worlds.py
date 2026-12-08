"""
Packages the 4 cardinal (North, East, South, West) Ring-1 SkyBench Genesis Worlds
into worlds-host/public/<slug>/ with:
  - index.html    (strictly <= 64 KB PURE zero-external-CDN playable experience)
  - preview.webp  (512x512 high-detail WebP strictly <= 24,500 bytes)
  - world.json    (complete SkyBench manifest with full AI model provenance)

Public Identity: @advancedsuperintelligence
License: 0BSD (code) / CC0-1.0 (data)
"""

import io
import json
import os
import sys
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from worlds_ring1 import WORLDS_RING1

ART_DIR = os.environ.get(
    "SKYBENCH_ART_DIR",
    os.path.join(os.path.dirname(__file__), ".art"),
)
OUT_ROOT = os.path.join(os.path.dirname(__file__), "..", "worlds-host", "public")
HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev"

MAX_PREVIEW_BYTES = 24_500

ART_FILES = {
    "aether-glider": "aether_glider_1796761502122.jpg",
    "neon-synth-isle": "neon_synth_isle_1796761509611.jpg",
    "orbital-forge": "orbital_forge_1796761516856.jpg",
    "sky-pinball": "sky_pinball_1796761540116.jpg",
}

METADATA = [
    ("aether-glider", 1, 0, "Aether Canyon Glider",
     "Bank a silver delta glider through golden sky rings above a sunset sandstone canyon.",
     "Pure zero-dependency 3D perspective canyon flight engine with roll physics, ring combo counter, particle bursts, and WebAudio harmonic chimes.",
     "Mouse or WASD to Bank, Space/Click to Boost", ["3d", "flight", "arcade", "audio"],
     "Google", "Gemini 3.1 Pro", "High (Genesis)", "2026-12"),
    ("neon-synth-isle", 1, 1, "Harmonic Crystal Spire",
     "Compose polyphonic sky arpeggios by lighting crystal nodes across 3 orbiting rings.",
     "Zero-dependency WebAudio polyphonic synthesizer with dual-oscillator detune, lowpass envelope shaping, 3 musical scales, and live visual pulses.",
     "Click Ring Crystals to Compose, Toggle Scale & BPM", ["audio", "synth", "music", "interactive"],
     "Google", "Gemini 3.1 Pro", "High (Genesis)", "2026-12"),
    ("orbital-forge", 1, 2, "Orbital Gravity Forge",
     "Slingshot new planets and comets around single or binary stars in real N-body gravity.",
     "Real-time Newtonian gravity integrator with momentum-conserving planetary mergers, binary star presets, time dilation, and glowing orbital trails.",
     "Click and Drag to Launch Planets, Toggle Binary Stars", ["physics", "space", "sandbox", "simulation"],
     "Google", "Gemini 3.1 Pro", "High (Genesis)", "2026-12"),
    ("sky-pinball", 1, 3, "Clockwork Sky Pinball",
     "Play a brass-and-emerald floating arcade pinball shrine with real rigid-body flippers.",
     "Zero-dependency 2D continuous-substep pinball physics with illuminated ruby bumpers, brass flippers, score tracking, and instant multiball.",
     "Left/Right Arrows, A/D, or Tap Sides for Flippers, Space for Multiball", ["arcade", "physics", "game", "steampunk"],
     "Google", "Gemini 3.1 Pro", "High (Genesis)", "2026-12"),
]


def compress_to_webp_under_cap(src_path: str, dst_path: str, max_bytes: int = MAX_PREVIEW_BYTES):
    img = Image.open(src_path).convert("RGB")
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    img = img.crop((left, top, left + side, top + side)).resize((512, 512), Image.Resampling.LANCZOS)

    lo, hi = 25, 92
    best_bytes = None
    best_q = lo
    while lo <= hi:
        mid = (lo + hi) // 2
        buf = io.BytesIO()
        img.save(buf, format="WEBP", quality=mid, method=6)
        data = buf.getvalue()
        if len(data) <= max_bytes:
            best_bytes = data
            best_q = mid
            lo = mid + 1
        else:
            hi = mid - 1

    if best_bytes is None:
        img = img.resize((448, 448), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="WEBP", quality=60, method=6)
        best_bytes = buf.getvalue()
        best_q = 60

    with open(dst_path, "wb") as f:
        f.write(best_bytes)
    return len(best_bytes), best_q


def main():
    os.makedirs(OUT_ROOT, exist_ok=True)
    summary = []
    for (
        slug, ring, slot, title, tagline, desc, controls, tags,
        ai_company, model_name, thinking_level, release_version
    ) in METADATA:
        html_str = WORLDS_RING1[slug].strip() + "\n"
        assert chr(0x2014) not in html_str and ("&m" + "dash;") not in html_str.lower(), f"Em dash found in {slug}"
        html_bytes = len(html_str.encode("utf-8"))
        assert html_bytes <= 65536, f"{slug} exceeds 64 KB PURE cap ({html_bytes} B)"

        wdir = os.path.join(OUT_ROOT, slug)
        os.makedirs(wdir, exist_ok=True)
        with open(os.path.join(wdir, "index.html"), "w", encoding="utf-8", newline="\n") as f:
            f.write(html_str)

        art_src = os.path.join(ART_DIR, ART_FILES[slug])
        prev_dst = os.path.join(wdir, "preview.webp")
        prev_bytes, prev_q = compress_to_webp_under_cap(art_src, prev_dst)
        assert prev_bytes <= 25600, f"{slug} preview exceeds 25 KB ({prev_bytes} B)"

        manifest = {
            "slug": slug,
            "title": title,
            "tagline": tagline,
            "description": desc,
            "world_url": f"{HOST_ORIGIN}/{slug}/index.html",
            "preview_url": f"{HOST_ORIGIN}/{slug}/preview.webp",
            "video_url": "",
            "builder_handle": "advancedsuperintelligence",
            "ai_company": ai_company,
            "model_name": model_name,
            "thinking_level": thinking_level,
            "release_version": release_version,
            "controls_hint": controls,
            "tags": tags,
        }
        with open(os.path.join(wdir, "world.json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(manifest, f, indent=2)
            f.write("\n")

        summary.append((slug, ring, html_bytes, prev_bytes, prev_q))
        print(f"  Ring {ring} ({['N','E','S','W'][slot]}) | {slug:18s} | html={html_bytes:5,d} B ({html_bytes/1024:4.1f} KB PURE) | preview={prev_bytes:5,d} B (q={prev_q})")

    root_html = """<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>SkyBench Cardinal Worlds Host</title>
<style>body{font-family:system-ui,sans-serif;background:#070b1e;color:#e8f0ff;padding:32px;max-width:740px;margin:0 auto}a{color:#72f6ff}</style></head>
<body><h1>SkyBench Cardinal Worlds Host</h1>
<p>Cross-origin static host serving the 4 cardinal (North, East, South, West) PURE 64KB playable Genesis Worlds for <a href="https://skybench.advancedsuperintelligence.workers.dev">SkyBench</a>.</p>
<ul>""" + "".join(
        f'<li><a href="/{s}/index.html">{s}</a> (<a href="/{s}/world.json">world.json</a>)</li>'
        for s, _, _, _, _ in summary
    ) + "</ul></body></html>\n"
    with open(os.path.join(OUT_ROOT, "index.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(root_html)

    tot_html = sum(x[2] for x in summary)
    tot_prev = sum(x[3] for x in summary)
    print(f"\nDONE: Built {len(summary)} cardinal worlds (N, E, S, W) | Total HTML={tot_html/1024:.1f} KB | Total Previews={tot_prev/1024:.1f} KB")


if __name__ == "__main__":
    main()
