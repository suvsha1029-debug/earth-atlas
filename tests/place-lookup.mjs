import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Exercise the shipped worker, tile decoder and native polygon lookup together.
const root = new URL('../src/', import.meta.url);
globalThis.fetch = async path => new Response(await readFile(new URL(path, root)));
let reply;
globalThis.self = { postMessage: result => { reply = result; } };
await import('../src/place-worker.js');
const samples = [
    [[23.03, 72.58], 'Gujarat · India · Asia'],
    [[37.77, -122.42], 'California · United States of America · North America'],
    [[13.76, 100.50], 'Bangkok · Thailand · Asia'],
    [[55.75, 37.62], 'Moscow · Russia · Europe'],
    [[55, 105], 'Irkutsk · Russia · Asia'],
    [[-29.31, 27.49], 'Maseru · Lesotho · Africa'],
    [[35.91, 76.48], 'India · Asia'],
    [[-89, 0], 'Antarctica'],
    [[0, 180], 'Open water / unmapped'],
    [[0, -180], 'Open water / unmapped'],
];
await self.onmessage({ data: { id: 1, points: samples.map(([point]) => point) } });
assert.deepEqual(reply.names, samples.map(([, label]) => label));
console.log('Place lookup passed across tiles, continents, the India outline, an enclave and the date line.');
