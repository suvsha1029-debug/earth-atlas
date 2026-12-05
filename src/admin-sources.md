# Atlas Shader administrative boundaries

On the original globe, zoom in to see countries, then states and provinces, then local divisions where available. Atlas tools → Explore boundaries opens example locations. Yellow-white strokes show countries, gold shows first-level divisions, and pale blue shows local or statistical regions. Labels use points inside features and give way to nearby labels at crowded scales. Map features are generalized for display. Terrain scenarios hide this reference overlay.

| Coverage | Source and use |
|---|---|
| India country outline | [Survey of India, Government of India](https://surveyofindia.gov.in/pages/outline-maps-of-india). The national outline follows the existing atlas convention. [Source details and product notice](country-sources.md). |
| India states, UTs and districts | The [National Water Data Portal district snapshot](https://nwdp.nwic.gov.in/dataset/district-boundary) supplies 733 district records and identifies the source agency as Survey of India. The atlas derives state and UT lines from shared district edges and state attributes. This snapshot can differ from today's reorganized districts. The portal labels the dataset “Other (Open)”. |
| Other countries, states and provinces | [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) country catalogue and 1:10m Admin 1 lines and names, public domain. Foreign internal lines are excluded from India's official footprint. |
| United States counties and county equivalents | [U.S. Census Bureau 2024 cartographic boundaries, 1:5m](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_5m.zip). Generalized for statistical maps. |
| European regional detail | [Eurostat GISCO NUTS 2024, level 3 and equivalent statistical regions, 1:3m](https://gisco-services.ec.europa.eu/distribution/v2/nuts/nuts-2024-files.html). © EuroGeographics for the administrative boundaries. These regions do not always correspond to local governments. The [GISCO conditions](https://ec.europa.eu/eurostat/web/gisco/geodata/statistical-units) permit non-commercial use and require attribution. |
| Central and South Asian district-level detail | [geoBoundaries gbOpen](https://www.geoboundaries.org/), ADM2. The dates, original producers, applicable licences and source file URLs for each country appear in the [source manifest](admin/sources.json). |

## Asian district sources

| Country | Represented year | Attribution and licence supplied with the dataset |
|---|---:|---|
| Kazakhstan | 2017 | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Wambacher. ODbL 1.0 |
| Kyrgyzstan | 2010 | geoBoundaries and Wikipedia, Districts of Kyrgyzstan. CC BY-SA 3.0 |
| Tajikistan | 2017 | © OpenStreetMap contributors, Wambacher. ODbL 1.0 |
| Turkmenistan | 2009 | CIESIN. CC BY-SA 3.0 |
| Uzbekistan | 2020 | OCHA ROCCA. CC BY 3.0 IGO |
| Afghanistan | 2014 | Afghanistan Information Management Services and Esri Disaster Response Program. Public domain |
| Bangladesh | 2020 | Bangladesh Bureau of Statistics and OCHA ROAP. CC BY 3.0 IGO |
| Bhutan | 2020 | OCHA ROAP. CC BY 3.0 IGO |
| Nepal | 2006 | Wikimedia Commons. Public domain |
| Pakistan | 2019 | Wikipedia. Public domain |
| Sri Lanka | 2017 | © OpenStreetMap contributors, Wambacher. ODbL 1.0 |

The atlas extracts shared interior edges, simplifies and tiles the linework, creates label points, and clips layers around India's national footprint. Each geographic dataset and its adapted data retain the source licence. The generated data are available in the [tile directory](admin/), and the [builder](prepare_admin.py) describes the transformations. Licence texts include [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) and [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/).

## Data preparation

Run `python fetch_admin.py DIRECTORY` and then `python prepare_admin.py DIRECTORY` from this source directory. Python dependencies are requests, NumPy, Shapely, pyshp and pyproj. Run `python build.py` to refresh the hosted entry point and the offline bundle. The C++ projector rebuild command is in [admin-project.cpp](admin-project.cpp).
