import { oceanFraction } from './sculpt-model.js?v=kernel1';
export function climateJobs(dem) {
    const worker = new Worker(new URL('./climate-worker.js?v=kernel1', import.meta.url), { type: 'module' });
    const requests = new Map(),
        fields = new WeakMap();
    let serial = 0,
        failed = false;
    worker.onmessage = ({ data: { id, value, error } }) => {
        const request = requests.get(id);
        if (!request) return;
        requests.delete(id);
        if (error) request.reject(Error(error));
        else request.resolve(value);
    };
    worker.onerror = () => {
        failed = true;
        for (const r of requests.values()) r.reject(Error('Climate worker unavailable'));
        requests.clear();
    };
    window.addEventListener('pagehide', () => worker.terminate(), { once: true });
    return (f, original, at, month, hour, annual = false) => {
        if (failed) return Promise.reject(Error('Climate worker unavailable'));
        if (!fields.has(f)) fields.set(f, new Map());
        const cache = fields.get(f),
            rev = original ? 'original' : f.version || 0;
        const key = [rev, ...at, annual ? 'annual' : month, annual ? 0 : hour].join('/');
        if (cache.has(key)) return cache.get(key);
        const job = new Promise((resolve, reject) => {
            const id = ++serial,
                {
                    land,
                    cols,
                    rows,
                    region: { span, tall, anchor, west, north },
                } = f;
            const region = { span, tall, anchor, west, north };
            const marine = annual
                ? Array.from({ length: 12 }, (_, m) => oceanFraction(region, at, m, dem))
                : oceanFraction(region, at, month, dem);
            const { height, forest, lake } = original ? f.original : f;
            requests.set(id, { resolve, reject });
            worker.postMessage({
                id,
                field: { region, cols, rows, land },
                terrain: { height, forest, lake },
                at,
                month,
                hour,
                marine,
                annual,
            });
        }).catch((e) => {
            cache.delete(key);
            throw e;
        });
        cache.set(key, job);
        if (cache.size > 12) cache.delete(cache.keys().next().value);
        return job;
    };
}
