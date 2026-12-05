import { climate } from './sculpt-model.js?v=kernel1';
import { annualZones } from './sculpt-zones.js?v=kernel1';
import { loadClimateKernel } from './climate-wasm.js';
const ready = loadClimateKernel().catch(() => null);
self.onmessage = async ({ data }) => {
    const { id, field, terrain, at, month, marine, hour, annual } = data;
    try {
        const kernel = await ready;
        const value = annual
            ? annualZones(field, terrain, at, marine, kernel)
            : climate(field, terrain, at, month, marine, hour, kernel);
        const buffers = annual ? [] : [...new Set([value.rain, ...Object.values(value.metrics)].map(a => a.buffer))];
        self.postMessage({ id, value }, buffers);
    } catch (error) {
        self.postMessage({ id, error: String(error) });
    }
};
