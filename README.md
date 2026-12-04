# Earth Atlas

[Open the live atlas](https://suvsha1029-debug.github.io/earth-atlas/)

Explore a NASA satellite globe by region. Switch between the Köppen–Geiger climate zones and the aridity index, then select a point to read its coordinates and classifications. The Data & guide panel lists the sources, periods and methods. The Global Aridity Index provider specifies non-commercial use.

**Weather** retrieves modelled current conditions and a three-day local forecast for the pin or camera centre. **Cloud loop** reads EUMETSAT’s WMS time dimension and plays up to four infrared satellite mosaics at three-hour intervals. Each frame shows its UTC time. The browser contacts the providers directly, so new forecasts and images appear between site deployments. These services require internet access. [Open-Meteo forecast API](https://open-meteo.com/en/docs) · [EUMETView](https://view.eumetsat.int/)

**Terrain** displays shaded, elevation-coloured SRTM15+ v2.7 relief. Pin values average the terrain within a 0.1° cell. The hosted satellite view loads a higher-resolution tile around the regional camera centre on WebGL devices. The tiles come from the 21,600 × 10,800 September 2004 NASA Blue Marble image. [GMT relief data](https://www.generic-mapping-tools.org/remote-datasets/earth-relief.html) · [NASA imagery](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/)

## Publishing

GitHub Pages serves the root of the `main` branch. The entry point is `index.html`. Styles, JavaScript, the WebGL shader, satellite imagery, climate grids and legends live in `src`. Changes pushed to `main` deploy automatically.

## Development

Run `python -m http.server 8000` in the repository root and open [the local preview](http://localhost:8000/). To edit the page markup, change `src/atlas.html`, then run `python src/build.py` and commit the regenerated `index.html`. The builder also produces a standalone `Earth_Atlas.html` for offline use.
