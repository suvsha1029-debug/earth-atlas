import { climate, limit } from './sculpt-model.js?v=kernel1';

// Twelve monthly means; precipitation includes the water equivalent of snow.
export function koppen(t, p) {
    const cold = Math.min(...t),
        hot = Math.max(...t),
        mean = t.reduce((a, b) => a + b, 0) / 12;
    const annual = p.reduce((a, b) => a + b, 0);
    const warmNorth = t.slice(3, 9).reduce((a, b) => a + b, 0) >= 6 * mean;
    const summer = [],
        winter = [];
    for (let m = 0; m < 12; m++) ((m >= 3 && m < 9) === warmNorth ? summer : winter).push(p[m]);
    const share = summer.reduce((a, b) => a + b, 0) / (annual || 1);
    const threshold = 20 * mean + (share >= 0.7 ? 280 : share <= 0.3 ? 0 : 140);
    if (annual < threshold) return (annual < threshold / 2 ? 'BW' : 'BS') + (mean >= 18 ? 'h' : 'k');
    if (cold >= 18) return Math.min(...p) >= 60 ? 'Af' : Math.min(...p) >= 100 - annual / 25 ? 'Am' : 'Aw';
    if (hot <= 10) return hot > 0 ? 'ET' : 'EF';
    const drySummer = Math.min(...summer) < 40 && Math.min(...summer) < Math.max(...winter) / 3;
    const dryWinter = Math.min(...winter) < Math.max(...summer) / 10;
    const moisture =
        drySummer && dryWinter ? (share < 0.5 ? 's' : 'w') : drySummer ? 's' : dryWinter ? 'w' : 'f';
    const heat = hot >= 22 ? 'a' : t.filter((x) => x > 10).length >= 4 ? 'b' : cold < -38 ? 'd' : 'c';
    return (cold > 0 ? 'C' : 'D') + moisture + heat;
}
const rad = Math.PI / 180,
    days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// FAO-56 equations 21 and 52. Convert extraterrestrial radiation to mm/day.
function evap(latitude, m, t, range) {
    const phase = (2 * Math.PI * (15 + 30.44 * m)) / 365,
        decl = 0.409 * Math.sin(phase - 1.39);
    const sunset = Math.acos(limit(-Math.tan(latitude) * Math.tan(decl), -1, 1));
    const radiation =
        (1440 / Math.PI) *
        0.082 *
        (1 + 0.033 * Math.cos(phase)) *
        (sunset * Math.sin(latitude) * Math.sin(decl) +
            Math.cos(latitude) * Math.cos(decl) * Math.sin(sunset));
    return days[m] * 0.0023 * Math.max(t + 17.8, 0) * Math.sqrt(range) * radiation * 0.408;
}
export function annualZones(f, terrain, at, dem, kernel = null, series = null) {
    const months = series || days.map(
        (_, m) => climate(f, terrain, at, m, Array.isArray(dem) ? dem[m] : dem, 8, kernel).metrics,
    );
    const out = { climate: [], aridity: [] },
        t = [],
        p = [],
        turn = (at[0] - f.region.anchor[0]) * rad;
    for (let i = 0; i < f.land.length; i++)
        if (f.land[i]) {
            const lon = f.region.west + ((i % (f.cols + 1)) / f.cols) * f.region.span;
            const lat = (f.region.north - (Math.floor(i / (f.cols + 1)) / f.rows) * f.region.tall) * rad;
            const latitude = Math.asin(
                limit(
                    Math.sin(lat) * Math.cos(turn) +
                        Math.cos(lat) * Math.sin(turn) * Math.cos((lon - f.region.anchor[1]) * rad),
                    -1,
                    1,
                ),
            );
            let rain = 0,
                pet = 0;
            for (let m = 0; m < 12; m++) {
                t[m] = months[m].temp[i];
                p[m] = months[m].rain[i] + months[m].snow[i];
                rain += p[m];
                pet += evap(latitude, m, t[m], months[m].amplitude[i]);
            }
            out.climate[i] = koppen(t, p);
            const ratio = pet > 0 ? rain / pet : Infinity;
            out.aridity[i] =
                ratio < 0.05 ? 'HA' : ratio < 0.2 ? 'AR' : ratio < 0.5 ? 'SA' : ratio < 0.65 ? 'DS' : 'HU';
        }
    return out;
}
