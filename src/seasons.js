// NASA POWER 1991–2020 T2M / WS10M month pairs, then 15–17 July 2024 daily pairs.
// The points are (34 N, 112 E) and (79 N, 30 E), with POWER reference elevations.
const arcticTrip={
    // An illustrative hand-cut footprint in the two-degree sampling window.
    box:{west:111,north:35,span:2,tall:2,trace:[
        [34.92,111.60],[34.73,111.95],[34.84,112.27],[34.63,112.46],
        [34.55,112.82],[34.26,112.95],[34.04,112.65],[33.73,112.60],
        [33.57,112.28],[33.10,112.13],[33.19,111.86],[33.46,111.73],
        [33.54,111.44],[33.76,111.49],[33.88,111.17],[34.17,111.04],
        [34.31,111.29],[34.58,111.37],[34.69,111.56]
    ]},target:[79,30],
    climate:{
        source:[[-1.91,2.41],[1.07,2.56],[6.37,2.68],[13.1,2.65],[18.26,2.44],[22.68,2.06],[24.64,1.84],[23.16,1.82],[18.32,1.91],[12.29,2.08],[5.42,2.32],[-.24,2.48],[24.8,1.73],[24.98,1.07],[24.65,1.1]],
        sourceElevation:837.58,
        ocean:[[-13.16,7.87],[-13.96,7.31],[-14.35,7.21],[-11.2,6.37],[-5.25,5.18],[-.79,4.8],[1.07,4.51],[1.47,5.07],[.11,6.19],[-4.11,7.31],[-7.77,7.62],[-10.59,7.75],[3.1,5.02],[2.77,4.46],[3.42,4.57]],
        oceanElevation:1.85
    }
};

// Fractional cover persists between months. Every date can be scrubbed in either
// direction because the seasonal history is computed before selecting a frame.
function seasonalSnow(world,site,moved,terrain,inputTime,feedback){
    const latitude=(moved?world.ocean:world.origin)[0]*rad;
    const prior=new Float32Array(site.cells.length);
    const days=[31,28,31,30,31,30,31,31,30,31,30,31];
    const offsets=days.map((_,m)=>world.airTemperature(moved,m)-world.airTemperature(moved,inputTime));
    const sun=days.map((_,m)=>{
        const declination=-23.44*rad*Math.cos(2*Math.PI*(m+.16)/12);
        const angle=Math.acos(clamp(-Math.tan(latitude)*Math.tan(declination),-1,1));
        return (angle*Math.sin(latitude)*Math.sin(declination)+Math.cos(latitude)*Math.cos(declination)*Math.sin(angle))/Math.PI;
    });
    function advance(month,dayCount,anomaly,wetness,cover,output){
        let mean=0,snowArea=0,cooling=0,liquid=0;
        for(const {i,area} of site.cells){
            const air=terrain.temp[i]+offsets[month]+anomaly;
            const supply=terrain.rain[i]*wetness;
            const snowFraction=t=>clamp((2-t)/3,0,1);
            const coolFactor=feedback?5*sun[month]:0;
            let snow=cover[i];
            for(let d=0;d<dayCount;d++){
                const temp=air-coolFactor*snow,fraction=snowFraction(temp);
                const gain=Math.min(.4,supply*2)*fraction*(1-snow);
                snow=clamp(snow+gain-snow*(.003+Math.min(.45,Math.max(0,temp)*.018)),0,1);
            }
            cover[i]=snow;
            if(output){
                const temp=air-coolFactor*snow;
                output.snow[i]=snow*100;output.temp[i]=temp;output.liquid[i]=supply*(1-snowFraction(temp));
                snowArea+=area*snow;mean+=area*temp;cooling+=area*(air-temp);liquid+=area*output.liquid[i];
            }
        }
        if(output)Object.assign(output,{mean:mean/site.sourceArea,cover:snowArea/site.sourceArea*100,cooling:cooling/site.sourceArea,wet:liquid/site.sourceArea});
    }
    const history=[];
    for(let year=0;year<3;year++)for(let m=0;m<12;m++){
        if(year===2)history.push(prior.slice());
        advance(m,days[m],0,1,prior,null);
    }
    return (month,weather)=>{
        const cover=history[month].slice(),output={heights:terrain.heights,corners:terrain.corners,temp:new Float32Array(cover.length),snow:new Float32Array(cover.length),liquid:new Float32Array(cover.length)};
        const event=weather!=='usual';
        if(event)advance(month,days[month]-3,0,1,cover,null);
        advance(month,event?3:days[month],weather==='cold'?-6:weather==='warm'?6:0,weather==='storm'?2.5:1,cover,output);
        return output;
    };
}
