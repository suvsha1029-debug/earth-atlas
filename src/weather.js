// Fetch only the requested point. A late reply must never replace another point's forecast.
const forecastCache = new Map();
let forecastPoint, weatherRequest;
function element(tag, text, className) {
    const node=document.createElement(tag);
    node.textContent=text;
    if(className) node.className=className;
    return node;
}
const measurement=(value,unit)=>Number.isFinite(value)?value.toLocaleString(undefined,{maximumFractionDigits:1})+' '+unit:'—';
function renderForecast(data) {
    const c=data.current, d=data.daily, u=data.current_units, du=data.daily_units;
    $('wx-status').textContent='Model conditions · '+c.time.replace('T',' ')+' · '+data.timezone;
    const bearing=Number.isFinite(c.wind_direction_10m)?' from '+['N','NE','E','SE','S','SW','W','NW'][Math.round(c.wind_direction_10m/45)%8]:'';
    const metrics=[
        ['Air temperature',measurement(c.temperature_2m,u.temperature_2m)],
        ['Wind at 10 m',measurement(c.wind_speed_10m,u.wind_speed_10m)+bearing],
        ['Cloud cover',measurement(c.cloud_cover,'%')],
    ];
    $('wx-now').replaceChildren(...metrics.map(([label,value])=>{
        const box=element('div','');box.append(element('small',label),element('strong',value));return box;
    }));
    const table=document.createElement('table'),head=table.createTHead().insertRow();
    for(const title of ['Local day','Low / high','Rain¹','New snow','Max wind'])head.append(element('th',title));
    const body=table.createTBody();
    d.time.forEach((date,i)=>{
        const rain=Number.isFinite(d.rain_sum[i])&&Number.isFinite(d.showers_sum[i])?d.rain_sum[i]+d.showers_sum[i]:null;
        const row=body.insertRow();
        for(const value of [date.slice(5),measurement(d.temperature_2m_min[i],'°')+' / '+measurement(d.temperature_2m_max[i],'°'),measurement(rain,du.rain_sum),measurement(d.snowfall_sum[i],du.snowfall_sum),measurement(d.wind_speed_10m_max[i],du.wind_speed_10m_max)])row.append(element('td',value));
    });
    $('wx-days').replaceChildren(element('h3','Three-day forecast'),table,element('small','¹ Includes rain showers. Temperatures in °C.'));
}
async function loadForecast(force=false) {
    weatherRequest?.abort();
    const controller=new AbortController();weatherRequest=controller;
    const [latitude,longitude]=forecastPoint.map(v=>v.toFixed(3)),key=latitude+','+longitude;
    $('wx-now').replaceChildren();$('wx-days').replaceChildren();
    $('wx-status').textContent='Loading forecast…';
    const cached=forecastCache.get(key);
    if(!force && cached && Date.now()-cached.saved<600000){renderForecast(cached.data);return}
    const query=new URLSearchParams({latitude,longitude,timezone:'auto',forecast_days:'3',
        current:'temperature_2m,wind_speed_10m,wind_direction_10m,cloud_cover',
        daily:'temperature_2m_min,temperature_2m_max,rain_sum,showers_sum,snowfall_sum,wind_speed_10m_max'});
    const timeout=setTimeout(()=>controller.abort(),18000);
    try{
        const res=await fetch('https://api.open-meteo.com/v1/forecast?'+query,{signal:controller.signal});
        if(!res.ok)throw Error(String(res.status));
        const data=await res.json();
        if(controller!==weatherRequest)return;
        renderForecast(data);
        if(forecastCache.size>=25)forecastCache.delete(forecastCache.keys().next().value);
        forecastCache.set(key,{saved:Date.now(),data});
    }catch{
        if(controller!==weatherRequest)return;
        if(cached){
            renderForecast(cached.data);
            $('wx-status').textContent+=' · Saved forecast, refresh unavailable';
        }else $('wx-status').textContent='Forecast unavailable. Check your connection and try Refresh.';
    }finally{clearTimeout(timeout)}
}
function openWeather(){
    forecastPoint=pin?[...pin]:[lat,lon];
    $('wx-place').textContent=coordinates(...forecastPoint);
    $('weather').showModal();loadForecast();
}
$('pin-weather').onclick=$('weather-open').onclick=openWeather;
$('wx-refresh').onclick=()=>loadForecast(true);
$('weather').addEventListener('close',()=>{weatherRequest?.abort();weatherRequest=null});
setInterval(()=>{if($('weather').open&&!document.hidden)loadForecast()},600000);

