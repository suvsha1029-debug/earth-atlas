// Native NCEP Gaussian grid. Longitude wraps and the outermost rows cover the poles.
const pinWeather = (() => {
    const rows = 94,
        cols = 192,
        cells = rows * cols;
    const monthDays = [31, 28 + 8 / 30, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let loading;
    async function load() {
        const response = await fetch(assets.pinNormals || './src/pin-normals.bin?v=gpcp1');
        if (!response.ok) throw new Error('Monthly weather data unavailable');
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength !== rows * 4 + 3 * 12 * cells * 2) throw new Error('Invalid monthly grid');
        return new DataView(buffer);
    }
    async function sample([lat, lon], month) {
        loading ??= load().catch((error) => {
            loading = null;
            throw error;
        });
        const grid = await loading;
        const latitude = (row) => grid.getFloat32(row * 4, true);
        let south = 1;
        while (south < rows - 1 && latitude(south) > lat) south++;
        const north = south - 1;
        const fy = Math.max(0, Math.min(1, (latitude(north) - lat) / (latitude(north) - latitude(south))));
        const x = ((((lon % 360) + 360) % 360) * cols) / 360;
        const west = Math.floor(x),
            east = (west + 1) % cols,
            fx = x - west;
        function interpolate(variable) {
            const start = rows * 4 + (variable * 12 + month) * cells * 2;
            const at = (r, c) => grid.getInt16(start + (r * cols + c) * 2, true);
            const line = (r) => (1 - fx) * at(r, west) + fx * at(r, east);
            return (1 - fy) * line(north) + fy * line(south);
        }
        return {
            temperature: interpolate(0) / 10,
            precipitation: (interpolate(1) * monthDays[month]) / 100,
            wind: interpolate(2) / 10,
        };
    }
    return { sample };
})();
