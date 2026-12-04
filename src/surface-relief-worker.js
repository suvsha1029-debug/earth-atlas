import { paintTiles } from './surface-tiles.js?v=detail5';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (n, m) => ((n % m) + m) % m;
const mercator = (lat) =>
    (1 - Math.asinh(Math.tan((clamp(lat, -85.0511, 85.0511) * Math.PI) / 180)) / Math.PI) / 2;
// Sample elevation in Web Mercator, then reproject hillshade to the cutout's
// original lon/lat bounds. Missing tile neighbours contribute no artificial cliff.
async function hillshade(r) {
    const north = mercator(r.north),
        south = mercator(r.north - r.tall),
        span = r.span / 360;
    if (south <= north) return null;
    const desired = Math.floor(Math.log2(2000 / (256 * Math.max(south - north, span))));
    const z = clamp(desired, 0, 13),
        n = 2 ** z;
    const west = (r.west + 180) / 360,
        left = Math.floor(west * n),
        top = Math.floor(north * n);
    const tiles = new Map(),
        jobs = [];
    for (let x = left; x < Math.ceil((west + span) * n); x++) {
        for (let y = top; y < Math.ceil(south * n); y++) {
            if (y >= 0 && y < n)
                jobs.push({
                    x,
                    y,
                    url:
                        'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' +
                        z +
                        '/' +
                        wrap(x, n) +
                        '/' +
                        y +
                        '.png',
                });
        }
    }
    const scratch = new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true });
    await paintTiles(jobs, ({ x, y }, img) => {
        scratch.drawImage(img, 0, 0, 256, 256);
        const bytes = scratch.getImageData(0, 0, 256, 256).data;
        const elevations = new Float32Array(256 * 256);
        for (let i = 0, k = 0; i < elevations.length; i++, k += 4)
            elevations[i] = bytes[k] * 256 + bytes[k + 1] + bytes[k + 2] / 256 - 32768;
        tiles.set((x - left) * 16 + y - top, elevations);
    });
    if (!tiles.size) return null;
    function height(x, y) {
        const t = tiles.get((Math.floor(x / 256) - left) * 16 + Math.floor(y / 256) - top);
        return t?.[wrap(y, 256) * 256 + wrap(x, 256)];
    }
    const pixels = n * 256,
        w = Math.max(2, Math.ceil(span * pixels)),
        h = Math.max(2, Math.ceil((south - north) * pixels));
    const out = new ImageData(w, h);
    for (let y = 0; y < h; y++) {
        const lat = r.north - ((y + 0.5) * r.tall) / h,
            py = Math.floor(mercator(lat) * pixels);
        const meters = (40075017 * Math.cos((lat * Math.PI) / 180)) / pixels;
        for (let x = 0; x < w; x++) {
            const px = Math.floor((west + ((x + 0.5) / w) * span) * pixels),
                z0 = height(px, py);
            let light = 1;
            if (z0 > 0 && Math.abs(lat) < 85) {
                const dx = ((height(px + 1, py) ?? z0) - (height(px - 1, py) ?? z0)) / (2 * meters);
                const dy = ((height(px, py + 1) ?? z0) - (height(px, py - 1) ?? z0)) / (2 * meters);
                light = clamp((1 + 2.8 * (dx + dy)) / Math.hypot(1, 1.8 * dx, 1.8 * dy), 0.43, 1.6);
            }
            const k = 4 * (y * w + x);
            out.data[k] = out.data[k + 1] = out.data[k + 2] = Math.round(light * 128);
            out.data[k + 3] = 255;
        }
    }
    return out;
}

self.onmessage = async ({ data }) => {
    try {
        const pixels = await hillshade(data);
        self.postMessage(pixels, pixels ? [pixels.data.buffer] : []);
    } catch {
        self.postMessage(null);
    }
};
