"""
bake_site.py - the real site under the ruin: Park an der Ilm, Weimar.

Reads  tools/site-src/osm.json  (OpenStreetMap, Overpass export, (c) OpenStreetMap contributors, ODbL)
       tools/site-src/dem.json  (EU-DEM 25 m via opentopodata.org, sampled every 15 m)
Writes js/site/site-data.js     (for the app: world units, 1 unit = 1000 m, i.e. the plate at 1:1000)
       plate/plate-a1.svg       (print file: A1 portrait, 1:1000, 1 mm = 1 m)

Frame: origin = the middle between the Kuenstliche Ruine and the Stadtschloss.
       x = east, z = south (towards the viewer / the players), y = up.
       Heights are relative to the ground at the ruin (y = 0 there).

Run:   python tools/bake_site.py
"""
import json, math, os
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

LAT0, LON0 = 50.9783, 11.3326                      # centre of the plate
KY = 111200.0                                      # m per degree latitude
KX = 111320.0 * math.cos(math.radians(LAT0))       # m per degree longitude
RUIN = (50.9759, 11.3329)                          # Kuenstliche Ruine (approx., behind the Shakespeare monument)
PALACE_REL = 1535311                               # Stadtschloss (OSM relation)
BOARD_A = 0.12 + 8 * (1 - 0.12) / 5                # renderer.js BOARD_ASPECT
HALF_X, HALF_Z = BOARD_A / 2 * 1000, 500.0         # the app board, in metres
PLATE_X, PLATE_Z = 297.0, 420.5                    # the A1 plate, in metres (= mm at 1:1000)


def m(lat, lon):
    return ((lon - LON0) * KX, -(lat - LAT0) * KY)


# ------------------------------------------------------------------ terrain
dem = json.load(open(os.path.join(HERE, 'site-src', 'dem.json')))
lats, lons = dem['lats'], dem['lons']
Z = np.array(dem['z'], float).reshape(len(lats), len(lons))       # rows: south -> north
gx = np.array([m(LAT0, lo)[0] for lo in lons])
gz = np.array([m(la, LON0)[1] for la in lats])


def smooth(a, k=1):
    out = a.copy()
    for _ in range(k):
        p = np.pad(out, 1, mode='edge')
        out = (p[:-2, :-2] + 2 * p[:-2, 1:-1] + p[:-2, 2:] + 2 * p[1:-1, :-2] + 4 * p[1:-1, 1:-1]
               + 2 * p[1:-1, 2:] + p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:]) / 16
    return out


def sample(a, xs, zs, x, z):
    i = np.clip(np.interp(z, zs[::-1], np.arange(len(zs))[::-1]), 0, len(zs) - 1.001)
    j = np.clip(np.interp(x, xs, np.arange(len(xs))), 0, len(xs) - 1.001)
    i0, j0 = int(i), int(j); fi, fj = i - i0, j - j0
    return (a[i0, j0] * (1 - fi) * (1 - fj) + a[i0, j0 + 1] * (1 - fi) * fj
            + a[i0 + 1, j0] * fi * (1 - fj) + a[i0 + 1, j0 + 1] * fi * fj)


Zs = smooth(Z, 1)
rx, rz = m(*RUIN)
H0 = float(sample(Zs, gx, gz, rx, rz))            # ground level at the ruin = y 0

# the app's height grid: regular, covering the board, north row first
NX, NZ = 128, 84
hx = np.linspace(-HALF_X, HALF_X, NX)
hz = np.linspace(-HALF_Z, HALF_Z, NZ)
HG = np.array([[sample(Zs, gx, gz, x, z) - H0 for x in hx] for z in hz]) * 2.0   # x EX (see below)

# contours on a finer, smoothed grid (1 m interval, every 5th one heavier)
fx = np.linspace(-HALF_X, HALF_X, 460)
fz = np.linspace(-HALF_Z, HALF_Z, 300)
FG = smooth(np.array([[sample(Zs, gx, gz, x, z) for x in fx] for z in fz]), 2)
levels = np.arange(math.ceil(FG.min()), math.floor(FG.max()) + 1, 1.0)
cs = plt.contour(fx, fz, FG, levels=levels)
contours = []
for lev, segs in zip(cs.levels, cs.allsegs):
    for s in segs:
        if len(s) < 3:
            continue
        contours.append({'z': float(lev), 'major': int(round(lev)) % 5 == 0, 'pts': s.tolist()})
