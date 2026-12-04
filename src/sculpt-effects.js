import * as THREE from './vendor/three.module.min.js';

const TAU = Math.PI * 2;
const rad = Math.PI / 180;
const clamp = THREE.MathUtils.clamp;
const wrap = (x, size) => ((x % size) + size) % size;

function randomSequence(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

function canvasTexture(width, height, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paint(canvas.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function particles(count, segments, material) {
    const geometry = new THREE.BufferGeometry();
    const positions = new THREE.Float32BufferAttribute(new Float32Array(count * (segments ? 6 : 3)), 3);
    positions.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', positions);
    const mesh = segments ? new THREE.LineSegments(geometry, material) : new THREE.Points(geometry, material);
    mesh.frustumCulled = false;
    return {
        mesh,
        positions,
        finish(n) {
            geometry.setDrawRange(0, n * (segments ? 2 : 1));
            positions.needsUpdate = true;
        },
    };
}

export function createWeather(scene) {
    const group = new THREE.Group();
    scene.add(group);
    const arrows = particles(
        256 * 3,
        true,
        new THREE.LineBasicMaterial({ color: 0xf7dd9f, transparent: true, opacity: 0.94, depthWrite: false }),
    );
    group.add(arrows.mesh);
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    function update(time, field) {
        group.visible = !!field;
        if (!field) return;
        const { width, depth, wind, sample } = field;
        const divisions = Math.round(clamp(9 * Math.sqrt(field.density || 1), 7, 16));
        const dx = width / divisions,
            dz = depth / divisions;
        let count = 0;
        for (let r = 0; r < divisions; r++)
            for (let c = 0; c < divisions; c++) {
                const drift = motion.matches ? 0 : wind * (wrap(time * 0.16 + r * 0.21, 1) - 0.5) * 0.48;
                const x = (c + 0.5 + drift - divisions / 2) * dx,
                    z = (r + 0.5 - divisions / 2) * dz;
                const cell = sample(x, z);
                if (!cell) continue;
                const y = cell.y + 0.065,
                    len = (wind * dx * 0.72 * cell.speed) / 16;
                const tip = x + len / 2,
                    tail = x - len / 2,
                    head = len * 0.3;
                for (const [a, b, h, k] of [
                    [tail, z, tip, z],
                    [tip - head, z - Math.abs(head) * 0.48, tip, z],
                    [tip - head, z + Math.abs(head) * 0.48, tip, z],
                ]) {
                    arrows.positions.setXYZ(count++, a, y, b);
                    arrows.positions.setXYZ(count++, h, y, k);
                }
            }
        arrows.finish(count / 2);
    }
    return {
        group,
        update,
        dispose() {
            group.removeFromParent();
            arrows.mesh.geometry.dispose();
            arrows.mesh.material.dispose();
        },
    };
}

function surface(lat, lon) {
    const a = lat * rad,
        b = lon * rad;
    return new THREE.Vector3(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b));
}

function localRotation([lat, lon]) {
    const up = surface(lat, lon);
    const east = new THREE.Vector3(-Math.sin(lon * rad), 0, -Math.cos(lon * rad));
    return new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(east, up.clone().cross(east), up),
    );
}

function countryPiece(region, tint, earthMap) {
    const lon0 = region.anchor[1];
    const rings = region.rings
        .filter((r) => r.length > 2)
        .map((ring) => ring.map(([lon, lat]) => [lon0 + wrap(lon - lon0 + 180, 360) - 180, lat]));
    let west = Infinity,
        east = -Infinity,
        north = -Infinity,
        south = Infinity;
    const edges = [];
    for (const ring of rings) {
        let prior = surface(ring.at(-1)[1], ring.at(-1)[0]);
        for (const [lon, lat] of ring) {
            west = Math.min(west, lon);
            east = Math.max(east, lon);
            south = Math.min(south, lat);
            north = Math.max(north, lat);
            const next = surface(lat, lon);
            edges.push(prior.x, prior.y, prior.z, next.x, next.y, next.z);
            prior = next;
        }
    }
    const useSourceMask =
        region.mask &&
        Number.isFinite(region.west) &&
        Number.isFinite(region.north) &&
        region.span > 0 &&
        region.tall > 0;
    const width = useSourceMask ? region.span : Math.max(0.0001, east - west);
    const height = useSourceMask ? region.tall : Math.max(0.0001, north - south);
    if (useSourceMask) {
        west = region.west;
        north = region.north;
    }
    const mask = useSourceMask
        ? new THREE.CanvasTexture(region.mask)
        : canvasTexture(1024, 1024, (ctx, w, h) => {
              ctx.fillStyle = 'black';
              ctx.fillRect(0, 0, w, h);
              ctx.beginPath();
              for (const ring of rings) {
                  ring.forEach(([lon, lat], i) => {
                      const x = ((lon - west) / width) * w,
                          y = ((north - lat) / height) * h;
                      if (i) ctx.lineTo(x, y);
                      else ctx.moveTo(x, y);
                  });
                  ctx.closePath();
              }
              ctx.fillStyle = 'white';
              ctx.fill('evenodd');
          });
    mask.colorSpace = THREE.NoColorSpace;
    mask.channel = 1;
    const sx = Math.max(2, Math.ceil(width / 1.8)),
        sy = Math.max(2, Math.ceil(height / 1.8));
    const patch = new THREE.PlaneGeometry(1, 1, sx, sy);
    const pos = patch.getAttribute('position'),
        uv = patch.getAttribute('uv');
    patch.setAttribute('uv1', uv.clone());
    for (let j = 0; j <= sy; j++)
        for (let i = 0; i <= sx; i++) {
            const lat = north - (height * j) / sy,
                lon = west + (width * i) / sx;
            const p = surface(lat, lon);
            const k = j * (sx + 1) + i;
            pos.setXYZ(k, p.x, p.y, p.z);
            uv.setXY(k, (lon + 180) / 360, (lat + 90) / 180);
        }
    patch.computeBoundingSphere();
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(edges, 3));
    const group = new THREE.Group();
    const material = new THREE.MeshBasicMaterial({
        map: earthMap,
        color: 0xffffff,
        alphaMap: mask,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
    });
    const land = new THREE.Mesh(patch, material);
    land.scale.setScalar(1.004);
    const shore = new THREE.LineSegments(lineGeometry, new THREE.LineBasicMaterial({ color: tint }));
    shore.scale.setScalar(1.009);
    group.add(land, shore);
    const water = new THREE.Mesh(
        patch,
        new THREE.MeshBasicMaterial({
            color: 0x164469,
            alphaMap: mask,
            alphaTest: 0.42,
            side: THREE.DoubleSide,
        }),
    );
    water.scale.setScalar(1.002);
    return { group, water, mask, anchor: surface(...region.anchor), frame: localRotation(region.anchor) };
}

