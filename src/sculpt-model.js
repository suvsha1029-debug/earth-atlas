// A regular elevation field under a separate vector boundary. The source field stays immutable.
export const limit = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n));
export async function loadElevation() {
    const image = new Image();
    image.src = new URL('./heights.png', import.meta.url);
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height),
        w = canvas.width,
        h = canvas.height;
    function meters(x, y) {
        const i = 4 * (limit(y, 0, h - 1) * w + (((x % w) + w) % w));
        return data[i] * 256 + data[i + 1] - 12000;
    }
    return (lat, lon) => {
        const x = ((lon + 180) / 360) * w - 0.5,
            y = ((90 - lat) / 180) * h - 0.5,
            c = Math.floor(x),
            r = Math.floor(y),
            u = x - c,
            v = y - r;
        return (
            (meters(c, r) * (1 - u) + meters(c + 1, r) * u) * (1 - v) +
            (meters(c, r + 1) * (1 - u) + meters(c + 1, r + 1) * u) * v
        );
    };
}
export function makeField(region, dem) {
    const { span, tall, west, north, anchor } = region,
        precision = region.precision || 10000;
    const aspect = (span * Math.max(0.15, Math.cos((anchor[0] * Math.PI) / 180))) / tall;
    const width = 11 * Math.min(1, aspect),
        depth = 11 * Math.min(1, 1 / aspect);
    const cols = Math.max(12, Math.round((166 * width) / 11)),
        rows = Math.max(12, Math.round((166 * depth) / 11));
    const path = new Path2D(),
        rings = [];
    for (const packed of region.rings) {
        let x = 0,
            y = 0,
            lastU,
            lastV;
        const ring = [];
        for (let i = 0; i < packed.length; i += 2) {
            x += packed[i];
            y += packed[i + 1];
            const lon = x / precision,
                lat = y / precision,
                u = (lon - west) / span,
                v = (north - lat) / tall;
            if (i === 0) path.moveTo(u, v);
            else path.lineTo(u, v);
            // Only the 3D sidewall and flight line use display-scale spacing.
            if (
                i < 4 ||
                Math.hypot((u - lastU) * width, (v - lastV) * depth) > 0.006 ||
                i === packed.length - 2
            ) {
                ring.push([lon, lat]);
                lastU = u;
                lastV = v;
            }
        }
        path.closePath();
        if (ring.length >= 3) rings.push(ring);
    }
    const mask = document.createElement('canvas');
    mask.width = Math.max(128, Math.ceil((2048 * width) / 11));
    mask.height = Math.max(128, Math.ceil((2048 * depth) / 11));
    const ctx = mask.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, mask.width, mask.height);
    ctx.scale(mask.width, mask.height);
    ctx.fillStyle = 'white';
    ctx.fill(path, 'evenodd');
    const pixels = ctx.getImageData(0, 0, mask.width, mask.height).data;
    const inside = (u, v) =>
        u >= 0 &&
        v >= 0 &&
        u <= 1 &&
        v <= 1 &&
        pixels[
            4 *
                (Math.min(mask.height - 1, Math.floor(v * mask.height)) * mask.width +
                    Math.min(mask.width - 1, Math.floor(u * mask.width)))
        ] > 100;
    const count = (cols + 1) * (rows + 1),
        height = new Float32Array(count),
        forest = new Float32Array(count),
        lake = new Float32Array(count),
        land = new Uint8Array(count);
    for (let r = 0; r <= rows; r++)
        for (let c = 0; c <= cols; c++) {
            const i = r * (cols + 1) + c,
                u = c / cols,
                v = r / rows,
                z = Math.max(0, dem(north - v * tall, west + u * span));
            height[i] = z;
            land[i] = +inside(u, v);
            forest[i] = limit(
                0.16 + 0.13 * Math.sin(u * 32 + Math.cos(v * 15) * 2) * Math.cos(v * 22) - z / 15000,
            );
        }
    const original = { height: height.slice(), forest: forest.slice(), lake: lake.slice() };
    return { region, mask, rings, width, depth, cols, rows, height, forest, lake, land, inside, original };
}
export function climate(field, terrain, at, month, dem, hour = 12) {
    const { cols, rows, land, region } = field,
        { height, forest, lake } = terrain;
    const [lat, lon] = at,
        rad = Math.PI / 180,
        wind = Math.abs(lat) >= 30 && Math.abs(lat) < 65 ? 1 : -1;
    // Sample the upwind surroundings beyond the footprint, along five parallel tracks.
    let marine = 0;
    for (let strip = -2; strip <= 2; strip++)
        for (let n = 1; n <= 9; n++) {
            const distance = region.span * Math.cos(region.anchor[0] * rad) * 0.5 + n * 1.2;
            if (
                dem(
                    limit(lat + strip * distance * 0.32, -89, 89),
                    lon - (wind * distance) / Math.max(0.22, Math.cos(lat * rad)),
                ) < 0
            )
                marine++;
        }
    marine /= 45;
    const temp = new Float32Array(height.length),
        rain = new Float32Array(height.length);
    const turn = (lat - region.anchor[0]) * rad,
        season = Math.cos(((month - 6) * Math.PI) / 6) * (16 - 8 * marine);
    const daily = Math.cos(((hour - 14) * Math.PI) / 12) * (4 - 2 * marine);
    const longitude = Array.from({ length: cols + 1 }, (_, c) =>
        Math.cos((region.west + (c / cols) * region.span - region.anchor[1]) * rad),
    );
    let totalRain = 0,
        totalTemp = 0,
        totalForest = 0,
        habitat = 0,
        count = 0;
    for (let r = 0; r <= rows; r++) {
        const sourceLat = (region.north - (r / rows) * region.tall) * rad;
        const axis = Math.sin(sourceLat) * Math.cos(turn),
            offset = Math.cos(sourceLat) * Math.sin(turn);
        let moisture = 0.32 + 0.58 * marine,
            previous = 0;
        for (let k = 0; k <= cols; k++) {
            const c = wind > 0 ? k : cols - k,
                i = r * (cols + 1) + c,
                z = height[i];
            const sine = limit(axis + offset * longitude[c], -1, 1);
            const air = 29 - 52 * (1 - Math.sqrt(1 - sine * sine)) + season * sine + daily;
            if (!land[i]) {
                moisture += (0.32 + 0.58 * marine - moisture) * 0.09;
                previous = 0;
                temp[i] = air - 0.006 * z;
                rain[i] = moisture * 0.3;
                continue;
            }
            const rise = limit((z - previous) / 850, -1, 2),
                wet = lake[i],
                trees = forest[i];
            const fall = limit(moisture * (0.35 + 1.35 * Math.max(0, rise)) + 0.13 * wet + 0.1 * trees);
            temp[i] = air - 0.0062 * z - 1.8 * trees - 0.8 * wet;
            rain[i] = limit(fall + 0.2 * Math.min(0, rise));
            moisture = limit(
                moisture +
                    (0.45 + 0.35 * marine - moisture) * 0.018 -
                    fall * 0.075 +
                    0.016 * trees +
                    0.12 * wet,
                0.035,
                1,
            );
            previous = z;
            count++;
            totalRain += rain[i];
            totalTemp += temp[i];
            totalForest += trees;
            habitat +=
                limit(1 - Math.abs(temp[i] - daily - 20) / 32) *
                limit(0.5 + rain[i]) *
                limit(1 - 0.8 * wet) *
                (0.65 + 0.35 * trees);
        }
    }
    const n = Math.max(count, 1);
    return {
        temp,
        rain,
        wind,
        marine,
        stats: { temp: totalTemp / n, rain: totalRain / n, forest: totalForest / n, habitat: habitat / n },
    };
}
export const copyTerrain = (f) => ({
    height: f.height.slice(),
    forest: f.forest.slice(),
    lake: f.lake.slice(),
});
export function restore(f, s) {
    for (const key of ['height', 'forest', 'lake']) f[key].set(s[key]);
}
export function stroke(f, tool, u, v, radius, strength) {
    const { cols, rows, width, depth } = f;
    let changed = false;
    for (
        let r = Math.max(0, Math.floor((v - radius / depth) * rows));
        r <= Math.min(rows, Math.ceil((v + radius / depth) * rows));
        r++
    ) {
        for (
            let c = Math.max(0, Math.floor((u - radius / width) * cols));
            c <= Math.min(cols, Math.ceil((u + radius / width) * cols));
            c++
        ) {
            const i = r * (cols + 1) + c;
            if (!f.land[i]) continue;
            const dx = ((c / cols - u) * width) / radius,
                dz = ((r / rows - v) * depth) / radius;
            const dist = tool === 'valley' ? Math.hypot(dx * 0.74, dz * 1.55) : Math.hypot(dx, dz);
            const w = Math.pow(Math.max(0, 1 - dist * dist), 2) * strength;
            if (!w) continue;
            const z = f.height[i],
                trees = f.forest[i],
                water = f.lake[i];
            if (tool === 'forest') {
                f.forest[i] = limit(trees + 0.32 * w);
                f.lake[i] = limit(water - 0.3 * w);
            } else if (tool === 'lake') {
                f.lake[i] = limit(water + 0.6 * w);
                f.forest[i] = limit(trees - 0.4 * w);
                f.height[i] = Math.max(0, z - 160 * w);
            } else {
                const change = { raise: 430, lower: -360, valley: -730 }[tool];
                f.height[i] = limit(z + change * w, 0, 8800);
                f.lake[i] = limit(water - 0.35 * w);
            }
            changed ||= z !== f.height[i] || trees !== f.forest[i] || water !== f.lake[i];
        }
    }
    return changed;
}
