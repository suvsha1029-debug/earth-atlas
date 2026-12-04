// Depth-tested relief with interpolated normals and georeferenced surface detail.
let meshPainter;
function createMeshPainter(){
    const surface=document.createElement('canvas');
    const gl=surface.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true});
    if(!gl)return null;
    const program=gl.createProgram();
    const vertex=`#version 300 es
    in vec3 point; in vec3 tint; in vec2 lonlat;
    out vec3 color; out vec2 uv;
    void main(){gl_Position=vec4(point,1.);color=tint;uv=lonlat;}`;
    const fragment=`#version 300 es
    precision highp float;
    in vec3 color;in vec2 uv;uniform sampler2D atlas;out vec4 result;
    void main(){
        vec3 photo=texture(atlas,uv).rgb;
        float detail=clamp(dot(photo,vec3(.28,.58,.14))*.94+.80,.74,1.33);
        result=vec4(color*(uv.y<0.?1.:detail),1.);
    }`;
    for(const [type,text] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
        const shader=gl.createShader(type);gl.shaderSource(shader,text);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))return null;
        gl.attachShader(program,shader);
    }
    gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null;
    gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    for(const [name,size,offset] of [['point',3,0],['tint',3,12],['lonlat',2,24]]){
        const index=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(index);
        gl.vertexAttribPointer(index,size,gl.FLOAT,false,32,offset);
    }
    const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
    const photo=document.createElement('canvas');photo.width=Math.min(4096,gl.getParameter(gl.MAX_TEXTURE_SIZE));photo.height=photo.width/2;
    photo.getContext('2d').drawImage(images.earth,0,0,photo.width,photo.height);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,photo);
    gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    const N=sampleCount,indices=[];
    for(let j=0;j<N-1;j++)for(let i=0;i<N-1;i++){
        const a=j*N+i;indices.push(a,a+1,a+N+1,a,a+N+1,a+N);
    }
    const edges=[];
    for(let k=0;k<N-1;k++)edges.push([k,k+1],[N*(N-1)+k,N*(N-1)+k+1],[k*N,(k+1)*N],[k*N+N-1,(k+1)*N+N-1]);
    for(let i=0;i<edges.length;i++){const b=N*N+4*i;indices.push(b,b+1,b+2,b,b+2,b+3)}
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW);
    const buffer=new Float32Array(8*(N*N+edges.length*4));
    return function(ctx,w,h,mesh,points,bottom,heightsNow,s){
        if(gl.isContextLost())return false;
        if(surface.width!==model.width||surface.height!==model.height){surface.width=model.width;surface.height=model.height}
        gl.viewport(0,0,surface.width,surface.height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        const depthRange=2*Math.max(mesh.width,mesh.length,1)+2000;
        function put(i,p,colour,u,v){
            buffer.set([2*p.x/w-1,1-2*p.y/h,-p.depth/depthRange,...colour,u,v],i*8);
        }
        for(let j=0;j<N;j++)for(let i=0;i<N;i++){
            const idx=j*N+i,x0=Math.max(0,i-1),x1=Math.min(N-1,i+1),y0=Math.max(0,j-1),y1=Math.min(N-1,j+1);
            const dx=(heightsNow[j*N+x1]-heightsNow[j*N+x0])*s.scale*(N-1)/(1000*mesh.width*(x1-x0));
            const dy=(heightsNow[y1*N+i]-heightsNow[y0*N+i])*s.scale*(N-1)/(1000*mesh.length*(y1-y0));
            const light=.57+.58*Math.max(-.58,(.58*dx+.58*dy+.57)/Math.hypot(dx,dy,1));
            const z=heightsNow[idx];let k=1;while(k<reliefStops.length-1&&z>reliefStops[k][0])k++;
            const [lo,a]=reliefStops[k-1],[hi,b]=reliefStops[k],t=clamp((z-lo)/(hi-lo),0,1);
            const colour=a.map((x,c)=>(x+(b[c]-x)*t)*light/255);
            put(idx,points[idx],colour,(s.west+180+i*s.span/(N-1))/360,(90-s.north+j*(s.north-s.south)/(N-1))/180);
        }
        edges.forEach(([a,b],i)=>{
            const k=N*N+i*4;
            [points[a],points[b],bottom[b],bottom[a]].forEach((p,j)=>put(k+j,p,j<2?[.38,.39,.32]:[.24,.27,.24],0,-1));
        });
        gl.bufferData(gl.ARRAY_BUFFER,buffer,gl.DYNAMIC_DRAW);
        gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
        ctx.drawImage(surface,0,0,w,h);return true;
    };
}

