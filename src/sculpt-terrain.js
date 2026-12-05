import * as T from './vendor/three.module.min.js';
import { dressSurface } from './surface-detail.js?v=bench1';
import { terrainPicker } from './terrain-picker.js';
import { limit } from './sculpt-model.js?v=bench1';

export const reliefFactor = (f) => Math.min(1, 0.035 / ((f.region.tall * Math.PI) / 180 / f.depth));
const green = new T.Color('#69a858'),
    lush = new T.Color('#156049'),
    sand = new T.Color('#dda55b'),
    rock = new T.Color('#9c8277'),
    snow = new T.Color('#f6f9ff'),
    water = new T.Color('#25afcb');
// The legend, paired bars and mesh all share these linear colour stops.
export const scales = {
    height: ['Elevation', 'm', 0, 5000, 1500, '#498856', '#bb8655', '#f6f9ff'],
    temp: ['Air temp', '°C', -25, 35, 10, '#4489d6', '#f6edac', '#df6847'],
    mean: ['Month mean', '°C', -25, 35, 10, '#4489d6', '#f6edac', '#df6847'],
    rain: ['Rain', 'mm/mo', 0, 240, 80, '#d9a761', '#67bbbd', '#294ebb'],
    amplitude: ['Daily range', '°C', 0, 18, 5, '#85d4de', '#eac866', '#dc654f'],
    snow: ['Snow water', 'mm/mo', 0, 180, 60, '#756c88', '#73bad4', '#ffffff'],
    vegetation: ['Vegetation', '/100', 0, 100, 35, '#b2936b', '#96bf62', '#125537'],
    forest: ['Forest', '%', 0, 100, 35, '#cdac70', '#69af55', '#135c42'],
    flow: ['Wind', 'm/s', 0, 12, 4, '#afe0ce', '#439bb7', '#7051af'],
};
export const difference = ['#3589d5', '#e7e6d6', '#e66940'];
export function terrainLighting(scene) {
    scene.add(new T.HemisphereLight('#e1f1ff', '#91a9b5', 1.65));
    const sun = new T.DirectionalLight('#fff4da', 2.5);
    sun.position.set(-9, 10, -5);
    scene.add(sun);
}
export function makeTerrain(f, alpha) {
    const { width, depth, cols, rows, region } = f,
        group = new T.Group();
    const factor = reliefFactor(f);
    const relief = (m) => 0.12 + Math.max(0, m) * 0.000235 * factor;
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = shadowCanvas.height = 256;
    const ctx = shadowCanvas.getContext('2d');
    ctx.filter = 'blur(6px)';
    ctx.drawImage(f.mask, 16, 16, 224, 224);
    const shadowMap = new T.CanvasTexture(shadowCanvas);
    const shadow = new T.Mesh(
        new T.PlaneGeometry((width * 256) / 224, (depth * 256) / 224).rotateX(-Math.PI / 2),
        new T.MeshBasicMaterial({
            color: 0x06130e,
            alphaMap: shadowMap,
            transparent: true,
            opacity: 0.8,
            depthWrite: false,
        }),
    );
    shadow.position.set(0.18, -0.52, 0.16);
    group.add(shadow);
    const geom = new T.PlaneGeometry(width, depth, cols, rows).rotateX(-Math.PI / 2);
    const colors = new T.BufferAttribute(new Float32Array(geom.attributes.position.count * 3), 3);
    geom.setAttribute('color', colors);
    const top = new T.Mesh(
        geom,
        new T.MeshStandardMaterial({
            vertexColors: true,
            alphaMap: alpha,
            alphaTest: 0.49,
            roughness: 0.92,
            side: T.DoubleSide,
        }),
    );
    const detail = new T.Float32BufferAttribute(new Float32Array(colors.count * 3), 3);
    geom.setAttribute('surfaceState', detail);
    const precipitation = new T.Float32BufferAttribute(new Float32Array(colors.count), 1);
    geom.setAttribute('monthlyRain', precipitation);
    const setDetailLayer = dressSurface(top.material, f);
    top.material.alphaToCoverage = true;
    top.receiveShadow = true;
    top.castShadow = true;
    group.add(top);
    function lookup(u, v) {
        return Math.round(limit(v) * rows) * (cols + 1) + Math.round(limit(u) * cols);
    }
    function sampleHeight(heights, u, v) {
        const fx = limit(u) * cols,
            fy = limit(v) * rows,
            x = Math.min(cols - 1, Math.floor(fx)),
            y = Math.min(rows - 1, Math.floor(fy)),
            a = fx - x,
            b = fy - y,
            i = y * (cols + 1) + x;
        const aHeight = heights[i],
            bHeight = heights[i + 1],
            cHeight = heights[i + cols + 1],
            dHeight = heights[i + cols + 2];
        // PlaneGeometry splits each rectangle along its northeast/southwest diagonal.
        if (a + b <= 1) return aHeight + (bHeight - aHeight) * a + (cHeight - aHeight) * b;
        return dHeight + (cHeight - dHeight) * (1 - a) + (bHeight - dHeight) * (1 - b);
    }
    const edge = [],
        edgeIndices = [],
        wallColors = [],
        edgeUV = [];
    const upper = new T.Color('#876847'),
        lower = new T.Color('#514738');
    for (const ring of f.rings) {
        const start = edge.length / 3;
        for (const [lon, lat] of ring) {
            const u = (lon - region.west) / region.span,
                v = (region.north - lat) / region.tall,
                x = (u - 0.5) * width,
                z = (v - 0.5) * depth;
            edge.push(x, 0.12, z, x, -0.45, z);
            edgeUV.push(u, v);
            wallColors.push(upper.r, upper.g, upper.b, lower.r, lower.g, lower.b);
        }
        for (let j = 0; j < ring.length; j++) {
            const a = start + j * 2,
                b = start + ((j + 1) % ring.length) * 2;
            edgeIndices.push(a, a + 1, b, b, a + 1, b + 1);
        }
    }
    const wall = new T.BufferGeometry();
    wall.setAttribute('position', new T.Float32BufferAttribute(edge, 3));
    wall.setAttribute('color', new T.Float32BufferAttribute(wallColors, 3));
    wall.setIndex(edgeIndices);
    // Unlit sidewall strata stay legible along narrow islands.
    group.add(new T.Mesh(wall, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })));
    const treeShape = new T.ConeGeometry(0.045, 0.17, 6),
        treeMaterial = new T.MeshStandardMaterial({ color: '#316c44', roughness: 1 });
    const trees = new T.InstancedMesh(treeShape, treeMaterial, 2500);
    trees.frustumCulled = false;
    group.add(trees);
    const dummy = new T.Object3D(),
        color = new T.Color();
    let terrain, weather;
    const displayHeight = new Float32Array(f.height.length);
    function update(next, wx, layer, baseline = null) {
        const scale = scales[layer];
        const ramp = scale && (baseline ? difference : scale.slice(5)).map((c) => new T.Color(c));
        terrain = next;
        weather = wx;
        setDetailLayer(layer);
        let planted = 0;
        for (let i = 0; i < terrain.height.length; i++) {
            const source = f.coastalSample[i];
            const z = (displayHeight[i] = Math.max(
                    0,
                    f.original.height[i] + terrain.height[source] - f.original.height[source],
                )),
                rain = wx.rain[i],
                tree = terrain.forest[i],
                lake = terrain.lake[i];
            geom.attributes.position.setY(i, relief(z));
            if (scale) {
                const value = wx.metrics[layer][i];
                const t = limit(
                    baseline
                        ? 0.5 + (value - baseline.metrics[layer][i]) / (2 * scale[4])
                        : (value - scale[2]) / (scale[3] - scale[2]),
                );
                color.copy(ramp[t < 0.5 ? 0 : 1]).lerp(ramp[t < 0.5 ? 1 : 2], t < 0.5 ? t * 2 : t * 2 - 1);
            } else {
                color
                    .copy(sand)
                    .lerp(green, limit(0.08 + rain * 4.4))
                    .lerp(lush, tree * 0.98)
                    .lerp(rock, limit((z - 950) / 1700))
                    .lerp(snow, limit(wx.metrics.snow[i] / 18))
                    .lerp(water, limit(lake * 2));
            }
            precipitation.setX(i, wx.metrics.rain[i]);
            colors.setXYZ(i, color.r, color.g, color.b);
            const earthwork = limit(Math.abs(z - f.original.height[i]) / 550);
            const cover = limit(Math.max(lake * 2, tree - f.original.forest[i], wx.metrics.snow[i] / 18));
            detail.setXYZ(i, z, (1 - cover) * (1 - earthwork * 0.85), 1 - Math.max(lake, earthwork));

            const seed = ((Math.imul(i + 55, 2654435761) >>> 0) % 1000) / 1000;
            if (
                layer === 'land' &&
                tree > 0.32 &&
                f.land[i] &&
                seed < tree * 0.55 &&
                planted < trees.instanceMatrix.count &&
                lake < 0.2
            ) {
                dummy.position.set(
                    geom.attributes.position.getX(i),
                    relief(z) + 0.065,
                    geom.attributes.position.getZ(i),
                );
                dummy.scale.setScalar(0.7 + seed);
                dummy.updateMatrix();
                trees.setMatrixAt(planted++, dummy.matrix);
            }
        }
        trees.count = planted;
        trees.instanceMatrix.needsUpdate = true;
        const positions = wall.attributes.position;
        for (let j = 0; j < edgeUV.length; j += 2)
            positions.setY(j, relief(sampleHeight(displayHeight, edgeUV[j], edgeUV[j + 1])));
        positions.needsUpdate = true;
        wall.computeBoundingSphere();
        detail.needsUpdate = true;
        precipitation.needsUpdate = true;
        colors.needsUpdate = true;
        geom.attributes.position.needsUpdate = true;
        geom.computeVertexNormals();
        geom.computeBoundingSphere();
        geom.computeBoundingBox();
    }
    function sample(x, z) {
        const u = x / width + 0.5,
            v = z / depth + 0.5;
        if (!f.inside(u, v)) return null;
        const i = lookup(u, v);
        return {
            y: relief(sampleHeight(displayHeight, u, v)),
            temp: weather.temp[i],
            rain: weather.rain[i],
            snowFraction: weather.metrics.snow[i] / (weather.metrics.rain[i] + weather.metrics.snow[i] || 1),
            speed: weather.metrics.flow[i],
            angle: Number.isFinite(weather.bearing[i]) ? weather.localAngle[i] : null,
        };
    }
    function dispose() {
        shadowMap.dispose();
        group.traverse((o) => {
            o.geometry?.dispose();
            o.material?.dispose();
            if (o.isInstancedMesh) o.dispose();
        });
    }
    return {
        group,
        top,
        trees,
        wall,
        shadow,
        update,
        pick: terrainPicker(top, cols, rows),
        sample,
        dispose,
        setRain: (value) => {
            top.material.userData.rainOpacity && (top.material.userData.rainOpacity.value = value);
        },
    };
}
