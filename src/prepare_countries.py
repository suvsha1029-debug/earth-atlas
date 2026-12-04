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
from shapely.geometry import shape
from shapely.ops import unary_union, nearest_points

from prepare_india import india_piece

archive = Path(gettempdir()) / 'atlas-countries-50m.zip'
if not archive.exists():
    urlretrieve('https://naturalearth.s3.amazonaws.com/50m_cultural/ne_50m_admin_0_countries.zip', archive)
catalog = {}
for item in shapefile.Reader(str(archive)).iterShapeRecords():
    code = item.record['ADM0_A3']
    if code == 'ATA':
        continue
    if code == 'IND':
        catalog[code] = india_piece()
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
                x,y=round(lon*10000),round(lat*10000)
                packed.extend((x-x0,y-y0));x0,y0=x,y
            rings.append(packed)
    catalog[code] = dict(name=item.record['ADMIN'],west=west,north=north,span=span,tall=tall,
                         anchor=[round(anchor.y,5),round((anchor.x+180)%360-180,5)],width=w,height=h,
                         mask=[''.join('1' if v else '0' for v in row) for row in mask],rings=rings)
Path(__file__).with_name('countries.js').write_text('// Country outlines: Survey of India (IND); Natural Earth (others). See country-sources.md.\nconst countries='+json.dumps(catalog,separators=(',',':'))+';\n',encoding='utf-8')
