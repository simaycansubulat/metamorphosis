"""
bake_park.py - the game's board: only the Ilm park (palace, river, trees, the ruin), at 1:500.

The board lies along the park: the Stadtschloss at the left end, the Kuenstliche Ruine at the
right end, the Ilm between them. North = left (-x), east = away from the players (-z).
1 world unit = 500 m. Everything outside the park (plus the palace) fades to dark.

Reads  tools/site-src/{osm.json, palace.json, dem.json, aerial.jpg, hillshade.png}
Writes js/site/site-data.js, js/site/site-surface.js
(The A1 print plate, north up at 1:1000, is made by bake_site.py.)

Run:   python tools/bake_park.py
"""
import json, math, os, io, base64
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(HERE, 'site-src')

LAT0, LON0 = 50.9783, 11.3326                      # the frame of the source data (bake_site.py)
KY = 111200.0
KX = 111320.0 * math.cos(math.radians(LAT0))
RUIN = (50.9759, 11.3329)
PALACE_REL = 1535311
A = 0.12 + 8 * (1 - 0.12) / 5                      # renderer.js BOARD_ASPECT
S = 500.0                                          # metres per world unit (1:500)
XC, ZC = 40.0, 5.0                                 # board centre in the source frame (metres east, south)
EX = 3.0                                           # terrain exaggeration: the park's ups and downs must read
SRC_HX, SRC_HZ = A / 2 * 1000, 500.0               # extent of aerial/hillshade/DEM sources (source metres)


def m_src(lat, lon):
    return ((lon - LON0) * KX, -(lat - LAT0) * KY)


def rot(xo, zo):          # source metres -> board metres (north left, east far)
    return (zo - ZC, -(xo - XC))


def unrot(xn, zn):        # board metres -> source metres
    return (XC - zn, ZC + xn)


def m(lat, lon):
    return rot(*m_src(lat, lon))


HX, HZ = A / 2 * S, 0.5 * S                        # board half extents, metres

# ------------------------------------------------------------------ terrain
dem = json.load(open(os.path.join(SRC, 'dem.json')))
lats, lons = dem['lats'], dem['lons']
Z = np.array(dem['z'], float).reshape(len(lats), len(lons))
gx = np.array([m_src(LAT0, lo)[0] for lo in lons])
gz = np.array([m_src(la, LON0)[1] for la in lats])


def smooth(a, k=1):
    out = a.copy()
    for _ in range(k):
        p = np.pad(out, 1, mode='edge')
        out = (p[:-2, :-2] + 2 * p[:-2, 1:-1] + p[:-2, 2:] + 2 * p[1:-1, :-2] + 4 * p[1:-1, 1:-1]
               + 2 * p[1:-1, 2:] + p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:]) / 16
    return out


Zs = smooth(Z, 1)


def dem_at(xn, zn):
    xo, zo = unrot(xn, zn)
    i = np.clip(np.interp(zo, gz[::-1], np.arange(len(gz))[::-1]), 0, len(gz) - 1.001)
    j = np.clip(np.interp(xo, gx, np.arange(len(gx))), 0, len(gx) - 1.001)
    i0, j0 = int(i), int(j); fi, fj = i - i0, j - j0
    return (Zs[i0, j0] * (1 - fi) * (1 - fj) + Zs[i0, j0 + 1] * (1 - fi) * fj + Zs[i0 + 1, j0] * fi * (1 - fj) + Zs[i0 + 1, j0 + 1] * fi * fj)


rx, rz = m(*RUIN)
H0 = float(dem_at(rx, rz))

# ------------------------------------------------------------------ map layers (board metres)
osm = json.load(open(os.path.join(SRC, 'osm.json'), encoding='utf-8'))
osm['elements'] += json.load(open(os.path.join(SRC, 'palace.json'), encoding='utf-8'))['elements']
layers = {k: [] for k in ('water', 'river', 'stream', 'building', 'palace', 'park')}
named = {}


def line(geom):
    return [list(m(g['lat'], g['lon'])) for g in geom if g]


