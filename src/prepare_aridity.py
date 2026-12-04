"""Sample the Global-AI v3.1 annual raster at the centers of 0.1 degree cells."""
import concurrent.futures, io, struct, tempfile, time, zipfile, zlib
from pathlib import Path
import requests
import numpy as np
import rasterio
from rasterio.transform import from_bounds
from rasterio.warp import reproject, Resampling
from PIL import Image

url = 'https://ndownloader.figshare.com/files/56300327'
tmp = Path(tempfile.gettempdir()) / 'atlas-ai-v31'
tmp.mkdir(exist_ok=True)
def get(start, end):
    for attempt in range(5):
        try:
            res=requests.get(url, headers={'Range':f'bytes={start}-{end}'}, timeout=120)
            res.raise_for_status()
            assert res.headers['Content-Range'].startswith(f'bytes {start}-{end}/')
            return res.content
        except Exception:
            if attempt == 4: raise
            time.sleep(1+attempt)

total=645783906
tail_size=65536
tail=get(total-tail_size,total-1)
member=next(m for m in zipfile.ZipFile(io.BytesIO(tail)).infolist() if m.filename.endswith('/ai_v31_yr.tif'))
offset=member.header_offset+total-tail_size
header=get(offset,offset+29)
start=offset+30+sum(struct.unpack_from('<HH',header,26))
end=start+member.compress_size
step=4*1024*1024
def part(i):
    p=tmp/f'{i}.part'
    length=min(step,end-i)
    if not p.exists() or p.stat().st_size!=length:p.write_bytes(get(i,i+length-1))
    return p
decoder=zlib.decompressobj(-15)
checksum=0
with concurrent.futures.ThreadPoolExecutor(10) as pool, (tmp/'annual.tif').open('wb') as out:
    for path in pool.map(part,range(start,end,step)):
        block=decoder.decompress(path.read_bytes())
        checksum=zlib.crc32(block,checksum)
        out.write(block)
assert checksum==member.CRC
with rasterio.open(tmp/'annual.tif') as src:
    print(src.bounds,src.nodata,src.dtypes,flush=True)
    data=np.full((1800,3600),-1,dtype='int32')
    reproject(rasterio.band(src,1),data,dst_crs='EPSG:4326',dst_transform=from_bounds(-180,-90,180,90,3600,1800),dst_nodata=-1,resampling=Resampling.nearest)
ids=np.where(data<=0,0,1+np.searchsorted([500,2000,5000,6500],data,side='right')).astype('uint8')
Image.fromarray(ids).save(Path(__file__).with_name('aridity.png'))
print(np.unique(ids,return_counts=True))


