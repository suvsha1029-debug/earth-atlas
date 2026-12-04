// All terrain edits are local scenarios. The source elevation and climate grids stay immutable.
const lab=$('lab'), model=$('model'), ink=$('scenario-globe');
const sampleCount=97, storageKey='earth-atlas.terrain-scenario.v1';
let selectingRegion=false, firstCorner=null, draft=null, applied=null, modelMesh=null, globeMesh=null;
let compareOriginal=false,yaw=-.35,pitch=.67,orbitPointer=null,revision=0,labReady=false;
const initialRegion={south:26.8,north:33.2,west:78,span:10,shape:'ridge',amount:0,scale:18};
function validScenario(s){
    return s && ['south','north','west','span','amount','scale'].every(k=>Number.isFinite(s[k])) &&
        s.north<=90&&s.south>=-90&&s.north-s.south>=.5&&s.north-s.south<=45&&s.span>=.5&&s.span<=60&&
        Math.abs(s.west)<=180&&Math.abs(s.amount)<=3000&&s.scale>=1&&s.scale<=36&&['ridge','dome','plain'].includes(s.shape);
}
async function ensureHeights(){
    if(!heights){
        if(!heightLoad)heightLoad=imageAt(assets.heights||'./src/heights.png').then(img=>heights=pixels(img)).finally(()=>heightLoad=null);
        await heightLoad;
        if(!heights)throw Error('Elevation grid unavailable');
    }
}
function bilinearHeight(lat,lon){
    const x=(wrap(lon)+180)*10-.5,y=clamp((90-lat)*10-.5,0,1799);
    const x0=Math.floor(x),y0=Math.floor(y),u=x-x0,v=y-y0;
    function at(col,row){
        const i=4*(clamp(row,0,1799)*3600+(col+3600)%3600);
        return heights[i]*256+heights[i+1]-12000;
    }
    return (at(x0,y0)*(1-u)+at(x0+1,y0)*u)*(1-v)+(at(x0,y0+1)*(1-u)+at(x0+1,y0+1)*u)*v;
}
function influence(u,v,shape){
    const x=2*u-1,y=2*v-1;
    const edge=Math.max(0,1-x*x)*Math.max(0,1-y*y);
    if(shape==='dome')return edge*edge*Math.exp(-2*(x*x+y*y));
    if(shape==='plain')return Math.min(1,edge*edge*4);
    return edge*Math.exp(-13*(y-.38*x)**2-1.6*x*x);
}
function makeMesh(s){
    const vertices=[],width=s.span*111.2*Math.max(.01,Math.cos((s.south+s.north)*.5*rad));
    const length=(s.north-s.south)*111.2;
    for(let j=0;j<sampleCount;j++)for(let i=0;i<sampleCount;i++){
        const u=i/(sampleCount-1),v=j/(sampleCount-1);
        const lat=s.north-v*(s.north-s.south),lon=s.west+u*s.span;
        const base=bilinearHeight(lat,lon);
        vertices.push({x:(u-.5)*width,y:(v-.5)*length,base,weight:influence(u,v,s.shape),n:basis(lat,lon).n});
    }
    return {vertices,width,length};
}
function centre(s){return [(s.north+s.south)/2,wrap(s.west+s.span/2)]}
function elevation(p,amount){return p.base+amount*p.weight}
const reliefStops=[[-9000,[16,45,66]],[-1,[56,115,136]],[0,[100,163,143]],[400,[135,174,148]],[1400,[178,174,135]],[3000,[166,137,112]],[4500,[183,165,150]],[5700,[242,242,233]]];
function faceColour(z,shade){
    let i=1;while(i<reliefStops.length-1&&z>reliefStops[i][0])i++;
    const [a,low]=reliefStops[i-1],[b,high]=reliefStops[i],t=clamp((z-a)/(b-a),0,1);
    return 'rgb('+low.map((c,k)=>Math.round(clamp((c+(high[k]-c)*t)*shade,0,255))).join(',')+')';
}
function drawFaces(ctx,mesh,projected,amount,scale,stride,walls){
    const faces=[],V=mesh.vertices,N=sampleCount;
    function add(ids,fill){
        const pts=ids.map(i=>projected[i]);if(pts.some(p=>!p||!p.visible))return;
        faces.push({pts,fill,depth:pts.reduce((s,p)=>s+p.depth,0)/pts.length});
    }
    function tri(a,b,c){
        const p=V[a],q=V[b],r=V[c];
        const za=elevation(p,amount),zb=elevation(q,amount),zc=elevation(r,amount);
        const ux=q.x-p.x,uy=q.y-p.y,vx=r.x-p.x,vy=r.y-p.y;
        const uz=(zb-za)*scale/1000,vz=(zc-za)*scale/1000;
        const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,len=Math.hypot(nx,ny,nz);
        const light=clamp((-.48*nx-.46*ny+.74*nz)/Math.max(.00001,len),-.7,1);
        add([a,b,c],faceColour((za+zb+zc)/3,.66+.44*light));
    }
    for(let j=0;j<N-1;j+=stride)for(let i=0;i<N-1;i+=stride){
        const a=j*N+i,b=a+stride,c=a+stride*N,d=c+stride;
        tri(a,b,d);tri(a,d,c);
    }
    if(walls){
        for(let k=0;k<N-1;k++){
            for(const [a,b] of [[k,k+1],[(N-1)*N+k,(N-1)*N+k+1],[k*N,(k+1)*N],[k*N+N-1,(k+1)*N+N-1]]){
                const p=projected[a],q=projected[b];
                const pts=[p,q,walls[b],walls[a]];
                faces.push({pts,fill:'#5d645e',depth:pts.reduce((s,p)=>s+p.depth,0)/4});
            }
        }
    }
    faces.sort((a,b)=>a.depth-b.depth);
    ctx.lineWidth=.55;ctx.lineJoin='round';
    for(const {pts,fill} of faces){
        ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);
        for(const p of pts.slice(1))ctx.lineTo(p.x,p.y);
        ctx.closePath();ctx.fillStyle=ctx.strokeStyle=fill;ctx.fill();ctx.stroke();
    }
}
function setupSurface(c){
    const w=c.clientWidth,h=c.clientHeight,r=Math.min(devicePixelRatio||1,1.55);
    if(c.width!==Math.round(w*r)||c.height!==Math.round(h*r)){c.width=Math.round(w*r);c.height=Math.round(h*r)}
    const ctx=c.getContext('2d');ctx.setTransform(r,0,0,r,0,0);ctx.clearRect(0,0,w,h);
    return {ctx,w,h};
}
function renderModel(){
    if(!lab.open||!modelMesh||!labReady)return;
    const {ctx,w,h}=setupSurface(model),mesh=modelMesh,s=draft;
    const amount=compareOriginal?0:s.amount;
    const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    const heightsNow=mesh.vertices.map(p=>elevation(p,amount));
    const zmin=Math.min(...heightsNow),zmax=Math.max(...heightsNow);
    const span=Math.max(mesh.width,mesh.length);
    const floor=Math.min(...mesh.vertices.map(p=>Math.min(p.base,elevation(p,s.amount))))*s.scale/1000-.045*span;
    function position(p,z){
        const side=p.x*cy-p.y*sy,front=p.x*sy+p.y*cy;
        return {x:side,y:front*sp-z*cp,depth:front*cp+z*sp,visible:true};
    }
    const projected=mesh.vertices.map((p,i)=>position(p,heightsNow[i]*s.scale/1000));
    const bottom=mesh.vertices.map(p=>position(p,floor));
    const bounds=[...projected,...bottom];
    // Use both states when framing so toggling the comparison preserves the scale.
    for(const p of mesh.vertices) bounds.push(position(p,p.base*s.scale/1000),position(p,elevation(p,s.amount)*s.scale/1000));
    const xs=bounds.map(p=>p.x),ys=bounds.map(p=>p.y);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),btm=Math.max(...ys);
    const fit=Math.min(w*.90/(right-left),h*.82/(btm-top));
    for(const p of [...projected,...bottom]){
        p.x=w*.5+(p.x-(left+right)*.5)*fit;p.y=h*.49+(p.y-(top+btm)*.5)*fit;
    }
    if(meshPainter===undefined)meshPainter=createMeshPainter();
    if(!meshPainter?.(ctx,w,h,mesh,projected,bottom,heightsNow,s))drawFaces(ctx,mesh,projected,amount,s.scale,1,bottom);
    $('model-caption').textContent=(compareOriginal?'Original terrain':'Edited scenario')+' · '+s.scale+'× vertical';
    const middle=mesh.vertices[(mesh.vertices.length-1)/2],m=h=>Math.round(h).toLocaleString()+' m';
    $('lab-stats').replaceChildren(element('div','Centre elevation · '+m(middle.base)+' → '+m(elevation(middle,amount))),
        element('div','Patch range · '+m(zmin)+' to '+m(zmax)));
    $('baseline').setAttribute('aria-pressed',String(compareOriginal));$('edited').setAttribute('aria-pressed',String(!compareOriginal));
}
let queued=false;
function queueModel(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;renderModel()})}}
function updateControls(){
    $('landform').value=draft.shape;$('uplift').value=draft.amount;$('model-scale').value=draft.scale;
    $('scale-value').textContent=draft.scale+'×';$('move-value').textContent=(draft.amount>0?'+':'')+draft.amount+' m';
    $('restore-model').hidden=!applied;
}
async function openLab(s=applied||initialRegion){
    islandStudy.clearPlacement();
    snowStudy.clearPlacement();
    const id=++revision;
    labReady=false;draft={...s};modelMesh=null;compareOriginal=false;
    if(!lab.open)lab.showModal();
    setupSurface(model);updateControls();$('lab-stats').textContent='';$('lab-climate').textContent='';
    $('apply-model').disabled=true;$('lab-bounds').textContent='Loading regional terrain…';
    try{
        await ensureHeights();
        if(id!==revision||!lab.open)return;
        modelMesh=makeMesh(draft);labReady=true;
        const [a,b]=centre(draft),g=grids.climate,entry=g.classes[g.data[indexAt(a,b,g.width,g.height)]];
        $('lab-bounds').textContent=coordinates(draft.south,draft.west)+'  →  '+coordinates(draft.north,wrap(draft.west+draft.span));
        $('lab-climate').textContent='Original climate at centre · '+(entry?entry[0]+' · '+entry[1]:'No classification');
        $('apply-model').disabled=false;queueModel();
    }catch{$('lab-bounds').textContent='Elevation data could not be loaded. Close the lab and retry.'}
}
$('terrain-lab').onclick=()=>openLab();
$('scenario-tag').onclick=()=>openLab();
$('baseline').onclick=()=>{compareOriginal=true;queueModel()};
$('edited').onclick=()=>{compareOriginal=false;queueModel()};
for(const id of ['uplift','landform','model-scale'])$(id).oninput=()=>{
    draft.amount=+$('uplift').value;draft.scale=+$('model-scale').value;draft.shape=$('landform').value;
    if(id==='landform'&&labReady)modelMesh=makeMesh(draft);
    compareOriginal=false;updateControls();queueModel();
};
model.onpointerdown=e=>{orbitPointer=[e.clientX,e.clientY];model.setPointerCapture(e.pointerId)};
model.onpointermove=e=>{if(!orbitPointer)return;yaw+=(e.clientX-orbitPointer[0])*.009;pitch=clamp(pitch+(e.clientY-orbitPointer[1])*.006,.15,1.48);orbitPointer=[e.clientX,e.clientY];queueModel()};
model.onpointerup=model.onpointercancel=model.onlostpointercapture=()=>orbitPointer=null;
model.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')yaw+=e.key==='ArrowLeft'?-.12:.12;
    else pitch=clamp(pitch+(e.key==='ArrowUp'?-.10:.10),.15,1.48);queueModel();
};
new ResizeObserver(queueModel).observe(model);
function endSelection(){
    selectingRegion=false;firstCorner=null;$('pick-region').hidden=true;canvas.classList.remove('picking');
    dirty=true;
}
$('draw-region').onclick=()=>{
    lab.close();setRotate(false);selectingRegion=true;firstCorner=null;$('pick-region').hidden=false;
    $('pick-tip').textContent='Select the first corner on Earth.';canvas.classList.add('picking');canvas.focus();
};
$('cancel-region').onclick=()=>{endSelection();openLab(draft||initialRegion)};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&selectingRegion)endSelection()});
function regionCorner(point){
    if(!firstCorner){
        firstCorner=point;$('pick-tip').textContent='Select the opposite corner. Drag to rotate if needed.';dirty=true;return;
    }
    const dx=wrap(point[1]-firstCorner[1]);
    const s={...initialRegion,west:wrap(dx>=0?firstCorner[1]:point[1]),span:Math.abs(dx),
        south:Math.min(firstCorner[0],point[0]),north:Math.max(firstCorner[0],point[0])};
    if(!validScenario(s)){$('pick-tip').textContent='Choose an opposite corner 0.5–60° away in longitude and 0.5–45° in latitude.';return}
    endSelection();openLab(s);
}
function persistScenario(){
    try{if(applied)localStorage.setItem(storageKey,JSON.stringify(applied));else localStorage.removeItem(storageKey)}catch{}
}
async function restoreSavedScenario(){
    try{
        const saved=JSON.parse(localStorage.getItem(storageKey));if(!validScenario(saved))return;
        await ensureHeights();if(applied)return;
        applied=saved;globeMesh=makeMesh(applied);dirty=true;
    }catch{}
}
$('apply-model').onclick=()=>{
    applied={...draft};globeMesh=modelMesh;persistScenario();lab.close();endSelection();choose('terrain');
    $('regions').value='custom';fly(...centre(applied),clamp(Math.max(applied.span,applied.north-applied.south)/39,.19,1.4));
};
$('restore-model').onclick=()=>{applied=null;globeMesh=null;persistScenario();lab.close();dirty=true};
let inkVisible=false;
function renderScenarioGlobe(v){
    if(islandStudy.paint(v)){$('scenario-tag').hidden=true;inkVisible=true;return}
    if(snowStudy.paint(v)){$('scenario-tag').hidden=true;inkVisible=true;return}
    const display=applied&&globeMesh&&mode==='terrain';
    $('scenario-tag').hidden=!applied||selectingRegion;
    $('scenario-tag').textContent=display?'Scenario · '+applied.scale+'× relief · Edit':'Edit saved scenario';
    if(!display&&!firstCorner){if(inkVisible){setupSurface(ink);inkVisible=false}return}
    const {ctx}=setupSurface(ink);inkVisible=true;
    function project(n,r){
        const z=dot(n,v.n),k=v.f*r/(v.d-r*z);
        return {x:v.cx+dot(n,v.right)*k,y:v.cy-dot(n,v.up)*k,depth:z*r,visible:z*v.d>=1};
    }
    if(display){
        const s=applied,pts=globeMesh.vertices.map(p=>project(p.n,1+elevation(p,s.amount)*s.scale/6371000));
        drawFaces(ctx,globeMesh,pts,s.amount,s.scale,2,null);
    }
    if(firstCorner){
        const p=project(basis(...firstCorner).n,1);
        if(p.visible){ctx.strokeStyle='#faf9dd';ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,7,0,7);ctx.stroke()}
    }
}

