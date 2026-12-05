"""Pack NOAA PSL 1991–2020 NCEP/NCAR monthly normals. Requires netCDF4 and numpy.

Pass gpcp.nc (GPCP v2.3 1991–2020 normals) in the directory with NCEP files from
https://downloads.psl.noaa.gov/Datasets/ncep.reanalysis.derived/surface_gauss/
"""
from pathlib import Path
import sys

import numpy as np
from netCDF4 import Dataset


def pack(directory):
    blocks = []
    for stem in ("air.2m", "gpcp", "wspd.10m"):
        if stem == "gpcp":
            # GPCP v2.3 precip.mon.ltm.1991-2020.nc, interpolated to the wind grid.
            with Dataset(directory / "gpcp.nc") as ds:
                rain = ds["precip"][:]
                assert ds["precip"].units == "mm/day" and not np.ma.getmaskarray(rain).any()
                assert np.allclose(ds["lat"][:],np.arange(72)*2.5-88.75)
                assert np.allclose(ds["lon"][:],np.arange(144)*2.5+1.25)
                x = (np.arange(192)*1.875-1.25)/2.5
                y = np.clip((np.asarray(lat)+88.75)/2.5,0,71)
                u, v = x % 1, (y % 1)[:,None]
                c, r = np.floor(x).astype(int), np.floor(y).astype(int)
                a = np.asarray(rain)
                a = a[:,:,c]*(1-u)+a[:,:,(c+1)%144]*u
                a = a[:,r,:]*(1-v)+a[:,np.minimum(r+1,71),:]*v
                assert a.shape == (12,94,192) and np.isfinite(a).all() and a.max()<327
                blocks.append(np.rint(np.maximum(a,0)*100).astype("<i2").tobytes())
            continue
        with Dataset(directory / f"{stem}.mon.ltm.1991-2020.nc") as ds:
            field = ds[stem.split(".")[0]]
            values = field[:].squeeze()
            assert values.shape == (12, 94, 192) and not np.ma.getmaskarray(values).any()
            lat = ds["lat"][:]
            assert np.all(np.diff(lat) < 0) and np.allclose(ds["lon"][:], np.arange(192)*1.875)
            if not blocks:
                blocks.append(lat.astype("<f4").tobytes())
            else:
                assert lat.astype("<f4").tobytes() == blocks[0]
            if stem == "air.2m":
                assert field.units in ("K", "degK")
                values = (values - 273.15) * 10
            else:
                assert field.units == "m/s"
                values = values * 10
            assert np.isfinite(values).all() and np.abs(values).max() < 32767
            blocks.append(np.rint(values).astype("<i2").tobytes())
    Path(__file__).with_name("pin-normals.bin").write_bytes(b"".join(blocks))


def pack_wind(directory):
    """Same Gaussian grid, with hgt.sfc.gauss.nc from ncep.reanalysis/surface_gauss as hgt.nc."""
    def read(stem, key):
        with Dataset(directory / stem) as ds:
            assert np.all(np.diff(ds['lat'][:]) < 0)
            assert np.allclose(ds['lon'][:], np.arange(192)*1.875)
            data = ds[key][:]
            assert not np.ma.getmaskarray(data).any()
            return np.asarray(data)
    def monthly(key, level):
        return read(f'{key}.{level}.mon.ltm.1991-2020.nc', key)
    fields = [monthly('uwnd','10m') * 100, monthly('vwnd','10m') * 100,
              (monthly('tmax','2m') - monthly('tmin','2m')) * 10, read('hgt.nc','hgt')]
    data = np.concatenate(fields)
    assert data.shape == (37,94,192) and np.abs(data).max() < 32767
    Path(__file__).with_name('wind-normals.bin').write_bytes(np.rint(data).astype('<i2').tobytes())


if __name__ == "__main__":
    pack(Path(sys.argv[1]))
    if '--wind' in sys.argv:
        pack_wind(Path(sys.argv[1]))
