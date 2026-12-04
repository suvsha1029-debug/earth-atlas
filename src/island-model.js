// Rigid rotation on the atlas sphere. Cell identities survive the move and edits.
function terrainMove(box=null,ocean=[14,63]){
    const {mask,climate}=islandData;
    const {west,north}=box||islandData;
    const country=countries[box?.country],displaced=countries[box?.exchangeWith];
    const step=box?Math.max(.1,Math.ceil(Math.max(box.span,box.tall)/7)/10):.1;
    const width=country?.width??(box?Math.ceil(box.span/step):islandData.width),height=country?.height??(box?Math.ceil(box.tall/step):islandData.height);
    const ew=box?box.span/width:step,ns=box?box.tall/height:step;
    const R=6371.0088,origin=country?.anchor??(box?[north-height*ns/2,wrap(west+width*ew/2)]:[22.4,71.5]);
    const reference=!box&&ocean[0]===14&&ocean[1]===63;
    let forcing=reference?climate:null;
    const sourceAxes=basis(...origin), targetAxes=basis(...ocean);
    const move=p=>targetAxes.n.map((n,i)=>n*dot(p,sourceAxes.n)+targetAxes.right[i]*dot(p,sourceAxes.right)+targetAxes.up[i]*dot(p,sourceAxes.up));
    const vertex=(r,c)=>basis(north-r*ns,west+c*ew).n;
    function triangle(a,b,c){
        const triple=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
        return 2*R*R*Math.atan2(Math.abs(triple),1+dot(a,b)+dot(b,c)+dot(c,a));
    }
    function prepare(sample){
        const cells=[],grid=new Map(),source=[],island=[];
        for(let r=0;r<=height;r++)for(let c=0;c<=width;c++){
            const p=vertex(r,c);source.push(p);island.push(move(p));
        }
        let sourceArea=0,islandArea=0,shallowest=-Infinity,deepest=Infinity,maxDiff=0;
        for(let r=0;r<height;r++)for(let c=0;c<width;c++){
            if((!box&&mask[r][c]!=='1')||(country&&country.mask[r][c]!=='1'))continue;
            const id=r*width+c,point=vertex(r+.5,c+.5),z=sample(...angles(point)),dest=move(point);
            if(box&&!country&&z<=0)continue;
            if(box?.trace&&!insideTrace(box.trace,north-(r+.5)*ns,west+(c+.5)*ew))continue;
            const a=r*(width+1)+c,corners=[a,a+1,a+width+2,a+width+1];
            const areas=[source,island].map(vertices=>{
                const [p,q,s,t]=corners.map(k=>vertices[k]);return triangle(p,q,s)+triangle(p,s,t);
            });
            const bed=sample(...angles(dest));
            const cell={id,r,c,point,dest,z,corners,area:areas[0],bed,
                x:R*dot(point,sourceAxes.right),y:-R*dot(point,sourceAxes.up)};
            cells.push(cell);grid.set(id,cell);
            sourceArea+=areas[0];islandArea+=areas[1];shallowest=Math.max(shallowest,bed);deepest=Math.min(deepest,bed);
        }
        const transferred=Float64Array.from(cells,cell=>cell.z);
        // Back-project the placed cell centres to independently check their DEM registration.
        cells.forEach((cell,i)=>{
            cell.i=i;
            const p=sourceAxes.n.map((n,k)=>n*dot(cell.dest,targetAxes.n)+sourceAxes.right[k]*dot(cell.dest,targetAxes.right)+sourceAxes.up[k]*dot(cell.dest,targetAxes.up));
            const original=angles(p),stored=angles(cell.point);
            // Rotation round-off at an exact DEM edge must respect the original tie break.
            const ll=original.map((v,k)=>Math.abs(v-stored[k])<1e-9?stored[k]:v);
            maxDiff=Math.max(maxDiff,Math.abs(transferred[i]-sample(...ll)));
        });
        // The mainland run includes non-Gujarat terrain and coastal water on both approaches.
        function surround(rotated){
            return Array.from({length:height},(_,r)=>Array.from({length:width+16},(_,k)=>{
                const n=vertex(r+.5,k-7.5);
                const [a,b]=angles(rotated?move(n):n);
                if(rotated&&displaced){
                    const col=Math.floor(((b-displaced.west+720)%360)*displaced.width/displaced.span);
                    const row=Math.floor((displaced.north-a)*displaced.height/displaced.tall);
                    if(displaced.mask[row]?.[col]==='1')return 0;
                }
                return sample(a,b);
            }));
        }
        return {cells,grid,source,island,transferred,sourceArea,islandArea,maxDiff,deepest,shallowest,mainland:surround(false),destination:surround(true)};
    }
    function airTemperature(atSea,time){
        const anchor=atSea?'ocean':'source';
        const latitude=atSea?ocean[0]:origin[0];
        const month=time<12?time:6;
        return forcing?forcing[anchor][time][0]:27-.45*Math.abs(latitude)+14*Math.sin(latitude*rad)*Math.cos((month-6)*Math.PI/6);
    }
    function run(site,atSea,time,wind,amount,centre){
        const anchor=atSea?'ocean':'source',air=airTemperature(atSea,time);
        const speed=forcing?forcing[anchor][time][1]:null,ref=forcing?forcing[anchor+'Elevation']:0;
        const heights=new Float64Array(site.cells.length),temp=heights.slice(),rain=heights.slice();
        let mean=0,meanRain=0;
        for(let r=0;r<height;r++){
            let moisture=1,previous=0;
            const dx=R*Math.PI*ew/180*Math.cos((north-(r+.5)*ns)*Math.PI/180);
            for(let step=0;step<width+16;step++){
                const c=wind==='west'?step-8:width+7-step;
                const cell=c>=0&&c<width?site.grid.get(r*width+c):null;
                let z=(atSea?site.destination:site.mainland)[r][c+8];
                if(cell&&atSea){
                    const weight=Math.exp(-.5*(((cell.x-centre.x)/40)**2+((cell.y-centre.y)/90)**2));
                    z=Math.max(Math.min(0,site.transferred[cell.i]),site.transferred[cell.i]+weight*amount);
                }
                if(!cell&&z<=0){
                    moisture+=(1-moisture)*(-Math.expm1(-dx/80));previous=0;continue;
                }
                const surface=Math.max(0,z),rise=Math.max(0,surface-previous)/1000;
                const released=moisture*(-Math.expm1(-.0005*dx-.8*rise));
                moisture-=released;previous=surface;
                if(cell){
                    const i=cell.i;heights[i]=z;temp[i]=air-6.5*(surface-ref)/1000;rain[i]=released;
                    mean+=cell.area*temp[i];meanRain+=cell.area*released;
                }
            }
        }
        return {heights,temp,rain,mean:mean/site.sourceArea,meanRain:meanRain/site.sourceArea,speed};
    }
    return {prepare,run,airTemperature,origin,ocean,R,sourceAxes,width,height,reference,get forcing(){return forcing},setForcing(value){forcing=value}};
}

function insideTrace(points,lat,lon){
    let inside=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
        const [a,b]=points[i],[c,d]=points[j];
        if((a>lat)!==(c>lat)&&lon<(d-b)*(lat-a)/(c-a)+b)inside=!inside;
    }
    return inside;
}
