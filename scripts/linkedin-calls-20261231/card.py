# FRA opportunity image card, for listings whose official page has no share image.
# Rule of thumb (Gerhard, 31 Dec 2026): use an FRA-made card with FRA branding, the call's name and deadline,
# never an outlet's or unrelated image. Same design as fra-weekly/images31v2/make_cards_v2.py.
# Fonts: Fraunces and JetBrains Mono from npm @fontsource (woff2 -> ttf in /home/user/fonts), Inter from the system.
# Rule update (Gerhard, 31 Dec 2026): share image first; else FRA card with the organiser's logo (taken from the
# organiser's own site); else a plain FRA card.
# Usage: python3 make_opportunity_card.py out.jpg "EYEBROW" "Head " "italic" "line 1" "line 2" "SOURCE" "EDGE TEXT" [logo.png]
import sys, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
HERE = os.path.dirname(os.path.abspath(__file__))
FD = os.environ.get('FRA_FONTS', HERE + '/fonts/'); INTER = os.environ.get('FRA_INTER', FD)
def F(name, size): return ImageFont.truetype(name, size)
SERIF = lambda s: F(FD+'fraunces-900-normal.ttf', s)
SERIF_I = lambda s: F(FD+'fraunces-800-italic.ttf', s)
WORD = lambda s: F(FD+'fraunces-700-normal.ttf', s)
MONO = lambda s: F(FD+'jetbrains-mono-700-normal.ttf', s)
MONO_M = lambda s: F(FD+'jetbrains-mono-500-normal.ttf', s)
SANS = lambda s: F(INTER+('Inter-Medium.otf' if os.path.exists(INTER+'Inter-Medium.otf') else 'inter-500-normal.ttf'), s)
W, H = 1200, 630
CREAM, INK, BODY, MUTED = (247, 242, 232), (27, 20, 12), (58, 50, 42), (140, 128, 112)
AMBER, RUST, STRIP, HOLE = (221, 143, 44), (196, 104, 63), (31, 24, 20), (247, 242, 232)
SW = 62

def gradient_text(base, xy, text, font):
    l, t, r, b = [int(v) for v in ImageDraw.Draw(base).textbbox(xy, text, font=font)]
    mask = Image.new('L', base.size, 0); ImageDraw.Draw(mask).text(xy, text, font=font, fill=255)
    grad = Image.new('RGB', base.size); gd = ImageDraw.Draw(grad)
    for x in range(l, r + 1):
        k = (x - l) / max(1, r - l)
        gd.line([(x, t), (x, b)], fill=tuple(int(RUST[i] + (AMBER[i] - RUST[i]) * k) for i in range(3)))
    base.paste(grad, (0, 0), mask)

