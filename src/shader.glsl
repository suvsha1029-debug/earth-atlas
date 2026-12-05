#version 300 es
precision highp float;
uniform vec3 n,right,up,light;
uniform vec2 center;
uniform float d,f,cloudOpacity,opacity,night;
uniform sampler2D earth,clouds,zone,palette;
uniform sampler2D responseGrid;
uniform int responseBand;
uniform sampler2D surfaceMap,detailMap;
uniform float overlayKind,hasDetail;
uniform vec2 detailOrigin;
out vec4 result;
#ifdef SCENARIO
in float rainMM;uniform float rainOpacity;
in vec2 localUV;
in vec4 terrainEdit;
in vec3 ecology;
uniform sampler2D footprint,changes,sourcePhoto;
uniform float hasSourcePhoto;
uniform vec4 bounds;
uniform bool classChange;
vec3 reliefColor(float z){
    vec3 c=mix(vec3(80,132,106),vec3(123,155,109),clamp(z/200.,0.,1.));
    c=mix(c,vec3(178,177,117),clamp((z-200.)/500.,0.,1.));
    c=mix(c,vec3(190,154,104),clamp((z-700.)/800.,0.,1.));
    c=mix(c,vec3(155,119,95),clamp((z-1500.)/1500.,0.,1.));
    c=mix(c,vec3(190,178,168),clamp((z-3000.)/1500.,0.,1.));
    return mix(c,vec3(247,248,245),clamp((z-4500.)/2000.,0.,1.))/255.;
}
#endif
const float PI=3.14159265359;
vec2 coords(vec3 p){
    return vec2(atan(p.y,p.x)/(2.*PI)+.5,.5-asin(clamp(p.z,-1.,1.))/PI);
}
// Unwrap gradients across the dateline to avoid a low-resolution mip seam.
vec2 gradient(vec2 g){return vec2(g.x-round(g.x),g.y);}
vec3 sampleMap(sampler2D image,vec2 uv){
    return textureGrad(image,uv,gradient(dFdx(uv)),gradient(dFdy(uv))).rgb;
}
// Interpolate membership, never class numbers. A boundary between tropical
// and polar cells must not introduce intermediate climate classes.
// Reconstruct smooth class membership with a cubic kernel. Only neighbouring
// class IDs may win; the subpixel transition has approximately a pixel of AA.
vec4 cubic(float t){
    float s=1.-t;
    return vec4(s*s*s,(3.*t-6.)*t*t+4.,((-3.*t+3.)*t+3.)*t+1.,t*t*t)/6.;
}
vec3 category(sampler2D grid,vec2 uv){
    vec2 size=vec2(textureSize(grid,0)),cell=uv*size-.5;
    vec2 base=(floor(cell)+.5)/size;
    vec4 wx=cubic(fract(cell.x)),wy=cubic(fract(cell.y));
    vec4 ids=round(255.*vec4(texture(grid,base).r,texture(grid,base+vec2(1./size.x,0.)).r,
        texture(grid,base+vec2(0.,1./size.y)).r,texture(grid,base+1./size).r));
    if(all(equal(ids,ids.xxxx)))return vec3(ids.x,ids.x,1.);
    vec4 scores=vec4(0.);
    for(int j=0;j<4;j++)for(int i=0;i<4;i++){
        float k=round(texture(grid,base+vec2(i-1,j-1)/size).r*255.);
        scores+=vec4(equal(ids,vec4(k)))*wx[i]*wy[j];
    }
    float a=-1.,b=-1.,first=ids.x,second=ids.x;
    for(int i=0;i<4;i++){
        if(scores[i]>a){b=a;second=first;a=scores[i];first=ids[i];}
        else if(ids[i]!=first&&scores[i]>b){b=scores[i];second=ids[i];}
    }
    float gap=a-b;
    float filterWidth=clamp(length(fwidth(cell))*.8,.0001,.5);
    return vec3(first,second,smoothstep(-filterWidth,filterWidth,gap));
}
vec3 classTint(float code,vec3 ground,float depth){
    if(code<.5)return ground;
    return mix(ground,texelFetch(palette,ivec2(int(code),0),0).rgb*(.82+.18*depth),opacity);
}
void main(){
    vec2 q=(gl_FragCoord.xy-center)/f;
    vec3 ray=normalize(-n+right*q.x+up*q.y);
    vec3 foot=d*(n-dot(n,ray)*ray);
    float radius=length(foot);
    float aa=max(fwidth(radius),.00001);
    if(radius>1.11){result=vec4(0);return;}
    float depth=sqrt(max(0.,1.-radius*radius));
    vec3 p=normalize(foot-ray*depth);
    float mu=dot(p,light);
    float day=smoothstep(-.155,.16,mu);
    float distanceAbove=max(0.,radius-1.);
    float glow=(.66*exp(-distanceAbove*165.)+.21*exp(-distanceAbove*39.))*day;
    vec4 halo=vec4(vec3(.23,.56,1.)*glow,glow);
    #ifndef SCENARIO
    if(radius>1.+aa){result=halo;return;}
    #endif
    vec2 uv=coords(p);
#ifdef SCENARIO
    if(texture(footprint,localUV).g<.49)discard;
    vec2 gridUV=vec2(localUV.x,1.-localUV.y);
    uv=bounds.xy+gridUV*bounds.zw;
    uv.x=fract(uv.x);
#endif
    vec3 raw=sampleMap(earth,uv);
    float regionalSea=0.,regionalWeight=0.;
    vec2 local=vec2(fract(uv.x-detailOrigin.x),uv.y-detailOrigin.y)*vec2(6.,3.);
    if(hasDetail>.5 && all(greaterThanEqual(local,vec2(0))) && all(lessThan(local,vec2(1)))){
        vec2 border=min(local,1.-local);
        vec4 sampleDetail=texture(detailMap,local);
        regionalWeight=smoothstep(0.,.012,min(border.x,border.y));
        regionalSea=clamp((1.-sampleDetail.a)*2.,0.,1.);
        raw=mix(raw,sampleDetail.rgb,regionalWeight);
    }
#ifdef SCENARIO
    if(hasSourcePhoto>.5){
        vec4 src=texture(sourcePhoto,localUV);
        raw=mix(raw,src.rgb,src.a);regionalWeight*=1.-src.a;
    }
#endif
    float sea=mix(smoothstep(-.035,.045,raw.b-max(raw.r,raw.g)),regionalSea,regionalWeight);
    vec3 land=pow(raw,vec3(.83))*vec3(1.09,1.07,1.04);
    vec3 ocean=vec3(.012,.105,.235)+raw*vec3(.65,.77,.72);
    vec3 surface=mix(land,ocean,sea);
#ifdef SCENARIO
    float grow=ecology.x;
    surface=mix(surface,grow>0.?vec3(.08,.31,.12):vec3(.62,.45,.24),min(abs(grow),.75));
    float snow=1.-exp(-ecology.y/48.);
    float reliefLight=mix(.8,1.,clamp(dot(land,vec3(.25,.6,.15)),0.,1.))*mix(1.,terrainEdit.w,.5);
    surface=mix(surface,vec3(.9,.94,1.)*reliefLight,.85*snow);
    surface*=terrainEdit.z;
    surface=mix(surface,vec3(.08,.35,.47),ecology.z);
#endif
    vec3 halfVector=normalize(light-ray);
    surface+=sea*pow(max(0.,dot(halfVector,p)),52.)*vec3(.36,.34,.28);
    if(cloudOpacity>.001){
        // Ray intersection with an elevated cloud shell, and a separate sunward
        // lookup for the displaced shadow on the surface.
        float height=.00145;
        vec3 shell=normalize(foot-ray*sqrt(depth*depth+2.*height));
        float cover=sampleMap(clouds,coords(shell)).r;
        float shadow=sampleMap(clouds,coords(normalize(p+light*height/max(.24,mu)))).r;
        surface*=1.-shadow*.34*cloudOpacity;
        surface=mix(surface,vec3(1.04,1.05,1.075),cloudOpacity*pow(cover,1.1));
    }
    float brightness=(.35+.76*sqrt(max(.0,mu)))*day+mix(.065,.028,night);
    vec3 color=surface*brightness;
    // Longer air paths near the horizon wash out ground contrast and scatter blue.
    float edge=1.-depth;
    float air=.105+.44*edge*edge+.32*pow(edge,7.);
    vec3 sky=mix(vec3(.28,.54,.99),vec3(.55,.80,1.13),pow(edge,4.));
    color=mix(color,sky,air*day)+vec3(.012,.026,.06)*day;
    if(opacity>0.){
        vec3 cls=category(zone,uv);
        vec3 base=mix(classTint(cls.y,color,depth),classTint(cls.x,color,depth),cls.z);
#ifdef SCENARIO
        vec2 size=vec2(textureSize(changes,0));
        vec3 alt=category(changes,(gridUV*(size-1.)+.5)/size);
        if(classChange){
            float a=float(alt.x>0.&&alt.x!=cls.x),b=float(alt.y>0.&&alt.y!=cls.x);
            result=vec4(mix(vec3(.77,.82,.78),vec3(.98,.54,.24),mix(b,a,alt.z))*(.9+.1*depth),1.);
            return;
        }
        base=mix(alt.y==0.?base:classTint(alt.y,color,depth),alt.x==0.?base:classTint(alt.x,color,depth),alt.z);
#endif
        color=base;
    }
    if(overlayKind>.5){
        vec4 map=textureGrad(surfaceMap,uv,gradient(dFdx(uv)),gradient(dFdy(uv)));
#ifdef SCENARIO
        map.rgb=mix(map.rgb,reliefColor(terrainEdit.x)*terrainEdit.w,smoothstep(0.,100.,abs(terrainEdit.y)));
        map.rgb=mix(map.rgb,vec3(.26,.62,.72),ecology.z);
#endif
        vec3 thematic=map.rgb*(.92+.08*depth);
        color=mix(color,thematic,map.a);
    }
#ifdef SCENARIO
    float wet=clamp(rainMM/240.,0.,1.);
    result=vec4(mix(color,mix(vec3(.38,.78,.75),vec3(.38,.46,.87),wet),rainOpacity*sqrt(wet)),1.);
#else
    if(responseBand>0){
        float change=(texture(responseGrid,uv)[responseBand-1]*255.-128.)/127.;
        vec3 tint=mix(vec3(.906,.902,.839),change<0.?vec3(.208,.537,.835):vec3(.902,.412,.251),abs(change));
        color=mix(color,tint,smoothstep(.015,.18,abs(change))*.86);
    }
    result=mix(vec4(color,1),halo,smoothstep(1.-.55*aa,1.+.55*aa,radius));
#endif
}
