"""Build the country piece from Survey of India's published international boundary.

Requires numpy, pyshp, pyproj, shapely and a RAR-capable bsdtar (tar.exe on
Windows). Pass an extracted Outline_of_India.shp to use a local download.
"""
import hashlib
import json
import math
import subprocess
import sys
from pathlib import Path
from tempfile import gettempdir
from urllib.request import urlretrieve

import numpy as np
import shapefile
from pyproj import Transformer
from shapely import contains_xy
from shapely.geometry import shape
from shapely.ops import transform


SOURCE = 'https://surveyofindia.gov.in/documents/Outline_of_India.rar'
DIGEST = '1b4be557f43c56a9d6fd4d6808cc83d86ea74d02c0ff7f2c5cd33b0586d2c16e'
CREDIT = 'Source: Survey of India, Government of India.'


def source_shapefile():
    folder = Path(gettempdir()) / 'atlas-soi-outline'
    folder.mkdir(exist_ok=True)
    archive = folder / 'Outline_of_India.rar'
    if not archive.exists():
        urlretrieve(SOURCE, archive)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != DIGEST:
        raise ValueError('Survey of India archive changed; verify its provenance and geometry.')
    members = ['Outline_of_India/Outline_of_India.' + ext for ext in ('shp', 'shx', 'dbf', 'prj')]
    subprocess.run(['tar', '-xf', str(archive), '-C', str(folder), *members], check=True)
    return folder / members[0]


def india_piece(path=None):
    path = Path(path) if path else source_shapefile()
    projection = Transformer.from_crs(path.with_suffix('.prj').read_text(), 'EPSG:4326', always_xy=True)
    with shapefile.Reader(str(path)) as reader:
        feature = reader.shape(0)
        assert len(reader) == 1 and feature.shapeTypeName == 'POLYGON'
        geom = transform(projection.transform, shape(feature.__geo_interface__))
    west, south, east, north = geom.bounds
    span, tall = east - west, north - south
    step = max(span, tall) / 64
    width, height = math.ceil(span / step), math.ceil(tall / step)
    cols = west + (np.arange(width) + .5) * span / width
    rows = north - (np.arange(height) + .5) * tall / height
    mask = contains_xy(geom, cols[None, :], rows[:, None])

    # Reproject and pack every published vertex, including holes and islands.
    # Closing the vectors when drawn restores the duplicate ring-closing point.
    precision = 10_000_000
    xy = np.array(feature.points)
    lon, lat = projection.transform(xy[:, 0], xy[:, 1])
    coords = np.rint(np.column_stack((lon, lat)) * precision).astype(np.int64)
    rings = []
    for start, end in zip(feature.parts, [*feature.parts[1:], len(coords)]):
        assert np.array_equal(coords[start], coords[end - 1])
        indices = coords[start:end - 1]
        delta = np.diff(indices, axis=0, prepend=np.zeros((1, 2), dtype=np.int64))
        rings.append(delta.ravel().tolist())
    anchor = geom.centroid
    assert geom.contains(anchor) and len(rings) == 1152
    return dict(name='India', west=west, north=north, span=span, tall=tall,
                anchor=[anchor.y, anchor.x], width=width, height=height,
                mask=[''.join('1' if v else '0' for v in row) for row in mask],
                precision=precision, rings=rings, attribution=CREDIT)


if __name__ == '__main__':
    # Replace only India's member when updating a previously built catalogue.
    path = Path(__file__).with_name('countries.js')
    catalog = json.loads(path.read_text(encoding='utf-8').split('const countries=', 1)[1].rstrip(';\n'))
    catalog['IND'] = india_piece(sys.argv[1] if len(sys.argv) > 1 else None)
    path.write_text('// Country outlines: Survey of India (IND); Natural Earth (others). See country-sources.md.\n'
                    + 'const countries=' + json.dumps(catalog, separators=(',', ':')) + ';\n', encoding='utf-8')
