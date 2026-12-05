"""Build zoom-dependent administrative line and label tiles. See admin-sources.md."""
import gzip
import json
import math
import os
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapefile
import shapely as sh
from pyproj import Transformer
from shapely.ops import transform
from shapely.affinity import translate

ROOT = Path(__file__).resolve().parent
CACHE = Path(sys.argv[1])
OUT = ROOT / "admin"
OUT.mkdir(exist_ok=True)
tiles = defaultdict(lambda: [[], []])
catalog = json.loads((ROOT/'countries.js').read_text('utf8').split('const countries=')[1].strip()[:-1])
gb = 'KAZ KGZ UZB TJK TKM NPL BGD BTN LKA PAK AFG'.split()
metadata = {}

def rings(r):
    for packed in r['rings']:
        a = np.cumsum(np.asarray(packed).reshape(-1,2),axis=0)/(r.get('precision') or 10000)
        yield np.vstack((a,a[0]))

def parts(g, types):
    if g.is_empty: return
    if g.geom_type in types: yield g
    elif hasattr(g,'geoms'):
        for child in g.geoms: yield from parts(child,types)

india = sh.union_all([sh.make_valid(sh.Polygon(g[0],g[1:])) for g in shapefile.organize_polygon_rings(
    [a.tolist() for a in rings(catalog['IND'])])])
# Geometry near India's boundary is checked against the same authoritative footprint as the globe.
avoid = india.simplify(.003).buffer(.016,quad_segs=1)
sh.prepare(avoid)
sh.prepare(india)

def tileid(x,y):
    return min(8,max(0,math.floor((y+90)/20)))*18+min(17,max(0,math.floor((x+180)/20)))

def line(geom,level,owner):
    tol=[.022,.012,.003][level]
    for ls in parts(geom,{'LineString','LinearRing'}):
        simple=ls.simplify(tol)
        if simple.length<tol:continue
        w,s,e,n=simple.bounds
        if w<96 and e>60 and s<40 and n>5:
            if owner!='IND' and avoid.intersects(simple): simple=simple.difference(avoid)
            elif owner=='IND' and level and not india.contains(simple): simple=simple.intersection(india)
        for path in parts(simple,{'LineString','LinearRing'}):
            w,s,e,n=path.bounds
            for yi in range(max(0,math.floor((s+90)/20)),min(8,math.floor((n+90)/20))+1):
                for xi in range(max(0,math.floor((w+180)/20)),min(17,math.floor((e+180)/20))+1):
                    left,bottom=xi*20-180,yi*20-90
                    piece=path if w>=left and e<=left+20 and s>=bottom and n<=bottom+20 else sh.clip_by_rect(path,left,bottom,left+20,bottom+20)
                    for seg in parts(piece,{'LineString','LinearRing'}):
                        a=np.rint(np.asarray(seg.coords)*10000).astype(int)
                        if len(a)>1:tiles[level,yi*18+xi][0].append(a.ravel().tolist())

def label(x,y,name,level,owner,rank):
    if not name or not math.isfinite(x+y):return
    if 60<x<100 and 5<y<40:
        inside=india.covers(sh.Point(x,y))
        if (owner=='IND')!=inside:return
    tiles[level,tileid(x,y)][1].append([round(x,4),round(y,4),name,round(rank,3),owner])

