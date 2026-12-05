const adminLayer=(()=>{
    const overlay=$('admin-lines'),toggle=$('admin-toggle'),status=$('admin-status'),credit=$('admin-credit');
    const root='./src/admin/',cache=new Map(),pending=new Set(),failed=new Map();
    let available,worker,kernel,initializing,visible=[],bytes=0;
    const radius=15*Math.PI/180;
    const cells=Array.from({length:162},(_,i)=>basis(-80+20*Math.floor(i/18),-170+20*(i%18)).n);
    async function initialize(){
        const bundle=assets.adminBundle;
        available=bundle?.manifest||await (await fetch(root+'manifest.json')).json();
        try{
            const b=await fetch(bundle?.wasm||'./src/admin-project.wasm');
            kernel=(await WebAssembly.instantiate(await b.arrayBuffer())).instance.exports;
        }catch{kernel=null;}
        worker=new Worker(bundle?URL.createObjectURL(new Blob([bundle.worker],{type:'text/javascript'})):'./src/admin-tile-worker.js?v=1');
        worker.onmessage=({data:t})=>{
            pending.delete(t.key);
            if(t.error)failed.set(t.key,Date.now());
            else{
                cache.set(t.key,t);bytes+=t.xyz.byteLength+t.lengths.byteLength;
                for(const [key,item] of cache){
                    if(bytes<24*1024*1024)break;
                    if(visible.includes(key))continue;
                    bytes-=item.xyz.byteLength+item.lengths.byteLength;cache.delete(key);
                }
            }
            schedule();dirty=true;
        };
        dirty=true;
    }
    function schedule(){
        if(!worker||!toggle.checked||overlay.hidden)return;
        for(const key of visible){
            if(pending.size>=4)break;
            if(cache.has(key)||pending.has(key)||Date.now()-(failed.get(key)||0)<30000)continue;
            pending.add(key);worker.postMessage({key,url:assets.adminBundle?.tiles[key]||new URL(root+key+'.gz',document.baseURI).href});
        }
    }
    function project(t,v){
        if(kernel){
            const ptr=Math.ceil(kernel.__heap_base.value/8)*8,xyz=ptr+104;
            const need=xyz+t.xyz.byteLength-kernel.memory.buffer.byteLength;
            if(need>0)kernel.memory.grow(Math.ceil(need/65536));
            new Float64Array(kernel.memory.buffer,ptr,13).set([...v.n,...v.right,...v.up,v.d,v.f,v.cx,v.cy]);
            const out=new Float32Array(kernel.memory.buffer,xyz,t.xyz.length);out.set(t.xyz);
            kernel.project(xyz,t.xyz.length/3,ptr);return out;
        }
        const out=t.xyz.slice();
        for(let i=0;i<out.length;i+=3){
            const x=out[i],y=out[i+1],z=out[i+2],dot=a=>a[0]*x+a[1]*y+a[2]*z;
            const depth=dot(v.n);out[i+2]=depth*v.d>1?1:-1;
            const scale=v.f/(v.d-depth);out[i]=v.cx+scale*dot(v.right);out[i+1]=v.cy-scale*dot(v.up);
        }
        return out;
    }
    function inView(n,v){
        if(dot(n,v.n)<Math.cos(Math.acos(1/v.d)+radius))return false;
        const dz=v.d-dot(n,v.n),pad=2*Math.sin(radius/2);
        const horizontal=Math.max(v.cx,v.w-v.cx)/v.f,vertical=Math.max(v.cy,v.h-v.cy)/v.f;
        return Math.abs(dot(n,v.right))<=horizontal*dz+pad*(1+horizontal)
            && Math.abs(dot(n,v.up))<=vertical*dz+pad*(1+vertical);
    }
    function outline(t,v,path,labels,level){
        const coords=project(t,v);let j=0;
        for(const count of t.lengths){
            let pen=false,lastX=0,lastY=0,previous=-1,px=0,py=0;
            for(let i=0;i<count;i++,j+=3){
                if(coords[j+2]<0){pen=false;previous=-1;continue;}
                const x=coords[j],y=coords[j+1];
                const side=(x<0?1:x>v.w?2:0)|(y<0?4:y>v.h?8:0);
                if(previous>=0 && !(side&previous)){
                    if(!pen){path.moveTo(px,py);pen=true;lastX=px;lastY=py;}
                    if(i===count-1||side||Math.abs(x-lastX)+Math.abs(y-lastY)>.72){
                        path.lineTo(x,y);lastX=x;lastY=y;
                    }
                }else pen=false;
                px=x;py=y;previous=side;
            }
        }
        for(const [name,rank,owner] of t.labels){
            const x=coords[j],y=coords[j+1];
            if(coords[j+2]>0 && x>12 && y>15 && x<v.w-12 && y<v.h-15)labels.push({x,y,name,rank,level,owner});
            j+=3;
        }
    }
    function drawLabels(ctx,items,max,v){
        const used=[];
        // Keep the unit nearest the centre legible in dense metropolitan areas.
        for(const item of items)item.focus=Math.max(0,60-Math.hypot(item.x-v.cx,item.y-v.cy));
        for(const p of items.sort((a,b)=>Math.abs(a.level-max)-Math.abs(b.level-max)||b.focus-a.focus||b.rank-a.rank)){
            ctx.font=p.level===0?'600 14px system-ui':p.level===1?'600 12px system-ui':'500 11px system-ui';
            const half=ctx.measureText(p.name).width/2+7;
            if(used.some(q=>Math.abs(p.x-q.x)<half+q.half && Math.abs(p.y-q.y)<20))continue;
            used.push({...p,half});
            ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#152431';ctx.fillStyle='#fff';
            ctx.strokeText(p.name,p.x,p.y);ctx.fillText(p.name,p.x,p.y);
        }
        return used;
    }
    toggle.onchange=()=>{dirty=true;};
    $('admin-explore').onchange=e=>{
        if(!e.target.value)return;
        const [a,b]=e.target.value.split(',').map(Number);
        toggle.checked=true;
        if(studioBridge.applied())studioBridge.clear();
        fly(a,b,.026);$('regions').value='custom';e.target.selectedIndex=0;
    };
    return {paint(v){
        const h=v.d-1,max=h>.85?-1:h>.36?0:h>.080?1:2;
        if(!toggle.checked||max<0||studioBridge.applied()){
            overlay.hidden=credit.hidden=true;visible=[];
            status.textContent=!toggle.checked?'Off':max<0?'Zoom in for boundaries':'Hidden on edited terrain';
            return;
        }
        if(!worker){
            if(!initializing)initializing=initialize().catch(()=>{status.textContent='Boundary data unavailable';});
            return;
        }
        overlay.hidden=false;
        const {ctx}=setupSurface(overlay),labels=[];
        const ids=cells.map((n,i)=>inView(n,v)?i:-1).filter(i=>i>=0)
            .sort((a,b)=>dot(cells[b],v.n)-dot(cells[a],v.n));
        visible=[];
        for(const i of ids)for(let level=0;level<=max;level++)
            if(available[level].includes(i))visible.push(level+'-'+i);
        schedule();
        ctx.lineJoin='round';ctx.lineCap='round';
        for(let level=max;level>=0;level--){
            const path=new Path2D();
            for(const i of ids){const t=cache.get(level+'-'+i);if(t)outline(t,v,path,labels,level);}
            ctx.strokeStyle='rgba(21,37,50,.64)';ctx.lineWidth=[2.9,2.15,1.55][level];ctx.stroke(path);
            ctx.strokeStyle=['#fff3cd','#f6e8a6','#b8edf2'][level];ctx.lineWidth=[1.25,.95,.78][level];ctx.stroke(path);
        }
        const used=drawLabels(ctx,labels,max,v);
        overlay.dataset.level=String(max);overlay.dataset.labels=used.map(p=>p.name).join(' · ');
        overlay.dataset.engine=kernel?'wasm':'js';
        status.textContent=pending.size?'Loading nearby boundaries…':visible.some(k=>failed.has(k))?'Some boundary tiles unavailable':
            ['Countries','States and provinces','Districts, counties and statistical regions where available'][max];
        credit.hidden=false;
    }};
})();
