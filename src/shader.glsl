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
const float PI=3.14159265359;
vec2 coords(vec3 p){
    return vec2(atan(p.y,p.x)/(2.*PI)+.5,.5-asin(clamp(p.z,-1.,1.))/PI);
}
// Unwrap gradients across the dateline to avoid a low-resolution mip seam.
vec2 gradient(vec2 g){return vec2(g.x-round(g.x),g.y);}
vec3 sampleMap(sampler2D image,vec2 uv){
    return textureGrad(image,uv,gradient(dFdx(uv)),gradient(dFdy(uv))).rgb;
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
        int id=int(round(texture(zone,uv).r*255.));
        if(id!=0){
            vec3 tint=texelFetch(palette,ivec2(id,0),0).rgb;
            color=mix(color,tint*(.82+.18*depth),opacity);
        }
    }
    if(overlayKind>.5){
        vec4 map=textureGrad(surfaceMap,uv,gradient(dFdx(uv)),gradient(dFdy(uv)));
        vec3 thematic=map.rgb*(.92+.08*depth);
        color=mix(color,thematic,map.a);
    }
    result=mix(vec4(color,1),halo,smoothstep(1.-.55*aa,1.+.55*aa,radius));
}