function trip(from, to) {
    const normal = from.anchor.clone().cross(to.anchor);
    const angle = from.anchor.angleTo(to.anchor);
    if (normal.lengthSq() < 1e-10) {
        normal
            .copy(from.anchor)
            .cross(Math.abs(from.anchor.y) < 0.85 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0));
    }
    normal.normalize();
    const transport = new THREE.Quaternion().setFromAxisAngle(normal, angle);
    const twist = to.frame.clone().multiply(from.frame.clone().invert()).multiply(transport.clone().invert());
    const roll = 2 * Math.atan2(new THREE.Vector3(twist.x, twist.y, twist.z).dot(to.anchor), twist.w);
    return { normal, angle, roll: wrap(roll + Math.PI, TAU) - Math.PI };
}

function movePiece(piece, route, t, lift) {
    const rotation = new THREE.Quaternion().setFromAxisAngle(route.normal, route.angle * t);
    const center = piece.anchor.clone().applyQuaternion(rotation);
    const tilt = new THREE.Quaternion().setFromAxisAngle(center, route.roll * t);
    piece.group.quaternion.copy(tilt.multiply(rotation));
    // Give the two flights separate lanes when their great-circle routes cross.
    piece.group.position
        .copy(center)
        .multiplyScalar(lift * 0.24)
        .addScaledVector(route.normal, lift * 0.1);
    return center;
}

