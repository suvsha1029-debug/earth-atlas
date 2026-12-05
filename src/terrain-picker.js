import { Box3, Matrix4, Ray, Vector3 } from './vendor/three.module.min.js';

// PlaneGeometry stores two triangles per cell in row order. Keep that order for
// rendering and test only spans of cells whose local bounds intersect the ray.
export function terrainPicker(mesh, cols, rows) {
    const geometry = mesh.geometry,
        positions = geometry.attributes.position;
    const tiles = [],
        point = new Vector3(),
        localRay = new Ray(),
        inverse = new Matrix4();
    const step = 12;
    for (let y = 0; y < rows; y += step) {
        for (let x = 0; x < cols; x += step) {
            tiles.push({
                x,
                y,
                endX: Math.min(cols, x + step),
                endY: Math.min(rows, y + step),
                box: new Box3(),
            });
        }
    }
    let version = -1;
    return (raycaster) => {
        if (version !== positions.version) {
            for (const { x, y, endX, endY, box } of tiles) {
                box.makeEmpty();
                for (let r = y; r <= endY; r++)
                    for (let c = x; c <= endX; c++)
                        box.expandByPoint(point.fromBufferAttribute(positions, r * (cols + 1) + c));
            }
            version = positions.version;
        }
        localRay.copy(raycaster.ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
        const hits = [];
        const { start, count } = geometry.drawRange;
        try {
            for (const { x, y, endX, endY, box } of tiles) {
                if (!localRay.intersectsBox(box)) continue;
                for (let r = y; r < endY; r++) {
                    geometry.setDrawRange((r * cols + x) * 6, (endX - x) * 6);
                    mesh.raycast(raycaster, hits);
                }
            }
        } finally {
            geometry.setDrawRange(start, count);
        }
        return hits.sort((a, b) => a.distance - b.distance);
    };
}
