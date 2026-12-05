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
// Index exact packed edges by latitude. Antialiased display pixels must never
// decide which country's elevation and climate statistics include a border cell.
export function vectorInside(region) {
    const { span, tall, west, north, precision = 10000 } = region;
    const bins = Array.from({ length: 2048 }, () => []);
    const bucket = y => Math.max(0, Math.min(2047, Math.floor((north-y/precision)*2048/tall)));
    function edge(x,y,a,b) {
        if (y===b) return;
        const low=bucket(Math.max(y,b)), high=bucket(Math.min(y,b));
        for(let k=low;k<=high;k++) bins[k].push(x,y,a,b);
    }
    for(const ring of region.rings) {
        let x=ring[0], y=ring[1];
        for(let i=2;i<ring.length;i+=2) {
            const a=x+ring[i], b=y+ring[i+1];
            edge(x,y,a,b);
            x=a; y=b;
        }
        edge(x,y,ring[0],ring[1]);
    }
    return (u,v)=>{
        if(!(u>=0 && u<=1 && v>=0 && v<=1)) return false;
        const x=(west+u*span)*precision, y=(north-v*tall)*precision;
        const edges=bins[bucket(y)];
        let hit=false;
        for(let i=0;i<edges.length;i+=4){
            const a=edges[i], b=edges[i+1], c=edges[i+2], d=edges[i+3];
            if((b>y)!==(d>y) && x<a+(c-a)*(y-b)/(d-b)) hit=!hit;
        }
        return hit;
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
    const inside = region.name==='India' || region.excludesIndia ? vectorInside(region) : (u, v) =>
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
                z = dem(north - v * tall, west + u * span);
            land[i] = +inside(u, v);
            height[i] = land[i] ? z : Math.max(0, z);
            forest[i] = limit(
                0.16 + 0.13 * Math.sin(u * 32 + Math.cos(v * 15) * 2) * Math.cos(v * 22) - z / 15000,
            );
        }
    // The mesh extends one triangle beyond its clipped coastline. Carry adjacent
    // edits through that invisible margin so coastal cliffs meet the vector edge.
    const coastalSample = Int32Array.from(land, (_, i) => i);
    for (let i = 0; i < count; i++) {
        if (land[i]) continue;
        const x = i % (cols + 1),
            y = Math.floor(i / (cols + 1));
        let nearest = Infinity;
        for (let r = Math.max(0, y - 2); r <= Math.min(rows, y + 2); r++) {
            for (let c = Math.max(0, x - 2); c <= Math.min(cols, x + 2); c++) {
                const k = r * (cols + 1) + c,
                    d = (r - y) ** 2 + (c - x) ** 2;
                if (land[k] && d < nearest) {
                    coastalSample[i] = k;
                    nearest = d;
                }
            }
        }
    }
    const original = { height: height.slice(), forest: forest.slice(), lake: lake.slice() };
    return {
        region,
        mask,
        rings,
        width,
        depth,
        cols,
        rows,
        height,
        forest,
        lake,
        land,
        inside,
        original,
        coastalSample,
    };
}
export function oceanFraction(region, at, month, dem) {
    const [lat, lon] = at,
        rad = Math.PI / 180,
        summer = Math.cos(((month - 6) * Math.PI) / 6) * Math.sign(lat);
    const wind = Math.abs(lat) >= 30 + summer * 4 && Math.abs(lat) < 65 + summer * 3 ? 1 : -1;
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
    return marine / 45;
}
export function climate(field, terrain, at, month, dem, hour = 12, kernel = null) {
    const { cols, rows, land, region } = field,
        { height, forest, lake } = terrain;
    const [lat, lon] = at,
        rad = Math.PI / 180,
        summer = Math.cos(((month - 6) * Math.PI) / 6) * Math.sign(lat),
        wind = Math.abs(lat) >= 30 + summer * 4 && Math.abs(lat) < 65 + summer * 3 ? 1 : -1;
    const marine = typeof dem === 'number' ? dem : oceanFraction(region, at, month, dem);
    const turn = (lat - region.anchor[0]) * rad,
        season = Math.cos(((month - 6) * Math.PI) / 6) * (16 - 8 * marine);
    const phase = Math.cos(((hour - 14) * Math.PI) / 12);
    // A migrating tropical wet belt and cool-season midlatitude storms.
    const tropical = limit((38 - Math.abs(lat)) / 14);
    const wetSeason = 1 + summer * (0.34 * tropical - 0.21 * (1 - tropical));
    const supply = limit((0.32 + 0.58 * marine) * wetSeason, 0.12, 1);
    const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month];
    const longitude = Array.from({ length: cols + 1 }, (_, c) =>
        Math.cos((region.west + (c / cols) * region.span - region.anchor[1]) * rad),
    );
    if (kernel) return kernel(field, terrain, longitude, { wind, turn, season, supply, marine, wetSeason, summer, phase, days });
    const temp = new Float32Array(height.length),
        rain = new Float32Array(height.length);
    const metrics = {
        height,
        temp,
        rain: new Float32Array(height.length),
        amplitude: new Float32Array(height.length),
        snow: new Float32Array(height.length),
        vegetation: new Float32Array(height.length),
        forest: new Float32Array(height.length),
        flow: new Float32Array(height.length),
    };
    const means = Object.fromEntries(Object.keys(metrics).map((key) => [key, 0]));
    let snowArea = 0;
    let totalRain = 0,
        habitat = 0,
        count = 0;
    for (let r = 0; r <= rows; r++) {
        const sourceLat = (region.north - (r / rows) * region.tall) * rad;
        const axis = Math.sin(sourceLat) * Math.cos(turn),
            offset = Math.cos(sourceLat) * Math.sin(turn);
        let moisture = supply,
            previous = 0;
        for (let k = 0; k <= cols; k++) {
            const c = wind > 0 ? k : cols - k,
                i = r * (cols + 1) + c,
                z = height[i];
            const sine = limit(axis + offset * longitude[c], -1, 1);
            const air = 29 - 52 * (1 - Math.sqrt(1 - sine * sine)) + season * sine;
            if (!land[i]) {
                moisture += (supply - moisture) * 0.09;
                previous = 0;
                temp[i] = air - 0.006 * z;
                rain[i] = moisture * 0.3;
                continue;
            }
            const rise = limit((z - previous) / 850, -1, 2),
                wet = lake[i],
                trees = forest[i];
            const fall = limit(moisture * (0.35 + 1.35 * Math.max(0, rise)) + 0.13 * wet + 0.1 * trees);
            const amplitude = limit(15 - 6 * marine - 4 * trees - 6 * wet - 4 * fall + summer, 2, 20);
            const daily = (phase * amplitude) / 2;
            const mean = air - 0.0062 * z - 1.8 * trees - 0.8 * wet;
            temp[i] = mean + daily;
            rain[i] = limit(fall + 0.2 * Math.min(0, rise));
            const precip = rain[i] * days * 13 * wetSeason;
            metrics.snow[i] = precip * limit((2 - mean) / 4);
            metrics.rain[i] = Math.max(0, precip - metrics.snow[i]);
            metrics.amplitude[i] = amplitude;
            metrics.forest[i] = trees * 100;
            // Moisture and growing temperatures support vegetation; planting
            // increases cover. Submerged surfaces have no terrestrial cover.
            const warmth = limit((mean + 3) / 16) * limit((48 - mean) / 15);
            const water = limit(precip / (32 + 2.6 * Math.max(0, mean)));
            metrics.vegetation[i] = 100 * limit(1 - wet * 2) * warmth * (trees + (1 - trees) * water);
            metrics.flow[i] = limit(
                (5 - 1.2 * summer + 2 * marine + z / 1900) * (1 - 0.26 * trees - 0.21 * Math.max(0, rise)),
                1,
                16,
            );
            // Spherical rotation preserves the source grid's latitude-dependent area.
            const weight = Math.cos(sourceLat);
            for (const key in metrics) means[key] += weight * metrics[key][i];
            moisture = limit(
                moisture +
                    ((0.45 + 0.35 * marine) * wetSeason - moisture) * 0.018 -
                    fall * 0.075 +
                    0.016 * trees +
                    0.12 * wet,
                0.035,
                1,
            );
            previous = z;
            if (metrics.snow[i] > 0) snowArea += weight;
            count += weight;
            totalRain += weight * rain[i];
            habitat +=
                weight *
                limit(1 - Math.abs(temp[i] - daily - 20) / 32) *
                limit(0.5 + rain[i]) *
                limit(1 - 0.8 * wet) *
                (0.65 + 0.35 * trees);
        }
    }
    const n = count || 1;
    for (const key in means) means[key] /= n;
    return {
        temp,
        rain,
        wind,
        metrics,
        snowArea: snowArea / n,
        means,
        marine,
        stats: { temp: means.temp, rain: totalRain / n, forest: means.forest / 100, habitat: habitat / n },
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
export function stroke(f, tool, u, v, radius, strength, level = 500) {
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
            const floor = Math.min(0, f.original.height[i]);
            const z = f.height[i],
                trees = f.forest[i],
                water = f.lake[i];
            if (tool === 'forest') {
                f.forest[i] = limit(trees + 0.32 * w);
                f.lake[i] = limit(water - 0.3 * w);
            } else if (tool === 'lake') {
                f.lake[i] = limit(water + 0.6 * w);
                f.forest[i] = limit(trees - 0.4 * w);
                f.height[i] = Math.max(floor, z - 160 * w);
            } else {
                const change = { raise: 430, lower: -360, valley: -730 }[tool];
                f.height[i] =
                    tool === 'level' ? z + (level - z) * limit(w * 2) : limit(z + change * w, floor, 8800);
                f.lake[i] = limit(water - 0.35 * w);
            }
            changed ||= z !== f.height[i] || trees !== f.forest[i] || water !== f.lake[i];
        }
    }
    return changed;
}
