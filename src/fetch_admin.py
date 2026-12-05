"""Cache the inputs used by prepare_admin.py, including pinned geoBoundaries snapshots."""
import json
import sys
from pathlib import Path
import requests

root=Path(__file__).resolve().parent
cache=Path(sys.argv[1])
cache.mkdir(parents=True,exist_ok=True)
urls={
    'adm1.zip':'https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_admin_1_states_provinces_lines.zip',
    'provinces.zip':'https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_admin_1_states_provinces.zip',
    'india.zip':'https://nwdp.nwic.gov.in/dataset/6c1af675-1dec-4927-882c-c1ba9d73f76b/resource/afc566a0-b3ff-4562-af8d-4f0a908670f7/download/district_nwic_shp.zip',
    'county.zip':'https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_5m.zip',
    'nuts.json':'https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_03M_2024_4326_LEVL_3.geojson'
}
for code,source in json.loads((root/'admin/sources.json').read_text('utf8')).items():
    (cache/(code+'-meta.json')).write_text(json.dumps(source),'utf8')
    urls[code+'.json']=source['simplifiedGeometryGeoJSON']
for name,url in urls.items():
    dest=cache/name
    if dest.exists():continue
    r=requests.get(url,timeout=150)
    r.raise_for_status()
    dest.write_bytes(r.content)

