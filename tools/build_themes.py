#!/usr/bin/env python3
"""Generate every theme JSON in this plugin from one palette table.

The four palettes are ported from Obsidian Prism (https://github.com/RMvdesi/obsidian-prism,
GPL-3.0): Obsidian Dark, Warm Charcoal, Daylight Crystal and Warm Alabaster. Prism only styles
the app chrome, so the terminal ANSI palettes and code colors here are new, built from Prism's
spectrum (cobalt #4285F4, iris #9B72CB, coral #EA4335, amber #FBBC04, cyan #5CC6FC).

Usage: python3 tools/build_themes.py          # write themes/ and terminal-themes/
       python3 tools/build_themes.py --check  # only print the contrast report
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# ---------------------------------------------------------------------------------------------
# Color helpers
# ---------------------------------------------------------------------------------------------


def rgba(hex_color: str) -> tuple[float, float, float, float]:
    h = hex_color.lstrip("#")
    if len(h) in (3, 4):
        h = "".join(c * 2 for c in h)
    r, g, b = (int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))
    a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
    return r, g, b, a


def to_hex(r: float, g: float, b: float) -> str:
    return "#" + "".join(f"{round(max(0, min(1, c)) * 255):02X}" for c in (r, g, b))


def over(top: str, bottom: str) -> str:
    """Flatten a translucent color onto an opaque one."""
    r1, g1, b1, a = rgba(top)
    r2, g2, b2, _ = rgba(bottom)
    return to_hex(r1 * a + r2 * (1 - a), g1 * a + g2 * (1 - a), b1 * a + b2 * (1 - a))


def mix(a: str, b: str, t: float) -> str:
    """t of a mixed into b (like color-mix(in srgb, a t, b))."""
    r1, g1, b1, _ = rgba(a)
    r2, g2, b2, _ = rgba(b)
    return to_hex(r1 * t + r2 * (1 - t), g1 * t + g2 * (1 - t), b1 * t + b2 * (1 - t))


def luminance(c: str) -> float:
    def lin(v: float) -> float:
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    r, g, b, _ = rgba(c)
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)


def contrast(a: str, b: str) -> float:
    la, lb = sorted((luminance(a), luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# ---------------------------------------------------------------------------------------------
# Palettes. `prism` holds the values copied from Prism's style.css; everything else is derived.
# ---------------------------------------------------------------------------------------------

PALETTES = {
    "obsidian-dark": {
        "title": "Prism · Obsidian Dark",
        "base": "dark",
        "prism": {
            # Prism's neutral #0B0B0E/#0E0E11/#09090B/#141418 are nearly Orca's stock #0A0A0A, so the
            # surfaces lean into the navy of Prism's ambient light to read as a different theme.
            # Orca paints the wallpaper only behind terminals and chat, so the chrome takes the
            # wallpaper's mid-tone navy: sidebars and terminal then read as one surface.
            "background": "#0E1324", "content": "#10162A", "sidebar": "#0C1020",
            "card": "#151C33", "card-border": "#DAE4FF1F", "border": "#DAE4FF17",
            "secondary": "#1C2542", "muted": "#151C33", "foreground": "#F2F2F5",
            "secondary-foreground": "#C4C4CE", "muted-foreground": "#8A8A98",
            "primary": "#669DF6", "link": "#8AB4F8",
        },
        # Prism's "sonar" cyan, used for active indicators, cursor and focus glow.
        "glow": "#5CC6FC",
        "primary-foreground": "#0E1324",
        "chat-user-message": "#18203A",
        "git": {
            "added": "#4CC39A", "modified": "#E2B354", "deleted": "#F28B82", "renamed": "#8E84F5",
            "untracked": "#58C4F6", "copied": "#5BC4BE", "ignored": "#62667A",
        },
        "charts": ["#4285F4", "#9B72CB", "#EA4335", "#FBBC04", "#34A853"],
        "code": {
            "comment": "#6E7386", "keyword": "#B9A4FF", "operator": "#C4C4CE",
            "string": "#7FDDB6", "number": "#F6C76A", "constant": "#FF9EB1",
            "function": "#8AB4F8", "type": "#5CC6FC", "variable": "#E4E5EC",
            "property": "#A9C7FF", "tag": "#FF8A80", "attribute": "#F6C76A",
            "punctuation": "#9A9DAD", "heading": "#669DF6", "link": "#5CC6FC",
            "invalid": "#F28B82", "regexp": "#FF9EB1", "escape": "#5CC6FC",
        },
        "terminal": {
            "background": "#10162A", "foreground": "#E8E9EF",
            "cursor": "#5CC6FC", "cursorAccent": "#10162A",
            "selectionBackground": "#2A3D66", "selectionForeground": "#FFFFFF",
            "black": "#232B45", "red": "#F28B82", "green": "#81C995", "yellow": "#FDD663",
            "blue": "#8AB4F8", "magenta": "#C58AF9", "cyan": "#78D9EC", "white": "#C4C7D0",
            "brightBlack": "#6B7086", "brightRed": "#F6AEA9", "brightGreen": "#A8DAB5",
            "brightYellow": "#FDE293", "brightBlue": "#AECBFA", "brightMagenta": "#D7AEFB",
            "brightCyan": "#A1E4F2", "brightWhite": "#F8F9FA",
        },
    },
    "warm-charcoal": {
        "title": "Prism · Warm Charcoal",
        "base": "dark",
        "prism": {
            # Lifted a step from Prism's #141413 family to the wallpaper's warm mid-tone.
            "background": "#19150F", "content": "#1B1712", "sidebar": "#16130E",
            "card": "#221D17", "card-border": "#F5F0E61A", "border": "#F5F0E614",
            "secondary": "#2A241C", "muted": "#221D17", "foreground": "#F2EFE9",
            "secondary-foreground": "#CEC8BC", "muted-foreground": "#A39E93",
            "primary": "#D97757", "link": "#E59377",
        },
        "glow": "#E59377",
        "primary-foreground": "#19150F",
        "chat-user-message": "#262019",
        "git": {
            "added": "#A9C27F", "modified": "#E9B85C", "deleted": "#EC7F6F", "renamed": "#C9A0DC",
            "untracked": "#84BFB4", "copied": "#8FB7A0", "ignored": "#6E6A62",
        },
        "charts": ["#D97757", "#E9B85C", "#A9C27F", "#84BFB4", "#C9A0DC"],
        "code": {
            "comment": "#7C766C", "keyword": "#E59377", "operator": "#CEC8BC",
            "string": "#B8C98C", "number": "#E9B85C", "constant": "#D69AC4",
            "function": "#F0C38E", "type": "#84BFB4", "variable": "#EAE5DC",
            "property": "#E8B9A3", "tag": "#EC7F6F", "attribute": "#E9B85C",
            "punctuation": "#A39E93", "heading": "#D97757", "link": "#E59377",
            "invalid": "#EC7F6F", "regexp": "#D69AC4", "escape": "#84BFB4",
        },
        "terminal": {
            "background": "#1B1712", "foreground": "#ECE8E0",
            "cursor": "#E59377", "cursorAccent": "#1B1712",
            "selectionBackground": "#3A2A24", "selectionForeground": "#FFFFFF",
            "black": "#2E2820", "red": "#EC7F6F", "green": "#A9C27F", "yellow": "#E9B85C",
            "blue": "#8FA8D8", "magenta": "#D69AC4", "cyan": "#84BFB4", "white": "#CEC8BC",
            "brightBlack": "#6E6A62", "brightRed": "#F2A193", "brightGreen": "#C3D6A0",
            "brightYellow": "#F2CF8A", "brightBlue": "#B0C3E6", "brightMagenta": "#E4B8D6",
            "brightCyan": "#A8D4CB", "brightWhite": "#F7F4EE",
        },
    },
    "daylight-crystal": {
        "title": "Prism · Daylight Crystal",
        "base": "light",
        "prism": {
            "background": "#F4F7FB", "content": "#F4F7FB", "sidebar": "#E8EEF6",
            "card": "#FFFFFF", "card-border": "#0F172A26", "border": "#0F172A1C",
            "secondary": "#E9EFF8", "muted": "#ECF1F9", "foreground": "#0F172A",
            "secondary-foreground": "#334155", "muted-foreground": "#4B5B73",
            "primary": "#2563EB", "link": "#1D4ED8",
        },
        "glow": "#2563EB",
        "primary-foreground": "#FFFFFF",
        "chat-user-message": "#E6EDF8",
        "git": {
            "added": "#0F7B4F", "modified": "#9A5B00", "deleted": "#C5221F", "renamed": "#6D3FC7",
            "untracked": "#0369A1", "copied": "#0F766E", "ignored": "#64748B",
        },
        "charts": ["#2563EB", "#7C3AED", "#DC2626", "#D97706", "#059669"],
        "code": {
            "comment": "#64748B", "keyword": "#6D28D9", "operator": "#334155",
            "string": "#047857", "number": "#B45309", "constant": "#BE185D",
            "function": "#1D4ED8", "type": "#0369A1", "variable": "#1E293B",
            "property": "#1E40AF", "tag": "#B91C1C", "attribute": "#B45309",
            "punctuation": "#475569", "heading": "#2563EB", "link": "#0369A1",
            "invalid": "#B91C1C", "regexp": "#BE185D", "escape": "#0369A1",
        },
        "terminal": {
            "background": "#F4F7FB", "foreground": "#1E293B",
            "cursor": "#2563EB", "cursorAccent": "#FFFFFF",
            "selectionBackground": "#C9D9F7", "selectionForeground": "#0F172A",
            "black": "#0F172A", "red": "#C5221F", "green": "#137333", "yellow": "#8A5300",
            "blue": "#1A56DB", "magenta": "#8430CE", "cyan": "#0B6E7F", "white": "#5E6C82",
            "brightBlack": "#475569", "brightRed": "#CC2B21", "brightGreen": "#188038",
            "brightYellow": "#A15C00", "brightBlue": "#2563EB", "brightMagenta": "#9334E6",
            "brightCyan": "#0E7C8E", "brightWhite": "#7B879B",
        },
    },
    "warm-alabaster": {
        "title": "Prism · Warm Alabaster",
        "base": "light",
        "prism": {
            "background": "#F6F4EE", "content": "#F6F4EE", "sidebar": "#EBE6DC",
            "card": "#FFFFFF", "card-border": "#2A201428", "border": "#2A20141D",
            "secondary": "#EFECE3", "muted": "#F1EEE6", "foreground": "#1C1814",
            "secondary-foreground": "#3F3830", "muted-foreground": "#574F45",
            "primary": "#B8532F", "link": "#B54D28",
        },
        "glow": "#C25934",
        "primary-foreground": "#FFFFFF",
        "chat-user-message": "#EFECE2",
        "git": {
            "added": "#4F7A28", "modified": "#8F5E00", "deleted": "#B3261E", "renamed": "#8E3F86",
            "untracked": "#2A6F68", "copied": "#3D6F5A", "ignored": "#7A7064",
        },
        "charts": ["#C25934", "#B07A0A", "#5E8C30", "#33918A", "#A14E98"],
        "code": {
            "comment": "#7A7064", "keyword": "#A3401F", "operator": "#3F3830",
            "string": "#4F7A28", "number": "#9A6700", "constant": "#8E3F86",
            "function": "#2F5F9E", "type": "#2A7A72", "variable": "#2A241E",
            "property": "#7A4A1E", "tag": "#B3261E", "attribute": "#9A6700",
            "punctuation": "#574F45", "heading": "#C25934", "link": "#2F5F9E",
            "invalid": "#B3261E", "regexp": "#8E3F86", "escape": "#2A7A72",
        },
        "terminal": {
            "background": "#F6F4EE", "foreground": "#2A241E",
            "cursor": "#C25934", "cursorAccent": "#FFFFFF",
            "selectionBackground": "#EBD5C7", "selectionForeground": "#1C1814",
            "black": "#1C1814", "red": "#B3261E", "green": "#4A7325", "yellow": "#855A00",
            "blue": "#2F5F9E", "magenta": "#8E3F86", "cyan": "#1F6A64", "white": "#6F665A",
            "brightBlack": "#574F45", "brightRed": "#AE4A26", "brightGreen": "#4A761F",
            "brightYellow": "#906100", "brightBlue": "#3D6BAA", "brightMagenta": "#9C4A93",
            "brightCyan": "#29756E", "brightWhite": "#857A6C",
        },
    },
}

# Wallpaper strength per base: how strongly the image shows through --background.
BACKGROUND_OPACITY = {"dark": 1.0, "light": 1.0}


def app_tokens(p: dict) -> dict:
    s = p["prism"]
    bg, fg = s["background"], s["foreground"]
    dark = p["base"] == "dark"
    border = over(s["border"], bg)
    card_border = over(s["card-border"], s["card"])
    accent = mix(fg, bg, 0.095 if dark else 0.07)
    glow = p["glow"]
    return {
        "--background": bg,
        "--foreground": fg,
        "--editor-surface": s["content"],
        "--card": s["card"],
        "--card-foreground": fg,
        "--popover": s["card"] if not dark else mix(fg, s["card"], 0.03),
        "--popover-foreground": fg,
        "--primary": s["primary"],
        "--primary-foreground": p["primary-foreground"],
        "--secondary": s["secondary"],
        "--secondary-foreground": s["secondary-foreground"],
        "--muted": s["muted"],
        "--muted-foreground": s["muted-foreground"],
        "--accent": accent,
        "--accent-foreground": fg,
        "--border": border,
        "--floating-border": card_border,
        "--menu-separator": border,
        "--input": card_border,
        "--ring": s["primary"],
        "--chart-1": p["charts"][0],
        "--chart-2": p["charts"][1],
        "--chart-3": p["charts"][2],
        "--chart-4": p["charts"][3],
        "--chart-5": p["charts"][4],
        "--sidebar": s["sidebar"],
        "--sidebar-foreground": fg,
        "--sidebar-primary": s["primary"],
        "--sidebar-primary-foreground": p["primary-foreground"],
        "--sidebar-accent": mix(fg, s["sidebar"], 0.08 if dark else 0.06),
        "--sidebar-accent-foreground": fg,
        "--sidebar-border": border,
        "--sidebar-ring": s["primary"],
        "--worktree-sidebar": s["sidebar"],
        "--worktree-sidebar-foreground": fg,
        "--worktree-sidebar-accent": mix(fg, s["sidebar"], 0.07 if dark else 0.05),
        "--worktree-sidebar-accent-foreground": fg,
        "--worktree-sidebar-border": border,
        "--worktree-sidebar-ring": s["primary"],
        # Prism's selected row: a faint specular wash with a tinted edge.
        "--worktree-sidebar-active": "#FFFFFF14" if dark else "#FFFFFFC7",
        "--worktree-sidebar-active-border": mix(s["primary"], s["sidebar"], 0.38),
        "--host-badge": mix(s["primary"], s["card"], 0.16),
        "--host-badge-foreground": s["secondary-foreground"],
        "--tab-bar": s["sidebar"],
        "--tab-active": s["content"] if dark else s["card"],
        "--tab-active-foreground": fg,
        "--tab-active-indicator": glow,
        "--tab-inactive": s["sidebar"],
        "--tab-inactive-foreground": s["muted-foreground"],
        "--split-divider": border,
        "--split-divider-hover": mix(glow, bg, 0.6),
        "--chat-user-message": p["chat-user-message"],
        "--chat-muted-foreground": s["muted-foreground"],
        "--chat-inline-code": mix(fg, s["content"], 0.07),
        "--chat-inline-code-foreground": p["code"]["property"],
        "--chat-inline-code-border": mix(fg, s["content"], 0.12),
        "--chat-code-block": mix(fg, s["content"], 0.035) if dark else s["card"],
        "--chat-selection": s["primary"] + "47",
        "--chat-selection-foreground": fg,
        "--text-link": s["link"],
        "--editor-selection": s["primary"] + ("3D" if dark else "33"),
        "--diff-added": p["git"]["added"],
        "--diff-removed": p["git"]["deleted"],
        "--git-decoration-added": p["git"]["added"],
        "--git-decoration-modified": p["git"]["modified"],
        "--git-decoration-deleted": p["git"]["deleted"],
        "--git-decoration-renamed": p["git"]["renamed"],
        "--git-decoration-untracked": p["git"]["untracked"],
        "--git-decoration-copied": p["git"]["copied"],
        "--git-decoration-ignored": p["git"]["ignored"],
    }


def token_colors(p: dict) -> list:
    c = p["code"]

    def rule(scope, color, style=None):
        settings = {"foreground": color}
        if style is not None:
            settings["fontStyle"] = style
        return {"scope": scope, "settings": settings}

    return [
        rule(["comment", "punctuation.definition.comment"], c["comment"], "italic"),
        rule(["keyword", "storage", "storage.type", "storage.modifier"], c["keyword"]),
        rule(["keyword.operator", "keyword.operator.assignment"], c["operator"]),
        rule(["string", "string.quoted", "string.template"], c["string"]),
        rule(["string.regexp"], c["regexp"]),
        rule(["constant.character.escape"], c["escape"]),
        rule(["constant.numeric"], c["number"]),
        rule(["constant.language", "constant.other", "support.constant"], c["constant"]),
        rule(["entity.name.function", "support.function", "meta.function-call"], c["function"]),
        rule(["entity.name.type", "entity.name.class", "support.type", "support.class",
              "entity.other.inherited-class"], c["type"]),
        rule(["variable", "variable.other", "meta.definition.variable"], c["variable"]),
        rule(["variable.parameter"], c["variable"], "italic"),
        rule(["variable.language"], c["constant"], "italic"),
        rule(["variable.other.property", "variable.other.object.property", "support.variable.property",
              "meta.object-literal.key", "support.type.property-name"], c["property"]),
        rule(["entity.name.tag"], c["tag"]),
        rule(["entity.other.attribute-name"], c["attribute"], "italic"),
        rule(["punctuation", "meta.brace", "meta.delimiter"], c["punctuation"]),
        rule(["markup.heading", "entity.name.section"], c["heading"], "bold"),
        rule(["markup.bold"], c["variable"], "bold"),
        rule(["markup.italic"], c["variable"], "italic"),
        rule(["markup.underline.link", "markup.link"], c["link"], "underline"),
        rule(["markup.inline.raw", "markup.fenced_code"], c["property"]),
        rule(["markup.quote"], c["comment"], "italic"),
        rule(["markup.inserted"], p["git"]["added"]),
        rule(["markup.deleted"], p["git"]["deleted"]),
        rule(["markup.changed"], p["git"]["modified"]),
        rule(["invalid", "invalid.illegal"], c["invalid"], "underline"),
    ]


def app_theme(key: str, p: dict, live: bool) -> dict:
    background = {
        "path": f"images/{key}.webp",
        "opacity": BACKGROUND_OPACITY[p["base"]],
        "size": "cover",
        "position": "center",
    }
    if live:
        background = {**background, "videoPath": f"images/{key}.mp4"}
        background = {k: background[k] for k in ("path", "videoPath", "opacity", "size", "position")}
    return {
        "schemaVersion": 1,
        "base": p["base"],
        "tokens": app_tokens(p),
        "tokenColors": token_colors(p),
        "background": background,
    }


def terminal_theme(p: dict) -> dict:
    return {"schemaVersion": 1, "mode": p["base"], "terminal": p["terminal"]}


# ---------------------------------------------------------------------------------------------
# Contrast report: mirrors the checks Orca documents in docs/reference/plugin-themes.md.
# ---------------------------------------------------------------------------------------------


def report(key: str, p: dict) -> list[str]:
    t = app_tokens(p)
    problems: list[str] = []

    def need(label, a, b, minimum):
        value = contrast(a, b)
        if value < minimum:
            problems.append(f"{key}: {label} {value:.2f} < {minimum}")

    pairs = [
        ("--background", "--foreground"), ("--card", "--card-foreground"),
        ("--popover", "--popover-foreground"), ("--primary", "--primary-foreground"),
        ("--secondary", "--secondary-foreground"), ("--muted", "--muted-foreground"),
        ("--accent", "--accent-foreground"), ("--sidebar", "--sidebar-foreground"),
        ("--sidebar-primary", "--sidebar-primary-foreground"),
        ("--sidebar-accent", "--sidebar-accent-foreground"),
        ("--worktree-sidebar", "--worktree-sidebar-foreground"),
        ("--worktree-sidebar-accent", "--worktree-sidebar-accent-foreground"),
        ("--tab-active", "--tab-active-foreground"), ("--tab-inactive", "--tab-inactive-foreground"),
        ("--chat-user-message", "--foreground"), ("--background", "--chat-muted-foreground"),
        ("--chat-code-block", "--chat-muted-foreground"),
        ("--chat-inline-code", "--chat-inline-code-foreground"),
        ("--host-badge", "--host-badge-foreground"),
    ]
    for surface, text in pairs:
        need(f"{surface}/{text}", t[surface], t[text], 4.5)
    need("--text-link on editor", t["--text-link"], t["--editor-surface"], 4.5)
    need("--worktree-sidebar-active", over(t["--worktree-sidebar-active"], t["--worktree-sidebar"]),
         t["--worktree-sidebar-foreground"], 4.5)
    need("--editor-selection", over(t["--editor-selection"], t["--editor-surface"]), t["--foreground"], 4.5)
    need("--chat-selection", over(t["--chat-selection"], t["--background"]), t["--chat-selection-foreground"], 4.5)
    for name in ("added", "modified", "deleted", "renamed", "untracked", "copied", "ignored"):
        need(f"git {name}", t[f"--git-decoration-{name}"], t["--sidebar"], 3)
    for name, color in p["code"].items():
        need(f"code {name}", color, t["--editor-surface"], 3)
    term = p["terminal"]
    need("terminal fg", term["foreground"], term["background"], 7)
    need("terminal selection", term["selectionForeground"], term["selectionBackground"], 4.5)
    ansi_min = 4.5 if p["base"] == "light" else 3
    for name in ("red", "green", "yellow", "blue", "magenta", "cyan", "white", "brightRed",
                 "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan"):
        need(f"terminal {name}", term[name], term["background"], ansi_min)
    # brightBlack/brightWhite are the dim greys in a light palette; 3:1 keeps them legible.
    need("terminal brightBlack", term["brightBlack"], term["background"], 3)
    need("terminal brightWhite", term["brightWhite"], term["background"], 3)
    return problems


def main() -> int:
    problems = [line for key, p in PALETTES.items() for line in report(key, p)]
    for line in problems:
        print("contrast:", line)
    if "--check" in sys.argv:
        return 1 if problems else 0
    if problems:
        print("refusing to write themes with contrast problems")
        return 1
    for key, p in PALETTES.items():
        for live in (False, True):
            name = f"{key}-live" if live else key
            text = json.dumps(app_theme(key, p, live), indent=2) + "\n"
            assert len(text.encode()) <= 16 * 1024, f"{name} exceeds 16 KiB"
            (ROOT / "themes" / f"{name}.json").write_text(text)
        (ROOT / "terminal-themes" / f"{key}.json").write_text(
            json.dumps(terminal_theme(p), indent=2) + "\n"
        )
    print("wrote", len(PALETTES) * 2, "app themes and", len(PALETTES), "terminal themes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
