// Source-frame storage: rows run north to south and columns west to east.
// The terrain turns under a fixed geographic westerly. Reversing traversal
// leaves every output indexed to the same physical slope in every experiment.
const SnowModel = (() => {
    const size = 30;
    const dy = 6371.0088 * Math.PI / 1800;
    const dx = dy * Math.cos(18.5 * Math.PI / 180);
    const environments = {
        asir: {label:'Asir · January', lat:18.5, lon:42.5, temperature:26.3, stationHeight:7},
        january: {label:'Norway · January', lat:63, lon:6, temperature:3.4, stationHeight:22},
        july: {label:'Norway · July', lat:63, lon:6, temperature:13.7, stationHeight:22},
    };
    const base = {environment:'january', rotated:false, moisture:1, cut:0};
    const cases = {
        rotation: [{...base}, {...base,rotated:true}, 'crop'],
        relocation: [{...base,environment:'asir',moisture:.1}, {...base}, 'crop'],
        pass: [{...base}, {...base,cut:800}, 'buffer'],
        summer: [{...base}, {...base,environment:'july'}, 'crop'],
        dry: [{...base}, {...base,moisture:.1}, 'crop'],
    };
    function geo(environment, eastKm, northKm) {
        const place=environments[environment];
        const degreeKm=dy*10;
        return [place.lat+northKm/degreeKm, place.lon+eastKm/(degreeKm*Math.cos(place.lat*Math.PI/180))];
    }
    function terrainAt(elevation) {
        const raw=Float64Array.from({length:size*size},(_,i)=>
            elevation(19.95-Math.floor(i/size)*.1,41.05+i%size*.1));
        const upstream={};
        for (const environment of Object.keys(environments)) {
            // Six destination cells directly west of the transplanted footprint.
            upstream[environment]=Array.from({length:size},(_,r)=>
                Array.from({length:6},(_,c)=>Math.max(0,elevation(...geo(environment,(c-20.5)*dx,(14.5-r)*dy)))));
        }
        return {raw,upstream};
    }
    function run(terrain, config, entry='crop') {
        const place=environments[config.environment];
        const fields={};
        for(const key of ['height','snow','temperature','remaining','precip'])
            fields[key]=new Float64Array(size*size);
        let land=0,above=0,total=0,sumT=0,waterError=0;
        for(let row=0;row<size;row++) {
            let budget=config.moisture,prev=null,released=0;
            function cross(z) {
                const rise=prev===null?0:Math.max(0,z-prev)/1000;
                const rain=budget*(-Math.expm1(-.0005*dx-.8*rise));
                budget-=rain; released+=rain; prev=z; return rain;
            }
            if(entry==='sea')prev=0;
            if(entry==='buffer'){
                const destinationRow=config.rotated?size-1-row:row;
                for(const h of terrain.upstream[config.environment][destinationRow])cross(h);
            }
            for(let step=0;step<size;step++){
                const col=config.rotated?size-1-step:step,i=row*size+col;
                // Broad excavation, centred on the highest sampled ridge cell.
                // Fixed shoreline and up to 800 m of lowering over multiple cells.
                const weight=Math.exp(-.5*(((col-22)/2.8)**2+((row-20)/1.8)**2));
                const h=Math.max(0,terrain.raw[i]-config.cut*weight);
                const temp=place.temperature-6.5*(h-place.stationHeight)/1000;
                const u=Math.max(0,Math.min(1,(2-temp)/3)),fraction=u*u*(3-2*u);
                const p=cross(h),snow=p*fraction;
                fields.height[i]=h;fields.temperature[i]=temp;fields.snow[i]=snow;
                fields.precip[i]=p;fields.remaining[i]=budget;
                if(terrain.raw[i]>0){land++;above+=Number(snow>.01);total+=snow;sumT+=temp}
            }
            waterError=Math.max(waterError,Math.abs(budget+released-config.moisture));
        }
        return {...fields,config,land,above,total,meanT:sumT/land,waterError};
    }
    return {size,dx,dy,environments,base,cases,geo,terrainAt,run};
})();
