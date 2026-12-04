const snowStudy = (() => {
    const {size,dx,dy,environments,cases,geo,terrainAt,run}=SnowModel;
    const dialog=$('snow-study');
    let terrain,before={...cases.relocation[0]},after={...cases.relocation[1]},boundary='crop';
    let original,edited,row=20,col=24,placement=false,loading=false;
    const seq=[[0,[32,50,61]],[.01,[50,100,103]],[.065,[68,152,163]],[.17,[120,197,213]],[.35,[242,251,248]]];
    const diverge=[[-.35,[251,183,101]],[-.045,[185,125,77]],[0,[40,49,58]],[.045,[64,143,173]],[.35,[164,234,255]]];
    function colour(stops,value){
        let i=1;while(i<stops.length-1&&value>stops[i][0])i++;
        const [a,ca]=stops[i-1],[b,cb]=stops[i],t=clamp((value-a)/(b-a),0,1);
        return 'rgb('+ca.map((v,k)=>Math.round(v+t*(cb[k]-v))).join(',')+')';
    }
    function mapCaption(conf){
        return environments[conf.environment].label+' · '+(conf.rotated?'180°':'0°');
    }
    function windCaption(conf){
        const arrow=conf.rotated?'←':'→';
        return arrow+' Wind across source terrain · '+Math.round(conf.moisture*100)+'% supply · '+conf.cut+' m cut';
    }
    function drawMap(id,field,values,delta){
        const canvas=$(id),W=canvas.width=420,H=canvas.height=442,ctx=canvas.getContext('2d');
        const w=W/size,h=H/size;
        for(let i=0;i<values.length;i++){
            ctx.fillStyle=terrain.raw[i]>0?colour(delta?diverge:seq,values[i]):'#0a1c2b';
            ctx.fillRect(i%size*w,Math.floor(i/size)*h,Math.ceil(w),Math.ceil(h));
        }
        // Contours are interpolated through the elevation samples. The coloured
        // cells preserve the actual resolution of the snow calculation.
        ctx.beginPath();
        for(let level=500;level<=2500;level+=500){
            for(let y=0;y<size-1;y++)for(let x=0;x<size-1;x++){
                const corners=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]],crossings=[];
                for(let k=0;k<4;k++){
                    const [ax,ay]=corners[k],[bx,by]=corners[(k+1)%4];
                    const a=field.height[ay*size+ax],b=field.height[by*size+bx];
                    if((a>=level)===(b>=level))continue;
                    const t=(level-a)/(b-a);
                    crossings.push([(ax+.5+t*(bx-ax))*w,(ay+.5+t*(by-ay))*h]);
                }
                for(let k=1;k<crossings.length;k+=2){ctx.moveTo(...crossings[k-1]);ctx.lineTo(...crossings[k])}
            }
        }
        ctx.strokeStyle='rgba(234,249,232,.27)';ctx.lineWidth=1.1;ctx.stroke();
        const y=(row+.5)*h,x=(col+.5)*w;
        ctx.setLineDash([4,5]);ctx.strokeStyle='#ffdb8e';ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();ctx.setLineDash([]);
        ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);ctx.lineWidth=4;ctx.strokeStyle='#12252d';ctx.stroke();
        ctx.lineWidth=2;ctx.strokeStyle='#fff0bc';ctx.stroke();
    }
    function drawProfile(){
        const svg=$('snow-profile'),ns='http://www.w3.org/2000/svg',i=row*size;
        svg.replaceChildren();
        function node(name,attrs,text){
            const e=document.createElementNS(ns,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);
            if(text)e.textContent=text;svg.append(e);
        }
        const x=k=>34+352*k/(size-1),y=f=>90-72*f;
        const points=(field,max)=>Array.from({length:size},(_,k)=>x(k).toFixed(1)+','+y(field[i+k]/max).toFixed(1)).join(' ');
        for(const f of [0,.5,1])node('line',{x1:34,x2:386,y1:y(f),y2:y(f),stroke:'#2c4150'});
        node('polygon',{points:'34,90 '+points(edited.height,3000)+' 386,90',fill:'#3d6155'});
        node('polyline',{points:points(original.height,3000),fill:'none',stroke:'#e3cc93','stroke-dasharray':'3 3'});
        node('polyline',{points:points(edited.height,3000),fill:'none',stroke:'#a8cdb7','stroke-width':1.8});
        node('polyline',{points:points(edited.remaining,after.moisture),fill:'none',stroke:'#78d8f1','stroke-width':2.4});
        node('line',{x1:x(col),x2:x(col),y1:10,y2:91,stroke:'#ffdb8e','stroke-dasharray':'3 4'});
        for(const [xp,yp,text] of [[2,20,'3 km'],[6,91,'0 m'],[389,20,'100%'],[389,91,'0%'],[34,109,'West'],[360,109,'East']])
            node('text',{x:xp,y:yp,fill:'#bccbd6','font-size':10},text);
    }
    function inspect(){
        const idx=row*size+col,lat=19.95-row*.1,lon=41.05+col*.1;
        $('snow-inspect').textContent=coordinates(lat,lon)+' · source location';
        const prefix=terrain.raw[idx]>0?'Cell potential '+original.snow[idx].toFixed(3)+' → '+edited.snow[idx].toFixed(3)+'. ':'Source water cell. ';
        $('snow-air').textContent=prefix+'At '+Math.round(edited.height[idx])+' m the model gives '+edited.temperature[idx].toFixed(1)+' °C. Air travels '+(after.rotated?'right to left':'left to right')+' here. '+Math.round(100*edited.remaining[idx]/after.moisture)+'% of the incoming moisture remains.';
        drawMap('snow-before',original,original.snow,false);
        drawMap('snow-after',edited,edited.snow,false);
        drawMap('snow-diff',edited,edited.snow.map((n,i)=>n-original.snow[i]),true);
        drawProfile();
    }
    function render(){
        if(!terrain)return;
        original=run(terrain,before,boundary);edited=run(terrain,after,boundary);
        $('snow-before-title').textContent=mapCaption(before);$('snow-after-title').textContent=mapCaption(after);
        $('snow-before-wind').textContent=windCaption(before);$('snow-after-wind').textContent=windCaption(after);
        const changed=terrain.raw.reduce((sum,z,i)=>sum+Number(z>0&&(original.snow[i]>.01)!==(edited.snow[i]>.01)),0);
        const percent=count=>(100*count/original.land).toFixed(1)+'%';
        $('snow-result').textContent='Land above 0.01 potential goes from '+percent(original.above)+' to '+percent(edited.above)+'. '+percent(changed)+' of land cells cross that threshold in either direction. Total relative potential goes from '+original.total.toFixed(2)+' to '+edited.total.toFixed(2)+'.';
        $('snow-env').value=after.environment;$('snow-angle').value=after.rotated?'180':'0';$('snow-entry').value=boundary;
        $('snow-moisture').value=Math.round(after.moisture*100);$('snow-moist-out').textContent=$('snow-moisture').value+'%';
        $('snow-cut').value=after.cut;$('snow-cut-out').textContent=after.cut+' m';
        $('snow-freeze').disabled=Object.keys(before).every(k=>before[k]===after[k]);
        for(const b of dialog.querySelectorAll('[data-testcase]')){
            const [l,r,bound]=cases[b.dataset.testcase],equal=(a,b)=>Object.keys(a).every(k=>a[k]===b[k]);
            b.setAttribute('aria-pressed',equal(before,l)&&equal(after,r)&&bound===boundary);
        }
        inspect();dirty=true;
    }
    async function open(){
        islandStudy.clearPlacement();
        clearPlacement();
        if(!dialog.open)dialog.showModal();
        if(terrain){render();return}
        if(loading)return;
        loading=true;$('snow-loading').textContent='Reading the elevation grid…';
        try{
            await ensureHeights();
            terrain=terrainAt((a,b)=>{const k=4*indexAt(a,b,3600,1800);return heights[k]*256+heights[k+1]-12000});
            $('snow-loading').hidden=true;$('snow-body').hidden=false;render();
        }catch{$('snow-loading').textContent='Elevation data unavailable. Close and reopen the experiment to retry.'}
        finally{loading=false}
    }
    for(const b of dialog.querySelectorAll('[data-testcase]'))b.onclick=()=>{
        const [l,r,entry]=cases[b.dataset.testcase];before={...l};after={...r};boundary=entry;row=20;col=r.rotated?18:25;render();
    };
    for(const id of ['snow-env','snow-angle','snow-moisture','snow-cut','snow-entry'])$(id).oninput=()=>{
        after={environment:$('snow-env').value,rotated:$('snow-angle').value==='180',moisture:+$('snow-moisture').value/100,cut:+$('snow-cut').value};
        boundary=$('snow-entry').value;render();
    };
    $('snow-freeze').onclick=()=>{before={...after};render()};
    for(const id of ['snow-before','snow-after','snow-diff']){
        const canvas=$(id);
        canvas.onclick=e=>{const r=canvas.getBoundingClientRect();col=clamp(Math.floor(size*(e.clientX-r.left)/r.width),0,29);row=clamp(Math.floor(size*(e.clientY-r.top)/r.height),0,29);inspect()};
        canvas.onkeydown=e=>{
            const arrow={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
            if(arrow){e.preventDefault();col=clamp(col+arrow[0],0,29);row=clamp(row+arrow[1],0,29);inspect()}
        };
    }
    function clearPlacement(){placement=false;$('snow-location').hidden=true;dirty=true}
    $('snow-locate').onclick=()=>{
        if(!draw)return;
        const place=environments[after.environment];dialog.close();endSelection();pin=null;showPin();choose('terrain');
        placement=true;$('key').open=false;$('snow-location').hidden=false;$('snow-location-title').textContent=mapCaption(after)+' · simulated patch';
        $('regions').value='custom';fly(place.lat,place.lon,.19);dirty=true;
    };
    $('snow-back').onclick=()=>{clearPlacement();open()};
    $('snow-remove').onclick=clearPlacement;
    $('snow-open').onclick=open;
    $('snow-from-lab').onclick=()=>{lab.close();open()};
    function paint(v){
        if(!placement)return false;
        const {ctx}=setupSurface(ink),sign=after.rotated?-1:1;
        const pts=Array.from({length:(size+1)**2},(_,i)=>{
            const r=Math.floor(i/(size+1)),c=i%(size+1);
            const ll=geo(after.environment,sign*(c-15)*dx,sign*(15-r)*dy);
            const n=basis(...ll).n,z=dot(n,v.n);
            const h=edited.height[Math.min(r,29)*size+Math.min(c,29)],radius=1+8*h/6371000;
            const k=v.f*radius/(v.d-radius*z);
            return [v.cx+k*dot(n,v.right),v.cy-k*dot(n,v.up),z*v.d>1,z];
        });
        const cells=[];
        for(let r=0;r<size;r++)for(let c=0;c<size;c++){
            const a=r*(size+1)+c,p=[pts[a],pts[a+1],pts[a+size+2],pts[a+size+1]];
            if(p.every(t=>t[2]))cells.push({p,i:r*size+c,z:p.reduce((s,t)=>s+t[3],0)});
        }
        cells.sort((a,b)=>a.z-b.z);
        for(const {p,i} of cells){
            ctx.fillStyle=ctx.strokeStyle=terrain.raw[i]>0?colour(seq,edited.snow[i]):'#10293a';ctx.lineWidth=.65;
            ctx.beginPath();ctx.moveTo(p[0][0],p[0][1]);for(const t of p.slice(1))ctx.lineTo(t[0],t[1]);ctx.closePath();ctx.fill();ctx.stroke();
        }
        return true;
    }
    return {open,paint,clearPlacement};
})();
