const islandStudy=(()=>{
    const dialog=$('island-lab'),surface=$('island-map');
    let box=null,target=[14,63],world=terrainMove(),pick=null,first=null;
    let site,baseline,scenario,selected,ridge,atSea=true,placed=false,loading=false;
    let flight=null,cutEnd=null;
    let pendingBox=null,seasonPair=null,climateFrame=null,seasonTimer=0,sourceView=false,inspectedCell=null,placedPoints=null;
    let seasonLayer='snow',climateRequest=null;
    let drop=null,fromGlobe=false,preview=null;
    let peer=null,flat=false,trace=[];
    let yaw=-.15,pitch=.88,zoomLevel=1,localPoints=[],pointer;
    const palettes={
        heights:[[0,[103,156,128]],[450,[166,182,137]],[1200,[181,155,107]],[2400,[159,128,108]],[3200,[235,225,200]]],
        temp:[[-35,[162,162,230]],[-15,[92,159,213]],[0,[159,216,231]],[12,[115,181,162]],[28,[226,196,137]],[38,[192,96,63]]],
        snow:[[0,[82,126,102]],[30,[128,171,159]],[70,[184,216,222]],[100,[247,252,255]]],
        liquid:[[0,[72,79,79]],[.025,[61,136,151]],[.12,[96,191,203]],[.30,[217,247,255]]],
        rain:[[0,[57,77,86]],[.025,[68,135,153]],[.12,[102,187,194]],[.30,[220,247,232]]]
    };
    function colour(layer,value,shade=1){
        const stops=palettes[layer];let k=1;
        while(k<stops.length-1&&value>stops[k][0])k++;
        const [low,a]=stops[k-1],[high,b]=stops[k],t=clamp((value-low)/(high-low),0,1);
        return 'rgb('+a.map((s,i)=>Math.round(clamp((s+t*(b[i]-s))*shade,0,255))).join(',')+')';
    }
    function fmt(x){return Math.round(x).toLocaleString('en-US')}
    function chooseCentre(){
        return site.cells.reduce((best,c)=>Math.hypot(c.x,c.y)<Math.hypot(best.x,best.y)?c:best);
    }
    function cornerHeights(run,patch=site){
        const levels=new Float64Array(patch.source.length),count=new Uint8Array(levels.length);
        for(const cell of patch.cells)for(const k of cell.corners){levels[k]+=run.heights[cell.i];count[k]++}
        const {W,H,nearest}=patch.skin;
        return levels.map((v,k)=>count[k]?v/count[k]:run.heights[nearest[Math.min(H-1,Math.floor(k/(W+1)))*W+Math.min(W-1,k%(W+1))]]);
    }
    function texture(run,layer,patch=site){
        if(run.drawLayer!==layer){run.texture=cutoutTexture(patch.skin,run,layer,colour);run.drawLayer=layer}
        return run.texture;
    }
    function simulate(){
        if(!site)return;
        seasonPair=null;climateFrame=null;
        const t=+$('island-time').value,wind=$('island-wind').value,amount=+$('island-height').value;
        baseline=world.run(site,false,t,wind,0,ridge);scenario=world.run(site,true,t,wind,amount,ridge);
        for(const run of [baseline,scenario])run.corners=cornerHeights(run);
        if(peer){
            const f=world.forcing;
            peer.model.setForcing(f?{source:f.ocean,ocean:f.source,sourceElevation:f.oceanElevation,oceanElevation:f.sourceElevation}:null);
            peer.original=peer.model.run(peer.site,false,t,wind,0,peer.site.cells[0]);
            peer.moved=peer.model.run(peer.site,true,t,wind,box.otherAmount||0,peer.site.cells[box.otherRidge||0]||peer.site.cells[0]);
            peer.moved.corners=cornerHeights(peer.moved,peer.site);
        }
        $('island-height-value').textContent=fmt(amount)+' m';
        const summary=$('island-results');summary.replaceChildren();
        const table=document.createElement('table');
        for(const [i,row] of [
            ['Area averages','Original','Moved'],
            ['Air temperature',baseline.mean.toFixed(1)+' °C',scenario.mean.toFixed(1)+' °C'],
            ['Rain potential',baseline.meanRain.toFixed(3),scenario.meanRain.toFixed(3)],
            ...(world.forcing?[['Reference wind',baseline.speed.toFixed(1)+' m/s',scenario.speed.toFixed(1)+' m/s']]:[])
        ].entries()){
            const tr=table.insertRow();row.forEach((val,j)=>{const cell=document.createElement(i&&j?'td':'th');cell.textContent=val;tr.append(cell)});
        }
        summary.append(table);refresh();if(placed&&!sourceView)renderSeason();dirty=true;
    }
    function inspectCell(){
        const c=selected,i=c.i,loc=angles(atSea?c.dest:c.point),run=atSea?scenario:baseline;
        $('island-inspect').textContent=coordinates(...loc)+' · '+fmt(run.heights[i])+' m elevation · '+run.temp[i].toFixed(1)+' °C · '+run.rain[i].toFixed(3)+' rain potential.';
    }
    function refresh(){
        if(!site||!dialog.open)return;
        $('island-before').setAttribute('aria-pressed',!atSea);$('island-after').setAttribute('aria-pressed',atSea);
        const layer=$('island-layer').value,p=palettes[layer],legend=$('island-legend');
        const units={heights:'Elevation (m)',temp:(world.forcing?'Modelled':'Illustrative')+' temperature (°C)',rain:'Relative rain potential'};
        legend.replaceChildren(element('strong',units[layer]));
        for(const [v] of p){const item=element('span',String(v));item.style.setProperty('--tone',colour(layer,v));legend.append(item)}
        inspectCell();drawLocal();
    }
    function drawLocal(){
        if(!site||!dialog.open||!baseline)return;
        const run=atSea?scenario:baseline,layer=$('island-layer').value;
        if(flat){drawContourSVG($('cut-vector'),site.skin,run,layer,colour);return}
        const {ctx,w,h}=setupSurface(surface);
        const ca=Math.cos(yaw),sa=Math.sin(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
        const scale=Math.min(w,h*1.24)/site.span*.92*zoomLevel;
        localPoints=site.planar.map(([x,y],i)=>{
            const side=x*ca-y*sa,front=x*sa+y*ca,z=run.corners[i]*.018;
            return [w*.5+side*scale,h*.51+(front*sp-z*cp)*scale,front*cp+z*sp,true];
        });
        drawCutout(ctx,w,h,localPoints,world.width,world.height,texture(run,layer),true);
        const p=selected.corners.map(k=>localPoints[k]);
        const x=p.reduce((s,a)=>s+a[0],0)/4,y=p.reduce((s,a)=>s+a[1],0)/4;
        ctx.beginPath();ctx.arc(x,y,4,0,2*Math.PI);ctx.strokeStyle='#152a32';ctx.lineWidth=4;ctx.stroke();ctx.strokeStyle='#fff4c9';ctx.lineWidth=2;ctx.stroke();
    }
    function fit(){yaw=-.15;pitch=.88;zoomLevel=1;drawLocal()}
    function reset(){
        atSea=true;selected=ridge=chooseCentre();$('island-time').value='6';$('island-layer').value='heights';$('island-wind').value='west';$('island-height').value=0;
        $('season-month').value=6;$('arrival-weather').value='usual';$('snow-feedback').checked=true;seasonLayer='snow';
        fit();simulate();
    }
    function sample(lat,lon){const i=4*indexAt(lat,lon,3600,1800);return heights[i]*256+heights[i+1]-12000}
    function countryBox(code,other){
        const {west,north,span,tall}=countries[code];return {west,north,span,tall,country:code,exchangeWith:other};
    }
    function rebuild(bounds,destination){
        const simulation=terrainMove(bounds,destination),s=simulation.prepare(sample);
        const china=bounds&&Math.abs(simulation.origin[0]-34)<.00001&&Math.abs(wrap(simulation.origin[1]-112))<.00001;
        const arctic=Math.abs(destination[0]-79)<.00001&&Math.abs(wrap(destination[1]-30))<.00001;
        if(china&&arctic)simulation.setForcing(arcticTrip.climate);
        if(!s.cells.length)throw Error('That box contains only water. Pick land again.');
        if(Math.abs(s.sourceArea-s.islandArea)>Math.max(.01,s.sourceArea*1e-8)||s.maxDiff!==0)throw Error('Footprint matching failed.');
        if(simulation.reference&&s.shallowest>=-200)throw Error('The preset needs deep water.');
        s.planar=s.source.map(p=>[simulation.R*dot(p,simulation.sourceAxes.right),-simulation.R*dot(p,simulation.sourceAxes.up)]);
        s.span=Math.max(20,...s.planar.flat().map(Math.abs))*2;
        s.skin=prepareCutout(simulation,bounds,s);
        let counterpart=null;
        if(bounds?.exchangeWith){
            const other=countryBox(bounds.exchangeWith,bounds.country);
            const model=terrainMove(other,simulation.origin),patch=model.prepare(sample);
            if(!patch.cells.length||patch.maxDiff||Math.abs(patch.sourceArea-patch.islandArea)>.01)throw Error('The second terrain could not be matched.');
            patch.skin=prepareCutout(model,other,patch);counterpart={model,site:patch};
        }
        site=s;world=simulation;box=bounds;target=destination;peer=counterpart;
        s.skin.refinePhoto().then(updated=>{
            if(!updated||site!==s)return;
            for(const run of [baseline,scenario])if(run?.drawLayer==='heights')run.drawLayer=null;
            if($('island-layer').value==='heights'){drawLocal();dirty=true}
        });
        forcingControls();
        if(!world.reference&&+$('island-time').value>11)$('island-time').value='6';
        $('move-name').textContent=peer?countries[box.country].name+' → '+countries[box.exchangeWith].name:(china?'Central China':bounds?'Land near '+coordinates(...world.origin):'Gujarat')+' → '+(arctic?'Arctic Ocean':world.reference?'Arabian Sea':coordinates(...destination));
        $('exchange-report').hidden=!peer;
        const showIndiaCredit=bounds?.country==='IND'||bounds?.exchangeWith==='IND';
        $('move-india-credit').hidden=!showIndiaCredit;
        $('globe-india-credit').hidden=!showIndiaCredit;
        $('island-match').textContent=fmt(s.sourceArea)+' km² at source → '+fmt(s.islandArea)+' km² at destination · '+fmt(s.cells.length)+' paired cells · '+s.maxDiff+' m maximum elevation difference before edits. Destination ground or seabed ranges from '+fmt(s.deepest)+' to '+fmt(s.shallowest)+' m relative to sea level.';
        selected=ridge=chooseCentre();$('island-loading').hidden=true;$('island-body').hidden=false;
    }
    function forcingControls(){
        $('island-days').disabled=!world.forcing;
        $('move-forcing').textContent=world.forcing?'NASA POWER · 1991–2020 climate or July 2024 weather':'Illustrative season. Load geographic inputs for this move.';
        $('move-climate').hidden=!!world.forcing;$('move-climate').disabled=false;
    }
    const climateCache=new Map();
    async function getClimate(point){
        const [latitude,longitude]=point.map(x=>x.toFixed(3)),key=latitude+','+longitude;
        if(climateCache.has(key))return climateCache.get(key);
        const ranges=[['climatology','1991','2020','JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ')],['daily','20240715','20240717',['20240715','20240716','20240717']]];
        const batches=await Promise.all(ranges.map(async ([period,start,end,keys])=>{
            const params=new URLSearchParams({latitude,longitude,parameters:'T2M,WS10M',community:'RE',format:'JSON',start,end});
            const response=await fetch('https://power.larc.nasa.gov/api/temporal/'+period+'/point?'+params,{signal:AbortSignal.timeout(30000)});
            if(!response.ok)throw Error('Climate service unavailable');
            const data=await response.json(),p=data.properties.parameter;
            const values=keys.map(k=>[p.T2M[k],p.WS10M[k]]);
            if(values.some(([t,v])=>!(Number.isFinite(t)&&t>-95&&t<65&&Number.isFinite(v)&&v>=0)))throw Error('Missing climate data');
            return {values,z:data.geometry.coordinates[2]};
        }));
        const z=batches[0].z;if(!Number.isFinite(z)||z < -500)throw Error('Missing elevation');
        const result={values:batches.flatMap(b=>b.values),z};climateCache.set(key,result);return result;
    }
    async function loadClimate(){
        const current=world;if(current.forcing||climateRequest===current)return;
        climateRequest=current;$('move-climate').disabled=true;$('move-forcing').textContent='Reading both NASA POWER series…';
        if(placed)$('arrival-data').textContent='Illustrative climate · loading local NASA data…';
        try{
            const [a,b]=await Promise.all([getClimate(current.origin),getClimate(current.ocean)]);
            if(current!==world)return;
            world.setForcing({source:a.values,ocean:b.values,sourceElevation:a.z,oceanElevation:b.z});forcingControls();simulate();
        }catch{if(current===world){forcingControls();$('move-forcing').textContent='Local data unavailable. Using illustrative seasons. You can retry.';if(placed)$('arrival-data').textContent='Illustrative climate · local data unavailable'}}
        finally{if(current===climateRequest)climateRequest=null}
    }
    $('move-climate').onclick=loadClimate;
    async function open(){
        clearPlacement(true);snowStudy.clearPlacement();endSelection();if(!dialog.open)dialog.showModal();
        if(site){refresh();return}
        if(loading)return;loading=true;
        try{
            await ensureHeights();
            rebuild(box,target);reset();
        }catch(error){$('island-loading').textContent='Island experiment unavailable. '+error.message+' Reopen to retry.'}
        finally{loading=false}
    }
    function stopFlight(){
        if(flight)cancelAnimationFrame(flight.frame);
        flight=null;$('island-target-globe').textContent='Destination';dirty=true;
    }
    function stopMonths(){clearInterval(seasonTimer);seasonTimer=0;$('season-play').textContent='Play year';$('season-play').setAttribute('aria-label','Play months')}
    function renderSeason(){
        if(!placed||sourceView||!scenario)return;
        const month=+$('season-month').value,weather=$('arrival-weather').value,feedback=$('snow-feedback').checked;
        if(!seasonPair){
            const input=+$('island-time').value;
            seasonPair=[seasonalSnow(world,site,false,baseline,input,feedback),seasonalSnow(world,site,true,scenario,input,feedback)];
            if(peer){
                peer.year=seasonalSnow(peer.model,peer.site,true,peer.moved,input,feedback);
                peer.originalYear=seasonalSnow(peer.model,peer.site,false,peer.original,input,feedback);
            }
        }
        const original=seasonPair[0](month,'usual');
        climateFrame=seasonPair[1](month,weather);
        if(peer){
            peer.frame=peer.year(month,weather);
            const summary=(from,to,patch,before,frame)=>countries[from].name+' in '+countries[to].name+' · '+before.mean.toFixed(1)+' → '+frame.mean.toFixed(1)+' °C · '+Math.round(frame.cover)+'% snow · '+frame.wet.toFixed(3)+' rain potential · '+fmt(frame.heights.reduce((sum,z,i)=>sum+z*patch.cells[i].area,0)/patch.sourceArea)+' m mean elevation';
            $('exchange-comparison').replaceChildren(element('p',summary(box.country,box.exchangeWith,site,original,climateFrame)),element('p',summary(box.exchangeWith,box.country,peer.site,peer.originalYear(month,'usual'),peer.frame)));
        }
        const cell=inspectedCell===null?null:site.cells[inspectedCell];
        $('land-coordinates').textContent=(cell?'Cell ':'From ')+coordinates(...(cell?angles(cell.point):world.origin))+' → '+coordinates(...(cell?angles(cell.dest):target));
        const temp=inspectedCell===null?climateFrame.mean:climateFrame.temp[inspectedCell];
        const before=inspectedCell===null?original.mean:original.temp[inspectedCell];
        const snow=inspectedCell===null?climateFrame.cover:climateFrame.snow[inspectedCell];
        $('season-date').textContent=monthNames[month];$('season-month').setAttribute('aria-valuetext',monthNames[month]);
        $('arrival-temp').textContent=temp.toFixed(1)+' °C';
        $('arrival-delta').textContent=Math.abs(temp-before)<.05?'Same as source':Math.abs(temp-before).toFixed(1)+'° '+(temp<before?'colder':'warmer')+' than source';
        $('arrival-snow').textContent=Math.round(snow)+'%';
        $('arrival-area').textContent=inspectedCell===null?fmt(climateFrame.cover*site.sourceArea/100)+' km² covered':'Selected terrain cell';
        $('arrival-all').hidden=inspectedCell===null;
        if(weather!=='usual'){
            const usual=seasonPair[1](month,'usual'),difference=climateFrame.cover-usual.cover;
            $('arrival-effect').textContent='After three days, snow covers '+climateFrame.cover.toFixed(1)+'% of the land. A typical month gives '+usual.cover.toFixed(1)+'%.';
            if(Math.abs(difference)<.05)$('arrival-effect').textContent='This spell changes average snow cover by less than 0.1 percentage point.';
        }else $('arrival-effect').textContent=!feedback?'Snow cooling is off.':climateFrame.cooling<.05?'Snow cooling is below 0.1 °C this month.':'Reflected sunlight cools the land by '+climateFrame.cooling.toFixed(1)+' °C on average.';
        $('arrival-data').textContent=world.forcing?'Simulation · NASA climate inputs':climateRequest===world?'Illustrative climate · loading local NASA data…':'Simulation · illustrative climate inputs';
        const scales={snow:'Snow cover · 0 → 100%',temp:'Temperature · −35 → 38 °C',liquid:'Relative rainfall · 0 → 0.30+',heights:'Elevation · 0 → 3,200+ m'};
        $('arrival-key').textContent=scales[seasonLayer]+(inspectedCell===null?' · tap land to inspect':'');$('arrival-key').style.setProperty('--ramp','linear-gradient(to right,'+palettes[seasonLayer].map(([v])=>colour(seasonLayer,v)).join(',')+')');
        for(const button of document.querySelectorAll('[data-paint]'))button.setAttribute('aria-pressed',button.dataset.paint===seasonLayer);
        dirty=true;
    }
    $('season-month').oninput=()=>{stopMonths();renderSeason()};
    $('arrival-weather').onchange=renderSeason;
    $('snow-feedback').onchange=()=>{seasonPair=null;renderSeason()};
    $('arrival-all').onclick=()=>{inspectedCell=null;renderSeason()};
    for(const button of document.querySelectorAll('[data-paint]'))button.onclick=()=>{seasonLayer=button.dataset.paint;renderSeason()};
    $('season-play').onclick=()=>{
        if(seasonTimer){stopMonths();return}
        $('season-play').textContent='Pause';$('season-play').setAttribute('aria-label','Pause months');
        seasonTimer=setInterval(()=>{$('season-month').value=(+$('season-month').value+1)%12;renderSeason()},1200);
    };
    $('arrival').ontoggle=()=>{dirty=true;if(!$('arrival').open)stopMonths()};
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stopMonths()});
    function clearPlacement(preserveStudio=false){if(preserveStudio!==true)studioBridge.clear();stopFlight();stopMonths();placed=false;placedPoints=null;$('island-location').hidden=true;document.body.classList.remove('playing-world');dirty=true}
    function landingZoom(){return clamp(site.span/3200+Math.max(0,...scenario.heights)*8/6371000,.012,1.6)}
    function arrived(){
        $('arrival').hidden=false;$('arrival').open=true;renderSeason();
        if(!world.forcing)loadClimate();
    }
    function place(source,animate=false){
        dialog.close();endSelection();pin=null;showPin();choose('satellite');placed=true;
        sourceView=source;inspectedCell=null;$('arrival').hidden=true;
        document.body.classList.add('playing-world');$('island-place-title').textContent=$('move-name').textContent;
        $('land-coordinates').textContent=coordinates(...world.origin)+' → '+coordinates(...target);
        $('island-source-globe').textContent=peer?'Other country':'Source';
        $('island-location').hidden=false;$('key').open=false;$('regions').value='custom';fly(...(source?world.origin:world.ocean),landingZoom());
        if(animate&&!reduced)startFlight();
        if(!source&&!flight)arrived();
    }
    function startFlight(){
        const a=world.sourceAxes,goalNormal=basis(...world.ocean).n,cos=clamp(dot(a.n,goalNormal),-1,1);
        const angle=Math.acos(cos);if(angle<.002)return;
        const tangent=cos<-.999999?a.up:unit(goalNormal.map((n,i)=>n-cos*a.n[i]));
        const travel={start:performance.now(),frame:0,axes:a,lift:0};
        const close=landingZoom(),cruise=Math.min(1.45,.28+angle*.52);
        flight=travel;$('island-target-globe').textContent='Skip flight';
        // Follow the same rigid footprint along a great-circle arc.
        function advance(now){
            if(flight!==travel)return;
            const t=clamp((now-travel.start-220)/2000,0,1),ease=t*t*(3-2*t),phase=Math.PI*ease;
            const n=a.n.map((x,i)=>x*Math.cos(angle*ease)+tangent[i]*Math.sin(angle*ease));
            const ll=angles(n);travel.axes=basis(...ll);travel.lift=.035*Math.sin(phase);
            fly(...ll,close+cruise*Math.sin(phase));
            if(t<1)travel.frame=requestAnimationFrame(advance);
            else{stopFlight();fly(...world.ocean,close);arrived()}
        }
        advance(travel.start);
    }
    function preparePreview(){
        const model=terrainMove(pendingBox||box);
        const patch=pendingBox?model.prepare(sample):site;
        const skin=pendingBox?prepareCutout(model,pendingBox,patch):patch.skin;
        const tint=cutoutCanvas(skin.texW,skin.texH),ctx=tint.getContext('2d');
        ctx.drawImage(skin.mask,0,0);ctx.globalCompositeOperation='source-in';
        ctx.fillStyle='#c7ad7270';ctx.fillRect(0,0,tint.width,tint.height);
        ctx.globalCompositeOperation='source-over';ctx.strokeStyle='#ffe0a1';ctx.lineWidth=4;ctx.stroke(skin.path);
        const homeTint=cutoutCanvas(skin.texW,skin.texH),homeCtx=homeTint.getContext('2d');
        homeCtx.strokeStyle='#fff1dd';homeCtx.setLineDash([10,7]);homeCtx.lineWidth=4;homeCtx.stroke(skin.path);
        const axes=model.sourceAxes;
        preview={skin,origin:model.origin,levels:cutoutLevels(tint),original:cutoutLevels(homeTint),
            local:patch.source.map(n=>[dot(n,axes.right),dot(n,axes.up),dot(n,axes.n)])};
    }
    function onPiece(x,y){
        return pick==='destination'&&preview?.points&&pickCutout(preview.skin,preview.points,x,y)!==null;
    }
    function grab(x,y){
        const n=onPiece(x,y)&&hit(view(),x,y);
        if(!n)return null;
        const [a,b]=angles(n),center=drop||preview.origin;
        return [center[0]-a,wrap(center[1]-b)];
    }
    function paint(v){
        if(pick==='destination'&&preview){
            const {ctx,w,h}=setupSurface(ink),axes=basis(...(drop||preview.origin));
            const projectPoints=axes=>preview.local.map(([x,y,z])=>{
                const n=axes.n.map((a,k)=>a*z+axes.right[k]*x+axes.up[k]*y);
                const distance=dot(n,v.n),scale=v.f/(v.d-distance);
                return [v.cx+scale*dot(n,v.right),v.cy-scale*dot(n,v.up),distance,distance*v.d>=1];
            });
            preview.points=projectPoints(axes);
            if(drop)drawCutout(ctx,w,h,projectPoints(basis(...preview.origin)),preview.skin.W,preview.skin.H,preview.original,true);
            ctx.save();ctx.globalAlpha=.9;
            drawCutout(ctx,w,h,preview.points,preview.skin.W,preview.skin.H,preview.levels,true);
            ctx.restore();return true;
        }
        if((pick==='land'&&first&&cutEnd)||(pick==='trace'&&trace.length)){
            const a=first||trace[0],end=cutEnd||trace[trace.length-1],b=[end[0],a[1]+wrap(end[1]-a[1])];
            const corners=pick==='trace'?[...trace,b,a]:[a,[a[0],b[1]],b,[b[0],a[1]],a],{ctx}=setupSurface(ink);
            let continuous=false,allVisible=true;
            ctx.save();ctx.beginPath();
            for(let i=0;i<corners.length-1;i++){
                const [lat,lon]=corners[i],[nextLat,nextLon]=corners[i+1];
                const segments=Math.max(1,Math.ceil(Math.max(Math.abs(nextLat-lat),Math.abs(wrap(nextLon-lon)))/2));
                for(let k=0;k<=segments;k++){
                    const n=basis(lat+(nextLat-lat)*k/segments,lon+wrap(nextLon-lon)*k/segments).n,z=dot(n,v.n);
                    if(z*v.d<1){continuous=false;allVisible=false;continue}
                    const scale=v.f/(v.d-z),x=v.cx+scale*dot(n,v.right),y=v.cy-scale*dot(n,v.up);
                    if(continuous)ctx.lineTo(x,y);else ctx.moveTo(x,y);continuous=true;
                }
            }
            if(allVisible){ctx.closePath();ctx.fillStyle='rgba(255,187,107,.16)';ctx.fill()}
            ctx.lineWidth=2;ctx.setLineDash([7,4]);ctx.strokeStyle='#ffcc8f';ctx.stroke();ctx.restore();return true;
        }
        if(!placed)return studioBridge.paint(v);
        const {ctx,w,h}=setupSurface(ink),layer=$('island-layer').value;
        vectorNeighbourhood(ctx,v);
        const pieces=peer?[[site,scenario,false],[peer.site,peer.moved,false],[peer.site,peer.frame||peer.moved,true],[site,scenario,true]]:[[site,scenario,false],[site,scenario,true]];
        for(const [patch,terrain,isIsland] of pieces){
            const moving=isIsland&&flight;
            const points=(isIsland?patch.island:patch.source).map((normal,k)=>{
                let n=normal;
                if(moving){
                    const [x,y]=site.planar[k],east=x/world.R,north=-y/world.R,up=dot(site.source[k],world.sourceAxes.n),axes=flight.axes;
                    n=axes.n.map((p,i)=>p*up+axes.right[i]*east+axes.up[i]*north);
                }
                const z=dot(n,v.n),radius=isIsland?1+Math.max(0,terrain.corners[k])*8/6371000+(moving?flight.lift:0):1,scale=v.f*radius/(v.d-radius*z);
                return [v.cx+scale*dot(n,v.right),v.cy-scale*dot(n,v.up),radius*z,z*v.d>=1];
            });
            if(!points.some(p=>p[3]))continue;
            if(!isIsland&&!patch.seaTexture)patch.seaTexture=cutoutTexture(patch.skin,null,'sea',colour);
            const showEffects=climateFrame&&!flight&&!sourceView;
            if(isIsland&&patch===site)placedPoints=points;
            const modelRun=showEffects?(patch===site?climateFrame:peer.frame):terrain;
            drawCutout(ctx,w,h,points,patch.skin.W,patch.skin.H,isIsland?texture(modelRun,showEffects?seasonLayer:layer,patch):patch.seaTexture,isIsland&&!flight);
            if(isIsland&&patch===site&&showEffects&&inspectedCell!==null){
                const corners=site.cells[inspectedCell].corners.map(i=>points[i]);
                if(corners.every(p=>p[3])){
                    const x=corners.reduce((a,p)=>a+p[0],0)/4,y=corners.reduce((a,p)=>a+p[1],0)/4;
                    ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.lineWidth=4;ctx.strokeStyle='#152632';ctx.stroke();
                    ctx.lineWidth=2;ctx.strokeStyle='#ffe6ac';ctx.stroke();
                }
            }
        }
        return true;
    }
    $('island-from-lab').onclick=()=>{lab.close();open()};
    $('island-from-snow').onclick=()=>{$('snow-study').close();open()};
    $('island-before').onclick=()=>{atSea=false;refresh()};$('island-after').onclick=()=>{atSea=true;refresh()};
    $('island-show').onclick=()=>place(false,!peer);$('island-source-globe').onclick=()=>peer?reverseExchange():place(true);$('island-target-globe').onclick=()=>place(false);
    $('flat-mode').onclick=()=>{
        flat=!flat;$('flat-mode').setAttribute('aria-pressed',flat);surface.closest('.island-stage').hidden=flat;
        $('cut-vector').hidden=!flat;drawLocal();
    };
    function exchangeCountries(a,b){
        if(a===b){$('exchange-hint').textContent='Choose two different countries.';return}
        try{
            rebuild(countryBox(a,b),countries[b].anchor);baseline=null;reset();
            $('exchange-hint').textContent='Exchange both footprints at their original scale.';
            $('exchange-report').open=innerWidth>675;place(false);
        }catch(error){$('exchange-hint').textContent=error.message}
    }
    function reverseExchange(){
        const {country:a,exchangeWith:b,otherAmount=0,otherRidge=0}=box;
        const next=countryBox(b,a),f=world.forcing;
        next.otherAmount=+$('island-height').value;next.otherRidge=ridge.i;
        rebuild(next,countries[a].anchor);
        if(f){world.setForcing({source:f.ocean,ocean:f.source,sourceElevation:f.oceanElevation,oceanElevation:f.sourceElevation});forcingControls()}
        ridge=site.cells[otherRidge]||chooseCentre();$('island-height').value=otherAmount;simulate();place(false);
    }
    for(const [code,region] of Object.entries(countries).sort((a,b)=>a[1].name.localeCompare(b[1].name))){
        for(const id of ['exchange-a','exchange-b'])$(id).add(new Option(region.name,code));
    }
    $('exchange-a').value='JPN';$('exchange-b').value='NOR';
    $('exchange-go').onclick=()=>exchangeCountries($('exchange-a').value,$('exchange-b').value);
    if(location.protocol.startsWith('http')){
        const studio=element('button','Sculpt this pair in 3D');
        studio.onclick=()=>{
            const a=$('exchange-a').value,b=$('exchange-b').value;
            if(a===b){$('exchange-hint').textContent='Choose two different countries.';return}
            studioBridge.show({code:a,second:b},'pair'+a+b);
        };
        $('exchange-go').after(studio);
    }
    $('cut-vector').onclick=e=>{
        const svg=e.currentTarget,p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
        const {skin}=site,u=p.x/skin.texW,v=p.y/skin.texH;if(!skin.contains(u,v))return;
        selected=site.cells[skin.nearest[Math.floor(v*skin.H)*skin.W+Math.floor(u*skin.W)]];
        $('move-inspector').open=true;inspectCell();
    };
    for(const event of ['pointerdown','wheel','keydown'])canvas.addEventListener(event,()=>{if(flight){stopFlight();fly(...world.ocean,landingZoom());arrived()}},{passive:true});
    $('island-return').onclick=open;$('island-remove').onclick=clearPlacement;
    $('island-centre').onclick=()=>{ridge=selected;atSea=true;simulate()};
    $('island-reset').onclick=reset;$('island-home').onclick=fit;
    $('island-layer').onchange=refresh;
    for(const id of ['island-time','island-wind','island-height'])$(id).oninput=()=>{if(id==='island-height')atSea=true;if(id==='island-time')$('season-month').value=+$('island-time').value<12?$('island-time').value:6;simulate()};
    const monthNames='January February March April May June July August September October November December'.split(' ');
    monthNames.forEach((m,i)=>$('island-months').append(new Option(m,i)));
    [15,16,17].forEach((d,i)=>$('island-days').append(new Option(d+' July 2024',12+i)));
    function zoom(f){zoomLevel=clamp(zoomLevel*f,.75,3);drawLocal()}
    $('island-minus').onclick=()=>zoom(1/1.25);$('island-plus').onclick=()=>zoom(1.25);
    surface.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?1/1.1:1.1)};
    surface.onpointerdown=e=>{surface.setPointerCapture(e.pointerId);pointer={x:e.clientX,y:e.clientY,moved:false}};
    surface.onpointermove=e=>{
        if(!pointer)return;const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y;
        if(!pointer.moved&&Math.hypot(dx,dy)<3)return;
        pointer={x:e.clientX,y:e.clientY,moved:true};yaw+=dx*.008;pitch=clamp(pitch+dy*.007,.22,1.55);drawLocal();
    };
    surface.onpointerup=e=>{
        if(pointer&&!pointer.moved){
            const r=surface.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
            const hit=pickCutout(site.skin,localPoints,x,y);
            if(hit!==null){selected=site.cells[hit];$('move-inspector').open=true;inspectCell();drawLocal()}
        }pointer=null;
    };
    surface.onpointercancel=surface.onlostpointercapture=()=>pointer=null;
    surface.onkeydown=e=>{
        if(e.key==='+'||e.key==='=')zoom(1.25);else if(e.key==='-')zoom(.8);
        else if(e.key.startsWith('Arrow')){
            e.preventDefault();if(e.shiftKey){
                $('move-inspector').open=true;const dr={ArrowUp:-1,ArrowDown:1}[e.key]||0,dc={ArrowLeft:-1,ArrowRight:1}[e.key]||0;
                const r=selected.r+dr,c=selected.c+dc;if(r>=0&&r<world.height&&c>=0&&c<world.width)selected=site.grid.get(r*world.width+c)||selected;inspectCell();
            }else{yaw+=({ArrowLeft:-.12,ArrowRight:.12}[e.key]||0);pitch=clamp(pitch+({ArrowUp:.12,ArrowDown:-.12}[e.key]||0),.22,1.55)}
            drawLocal();
        }
    };
    new ResizeObserver(drawLocal).observe(surface);
    function stopPick(){
        preview=null;pick=null;first=null;cutEnd=null;$('move-pick').hidden=true;document.body.classList.remove('move-picking');canvas.classList.remove('picking');dirty=true;
    }
    function startPick(mode){
        workbench.activate("select",false);
        dialog.close();endSelection();clearPlacement(true);setRotate(false);pin=null;showPin();pick=mode;first=null;trace=[];cutEnd=null;
        preview=null;if(mode==='destination')preparePreview();
        drop=null;$('place-selection').hidden=true;
        $('sculpt-selection').hidden=mode!=='destination';
        $('trace-undo').hidden=mode!=='trace';$('trace-undo').disabled=true;
        $('move-tip').textContent=mode==='trace'?'Tap points · Double-click an edge to cancel.':mode==='land'?'Tap the first corner of your cut.':'Sculpt at home · Drag green land or tap a destination.';
        $('move-shortcut').textContent=mode==='destination'?'Drop in the Arctic':'Zoom to China';
        $('trace-finish').hidden=mode!=='trace';$('trace-finish').disabled=true;$('move-position').textContent=coordinates(lat,lon);
        $('move-pick').querySelector('details').open=false;$('move-coordinates').reset();
        $('move-pick').hidden=false;document.body.classList.add('move-picking');canvas.classList.add('picking');canvas.focus();
    }
    function inspectClimate(x,y){
        if(!placed||flight||sourceView||!climateFrame||!placedPoints)return false;
        const i=pickCutout(site.skin,placedPoints,x,y);if(i===null)return false;
        inspectedCell=i;$('arrival').open=true;pin=null;showPin();renderSeason();return true;
    }
    function pickContext(x,y){
        if(onPiece(x,y))return 'piece';
        if(pick!=='trace'||!trace.length)return pick;
        const v=view();
        let previous;
        for(const ll of trace.length>2?[...trace,trace[0]]:trace){
            const n=basis(...ll).n,z=dot(n,v.n);
            if(z*v.d<1){previous=null;continue}
            const p=[v.cx+v.f*dot(n,v.right)/(v.d-z),v.cy-v.f*dot(n,v.up)/(v.d-z)];
            const [a,b]=previous||p,dx=p[0]-a,dy=p[1]-b;
            const t=clamp(((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1),0,1);
            if(Math.hypot(x-a-dx*t,y-b-dy*t)<10)return 'edge';
            previous=p;
        }
        return pick;
    }
    function doublePick(context){
        if((context==='edge'&&pick==='trace')||(context==='piece'&&pick==='destination'))$('move-cancel').click();
        else if(context==='trace'&&pick==='trace'&&trace.length>=3)$('trace-finish').click();
    }
    function traceStatus(){
        $('trace-undo').disabled=!trace.length;$('trace-finish').disabled=trace.length<3;
        $('move-tip').textContent=trace.length+' points · Double-click new point to finish, edge to cancel.';
        dirty=true;
    }
    $('trace-undo').onclick=()=>{trace.pop();pin=trace.at(-1)||null;cutEnd=null;showPin();traceStatus()};
    function pickPoint(point,confirmed=false){
        if(!pick)return false;
        $('move-position').textContent=coordinates(...point);
        if(pick==='trace'){
            const last=trace[trace.length-1],b=last?last[1]+wrap(point[1]-last[1]):point[1];
            if(last&&Math.hypot(point[0]-last[0],b-last[1])<.001)return true;
            trace.push([point[0],b]);cutEnd=null;pin=point;showPin();
            traceStatus();return true;
        }
        if(pick==='land'&&!first){first=point;cutEnd=null;$('move-tip').textContent='Pick the opposite corner. Drag to turn Earth.';pin=point;showPin();dirty=true;return true}
        try{
            if(pick==='land'){
                const delta=wrap(point[1]-first[1]),span=Math.abs(delta),tall=Math.abs(point[0]-first[0]);
                if(span<.2||tall<.2)throw Error('Pick a wider box, at least 0.2° in each direction.');
                const bounds={west:delta>=0?first[1]:point[1],north:Math.max(first[0],point[0]),span,tall};
                if(!terrainMove(bounds).prepare(sample).cells.length)throw Error('Only water here. Tap a first corner on land.');
                pendingBox=bounds;startPick('destination');fly(...preview.origin,clamp(Math.max(span,tall)/28,.035,1.6));return true;
            }else{
                if(!confirmed){
                    drop=point;pin=point;showPin();dirty=true;
                    $('place-selection').hidden=false;
                    $('move-tip').textContent='Valid destination · '+coordinates(...point)+' · Dashed source becomes water.';
                    return true;
                }
                const selectedId=selected.id,ridgeId=ridge.id,fresh=!!pendingBox;
                const bounds=pendingBox||box;
                rebuild(bounds?.exchangeWith?{...bounds,exchangeWith:null}:bounds,point);pendingBox=null;
                if(fresh){baseline=null;reset()}else{selected=site.grid.get(selectedId);ridge=site.grid.get(ridgeId);simulate()}
            }
        }catch(error){$('move-tip').textContent=error.message;if(pick==='land'){first=null;pin=null;showPin()}return true}
        fromGlobe=false;stopPick();pin=null;showPin();$('season-month').value=+$('island-time').value<12?$('island-time').value:6;place(false,true);return true;
    }
    $('place-selection').onclick=()=>{if(drop)pickPoint(drop,true)};
    function editSelection(home){
        const bounds=pendingBox||box,model=terrainMove(bounds),at=home?model.origin:target;
        const picked=pendingBox?model.prepare(sample):site;
        const skin=pendingBox?preview.skin:picked.skin;
        const data=bounds?.country?{code:bounds.country,peer:home?null:bounds.exchangeWith}:
            {region:studioBridge.region(skin,bounds,model.origin)};
        if(!home&&!data.peer)data.at=at;
        if(!pendingBox&&scenario) data.edits=picked.cells.map(c=>[c.c,c.r,scenario.heights[c.i]-baseline.heights[c.i]]);
        data.grid=[skin.W,skin.H];
        const key=JSON.stringify([bounds,at,pendingBox?0:$('island-height').value,ridge?.id]);
        studioBridge.show(data,key);
    }
    $('sculpt-selection').onclick=()=>editSelection(true);
    $('sculpt-moved').onclick=()=>editSelection(false);
    async function startFromGlobe(mode){
        await open();if(!site)return;fromGlobe=true;pendingBox=null;startPick(mode);
    }
    $('atlas-trace').onclick=()=>startFromGlobe('trace');
    $('atlas-box').onclick=()=>startFromGlobe('land');
    $('move-land').onclick=()=>{pendingBox=null;startPick('land')};$('move-target').onclick=()=>{pendingBox=null;startPick('destination')};
    $('move-trace').onclick=()=>{pendingBox=null;startPick('trace')};
    $('trace-finish').onclick=()=>{
        if(trace.length<3)return;
        const a=trace.map(p=>p[0]),b=trace.map(p=>p[1]),west=Math.min(...b),north=Math.max(...a),span=Math.max(...b)-west,tall=north-Math.min(...a);
        if(span<.2||tall<.2||span>180){$('move-tip').textContent='Trace a land area at least 0.2° wide and under 180° across.';return}
        const bounds={west,north,span,tall,trace:trace.slice()};
        if(!terrainMove(bounds).prepare(sample).cells.length){$('move-tip').textContent='This outline contains no sampled land. Add a point on land.';return}
        pendingBox=bounds;startPick('destination');fly(...preview.origin,clamp(Math.max(span,tall)/28,.035,1.6));
    };
    $('move-shortcut').onclick=()=>{if(pick==='destination')pickPoint(arcticTrip.target,true);else fly(34,112,.12)};
    canvas.addEventListener('pointermove',e=>{
        if(!pick)return;
        const point=hit(view(),e.clientX,e.clientY);cutEnd=point?angles(point):null;
        if(cutEnd&&!drop)$('move-position').textContent=coordinates(...cutEnd);if(pick!=='destination')dirty=true;
    });
    $('move-coordinates').onsubmit=e=>{
        e.preventDefault();const input=e.currentTarget.elements;
        const point=[+input.latitude.value,+input.longitude.value];fly(...point,.4);pickPoint(point);e.currentTarget.reset();
    };
    $('move-cancel').onclick=()=>{pendingBox=null;stopPick();pin=null;showPin();if(!fromGlobe)open();fromGlobe=false};
    document.addEventListener('keydown',e=>{if(pick&&e.key==='Escape')$('move-cancel').click()});
    $('move-preset').onclick=()=>{rebuild(null,[14,63]);baseline=null;reset()};
    async function arcticDemo(){
        if(!site){await open();if(!site)return}
        rebuild(arcticTrip.box,arcticTrip.target);baseline=null;reset();$('season-month').value=0;
        $('arrival-weather').value='usual';$('snow-feedback').checked=true;seasonLayer='snow';place(false,true);
    }
    $('move-china').onclick=arcticDemo;
    $('move-random').onclick=()=>{
        const randomPoint=()=>[Math.asin(Math.random()*1.94-.97)/rad,Math.random()*360-180];
        for(let attempt=0;attempt<80;attempt++){
            const [a,b]=randomPoint();if(sample(a,b)<=0)continue;
            const tall=2+Math.random()*3,span=tall/Math.cos(a*rad);
            // An odd number of samples keeps the chosen land point in the footprint.
            const rows=Math.round(tall*5)*2+1,cols=Math.round(span*5)*2+1;
            const bounds={west:wrap(b-cols*.05),north:a+rows*.05,span:cols*.1,tall:rows*.1};
            try{rebuild(bounds,randomPoint());baseline=null;reset();return}
            catch(error){if(!error.message.includes('only water'))throw error}
        }
        $('move-name').textContent='Could not find a new land cut. Try another roll.';
    };
    $('game-start').onclick=open;
    $('atlas-tools').onclick=()=>{
        const visible=$('atlas-tools-panel').hidden;
        $('bench-body').hidden=false;$('collapse-tools').setAttribute('aria-expanded',true);$('atlas-tools-panel').hidden=!visible;$('atlas-tools').setAttribute('aria-expanded',visible);
        document.body.classList.toggle('atlas-menu',visible);
    };
    const shelfKey='earth-atlas.worlds.v1';
    function saved(){
        try{const list=JSON.parse(localStorage.getItem(shelfKey)||'[]');return Array.isArray(list)?list:[]}catch{return []}
    }
    function listVersions(){
        const list=saved(),menu=$('move-versions');menu.replaceChildren();
        list.forEach((v,i)=>menu.add(new Option(v.name,i)));if(list.length)menu.value=String(list.length-1);
        $('move-load').disabled=!list.length;
    }
    $('move-save').onclick=()=>{
        try{
            const list=saved(),name=$('move-version-name').value.trim()||'World '+(list.length+1);
            list.push({name,box,target,amount:+$('island-height').value,time:+$('island-time').value,wind:$('island-wind').value,
                layer:$('island-layer').value,selected:selected.id,ridge:ridge.id,atSea,forcing:world.reference?null:world.forcing,
                month:+$('season-month').value,weather:$('arrival-weather').value,feedback:$('snow-feedback').checked,seasonLayer});
            localStorage.setItem(shelfKey,JSON.stringify(list));listVersions();$('move-version-note').textContent='Saved '+name+'.';
        }catch{$('move-version-note').textContent='This browser could not save the version.'}
    };
    $('move-load').onclick=()=>{
        const v=saved()[+$('move-versions').value];if(!v)return;
        try{rebuild(v.box,v.target);if(v.forcing){world.setForcing(v.forcing);forcingControls()}selected=site.grid.get(v.selected)||selected;ridge=site.grid.get(v.ridge)||ridge;
            $('island-height').value=v.amount;$('island-time').value=v.time;$('island-layer').value=v.layer;$('island-wind').value=v.wind;
            $('season-month').value=v.month??(v.time<12?v.time:6);$('arrival-weather').value=v.weather||'usual';$('snow-feedback').checked=v.feedback!==false;seasonLayer=v.seasonLayer||'snow';
            atSea=v.atSea;simulate();fit();$('move-version-name').value=v.name;$('move-version-note').textContent='Loaded '+v.name+'.';
        }catch{$('move-version-note').textContent='This version could not be opened.'}
    };
    listVersions();
    return {open,paint,clearPlacement,pickPoint,pickContext,grab,doublePick,inspectClimate,arcticDemo,endPick(){pendingBox=null;fromGlobe=false;stopPick();dialog.close()}};
})();