// Read the advertised acquisition time instead of assuming that the wall clock
// matches the latest delivered mosaic.
const wms='https://view.eumetsat.int/geoserver/wms';
const cloudLayer='mumi:worldcloudmap_ir108', threeHours=10800000;
let cloudFrames=[],frameIndex=0,loopTimer,cloudRequest,lastCloudCheck=0;
function stopLoop(){clearInterval(loopTimer);loopTimer=null;$('play').textContent='Play loop'}
function displayFrame(i){
    frameIndex=i;const item=cloudFrames[i];if(!item)return;
    $('steps').value=i;
    $('loop-time').textContent=new Date(item.time).toISOString().slice(0,16).replace('T',' ')+' UTC';
    $('loop-credit').textContent='© EUMETSAT '+new Date(item.time).getUTCFullYear()+' · 3-hour composites';
    dirty=true;
}
async function fetchClouds(force=false){
    if(cloudRequest)return;
    if(!force&&cloudFrames.length&&Date.now()-lastCloudCheck<600000){displayFrame(frameIndex);return}
    const controller=new AbortController();cloudRequest=controller;stopLoop();
    const signal=controller.signal,timeout=setTimeout(()=>controller.abort(),45000);
    $('refresh-loop').disabled=true;$('loop-time').textContent='Checking satellite acquisitions…';
    try{
        const cap=await fetch(wms+'?service=WMS&request=GetCapabilities&version=1.3.0',{signal,cache:'no-cache'});
        if(!cap.ok)throw Error('Catalogue unavailable');
        const doc=new DOMParser().parseFromString(await cap.text(),'application/xml');
        const name=[...doc.getElementsByTagNameNS('*','Name')].find(n=>n.textContent===cloudLayer);
        const time=name?.parentElement.querySelector('Dimension[name="time"]')?.getAttribute('default');
        const latest=Date.parse(time);
        if(!Number.isFinite(latest))throw Error('No published observation time');
        const times=Array.from({length:4},(_,i)=>latest-(3-i)*threeHours);
        const frames=await Promise.allSettled(times.map(async time=>{
            const existing=cloudFrames.find(item=>item.time===time);if(existing)return existing;
            const query=new URLSearchParams({service:'WMS',version:'1.3.0',request:'GetMap',layers:cloudLayer,styles:'',crs:'CRS:84',bbox:'-180,-90,180,90',width:1536,height:768,format:'image/png',transparent:'TRUE',time:new Date(time).toISOString()});
            const res=await fetch(wms+'?'+query,{signal});
            if(!res.ok||!res.headers.get('Content-Type')?.startsWith('image/'))throw Error('Missing frame');
            const image=await createImageBitmap(await res.blob());
            const check=pixels(image,32,16);
            if(!check.some((x,i)=>i%4===3&&x>0)){image.close();throw Error('Empty frame')}
            return {time,image};
        }));
        const received=frames.filter(r=>r.status==='fulfilled').map(r=>r.value);
        if(!received.length)throw Error('Imagery unavailable');
        cloudFrames=received;lastCloudCheck=Date.now();
        $('steps').max=received.length-1;
        $('steps').disabled=$('play').disabled=received.length<2;
        displayFrame(received.length-1);
    }catch{
        if(cloudFrames.length){displayFrame(frameIndex);$('loop-time').textContent+=' · refresh unavailable'}
        else $('loop-time').textContent='Imagery unavailable · retry ↻';
    }finally{clearTimeout(timeout);cloudRequest=null;$('refresh-loop').disabled=false}
}
$('steps').oninput=e=>{stopLoop();displayFrame(+e.target.value)};
$('play').onclick=()=>{
    if(loopTimer){stopLoop();return}
    $('play').textContent='Pause';
    loopTimer=setInterval(()=>displayFrame((frameIndex+1)%cloudFrames.length),1000);
};
$('refresh-loop').onclick=()=>fetchClouds(true);
setInterval(()=>{if(mode==='infrared'&&!document.hidden)fetchClouds()},600000);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopLoop()});

