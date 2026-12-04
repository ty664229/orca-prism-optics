#!/usr/bin/env python3
"""Render the Prism wallpapers: a still WebP per palette and a seamless looping H.264 MP4.

The look follows Obsidian Prism's ambient layer: a cool specular sheen from the top, faint
cut-crystal facets, a refracted light beam with chromatic fringes and a spectral aurora along
the bottom edge (cobalt, iris, coral, amber). Everything stays dim on the dark palettes and
pale on the light ones, so terminal text keeps its contrast when it shows through.

Needs numpy, Pillow and an ffmpeg binary (PATH, $FFMPEG, or the imageio-ffmpeg package).

Usage: python3 tools/render_wallpapers.py [--still-only] [--only obsidian-dark,...]
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "images"

W, H = 1920, 1080  # Orca caps background video at 2,304,000 pixels.
FPS = 20  # Orca recommends 20 fps or less: every frame is a full-window composite.
SECONDS = 16  # One loop; every motion below is periodic over it, so the loop is seamless.
LOW = 4  # Smooth layers render at 1/LOW resolution, then upscale.
# The README suggests a terminal Background opacity of 0.6. The wallpaper's highlights are capped
# so terminal text keeps 4.5:1 even at that opacity (and stays legible down to about 0.5).
DESIGN_OPACITY = 0.6
MIN_TEXT_CONTRAST = 4.5


def hex_rgb(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[i : i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


# Prism's spectrum (cobalt, iris, sonar cyan, coral) with a per-hue weight: warm hues turn muddy
# when added onto a near-black canvas, so they glow at lower strength.
SPECTRUM = [("#3186FF", 1.0), ("#9B72CB", 0.9), ("#5CC6FC", 0.8), ("#EA4335", 0.5)]

SCENES = {
    "obsidian-dark": {
        "dark": True,
        "base": "#0E1324",
        "sheen": ("#34477A", 0.6),
        "aurora": SPECTRUM,
        "aurora_alpha": 0.32,
        "pool": ("#5CC6FC", 0.26),
        "beam": 0.12,
        "facet": 0.025,
    },
    "warm-charcoal": {
        "dark": True,
        "base": "#19150F",
        "sheen": ("#4E3A2C", 0.6),
        "aurora": [("#C25934", 0.8), ("#D97757", 1.0), ("#E9B85C", 0.7), ("#E58FA0", 0.6)],
        "aurora_alpha": 0.28,
        "pool": ("#E59377", 0.22),
        "beam": 0.11,
        "facet": 0.025,
    },
    "daylight-crystal": {
        "dark": False,
        "base": "#F4F7FB",
        "sheen": ("#FFFFFF", 0.9),
        "aurora": [("#7FB2FF", 1.0), ("#B9A2F5", 1.0), ("#7FD6F7", 1.0), ("#A7E3D0", 0.9)],
        "aurora_alpha": 0.62,
        "pool": ("#8FD8FA", 0.55),
        "beam": 0.2,
        "facet": 0.022,
    },
    "warm-alabaster": {
        "dark": False,
        "base": "#F6F4EE",
        "sheen": ("#FFFFFF", 0.9),
        "aurora": [("#F2B79B", 1.0), ("#F3CF8C", 1.0), ("#C9D9A8", 0.9), ("#E8B5C8", 1.0)],
        "aurora_alpha": 0.62,
        "pool": ("#F4C2A6", 0.5),
        "beam": 0.18,
        "facet": 0.022,
    },
}


def srgb_luminance(rgb: np.ndarray) -> np.ndarray:
    c = rgb / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return lin @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def contrast(l1, l2):
    hi, lo = np.maximum(l1, l2), np.minimum(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def terminal_colors(key: str) -> tuple[np.ndarray, np.ndarray]:
    import json

    term = json.loads((ROOT / "terminal-themes" / f"{key}.json").read_text())["terminal"]
    return hex_rgb(term["background"]), hex_rgb(term["foreground"])


def brightest_safe_grey(key: str) -> float:
    """The lightest grey wallpaper pixel that keeps terminal text 4.5:1 at DESIGN_OPACITY."""
    bg, fg = terminal_colors(key)
    fg_l = srgb_luminance(fg[None])[0]
    for g in np.arange(255, -1, -1, dtype=np.float32):
        seen = DESIGN_OPACITY * bg + (1 - DESIGN_OPACITY) * g
        if contrast(fg_l, srgb_luminance(seen[None])[0]) >= MIN_TEXT_CONTRAST:
            return float(g)
    return 0.0


def cap_highlights(img: np.ndarray, cap: float) -> np.ndarray:
    """Soft-knee the brightest pixels down to the cap, keeping their hue."""
    peak = img.max(axis=-1, keepdims=True)
    knee = cap * 0.55
    over = np.maximum(peak - knee, 0)
    target = knee + (cap - knee) * np.tanh(over / (cap - knee))
    scale = np.where(peak > knee, target / np.maximum(peak, 1e-6), 1.0)
    return img * scale


def worst_text_contrast(key: str, img: np.ndarray) -> float:
    bg, fg = terminal_colors(key)
    seen = DESIGN_OPACITY * bg + (1 - DESIGN_OPACITY) * img[::4, ::4].astype(np.float32)
    return float(contrast(srgb_luminance(fg[None])[0], srgb_luminance(seen)).min())


def grids(w: int, h: int):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    return x / w, y / h


def blob(x, y, cx, cy, sx, sy):
    return np.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2))


def facets(seed: int) -> np.ndarray:
    """Cut-crystal shading: a few straight cuts, each side a hair lighter or darker."""
    rng = np.random.default_rng(seed)
    x, y = grids(W, H)
    shade = np.zeros((H, W), np.float32)
    for _ in range(9):
        angle = rng.uniform(0, np.pi)
        px, py = rng.uniform(0.1, 0.9), rng.uniform(0.0, 0.8)
        side = (x - px) * np.sin(angle) - (y - py) * np.cos(angle) * (H / W)
        shade += np.where(side > 0, 1.0, -1.0) * rng.uniform(0.3, 1.0)
    shade /= np.abs(shade).max()
    # Facets read near the top, where Prism's specular light falls, and fade out lower down.
    return shade * np.clip(1.15 - y * 1.1, 0, 1)


def grain(seed: int) -> np.ndarray:
    # One fixed pattern: it dithers the gradients (no banding) and costs the encoder almost
    # nothing from frame to frame because it never moves.
    return np.random.default_rng(seed).normal(0, 1, (H, W, 1)).astype(np.float32)


def smooth_layer(scene: dict, phase: float) -> tuple[np.ndarray, np.ndarray]:
    """Return (additive light, mix weight) at low resolution for loop phase 0..1."""
    w, h = W // LOW, H // LOW
    x, y = grids(w, h)
    tau = 2 * np.pi * phase
    light = np.zeros((h, w, 3), np.float32)
    weight = np.zeros((h, w, 1), np.float32)

    def add(color: str, g: np.ndarray, alpha: float):
        nonlocal light, weight
        light += hex_rgb(color) * (g * alpha)[..., None]
        weight += (g * alpha)[..., None]

    # Specular sheen from the top edge, breathing very slowly.
    sheen_color, sheen_alpha = scene["sheen"]
    add(sheen_color, blob(x, y, 0.5 + 0.04 * np.sin(tau), -0.18, 0.75, 0.55),
        sheen_alpha * (0.9 + 0.1 * np.sin(tau)))

    # Spectral aurora along the bottom: four hues drifting on their own integer harmonics.
    for i, (color, strength) in enumerate(scene["aurora"]):
        cx = 0.18 + i * 0.22 + 0.05 * np.sin(tau * (1 + i % 2) + i * 1.7)
        cy = 0.98 + 0.03 * np.sin(tau * 2 + i)
        sx = 0.20 + 0.03 * np.sin(tau + i * 2.1)
        add(color, blob(x, y, cx, cy, sx, 0.24),
            scene["aurora_alpha"] * strength * (0.85 + 0.15 * np.sin(tau + i)))

    # A focused pool of light under the middle, like the glow under Prism's composer.
    pool_color, pool_alpha = scene["pool"]
    add(pool_color, blob(x, y, 0.5 + 0.06 * np.sin(tau), 1.02, 0.30, 0.14), pool_alpha)
    return light, weight


def beam_layer(scene: dict, phase: float) -> np.ndarray:
    """A refracted beam: one diagonal band split into offset R, G and B fringes."""
    w, h = W // LOW, H // LOW
    x, y = grids(w, h)
    tau = 2 * np.pi * phase
    angle = np.deg2rad(-28 + 2.5 * np.sin(tau))
    dist = (x - 0.62) * np.sin(angle) * (W / H) - (y - 0.0) * np.cos(angle)
    along = np.clip(1.0 - y * 1.05, 0, 1) ** 1.6  # fades away from the top
    rgb = np.zeros((h, w, 3), np.float32)
    for channel, offset in enumerate((-0.012, 0.0, 0.012)):
        rgb[..., channel] = np.exp(-(((dist + offset) / 0.035) ** 2)) * along
    return rgb * scene["beam"] * (0.8 + 0.2 * np.sin(tau * 2))


def sweep_layer(phase: float) -> np.ndarray:
    """The faceted rim highlight that crosses the window once per loop."""
    x, y = grids(W, H)
    pos = -0.4 + 1.8 * phase
    return np.exp(-(((x + y * 0.6) - pos) / 0.18) ** 2)


def upscale(a: np.ndarray) -> np.ndarray:
    channels = [
        np.asarray(Image.fromarray(a[..., c]).resize((W, H), Image.BICUBIC)) for c in range(a.shape[2])
    ]
    return np.stack(channels, axis=-1)


def render(scene: dict, phase: float, facet: np.ndarray, noise: np.ndarray, animate: bool) -> np.ndarray:
    base = hex_rgb(scene["base"])
    light, weight = smooth_layer(scene, phase)
    light, weight = upscale(light), upscale(weight)
    beam = upscale(beam_layer(scene, phase))
    # The still keeps the facets steady; the video lets the rim highlight brighten them as it passes.
    sweep = 1.0 + 1.6 * sweep_layer(phase) if animate else np.ones((H, W), np.float32)
    facet_shade = (facet * sweep * scene["facet"])[..., None]
    if scene["dark"]:
        img = base + light + beam * 255
        img *= 1 + facet_shade * 6
        img = cap_highlights(img, scene["cap"])
        img += noise * 2.2
    else:
        # Light palettes tint toward each glow instead of adding light, and the beam darkens a
        # touch so its fringes read on a pale canvas.
        tint = light / np.maximum(weight, 1e-6)
        k = np.clip(weight, 0, 0.9)
        img = base * (1 - k) + tint * k
        img -= beam * 255 * 0.35
        img *= 1 + facet_shade * 2.5
        img += noise * 1.6
    return np.clip(img, 0, 255).astype(np.uint8)


def ffmpeg_exe() -> str:
    exe = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        sys.exit("ffmpeg not found: install it or `pip install imageio-ffmpeg`")


def write_video(key: str, scene: dict, facet: np.ndarray, noise: np.ndarray, crf: int) -> Path:
    path = OUT / f"{key}.mp4"
    cmd = [
        ffmpeg_exe(), "-y", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-an", "-c:v", "libx264", "-preset", "slow", "-crf", str(crf), "-tune", "grain",
        "-pix_fmt", "yuv420p", "-g", str(FPS * 4), "-movflags", "+faststart", str(path),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    frames = FPS * SECONDS
    for i in range(frames):
        frame = render(scene, i / frames, facet, noise, animate=True)
        proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    if proc.wait() != 0:
        sys.exit(f"ffmpeg failed for {key}")
    return path


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--still-only", action="store_true")
    ap.add_argument("--only", default="")
    ap.add_argument("--crf", type=int, default=22)
    args = ap.parse_args()
    OUT.mkdir(exist_ok=True)
    keys = [k for k in SCENES if not args.only or k in args.only.split(",")]
    for n, key in enumerate(keys):
        scene = SCENES[key]
        facet = facets(seed=7)
        noise = grain(seed=11 + n)
        scene["cap"] = brightest_safe_grey(key)
        still = render(scene, 0.0, facet, noise, animate=False)
        worst = worst_text_contrast(key, still)
        print(f"{key}: terminal text >= {worst:.2f}:1 at background opacity {DESIGN_OPACITY}")
        if worst < MIN_TEXT_CONTRAST - 0.05:
            sys.exit(f"{key}: wallpaper too bright for terminal text")
        still_path = OUT / f"{key}.webp"
        Image.fromarray(still).save(still_path, "WEBP", quality=88, method=6)
        print(f"{still_path.name}: {still_path.stat().st_size / 1024:.0f} KiB")
        if not args.still_only:
            video = write_video(key, scene, facet, noise, args.crf)
            size = video.stat().st_size / 1024 / 1024
            print(f"{video.name}: {size:.2f} MiB")
            if size > 8:
                sys.exit(f"{video.name} is over Orca's 8 MB limit; raise --crf")


if __name__ == "__main__":
    main()
