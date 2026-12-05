// One worker serves the globe and studio. Each cached tile owns its WebAssembly memory.
let offline, modulePromise;
const tiles = new Map();
function compiled() {
    modulePromise ??= (async () => {
        const response = await fetch(offline?.wasm || './place-lookup.wasm?v=1');
        if (!response.ok) throw Error('Place lookup unavailable');
        return WebAssembly.compile(await response.arrayBuffer());
    })().catch((error) => {
        modulePromise = null;
        throw error;
    });
    return modulePromise;
}
async function loadTile(id) {
    const [module, response] = await Promise.all([
        compiled(),
        fetch(offline?.tiles[id] || './places/' + id + '.gz?v=1'),
    ]);
    if (!response.ok) throw Error('Place tile unavailable');
    const buffer = await new Response(
        response.body.pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer();
    const header = new DataView(buffer).getUint32(0, true);
    const labels = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, header)));
    const words = new Int32Array(buffer, 4 + header);
    const { memory, __heap_base, lookup } = new WebAssembly.Instance(module).exports;
    const base = __heap_base.value,
        output = base + words.byteLength,
        size = output + 12;
    if (size > memory.buffer.byteLength) memory.grow(Math.ceil((size - memory.buffer.byteLength) / 65536));
    new Int32Array(memory.buffer, base, words.length).set(words);
    const result = new Int32Array(memory.buffer, output, 3);
    const count = words.length;
    return (x, y) => {
        lookup(base, count, x, y, output);
        if (result[0] < 0) return 'Open water / unmapped';
        const [country, fallbackContinent, unit] = labels[result[0]];
        const region = labels[result[1]]?.[0] || unit;
        const continent = labels[result[2]]?.[0] || fallbackContinent;
        return [...new Set([region, country, continent].filter(Boolean))].join(' · ');
    };
}
async function at([lat, lon]) {
    const x = ((((lon + 180) % 360) + 360) % 360) - 180;
    const y = Math.min(90, Math.max(-90, lat));
    const id = Math.min(5, Math.floor((y + 90) / 30)) * 12 + Math.floor((x + 180) / 30);
    const tile = tiles.get(id) || loadTile(id);
    tiles.delete(id);
    tiles.set(id, tile);
    if (tiles.size > 6) tiles.delete(tiles.keys().next().value);
    try {
        return (await tile)(Math.round(x * 1e7), Math.round(y * 1e7));
    } catch (error) {
        if (tiles.get(id) === tile) tiles.delete(id);
        throw error;
    }
}
self.onmessage = async ({ data }) => {
    if (data.offline) {
        offline = data.offline;
        return;
    }
    try {
        self.postMessage({ id: data.id, names: await Promise.all(data.points.map(at)) });
    } catch {
        self.postMessage({ id: data.id, error: true });
    }
};
