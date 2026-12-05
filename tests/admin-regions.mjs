import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
const file=path=>readFile(new URL('../src/'+path,import.meta.url));
const manifest=JSON.parse(await file('admin/manifest.json'));
const owners=[new Map(),new Map(),new Map()];
for(const [level,ids] of Object.entries(manifest)){
    for(const id of ids){
        const [lines,labels]=JSON.parse(gunzipSync(await file('admin/'+level+'-'+id+'.gz')));
        const west=(id%18)*20-180,south=Math.floor(id/18)*20-90;
        for(const coords of lines){
            assert(coords.length>=4&&coords.length%2===0);
            for(let i=0;i<coords.length;i+=2){
                assert(coords[i]>=west*10000&&coords[i]<=(west+20)*10000);
                assert(coords[i+1]>=south*10000&&coords[i+1]<=(south+20)*10000);
            }
        }
        for(const [, , name,,country] of labels){
            if(!owners[level].has(country))owners[level].set(country,[]);
            owners[level].get(country).push(name);
        }
    }
}
for(const code of 'IND USA FRA DEU KAZ KGZ TJK TKM UZB PAK NPL BGD LKA AFG BTN'.split(' ')){
    assert(owners[1].has(code)&&owners[2].has(code),code);
}
assert.equal(owners[2].get('IND').length,733);
assert(owners[1].get('IND').includes('Ladakh'));
assert(owners[2].get('USA').includes('Fairfax County'));
assert(owners[2].get('FRA').includes('Paris'));
const {instance:{exports:wasm}}=await WebAssembly.instantiate(await file('admin-project.wasm'));
const ptr=Math.ceil(wasm.__heap_base.value/8)*8;
if(wasm.memory.buffer.byteLength<ptr+128)wasm.memory.grow(1);
new Float64Array(wasm.memory.buffer,ptr,13).set([1,0,0,0,1,0,0,0,1,1.1,700,450,300]);
const xyz=new Float32Array(wasm.memory.buffer,ptr+104,6);
xyz.set([1,0,0,-1,0,0]);wasm.project(ptr+104,2,ptr);
assert.deepEqual([...xyz.slice(0,3)],[450,300,1]);assert.equal(xyz[5],-1);
console.log('Administrative tiles, source coverage, India records, and WASM hemisphere projection passed.');

