"""Build offline hover-place tiles from Natural Earth and the atlas India outline.

Requires pyshp, shapely and numpy. Archives are cached in the temporary directory.
"""
import gzip
import json
import math
import struct
from pathlib import Path
from tempfile import gettempdir
from urllib.request import urlretrieve

import numpy as np
import shapefile
from shapely import clip_by_rect, make_valid
from shapely.geometry import Polygon, shape

ROOT = Path(__file__).resolve().parent
SCALE = 10_000_000
tiles = {}
owners = {}


def features(name, category):
    file = Path(gettempdir()) / f"ne_10m_{name}.zip"
    if not file.exists():
        urlretrieve(f"https://naturalearth.s3.amazonaws.com/10m_{category}/{file.name}", file)
    with shapefile.Reader(str(file)) as reader:
        yield from reader.iterShapeRecords()


def polygons(g):
    if g.is_empty:
        return
    if g.geom_type == "Polygon":
        yield g
    elif hasattr(g, "geoms"):
        for child in g.geoms:
            yield from polygons(child)


def cell(coord, offset, count):
    return min(count - 1, max(0, math.floor((coord + offset) / 30)))


def add(geom, kind, owner, label, tolerance=.004):
    for poly in polygons(geom):
        if tolerance:
            poly = poly.simplify(tolerance, preserve_topology=True)
        w, s, e, n = poly.bounds
        for y in range(cell(s, 90, 6), cell(n, 90, 6) + 1):
            for x in range(cell(w, 180, 12), cell(e, 180, 12) + 1):
                left, bottom = x * 30 - 180, y * 30 - 90
                part = poly if w >= left and s >= bottom and e <= left+30 and n <= bottom+30 else clip_by_rect(poly, left, bottom, left+30, bottom+30)
                for p in polygons(part):
                    coords = [np.rint(np.asarray(r.coords)[:-1] * SCALE).astype('<i4') for r in (p.exterior, *p.interiors)]
                    labels, words = tiles.setdefault(y * 12 + x, ({}, bytearray()))
                    key = tuple(label)
                    index = labels.setdefault(key, len(labels))
                    owner_id = owners.setdefault(owner, len(owners) + 1)
                    bounds = np.rint(np.array(p.bounds) * SCALE).astype('int64').tolist()
                    length = 9 + sum(1 + 2*len(r) for r in coords)
                    words.extend(struct.pack('<9i', length, kind, owner_id, index, *bounds, len(coords)))
                    for ring in coords:
                        words.extend(struct.pack('<i', len(ring)))
                        # Keep the first vertex absolute and subsequent vertices as deltas.
                        ring[1:] = np.diff(ring, axis=0)
                        words.extend(ring.tobytes())


def official_india():
    text = (ROOT/'countries.js').read_text(encoding='utf8')
    india = json.loads(text.split('const countries=', 1)[1].strip().rstrip(';'))['IND']
    # Shapefile rings use clockwise shells and counterclockwise holes.
    rings = [np.cumsum(np.asarray(r).reshape(-1, 2), axis=0)/india['precision'] for r in india['rings']]
    from shapefile import organize_polygon_rings
    for group in organize_polygon_rings([np.vstack((r, r[0])).tolist() for r in rings]):
        p = Polygon(group[0], group[1:])
        add(p if p.is_valid else make_valid(p), 0, 'IND', ['India', 'Asia', ''], 0)


def build():
    official_india()
    for item in features('admin_0_map_units', 'cultural'):
        r = item.record
        if r['ADM0_A3'] == 'IND':
            continue
        country, area = r['ADMIN'], r['GEOUNIT']
        continent = r['CONTINENT']
        if continent == 'Seven seas (open ocean)':
            continent = ''
        add(shape(item.shape.__geo_interface__), 0, r['ADM0_A3'], [country, continent, area if area != country else ''])
    for item in features('admin_1_states_provinces', 'cultural'):
        r = item.record
        name = r['name_en'] or r['name']
        if name:
            add(shape(item.shape.__geo_interface__), 1, r['adm0_a3'], [name])
    for item in features('geography_regions_polys', 'physical'):
        if item.record['FEATURECLA'] == 'Continent':
            name = item.record['NAME'].title()
            add(shape(item.shape.__geo_interface__), 2, '', ['Oceania' if name == 'Australia' else name], .015)
    folder = ROOT/'places'
    folder.mkdir(exist_ok=True)
    for tile in range(72):
        labels, words = tiles.get(tile, ({}, b''))
        header = json.dumps(list(labels), ensure_ascii=False, separators=(',', ':')).encode()
        header += b' ' * (-len(header) % 4)
        data = struct.pack('<I', len(header)) + header + words
        (folder/f'{tile}.gz').write_bytes(gzip.compress(data, compresslevel=9, mtime=0))


if __name__ == '__main__':
    build()
