#!/usr/bin/env python3
"""Regenerate the Google Play store graphics in docs/play-store/ (no Python packages needed).

    python3 mobile/scripts/make_store_assets.py SCREENSHOT_DIR [--chrome /path/to/chrome]

SCREENSHOT_DIR holds full-size phone screenshots (1080x2424 from the emulator) named home.png,
question.png, hints.png, answer.png and results.png. The script writes:
  icon-512.png           the app icon at the size Play asks for (512x512)
  feature-graphic.png    the banner at the top of the store page (1024x500)
  screenshot-1..5.png    phone screenshots under a caption, 1080x1920 (9:16, within Play's
                         rule that the long side is at most twice the short side)
Like make_icons.py, everything is drawn as HTML and rendered with headless Google Chrome.
"""

import argparse
import base64
import subprocess
import tempfile
from pathlib import Path

from make_icons import DEFAULT_CHROME, NAVY_GLOW, glyph, svg

ROOT = Path(__file__).resolve().parents[2]
MOBILE = ROOT / "mobile"
OUT = ROOT / "docs" / "play-store"
FONT = MOBILE / "assets" / "fonts" / "Fraunces-SemiBold.ttf"
ICON = MOBILE / "assets" / "icon.png"

# The twelve topic accents (src/theme.ts), in the home screen's order.
TOPIC_COLORS = [
    "#FBBF24", "#A3E635", "#38BDF8", "#2DD4BF", "#4ADE80", "#F472B6",
    "#E879F9", "#C084FC", "#FB923C", "#60A5FA", "#FB7185", "#FDE047",
]

SCREENSHOTS = [
    ("home", "Trivia from 18,251 real Wikipedia facts"),
    ("question", "12 topics, and a timer if you like the pressure"),
    ("hints", "Stuck? Take a clue or a 50:50"),
    ("answer", "Learn the story behind every answer"),
    ("results", "Rounds of 10. Can you get them all?"),
]

NAVY = "#0B1020"
TEXT = "#F3F5FA"
TEXT_2 = "#A6B0C6"


def data_uri(path: Path, mime: str) -> str:
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode()}"


def page(width: int, height: int, body: str, extra_css: str = "") -> str:
    font = data_uri(FONT, "font/ttf")
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face {{ font-family: 'Fraunces'; src: url('{font}') format('truetype'); }}
html, body {{ margin: 0; width: {width}px; height: {height}px; overflow: hidden; }}
body {{ background: radial-gradient(ellipse at 50% 30%, #1B2647 0%, {NAVY} 70%); color: {TEXT};
        font-family: -apple-system, 'Helvetica Neue', Roboto, Arial, sans-serif; }}
{extra_css}
</style></head><body>{body}</body></html>"""


def feature_graphic() -> str:
    dots = "".join(f'<span class="dot" style="background:{c}"></span>' for c in TOPIC_COLORS)
    mark = svg(glyph(scale=1.22), 236, NAVY_GLOW)
    return page(1024, 500, f"""
<div class="wrap">
  <div class="mark">{mark}</div>
  <div>
    <h1>wikitrivia</h1>
    <p>Offline trivia from real Wikipedia facts,<br>with an AI that runs on your phone</p>
    <div class="dots">{dots}</div>
  </div>
</div>""", """
.wrap { display: flex; align-items: center; gap: 56px; height: 100%; padding: 0 72px; box-sizing: border-box; }
.mark svg { display: block; border-radius: 52px; box-shadow: 0 18px 50px rgba(0,0,0,0.45); }
h1 { font-family: 'Fraunces'; font-weight: normal; font-size: 104px; line-height: 1; margin: 0; letter-spacing: -1px; }
p { font-size: 29px; line-height: 1.35; color: #A6B0C6; margin: 18px 0 0; }
.dots { display: flex; gap: 10px; margin-top: 28px; }
.dot { width: 22px; height: 22px; border-radius: 50%; display: block; }
""")


def framed_screenshot(image: Path, caption: str) -> str:
    shot = data_uri(image, "image/png")
    return page(1080, 1920, f"""
<h1>{caption}</h1>
<img src="{shot}">""", f"""
h1 {{ font-family: 'Fraunces'; font-weight: normal; font-size: 66px; line-height: 1.18; text-align: center; text-wrap: balance;
      margin: 0 auto; padding: 120px 90px 0; max-width: 900px; height: 300px; box-sizing: content-box; }}
img {{ display: block; margin: 0 auto; height: 1380px; border-radius: 46px; border: 3px solid #26314F;
       box-shadow: 0 28px 80px rgba(0,0,0,0.55); }}
""")


def icon() -> str:
    return page(512, 512, f'<img src="{data_uri(ICON, "image/png")}" width="512" height="512">',
                "body { background: none; } img { display: block; }")


def render(chrome: str, html: str, size: tuple, out: Path, tmp: Path) -> None:
    src = tmp / f"{out.stem}.html"
    src.write_text(html, encoding="utf-8")
    subprocess.run(
        [
            chrome,
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--force-device-scale-factor=1",
            f"--user-data-dir={tmp}/chrome-profile",
            f"--window-size={size[0]},{size[1]}",
            f"--screenshot={out}",
            src.as_uri(),
        ],
        check=True,
        capture_output=True,
    )
    print(f"wrote {out.relative_to(ROOT)} ({size[0]}x{size[1]})")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("screenshots", type=Path, help="folder with home.png, question.png, ...")
    parser.add_argument("--chrome", default=DEFAULT_CHROME, help="Chrome/Chromium binary")
    args = parser.parse_args()

    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        render(args.chrome, icon(), (512, 512), OUT / "icon-512.png", tmp)
        render(args.chrome, feature_graphic(), (1024, 500), OUT / "feature-graphic.png", tmp)
        for i, (name, caption) in enumerate(SCREENSHOTS, start=1):
            render(args.chrome, framed_screenshot(args.screenshots / f"{name}.png", caption),
                   (1080, 1920), OUT / f"screenshot-{i}.png", tmp)


if __name__ == "__main__":
    main()
