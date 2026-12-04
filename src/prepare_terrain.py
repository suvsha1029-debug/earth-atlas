"""Render shaded SRTM15+ terrain and a point elevation grid (NumPy, Pillow, rasterio)."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import gettempdir
import numpy as np
import rasterio
import requests
from PIL import Image

root = Path(__file__).parent
cache = Path(gettempdir()) / "atlas-relief"
cache.mkdir(exist_ok=True)
z = np.zeros((3600, 7200), np.int16)
def tile(pair):
    row, col = pair
    name = ["N00", "S90"][row] + ["W180", "W090", "E000", "E090"][col] + ".earth_relief_03m_p.jp2"
    path = cache / name
    if not path.exists():
        response = requests.get("https://oceania.generic-mapping-tools.org/server/earth/earth_relief/earth_relief_03m_p/" + name, timeout=90)
        response.raise_for_status()
        path.write_bytes(response.content)
    with rasterio.open(path) as dataset:
        # GMT's data-server catalog specifies a 0.5 m scale for the packed grid.
        z[row*1800:(row+1)*1800, col*1800:(col+1)*1800] = np.rint(dataset.read(1)*0.5)
with ThreadPoolExecutor(4) as pool:
    list(pool.map(tile, [(r,c) for r in range(2) for c in range(4)]))
assert -12000 < z.min() < -5000 and 5000 < z.max() < 9000
levels = [-11000,-4500,-1,0,200,700,1500,3000,4500,6500]
colors = np.array([[6,19,37],[18,49,76],[77,133,148],[80,132,106],[123,155,109],[178,177,117],[190,154,104],[155,119,95],[190,178,168],[247,248,245]])
rgb = np.empty((*z.shape,3), np.uint8)
for start in range(0,len(z),100):
    stop = min(len(z),start+100)
    part = z[start:stop].astype('float32')
    dx = (np.roll(part,-1,axis=1)-np.roll(part,1,axis=1))/np.maximum(.12,np.cos(np.radians(90-(np.arange(start,stop)+.5)/20)))[:,None]
    dy = z[np.maximum(0,np.arange(start,stop)-1)].astype('float32') - z[np.minimum(3599,np.arange(start,stop)+1)].astype('float32')
    light = np.clip(1+(dx-dy)*.00068,.58,1.32)
    for k in range(3):
        rgb[start:stop,:,k] = np.clip(np.interp(part,levels,colors[:,k])*light,0,255)
Image.fromarray(rgb).save(root/'terrain.jpg',quality=91,subsampling=0)
small = np.rint(z.astype('float32').reshape(1800,2,3600,2).mean(axis=(1,3))).astype('int32')+12000
encoded = np.zeros((*small.shape,3),np.uint8)
encoded[:,:,0] = small//256
encoded[:,:,1] = small%256
Image.fromarray(encoded).save(root/'heights.png')

