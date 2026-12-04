// Build filled vector paths from a continuous interpolation of model cell centres.
// Colours use the same physical or relative thresholds throughout a season.
function paintContourField(ctx,skin,values,layer,colour,svgBand){
    const {W,H,texW,texH,nearest}=skin;
    const stride=3,width=W*stride+2,height=H*stride+2;
    const weights=t=>[(1-t)**3/6,(3*t**3-6*t*t+4)/6,(-3*t**3+3*t*t+3*t+1)/6,t**3/6];
    function sampleAxis(length,count){
        return Array.from({length:count},(_,i)=>{
            const pos=(i-.5)/stride-.5,base=Math.floor(pos);
            return weights(pos-base).map((w,k)=>[clamp(base+k-1,0,length-1),w]);
        });
    }
    const xs=sampleAxis(W,width),ys=sampleAxis(H,height),rows=new Float32Array(width*H);
    for(let r=0;r<H;r++)for(let x=0;x<width;x++){
        let sum=0;for(const [c,w] of xs[x])sum+=w*values[nearest[r*W+c]];
        rows[r*width+x]=sum;
    }
    const samples=new Float32Array(width*height);
    let low=Infinity,high=-Infinity;
    for(let r=0;r<height;r++)for(let x=0;x<width;x++){
        let sum=0;for(const [j,w] of ys[r])sum+=w*rows[j*width+x];
        samples[r*width+x]=sum;low=Math.min(low,sum);high=Math.max(high,sum);
    }
    const rain=layer==='liquid'||layer==='rain';
    const step={heights:200,temp:4,snow:10}[layer];
    const thresholds=rain?[.002,.005,.01,.02,.035,.055,.08,.12,.18,.26,.36]:
        Array.from({length:Math.max(0,Math.floor(high/step)-Math.floor(low/step))},(_,i)=>(Math.floor(low/step)+i+1)*step);
    const levels=thresholds.filter(v=>v>low&&v<=high);
    const bands=d3.contours().size([width,height]).thresholds(levels)(samples);
    if(svgBand)svgBand('M0 0H'+texW+'V'+texH+'H0Z',colour(layer,low));
    else{ctx.fillStyle=colour(layer,low);ctx.fillRect(0,0,texW,texH)}
    const sx=texW/(W*stride),sy=texH/(H*stride);
    for(const band of bands){
        const commands=[];
        function command(op,coords){commands.push(op+coords.map(x=>x.toFixed(2)).join(' '))}
        const path=svgBand?{moveTo:(...p)=>command('M',p),quadraticCurveTo:(...p)=>command('Q',p),closePath:()=>commands.push('Z')}:new Path2D();
        for(const polygon of band.coordinates)for(const ring of polygon){
            // Round the interpolation segments in the same way for every contour.
            const n=ring.length-1;if(n<3)continue;
            for(let i=0;i<n;i++){
                const p=ring[i],q=ring[(i+1)%n],mx=((p[0]+q[0])*.5-1)*sx,my=((p[1]+q[1])*.5-1)*sy;
                if(i===0){const last=ring[n-1];path.moveTo(((last[0]+p[0])*.5-1)*sx,((last[1]+p[1])*.5-1)*sy)}
                path.quadraticCurveTo((p[0]-1)*sx,(p[1]-1)*sy,mx,my);
            }
            path.closePath();
        }
        const fill=colour(layer,band.value+(step||0)*.4);
        if(svgBand){svgBand(commands.join(''),fill);continue}
        ctx.fillStyle=fill;ctx.fill(path,'evenodd');
        ctx.strokeStyle=layer==='snow'?'rgba(35,79,87,.36)':'rgba(27,54,58,.27)';
        ctx.lineWidth=Math.max(.8,Math.min(texW,texH)/800);ctx.stroke(path);
    }
}

function drawContourSVG(svg,skin,run,layer,colour){
    const node=(tag,attributes)=>{
        const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
        for(const [k,v] of Object.entries(attributes))n.setAttribute(k,v);
        return n;
    };
    const {texW:w,texH:h}=skin;
    svg.setAttribute('viewBox','0 0 '+w+' '+h);
    const defs=node('defs',{}),clip=node('clipPath',{id:'cut-outline-clip'});
    clip.append(node('path',{d:skin.outline,'clip-rule':'evenodd'}));defs.append(clip);
    const group=node('g',{'clip-path':'url(#cut-outline-clip)'});
    paintContourField(null,skin,run[layer],layer,colour,(d,fill)=>{
        group.append(node('path',{d,fill,'fill-rule':'evenodd',stroke:'#254d58','stroke-opacity':'.34','stroke-width':'.6','vector-effect':'non-scaling-stroke'}));
    });
    // The clip can extend past a custom selection into the neighbouring coastline tile.
    const viewport=node('svg',{x:0,y:0,width:w,height:h,overflow:'hidden'});
    if(skin.tracePath){
        const trace=node('clipPath',{id:'cut-trace-clip'});
        trace.append(node('path',{d:skin.tracePath,'clip-rule':'evenodd'}));defs.append(trace);
        const clipped=node('g',{'clip-path':'url(#cut-trace-clip)'});clipped.append(group);viewport.append(clipped);
    }else viewport.append(group);
    svg.replaceChildren(defs,viewport);
}