plt.close('all')

# ------------------------------------------------------------------ map
osm = json.load(open(os.path.join(HERE, 'site-src', 'osm.json'), encoding='utf-8'))
osm['elements'] += json.load(open(os.path.join(HERE, 'site-src', 'palace.json'), encoding='utf-8'))['elements']   # the Stadtschloss with its geometry
PATHS = {'footway', 'path', 'steps', 'track', 'pedestrian', 'cycleway', 'bridleway', 'living_street'}
ROADS = {'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'trunk'}
layers = {k: [] for k in ('water', 'river', 'stream', 'path', 'road', 'building', 'wood', 'wall', 'rail', 'bridge', 'palace')}
named = {}
palace_outline = []


def line(geom):
    return [list(m(g['lat'], g['lon'])) for g in geom if g]


for e in osm['elements']:
    t = e.get('tags', {})
    geoms = []
    if e['type'] == 'way' and 'geometry' in e:
        geoms = [line(e['geometry'])]
    elif e['type'] == 'relation':
        geoms = [line(mb['geometry']) for mb in e.get('members', []) if mb.get('role') in ('outer', 'inner', '') and 'geometry' in mb]
    if not geoms:
        continue
    hw, ww = t.get('highway'), t.get('waterway')
    for g in geoms:
        if len(g) < 2:
            continue
        if t.get('natural') == 'water' or ww == 'riverbank' or t.get('water'):
            layers['water'].append(g)
        elif ww == 'river':
            layers['river'].append(g)
        elif ww in ('stream', 'canal', 'ditch', 'drain'):
            layers['stream'].append(g)
        elif e['id'] == PALACE_REL:
            layers['palace'].append(g)
        elif t.get('building'):
            layers['building'].append(g)
        elif hw and t.get('bridge') == 'yes':
            layers['bridge'].append(g)
        elif hw in PATHS:
            layers['path'].append(g)
        elif hw in ROADS:
            layers['road'].append(g)
        elif t.get('natural') in ('wood', 'scrub') or t.get('landuse') == 'forest':
            layers['wood'].append(g)
        elif t.get('barrier') == 'wall' or t.get('historic') == 'citywalls':
            layers['wall'].append(g)
        elif t.get('railway') in ('rail', 'light_rail'):
            layers['rail'].append(g)
    if e['id'] == PALACE_REL:
        palace_outline = geoms
    name = t.get('name')
    if name in ('Stadtschloss', 'Tempelherrenhaus', 'Römisches Haus', 'Goethes Gartenhaus', 'Sternbrücke') or e['id'] == PALACE_REL:
        pts = [p for g in geoms for p in g]
        named[name] = [sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)]

# fallbacks where OSM gives no usable geometry in this export
named.setdefault('Stadtschloss', list(m(50.98066, 11.33232)))    # relation 1535311 centre
named.setdefault('Sternbrücke', list(m(50.98026, 11.33419)))     # way 227399968 (footbridge over the Ilm by the Schloss)
places = {
    'ruin': {'name': 'Künstliche Ruine', 'note': '1784', 'at': [rx, rz]},
    'palace': {'name': 'Stadtschloss', 'note': 'Wilhelmsburg, burned 1774', 'at': named.get('Stadtschloss')},
    'templar': {'name': 'Tempelherrenhaus', 'at': named.get('Tempelherrenhaus')},
    'roman': {'name': 'Römisches Haus', 'at': named.get('Römisches Haus')},
    'goethe': {'name': 'Goethes Gartenhaus', 'at': named.get('Goethes Gartenhaus')},
    'bridge': {'name': 'Sternbrücke', 'at': named.get('Sternbrücke')},
}
places = {k: v for k, v in places.items() if v['at']}