for e in osm['elements']:
    t = e.get('tags', {})
    if e['type'] == 'way' and 'geometry' in e:
        geoms = [line(e['geometry'])]
    elif e['type'] == 'relation':
        geoms = [line(mb['geometry']) for mb in e.get('members', []) if mb.get('role') in ('outer', 'inner', '') and 'geometry' in mb]
    else:
        continue
    ww = t.get('waterway')
    for g in geoms:
        if len(g) < 2:
            continue
        if t.get('natural') == 'water' or ww == 'riverbank' or t.get('water'):
            layers['water'].append(g)
        elif ww == 'river':
            layers['river'].append(g)
        elif ww in ('stream', 'canal'):
            layers['stream'].append(g)
        elif e['id'] == PALACE_REL:
            layers['palace'].append(g)
        elif t.get('building'):
            layers['building'].append((g, t))
        elif e['id'] == 22719759:                   # the Ilmpark itself
            layers['park'].append(g)
    if t.get('name') in ('Tempelherrenhaus',):
        pts = [p for g in geoms for p in g]
        named[t['name']] = [sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)]
palace_at = list(m(50.98066, 11.33232))

# ------------------------------------------------------------------ grids
SW, SH = 1024, round(1024 / A)                     # surface grid, ~0.75 m per cell
sx = np.linspace(-HX, HX, SW); sz = np.linspace(-HZ, HZ, SH)


def to_px(g):
    return [((p[0] + HX) / (2 * HX) * (SW - 1), (p[1] + HZ) / (2 * HZ) * (SH - 1)) for p in g]


# where the board shows the park: the Ilmpark, the palace and a margin, softly
mimg = Image.new('L', (SW, SH), 0); dm = ImageDraw.Draw(mimg)
for g in layers['park']:
    dm.polygon(to_px(g), fill=255)
for g in layers['palace'][:1]:
    xs = [p[0] for p in g]; zs = [p[1] for p in g]
    pad = 35
    dm.rectangle([to_px([[min(xs) - pad, min(zs) - pad]])[0], to_px([[max(xs) + pad, max(zs) + pad]])[0]], fill=255)
px_per_m = SW / (2 * HX)
mimg = mimg.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(14 * px_per_m / 1.3))
MASK = np.asarray(mimg, float) / 255
MASK = np.clip(MASK * 1.6 - 0.3, 0, 1)

# terrain (world units, exaggerated, 0 at the ruin)
G = np.array([[dem_at(x, z) - H0 for x in sx] for z in sz]) * EX / S

# aerial and relief, resampled into the board frame (affine: board pixel -> source pixel)
aer_src = Image.open(os.path.join(SRC, 'aerial.jpg')).convert('RGB')
hs_src = Image.open(os.path.join(SRC, 'hillshade.png')).convert('L').resize(aer_src.size)
AW, AH = aer_src.size


def resample(img, w, h, mode):
    # board pixel (i, j): x_n = -HX + (i + .5) / w * 2HX ; z_n = -HZ + (j + .5) / h * 2HZ (row 0 = far side, east)
    # source: x_o = XC - z_n ; z_o = ZC + x_n ; col = (x_o + SRC_HX) / (2 SRC_HX) * AW ; row = (z_o + SRC_HZ) / (2 SRC_HZ) * AH
    ax = AW / (2 * SRC_HX); az = AH / (2 * SRC_HZ)
    # col = ax * (XC - z_n + SRC_HX), z_n = -HZ + (j + .5) * 2HZ / h
    a_, b_, c_ = 0.0, -ax * 2 * HZ / h, ax * (XC + HZ - HZ / h + SRC_HX)
    # row = az * (ZC + x_n + SRC_HZ), x_n = -HX + (i + .5) * 2HX / w
    d_, e_, f_ = az * 2 * HX / w, 0.0, az * (ZC - HX + HX / w + SRC_HZ)
    return img.transform((w, h), Image.AFFINE, (a_, b_, c_, d_, e_, f_), resample=mode)


TW, TH = 3072, round(3072 / A)
aer = resample(aer_src, TW, TH, Image.BICUBIC)
hs = resample(hs_src, TW, TH, Image.BICUBIC)
ha = np.asarray(hs, float) / 255
ha = np.clip(0.5 + (ha - np.median(ha)) * 2.6, 0, 1)
ar = np.asarray(aer, float) / 255
mask_t = np.asarray(Image.fromarray((MASK * 255).astype(np.uint8)).resize((TW, TH), Image.BILINEAR), float) / 255
shaded = np.clip(ar * (0.62 + 0.76 * ha[..., None]), 0, 1) * mask_t[..., None]
# the history's image: r = relief (hillshade, stretched), g = water (the Ilm), b = inside the park
water_t = Image.new('L', (TW, TH), 0); dwt = ImageDraw.Draw(water_t)
def to_tpx(g):
    return [((p[0] + HX) / (2 * HX) * (TW - 1), (HZ - p[1]) / (2 * HZ) * (TH - 1)) for p in g]   # row 0 = far side
