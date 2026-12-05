// Each worker owns its linear memory. Copy results out before the next month reuses it.
export async function loadClimateKernel(url = new URL('./climate-kernel.wasm?v=1', import.meta.url)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Climate kernel unavailable');
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    const { memory, climate_row: row, __heap_base } = instance.exports;
    return (field, terrain, longitude, settings) => {
        const { cols, rows, region, land } = field;
        const { turn, season, supply, marine, wetSeason, summer, phase, days, wind } = settings;
        const cells = land.length,
            width = cols + 1;
        const base = Number(__heap_base.value),
            mask = base + 11 * cells * 4;
        const cosines = Math.ceil((mask + cells) / 8) * 8,
            totals = cosines + width * 8;
        const size = totals + 12 * 8;
        if (size > memory.buffer.byteLength)
            memory.grow(Math.ceil((size - memory.buffer.byteLength) / 65536));
        const grid = new Float32Array(memory.buffer, base, 11 * cells);
        grid.set(terrain.height);
        grid.set(terrain.forest, cells);
        grid.set(terrain.lake, cells * 2);
        new Uint8Array(memory.buffer, mask, cells).set(land);
        new Float64Array(memory.buffer, cosines, width).set(longitude);
        const sums = new Float64Array(memory.buffer, totals, 12);
        sums.fill(0);
        const rad = Math.PI / 180;
        for (let r = 0; r <= rows; r++) {
            const lat = (region.north - (r / rows) * region.tall) * rad,
                weight = Math.cos(lat);
            row(
                base,
                mask,
                cosines,
                totals,
                cells,
                r * width,
                width,
                wind,
                Math.sin(lat) * Math.cos(turn),
                weight * Math.sin(turn),
                weight,
                season,
                supply,
                marine,
                wetSeason,
                summer,
                phase,
                days,
            );
        }
        const output = grid.slice(3 * cells);
        const plane = (n) => output.subarray(n * cells, (n + 1) * cells);
        const temp = plane(0),
            rain = plane(1);
        const metrics = {
            height: terrain.height,
            temp,
            rain: plane(2),
            amplitude: plane(3),
            snow: plane(4),
            vegetation: plane(5),
            forest: plane(6),
            flow: plane(7),
        };
        const count = sums[9] || 1;
        const means = Object.fromEntries(Object.keys(metrics).map((key, i) => [key, sums[i] / count]));
        return {
            temp,
            rain,
            wind,
            metrics,
            means,
            marine,
            snowArea: sums[8] / count,
            stats: {
                temp: means.temp,
                rain: sums[10] / count,
                forest: means.forest / 100,
                habitat: sums[11] / count,
            },
        };
    };
}