def boundary_set(rows, india_states=False):
    # Identify shared polygon edges before cartographic simplification. Keep one copy of each.
    starts=[];ends=[];owners=[];states=[];coordinates=[];units={}
    for idx,(geo,name,owner,state) in enumerate(rows):
        if geo.is_empty:continue
        poly=max(parts(geo,{'Polygon'}),key=lambda p:p.area,default=None)
        if poly is None:continue
        pt=poly.representative_point()
        if owner=='IND' and not india.covers(pt):
            # An archipelago's largest mapped polygon may enclose a lagoon.
            # Anchor its label on land shared by the two source geometries.
            overlap=sh.make_valid(geo).intersection(india)
            land=max(parts(overlap,{'Polygon'}),key=lambda p:p.area,default=None)
            if land is not None:poly=land;pt=land.representative_point()
        label(pt.x,pt.y,name,2,owner,poly.area)
        if india_states:units.setdefault(state,[]).append(poly)
        for p in parts(geo,{'Polygon'}):
            for ring in [p.exterior,*p.interiors]:
                a=np.rint(np.asarray(ring.coords)[:,:2]*100000).astype(np.int64)
                # Pack one quantized coordinate in one signed 64-bit key.
                key=(a[:,0]+18000000)*20000001+(a[:,1]+9000000)
                starts.append(np.minimum(key[:-1],key[1:]));ends.append(np.maximum(key[:-1],key[1:]))
                owners.append(np.full(len(key)-1,idx,np.int32))
                states.append(np.full(len(key)-1,state_index.get(state,0),np.int32))
                coordinates.append((a,owner))
    if not starts:return
    left,right,who,parent=map(np.concatenate,[starts,ends,owners,states])
    order=np.lexsort((right,left))
    a,b=order[:-1],order[1:]
    dup=(left[a]==left[b])&(right[a]==right[b])&(who[a]!=who[b])
    mask=np.zeros(len(left),np.uint8)
    mask[b[dup]]=np.where(india_states & (parent[a[dup]]!=parent[b[dup]]),1,2)
    off=0;cnt=0
    for coords,owner in coordinates:
        tags=mask[off:off+len(coords)-1];off+=len(tags)
        splits=np.flatnonzero(np.r_[True,tags[1:]!=tags[:-1],True])
        for start,end in zip(splits[:-1],splits[1:]):
            if tags[start]:
                line(sh.LineString(coords[start:end+1]/100000),int(tags[start]),owner)
                cnt+=end-start
    for name,polys in units.items():
        largest=max(polys,key=lambda p:p.area)
        pt=largest.representative_point();label(pt.x,pt.y,name,1,'IND',sum(p.area for p in polys))
    print('Shared segments',rows[0][2],cnt,flush=True)

def records(path):
    r=shapefile.Reader(str(path),encodingErrors='replace')
    try:
        for sr in r.iterShapeRecords():
            if not sr.shape.shapeType:continue
            yield sh.geometry.shape(sr.shape.__geo_interface__),sr.record.as_dict()
    finally:r.close()

for code,r in catalog.items():
    for coords in rings(r):
        ls=sh.LineString(coords)
        for offset in [-360,0,360]:
            if ls.bounds[2]+offset>=-180 and ls.bounds[0]+offset<=180:
                line(translate(ls,xoff=offset) if offset else ls,0,code)
    lat,lon=r['anchor'];label(lon,lat,r['name'],0,code,r['span']*r['tall'])
print('Country outlines ready',flush=True)
for geom,r in records(CACHE/'adm1.zip'):
    if r['ADM0_A3'] not in ('IND','KAS'):line(geom,1,r['ADM0_A3'])
for geom,r in records(CACHE/'provinces.zip'):
    code=r['adm0_a3']
    if code in ('IND','KAS'):continue
    geom=max(parts(geom,{'Polygon'}),key=lambda p:p.area)
    p=geom.representative_point()
    label(p.x,p.y,r['name_en'] or r['name'],1,code,geom.area)

state_index={}
with zipfile.ZipFile(CACHE/'india.zip') as z:
    crs=z.read('district_nwic.prj').decode()
project=Transformer.from_crs(crs,'EPSG:4326',always_xy=True)
rows=[]
for geo,r in records(CACHE/'india.zip'):
    st=r['state_name'].replace('Arunanchal','Arunachal')
    state_index.setdefault(st,len(state_index)+1)
    rows.append((transform(project.transform,geo),r['district'], 'IND',st))
boundary_set(rows,True)
del rows
boundary_set([(g,r['NAMELSAD'],'USA','') for g,r in records(CACHE/'county.zip')])
def jsonrows(path):
    return json.loads(path.read_bytes())['features']
for country in gb:
    boundary_set([(sh.geometry.shape(f['geometry']),f['properties']['shapeName'],country,'') for f in jsonrows(CACHE/(country+'.json'))])
    m=json.loads((CACHE/(country+'-meta.json')).read_bytes())
    metadata[country]={k:m.get(k) for k in ['boundarySource','boundaryYearRepresented','boundaryLicense','licenseSource','boundaryID','simplifiedGeometryGeoJSON','admUnitCount']}
groups=defaultdict(list)
for f in jsonrows(CACHE/'nuts.json'):
    r=f['properties'];code=r['ISO3_CODE']
    groups[code].append((sh.geometry.shape(f['geometry']),r['NAME_LATN'] or r['NUTS_NAME'],code,''))
for rows in groups.values():boundary_set(rows)

manifest={str(level):sorted(i for lev,i in tiles if lev==level) for level in range(3)}
for (level,i),payload in tiles.items():
    out=json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode()
    (OUT/f'{level}-{i}.gz').write_bytes(gzip.compress(out,6,mtime=0))
(OUT/'manifest.json').write_text(json.dumps(manifest),'utf8')
(OUT/'sources.json').write_text(json.dumps(metadata,indent=2,ensure_ascii=False),'utf8')
print(len(tiles),'tiles',flush=True)


