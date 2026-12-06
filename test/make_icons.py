from PIL import Image, ImageDraw, ImageFilter
import os, math

ROOT = r"D:\work\02\app\res"
S = 1024
SS = 4  # supersample

def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(len(a)))

def gradient(size, top, bottom):
    img = Image.new("RGB", (1, size), top)
    d = ImageDraw.Draw(img)
    for y in range(size):
        d.point((0, y), lerp(top, bottom, y / max(1, size - 1)))
    return img.resize((size, size), Image.BILINEAR)

def rounded_mask(size, radius):
    m = Image.new("L", (size * SS, size * SS), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size * SS - 1, size * SS - 1], radius=radius * SS, fill=255)
    return m.resize((size, size), Image.LANCZOS)

def circle_mask(size):
    m = Image.new("L", (size * SS, size * SS), 0)
    d = ImageDraw.Draw(m)
    d.ellipse([0, 0, size * SS - 1, size * SS - 1], fill=255)
    return m.resize((size, size), Image.LANCZOS)

def make(round_icon=False):
    # background gradient
    bg = gradient(S, (26, 33, 48), (10, 12, 18)).convert("RGBA")

    # soft amber glow behind the play mark
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([S * 0.16, S * 0.16, S * 0.84, S * 0.84], fill=(255, 190, 80, 52))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.06))
    bg = Image.alpha_composite(bg, glow)

    # thin frame ring
    ring = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    rd = ImageDraw.Draw(ring)
    rd.ellipse([S * 0.15, S * 0.15, S * 0.85, S * 0.85], outline=(255, 200, 87, 46),
               width=max(2, int(S * 0.012)))
    bg = Image.alpha_composite(bg, ring)

    # play triangle with rounded joins
    tri = Image.new("RGBA", (S * SS, S * SS), (0, 0, 0, 0))
    td = ImageDraw.Draw(tri)
    cx, cy = S * 0.52 * SS, S * 0.50 * SS
    r = S * 0.205 * SS
    pts = []
    for ang in (-90, 30, 150):
        a = math.radians(ang)
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    # draw multiple offset triangles to round the corners
    for off in range(0, int(S * 0.035 * SS), max(1, SS)):
        td.polygon(pts, fill=(255, 207, 104, 255))
        pts = [(cx + (x - cx) * 0.985, cy + (y - cy) * 0.985) for x, y in pts]
    tri = tri.resize((S, S), Image.LANCZOS)
    # amber gradient overlay clipped to triangle
    grad = gradient(S, (255, 226, 145), (236, 158, 48)).convert("RGBA")
    mask = tri.split()[3]
    grad.putalpha(mask)
    bg = Image.alpha_composite(bg, grad)

    # small sparkle dot
    sp = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sp)
    sd.ellipse([S * 0.735, S * 0.245, S * 0.775, S * 0.285], fill=(255, 255, 255, 220))
    bg = Image.alpha_composite(bg, sp)

    mask = circle_mask(S) if round_icon else rounded_mask(S, int(S * 0.225))
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(bg, (0, 0), mask)
    return out

base = make(False)
round_base = make(True)

sizes = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
for name, px in sizes.items():
    d = os.path.join(ROOT, "mipmap-" + name)
    os.makedirs(d, exist_ok=True)
    base.resize((px, px), Image.LANCZOS).save(os.path.join(d, "ic_launcher.png"))
    round_base.resize((px, px), Image.LANCZOS).save(os.path.join(d, "ic_launcher_round.png"))
    print("wrote", d, px)

# preview
os.makedirs(r"D:\work\02\test", exist_ok=True)
base.resize((256, 256), Image.LANCZOS).save(r"D:\work\02\test\icon_preview.png")
print("done")
