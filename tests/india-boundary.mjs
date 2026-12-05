import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {vectorInside} from '../src/sculpt-model.js';

const root = new URL('../src/', import.meta.url);
const js = await readFile(new URL('countries.js',root),'utf8');
const countries = JSON.parse(js.split('const countries=')[1].trim().slice(0,-1));
assert.equal(Object.keys(countries)[0],'IND');
assert.equal(countries.IND.rings.length,1152);
assert(!countries.KAS);
function contains(r) {
    const inside = vectorInside(r);
    return (lat,lon)=>inside((lon-r.west)/r.span,(r.north-lat)/r.tall);
}
const india = contains(countries.IND);
const points = [[34.08,74.8],[32.73,74.87],[34.15,77.58],[34.37,73.47],
    [35.92,74.31],[35.3,75.63],[35.42,77.1],[35,79],[27.59,91.86]];
for(const p of points) assert(india(...p),String(p));
for(const code of ['PAK','CHN','NPL','AFG','BGD','BTN','MMR']){
    const region = countries[code];
    assert(region.excludesIndia);
    const test = contains(region);
    for(const p of points) assert(!test(...p),code+' overlaps '+p);
    if(code==='PAK') assert(test(33.69,73.05));
    const ratio=region.span*Math.cos(region.anchor[0]*Math.PI/180)/region.tall;
    const cols=Math.max(12,Math.round(166*Math.min(1,ratio)));
    const rows=Math.max(12,Math.round(166*Math.min(1,1/ratio)));
    for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
        const lat=region.north-y/rows*region.tall,lon=region.west+x/cols*region.span;
        assert(!(india(lat,lon)&&test(lat,lon)),code+' cell '+[lat,lon]);
    }
}
globalThis.fetch = async url=> new Response(await readFile(new URL(url,root)));
let reply;
globalThis.self={postMessage:r=>reply=r};
await import('../src/place-worker.js');
await self.onmessage({data:{id:1,points:[...points,[33.69,73.05]]}});
assert(reply.names.pop().includes('Pakistan'));
for(const name of reply.names) assert(name.endsWith('India · Asia'),name);
console.log('Verified northern and eastern place labels and all seven neighboring terrain grids.');
