import * as T from './vendor/three.module.min.js';

import { paintTiles } from './surface-tiles.js?v=bench1';
const wrap = (n, m) => ((n % m) + m) % m;
function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
}
async function photo(r) {
    const density = Math.min(60, 2400 / Math.max(r.span, r.tall));
    const c = canvas(Math.max(2, Math.ceil(r.span * density)), Math.max(2, Math.ceil(r.tall * density)));
    const ctx = c.getContext('2d'),
        jobs = [];
    for (let x = Math.floor((r.west + 180) / 30); x < Math.ceil((r.west + r.span + 180) / 30); x++)
        for (
            let y = Math.max(0, Math.floor((90 - r.north) / 30));
            y < Math.min(6, Math.ceil((90 - r.north + r.tall) / 30));
            y++
        )
            jobs.push({ x, y, url: new URL('./detail/' + wrap(x, 12) + '-' + y + '.jpg', import.meta.url) });
    const xScale = c.width / r.span,
        yScale = c.height / r.tall;
    const loaded = await paintTiles(jobs, ({ x, y }, img) =>
        ctx.drawImage(
            img,
            (x * 30 - 180 - r.west) * xScale,
            (r.north - 90 + y * 30) * yScale,
            30 * xScale,
            30 * yScale,
        ),
    );
    return loaded ? c : null;
}
// Keep reprojection and per-pixel slope calculations off the sculpting thread.
function hillshade({ north, west, tall, span }) {
    return new Promise((resolve) => {
        if (!window.Worker || !window.OffscreenCanvas) {
            resolve(null);
            return;
        }
        const worker = new Worker(new URL('./surface-relief-worker.js?v=bench1', import.meta.url), {
            type: 'module',
        });
        worker.onerror = () => {
            worker.terminate();
            resolve(null);
        };
        worker.onmessage = ({ data }) => {
            worker.terminate();
            if (!data) {
                resolve(null);
                return;
            }
            const c = canvas(data.width, data.height);
            c.getContext('2d').putImageData(data, 0, 0);
            resolve(c);
        };
        worker.postMessage({ north, west, tall, span });
    });
}

export function dressSurface(material, field) {
    // The editor and globe own separate GPU textures backed by the same images.
    field.surfaceImages ??= { photo: photo(field.region), shade: hillshade(field.region) };
    let disposed = false;
    const uniforms = {
        photo: { value: null },
        shade: { value: null },
        hasPhoto: { value: 0 },
        hasShade: { value: 0 },
        landscape: { value: 1 },
        contours: { value: 0 },
    };
    uniforms.rainOpacity = material.userData.rainOpacity = { value: 0 };
    for (const key of ['photo', 'shade'])
        field.surfaceImages[key]
            .then((c) => {
                if (disposed || !c) return;
                const map = new T.CanvasTexture(c);
                map.anisotropy = 8;
                uniforms[key].value = map;
                uniforms[key === 'photo' ? 'hasPhoto' : 'hasShade'].value = 1;
                field.detailRevision = (field.detailRevision || 0) + 1;
            })
            .catch(() => {});
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader =
            'attribute float monthlyRain;varying float rainMM;attribute vec3 surfaceState;varying vec2 surfaceUV;varying vec3 terrainState;\n' +
            shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
            '#include <uv_vertex>',
            '#include <uv_vertex>\nrainMM=monthlyRain;surfaceUV=uv;terrainState=surfaceState;',
        );
        shader.fragmentShader =
            'varying float rainMM;uniform float rainOpacity;varying vec2 surfaceUV;varying vec3 terrainState;uniform sampler2D photo,shade;uniform float landscape,contours,hasPhoto,hasShade;\n' +
            shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            float preserve = terrainState.y;
            vec4 sampled=texture2D(photo,surfaceUV);
            vec3 albedo = pow(sampled.rgb,vec3(1.85));
            float illumination = texture2D(shade,surfaceUV).r * (255.0/128.0);
            diffuseColor.rgb = mix(diffuseColor.rgb,albedo*1.15,landscape*hasPhoto*sampled.a*.57*preserve);
            diffuseColor.rgb *= mix(1.,illumination,hasShade*terrainState.z*(landscape*.60+.28));
            float wet=clamp(rainMM/240.,0.,1.);
            diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.12,.57,.54),vec3(.12,.18,.70),wet),rainOpacity*sqrt(wet));
            float lines=terrainState.x/250.;
            float width=max(fwidth(lines),.001);
            float distance=abs(fract(lines+.5)-.5);
            float ink=(1.-smoothstep(.24*width,1.15*width,distance))*(1.-smoothstep(.18,.45,width));
            diffuseColor.rgb*=1.-contours*ink*.26;
        `,
        );
    };
    material.addEventListener('dispose', () => {
        disposed = true;
        uniforms.photo.value?.dispose();
        uniforms.shade.value?.dispose();
    });
    return (layer) => {
        uniforms.landscape.value = +(layer === 'land');
        uniforms.contours.value = +(layer === 'height');
    };
}
