let terrainImage,terrainLoad,heights,heightLoad,detailRequest='';
const detailCache=new Map();
async function imageAt(url) {
    const image=new Image();
    image.src=url;
    await image.decode();
    return image;
}
function loadTerrain(){
    if(terrainImage)return;
    if(!terrainLoad)terrainLoad=imageAt(assets.terrain||'./src/terrain.jpg').then(image=>{
        terrainImage=image;dirty=true;
        if(mode==='terrain')renderLegend('terrain');
    }).catch(()=>{if(mode==='terrain')$('key-source').textContent='Terrain unavailable. Select Terrain again to retry.'}).finally(()=>terrainLoad=null);
}
function showHeight(){
    if(!pin)return;
    const note=element('div','');
    $('readings').append(note);
    const [lat,lon]=pin;
    const update=()=>{
        if(!note.isConnected||!heights)return;
        const i=4*indexAt(lat,lon,3600,1800);
        const h=heights[i]*256+heights[i+1]-12000;
        note.textContent=(h<0?'Below sea level · ':'Elevation · ')+Math.abs(h).toLocaleString()+' m';
    };
    if(heights){update();return}
    if(!heightLoad)heightLoad=imageAt(assets.heights||'./src/heights.png').then(image=>heights=pixels(image))
        .catch(()=>{}).finally(()=>heightLoad=null);
    heightLoad.then(update);
}
function regionalDetail(v){
    if(!assets.detailTiles||height>.85||mode!=='satellite'||!draw?.hardware)return null;
    const x=clamp(Math.floor((wrap(lon)+180)/30),0,11),y=clamp(Math.floor((90-lat)/30),0,5),key=x+'-'+y;
    if(detailCache.has(key))return detailCache.get(key);
    if(!v.moving&&detailRequest!==key){
        detailRequest=key;
        imageAt('./src/detail/'+key+'.jpg').then(image=>{
            if(detailCache.size>=5)detailCache.delete(detailCache.keys().next().value);
            detailCache.set(key,{image,origin:[x/12,y/6]});dirty=true;
        }).catch(()=>{}).finally(()=>{if(detailRequest===key)detailRequest=''});
    }
    return null;
}
function legendRow(color,code,description){
    const line=element('div','','legend-entry');
    const swatch=element('i','');swatch.style.background=color;
    line.append(swatch,element('span',code,'legend-code'),element('span',description));
    $('legend').append(line);
}
function ramp(stops,labels){
    const scale=element('div','','ramp');
    scale.style.background='linear-gradient(90deg,'+stops.join(',')+')';
    const axis=element('div','','axis');labels.forEach(text=>axis.append(element('span',text)));
    $('legend').append(scale,axis);
}
function renderLegend(name){
    const g=grids[name],box=$('legend');box.replaceChildren();
    $('key-title').textContent={climate:'Climate classes',aridity:'Moisture balance',terrain:'Physical relief',infrared:'Infrared brightness'}[name]||'';
    $('key-source').textContent=g?.credit||(name==='terrain'?(terrainImage?'GEBCO 2025 · Elevation in metres':'Loading shaded relief…'):'Geostationary satellites · 10.8 μm');
    $('opacity-row').hidden=!g;
    if(name==='climate'){
        let group='';
        const names={A:'Tropical',B:'Dry',C:'Temperate',D:'Continental',E:'Polar'};
        for(const [code,desc,color] of g.classes.slice(1)){
            if(group!==code[0]){group=code[0];box.append(element('h3',group+'  /  '+names[group]))}
            legendRow(color,code,desc);
        }
    }else if(name==='aridity'){
        box.append(element('h3','Precipitation / reference ET'));
        const ranges=['< 0.05','0.05–0.20','0.20–0.50','0.50–0.65','≥ 0.65'];
        g.classes.slice(1).forEach((entry,i)=>legendRow(entry[2],ranges[i],entry[1]));
    }else if(name==='terrain'){
        box.append(element('h3','Elevation above sea level'));
        ramp(['#50846a','#b2b175','#be9a68','#9b775f','#f7f8f5'],['0','700','1,500','3,000','6,500+']);
        box.append(element('h3','Depth below sea level'));
        ramp(['#4d8594','#12314c','#061325'],['0','4,500','11,000']);
        box.append(element('p','Shading shows ridges and valleys. Select a point for its mean elevation.'));
    }else if(name==='infrared'){
        ramp(['#161616','#777','#fff'],['Warmer','Colder']);
        box.append(element('p','Cold, high cloud tops often appear bright. Use the time slider to follow their movement.'));
    }
}

