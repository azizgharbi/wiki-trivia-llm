#!/usr/bin/env python3
"""Regenerate the app icon PNGs in mobile/assets/ (no Python packages needed).

The icon is a ring of the seven category accent colors around a question mark, on the app's
navy background. It is drawn as SVG and rendered to PNG with headless Google Chrome:

    python3 mobile/scripts/make_icons.py [--chrome /path/to/chrome]

Then run `npx expo prebuild --platform android` so the launcher icons are regenerated.
"""

import argparse
import math
import subprocess
import tempfile
from pathlib import Path

ASSETS = Path(__file__).resolve().parent.parent / "assets"
DEFAULT_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

# Category accents (src/theme.ts) in hue order, clockwise from the top:
# History, Films, Arts, Music, Geometry, Technology, Sports.
RING_COLORS = ["#FBBF24", "#FB923C", "#F472B6", "#C084FC", "#38BDF8", "#2DD4BF", "#4ADE80"]
C = 512.0  # Center of the 1024x1024 design canvas.


def polar(r: float, deg: float):
    a = math.radians(deg)
    return C + r * math.cos(a), C + r * math.sin(a)


def ring(colors, r=262.0, width=58.0, gap_deg=6.0) -> str:
    step = 360.0 / len(colors)
    cap_deg = math.degrees((width / 2) / r)  # Round caps extend each arc by width / 2.
    parts = []
    for i, color in enumerate(colors):
        start = -90 + i * step + gap_deg / 2 + cap_deg
        end = -90 + (i + 1) * step - gap_deg / 2 - cap_deg
        (x1, y1), (x2, y2) = polar(r, start), polar(r, end)
        parts.append(
            f'<path d="M {x1:.2f} {y1:.2f} A {r} {r} 0 0 1 {x2:.2f} {y2:.2f}" fill="none" '
            f'stroke="{color}" stroke-width="{width}" stroke-linecap="round"/>'
        )
    return "\n".join(parts)


def question_mark(color: str, stroke=62.0, hook_r=78.0, dy=-23.0) -> str:
    cy = 452 + dy
    sx, sy = C + hook_r * math.cos(math.radians(200)), cy + hook_r * math.sin(math.radians(200))
    ex, ey = C + hook_r * math.cos(math.radians(50)), cy + hook_r * math.sin(math.radians(50))
    # Continue the hook's end tangent down to the stem line x = C, so the join is smooth.
    tx, ty = -math.sin(math.radians(50)), math.cos(math.radians(50))
    ctrl_y = ey + ((ex - C) / -tx) * ty
    return (
        f'<path d="M {sx:.2f} {sy:.2f} A {hook_r} {hook_r} 0 1 1 {ex:.2f} {ey:.2f} '
        f'Q {C} {ctrl_y:.2f} {C} {592 + dy}" fill="none" stroke="{color}" '
        f'stroke-width="{stroke}" stroke-linecap="round" stroke-linejoin="round"/>\n'
        f'<circle cx="{C}" cy="{690 + dy}" r="{stroke * 0.62:.1f}" fill="{color}"/>'
    )


def glyph(colors=RING_COLORS, mark="#FFFFFF", scale=1.0) -> str:
    body = ring(colors) + "\n" + question_mark(mark)
    if scale == 1.0:
        return body
    return f'<g transform="translate({C} {C}) scale({scale}) translate({-C} {-C})">{body}</g>'


NAVY_GLOW = (
    '<defs><radialGradient id="g" cx="50%" cy="42%" r="70%">'
    '<stop offset="0" stop-color="#1B2647"/><stop offset="1" stop-color="#0B1020"/>'
    '</radialGradient></defs><rect width="1024" height="1024" fill="url(#g)"/>'
)


def svg(body: str, size: int, background: str = "") -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" '
        f'viewBox="0 0 1024 1024">{background}\n{body}\n</svg>\n'
    )


ICONS = {
    # Full-bleed square icon (legacy launchers, store listings).
    "icon.png": (1024, glyph(scale=1.22), NAVY_GLOW),
    # Adaptive icon foreground: transparent, kept inside the 66dp safe zone (radius ~313px).
    "adaptive-icon.png": (1024, glyph(), ""),
    # Android 13+ themed icon: only the alpha channel is used.
    "monochrome-icon.png": (1024, glyph(["#FFFFFF"] * len(RING_COLORS)), ""),
    # Splash screen image, on the navy splash background from app.json.
    "splash-icon.png": (1024, glyph(scale=1.2), ""),
    # Small mark for the home screen header (28dp).
    "brand-mark.png": (144, glyph(scale=1.22), NAVY_GLOW),
}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--chrome", default=DEFAULT_CHROME, help="Chrome/Chromium binary")
    args = parser.parse_args()

    with tempfile.TemporaryDirectory() as tmp:
        for name, (size, body, background) in ICONS.items():
            src = Path(tmp) / f"{name}.svg"
            src.write_text(svg(body, size, background))
            subprocess.run(
                [
                    args.chrome,
                    "--headless=new",
                    "--disable-gpu",
                    "--hide-scrollbars",
                    "--no-first-run",
                    f"--user-data-dir={tmp}/chrome-profile",
                    "--default-background-color=00000000",
                    f"--window-size={size},{size}",
                    f"--screenshot={ASSETS / name}",
                    src.as_uri(),
                ],
                check=True,
                capture_output=True,
            )
            print(f"wrote {ASSETS / name} ({size}x{size})")


if __name__ == "__main__":
    main()
