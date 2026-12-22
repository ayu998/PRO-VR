"""Generate the Android launcher icons for Pro VR.

    python tools/android/make_android_icons.py

Writes:
    android/res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher[_round].png  (legacy icons)
    android/res/drawable-nodpi/ic_launcher_foreground.png                       (adaptive foreground)
    android/build/icon_preview.png                                              (preview, not shipped)
"""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(os.path.dirname(HERE))
RES = os.path.join(PROJ, "android", "res")
SRC = os.path.join(PROJ, "electron", "icon.png")

LEGACY = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}


def legacy_icons():
    img = Image.open(SRC).convert("RGBA")
    for dpi, px in LEGACY.items():
        d = os.path.join(RES, "mipmap-" + dpi)
        os.makedirs(d, exist_ok=True)
        ic = img.resize((px, px), Image.LANCZOS)
        ic.save(os.path.join(d, "ic_launcher.png"), "PNG")
        ic.save(os.path.join(d, "ic_launcher_round.png"), "PNG")


def adaptive_foreground():
    # Draw at 3x the 432 px adaptive canvas, then downscale for crisp edges.
    S = 1296
    u = S / 432.0
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    font = None
    for fp in (r"C:\Windows\Fonts\seguisb.ttf", r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf"):
        if os.path.exists(fp):
            try:
                font = ImageFont.truetype(fp, int(150 * u))
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default()

    text = "PV"
    tb = d.textbbox((0, 0), text, font=font)
    tw = tb[2] - tb[0]
    tx = (S - tw) // 2 - tb[0]
    ty = int(132 * u) - tb[1]
    d.text((tx, ty + int(5 * u)), text, font=font, fill=(0, 0, 0, 110))
    d.text((tx, ty), text, font=font, fill=(255, 255, 255, 255))

    # Brave-orange bar + cyan dot, matching the desktop / web icon.
    d.rounded_rectangle(
        [int(134 * u), int(284 * u), int(272 * u), int(300 * u)],
        radius=int(8 * u),
        fill=(251, 84, 43, 255),
    )
    cx, cy, r = int(292 * u), int(292 * u), int(14 * u)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(94, 224, 255, 255))

    out = img.resize((432, 432), Image.LANCZOS)
    d_dir = os.path.join(RES, "drawable-nodpi")
    os.makedirs(d_dir, exist_ok=True)
    out.save(os.path.join(d_dir, "ic_launcher_foreground.png"), "PNG")

    # Circle-masked preview with the adaptive background colour (not shipped).
    prev = Image.new("RGBA", (432, 432), (13, 25, 45, 255))
    prev = Image.alpha_composite(prev, out)
    mask = Image.new("L", (432, 432), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, 431, 431], fill=255)
    circle = Image.new("RGBA", (432, 432), (0, 0, 0, 0))
    circle.paste(prev, (0, 0), mask)
    prev_dir = os.path.join(HERE, "preview")
    os.makedirs(prev_dir, exist_ok=True)
    circle.save(os.path.join(prev_dir, "icon_preview.png"), "PNG")


if __name__ == "__main__":
    legacy_icons()
    adaptive_foreground()
    print("Android icons written to", RES)
