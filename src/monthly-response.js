// Monthly perturbations to NCEP/NCAR climatology. See monthly-model.md for assumptions.
const rad = Math.PI / 180,
    size = 94 * 192;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
const days = [31, 28 + 8 / 30, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export async function loadNormals() {
    async function get(name, length) {
        const r = await fetch(new URL(name, import.meta.url));
        if (!r.ok) throw Error('Monthly climate data unavailable');
        const data = await r.arrayBuffer();
        if (data.byteLength !== length) throw Error('Incomplete monthly climate data');
        return data;
    }
    const [base, wind] = await Promise.all([
        get('pin-normals.bin?v=gpcp1', 376 + 36 * size * 2),
        get('wind-normals.bin', 37 * size * 2),
    ]);
    return {
        lat: new Float32Array(base, 0, 94),
        base: new Int16Array(base, 376),
        wind: new Int16Array(wind),
    };
}

function normal(data, lat, lon, m) {
    const { lat: ys, base, wind } = data;
    let r = clamp(Math.floor((ys[0] - lat) / 1.905), 0, 92);
    while (r > 0 && lat > ys[r]) r--;
    while (r < 92 && lat < ys[r + 1]) r++;
    const v = clamp((ys[r] - lat) / (ys[r] - ys[r + 1]));
    const x = (((lon % 360) + 360) % 360) / 1.875,
        c = Math.floor(x),
        u = x - c;
    function sample(a, k) {
        const i = k * size + r * 192 + c,
            j = i + (c === 191 ? -191 : 1);
        return (a[i] * (1 - u) + a[j] * u) * (1 - v) + (a[i + 192] * (1 - u) + a[j + 192] * u) * v;
    }
    return {
        temp: sample(base, m) / 10,
        precip: (sample(base, 12 + m) * days[m]) / 100,
        speed: sample(base, 24 + m) / 10,
        east: sample(wind, m) / 100,
        north: sample(wind, 12 + m) / 100,
        range: sample(wind, 24 + m) / 10,
        z: sample(wind, 36),
    };
}

// Third component is the clockwise turn of local north after rigid rotation.
export function rotate(lat, lon, a, b) {
    if (a[0] === b[0] && a[1] === b[1]) return [lat, lon, 0];
    const p = lat * rad,
        l = (lon - a[1]) * rad,
        t = (b[0] - a[0]) * rad;
    const x = Math.cos(p) * Math.cos(l),
        z = Math.sin(p);
    return [
        Math.asin(clamp(z * Math.cos(t) + x * Math.sin(t), -1, 1)) / rad,
        wrap(b[1] + Math.atan2(Math.cos(p) * Math.sin(l), x * Math.cos(t) - z * Math.sin(t)) / rad),
        Math.atan2(Math.sin(t) * Math.sin(l), Math.cos(p) * Math.cos(t) - z * Math.cos(l) * Math.sin(t)),
    ];
}

export function cellPosition(f, i, at) {
    const r = f.region,
        w = f.cols + 1;
    return rotate(
        r.north - (Math.floor(i / w) * r.tall) / f.rows,
        r.west + ((i % w) * r.span) / f.cols,
        r.anchor,
        at,
    );
}

export function patchFor(f, at, dem) {
    const { west, north, span, tall, anchor } = f.region;
    const moved = at.some((v, j) => v !== anchor[j]);
    const dz = new Float32Array(f.land.length);
    for (let i = 0; i < dz.length; i++)
        if (f.land[i]) {
            const old = moved ? Math.max(0, dem(...cellPosition(f, i, at))) : f.original.height[i];
            dz[i] = f.height[i] - old;
        }
    if (!dz.some(Boolean)) return null;
    return { west, north, span, tall, anchor, at, w: f.cols + 1, h: f.rows + 1, dz };
}

export function ridgeJS(p, x, y, dx, dy) {
    const { w, h, dz } = p;
    function z(x, y) {
        if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 0;
        const c = Math.floor(x),
            r = Math.floor(y),
            u = x - c,
            v = y - r,
            i = r * w + c;
        return (dz[i] * (1 - u) + dz[i + 1] * u) * (1 - v) + (dz[i + w] * (1 - u) + dz[i + w + 1] * u) * v;
    }
    let sum = 0;
    for (let i = 0; i < 24; i++) {
        const d = (i + 0.5) * 12.5;
        sum += (1 - d / 300) ** 2 * (z(x + d * dx, y + d * dy) - z(x - d * dx, y - d * dy));
    }
    return sum / 8;
}

export function nativeRidge(module) {
    const instances = new WeakMap();
    return (p, x, y, dx, dy) => {
        if (!instances.has(p)) {
            const api = new WebAssembly.Instance(module).exports;
            const bytes = api.__heap_base.value + p.dz.byteLength;
            if (bytes > api.memory.buffer.byteLength)
                api.memory.grow(Math.ceil((bytes - api.memory.buffer.byteLength) / 65536));
            new Float32Array(api.memory.buffer, api.__heap_base.value, p.dz.length).set(p.dz);
            instances.set(p, api);
        }
        const api = instances.get(p);
        return api.ridge(api.__heap_base.value, p.w, p.h, x, y, dx, dy);
    };
}

function relief(patches, lat, lon, angle, ridge) {
    let sum = 0;
    for (const p of patches) {
        const [a, b, turn] = rotate(lat, lon, p.at, p.anchor);
        const sx = (p.w - 1) / p.span,
            sy = (p.h - 1) / p.tall;
        const x = (wrap(b - p.west - p.span / 2) + p.span / 2) * sx,
            y = (p.north - a) * sy;
        const dx = (Math.sin(angle + turn) * sx) / (111.2 * Math.max(0.05, Math.cos(a * rad)));
        const dy = (-Math.cos(angle + turn) * sy) / 111.2;
        if (
            x + 300 * Math.abs(dx) < 0 ||
            x - 300 * Math.abs(dx) > p.w - 1 ||
            y + 300 * Math.abs(dy) < 0 ||
            y - 300 * Math.abs(dy) > p.h - 1
        )
            continue;
        sum += ridge(p, x, y, dx, dy);
    }
    return sum;
}

export function point(data, position, z, month, hour, patches = [], trees = 0, lake = 0, ridge = ridgeJS) {
    const [lat, lon, turn = 0] = position;
    const n = normal(data, lat, lon, month);
    const angle = Math.atan2(n.east, n.north),
        vector = Math.hypot(n.east, n.north);
    const exposure = clamp((relief(patches, lat, lon, angle, ridge) * clamp(vector / 4)) / 1800, -1.1, 1.1);
    const precip = n.precip * Math.exp(exposure);
    const mean = n.temp - 0.0065 * (z - n.z) - 1.8 * trees - 0.8 * lake;
    const amplitude = clamp(n.range - 4 * trees - 6 * lake - 2 * exposure, 0, 40);
    const snow = precip * clamp((4 - mean) / 6);
    return {
        height: z,
        mean,
        temp: mean + (amplitude / 2) * Math.cos(((hour - 14) * Math.PI) / 12),
        rain: precip - snow,
        snow,
        amplitude,
        flow: n.speed * clamp(1 - 0.19 * exposure - 0.26 * trees, 0.45, 1.5),
        bearing: vector < 0.05 ? NaN : (angle / rad + 360) % 360,
        localAngle: angle - turn,
        exposure,
    };
}

export function simulate(data, field, terrain, at, month, hour, patches, ridge) {
    const length = field.land.length;
    const keys = ['height', 'temp', 'mean', 'rain', 'snow', 'amplitude', 'vegetation', 'forest', 'flow'];
    const metrics = Object.fromEntries(keys.map((k) => [k, new Float32Array(length)]));
    const means = Object.fromEntries(keys.map((k) => [k, 0]));
    const rain = new Float32Array(length),
        bearing = new Float32Array(length),
        localAngle = new Float32Array(length);
    let total = 0,
        snowArea = 0,
        wet = 0,
        habitat = 0,
        east = 0,
        north = 0;
    for (let i = 0; i < length; i++) {
        const loc = cellPosition(field, i, at);
        const trees = terrain.forest[i],
            lake = terrain.lake[i];
        const m = point(
            data,
            loc,
            terrain.height[i],
            month,
            hour,
            field.land[i] ? patches : [],
            trees - terrain.originalForest[i],
            lake,
            ridge,
        );
        bearing[i] = m.bearing;
        localAngle[i] = m.localAngle;
        const water = clamp((m.rain + m.snow) / (32 + 2.6 * Math.max(0, m.mean)));
        rain[i] = clamp((m.rain + m.snow) / 240);
        m.vegetation =
            100 *
            clamp(1 - lake * 2) *
            clamp((m.mean + 3) / 16) *
            clamp((48 - m.mean) / 15) *
            (trees + (1 - trees) * water);
        m.forest = trees * 100;
        const weight = field.land[i]
            ? Math.cos(
                  (field.region.north - (Math.floor(i / (field.cols + 1)) * field.region.tall) / field.rows) *
                      rad,
              )
            : 0;
        for (const k of keys) {
            metrics[k][i] = m[k];
            means[k] += weight * m[k];
        }
        total += weight;
        if (m.snow > 0) snowArea += weight;
        wet += weight * rain[i];
        habitat +=
            weight *
            clamp(1 - Math.abs(m.mean - 20) / 32) *
            clamp(0.5 + rain[i]) *
            clamp(1 - 0.8 * lake) *
            (0.65 + 0.35 * trees);
        if (Number.isFinite(m.bearing)) {
            east += weight * m.flow * Math.sin(m.bearing * rad);
            north += weight * m.flow * Math.cos(m.bearing * rad);
        }
    }
    total ||= 1;
    for (const k of keys) means[k] /= total;
    return {
        temp: metrics.temp,
        rain,
        metrics,
        means,
        bearing,
        localAngle,
        wind: east >= 0 ? 1 : -1,
        meanBearing: (Math.atan2(east, north) / rad + 360) % 360,
        snowArea: snowArea / total,
        stats: { temp: means.temp, rain: wet / total, forest: means.forest / 100, habitat: habitat / total },
    };
}
