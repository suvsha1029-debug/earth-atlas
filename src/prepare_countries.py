"""Build the exchange catalogue from Natural Earth and Survey of India vectors."""
import json
from pathlib import Path
from tempfile import gettempdir
from urllib.request import urlretrieve
import math

import numpy as np
import shapefile
from shapely import contains_xy
from shapely.affinity import translate
from shapely.geometry import shape, Polygon
from shapely import make_valid, prepare
from shapely.ops import unary_union, nearest_points

from prepare_india import india_piece

archive = Path(gettempdir()) / 'atlas-countries-50m.zip'
if not archive.exists():
    urlretrieve('https://naturalearth.s3.amazonaws.com/50m_cultural/ne_50m_admin_0_countries.zip', archive)
india = india_piece()
catalog = {'IND': india}  # First pick at a shared edge.
def official_geometry(piece):
    rings = [np.cumsum(np.array(r).reshape(-1,2),axis=0)/piece['precision'] for r in piece['rings']]
    groups = shapefile.organize_polygon_rings([np.vstack((r,r[0])).tolist() for r in rings])
    return unary_union([make_valid(Polygon(g[0],g[1:])) for g in groups])

# Sub-metre clearance prevents quantization of the other rings from reintroducing overlaps.
official = official_geometry(india)
exclusion = official.buffer(0.000001, quad_segs=1)
prepare(exclusion)
for item in shapefile.Reader(str(archive)).iterShapeRecords():
    code = item.record['ADM0_A3']
    if code in ('ATA', 'KAS'):  # Siachen is not a separate exchange country.
        continue
    if code == 'IND':
        continue
    geom = shape(item.shape.__geo_interface__).buffer(0)
    parts = list(geom.geoms) if geom.geom_type == 'MultiPolygon' else [geom]
    main = max(parts, key=lambda p: p.area)
    nearby = []
    for part in parts:
        shift = 360 * round((main.centroid.x-part.centroid.x)/360)
        part = translate(part, xoff=shift)
        if code == 'USA' or main.distance(part) <= 8:
            nearby.append(part)
    geom = unary_union(nearby)
    clipped = exclusion.intersects(geom)
    precision = 10000000 if clipped else 10000
    if clipped:
        geom = geom.difference(exclusion)
        nearby = list(geom.geoms) if geom.geom_type == 'MultiPolygon' else [geom]
        main = max(nearby, key=lambda p:p.area)
    west,south,east,north = geom.bounds
    span,tall = east-west,north-south
    # Resolve the Alaska and Hawaii groups across the much larger full-US span.
    step = max(span,tall)/(160 if code == 'USA' else 64)
    w,h = max(2,math.ceil(span/step)), max(2,math.ceil(tall/step))
    xx = west + (np.arange(w)+.5)*span/w
    yy = north - (np.arange(h)+.5)*tall/h
    mask = contains_xy(geom,xx[None,:],yy[:,None])
    assert mask.any(), code
    anchor = geom.centroid
    if not geom.contains(anchor):
        anchor = nearest_points(main.buffer(-min(.01,step/20)) if main.area>1 else main,anchor)[0]
    rings = []
    for p in nearby:
        for ring in [p.exterior,*p.interiors]:
            packed = []
            x0=y0=0
            for lon,lat in list(ring.coords)[:-1]:
                x,y=round(lon*precision),round(lat*precision)
                packed.extend((x-x0,y-y0));x0,y0=x,y
            rings.append(packed)
    catalog[code] = dict(name=item.record['ADMIN'],west=west,north=north,span=span,tall=tall,
                         anchor=[round(anchor.y,5),round((anchor.x+180)%360-180,5)],width=w,height=h,
                         mask=[''.join('1' if v else '0' for v in row) for row in mask],rings=rings)
    if clipped:
        catalog[code].update(precision=precision, excludesIndia=True)
        print(code, flush=True)
Path(__file__).with_name('countries.js').write_text('// Country outlines: Survey of India (IND); Natural Earth (others). See country-sources.md.\nconst countries='+json.dumps(catalog,separators=(',',':'))+';\n',encoding='utf-8')
