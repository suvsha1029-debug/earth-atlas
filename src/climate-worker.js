import { climate } from './sculpt-model.js?v=bench1';
import { annualZones } from './sculpt-zones.js?v=bench1';
self.onmessage = ({ data }) => {
    const { id, field, terrain, at, month, marine, hour, annual } = data;
    try {
        const value = annual
            ? annualZones(field, terrain, at, marine)
            : climate(field, terrain, at, month, marine, hour);
        self.postMessage({ id, value });
    } catch (error) {
        self.postMessage({ id, error: String(error) });
    }
};
