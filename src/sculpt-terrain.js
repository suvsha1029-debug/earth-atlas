import * as T from './vendor/three.module.min.js';
import { limit } from './sculpt-model.js?v=climate2';

export const relief = (m) => 0.12 + Math.max(0, m) * 0.000235;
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
    rain: ['Rain', 'mm/mo', 0, 240, 80, '#d9a761', '#67bbbd', '#294ebb'],
    amplitude: ['Daily range', '°C', 0, 18, 5, '#85d4de', '#eac866', '#dc654f'],
    snow: ['Snow water', 'mm/mo', 0, 180, 60, '#756c88', '#73bad4', '#ffffff'],
    forest: ['Forest', '%', 0, 100, 35, '#cdac70', '#69af55', '#135c42'],
    flow: ['Wind', 'm/s', 0, 12, 4, '#afe0ce', '#439bb7', '#7051af'],
};
export const difference = ['#3589d5', '#e7e6d6', '#e66940'];
export function makeTerrain(f, alpha) {
    const { width, depth, cols, rows, region } = f,
        group = new T.Group();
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
        return (
            (heights[i] * (1 - a) + heights[i + 1] * a) * (1 - b) +
            (heights[i + cols + 1] * (1 - a) + heights[i + cols + 2] * a) * b
        );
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
    function update(next, wx, layer, baseline = null) {
        const scale = scales[layer];
        const ramp = scale && (baseline ? difference : scale.slice(5)).map((c) => new T.Color(c));
        terrain = next;
        weather = wx;
        let planted = 0;
        for (let i = 0; i < terrain.height.length; i++) {
            const z = terrain.height[i],
                temp = wx.temp[i],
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
                    .lerp(snow, Math.max(limit((z - 3500) / 1000), limit((2 - temp) / 6) * limit(rain * 2)))
                    .lerp(water, limit(lake * 2));
            }
            colors.setXYZ(i, color.r, color.g, color.b);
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
            positions.setY(j, relief(sampleHeight(terrain.height, edgeUV[j], edgeUV[j + 1])));
        positions.needsUpdate = true;
        wall.computeBoundingSphere();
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
            y: relief(sampleHeight(terrain.height, u, v)),
            temp: weather.temp[i],
            rain: weather.rain[i],
            speed: weather.metrics.flow[i],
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
    function snapshot(at) {
        const grid = document.createElement('canvas');
        grid.width = cols + 1;
        grid.height = rows + 1;
        const context = grid.getContext('2d'),
            image = context.createImageData(cols + 1, rows + 1);
        for (let i = 0; i < colors.count; i++) {
            color.fromBufferAttribute(colors, i).convertLinearToSRGB();
            image.data.set([color.r * 255, color.g * 255, color.b * 255, 255], 4 * i);
        }
        context.putImageData(image, 0, 0);
        const texture = document.createElement('canvas'),
            w = (texture.width = f.mask.width),
            h = (texture.height = f.mask.height);
        const ctx = texture.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(grid, 0.5, 0.5, cols, rows, 0, 0, w, h);
        const rgba = ctx.getImageData(0, 0, w, h),
            mask = f.mask.getContext('2d').getImageData(0, 0, w, h);
        for (let i = 0; i < rgba.data.length; i += 4) rgba.data[i + 3] = mask.data[i];
        ctx.putImageData(rgba, 0, 0);
        return { texture, region, at, height: terrain.height, cols, rows };
    }
    return { group, top, update, sample, snapshot, dispose };
}