# ------------------------------------------------------------------ app data
def clip_keep(g, hx_, hz_, pad=40):
    return any(abs(p[0]) < hx_ + pad and abs(p[1]) < hz_ + pad for p in g)


def W(v):  # metres -> world units (1:1000), 0.1 m precision
    return round(v / 1000, 4)


app = {
    'scale': 1000, 'h0': round(H0, 2), 'origin': [LAT0, LON0],
    'grid': {'nx': NX, 'nz': NZ, 'x0': W(-HALF_X), 'x1': W(HALF_X), 'z0': W(-HALF_Z), 'z1': W(HALF_Z),
             'h': [round(v / 1000, 5) for v in HG.flatten()]},
    'plate': [W(PLATE_X), W(PLATE_Z)],
    'contours': [{'major': c['major'], 'p': [c for p in c['pts'] for c in (W(p[0]), W(p[1]))]} for c in contours],
    'layers': {k: [[c for p in g for c in (W(p[0]), W(p[1]))] for g in v if clip_keep(g, HALF_X, HALF_Z)] for k, v in layers.items()},
    'places': {k: {**v, 'at': [W(v['at'][0]), W(v['at'][1])]} for k, v in places.items()},
}
with open(os.path.join(HERE, 'site-src', 'plate-frame-data.js'), 'w', encoding='utf-8') as f:   # app data now: bake_park.py
    f.write('/* generated by tools/bake_site.py - Park an der Ilm, Weimar. Map data (c) OpenStreetMap contributors (ODbL); terrain EU-DEM 25 m. */\n')
    f.write('window.RUIN = window.RUIN || {};\nRUIN.SITE_DATA = ')
    json.dump(app, f, ensure_ascii=False, separators=(',', ':'))
    f.write(';\n')

# ------------------------------------------------------------------ print plate (A1 portrait, 1:1000)
PW, PH = 594, 841


def d(g):
    return 'M' + ' L'.join(f'{p[0] + PW / 2:.2f},{p[1] + PH / 2:.2f}' for p in g)


def inside_plate(g):
    return clip_keep(g, PLATE_X, PLATE_Z, 20)


svg = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{PW}mm" height="{PH}mm" viewBox="0 0 {PW} {PH}">',
       '<title>Park an der Ilm - site plate 1:1000</title>',
       '<defs><clipPath id="c"><rect x="0" y="0" width="594" height="841"/></clipPath></defs>',
       '<rect width="594" height="841" fill="#fff"/>',
       '<g clip-path="url(#c)" fill="none" stroke-linecap="round" stroke-linejoin="round">']