// Draw the surrounding geography as vector coastline and graticule at close range.
// Outside a full-Earth viewport the normal satellite globe supplies the horizon.
function vectorNeighbourhood(ctx,v){
    if(v.d>1.35)return;
    const corners=[[0,0],[v.w,0],[v.w,v.h],[0,v.h]].map(([x,y])=>hit(v,x,y));
    if(corners.some(n=>!n))return;
    const reach=Math.max(...corners.map(n=>Math.acos(clamp(dot(n,v.n),-1,1))/rad));
    ctx.save();ctx.fillStyle='#20465a';ctx.fillRect(0,0,v.w,v.h);
    function project(a,b){
        const n=basis(a,b).n,k=v.f/(v.d-dot(n,v.n));
        return [v.cx+k*dot(n,v.right),v.cy-k*dot(n,v.up)];
    }
    const land=new Path2D();
    for(const tile of nearbyTiles){
        if(dot(tile.n,v.n)<Math.cos(Math.min(179,reach+9)*rad))continue;
        for(const ring of tile.rings){
            for(let j=0;j<ring.length;j+=2){
                const p=project(ring[j+1],ring[j]);if(!j)land.moveTo(...p);else land.lineTo(...p);
            }
            land.closePath();
        }
    }
    ctx.fillStyle='#526e61';ctx.fill(land);
    const [lat,lon]=angles(v.n),step=reach<2?.5:reach<8?2:5;
    const span=Math.abs(lat)+reach>85?180:Math.min(180,reach/Math.max(.05,Math.cos((Math.abs(lat)+reach)*rad)));
    const south=Math.max(-89.99,lat-reach),north=Math.min(89.99,lat+reach);
    const west=lon-span,east=lon+span;
    ctx.beginPath();
    function curve(a,b,c,d){
        const steps=Math.max(2,Math.ceil(Math.max(Math.abs(a-c),Math.abs(b-d))/2));
        for(let i=0;i<=steps;i++){const p=project(a+(c-a)*i/steps,b+(d-b)*i/steps);if(i)ctx.lineTo(...p);else ctx.moveTo(...p)}
    }
    for(let a=Math.ceil(south/step)*step;a<=north;a+=step)curve(a,west,a,east);
    for(let b=Math.ceil(west/step)*step;b<=east;b+=step)curve(south,b,north,b);
    ctx.strokeStyle='rgba(192,220,218,.14)';ctx.lineWidth=.7;ctx.stroke();
    ctx.font='11px system-ui';ctx.textBaseline='middle';ctx.fillStyle='#b7cfcc';
    // Place degree labels on the actual graticule, avoiding the edge controls.
    const labelLon=angles(hit(v,26,v.cy))[1],labelLat=angles(hit(v,v.cx,76))[0];
    for(let a=Math.ceil(south/step)*step;a<=north;a+=step){
        const [x,y]=project(a,labelLon);if(y>85&&y<v.h-40&&x>=0&&x<v.w*.35)ctx.fillText(Math.abs(a)+'°'+(a<0?'S':'N'),x+4,y-6);
    }
    for(let b=Math.ceil(west/step)*step;b<=east;b+=step){
        const [x,y]=project(labelLat,b),longitude=wrap(b);
        if(x>48&&x<v.w-48&&y>=50&&y<v.h*.35)ctx.fillText(Math.abs(longitude)+'°'+(longitude<0?'W':'E'),x+4,y);
    }
    ctx.restore();
}
const nearbyTiles=Object.entries(shorelines.tiles).map(([key,packed])=>{
    const [lon,lat]=key.split(',').map(Number);
    const rings=packed.map(ring=>{
        let x=0,y=0;
        return ring.map((v,i)=>i%2?(y+=v)/1000:(x+=v)/1000);
    });
    return {n:basis(lat+5,lon+5).n,rings};
});
