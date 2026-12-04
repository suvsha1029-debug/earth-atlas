# Atlas Shader

[Open Atlas Shader](https://suvsha1029-debug.github.io/earth-atlas/) · [Open Terrain studio](https://suvsha1029-debug.github.io/earth-atlas/terraform.html)

Choose **Terraform** in the workbench, pick a country and open the terrain studio, or outline existing land with **Trace** or **Box** and choose **Sculpt here**. Double-click a new trace point to finish or an existing edge to cancel. To move land, preview a destination and confirm with **Place here**. Only an explicit country exchange moves both pieces.

Drag to sculpt, right-drag to orbit and scroll to zoom. **Level** flattens terrain to a chosen elevation. Click a climate reading for its map. Original shows unedited land at home at the same simulated time. Difference shows modified minus original. **Year** cycles through all months. **Show on globe** and **Back to globe** after editing apply the full terrain mesh to the atlas. On the globe, switch between Before, After and Change, choose a month or layer, and click land for a paired point reading. Snowfall shows the share of land receiving any snow during the simulated month. Snow water is the equivalent depth of melted snow. The hosted atlas and its edited terrain share one Three.js renderer. Satellite and Terrain reuse the global imagery, relief palette and light. Returning to the globe keeps the selected studio layer, colours and relief proportions. Landscape combines the regional NASA imagery with fine hillshading from Mapzen elevation tiles. Sculpting fades the original surface detail where the terrain changes. The extra shading loads progressively and leaves the simulation grid unchanged. [Terrain data credits](src/terrain-attribution.md) The editor retains each active piece’s undo history until you replace it or reload.

Atlas layers keep the applied edits. Satellite shows surface shading, lakes, estimated snowfall and a tint for changes in vegetation. Terrain maps the new elevations. Temperature is simulated air temperature. Vegetation is a monthly growth score from thermal suitability, precipitation relative to demand and tree cover. Cloud loop and forecasts still describe real geography.

Climate zones and aridity compare 12 simulated months at the source and destination. The mapped reference class travels with the piece. When the modeled classifications differ, the scenario adopts the new class. Change highlights differences from the reference. Aridity uses annual rain plus snow water divided by Hargreaves reference evapotranspiration. These estimates apply within the edited footprint. Uncalibrated inputs and threshold crossings can produce abrupt changes. [Climate classification](https://doi.org/10.1038/s41597-023-02549-6) · [FAO-56 equations 21 and 52](https://www.fao.org/4/x0490e/x0490e07.htm)

The monthly rain and snow estimates split an illustrative precipitation budget by mean temperature. Snow is expressed as melted water. Daily range is the simulated high minus low. Seasonal east–west winds approximate broad circulation belts. The model does not resolve storms, individual watersheds or global circulation feedbacks.

The weather is illustrative. Latitude, month, time of day and a sample of the upwind ocean determine incoming air. Moisture travels across the elevation grid, falls on rising slopes and diminishes downwind. Lakes and trees return moisture. Forest cover is generated for gameplay. Rain potential and habitat suitability are game scores. The workshop exaggerates relief and uses a local projection. The flight rotates both footprints on the sphere. [Outline sources and terms](src/country-sources.md) · [Three.js license](src/vendor/THREE-LICENSE.txt)

## Workbench comparisons

Navigate drags the camera. Select / exchange picks a source country or opens the trace and box tools. The country exchange preview shows the proposed placement before applying it. The solid gold outline follows committed terrain. A dashed line marks a vacated footprint. Terraform opens the sculpting tools. Each completed stroke is one undo step. Escape during a stroke cancels that stroke.

Place pin supports fixed geographic coordinates and attachments to a modeled terrain cell. For a geographic pin, each column samples the land occupying those coordinates in that scenario. An attached pin compares the same cell at its source and destination, using the same spherical rotation as the mesh. Pins last for the current page session. Outside modeled land, the inspector shows available GEBCO and published classification references. A dash marks an unavailable comparison. Vegetation estimates potential suitability on a 0–100 scale.

Wind and rainfall start off. Wind arrows follow the modeled east–west transport along the terrain grid, with length proportional to local speed up to 16 m/s. Terrain height, upwind slope, vegetation, season and coastal exposure affect speed. The rainfall overlay uses monthly liquid precipitation, with a continuous colour range up to 240 mm/month and adjustable opacity. Both layers follow the selected Before or After surface. The Difference view uses the selected metric’s change scale.

Monthly climate and annual classification run in a browser worker. Samples are cached by terrain revision, anchor, month and hour. Original terrain has its own cache entries. Brush previews update geometry during a drag. Releasing the brush submits a new terrain revision, and only the latest request may update the inspector. Class comparisons use twelve months of temperature, liquid rain and snow-water estimates. The original-world ocean sample supplies regional moisture. Vacated land is shown as scenario water. The model does not recompute global ocean circulation, sea depth or downwind weather outside the selected footprints.

Explore a NASA satellite globe by region. Switch between the Köppen–Geiger climate zones and the aridity index, then select a point to read its coordinates and classifications. The Data & guide panel lists the sources, periods and methods. The Global Aridity Index provider specifies non-commercial use.

**Weather** retrieves modelled current conditions and a three-day local forecast for the pin or camera centre. **Cloud loop** reads EUMETSAT’s WMS time dimension and plays up to four infrared satellite mosaics at three-hour intervals. Each frame shows its UTC time. The browser contacts the providers directly, so new forecasts and images appear between site deployments. These services require internet access. [Open-Meteo forecast API](https://open-meteo.com/en/docs) · [EUMETView](https://view.eumetsat.int/)

**Terrain** displays shaded, elevation-coloured GEBCO 2025 relief. Pin values average the terrain within a 0.1° cell. The hosted satellite view loads higher-resolution tiles with vector coastlines around the regional camera centre on WebGL devices. The tiles come from the 21,600 × 10,800 September 2004 NASA Blue Marble image. [GMT relief data](https://www.gebco.net/data-products-gridded-bathymetry-data/gebco2025-grid) · [NASA imagery](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/)

The weather API’s free service is for non-commercial use and prototyping. The aridity dataset also specifies non-commercial use. Each source retains its own terms. [Open-Meteo plans](https://open-meteo.com/en/pricing) · [Global Aridity Index](https://doi.org/10.6084/m9.figshare.7504448)

## GitHub Pages

GitHub Pages serves the root of the `main` branch. The entry point is `index.html`. The globe and terrain editor share the helix emblem from `src/helix.svg`. Their startup screens finish after the first usable rendered frame. Styles, JavaScript, the WebGL shader, satellite imagery, climate grids and legends live in `src`. Changes pushed to `main` deploy automatically.

## Development

Run `python -m http.server 8000` in the repository root and open [the local preview](http://localhost:8000/). To edit the page markup, change `src/atlas.html` or `src/terraform.html`, then run `python src/build.py` and commit the regenerated `index.html` and `terraform.html`. The builder also produces a standalone `Earth_Atlas.html` for offline use.
