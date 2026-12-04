#version 300 es
precision highp float;
uniform vec3 n,right,up,light;
uniform vec2 center;
uniform float d,f,cloudOpacity,opacity,night;
uniform sampler2D earth,clouds,zone,palette;
uniform sampler2D surfaceMap,detailMap;
uniform float overlayKind,hasDetail;
uniform vec2 detailOrigin;
out vec4 result;
#ifdef SCENARIO
in vec2 localUV;
in vec4 terrainEdit;
in vec3 ecology;
#ifdef LOCAL_DATA
in vec3 tint;
#endif
uniform sampler2D footprint,changes;
uniform vec4 bounds;
uniform bool classChange, shifted;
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
int category(sampler2D image,vec2 uv){
    vec2 size=vec2(textureSize(image,0));
    vec2 cell=uv*size-.5, t=fract(cell), base=(floor(cell)+.5)/size;
    vec2 stepUV=1./size;
    vec4 votes=vec4((1.-t.x)*(1.-t.y),t.x*(1.-t.y),(1.-t.x)*t.y,t.x*t.y);
    vec4 ids=round(255.*vec4(texture(image,base).r,texture(image,base+vec2(stepUV.x,0)).r,
        texture(image,base+vec2(0,stepUV.y)).r,texture(image,base+stepUV).r));
    float best=-1.;int winner=0;
    for(int i=0;i<4;i++){
        float weight=dot(vec4(equal(ids,vec4(ids[i]))),votes);
        if(weight>best){best=weight;winner=int(ids[i]);}
    }
    return winner;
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
    if(radius>1.+aa){result=halo;return;}
    vec2 uv=coords(p);
#ifdef SCENARIO
    if(texture(footprint,localUV).g<.49)discard;
    vec2 gridUV=vec2(localUV.x,1.-localUV.y);
    if(shifted)uv=bounds.xy+gridUV*bounds.zw;
    uv.x=fract(uv.x);
#endif
    vec3 raw=sampleMap(earth,uv);
    vec2 local=(uv-detailOrigin)*vec2(12.,6.);
    if(hasDetail>.5 && all(greaterThanEqual(local,vec2(0))) && all(lessThan(local,vec2(1)))){
        vec2 border=min(local,1.-local);
        raw=mix(raw,texture(detailMap,local).rgb,smoothstep(0.,.012,min(border.x,border.y)));
    }
    float sea=smoothstep(.009,.052,raw.b-max(raw.r,raw.g));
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
        int id=category(zone,uv);
#ifdef SCENARIO
        vec2 size=vec2(textureSize(changes,0));
        int newId=category(changes,(gridUV*(size-1.)+.5)/size);
        if(classChange){
            result=vec4((newId!=0&&newId!=id?vec3(.98,.54,.24):vec3(.77,.82,.78))*(.9+.1*depth),1.);
            return;
        }
        if(newId>0)id=newId;
#endif
        if(id!=0){
            vec3 tint=texelFetch(palette,ivec2(id,0),0).rgb;
            color=mix(color,tint*(.82+.18*depth),opacity);
        }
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
#ifdef LOCAL_DATA
    vec3 scaleColor=1.055*pow(max(tint,vec3(0.)),vec3(1./2.4))-.055;
    color=mix(color,scaleColor*mix(1.,terrainEdit.w,.28),.92);
#endif
    result=mix(vec4(color,1),halo,smoothstep(1.-.55*aa,1.+.55*aa,radius));
}
