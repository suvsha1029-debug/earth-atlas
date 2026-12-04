function pixels(image,w=image.width,h=image.height){
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.drawImage(image,0,0,w,h);
    return ctx.getImageData(0,0,w,h).data;
}
function createGPU(canvas,images){
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:false});
    if(!gl)return null;
    const program=gl.createProgram();
    function compile(kind,source){
        const s=gl.createShader(kind);gl.shaderSource(s,source);gl.compileShader(s);
        if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
        gl.attachShader(program,s);
    }
    compile(gl.VERTEX_SHADER,'#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}');
    compile(gl.FRAGMENT_SHADER,shader);gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const t=gl.TEXTURE_2D,u={},max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    for(const k of ['n','right','up','light','center','d','f','cloudOpacity','opacity','night','earth','clouds','zone','palette'])u[k]=gl.getUniformLocation(program,k);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    ['earth','clouds','zone','palette'].forEach((name,unit)=>{
        gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(t,gl.createTexture());gl.uniform1i(u[name],unit);
        let image=images[name];
        gl.texParameteri(t,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texParameteri(t,gl.TEXTURE_MAG_FILTER,image?gl.LINEAR:gl.NEAREST);
        gl.texParameteri(t,gl.TEXTURE_MIN_FILTER,image?gl.LINEAR_MIPMAP_LINEAR:gl.NEAREST);
        if(image){
            if(image.width>max){
                const c=document.createElement('canvas');c.width=max;c.height=Math.round(image.height*max/image.width);
                c.getContext('2d').drawImage(image,0,0,c.width,c.height);image=c;
            }
            gl.texImage2D(t,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image);gl.generateMipmap(t);
        }else gl.texImage2D(t,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
    });
    for(const [unit,name] of [[4,'surfaceMap'],[5,'detailMap']]){
        gl.activeTexture(gl.TEXTURE0+unit);
        gl.bindTexture(t,gl.createTexture());
        gl.uniform1i(gl.getUniformLocation(program,name),unit);
        gl.texParameteri(t,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(t,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(t,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(t,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(t,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
    }
    for(const k of ['overlayKind','detailOrigin','hasDetail'])u[k]=gl.getUniformLocation(program,k);
    let uploaded=null,lastSurface,lastDetail;
    return function(v,grid,cover,opacity){
        const W=Math.round(v.w*v.ratio),H=Math.round(v.h*v.ratio);
        if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}
        gl.viewport(0,0,W,H);
        if(v.surface && lastSurface!==v.surface){
            gl.activeTexture(gl.TEXTURE4);
            let surface=v.surface;
            if(surface.width>max){
                const c=document.createElement('canvas');c.width=max;c.height=Math.round(surface.height*max/surface.width);
                c.getContext('2d').drawImage(surface,0,0,c.width,c.height);surface=c;
            }
            gl.texImage2D(t,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,surface);
            lastSurface=v.surface;
        }
        if(v.detail && lastDetail!==v.detail){
            gl.activeTexture(gl.TEXTURE5);
            gl.texImage2D(t,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,v.detail.image);
            lastDetail=v.detail;
        }
        gl.uniform1f(u.overlayKind,v.surface?1:0);
        gl.uniform1f(u.hasDetail,v.detail?1:0);
        gl.uniform2fv(u.detailOrigin,v.detail?.origin||[0,0]);
        if(grid&&uploaded!==grid){
            let {width,height,data}=grid;
            if(width>max){width=max;height=Math.round(max*grid.height/grid.width);data=Uint8Array.from({length:width*height},(_,i)=>grid.data[Math.floor((Math.floor(i/width)+.5)*grid.height/height)*grid.width+Math.floor((i%width+.5)*grid.width/width)])}
            gl.activeTexture(gl.TEXTURE2);gl.texImage2D(t,0,gl.R8,width,height,0,gl.RED,gl.UNSIGNED_BYTE,data);
            gl.activeTexture(gl.TEXTURE3);gl.texImage2D(t,0,gl.RGBA,grid.colors.length/4,1,0,gl.RGBA,gl.UNSIGNED_BYTE,grid.colors);
            uploaded=grid;
        }
        for(const k of ['n','right','up','light'])gl.uniform3fv(u[k],v[k]);
        for(const [k,val] of Object.entries({f:v.f*v.ratio,d:v.d,night:+v.night,cloudOpacity:cover,opacity:grid?opacity:0}))gl.uniform1f(u[k],val);
        gl.uniform2f(u.center,v.cx*v.ratio,(v.h-v.cy)*v.ratio);gl.drawArrays(gl.TRIANGLES,0,3);
    }
}
function createCPU(canvas,images){
    const ctx=canvas.getContext('2d'),w=2048,h=w/2;
    const earth=pixels(images.earth,w,h),cloud=pixels(images.clouds,w,h);
    let lastSurface,overlay;
    return function(v,grid,cover,opacity){
        if(v.surface && v.surface!==lastSurface){
            overlay=pixels(v.surface,w,h);lastSurface=v.surface;
        }
        const s=Math.min(v.ratio,(v.moving?470:900)/Math.max(v.w,v.h));
        canvas.width=Math.round(v.w*s);canvas.height=Math.round(v.h*s);
        const img=ctx.createImageData(canvas.width,canvas.height);
        for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){
            const p=hit(v,(x+.5)/s,(y+.5)/s);
            if(!p)continue;
            const [lat,lon]=angles(p),i=4*indexAt(lat,lon,w,h),dst=4*(y*img.width+x);
            const mu=dot(p,v.light),sun=clamp((mu+.12)*4,0,1),illum=.052+sun*(.40+.65*Math.sqrt(Math.max(0,mu)));
            const a=cover*cloud[i]/255,sea=earth[i+2]>Math.max(earth[i],earth[i+1])+7;
            const id=grid?grid.data[indexAt(lat,lon,grid.width,grid.height)]:0;
            for(let k=0;k<3;k++){
                const base=sea?earth[i+k]*.7+[5,27,59][k]:255*Math.pow(earth[i+k]/255,.81);
                const val=(base*(1-a)+255*a)*illum+[3,7,14][k]*sun;
                img.data[dst+k]=id?val*(1-opacity)+grid.colors[4*id+k]*opacity:val;
                if(v.surface && overlay[i+3]) img.data[dst+k]=overlay[i+k];
            }
            img.data[dst+3]=255;
        }
        ctx.putImageData(img,0,0);
    }
}