def film_strip(im, x0, edge, txt):
    d = ImageDraw.Draw(im)
    d.rectangle([x0, 0, x0 + SW, H], fill=STRIP)
    hw, hh, gap = 22, 30, 52
    for y in range(18, H, gap):
        hx = x0 + (SW - hw) // 2
        d.rounded_rectangle([hx, y, hx + hw, y + hh], radius=5, fill=HOLE)
    f = MONO_M(15); tw = int(d.textlength(txt, font=f)) + 8
    layer = Image.new('RGBA', (tw, 22), (0, 0, 0, 0))
    ImageDraw.Draw(layer).text((4, 2), txt, font=f, fill=AMBER + (210,))
    layer = layer.rotate(90 if edge == 'L' else -90, expand=True)
    im.paste(layer, (x0 + SW + 8 if edge == 'L' else x0 - 30, (H - layer.size[1]) // 2), layer)

def grain(im):
    random.seed(7)
    n = Image.effect_noise((W, H), 18).convert('L')
    tint = Image.merge('RGB', (n, n, n))
    return Image.blend(im, Image.composite(im, tint, Image.new('L', (W, H), 236)), 0.25)

def logo_badge(path, box_w, box_h):
    # Organiser logo on a rounded badge. Light panel for dark or transparent-background logos, dark panel for light logos.
    src = Image.open(path).convert('RGBA')
    a = src.getchannel('A')
    has_alpha = a.getextrema()[0] < 250
    rgb = src.convert('RGB'); px = rgb.load(); ap = a.load()
    w, h = src.size; lum = []; 
    step = max(1, (w * h) // 40000)
    for i in range(0, w * h, step):
        x, y = i % w, i // w
        if ap[x, y] > 128:
            r, g, b = px[x, y]; lum.append(0.299 * r + 0.587 * g + 0.114 * b)
    corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
    corner_light = sum(sum(c) / 3 for c in corners) / 4 > 200
    mean = sum(lum) / max(1, len(lum))
    if has_alpha: light = mean < 150
    else: light = corner_light
    PANEL = (255, 255, 255) if light else (16, 12, 9)
    print(f'logo {path}: {w}x{h} alpha={has_alpha} mean_lum={mean:.0f} corner_light={corner_light} panel={"light" if light else "dark"}')
    base = Image.new('RGBA', src.size, PANEL + (255,))
    lg = Image.alpha_composite(base, src).convert('RGB')
    if not light and not has_alpha:
        p2 = lg.load()
        for y in range(h):
            for x in range(w):
                if max(p2[x, y]) < 70: p2[x, y] = PANEL
    pad = 30
    lg.thumbnail((box_w - 2 * pad, box_h - 2 * pad), Image.LANCZOS)
    badge = Image.new('RGB', (box_w, box_h), PANEL)
    badge.paste(lg, ((box_w - lg.size[0]) // 2, (box_h - lg.size[1]) // 2))
    mask = Image.new('L', (box_w, box_h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, box_w - 1, box_h - 1], radius=18, fill=255)
    return badge, mask

def card(path, eyebrow, head, head_i, lines, source, edge_txt, big=150, logo=None):
    im = grain(Image.new('RGB', (W, H), CREAM))
    glow = Image.new('RGB', (W, H), (245, 226, 196)); m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(m).ellipse([700, -380, 1500, 300], fill=150); m = m.filter(ImageFilter.GaussianBlur(120))
    im = Image.composite(glow, im, m)
    film_strip(im, 0, 'L', edge_txt); film_strip(im, W - SW, 'R', edge_txt)
    d = ImageDraw.Draw(im); X = 120
    d.ellipse([X, 74, X + 12, 86], fill=AMBER)
    d.text((X + 24, 68), eyebrow.upper(), font=MONO(22), fill=RUST)
    maxw = W - SW - 70 - (X - 4)
    if logo:
        bw, bh = 330, 276
        bx, by = W - SW - 58 - bw, 58
        badge, mask = logo_badge(logo, bw, bh)
        im.paste(badge, (bx, by), mask)
        d = ImageDraw.Draw(im)
        maxw = bx - 40 - (X - 4)
        big = 130
    while True:
        fr, fi = SERIF(big), SERIF_I(big)
        if d.textlength(head, font=fr) + d.textlength(head_i, font=fi) + 0.08 * big <= maxw or big <= 60: break
        big -= 4
    y = 118 + (150 - big) // 2 + (18 if logo else 0)
    d.text((X - 4, y), head, font=fr, fill=INK)
    gradient_text(im, (X - 4 + d.textlength(head, font=fr), y), head_i, fi)
    d = ImageDraw.Draw(im)
    ry = 118 + 150 + 46
    d.line([(X, ry), (X + 120, ry)], fill=AMBER, width=4)
    ty = ry + 26
    for ln in lines:
        if d.textlength(ln, font=SANS(34)) > W - SW - 60 - X: print('WARN overflow:', ln)
        d.text((X, ty), ln, font=SANS(34), fill=BODY); ty += 48
    fy = H - 84
    d.text((X, fy), 'Film Resource Africa', font=WORD(30), fill=INK)
    stamp = 'CHECKED AT SOURCE  ·  ' + source.upper()
    sf = MONO(17); sw = d.textlength(stamp, font=sf)
    sx1 = W - SW - 58; sx0 = sx1 - sw - 62
    d.rounded_rectangle([sx0, fy - 6, sx1, fy + 38], radius=22, outline=RUST, width=2)
    cx, cy = sx0 + 24, fy + 16
    d.ellipse([cx - 11, cy - 11, cx + 11, cy + 11], fill=RUST)
    d.line([(cx - 5, cy), (cx - 1, cy + 5), (cx + 6, cy - 5)], fill=CREAM, width=3)
    d.text((sx0 + 46, fy + 6), stamp, font=sf, fill=RUST)
    im.convert('RGB').save(path, 'JPEG', quality=86, optimize=True, progressive=True)

if __name__ == '__main__':
    a = sys.argv[1:]
    card(a[0], a[1], a[2], a[3], [a[4], a[5]], a[6], a[7], logo=a[8] if len(a) > 8 else None)
