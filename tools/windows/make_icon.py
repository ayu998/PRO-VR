"""Generate the Pro VR app icon (electron/icon.ico + electron/icon.png).

Run from the project root:  python tools/windows/make_icon.py
"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_ICO = os.path.join(ROOT, "electron", "icon.ico")
OUT_PNG = os.path.join(ROOT, "electron", "icon.png")

S = 512  # draw large, then downscale for crisp small sizes
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# rounded-square dark gradient background
bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
px = bg.load()
for y in range(S):
    t = y / (S - 1)
    r = int(19 + (6 - 19) * t)
    g = int(36 + (10 - 36) * t)
    b = int(64 + (22 - 64) * t)
    for x in range(S):
        px[x, y] = (r, g, b, 255)
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=112, fill=255)
img = Image.composite(bg, Image.new("RGBA", (S, S), (0, 0, 0, 0)), mask)
d = ImageDraw.Draw(img)

# soft orange glow bottom-left + cyan glow top-right (subtle)
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse([-160, 240, 320, 720], fill=(251, 84, 43, 120))
gd.ellipse([240, -180, 700, 260], fill=(94, 224, 255, 95))
glow = glow.filter(ImageFilter.GaussianBlur(70))
glow.putalpha(Image.composite(glow.split()[3], Image.new("L", (S, S), 0), mask))
img = Image.alpha_composite(img, glow)

# inner border ring
d = ImageDraw.Draw(img)
d.rounded_rectangle([10, 10, S - 11, S - 11], radius=104, outline=(120, 165, 235, 120), width=6)

# bold "SK" text
font = None
for fp in (r"C:\Windows\Fonts\seguisb.ttf", r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf"):
    if os.path.exists(fp):
        try:
            font = ImageFont.truetype(fp, 232)
            break
        except Exception:
            pass
if font is None:
    font = ImageFont.load_default()

text = "PV"
tb = d.textbbox((0, 0), text, font=font)
tw, th = tb[2] - tb[0], tb[3] - tb[1]
tx = (S - tw) // 2 - tb[0]
ty = 108 - tb[1]
# shadow
d.text((tx + 0, ty + 10), text, font=font, fill=(0, 0, 0, 110))
d.text((tx, ty), text, font=font, fill=(255, 255, 255, 255))

# brave-orange bar + cyan dot underneath
d.rounded_rectangle([116, 384, 340, 410], radius=13, fill=(251, 84, 43, 255))
d.ellipse([360, 380, 410, 430], fill=(94, 224, 255, 255))

# save 256 png + multi-size ico
small = img.resize((256, 256), Image.LANCZOS)
small.save(OUT_PNG, "PNG")
img.save(OUT_ICO, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("wrote", OUT_ICO, os.path.getsize(OUT_ICO), "bytes;", OUT_PNG, os.path.getsize(OUT_PNG), "bytes")