svg.append('<g id="water" fill="#dfe6ea" stroke="#7d8b93" stroke-width="0.25">' + ''.join(f'<path d="{d(g)}Z"/>' for g in layers['water'] if inside_plate(g)) + '</g>')
svg.append('<g id="river" stroke="#7d8b93" stroke-width="1.6">' + ''.join(f'<path d="{d(g)}"/>' for g in layers['river'] if inside_plate(g)) + '</g>')
svg.append('<g id="streams" stroke="#7d8b93" stroke-width="0.5">' + ''.join(f'<path d="{d(g)}"/>' for g in layers['stream'] if inside_plate(g)) + '</g>')
svg.append('<g id="wood" stroke="#9a9a9a" stroke-width="0.25" stroke-dasharray="0.3 1.2">' + ''.join(f'<path d="{d(g)}Z"/>' for g in layers['wood'] if inside_plate(g)) + '</g>')
svg.append('<g id="contours-minor" stroke="#8f8574" stroke-width="0.22">' + ''.join(f'<path d="{d(c["pts"])}"/>' for c in contours if not c['major']) + '</g>')
svg.append('<g id="contours-major" stroke="#5e5444" stroke-width="0.45">' + ''.join(f'<path d="{d(c["pts"])}"/>' for c in contours if c['major']) + '</g>')
svg.append('<g id="roads" stroke="#555" stroke-width="0.6">' + ''.join(f'<path d="{d(g)}"/>' for g in layers['road'] if inside_plate(g)) + '</g>')
svg.append('<g id="paths" stroke="#555" stroke-width="0.25" stroke-dasharray="1.2 0.8">' + ''.join(f'<path d="{d(g)}"/>' for g in layers['path'] if inside_plate(g)) + '</g>')
svg.append('<g id="bridges" stroke="#222" stroke-width="0.6">' + ''.join(f'<path d="{d(g)}"/>' for g in layers['bridge'] if inside_plate(g)) + '</g>')
svg.append('<g id="walls" stroke="#222" stroke-width="0.4">' + ''.join(f'<path d="{d(g)}"/>' for g in layers['wall'] if inside_plate(g)) + '</g>')
svg.append('<g id="rail" stroke="#222" stroke-width="0.5" stroke-dasharray="3 1.5">' + ''.join(f'<path d="{d(g)}"/>' for g in layers['rail'] if inside_plate(g)) + '</g>')
svg.append('<g id="buildings" fill="#d4d0c8" stroke="#333" stroke-width="0.2">' + ''.join(f'<path d="{d(g)}Z"/>' for g in layers['building'] if inside_plate(g)) + '</g>')
svg.append('</g>')
# labels on contours: a few elevation numbers along the major lines
lab = ['<g id="heights" font-family="Helvetica, Arial, sans-serif" font-size="2.4" fill="#7a705f">']
for c in contours:
    if c['major'] and len(c['pts']) > 40:
        p = c['pts'][len(c['pts']) // 2]
        if abs(p[0]) < PLATE_X - 10 and abs(p[1]) < PLATE_Z - 10:
            lab.append(f'<text x="{p[0] + PW / 2:.1f}" y="{p[1] + PH / 2:.1f}" text-anchor="middle">{int(c["z"])}</text>')
lab.append('</g>')
svg += lab
# the ruin and the palace
font = 'font-family="Helvetica, Arial, sans-serif"'
for k, v in places.items():
    x, z = v['at'][0] + PW / 2, v['at'][1] + PH / 2
    if not (0 < x < PW and 0 < z < PH):
        continue
    if k == 'ruin':
        svg.append(f'<circle cx="{x:.1f}" cy="{z:.1f}" r="3.5" fill="none" stroke="#000" stroke-width="0.6"/><circle cx="{x:.1f}" cy="{z:.1f}" r="0.9" fill="#000"/>')
        svg.append(f'<text x="{x + 6:.1f}" y="{z + 1:.1f}" {font} font-size="5" font-weight="bold">{v["name"]}</text><text x="{x + 6:.1f}" y="{z + 6.5:.1f}" {font} font-size="3.5">{v["note"]}</text>')
    elif k == 'palace':
        svg.append('<path fill-rule="evenodd" fill="#9c958a" stroke="#000" stroke-width="0.5" d="' + ' '.join(d(g) + 'Z' for g in palace_outline) + '"/>')
        svg.append(f'<text x="{x:.1f}" y="{z - 26:.1f}" {font} font-size="5" font-weight="bold" text-anchor="middle">{v["name"]}</text><text x="{x:.1f}" y="{z - 20.5:.1f}" {font} font-size="3.5" text-anchor="middle">{v["note"]}</text>')
    else:
        svg.append(f'<text x="{x:.1f}" y="{z - 5:.1f}" {font} font-size="3.2" fill="#333" text-anchor="middle">{v["name"]}</text>')
# frame, north, scale
svg.append('<rect x="0.5" y="0.5" width="593" height="840" fill="none" stroke="#000" stroke-width="1"/>')
svg.append(f'<g transform="translate(560,40)"><path d="M0,-14 L5,6 L0,2 L-5,6 Z" fill="#000"/><text y="15" {font} font-size="6" text-anchor="middle">N</text></g>')
svg.append(f'<g transform="translate(24,815)" {font} font-size="3.5"><rect width="50" height="2" fill="#000"/><rect x="50" width="50" height="2" fill="#fff" stroke="#000" stroke-width="0.3"/>'
           '<text y="-2">0</text><text x="50" y="-2" text-anchor="middle">50</text><text x="100" y="-2" text-anchor="middle">100 m</text>'
           '<text y="10">Park an der Ilm, Weimar · 1:1000 (A1) · contours 1 m, every 5 m bold</text>'
           '<text y="15.5" fill="#666" font-size="2.8">Map © OpenStreetMap contributors (ODbL) · terrain EU-DEM 25 m · ruin position approximate</text></g>')
svg.append('</svg>')
open(os.path.join(ROOT, 'plate', 'plate-a1.svg'), 'w', encoding='utf-8').write('\n'.join(svg))

print('H0 (ground at ruin) =', round(H0, 1), 'm; height range', round(float(HG.min()), 1), '..', round(float(HG.max()), 1), 'm')
print('contours', len(contours), {k: len(v) for k, v in layers.items()}, 'places', {k: [round(c) for c in v['at']] for k, v in places.items()})

# ------------------------------------------------------------------ the park as it looks (Google-Earth-like surface)
# aerial photo (Thueringen DOP, (c) GDI-Th, dl-de/by-2-0) shaded with the official 2 m relief (DGM2 Schummerung),
# and a surface model: terrain x EX + buildings (OSM footprints) + tree crowns (found in the aerial photo)
import base64, io
from PIL import Image, ImageDraw, ImageFilter, ImageChops
EX = 2.0                                           # terrain exaggeration, so the slopes read on the plate
SW, SH = 1024, round(1024 / BOARD_A)               # surface grid (about 1.5 m per cell)
aer = Image.open(os.path.join(HERE, 'site-src', 'aerial.jpg')).convert('RGB')
hs = Image.open(os.path.join(HERE, 'site-src', 'hillshade.png')).convert('L').resize(aer.size)
# relief: stretch the pale hillshade around its median, then multiply it in softly
ha = np.asarray(hs, float) / 255
med = np.median(ha)
ha = np.clip(0.5 + (ha - med) * 2.6, 0, 1)
ar = np.asarray(aer, float) / 255
shaded = np.clip(ar * (0.62 + 0.76 * ha[..., None]), 0, 1)
tex = Image.fromarray((shaded * 255).astype(np.uint8)).resize((3072, round(3072 / BOARD_A)), Image.LANCZOS)
buf = io.BytesIO(); tex.save(buf, 'JPEG', quality=80); aerial_uri = 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()

# ground: the DEM on the surface grid (world units, exaggerated, 0 at the ruin)
sx = np.linspace(-HALF_X, HALF_X, SW); sz = np.linspace(-HALF_Z, HALF_Z, SH)
G = np.array([[sample(Zs, gx, gz, x, z) - H0 for x in sx] for z in sz]) * EX / 1000
# tree crowns: dark green in the photo (not the pale meadows), rounded and textured
small = np.asarray(aer.resize((SW, SH), Image.BILINEAR), float) / 255
r_, g_, b_ = small[..., 0], small[..., 1], small[..., 2]
lum = 0.3 * r_ + 0.59 * g_ + 0.11 * b_
veg = ((g_ > r_ * 1.02) & (g_ >= b_ * 0.95) & (lum < 0.36)).astype(float)
vimg = Image.fromarray((veg * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.GaussianBlur(1.6))
crown = np.asarray(vimg, float) / 255
rng = np.random.default_rng(7)
noise = np.asarray(Image.fromarray((rng.random((SH // 4, SW // 4)) * 255).astype(np.uint8)).resize((SW, SH), Image.BICUBIC), float) / 255
# crowns as domes: distance into the canopy (a few erosions), rounded off
mask = Image.fromarray(((crown > 0.45) * 255).astype(np.uint8))
dist = np.zeros((SH, SW)); m_ = mask
for k_ in range(5):
    dist += np.asarray(m_, float) / 255
    m_ = m_.filter(ImageFilter.MinFilter(3))
dome = np.sqrt(np.clip(dist / 5, 0, 1))
dome = np.asarray(Image.fromarray((dome * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0)), float) / 255
lumpy = np.asarray(Image.fromarray((rng.random((SH // 2, SW // 2)) * 255).astype(np.uint8)).resize((SW, SH), Image.BICUBIC).filter(ImageFilter.GaussianBlur(1.2)), float) / 255
trees = dome * (11 + 7 * noise) * (0.85 + 0.3 * lumpy)                              # metres
# buildings: OSM footprints, height from tags or ~3.2 m per storey, else 10 m
bimg = Image.new('F', (SW, SH), 0.0); pimg = Image.new('F', (SW, SH), 0.0)
db, dp = ImageDraw.Draw(bimg), ImageDraw.Draw(pimg)
def to_px(g):
    return [((p[0] + HALF_X) / (2 * HALF_X) * (SW - 1), (p[1] + HALF_Z) / (2 * HALF_Z) * (SH - 1)) for p in g]
heights = {}
for e in osm['elements']:
    t = e.get('tags', {})
    if not t.get('building') or e['id'] == PALACE_REL or e['type'] != 'way' or 'geometry' not in e:
        continue
    try: hgt = float(str(t.get('height', '')).replace('m', '').strip())
    except ValueError: hgt = float(t.get('building:levels', 0) or 0) * 3.2 + 3 if t.get('building:levels') else 10.0
    g = line(e['geometry'])
    if len(g) > 2: db.polygon(to_px(g), fill=float(hgt))
for g in layers['palace'][:1]:
    dp.polygon(to_px(g), fill=22.0)
for g in layers['palace'][1:]:
    dp.polygon(to_px(g), fill=0.0)                                             # its courtyard
B = np.asarray(bimg, float); PAL = np.asarray(pimg, float)
water = Image.new('L', (SW, SH), 0); dw = ImageDraw.Draw(water)
for g in layers['water']:
    if len(g) > 2: dw.polygon(to_px(g), fill=255)
for g in layers['river']:
    dw.line(to_px(g), fill=255, width=4)
W_ = np.asarray(water, float) / 255
trees = trees * (1 - W_) * (B < 1) * (PAL < 1)
# the ruin's own clearing: no crowns over the wall itself (about 25 m around it), so it stands visible
XX, ZZ = np.meshgrid(sx, sz)
clear = np.clip((np.hypot(XX - rx, ZZ - rz) - 22) / 12, 0, 1)
trees = trees * clear
S = G + (np.maximum(trees, B)) / 1000 - W_ * 0.0015                            # world units (1:1000)
def enc16(a, lo, hi):
    q = np.clip((a - lo) / (hi - lo), 0, 1) * 65535
    q = q.astype(np.uint16)
    rgb = np.stack([(q >> 8).astype(np.uint8), (q & 255).astype(np.uint8), np.zeros_like(q, np.uint8)], -1)
    im = Image.fromarray(rgb, 'RGB'); b = io.BytesIO(); im.save(b, 'PNG'); return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()
lo, hi = float(S.min()) - 0.001, float(max(S.max(), (G + PAL / 1000).max())) + 0.001
surface = {'w': SW, 'h': SH, 'lo': lo, 'hi': hi, 'ex': EX,
           'surf': enc16(S, lo, hi),                                            # terrain + trees + houses
           'palace': enc16(PAL / 1000, 0, 0.03),                                # today's Schloss, raised after its history
           'aerial': aerial_uri}
with open(os.path.join(HERE, 'site-src', 'plate-frame-surface.js'), 'w', encoding='utf-8') as f:   # app data now: bake_park.py
    f.write('/* generated by tools/bake_site.py - aerial photo & relief (c) GDI-Th / TLBG, dl-de/by-2-0; buildings (c) OpenStreetMap contributors. */\n')
    f.write('window.RUIN = window.RUIN || {};\nRUIN.SITE_SURFACE = ')
    json.dump(surface, f, separators=(',', ':'))
    f.write(';\n')
print('surface', SW, SH, 'range', round(lo * 1000, 1), round(hi * 1000, 1), 'm (world mm); file MB', round(os.path.getsize(os.path.join(HERE, 'site-src', 'plate-frame-surface.js')) / 1e6, 2))
