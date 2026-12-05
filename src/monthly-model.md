# Monthly terrain experiment

Atlas Shader estimates the local response to edits during a typical month. It holds the large-scale weather pattern fixed. Values describe a grid cell or a latitude-weighted regional average. Snow is millimetres of melted water per month. A zero cannot rule out individual snowstorms.

## Inputs

NOAA Physical Sciences Laboratory distributes the 1991–2020 [NCEP/NCAR surface normals](https://psl.noaa.gov/thredds/catalog/Datasets/ncep.reanalysis.derived/surface_gauss/catalog.html), [model elevation](https://downloads.psl.noaa.gov/Datasets/ncep.reanalysis/surface_gauss/hgt.sfc.gauss.nc) and [GPCP v2.3 satellite and gauge precipitation](https://downloads.psl.noaa.gov/Datasets/gpcp/precip.mon.ltm.1991-2020.nc). Reanalysis combines observations with a numerical model. Neither source resolves streets or individual mountain valleys.

To rebuild the grids, save the GPCP file as gpcp.nc and elevation as hgt.nc alongside monthly air, tmax and tmin at 2 m and uwnd, vwnd and wspd at 10 m. Run `python src/prepare_pin_normals.py DIRECTORY --wind`. Precipitation is interpolated from 2.5° to the 94 × 192 Gaussian grid. At runtime, bilinear interpolation supplies local values and the monthly rate is multiplied by calendar days.

## Calculation

1. Sample the original coordinates for Before and destination coordinates for After. Keep the piece's original relief unless sculpted. Local mean temperature equals the regional mean minus 6.5 °C per kilometre above the model's elevation. Full added forest and lake cover subtract 1.8 and 0.8 °C respectively. These fixed coefficients are illustrative.
2. Use monthly eastward and northward wind vectors to sample changes in terrain height along a local straight line. For each linked edit, subtract the upstream height change from the downstream change at 24 distances, 6.25 to 293.75 km. Weight by (1 − distance / 300 km)², sum and divide by 8. For a moved piece, measure change against destination terrain. The model does not resolve new ocean circulation at vacated land.
3. Divide the combined height contrast by 1,800 m and multiply by the smaller of 1 and vector speed / 4 m/s. Limit the result E to ±1.1. Multiply historical precipitation by exp(E). Adding a ridge can increase precipitation upwind and reduce it downwind. Removing a ridge reverses that tendency. Monthly wind direction stays fixed. Local speed changes with E and tree cover.
4. Snow fraction varies linearly from 100% at −2 °C to zero at 4 °C monthly mean. Rain is the remainder. Daily temperature follows a cosine peaking at 14 h using the historical high–low range adjusted for exposure, trees and lakes. Vegetation and habitat are game scores.

The globe's Change view interpolates nearby rain, snow, wind speed and daily range on a half-degree grid. Pins sample the response directly. Outside the modeled reach, distant feedbacks are unknown. The direction and speed of individual storms, moisture conservation, snow accumulation, pressure fields and global ocean–atmosphere feedbacks are outside this model.

## Try June

Start with fresh terrain. The preset caps northern Indian highlands at 500 m, adds a southern Indian ridge up to 3,500 m above existing terrain, adds a Hungarian peak up to 3,200 m and levels part of the Russian Urals at 200 m. It leaves Himalayan terrain outside India's outline intact. Undo and reset act on the selected piece. Exchanges operate on their selected pair. Delhi shows the nearest studio grid cell to 28.61° N, 77.21° E.

## Scientific context

[Smith and Barstad](https://journals.ametsoc.org/view/journals/atsc/61/12/1520-0469_2004_061_1377_altoop_2.0.co_2.xml) describe the physics of mountain rainfall. Our distance weights and gains are gameplay assumptions. [Jennings and colleagues](https://www.nature.com/articles/s41467-018-03629-7) show why a fixed snow threshold is uncertain. [Boos and Kuang](https://www.nature.com/articles/nature08707) describe how mountain barriers influence the South Asian monsoon. Removing those barriers could change circulation beyond the reach of this experiment. [Delhi Safdarjung station normals](https://city.imd.gov.in/citywx/extreme/JUN/safdarjung2.htm) offer an independent baseline comparison. Agreement at one location cannot validate the hypothetical response.
