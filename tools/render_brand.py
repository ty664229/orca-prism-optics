#!/usr/bin/env python3
"""Render the plugin icon (images/icon.png) and cover (images/cover.png).

Run after build_themes.py and render_wallpapers.py: the cover is drawn from the generated
terminal palettes on top of the Obsidian Dark wallpaper.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
IMAGES = ROOT / "images"
# The Google Sans Code TTF from github.com/googlefonts/googlesans-code; any monospace TTF works.
FONT_TTF = Path(os.environ.get("BRAND_FONT", "/tmp/ref/font/GoogleSansCode[MONO,wght].ttf"))
ORDER = ["obsidian-dark", "warm-charcoal", "daylight-crystal", "warm-alabaster"]
TITLES = {
    "obsidian-dark": "Obsidian Dark",
    "warm-charcoal": "Warm Charcoal",
    "daylight-crystal": "Daylight Crystal",
    "warm-alabaster": "Warm Alabaster",
}


def font(size: int, weight: int = 400) -> ImageFont.FreeTypeFont:
    f = ImageFont.truetype(str(FONT_TTF), size)
    try:
        f.set_variation_by_axes([weight, 1])
    except (OSError, AttributeError):
        pass
    return f


def rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


# ---------------------------------------------------------------------------------------------
# Icon: a smoked-glass prism with a spectral rim light, on an obsidian tile.
# ---------------------------------------------------------------------------------------------


def icon() -> None:
    s = 1024
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    # Rounded obsidian tile with a top sheen.
    tile = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    y = np.linspace(0, 1, s)[:, None]
    grad = np.zeros((s, s, 4), np.uint8)
    top, bottom = np.array([30, 36, 54]), np.array([10, 10, 14])
    grad[..., :3] = (top * (1 - y[..., None] * 1.0) + bottom * y[..., None]).clip(0, 255).astype(np.uint8)
    grad[..., 3] = 255
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle((40, 40, s - 40, s - 40), radius=220, fill=255)
    tile = Image.fromarray(grad, "RGBA")
    img.paste(tile, (0, 0), mask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((40, 40, s - 40, s - 40), radius=220, outline=(218, 228, 255, 40), width=6)

    # Soft spectral glow pooled under the crystal, like Prism's composer aura.
    glow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for i, c in enumerate(["#3186FF", "#9B72CB", "#5CC6FC", "#EA4335", "#FBBC04"]):
        cx = 300 + i * 105
        gd.ellipse((cx - 150, 700, cx + 150, 900), fill=rgb(c) + (120,))
    img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(70)))

    # The crystal: a cut prism with three facets of smoked glass.
    a, b, c, m = (512, 190), (232, 770), (792, 770), (560, 610)
    prism = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    pd = ImageDraw.Draw(prism)
    pd.polygon([a, b, m], fill=(52, 60, 86, 250))
    pd.polygon([a, m, c], fill=(28, 32, 46, 250))
    pd.polygon([b, c, m], fill=(18, 20, 28, 250))
    pd.line([a, m], fill=(236, 242, 255, 70), width=6)
    pd.line([b, m, c], fill=(236, 242, 255, 50), width=6)
    pd.line([b, a], fill=(236, 242, 255, 235), width=14)
    pd.line([b, c], fill=(236, 242, 255, 120), width=10)
    img = Image.alpha_composite(img, prism)

    # Spectral rim light along the right edge: Prism's amber -> coral -> iris -> cyan -> cobalt.
    rim = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rim)
    stops = ["#FBBC04", "#EA4335", "#9B72CB", "#5CC6FC", "#3186FF"]
    steps = 120
    for i in range(steps):
        t0, t1 = i / steps, (i + 1) / steps
        p0 = (a[0] + (c[0] - a[0]) * t0, a[1] + (c[1] - a[1]) * t0)
        p1 = (a[0] + (c[0] - a[0]) * t1, a[1] + (c[1] - a[1]) * t1)
        k = t0 * (len(stops) - 1)
        lo, hi = int(k), min(int(k) + 1, len(stops) - 1)
        ca, cb = np.array(rgb(stops[lo])), np.array(rgb(stops[hi]))
        col = tuple(int(v) for v in ca + (cb - ca) * (k - lo))
        rd.line([p0, p1], fill=col + (255,), width=18)
    img = Image.alpha_composite(img, rim.filter(ImageFilter.GaussianBlur(18)))
    img = Image.alpha_composite(img, rim)

    out = img.resize((256, 256), Image.LANCZOS)
    out.save(IMAGES / "icon.png", optimize=True)


# ---------------------------------------------------------------------------------------------
# Cover: four terminal windows, one per palette, over the Obsidian Dark wallpaper.
# ---------------------------------------------------------------------------------------------


def terminal_card(key: str, w: int, h: int) -> Image.Image:
    theme = json.loads((ROOT / "terminal-themes" / f"{key}.json").read_text())["terminal"]
    app = json.loads((ROOT / "themes" / f"{key}.json").read_text())["tokens"]
    scale = 2
    W, H = w * scale, h * scale
    card = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, W - 1, H - 1), radius=22 * scale, fill=255)
    body = Image.new("RGBA", (W, H), rgb(theme["background"]) + (255,))
    d = ImageDraw.Draw(body)
    bar_h = 44 * scale
    d.rectangle((0, 0, W, bar_h), fill=rgb(app["--tab-bar"]) + (255,))
    d.line((0, bar_h, W, bar_h), fill=rgb(app["--border"]), width=scale)
    for i, c in enumerate([theme["red"], theme["yellow"], theme["green"]]):
        cx = (22 + i * 22) * scale
        d.ellipse((cx - 6 * scale, bar_h / 2 - 6 * scale, cx + 6 * scale, bar_h / 2 + 6 * scale), fill=rgb(c))
    d.text((W / 2, bar_h / 2), TITLES[key], font=font(15 * scale, 500),
           fill=rgb(app["--muted-foreground"]), anchor="mm")
    # Active tab line in the palette's glow color.
    d.rectangle((W * 0.36, bar_h - 3 * scale, W * 0.64, bar_h), fill=rgb(app["--tab-active-indicator"]))

    f = font(15 * scale)
    fb = font(15 * scale, 650)
    lines = [
        [("~/orca ", "blue"), ("main", "magenta"), (" $ ", "green"), ("git status -sb", "foreground")],
        [("## main...origin/main ", "green"), ("[ahead 2]", "yellow")],
        [(" M ", "red"), ("src/prism.ts", "foreground")],
        [("~/orca ", "blue"), ("main", "magenta"), (" $ ", "green"), ("npm test", "foreground")],
        [(" PASS ", "green"), ("contrast ", "foreground"), ("4 palettes", "cyan")],
        [(" WARN ", "yellow"), ("aurora.mp4 ", "foreground"), ("20 fps", "brightBlack")],
        [("~/orca ", "blue"), ("main", "magenta"), (" $ ", "green")],
    ]
    y = bar_h + 22 * scale
    for li, line in enumerate(lines):
        x = 22 * scale
        for text, color in line:
            col = theme.get(color, theme["foreground"])
            use = fb if text.strip() in ("PASS", "WARN") else f
            d.text((x, y), text, font=use, fill=rgb(col))
            x += d.textlength(text, font=use)
        if li == len(lines) - 1:
            d.rectangle((x, y + 2 * scale, x + 9 * scale, y + 19 * scale), fill=rgb(theme["cursor"]))
        y += 27 * scale
    # ANSI swatch strip.
    names = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"]
    sw = (W - 44 * scale) / 8
    for i, n in enumerate(names):
        x0 = 22 * scale + i * sw
        d.rounded_rectangle((x0 + 2 * scale, H - 40 * scale, x0 + sw - 2 * scale, H - 30 * scale),
                            radius=4 * scale, fill=rgb(theme[n]))
        d.rounded_rectangle((x0 + 2 * scale, H - 26 * scale, x0 + sw - 2 * scale, H - 16 * scale),
                            radius=4 * scale, fill=rgb(theme["bright" + n.capitalize()]))
    card.paste(body, (0, 0), mask)
    ImageDraw.Draw(card).rounded_rectangle((0, 0, W - 1, H - 1), radius=22 * scale,
                                           outline=(255, 255, 255, 40), width=2 * scale)
    return card.resize((w, h), Image.LANCZOS)


def cover() -> None:
    W, H = 1600, 1000
    bg = Image.open(IMAGES / "obsidian-dark.webp").convert("RGBA")
    bg = bg.resize((int(bg.width * H / bg.height), H), Image.LANCZOS)
    left = (bg.width - W) // 2
    img = bg.crop((left, 0, left + W, H))
    d = ImageDraw.Draw(img)
    d.text((96, 92), "Prism Optics", font=font(84, 650), fill=(242, 242, 245))
    d.text((100, 200), "Optical palettes for Orca: app · terminal · code · aurora", font=font(30, 400),
           fill=(196, 196, 206))
    d.text((100, 246), "Unofficial port of Obsidian Prism by RMvdesi", font=font(24, 400),
           fill=(138, 138, 152))
    # Spectrum rule under the title.
    stops = ["#FBBC04", "#EA4335", "#9B72CB", "#5CC6FC", "#3186FF"]
    for i in range(520):
        t = i / 519 * (len(stops) - 1)
        a, b = int(t), min(int(t) + 1, len(stops) - 1)
        ca, cb = np.array(rgb(stops[a])), np.array(rgb(stops[b]))
        c = tuple(int(v) for v in ca + (cb - ca) * (t - a))
        d.line((100 + i, 300, 100 + i, 303), fill=c)

    cw, ch = 640, 300
    spots = [(96, 350), (864, 350), (96, 672), (864, 672)]
    for key, (x, y) in zip(ORDER, spots):
        card = terminal_card(key, cw, ch)
        shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ImageDraw.Draw(shadow).rounded_rectangle((x + 4, y + 18, x + cw - 4, y + ch + 18), radius=24,
                                                 fill=(0, 0, 0, 150))
        img = Image.alpha_composite(img, shadow.filter(ImageFilter.GaussianBlur(22)))
        img.alpha_composite(card, (x, y))
    img.convert("RGB").save(IMAGES / "cover.png", optimize=True)


if __name__ == "__main__":
    IMAGES.mkdir(exist_ok=True)
    icon()
    cover()
    for name in ("icon.png", "cover.png"):
        print(name, f"{(IMAGES / name).stat().st_size / 1024:.0f} KiB")
