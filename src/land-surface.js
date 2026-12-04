// A vector shoreline clips a continuous colour field in the source coordinates.
// The same textured relief mesh is projected into both the workshop and the globe.
function cutoutCanvas(width,height){
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    return canvas;
}
function prepareCutout(world,box,site){
    const W=world.width,H=world.height,{west,north}=box||islandData;
    const span=box?box.span:W/10,tall=box?box.tall:H/10;
    const east=west+span,south=north-tall;
    const texW=Math.max(64,Math.round(1280*Math.min(1,span/tall)));
    const texH=Math.max(64,Math.round(1280*Math.min(1,tall/span)));
    const mask=cutoutCanvas(texW,texH),ctx=mask.getContext('2d',{willReadFrequently:true});
    const path=new Path2D();
    function append(rings,shift){
        for(const ring of rings){
            let lon=0,lat=0;
            for(let i=0;i<ring.length;i+=2){
                lon+=ring[i];lat+=ring[i+1];
                const x=(lon/1000+shift-west)/span*texW,y=(north-lat/1000)/tall*texH;
                if(i===0)path.moveTo(x,y);else path.lineTo(x,y);
            }
            path.closePath();
        }
    }
    if(!box)append(shorelines.gujarat,0);
    else for(let lon=Math.floor(west/10)*10;lon<east;lon+=10){
        const column=wrap(lon);
        for(let lat=Math.max(-90,Math.floor(south/10)*10);lat<north;lat+=10){
            const rings=shorelines.tiles[column+','+lat];
            if(rings)append(rings,lon-column);
        }
    }
    ctx.fillStyle='#fff';ctx.fill(path,'evenodd');
    // Small islands omitted at the vector dataset's map scale keep a DEM-based outline.
    // Interpolate the zero-elevation crossing across each local sampling rectangle.
    const alpha=ctx.getImageData(0,0,texW,texH).data;
    if(!alpha.some((v,i)=>(i%4===3)&&v)){
        const corner=(r,c)=>bilinearHeight(north-r/H*tall,west+c/W*span);
        function triangle(points){
            const land=[];
            for(let i=0;i<3;i++){
                const a=points[i],b=points[(i+1)%3];
                if(a[2]>0)land.push(a);
                if((a[2]>0)!==(b[2]>0)){
                    const t=a[2]/(a[2]-b[2]);
                    land.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
                }
            }
            if(land.length<3)return;
            land.forEach(([c,r],i)=>i?path.lineTo(c*texW/W,r*texH/H):path.moveTo(c*texW/W,r*texH/H));path.closePath();
        }
        for(const cell of site.cells){
            const {r,c}=cell,mid=[c+.5,r+.5,Math.max(1,cell.z)];
            const p=[[c,r],[c+1,r],[c+1,r+1],[c,r+1]].map(([x,y])=>[x,y,corner(y,x)]);
            for(let k=0;k<4;k++)triangle([mid,p[k],p[(k+1)%4]]);
        }
        ctx.fill(path);
    }
    // Extend edge samples so the visual coastline can fall between measurement centres.
    const nearest=new Int32Array(W*H).fill(-1),queue=site.cells.map(c=>c.id);
    for(const cell of site.cells)nearest[cell.id]=cell.i;
    for(let n=0;n<queue.length;n++){
        const id=queue[n],x=id%W;
        for(const k of [x?id-1:-1,x+1<W?id+1:-1,id-W,id+W]){
            if(k<0||k>=nearest.length||nearest[k]!==-1)continue;
            nearest[k]=nearest[id];queue.push(k);
        }
    }
    const sampleX=texW/span,sampleY=texH/tall;
    const photo=cutoutCanvas(texW,texH),photoCtx=photo.getContext('2d');
    for(let lon=Math.floor((west+180)/360)*360-180;lon<east;lon+=360){
        photoCtx.drawImage(images.earth,(lon-west)*sampleX,(north-90)*sampleY,360*sampleX,180*sampleY);
    }
    async function refinePhoto(){
        if(!assets.detailTiles||span>30||tall>30)return false;
        const requests=[];
        for(let ix=Math.floor((west+180)/30);ix<Math.ceil((east+180)/30);ix++){
            for(let iy=Math.max(0,Math.floor((90-north)/30));iy<Math.min(6,Math.ceil((90-south)/30));iy++){
                const key=((ix%12+12)%12)+'-'+iy;
                const cached=detailCache.get(key)?.image;
                requests.push(Promise.resolve(cached||imageAt('./src/detail/'+key+'.jpg')).then(img=>{
                    photoCtx.drawImage(img,(ix*30-180-west)*sampleX,(north-90+iy*30)*sampleY,30*sampleX,30*sampleY);
                }));
            }
        }
        const results=await Promise.allSettled(requests);
        return results.some(r=>r.status==='fulfilled');
    }
    const cover=ctx.getImageData(0,0,texW,texH).data;
    function contains(u,v){
        if(u<0||u>=1||v<0||v>=1)return false;
        return cover[(Math.floor(v*texH)*texW+Math.floor(u*texW))*4+3]>90;
    }
    return {mask,path,photo,nearest,W,H,texW,texH,contains,refinePhoto};
}
function cutoutTexture(skin,run,layer,colour){
    const {mask,path,photo,W,H,texW,texH,nearest}=skin;
    const texture=cutoutCanvas(texW,texH),ctx=texture.getContext('2d',{willReadFrequently:true});
    if(layer==='sea'){
        ctx.fillStyle='#23546a';ctx.fillRect(0,0,texW,texH);
    }else{
        const field=cutoutCanvas(W,H),small=field.getContext('2d');
        for(let r=0;r<H;r++)for(let c=0;c<W;c++){
            const i=nearest[r*W+c];
            const left=nearest[r*W+Math.max(0,c-1)],up=nearest[Math.max(0,r-1)*W+c];
            const shade=layer==='heights'?clamp(1+.0006*(2*run.heights[i]-run.heights[left]-run.heights[up]),.65,1.25):1;
            small.fillStyle=colour(layer,run[layer][i],shade);small.fillRect(c,r,1,1);
        }
        ctx.imageSmoothingEnabled=true;ctx.drawImage(field,0,0,texW,texH);
        if(layer==='snow'||layer==='liquid'){
            ctx.globalCompositeOperation='soft-light';ctx.globalAlpha=.36;ctx.drawImage(photo,0,0);
            ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
        }
        if(layer==='heights'){
            ctx.globalCompositeOperation='soft-light';ctx.globalAlpha=.85;ctx.drawImage(photo,0,0);
            ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
            // Isolines connect measured elevations across the source grid.
            ctx.beginPath();
            for(let r=0;r<H-1;r++)for(let c=0;c<W-1;c++){
                const ids=[r*W+c,r*W+c+1,(r+1)*W+c+1,(r+1)*W+c];
                const z=ids.map(id=>run.heights[nearest[id]]),min=Math.min(...z),max=Math.max(...z);
                const xy=[[c+.5,r+.5],[c+1.5,r+.5],[c+1.5,r+1.5],[c+.5,r+1.5]];
                for(let level=Math.max(100,Math.ceil(min/100)*100);level<=max;level+=100){
                    const pts=[];
                    for(let j=0;j<4;j++){
                        const k=(j+1)%4;if((z[j]<level)===(z[k]<level))continue;
                        const t=(level-z[j])/(z[k]-z[j]);
                        pts.push([(xy[j][0]+t*(xy[k][0]-xy[j][0]))*texW/W,(xy[j][1]+t*(xy[k][1]-xy[j][1]))*texH/H]);
                    }
                    for(let j=1;j<pts.length;j+=2){ctx.moveTo(...pts[j-1]);ctx.lineTo(...pts[j])}
                }
            }
            ctx.lineWidth=1.2;ctx.strokeStyle='rgba(58,53,35,.32)';ctx.stroke();
        }
    }
    ctx.strokeStyle=layer==='sea'?'#77a4ac':'rgba(248,234,184,.8)';ctx.lineWidth=2.2;ctx.stroke(path);
    ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,0,0);
    // Each mip level is canvas-filtered with premultiplied alpha before sampling.
    const levels=[];
    let current=texture;
    for(;;){
        const w=current.width,h=current.height;
        levels.push({w,h,data:current.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h).data});
        if(Math.min(w,h)<=4)break;
        const half=cutoutCanvas(Math.max(1,w>>1),Math.max(1,h>>1));
        half.getContext('2d',{willReadFrequently:true}).drawImage(current,0,0,half.width,half.height);current=half;
    }
    return levels;
}
// Antialiased vector coverage and a depth buffer work on software-only browsers too.
// Rasterize only the visible bounding rectangle of the cutout.
function drawCutout(ctx,w,h,points,W,H,levels,lift=false){
    const ratio=ctx.canvas.width/w;
    const coords=points.map(([x,y,z,visible],i)=>[x*ratio,y*ratio,z,(i%(W+1))/W,Math.floor(i/(W+1))/H,visible]);
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const p of coords)if(p[5]){x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1])}
    const left=Math.max(0,Math.floor(x0)),top=Math.max(0,Math.floor(y0));
    const width=Math.min(ctx.canvas.width,Math.ceil(x1)+1)-left,height=Math.min(ctx.canvas.height,Math.ceil(y1)+1)-top;
    if(width<=0||height<=0)return;
    const out=cutoutCanvas(width,height),scratch=out.getContext('2d');
    const pixels=scratch.createImageData(width,height),rgba=pixels.data,depth=new Float32Array(width*height).fill(-Infinity);
    function triangle(a,b,c){
        if(!a[5]||!b[5]||!c[5])return;
        const dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1],det=dx*ey-dy*ex;
        if(Math.abs(det)<.00001)return;
        const minX=Math.max(left,Math.floor(Math.min(a[0],b[0],c[0]))),maxX=Math.min(left+width-1,Math.ceil(Math.max(a[0],b[0],c[0])));
        const minY=Math.max(top,Math.floor(Math.min(a[1],b[1],c[1]))),maxY=Math.min(top+height-1,Math.ceil(Math.max(a[1],b[1],c[1])));
        const density=Math.sqrt(levels[0].w*levels[0].h/(W*H*Math.abs(det)));
        const level=levels[clamp(Math.round(Math.log2(density)),0,levels.length-1)],data=level.data;
        for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
            const px=x+.5-a[0],py=y+.5-a[1],s=(px*ey-py*ex)/det,t=(dx*py-dy*px)/det;
            if(s<-.00001||t<-.00001||s+t>1.00001)continue;
            const id=(y-top)*width+x-left,z=a[2]+s*(b[2]-a[2])+t*(c[2]-a[2]);if(z<depth[id])continue;
            const u=clamp((a[3]+s*(b[3]-a[3])+t*(c[3]-a[3]))*level.w-.5,0,level.w-1);
            const v=clamp((a[4]+s*(b[4]-a[4])+t*(c[4]-a[4]))*level.h-.5,0,level.h-1);
            const col=Math.floor(u),row=Math.floor(v),fx=u-col,fy=v-row;
            const p=(row*level.w+col)*4,q=col+1<level.w?p+4:p,r=row+1<level.h?p+4*level.w:p,last=r+q-p;
            const wa=(1-fx)*(1-fy)*data[p+3],wb=fx*(1-fy)*data[q+3],wc=(1-fx)*fy*data[r+3],wd=fx*fy*data[last+3],alpha=wa+wb+wc+wd;
            if(alpha<1)continue;
            depth[id]=z;
            for(let k=0;k<3;k++)rgba[4*id+k]=(wa*data[p+k]+wb*data[q+k]+wc*data[r+k]+wd*data[last+k])/alpha;
            rgba[4*id+3]=alpha;
        }
    }
    for(let r=0;r<H;r++)for(let c=0;c<W;c++){
        const i=r*(W+1)+c,a=coords[i],b=coords[i+1],d=coords[i+W+1],e=coords[i+W+2];
        triangle(a,b,e);triangle(a,e,d);
    }
    scratch.putImageData(pixels,0,0);
    ctx.save();
    if(lift){ctx.shadowColor='#041117ba';ctx.shadowBlur=7*ratio;ctx.shadowOffsetY=6*ratio}
    ctx.drawImage(out,left/ratio,top/ratio,width/ratio,height/ratio);ctx.restore();
}

function pickCutout(skin,points,x,y){
    const {W,H}=skin;
    let result=null,front=-Infinity;
    function test(i,j,k){
        const a=points[i],b=points[j],c=points[k],px=x-a[0],py=y-a[1];
        if(!a[3]||!b[3]||!c[3])return;
        const dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1],det=dx*ey-dy*ex;
        if(Math.abs(det)<.00001)return;
        const s=(px*ey-py*ex)/det,t=(dx*py-dy*px)/det;
        if(s<0||t<0||s+t>1)return;
        const z=a[2]+s*(b[2]-a[2])+t*(c[2]-a[2]);if(z<front)return;
        const column=id=>id%(W+1),row=id=>Math.floor(id/(W+1));
        const col=(1-s-t)*column(i)+s*column(j)+t*column(k),r=(1-s-t)*row(i)+s*row(j)+t*row(k);
        if(!skin.contains(col/W,r/H))return;
        result=skin.nearest[Math.floor(r)*W+Math.floor(col)];front=z;
    }
    for(let r=0;r<H;r++)for(let c=0;c<W;c++){
        const a=r*(W+1)+c,b=a+1,d=a+W+1,e=d+1;test(a,b,e);test(a,e,d);
    }
    return result;
}
