"""Pack NOAA PSL 1991–2020 NCEP/NCAR monthly normals. Requires netCDF4 and numpy.

Pass the directory containing the three original .nc files from
https://downloads.psl.noaa.gov/Datasets/ncep.reanalysis.derived/surface_gauss/
"""
from pathlib import Path
import sys

import numpy as np
from netCDF4 import Dataset


def pack(directory):
    blocks = []
    for stem in ("air.2m", "prate.sfc", "wspd.10m"):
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
            elif stem == "prate.sfc":
                assert field.units.lower() == "kg/m^2/s"
                values = values * 86400 * 100  # hundredths of a millimetre per day
            else:
                assert field.units == "m/s"
                values = values * 10
            assert np.isfinite(values).all() and np.abs(values).max() < 32767
            blocks.append(np.rint(values).astype("<i2").tobytes())
    Path(__file__).with_name("pin-normals.bin").write_bytes(b"".join(blocks))


if __name__ == "__main__":
    pack(Path(sys.argv[1]))
