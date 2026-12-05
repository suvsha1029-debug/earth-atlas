import { climate } from './sculpt-model.js?v=kernel1';
import { annualZones } from './sculpt-zones.js?v=monthly1';
import { loadClimateKernel } from './climate-wasm.js';
import { simulate, point, nativeRidge, ridgeJS } from './monthly-response.js';
let background,
    normals,
    patches = [],
    legacy;
const ridgeReady = fetch(new URL('./ridge.wasm', import.meta.url))
    .then((r) => r.arrayBuffer())
    .then((bytes) => WebAssembly.compile(bytes))
    .then(nativeRidge)
    .catch(() => ridgeJS);
self.onmessage = async ({ data }) => {
    if (data.normals) {
        normals = data.normals;
        return;
    }
    if (data.patches) {
        patches = data.patches;
        return;
    }
    const { id, field, terrain, at, month, marine, hour, annual } = data;
    try {
        let value;
        if (normals) {
            const world = data.original ? [] : patches;
            const ridge = await ridgeReady;
            if (data.overlay) {
                background = data.background || background;
                const pixels = new Uint8Array(background.length * 4).fill(128);
                const bands = Object.entries(data.overlay);
                for (let i = 0; i < background.length; i++) {
                    const loc = [89.75 - Math.floor(i / 720) / 2, (i % 720) / 2 - 179.75];
                    const b = point(normals, loc, background[i], month, 8, world, 0, 0, ridge);
                    if (!b.exposure) continue;
                    const a = point(normals, loc, background[i], month, 8);
                    bands.forEach(([key, scale], k) => {
                        pixels[4 * i + k] =
                            128 + Math.round(127 * Math.max(-1, Math.min(1, (b[key] - a[key]) / scale)));
                    });
                }
                self.postMessage({ id, value: pixels }, [pixels.buffer]);
                return;
            }
            const run = (m) => simulate(normals, field, terrain, at, m, 8, world, ridge);
            if (annual) {
                const series = Array.from({ length: 12 }, (_, m) => {
                    const { mean: temp, rain, snow, amplitude } = run(m).metrics;
                    return { temp, rain, snow, amplitude };
                });
                value = annualZones(field, terrain, at, null, null, series);
            } else value = run(month);
        } else {
            const kernel = await (legacy ??= loadClimateKernel().catch(() => null));
            value = annual
                ? annualZones(field, terrain, at, marine, kernel)
                : climate(field, terrain, at, month, marine, hour, kernel);
        }
        const buffers = annual
            ? []
            : [
                  ...new Set(
                      [value.rain, value.bearing, value.localAngle, ...Object.values(value.metrics)]
                          .filter(Boolean)
                          .map((a) => a.buffer),
                  ),
              ];
        self.postMessage({ id, value }, buffers);
    } catch (error) {
        self.postMessage({ id, error: String(error) });
    }
};
