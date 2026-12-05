import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadNormals, point, nativeRidge, ridgeJS } from '../src/monthly-response.js';

globalThis.fetch = async (url) => new Response(await readFile(url));
const data = await loadNormals();
const ridge = nativeRidge(
    await WebAssembly.compile(await readFile(new URL('../src/ridge.wasm', import.meta.url))),
);
const delhi = (z) => point(data, [28.61, 77.21], z, 5, 12);
const baseline = delhi(219),
    summit = delhi(6219);
assert(baseline.rain > 55 && baseline.rain < 110 && baseline.mean > 30 && baseline.mean < 38);
assert.equal(baseline.snow, 0);
assert(summit.snow > 0);
assert(Math.abs(baseline.mean - summit.mean - 39) < 1e-8);
assert(Math.abs(summit.rain + summit.snow - baseline.rain) < 1e-8);
for (let month = 0; month < 12; month++) {
    assert.deepEqual(point(data, [20, 180], 0, month, 0), point(data, [20, -180], 0, month, 0));
    assert(Number.isFinite(point(data, [90, 0], 0, month, 12).rain));
}
// Uniform westerly flow over a new, symmetric north-south ridge.
const n = 94 * 192;
data.wind.fill(400, 0, n);
data.wind.fill(0, 12 * n, 13 * n);
const p = {
    anchor: [0, 0],
    at: [0, 0],
    north: 1,
    west: -0.5,
    tall: 2,
    span: 1,
    w: 3,
    h: 3,
    dz: new Float32Array([0, 2000, 0, 0, 2000, 0, 0, 2000, 0]),
};
const gain = (lon, fn = ridge) => point(data, [0, lon], 0, 0, 8, [p], 0, 0, fn).exposure;
assert(gain(-1) > 0 && gain(1) < 0);
assert(Math.abs(gain(-1) - gain(-1, ridgeJS)) < 1e-8);
assert.equal(gain(4), 0);
data.wind.fill(-400, 0, n);
assert(gain(-1) < 0 && gain(1) > 0);
console.log('Monthly normals, snow, ridge response, wind reversal and WASM parity passed.');
