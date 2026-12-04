# Earth Atlas

[Open Earth Atlas](https://suvsha1029-debug.github.io/earth-atlas/) · [Open Terrain studio](https://suvsha1029-debug.github.io/earth-atlas/terraform.html)

Choose a country and **Edit terrain in 3D**, or outline existing land with **Trace** or **Box** and choose **Sculpt here**. Double-click a new trace point to finish or an existing edge to cancel. To move land, preview a destination and confirm with **Place here**. Only an explicit country exchange moves both pieces.

Drag to sculpt, right-drag to orbit and scroll to zoom. **Level** flattens terrain to a chosen elevation. Click a climate reading for its map. Original shows unedited land at home at the same simulated time. Difference shows modified minus original. **Year** cycles through all months. **Show on globe** and **Back to globe** after editing apply the full terrain mesh to the atlas. On the globe, switch between Before, After and Change, choose a month or layer, and click land for a paired point reading. Snowfall shows the share of land receiving any snow during the simulated month. Snow water is the equivalent depth of melted snow. The hosted atlas and its edited terrain share one Three.js renderer. Satellite and Terrain reuse the global imagery, relief palette and light. Landscape uses the studio palette and height exaggeration. The editor retains each active piece’s undo history until you replace it or reload.

Atlas layers keep the applied edits. Satellite shows surface shading, lakes, estimated snowfall and a tint for changes in vegetation. Terrain maps the new elevations. Temperature is simulated air temperature. Vegetation is a monthly growth score from thermal suitability, precipitation relative to demand and tree cover. Cloud loop and forecasts still describe real geography.

Climate zones and aridity compare 12 simulated months at the source and destination. The mapped reference class travels with the piece. When the modeled classifications differ, the scenario adopts the new class. Change highlights differences from the reference. Aridity uses annual rain plus snow water divided by Hargreaves reference evapotranspiration. These estimates apply within the edited footprint. Uncalibrated inputs and threshold crossings can produce abrupt changes. [Climate classification](https://doi.org/10.1038/s41597-023-02549-6) · [FAO-56 equations 21 and 52](https://www.fao.org/4/x0490e/x0490e07.htm)

The monthly rain and snow estimates split an illustrative precipitation budget by mean temperature. Snow is expressed as melted water. Daily range is the simulated high minus low. Seasonal east–west winds approximate broad circulation belts. The model does not resolve storms, individual watersheds or global circulation feedbacks.

The weather is illustrative. Latitude, month, time of day and a sample of the upwind ocean determine incoming air. Moisture travels across the elevation grid, falls on rising slopes and diminishes downwind. Lakes and trees return moisture. Forest cover is generated for gameplay. Rain potential and habitat suitability are game scores. The workshop exaggerates relief and uses a local projection. The flight rotates both footprints on the sphere. [Outline sources and terms](src/country-sources.md) · [Three.js license](src/vendor/THREE-LICENSE.txt)

## World builder

**Exchange countries** moves two country-shaped pieces to each other’s geographic anchors. Their sizes and elevations travel with them. Choose **Both countries** for simulated weather, snow and mean elevation on each piece, or **Other country** to change the active view. Coordinates show the source and destination anchors, or the specific cell when you tap the moved land. India uses the Survey of India international boundary, including its island rings. The US includes Alaska and Hawaii. Other countries use Natural Earth’s main region and islands within eight degrees of the largest polygon. [Boundary sources and terms](src/country-sources.md) [Play a country exchange](https://suvsha1029-debug.github.io/earth-atlas/#country-exchange) · [Natural Earth country data](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries-2/)

**Trace a cut** accepts a custom outline drawn on the globe or entered as latitude and longitude points. Close-up terrain and climate layers use filled contour bands and vector coastlines. **SVG map** opens the flat vector rendering in the editor. D3 Array and D3 Contour are bundled with their ISC licenses in `src/vendor`. To regenerate the exchange geometries, run `python src/prepare_countries.py` with pyshp, Shapely and NumPy.

**Cut a box** takes two corners, then immediately asks where to drop the cutout. Tap the destination or choose **Drop in the Arctic**. The climate panel opens on arrival. Scrub a month, play the year, paint snow, temperature, rain or relief onto the terrain, and tap a cell for its values. The **China → Arctic** example takes an irregular example cut from a 2° by 2° window in central China to the Arctic Ocean. [Play China → Arctic](https://suvsha1029-debug.github.io/earth-atlas/#china-arctic)

The seasonal simulation carries snow from one month into the next. Snowfall adds cover, warm air melts it, and reflective cover cools the surface in sunlight. Two warm-up years establish the starting snow state. Temperature and cover are area-weighted, rain is relative, and three-day weather spells are hypothetical. Custom destinations automatically request NASA POWER inputs and use an illustrative seasonal curve while offline. The Arctic example bundles monthly NASA POWER averages for 1991–2020. Its coefficients describe a game model. [NASA POWER](https://power.larc.nasa.gov/docs/services/api/) · [NSIDC snow science](https://nsidc.org/learn/parts-cryosphere/snow/science-snow)

**Surprise me** draws a new piece of land and chooses a destination. **Play on Earth** flies the cutout across the globe. Use **Skip flight** to jump to its destination. The preview and globe share a vector coastline mask, smoothly shaded terrain, satellite texture and 200 m elevation contours. Numerical readouts come from the sampled cells. [Natural Earth land outlines](https://www.naturalearthdata.com/downloads/50m-physical-vectors/50m-land/)

Choose **Move or swap land** to start. **Move this land** sends an existing cutout to a new destination. Both cutting and dropping accept coordinates. Raise a ridge or lower a pass, change the map to temperature or rain potential, and use **Play on Earth** to visit the cleared source and its destination. **My versions** stores independent snapshots on this device. **Atlas tools** opens the map layers, weather, terrain editor and snow experiment. [Open World builder](https://suvsha1029-debug.github.io/earth-atlas/#world-builder)

The starter move places Gujarat in the Arabian Sea at 14° N, 63° E. Its Natural Earth outline selects cell centres from the GEBCO elevation grid. Custom boxes select positive-elevation cells. A rigid rotation transfers the footprint on the atlas sphere and carries each cell's original height. The spherical area calculation uses each cell’s four corners in the source and destination frames. This grid representation approximates the coastline and does not measure administrative land area. [Natural Earth Admin 1](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/)

The preset includes NASA POWER monthly climate for 1991–2020 and daily weather inputs for July 15–17, 2024. For custom moves, **Load local climate** retrieves the same series at both centres. Until loaded, the game uses a labelled illustrative seasonal curve. The model applies a lapse rate, releases moisture with distance and rising terrain, and restores moisture over the sea. Snowpack, erosion and weather-system feedback are outside its scope. Run `python src/prepare_island.py` with pyshp and shapely to rebuild the bundled mask and climate inputs. The game runs in the browser without these Python dependencies. [NASA POWER API](https://power.larc.nasa.gov/docs/services/api/)

Explore a NASA satellite globe by region. Switch between the Köppen–Geiger climate zones and the aridity index, then select a point to read its coordinates and classifications. The Data & guide panel lists the sources, periods and methods. The Global Aridity Index provider specifies non-commercial use.

**Weather** retrieves modelled current conditions and a three-day local forecast for the pin or camera centre. **Cloud loop** reads EUMETSAT’s WMS time dimension and plays up to four infrared satellite mosaics at three-hour intervals. Each frame shows its UTC time. The browser contacts the providers directly, so new forecasts and images appear between site deployments. These services require internet access. [Open-Meteo forecast API](https://open-meteo.com/en/docs) · [EUMETView](https://view.eumetsat.int/)

**Terrain** displays shaded, elevation-coloured GEBCO 2025 relief. Pin values average the terrain within a 0.1° cell. The hosted satellite view loads a higher-resolution tile around the regional camera centre on WebGL devices. The tiles come from the 21,600 × 10,800 September 2004 NASA Blue Marble image. [GMT relief data](https://www.gebco.net/data-products-gridded-bathymetry-data/gebco2025-grid) · [NASA imagery](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/)

## Terrain lab

Open **Terrain lab** for a rotatable Himalayan sample, or choose **Select a box on the globe** and pick opposite corners. Change the ridge, dome or plateau height, compare the original and edited geometry, then place the patch back on the globe. The display exaggeration is independent of the edit in metres. The browser stores one scenario locally. **Restore original terrain** removes it.

The editor samples the GEBCO Compilation Group (2025) grid at 0.1°. GEBCO permits copying, adaptation, publication and commercial use with source acknowledgement. All edited terrain is illustrative. Live weather and long-term climate classes describe the real location. [Dataset DOI](https://doi.org/10.5285/37c52e96-24ea-67ce-e063-7086abc05f29) · [GEBCO reuse terms](https://www.gebco.net/data-products/gridded-bathymetry/terms-of-use)

The weather API’s free service is for non-commercial use and prototyping. The aridity dataset also specifies non-commercial use. Each source retains its own terms. [Open-Meteo plans](https://open-meteo.com/en/pricing) · [Global Aridity Index](https://doi.org/10.6084/m9.figshare.7504448)

## Asir snow experiment

Move a 316 × 334 km sample of the Asir highlands to coastal Norway. Compare the same slopes before and after rotating the terrain, lowering a broad pass, changing month or reducing moisture. Click a cell to see the terrain and the moisture left along its wind path. The threshold and colour scales are shared between runs. The globe button places the simulated surface at the selected destination. [Open the snow experiment](https://suvsha1029-debug.github.io/earth-atlas/#snow-study)

The experiment uses GEBCO elevation and monthly Gizan and Vigra station normals. Its moisture budget and snow potential are in relative units. The incoming-wind boundary is adjustable because the choice affects how much moisture reaches each slope. The experiment does not calculate snowfall depth or snowpack.

## GitHub Pages

GitHub Pages serves the root of the `main` branch. The entry point is `index.html`. Styles, JavaScript, the WebGL shader, satellite imagery, climate grids and legends live in `src`. Changes pushed to `main` deploy automatically.

## Development

Run `python -m http.server 8000` in the repository root and open [the local preview](http://localhost:8000/). To edit the page markup, change `src/atlas.html`, then run `python src/build.py` and commit the regenerated `index.html`. The builder also produces a standalone `Earth_Atlas.html` for offline use.
