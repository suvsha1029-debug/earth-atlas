# Earth Atlas

[Open the live atlas](https://suvsha1029-debug.github.io/earth-atlas/)

Explore a NASA satellite globe by region. Switch between the Köppen–Geiger climate zones and the aridity index, then select a point to read its coordinates and classifications. The Data & guide panel lists the sources, periods and methods. The Global Aridity Index provider specifies non-commercial use.

## Publishing

GitHub Pages serves the root of the `main` branch. The entry point is `index.html`. Styles, JavaScript, the WebGL shader, satellite imagery, climate grids and legends live in `src`. Changes pushed to `main` deploy automatically.

## Development

Run `python -m http.server 8000` in the repository root and open [the local preview](http://localhost:8000/). To edit the page markup, change `src/atlas.html`, then run `python src/build.py` and commit the regenerated `index.html`. The builder also produces a standalone `Earth_Atlas.html` for offline use.
