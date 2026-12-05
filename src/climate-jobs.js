// A time-of-day change only shifts temperature. Reuse the monthly wind and water solution.
function atHour(value, hour) {
    const phase = Math.cos(((hour - 14) * Math.PI) / 12) / 2;
    const temp = value.metrics.mean.map((t, i) => t + phase * value.metrics.amplitude[i]);
    return {
        ...value,
        temp,
        metrics: { ...value.metrics, temp },
        means: { ...value.means, temp: value.means.mean + phase * value.means.amplitude },
    };
}
export function climateJobs(normals) {
    const worker = new Worker(new URL('./climate-worker.js?v=monthly1', import.meta.url), { type: 'module' });
    worker.postMessage({ normals });
    let worldRevision = 0;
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
    function calculate(f, original, at, month, hour, annual = false) {
        if (failed) return Promise.reject(Error('Climate worker unavailable'));
        if (!fields.has(f)) fields.set(f, new Map());
        const cache = fields.get(f),
            rev = original ? 'original' : f.version || 0;
        const key = [rev, original ? 0 : worldRevision, ...at, annual ? 'annual' : month].join('/');
        const result = (job) => (annual ? job : job.then((value) => atHour(value, hour)));
        if (cache.has(key)) return result(cache.get(key));
        const job = new Promise((resolve, reject) => {
            const id = ++serial,
                {
                    land,
                    cols,
                    rows,
                    region: { span, tall, anchor, west, north },
                } = f;
            const region = { span, tall, anchor, west, north };
            const { height, forest, lake } = original ? f.original : f;
            requests.set(id, { resolve, reject });
            worker.postMessage({
                id,
                field: { region, cols, rows, land },
                terrain: { height, forest, lake, originalForest: f.original.forest },
                at,
                month,
                hour,
                original,
                annual,
            });
        }).catch((e) => {
            cache.delete(key);
            throw e;
        });
        cache.set(key, job);
        if (cache.size > 12) cache.delete(cache.keys().next().value);
        return result(job);
    }
    let overlayKey,
        overlayJob,
        sent = false;
    calculate.overlay = (month, dem, scales, layer) => {
        const keys = ['rain', 'snow', 'flow', 'amplitude'];
        if (!keys.includes(layer)) return null;
        if (failed) return Promise.reject(Error('Climate worker unavailable'));
        const key = worldRevision + '/' + month;
        if (key !== overlayKey) {
            overlayKey = key;
            overlayJob = new Promise((resolve, reject) => {
                const id = ++serial;
                requests.set(id, { resolve, reject });
                const background = sent
                    ? null
                    : Float32Array.from({ length: 720 * 360 }, (_, i) =>
                          Math.max(0, dem(89.75 - Math.floor(i / 720) / 2, (i % 720) / 2 - 179.75)),
                      );
                worker.postMessage({
                    id,
                    month,
                    background,
                    overlay: Object.fromEntries(keys.map((k) => [k, scales[k][4]])),
                });
                sent = true;
            }).catch((e) => {
                overlayKey = null;
                throw e;
            });
        }
        return overlayJob.then((pixels) => ({ pixels, band: keys.indexOf(layer) }));
    };
    calculate.world = (patches) => {
        worldRevision++;
        worker.postMessage({ patches });
    };
    return calculate;
}
