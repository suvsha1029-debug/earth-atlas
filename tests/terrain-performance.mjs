import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { climate } from '../src/sculpt-model.js';
import { annualZones } from '../src/sculpt-zones.js';
import { loadClimateKernel } from '../src/climate-wasm.js';
import { terrainPicker } from '../src/terrain-picker.js';
import * as T from '../src/vendor/three.module.min.js';

const bytes = await readFile(new URL('../src/climate-kernel.wasm', import.meta.url));
const kernel = await loadClimateKernel('data:application/wasm;base64,' + bytes.toString('base64'));
// Reuse the same worker memory across different sizes, locations and water masks.
for (const cols of [19, 151, 23]) {
    const rows = cols + 7,
        count = (rows + 1) * (cols + 1);
    const field = {
        rows,
        cols,
        land: Uint8Array.from({ length: count }, (_, i) => +(cols !== 23 && i % 7 < 5)),
        region: { anchor: [45, 177], west: 168, north: 50, span: 18, tall: 10 },
    };
    const terrain = {
        height: Float32Array.from(field.land, (_, i) => 2000 + 2300 * Math.sin(i / 13)),
        forest: Float32Array.from(field.land, (_, i) => (i % 13) / 13),
        lake: Float32Array.from(field.land, (_, i) => (i % 11) / 11),
    };
    for (const [lat, month, marine] of [
        [-48, 6, 1],
        [82, 11, 0.12],
        [0, 1, 0.46],
    ]) {
        const args = [field, terrain, [lat, -175], month, marine, 7.5];
        const js = climate(...args),
            wasm = climate(...args, kernel);
        assert.deepEqual(wasm, js);
        if (cols === 19) {
            const annual = [field, terrain, [lat, -175], Array(12).fill(marine)];
            assert.deepEqual(annualZones(...annual, kernel), annualZones(...annual));
        }
    }
}

// The pruned search must return exactly the same hit even after a vertex edit.
const cols = 49,
    rows = 35;
const geometry = new T.PlaneGeometry(7, 5, cols, rows).rotateX(-Math.PI / 2);
const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ side: T.DoubleSide }));
mesh.position.set(1, 2, 3);
mesh.rotation.y = 0.42;
mesh.updateMatrixWorld();
const pick = terrainPicker(mesh, cols, rows);
for (const scale of [0, 1, 0.3]) {
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, scale * Math.sin(i / 22));
    p.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    for (let i = 0; i < 60; i++) {
        const ray = new T.Raycaster(
            new T.Vector3(-3 + i * 0.14, 5, Math.sin(i) * 3 + 3),
            new T.Vector3(0.1, -1, 0.4).normalize(),
        );
        assert.deepEqual(
            pick(ray).map((h) => h.faceIndex),
            ray.intersectObject(mesh).map((h) => h.faceIndex),
        );
        assert.deepEqual(geometry.drawRange, { start: 0, count: Infinity });
    }
}
console.log(
    'Climate metrics, annual classifications and terrain picking match their reference implementations.',
);
