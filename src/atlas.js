const $=id=>document.getElementById(id), canvas=$('earth'), rad=Math.PI/180;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),wrap=x=>((x+180)%360+360)%360-180;
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const unit=a=>{const len=Math.hypot(...a);return a.map(x=>x/len)};
function basis(lat,lon){
    const a=lat*rad,b=lon*rad,c=Math.cos(a),s=Math.sin(a),x=Math.cos(b),y=Math.sin(b);
    return {n:[c*x,c*y,s],right:[-y,x,0],up:[-s*x,-s*y,c]};
}
function angles(p){return [Math.asin(clamp(p[2],-1,1))/rad,Math.atan2(p[1],p[0])/rad]}
function hit(v,x,y){
    const u=(x-v.cx)/v.f,w=(v.cy-y)/v.f,b=-v.d/Math.sqrt(1+u*u+w*w),disc=b*b+1-v.d*v.d;
    if(disc<0)return null;
    const t=(-b-Math.sqrt(disc))/Math.sqrt(1+u*u+w*w);
    return v.n.map((n,i)=>(v.d-t)*n+t*(u*v.right[i]+w*v.up[i]));
}
function indexAt(lat,lon,w,h){return clamp(Math.floor((90-lat)*h/180),0,h-1)*w+Math.floor((wrap(lon)+180)*w/360)%w}
function coordinates(lat,lon){return Math.abs(lat).toFixed(2)+'° '+(lat<0?'S':'N')+' · '+Math.abs(lon).toFixed(2)+'° '+(lon<0?'W':'E')}
const regions=[['Whole Earth',18,75,2],['South Asia',24,80,.8],['East Asia',36,112,.94],['North Asia',63,100,1.15],['Central Asia',44,67,.85],['Southeast Asia',8,109,1.05],['West Asia',31,48,.86],['Africa',1,20,1.55],['Europe',54,17,1.06],['North America',42,-101,1.3],['South America',-16,-60,1.4],['Oceania',-23,149,1.35],['Antarctica',-84,20,1.1]];
regions.forEach((r,i)=>$('regions').add(new Option(r[0],i)));
$('regions').add(new Option('Custom view','custom'));$('regions').lastChild.disabled=true;
let lat=18,lon=75,height=2,goal=[lat,lon,height],dirty=true,mode='satellite',clouds=false,night=false,rotate=false,pin=null,draw,images={};
const grids={},reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
function view(w=canvas.clientWidth,h=canvas.clientHeight,thumbnail=false){
    const v=basis(thumbnail?22:lat,thumbnail?65:lon),d=thumbnail?3:1+height;
    const small=w<=800||h<=620;
    let light=unit(v.n.map((n,i)=>.73*n-.61*v.right[i]+.33*v.up[i]));
    if(night&&mode==='satellite'&&!thumbnail){
        const date=new Date(),day=(date-Date.UTC(date.getUTCFullYear(),0,1))/86400000;
        light=basis(23.44*Math.sin((day-80)*Math.PI*2/365.24),180-15*(date.getUTCHours()+date.getUTCMinutes()/60)).n;
    }
    const radius=thumbnail?w*.465:Math.min((small?w*.47:(w-245)*.46),h*(small?.36:.405));
    const lowPanel=!thumbnail&&w<=675&&document.body.classList.contains('playing-world')&&!$('arrival').hidden&&$('arrival').open;
    return {...v,d,w,h,cx:thumbnail?w*.5:workbench.center(w),cy:h*(lowPanel?.35:thumbnail?.5:small?.47:.5),f:radius*Math.sqrt(8),light,night,ratio:thumbnail?1:Math.min(devicePixelRatio||1,2.5)};
}
function fly(a,b,h){const close=document.body.classList.contains('playing-world')||document.body.classList.contains('move-picking');goal=[clamp(a,-89.99,89.99),wrap(b),clamp(h,studioBridge.minimumZoom()??(close?.009:.19),3.6)];setRotate(false);dirty=true}
function zoom(f){fly(goal[0],goal[1],goal[2]*f)}
function setRotate(v){rotate=v;$('rotate').setAttribute('aria-pressed',v);if(v)$('regions').value='custom'}
function goRegion(i){pin=null;showPin();$('regions').value=i;fly(...regions[i].slice(1))}
$('regions').onchange=e=>goRegion(+e.target.value);
$('home').onclick=()=>goRegion(0);$('plus').onclick=()=>zoom(.74);$('minus').onclick=()=>zoom(1/.74);
$('rotate').onclick=()=>setRotate(!rotate);
$('clouds').onclick=()=>{clouds=!clouds;$('clouds').setAttribute('aria-pressed',clouds);dirty=true};
$('sun').onclick=()=>{night=!night;$('sun').setAttribute('aria-pressed',night);dirty=true};
$('opacity').oninput=()=>{$('opacity-value').textContent=$('opacity').value+'%';dirty=true};
$('help').onclick=$('credit').onclick=()=>$('guide').showModal();
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{$('full').hidden=true}};
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('position').onclick=()=>{ $('lat').value=lat.toFixed(3);$('lon').value=lon.toFixed(3);$('jump').showModal()};
$('form').onsubmit=e=>{e.preventDefault();pin=[+$('lat').value,+$('lon').value];$('regions').value='custom';fly(...pin,.64);showPin();$('jump').close()};
function row(parent,color,label){const div=document.createElement('div'),swatch=document.createElement('i');swatch.style.background=color;div.append(swatch,document.createTextNode(label));parent.append(div)}
function showPin(){
    $('point').hidden=!pin;dirty=true;if(!pin)return;
    $('coords').textContent=coordinates(...pin);$('readings').replaceChildren();
    for(const [name,g] of Object.entries(grids)){
        const entry=g.classes[g.data[indexAt(...pin,g.width,g.height)]];
        row($('readings'),entry?.[2]||'#647182',entry?entry[1]:(name==='climate'?'Climate':'Aridity')+' · no data');
    }
    showHeight();
}
$('clear').onclick=()=>{pin=null;showPin()};
function syncMarker(v){
    const m=$('marker');m.hidden=true;if(!pin)return;
    const p=basis(...pin).n,z=dot(p,v.n);
    if(z*v.d<=1)return;
    m.style.left=(v.cx+v.f*dot(p,v.right)/(v.d-z))+'px';m.style.top=(v.cy-v.f*dot(p,v.up)/(v.d-z))+'px';m.hidden=false;
}
const modes=[['satellite','Satellite','Natural colour'],['terrain','Terrain','Elevation & relief'],['climate','Climate zones','Köppen–Geiger'],['aridity','Aridity','Moisture balance'],['infrared','Cloud loop','Satellite infrared']];
function choose(name,keepEdits=false){
    if(!keepEdits||!studioBridge.applied())islandStudy.clearPlacement();
    snowStudy.clearPlacement();
    mode=name;dirty=true;const g=grids[name];
    for(const btn of $('layers').children)btn.setAttribute('aria-pressed',btn.dataset.mode===name);
    $('clouds').disabled=$('sun').disabled=name!=='satellite';$('key').hidden=name==='satellite';
    $('key').open=name!=='satellite'&&innerWidth>800;
    $('loop').hidden=name!=='infrared'; stopLoop();
    if(name==='terrain')loadTerrain();
    if(name==='infrared')fetchClouds();
    renderLegend(name);
    $('credit').textContent=g?.credit||({terrain:'GEBCO 2025 · GMT',infrared:'Infrared imagery · EUMETSAT',satellite:'Imagery · NASA Blue Marble'})[name];
}
let dragPiece=false;
const pointers=new Map();let start=null,dragged=false,span=0;
function distance(){const [a,b]=pointers.values();return Math.hypot(a[0]-b[0],a[1]-b[1])}
canvas.onpointerdown=e=>{if(e.button!==0)return;canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);start=[e.clientX,e.clientY];dragged=pointers.size>1;dragPiece=workbench.mode()==='select'&&!dragged&&islandStudy.grab(...start);if(dragged)span=distance();setRotate(false)};
canvas.onpointermove=e=>{
    const old=pointers.get(e.pointerId);if(!old)return;pointers.set(e.pointerId,[e.clientX,e.clientY]);
    if(pointers.size===2){const next=distance();if(next>0&&span>0)zoom(span/next);span=next;dragged=true;return}
    if(Math.hypot(e.clientX-start[0],e.clientY-start[1])>3)dragged=true;
    if(dragged&&dragPiece){
        const position=hit(view(),e.clientX,e.clientY);
        if(position){
            const [a,b]=angles(position);
            islandStudy.pickPoint([clamp(a+dragPiece[0],-90,90),wrap(b+dragPiece[1])]);
        }
        return;
    }
    if(dragged){const scale=height/view().f/rad;fly(goal[0]+(e.clientY-old[1])*scale,goal[1]-(e.clientX-old[0])*scale/Math.max(.3,Math.cos(lat*rad)),goal[2]);$('regions').value='custom'}
};
function inspect(x,y){
    const p=hit(view(),x,y);
    if(selectingRegion){if(p)regionCorner(angles(p));return}
    if(workbench.mode()==='select'){
        if(p&&islandStudy.pickPoint(angles(p)))return;
        if(islandStudy.inspectClimate(x,y))return;
        if(p)workbench.selectCountry(angles(p));
    }else if(workbench.mode()==='pin'){if(p)workbench.place(x,y,angles(p))}
    else if(workbench.mode()==='terraform')studioBridge.inspect(x,y);
}
let globeClick=false,lastSelection=null;
canvas.onpointerup=e=>{
    globeClick=pointers.has(e.pointerId)&&pointers.size===1&&!dragged&&document.elementFromPoint(e.clientX,e.clientY)===canvas;
    pointers.delete(e.pointerId);
};
canvas.onlostpointercapture=canvas.onpointercancel=e=>{if(pointers.delete(e.pointerId)){globeClick=false;dragged=true;dragPiece=false}};
canvas.onclick=e=>{
    if(!globeClick)return;
    globeClick=false;
    if(e.detail===2){
        if(lastSelection){islandStudy.doublePick(lastSelection);return}
        const target=hit(view(),e.clientX,e.clientY);if(target&&workbench.mode()==='navigate'){fly(...angles(target),height*.58);$('regions').value='custom'}
        return;
    }
    lastSelection=islandStudy.pickContext(e.clientX,e.clientY)||(selectingRegion?'box':null);
    inspect(e.clientX,e.clientY);
};
canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY*(e.deltaMode?15:1),-200,200)*.0017))};
canvas.onkeydown=e=>{
    const step=height*3;
    const moves={ArrowLeft:[0,-step],ArrowRight:[0,step],ArrowUp:[step,0],ArrowDown:[-step,0]};
    if(moves[e.key]){e.preventDefault();const [a,b]=moves[e.key];fly(goal[0]+a,goal[1]+b,goal[2]);$('regions').value='custom'}
    else if(e.key==='Enter'){e.preventDefault();if(!e.repeat)inspect(view().cx,view().cy)}
    else if(e.key==='+'||e.key==='=')zoom(.75);
    else if(e.key==='-')zoom(1/.75);
    else if(e.key==='Home')goRegion(0);
};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){workbench.activate('navigate');workbench.dismiss();pin=null;showPin()}});
function stars(){
    const c=$('stars'),w=c.width=c.clientWidth,h=c.height=c.clientHeight,ctx=c.getContext('2d');
    let seed=127;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
    for(let i=0;i<w*h/1550;i++){const x=rand()*w,y=rand()*h;ctx.fillStyle='rgba(200,221,248,'+(.08+.50*rand()**2)+')';ctx.beginPath();ctx.arc(x,y,.24+.65*rand(),0,7);ctx.fill()}
    dirty=true;
}
window.addEventListener('resize',stars);stars();
let last=0,lastMinute=-1,wasMoving=false;
function frame(now){
    const dt=Math.min((now-last)/1000,.1);last=now;
    if($('studio-dialog').open){requestAnimationFrame(frame);return}
    if(rotate){goal[1]=wrap(goal[1]+dt*2);dirty=true}
    const delta=[goal[0]-lat,wrap(goal[1]-lon),goal[2]-height];
    const moving=Math.max(...delta.map(Math.abs))>.0001;
    if(dirty||moving||wasMoving||(night&&Math.floor(Date.now()/60000)!==lastMinute)){
        const t=reduced||!moving?1:1-Math.exp(-dt*13);
        lat+=delta[0]*t;lon=wrap(lon+delta[1]*t);height+=delta[2]*t;
        const v=view();v.moving=moving;
        v.surface=mode==='terrain'?terrainImage:mode==='infrared'?cloudFrames[frameIndex]?.image:null;
        v.detail=regionalDetail(v);
        draw(v,grids[mode],clouds&&mode==='satellite'?clamp(height,0,1):0,+$('opacity').value/100);
        renderScenarioGlobe(v);syncMarker(v);workbench.markers(v);$('center').textContent=coordinates(lat,lon);$('alt').textContent=Math.round(height*6371).toLocaleString()+' km altitude';
        dirty=false;wasMoving=moving;lastMinute=Math.floor(Date.now()/60000);
    }
    studioBridge.animate(now);
    requestAnimationFrame(frame);
}
function grid(width,height,data,classes,credit){
    const colors=new Uint8Array(classes.length*4);
    classes.forEach((entry,i)=>{if(entry)colors.set([...entry[2].slice(1).match(/../g).map(s=>parseInt(s,16)),255],4*i)});
    return {width,height,data,classes,colors,credit};
}
async function boot(){
    await Promise.all(Object.entries(assets.images).map(async([name,url])=>{const img=new Image();img.src=url;await img.decode();images[name]=img}));
    for(const [name,classes] of Object.entries(assets.classes)){
        const image=images[name],rgba=pixels(image);
        grids[name]=grid(image.width,image.height,Uint8Array.from({length:rgba.length/4},(_,i)=>rgba[i*4]),classes,name==='climate'?'Beck et al. · 1991–2020':'Global-AI v3.1 · 1970–2000');
    }
    if(assets.detailTiles){
        const {createAtlas}=await import('./atlas-three.js?v=bench1');
        draw=createAtlas(canvas,images,shader);
    }else draw=createGPU(canvas,images);
    if(draw)draw.hardware=true;
    $('renderer').textContent=draw?.atlas?'Graphics · Three.js':draw?'Graphics · WebGL 2':'Graphics · software rendering';
    if(!draw)draw=createCPU(canvas,images);
    for(const [name,label,desc] of modes){
        const b=document.createElement('button'),pic=document.createElement('canvas'),caption=document.createElement('span');
        b.className='layer';pic.className='preview';pic.width=pic.height=98;
        const v=view(98,98,true);draw(v,grids[name],name==='satellite'?1:0,1);
        pic.getContext('2d').drawImage(canvas,0,0,98,98);
        caption.textContent=label;const sub=document.createElement('small');sub.textContent=desc;caption.append(sub);
        if(name==='terrain'||name==='infrared'){
            const symbol=element('span',name==='terrain'?'△':'☁','layer-symbol');
            symbol.setAttribute('aria-hidden','true');b.append(symbol);
        }else b.append(pic);
        b.append(caption);b.dataset.mode=name;b.onclick=()=>studioBridge.selectAtlas(name);$('layers').append(b);
    }
    choose('satellite');$('status').hidden=true;$('terrain-lab').disabled=false;restoreSavedScenario();requestAnimationFrame(frame);
    $('snow-open').disabled=false;
    $('game-start').disabled=false;
    if(location.hash==='#terrain-studio'){
        const params=new URLSearchParams(location.search);
        const code=Object.hasOwn(countries,params.get('a'))?params.get('a'):'IND';
        let second=Object.hasOwn(countries,params.get('b'))?params.get('b'):'USA';
        if(code===second)second=code==='USA'?'IND':'USA';
        studioBridge.show({code,second},code);
    }
    if(location.hash==='#snow-study')snowStudy.open();
    if(['#gujarat-island','#world-builder'].includes(location.hash))islandStudy.open();
    if(location.hash==='#china-arctic')islandStudy.arcticDemo();
    if(location.hash==='#country-exchange'){await islandStudy.open();$('exchange-tools').open=true}
}
function reportBootError(err){
    $('status').textContent='The Earth imagery could not be displayed. '+err.message;
    console.error(err);
}

