import * as T from './vendor/three.module.min.js';
import { createGlobeLayer } from './sculpt-globe.js?v=monthly1';

// Keep NASA imagery, the analytical sphere projection and the scenario mesh
// in the same colour pipeline and WebGL context.
export function createAtlas(canvas, images, source) {
    const context = canvas.getContext('webgl2', { antialias: true, alpha: true });
    if (!context) return null;
    const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    renderer.autoClear = false;
    const fragmentShader = source.replace(/^#version[^\n]+/, '');
    const uniforms = {};
    for (const key of 'responseGrid responseBand earth clouds zone palette surfaceMap detailMap n right up light center d f cloudOpacity opacity night overlayKind hasDetail detailOrigin'.split(
        ' ',
    ))
        uniforms[key] = { value: null };
    const material = new T.RawShaderMaterial({
        glslVersion: T.GLSL3,
        uniforms,
        fragmentShader,
        vertexShader: 'in vec3 position;void main(){gl_Position=vec4(position.xy,0.,1.);}',
        depthWrite: false,
        depthTest: false,
    });
    const scene = new T.Scene(),
        camera = new T.Camera(),
        plane = new T.Mesh(new T.PlaneGeometry(2, 2), material);
    plane.frustumCulled = false;
    scene.add(plane);
    function texture(key, image) {
        if (!image || uniforms[key].value?.image === image) return;
        uniforms[key].value?.dispose();
        const map = new T.Texture(image);
        map.flipY = false;
        map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        map.needsUpdate = true;
        if (key !== 'detailMap') map.wrapS = T.RepeatWrapping;
        uniforms[key].value = map;
    }
    texture('earth', images.earth);
    texture('clouds', images.clouds);
    let current = null;
    function redraw() {
        renderer.clear();
        renderer.render(scene, camera);
    }
    function draw(v, grid, cover, opacity) {
        const w = Math.round(v.w * v.ratio),
            h = Math.round(v.h * v.ratio);
        if (w !== canvas.width || h !== canvas.height) renderer.setSize(w, h, false);
        const response=v.response;
        uniforms.responseBand.value=response?1+response.band:0;
        if(response && uniforms.responseGrid.value?.image.data!==response.pixels){
            uniforms.responseGrid.value?.dispose();
            const map=new T.DataTexture(response.pixels,720,360);
            map.wrapS=T.RepeatWrapping;
            map.magFilter=map.minFilter=T.LinearFilter;
            map.needsUpdate=true;
            uniforms.responseGrid.value=map;
        }
        texture('surfaceMap', v.surface);
        texture('detailMap', v.detail?.image);
        if (grid && grid !== current) {
            const max = renderer.capabilities.maxTextureSize;
            const w = Math.min(max, grid.width),
                h = Math.min(max, grid.height);
            const data =
                w === grid.width && h === grid.height
                    ? grid.data
                    : Uint8Array.from(
                          { length: w * h },
                          (_, i) =>
                              grid.data[
                                  Math.floor(((Math.floor(i / w) + 0.5) * grid.height) / h) * grid.width +
                                      Math.floor((((i % w) + 0.5) * grid.width) / w)
                              ],
                      );
            for (const [key, map] of [
                ['zone', new T.DataTexture(data, w, h, T.RedFormat)],
                ['palette', new T.DataTexture(grid.colors, grid.colors.length / 4, 1)],
            ]) {
                uniforms[key].value?.dispose();
                map.needsUpdate = true;
                uniforms[key].value = map;
            }
            uniforms.zone.value.wrapS = T.RepeatWrapping;
            current = grid;
        }
        const settings = {
            n: v.n,
            right: v.right,
            up: v.up,
            light: v.light,
            center: [v.cx * v.ratio, (v.h - v.cy) * v.ratio],
            d: v.d,
            f: v.f * v.ratio,
            night: +v.night,
            cloudOpacity: cover,
            opacity: grid ? opacity : 0,
            overlayKind: v.surface ? 1 : 0,
            hasDetail: v.detail ? 1 : 0,
            detailOrigin: v.detail?.origin || [0, 0],
        };
        for (const key in settings) uniforms[key].value = settings[key];
        redraw();
    }
    draw.atlas = { renderer, redraw, uniforms, fragmentShader, createGlobeLayer };
    return draw;
}
