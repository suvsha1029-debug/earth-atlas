import * as T from './vendor/three.module.min.js';
import { makeTerrain, terrainLighting } from './sculpt-terrain.js?v=globe3';
import { createWeather } from './sculpt-effects.js?v=globe3';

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
function createPiece(item, layer, mode, sea = false) {
    const { field: f, at, base, modified } = item;
    const region = f.region,
        original = mode === 'before',
        data = original ? base : modified;
    const scene = new T.Scene(),
        camera = new T.PerspectiveCamera();
    const rotation = axes(sea || original ? region.anchor : at),
        source = axes(region.anchor);
    const scale = (region.tall * rad) / f.depth,
        vertical = Math.min(scale, 0.019);
    const vector = new T.Vector3();
    function project(x, y, z) {
        const lat = (region.north - (z / f.depth + 0.5) * region.tall) * rad;
        const lon = (region.west + (x / f.width + 0.5) * region.span) * rad;
        const radius = sea ? 1 : 1 + Math.max(0, y) * vertical;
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
            new T.MeshBasicMaterial({ alphaMap: alpha, alphaTest: 0.49, color: 0x163974 }),
        );
        scene.add(top);
    } else {
        terrainLighting(scene);
        terrain = makeTerrain(f, alpha);
        terrain.update(original ? f.original : f, data, layer, mode === 'delta' ? base : null);
        scene.add(terrain.group);
        top = terrain.top;
        terrain.shadow.visible = false;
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
            obj.scale.multiplyScalar(vertical);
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
            weather.group.visible = effects && mode !== 'delta';
            if (weather.group.visible) {
                weather.update(time, {
                    width: f.width,
                    depth: f.depth,
                    wind: data.wind,
                    sample: terrain.sample,
                });
                for (const obj of weather.group.children) {
                    if (obj.isSprite) {
                        obj.position.copy(project(obj.position.x, obj.position.y, obj.position.z));
                        obj.scale.multiplyScalar(Math.min(scale, 0.045));
                    } else {
                        bend(obj.geometry, obj.geometry.drawRange.count);
                        if (obj.isPoints) obj.material.size = 0.095 * Math.min(scale, 0.045);
                    }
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
    function marker(i) {
        const p = new T.Vector3().fromBufferAttribute(top.geometry.attributes.position, i);
        if (p.dot(camera.position) < 0.999) return null;
        return p.project(camera);
    }
    return {
        draw,
        pick,
        marker,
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
export function createGlobeLayer(canvas) {
    const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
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
                    pieces.push(createPiece(d, layer, mode, true));
            for (const d of items) pieces.push(createPiece(d, layer, mode));
        },
        draw(v, time, effects) {
            const size = renderer.getSize(new T.Vector2());
            if (size.x !== v.w || size.y !== v.h) renderer.setSize(v.w, v.h, false);
            renderer.clear();
            camera.position.z = v.d;
            camera.near = 0.0005;
            camera.far = 7;
            camera.fov = (2 * Math.atan(v.h / (2 * v.f))) / rad;
            camera.setViewOffset(v.w, v.h, v.w / 2 - v.cx, v.h / 2 - v.cy, v.w, v.h);
            renderer.render(scene, camera);
            for (const p of pieces) p.draw(renderer, v, time, effects);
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
            renderer.dispose();
            renderer.forceContextLoss();
        },
    };
}