export function createSwapFlight(renderer) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x08171e);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 65);
    const earthMap = new THREE.TextureLoader().load(new URL('./earth.jpg', import.meta.url).href);
    earthMap.colorSpace = THREE.SRGBColorSpace;
    earthMap.wrapS = THREE.RepeatWrapping;
    earthMap.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    const globe = new THREE.Mesh(
        new THREE.SphereGeometry(1, 144, 96),
        new THREE.MeshBasicMaterial({ map: earthMap, color: 0xdfebee }),
    );
    scene.add(globe);
    const glow = new THREE.Mesh(
        new THREE.SphereGeometry(1.022, 72, 48),
        new THREE.ShaderMaterial({
            side: THREE.BackSide,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader:
                'varying vec3 n; varying vec3 eye; void main(){vec4 p=modelViewMatrix*vec4(position,1.); n=normalMatrix*normal; eye=-p.xyz;gl_Position=projectionMatrix*p;}',
            fragmentShader:
                'varying vec3 n; varying vec3 eye;void main(){float k=pow(clamp(1.+dot(normalize(n),normalize(eye)),0.,1.),4.);gl_FragColor=vec4(.21,.67,1.,k*.68);}',
        }),
    );
    scene.add(glow);
    const stars = [],
        random = randomSequence(104);
    for (let i = 0; i < 470; i++) {
        const y = random() * 2 - 1,
            a = random() * TAU,
            c = Math.sqrt(1 - y * y) * 23;
        stars.push(c * Math.cos(a), 23 * y, c * Math.sin(a));
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
    scene.add(new THREE.Points(starGeometry, new THREE.PointsMaterial({ size: 0.033, color: 0x91aeb2 })));
    let pieces = [],
        routes = [],
        back = false;
    function clearPieces() {
        for (const { group, water, mask } of pieces) {
            group.removeFromParent();
            water.removeFromParent();
            for (const child of group.children) {
                child.geometry.dispose();
                child.material.dispose();
            }
            water.material.dispose();
            mask.dispose();
        }
        pieces = [];
    }
    return {
        start(a, b, reverse = false) {
            clearPieces();
            pieces = [countryPiece(a, 0xe5c890, earthMap), countryPiece(b, 0xffae75, earthMap)];
            routes = [trip(pieces[0], pieces[1]), trip(pieces[1], pieces[0])];
            for (const p of pieces) scene.add(p.water, p.group);
            back = reverse;
        },
        draw(progress, aspect) {
            if (!pieces.length) return;
            const p = clamp((progress - 0.065) / 0.87, 0, 1);
            const smooth = p * p * (3 - 2 * p),
                t = back ? 1 - smooth : smooth;
            const lift = Math.sin(Math.PI * t);
            const focus = movePiece(pieces[0], routes[0], t, lift);
            movePiece(pieces[1], routes[1], t, lift);
            // Look slightly across the route so the pieces lift above the limb in perspective.
            focus.addScaledVector(routes[0].normal, 0.19).normalize();
            camera.aspect = aspect;
            camera.position.copy(focus).multiplyScalar((3.32 + 0.33 * lift) / Math.min(1, aspect));
            camera.up.copy(new THREE.Vector3(0, 1, 0));
            if (Math.abs(focus.y) > 0.985) camera.up.addScaledVector(routes[0].normal, 0.38);
            camera.lookAt(0, 0, 0);
            camera.updateProjectionMatrix();
            renderer.render(scene, camera);
        },
        dispose() {
            clearPieces();
            for (const item of scene.children) {
                item.geometry.dispose();
                item.material.dispose();
            }
            earthMap.dispose();
        },
    };
}
