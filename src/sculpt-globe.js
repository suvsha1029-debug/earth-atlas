import * as T from './vendor/three.module.min.js';
import { makeTerrain, terrainLighting } from './sculpt-terrain.js?v=bench1';
import { createWeather } from './sculpt-effects.js?v=bench1';

// Work in each piece's east / radial / south frame. Changing the camera frame
// rigidly moves the footprint while retaining the workshop's local illumination.
const rad = Math.PI / 180;
function axes([a, b]) {
    a *= rad;
    b *= rad;
    return new T.Matrix4()
        .makeBasis(
            new T.Vector3(-Math.sin(b), Math.cos(b), 0),
            new T.Vector3(Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)),
            new T.Vector3(Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), -Math.cos(a)),
        )
        .transpose();
}
// Give the analytical atlas shader the same source coordinates and edited
// height samples as the mesh. Untouched land keeps the atlas texture.
function applyAtlas(top, item, data, original, alpha, atlas, diff) {
    const { field: f, base } = item,
        { region: r, cols, rows } = f;
    const terrain = original ? f.original : f;
    const edit = new Float32Array(f.land.length * 4),
        ecology = new Float32Array(f.land.length * 3);
    function shade(heights, i) {
        const x = i % (cols + 1),
            y = Math.floor(i / (cols + 1));
        const dx = heights[i + (x < cols ? 1 : 0)] - heights[i - (x > 0 ? 1 : 0)];
        const dz = heights[i + (y < rows ? cols + 1 : 0)] - heights[i - (y ? cols + 1 : 0)];
        return Math.max(0.58, Math.min(1.32, 1 + (dx + dz) * 0.00068));
    }
    for (let i = 0; i < f.land.length; i++) {
        const value = shade(terrain.height, i);
        edit.set(
            [
                terrain.height[i],
                terrain.height[i] - f.original.height[i],
                Math.max(0.6, Math.min(1.4, value / shade(f.original.height, i))),
                value,
            ],
            4 * i,
        );
        // Feather seasonal snow near the edge of the simulation into the source image.
        const step = cols + 1;
        const edge = [i - 1, i + 1, i - step, i + step].every((k) => f.land[k]) ? 1 : 0.25;
        ecology.set(
            [
                (data.metrics.vegetation[i] - base.metrics.vegetation[i]) / 125 +
                    (terrain.forest[i] - f.original.forest[i]) * 0.65,
                data.metrics.snow[i] * edge,
                Math.min(1, terrain.lake[i] * 2),
            ],
            3 * i,
        );
    }
    top.geometry.setAttribute('edit', new T.BufferAttribute(edit, 4));
    top.geometry.setAttribute('growth', new T.BufferAttribute(ecology, 3));
    const changed = new T.DataTexture(
        !original && item.ids ? item.ids : new Uint8Array(f.land.length),
        cols + 1,
        rows + 1,
        T.RedFormat,
    );
    changed.needsUpdate = true;
    top.material.dispose();
    top.material = new T.RawShaderMaterial({
        glslVersion: T.GLSL3,
        defines: { SCENARIO: 1 },
        uniforms: {
            ...atlas.uniforms,
            sourcePhoto: { value: null },
            hasSourcePhoto: { value: 0 },
            footprint: { value: alpha },
            changes: { value: changed },
            classChange: { value: diff },
            rainOpacity: { value: 0 },
            bounds: { value: [(r.west + 180) / 360, (90 - r.north) / 180, r.span / 360, r.tall / 180] },
        },
        vertexShader: `precision highp float;
            uniform mat4 modelViewMatrix,projectionMatrix;
            in float monthlyRain;out float rainMM;in vec3 position,growth;in vec2 uv;in vec4 edit;
            out vec2 localUV;out vec4 terrainEdit;out vec3 ecology;
            void main(){rainMM=monthlyRain;localUV=uv;terrainEdit=edit;ecology=growth;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: atlas.fragmentShader,
        side: T.DoubleSide,
    });
    const material = top.material;
    let active = true;
    f.surfaceImages.photo
        .then((c) => {
            if (!c || !active) return;
            const map = new T.CanvasTexture(c);
            map.anisotropy = 8;
            material.uniforms.sourcePhoto.value = map;
            material.uniforms.hasSourcePhoto.value = 1;
            f.detailRevision = (f.detailRevision || 0) + 1;
        })
        .catch(() => {});
    material.addEventListener('dispose', () => {
        active = false;
        changed.dispose();
        material.uniforms.sourcePhoto.value?.dispose();
    });
}
function createPiece(item, layer, mode, atlas, sea = false) {
    const native = atlas && ['satellite', 'terrain', 'climate', 'aridity'].includes(layer);
    const { field: f, at, base, modified } = item;
    const region = f.region,
        original = mode === 'before',
        data = original ? base : modified;
    const scene = new T.Scene(),
        camera = new T.PerspectiveCamera();
    const rotation = axes(sea || original ? region.anchor : at),
        source = axes(region.anchor);
    const scale = (region.tall * rad) / f.depth;
    const vector = new T.Vector3();
    function project(x, y, z) {
        const lat = (region.north - (z / f.depth + 0.5) * region.tall) * rad;
        const lon = (region.west + (x / f.width + 0.5) * region.span) * rad;
        const radius = sea ? 1 : 1 + Math.max(0, y - 0.12) * scale;
        return vector
            .set(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat))
            .applyMatrix4(source)
            .multiplyScalar(radius);
    }
    function bend(geometry, count = geometry.attributes.position.count) {
        const p = geometry.attributes.position;
        for (let i = 0; i < count; i++) {
            const q = project(p.getX(i), p.getY(i), p.getZ(i));
            p.setXYZ(i, q.x, q.y, q.z);
        }
        p.needsUpdate = true;
    }
    const alpha = new T.CanvasTexture(f.mask);
    alpha.anisotropy = 8;
    let terrain, weather, top;
    if (sea) {
        top = new T.Mesh(
            new T.PlaneGeometry(f.width, f.depth, f.cols, f.rows).rotateX(-Math.PI / 2),
            new T.ShaderMaterial({
                uniforms: { mask: { value: alpha } },
                vertexShader: `varying vec2 tex;varying vec3 normalAt;void main(){tex=uv;normalAt=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
                fragmentShader: `uniform sampler2D mask;varying vec2 tex;varying vec3 normalAt;void main(){
                if(texture2D(mask,tex).g<.49)discard;
                float daylight=.5+.5*dot(normalize(normalAt),normalize(vec3(-.45,.7,-.4)));
                gl_FragColor=vec4(mix(vec3(.029,.095,.15),vec3(.09,.25,.33),daylight),1.);
                }`,
            }),
        );
        scene.add(top);
    } else {
        terrainLighting(scene);
        terrain = makeTerrain(f, alpha);
        terrain.update(original ? f.original : f, data, layer, mode === 'delta' ? base : null);
        scene.add(terrain.group);
        top = terrain.top;
        terrain.shadow.visible = false;
        if (native) {
            applyAtlas(top, item, data, original, alpha, atlas, mode === 'delta');
            terrain.group.children.find((o) => o.geometry === terrain.wall).visible = false;
        }
        bend(terrain.wall);
        terrain.wall.computeBoundingSphere();
        const matrix = new T.Matrix4(),
            obj = new T.Object3D(),
            up = new T.Vector3(0, 1, 0);
        for (let i = 0; i < terrain.trees.count; i++) {
            terrain.trees.getMatrixAt(i, matrix);
            matrix.decompose(obj.position, obj.quaternion, obj.scale);
            obj.position.copy(project(obj.position.x, obj.position.y, obj.position.z));
            obj.quaternion.setFromUnitVectors(up, vector.normalize());
            obj.scale.multiplyScalar(scale);
            obj.updateMatrix();
            terrain.trees.setMatrixAt(i, obj.matrix);
        }
        weather = createWeather(scene);
    }
    // Preserve the full grid, UV mask, vertex colours and lighting normals.
    bend(top.geometry);
    top.geometry.computeBoundingSphere();
    top.geometry.computeBoundingBox();
    function draw(renderer, v, time, effects) {
        camera.position.fromArray(v.n).applyMatrix4(rotation).multiplyScalar(v.d);
        camera.up.fromArray(v.up).applyMatrix4(rotation);
        camera.lookAt(0, 0, 0);
        camera.near = 0.0005;
        camera.far = 7;
        camera.fov = (2 * Math.atan(v.h / (2 * v.f))) / rad;
        camera.setViewOffset(v.w, v.h, v.w / 2 - v.cx, v.h / 2 - v.cy, v.w, v.h);
        if (weather) {
            const opacity = effects.rain && mode !== 'delta' ? effects.opacity : 0;
            terrain.setRain(opacity);
            if (native) top.material.uniforms.rainOpacity.value = opacity;
            weather.group.visible = effects.wind && mode !== 'delta';
            if (weather.group.visible) {
                weather.update(time, {
                    width: f.width,
                    depth: f.depth,
                    wind: data.wind,
                    density: Math.min(3, Math.max(0.6, (region.tall * 0.025) / (v.d - 1))),
                    sample: terrain.sample,
                });
                for (const obj of weather.group.children) {
                    bend(obj.geometry, obj.geometry.drawRange.count);
                }
            }
        }
        renderer.render(scene, camera);
    }
    function pick(x, y) {
        if (sea) return null;
        const ray = new T.Raycaster();
        ray.setFromCamera(new T.Vector2(x, y), camera);
        for (const hit of ray.intersectObject(top)) {
            if (hit.point.dot(camera.position) < 0.999) continue;
            const u = hit.uv.x,
                v = 1 - hit.uv.y;
            if (!f.inside(u, v)) continue;
            const i = Math.round(v * f.rows) * (f.cols + 1) + Math.round(u * f.cols);
            if (f.land[i]) return { item, i };
        }
        return null;
    }
    // Project the same edited mesh used for picking. Subsample long rings at render time.
    const outline = f.rings.map((ring) => {
        const stride = Math.max(1, Math.floor(ring.length / 550));
        return ring
            .filter((_, i) => i % stride === 0)
            .map(([lon, lat]) => {
                const x = ((lon - region.west) / region.span - 0.5) * f.width,
                    z = ((region.north - lat) / region.tall - 0.5) * f.depth;
                return project(x, terrain?.sample(x, z)?.y || 0.12, z).clone();
            });
    });
    function drawOutline(ctx, v) {
        ctx.save();
        ctx.beginPath();
        for (const ring of outline) {
            let pen = false;
            for (let k = 0; k <= ring.length; k++) {
                const p = ring[k % ring.length];
                if (!p || p.dot(camera.position) < 1) {
                    pen = false;
                    continue;
                }
                vector.copy(p).project(camera);
                const x = ((vector.x + 1) * v.w) / 2,
                    y = ((1 - vector.y) * v.h) / 2;
                if (pen) ctx.lineTo(x, y);
                else ctx.moveTo(x, y);
                pen = true;
            }
        }
        ctx.strokeStyle = sea ? '#efddcd' : original ? '#e3d5c3' : '#eaca82';
        ctx.lineWidth = sea ? 1.6 : 1.9;
        ctx.setLineDash(sea ? [5, 4] : []);
        ctx.stroke();
        ctx.restore();
    }
    function marker(i) {
        const p = new T.Vector3().fromBufferAttribute(top.geometry.attributes.position, i);
        if (p.dot(camera.position) < 0.999) return null;
        return p.project(camera);
    }
    return {
        draw,
        pick,
        marker,
        drawOutline,
        sea,
        dispose() {
            if (terrain) {
                terrain.dispose();
                weather.dispose();
            } else {
                top.geometry.dispose();
                top.material.dispose();
            }
            alpha.dispose();
        },
    };
}
export function createGlobeLayer(canvas, atlas) {
    const renderer = atlas?.renderer || new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
    if (!atlas) renderer.setPixelRatio(Math.min(devicePixelRatio, 2.5));
    renderer.autoClear = false;
    // Depth only: the atlas draws the imagery underneath this transparent layer.
    const globe = new T.Mesh(
        new T.SphereGeometry(0.9996, 160, 80),
        new T.MeshBasicMaterial({ colorWrite: false }),
    );
    const scene = new T.Scene(),
        camera = new T.PerspectiveCamera();
    scene.add(globe);
    let pieces = [];
    function clear() {
        for (const p of pieces) p.dispose();
        pieces = [];
    }
    return {
        update(items, layer, mode) {
            clear();
            for (const d of items)
                if (mode !== 'before' && d.at.some((v, i) => v !== d.field.region.anchor[i]))
                    pieces.push(createPiece(d, layer, mode, atlas, true));
            for (const d of items) pieces.push(createPiece(d, layer, mode, atlas));
        },
        draw(v, time, effects) {
            if (!atlas) {
                const size = renderer.getSize(new T.Vector2());
                if (size.x !== v.w || size.y !== v.h) renderer.setSize(v.w, v.h, false);
                renderer.clear();
            }
            camera.position.z = v.d;
            camera.near = 0.0005;
            camera.far = 7;
            camera.fov = (2 * Math.atan(v.h / (2 * v.f))) / rad;
            camera.setViewOffset(v.w, v.h, v.w / 2 - v.cx, v.h / 2 - v.cy, v.w, v.h);
            renderer.render(scene, camera);
            for (const p of pieces) p.draw(renderer, v, time, effects);
        },
        outlines(ctx, v) {
            for (const p of pieces) p.drawOutline(ctx, v);
        },
        marker(active, i) {
            return pieces.filter((p) => !p.sea)[active].marker(i);
        },
        pick(x, y) {
            for (let i = pieces.length - 1; i >= 0; i--) {
                const hit = pieces[i].pick(x, y);
                if (hit) return hit;
            }
            return null;
        },
        clear,
        dispose() {
            clear();
            globe.geometry.dispose();
            globe.material.dispose();
            if (!atlas) {
                renderer.dispose();
                renderer.forceContextLoss();
            }
        },
    };
}
