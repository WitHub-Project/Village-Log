"""リンクを送ったときに出る画像 public/brand/og.png（1200x630）を作る（UX-24。ADR 0036）。

    python3 scripts/assets/og.py [日本語フォント]

村の絵は src/ui/components/Scene.tsx の夜と同じ形と色。Pillow と日本語のフォント（既定は IPA ゴシック）を使う。
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FONT = sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/opentype/ipafont-gothic/ipagp.ttf"
W, H, S = 1200, 630, 2  # S: 縁をなめらかにするための倍率
FAR, MID, NEAR, LIT = "#232a4b", "#171c36", "#0a0b12", "#f0c46a"

im = Image.new("RGB", (W * S, H * S))
d = ImageDraw.Draw(im)
top, bottom = (12, 16, 36), (42, 49, 87)
for y in range(H * S):
    t = y / (H * S)
    d.line([(0, y), (W * S, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))


def poly(points, color):
    d.polygon([(x * S, y * S) for x, y in points], fill=color)


def disc(x, y, r, color):
    d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], fill=color)


def hill(points, color):
    """なめらかな丘（Catmull-Rom でつなぐ）。"""
    out = []
    p = [points[0], *points, points[-1]]
    for i in range(1, len(p) - 2):
        for k in range(40):
            t = k / 40
            q = [
                0.5
                * (
                    2 * p[i][a]
                    + (p[i + 1][a] - p[i - 1][a]) * t
                    + (2 * p[i - 1][a] - 5 * p[i][a] + 4 * p[i + 1][a] - p[i + 2][a]) * t * t
                    + (3 * p[i][a] - p[i - 1][a] - 3 * p[i + 1][a] + p[i + 2][a]) * t**3
                )
                for a in (0, 1)
            ]
            out.append(q)
    poly([*out, points[-1], (W, H), (0, H)], color)


for x, y, r in [(70, 60, 2), (330, 50, 2), (520, 90, 3), (640, 40, 2), (760, 150, 3), (1130, 60, 3), (700, 260, 2), (1150, 300, 2)]:
    disc(x, y, r, "#efe8da")
disc(985, 165, 100, "#f0d595")
for x, y, r in [(952, 146, 17), (1011, 195, 24), (1007, 128, 9)]:
    disc(x, y, r, "#dcbc78")

hill([(0, 480), (200, 430), (430, 445), (680, 395), (930, 390), (1200, 440)], FAR)
poly([(820, 440), (850, 370), (880, 440)], NEAR)
poly([(828, 440), (872, 440), (872, 580), (828, 580)], MID)
poly([(842, 462), (858, 462), (858, 490), (842, 490)], LIT)
for x, y, w, h, left, right in [(90, 505, 88, 70, False, True), (240, 490, 72, 90, True, False), (520, 505, 90, 70, True, True), (930, 498, 104, 80, True, True), (1080, 512, 80, 66, True, False)]:
    poly([(x - 12, y), (x + w / 2, y - h * 0.62), (x + w + 12, y)], NEAR)
    poly([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], MID)
    for i, on in enumerate((left, right)):
        a, b = x + w * (0.18 + 0.4 * i), y + h * 0.28
        poly([(a, b), (a + w * 0.2, b), (a + w * 0.2, b + h * 0.32), (a, b + h * 0.32)], LIT if on else NEAR)
hill([(0, 570), (220, 556), (450, 572), (700, 556), (950, 560), (1200, 574)], NEAR)
for x, y, w, h in [(-20, 600, 80, 150), (30, 606, 66, 110), (420, 590, 54, 96), (720, 590, 50, 84), (1140, 606, 84, 160)]:
    poly([(x, y), (x + w / 2, y - h), (x + w, y)], NEAR)

im = im.resize((W, H), Image.LANCZOS)
logo = Image.open(ROOT / "public/brand/logo-header.webp").convert("RGBA")
im.paste(logo, (72, 72), logo)
d = ImageDraw.Draw(im)
big, small = ImageFont.truetype(FONT, 58), ImageFont.truetype(FONT, 36)
d.text((76, 226), "一人でも、集まっても。", font=big, fill="#f6efe0", stroke_width=1, stroke_fill="#f6efe0")
d.text((78, 316), "人狼ゲームの無料アプリ", font=small, fill="#e2c27c", stroke_width=1, stroke_fill="#e2c27c")
im.quantize(256, dither=Image.Dither.FLOYDSTEINBERG).save(ROOT / "public/brand/og.png", optimize=True)