for g in layers['water']:
    if len(g) > 2: dwt.polygon(to_tpx(g), fill=255)
for g in layers['river']:
    dwt.line(to_tpx(g), fill=255, width=7)
water_t = water_t.filter(ImageFilter.GaussianBlur(1.5))
rel = np.stack([np.clip(0.5 + (ha - 0.5) * 1.4, 0, 1) * 255, np.asarray(water_t, float), mask_t * 255], -1).astype(np.uint8)
rbuf = io.BytesIO(); Image.fromarray(rel, 'RGB').save(rbuf, 'PNG'); relief_uri = 'data:image/png;base64,' + base64.b64encode(rbuf.getvalue()).decode()
buf = io.BytesIO(); Image.fromarray((shaded * 255).astype(np.uint8)).save(buf, 'JPEG', quality=82)
aerial_uri = 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()

# tree crowns from the photo, as soft domes
small = np.asarray(aer.resize((SW, SH), Image.BILINEAR), float) / 255
r_, g_, b_ = small[..., 0], small[..., 1], small[..., 2]
lum = 0.3 * r_ + 0.59 * g_ + 0.11 * b_
veg = ((g_ > r_ * 1.02) & (g_ >= b_ * 0.95) & (lum < 0.36)).astype(float)
crown = np.asarray(Image.fromarray((veg * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(2.0)), float) / 255
cm = Image.fromarray(((crown > 0.45) * 255).astype(np.uint8))
dist = np.zeros((SH, SW))
for _ in range(8):
    dist += np.asarray(cm, float) / 255
    cm = cm.filter(ImageFilter.MinFilter(3))
dome = np.sqrt(np.clip(dist / 8, 0, 1))
dome = np.asarray(Image.fromarray((dome * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3.0)), float) / 255
rng = np.random.default_rng(7)
noise = np.asarray(Image.fromarray((rng.random((SH // 8, SW // 8)) * 255).astype(np.uint8)).resize((SW, SH), Image.BICUBIC), float) / 255
trees = dome * (6 + 4 * noise)                                                     # metres: soft, low crowns
# buildings inside the park only (the palace is its own channel)
bimg = Image.new('F', (SW, SH), 0.0); db = ImageDraw.Draw(bimg)
for g, t in layers['building']:
    try: hgt = float(str(t.get('height', '')).replace('m', '').strip())
    except ValueError: hgt = float(t.get('building:levels') or 0) * 3.2 + 3 if t.get('building:levels') else 10.0
    if len(g) > 2: db.polygon(to_px(g), fill=float(hgt))
pimg = Image.new('F', (SW, SH), 0.0); dp = ImageDraw.Draw(pimg)
for k, g in enumerate(layers['palace']):
    dp.polygon(to_px(g), fill=0.0 if k else 22.0)
water = Image.new('L', (SW, SH), 0); dw = ImageDraw.Draw(water)
for g in layers['water']:
    if len(g) > 2: dw.polygon(to_px(g), fill=255)
for g in layers['river']:
    dw.line(to_px(g), fill=255, width=6)
B = np.asarray(bimg, float); PAL = np.asarray(pimg, float); Wt = np.asarray(water, float) / 255
XX, ZZ = np.meshgrid(sx, sz)
clear = np.clip((np.hypot(XX - rx, ZZ - rz) - 22) / 12, 0, 1)                 # the ruin's clearing
trees = trees * (1 - Wt) * (B < 1) * (PAL < 1) * clear
surf_m = np.maximum(trees, B) * MASK                                          # nothing stands outside the park
Ssurf = G * (0.35 + 0.65 * MASK) - Wt * (1.5 / S)                            # the bare ground (the history sees only this)
OBJ = surf_m / S                                                              # trees and houses (they rise with the game)


def enc16(a, lo, hi):
    q = (np.clip((a - lo) / (hi - lo), 0, 1) * 65535).astype(np.uint16)
    rgb = np.stack([(q >> 8).astype(np.uint8), (q & 255).astype(np.uint8), np.zeros_like(q, np.uint8)], -1)
    b = io.BytesIO(); Image.fromarray(rgb, 'RGB').save(b, 'PNG'); return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()


lo, hi = float(Ssurf.min()) - 0.001, float(Ssurf.max()) + 0.001
surface = {'w': SW, 'h': SH, 'lo': lo, 'hi': hi, 'ex': EX, 'scale': S,
           'surf': enc16(Ssurf, lo, hi), 'palace': enc16(PAL / S, 0, 0.06), 'palaceMax': 0.06, 'aerial': aerial_uri,
           'objs': enc16(OBJ, 0, 0.06), 'objsMax': 0.06, 'relief': relief_uri,
           'mask': enc16(MASK, 0, 1)}
with open(os.path.join(ROOT, 'js', 'site', 'site-surface.js'), 'w', encoding='utf-8') as f:
    f.write('/* generated by tools/bake_park.py - aerial photo & relief (c) GDI-Th / TLBG, dl-de/by-2-0; buildings (c) OpenStreetMap contributors. */\n')
    f.write('window.RUIN = window.RUIN || {};\nRUIN.SITE_SURFACE = ')
    json.dump(surface, f, separators=(',', ':'))
    f.write(';\n')

# ------------------------------------------------------------------ the game's ground + contours (site-data.js)
NX, NZ = 160, 105
hx = np.linspace(-HX, HX, NX); hz = np.linspace(-HZ, HZ, NZ)
HG = np.array([[dem_at(x, z) - H0 for x in hx] for z in hz]) * EX / S
fx = np.linspace(-HX, HX, 460); fz = np.linspace(-HZ, HZ, 300)
FG = smooth(np.array([[dem_at(x, z) for x in fx] for z in fz]), 2)
FM = np.asarray(Image.fromarray((MASK * 255).astype(np.uint8)).resize((460, 300), Image.BILINEAR), float) / 255
FG = np.where(FM > 0.35, FG, np.nan)                                          # contours only in the park
levels = np.arange(math.ceil(np.nanmin(FG)), math.floor(np.nanmax(FG)) + 1, 1.0)
cs = plt.contour(fx, fz, FG, levels=levels)
contours = []
for lev, segs in zip(cs.levels, cs.allsegs):
    for s_ in segs:
        if len(s_) >= 3:
            contours.append({'major': int(round(lev)) % 5 == 0, 'p': [round(c / S, 4) for p in s_ for c in p]})
plt.close('all')


def W(v):
    return round(v / S, 4)


places = {'ruin': {'name': 'Künstliche Ruine', 'note': '1784', 'at': [W(rx), W(rz)]},
          'palace': {'name': 'Stadtschloss', 'note': 'Wilhelmsburg, burned 1774', 'at': [W(palace_at[0]), W(palace_at[1])]}}
if 'Tempelherrenhaus' in named:
    places['templar'] = {'name': 'Tempelherrenhaus', 'at': [W(c) for c in named['Tempelherrenhaus']]}
app = {'scale': S, 'h0': round(H0, 2), 'north': 'left',
       'grid': {'nx': NX, 'nz': NZ, 'x0': W(-HX), 'x1': W(HX), 'z0': W(-HZ), 'z1': W(HZ), 'h': [round(v, 5) for v in HG.flatten()]},
       'contours': contours, 'layers': {k: [] for k in ('water', 'river', 'stream', 'path', 'road', 'bridge', 'wall', 'building', 'palace')},
       'places': places}
with open(os.path.join(ROOT, 'js', 'site', 'site-data.js'), 'w', encoding='utf-8') as f:
    f.write('/* generated by tools/bake_park.py - Park an der Ilm, Weimar, 1:500. Map data (c) OpenStreetMap contributors (ODbL); terrain EU-DEM 25 m. */\n')
    f.write('window.RUIN = window.RUIN || {};\nRUIN.SITE_DATA = ')
    json.dump(app, f, ensure_ascii=False, separators=(',', ':'))
    f.write(';\n')
print('ruin', places['ruin']['at'], 'palace', places['palace']['at'], 'surface MB', round(os.path.getsize(os.path.join(ROOT, 'js', 'site', 'site-surface.js')) / 1e6, 2))
