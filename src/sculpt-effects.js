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

function cloudStamp() {
    const random = randomSequence(72);
    return canvasTexture(192, 96, (ctx) => {
        for (let i = 0; i < 34; i++) {
            const x = 29 + random() * 134;
            const y = 45 + 10 * Math.cos(x * 0.07) + random() * 12;
            const r = 12 + random() * 15;
            const gradient = ctx.createRadialGradient(x, y - 3, 0, x, y, r);
            gradient.addColorStop(0, 'rgba(255,255,255,.56)');
            gradient.addColorStop(0.48, 'rgba(232,245,251,.32)');
            gradient.addColorStop(1, 'rgba(209,229,242,0)');
            ctx.fillStyle = gradient;
            ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
        }
    });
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
    const random = randomSequence(83);
    const cloudMap = cloudStamp();
    const clouds = Array.from({ length: 21 }, () => {
        const cloud = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: cloudMap,
                transparent: true,
                depthWrite: false,
                fog: true,
            }),
        );
        group.add(cloud);
        return {
            cloud,
            x: random(),
            z: random(),
            speed: 0.016 + random() * 0.011,
            size: 0.7 + random() * 0.9,
        };
    });
    const drizzle = particles(
        380,
        true,
        new THREE.LineBasicMaterial({
            color: 0x94dcff,
            transparent: true,
            opacity: 0.79,
            depthWrite: false,
        }),
    );
    const snowMap = canvasTexture(24, 24, (ctx) => {
        const glow = ctx.createRadialGradient(12, 12, 1, 12, 12, 11);
        glow.addColorStop(0, '#fff');
        glow.addColorStop(0.53, '#fff');
        glow.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, 24, 24);
    });
    const snow = particles(
        380,
        false,
        new THREE.PointsMaterial({
            color: 0xf8fdff,
            map: snowMap,
            size: 0.115,
            transparent: true,
            depthWrite: false,
        }),
    );
    const breeze = particles(
        47 * 3,
        true,
        new THREE.LineBasicMaterial({
            color: 0xa0f2df,
            transparent: true,
            opacity: 0.51,
            depthWrite: false,
        }),
    );
    group.add(drizzle.mesh, snow.mesh, breeze.mesh);
    const drops = Array.from({ length: 380 }, () => ({
        x: random(),
        z: random(),
        phase: random(),
        threshold: random(),
        speed: 0.8 + random() * 0.4,
    }));
    function update(time, field) {
        group.visible = Boolean(field);
        if (!field) return;
        const { width, depth, wind, sample } = field;
        let rainCount = 0,
            snowCount = 0,
            lineCount = 0;
        for (const [i, d] of drops.entries()) {
            const x = (wrap(d.x + wind * time * 0.017, 1) - 0.5) * width;
            const z = (d.z - 0.5) * depth;
            const cell = sample(x, z);
            if (i < 47) {
                const y = (cell?.y ?? 0) + 0.34 + d.phase * 0.65;
                const length = Math.min(width * 0.08, 0.52) * wind * clamp((cell?.speed ?? 5) / 5, 0.4, 1.8);
                const sx = x - length;
                const dz = 0.035 * Math.sin(time * 1.6 + d.z * 30);
                const pos = breeze.positions;
                pos.setXYZ(2 * lineCount, sx, y, z + dz);
                pos.setXYZ(2 * lineCount + 1, x, y + 0.035, z);
                pos.setXYZ(2 * lineCount + 2, x, y + 0.035, z);
                pos.setXYZ(2 * lineCount + 3, x - length * 0.24, y + 0.065, z - 0.045);
                pos.setXYZ(2 * lineCount + 4, x, y + 0.035, z);
                pos.setXYZ(2 * lineCount + 5, x - length * 0.24, y + 0.04, z + 0.055);
                lineCount += 3;
            }
            if (!cell || d.threshold > Math.sqrt(clamp(cell.rain, 0, 1))) continue;
            if (cell.snowFraction === undefined ? cell.temp <= 1 : d.phase < cell.snowFraction) {
                const fall = wrap(d.phase - time * 0.57 * d.speed, 1);
                snow.positions.setXYZ(
                    snowCount++,
                    x + 0.06 * Math.sin(time * 2 + d.phase * 30),
                    cell.y + 0.06 + fall * 0.95,
                    z,
                );
            } else {
                const fall = wrap(d.phase - time * 2.1 * d.speed, 1);
                const y = cell.y + 0.06 + fall * 1.03;
                drizzle.positions.setXYZ(2 * rainCount, x, y, z);
                drizzle.positions.setXYZ(2 * rainCount + 1, x - 0.045 * wind, y + 0.14, z);
                rainCount++;
            }
        }
        drizzle.finish(rainCount);
        snow.finish(snowCount);
        breeze.finish(lineCount);
        for (const c of clouds) {
            const x = (wrap(c.x + time * c.speed * wind, 1) - 0.5) * width;
            const z = (c.z - 0.5) * depth;
            const cell = sample(x, z);
            const moisture = clamp(cell?.rain ?? 0.09, 0, 1);
            const size = Math.min(1.9, width * 0.3) * c.size * (0.6 + 0.52 * Math.sqrt(moisture));
            c.cloud.scale.set(size, size * 0.5, 1);
            c.cloud.position.set(x, (cell?.y ?? 0) + 1.22 + c.z * 0.35, z);
            c.cloud.material.opacity = 0.1 + 0.49 * Math.sqrt(moisture);
            c.cloud.material.color.setHSL(0.565, 0.09, 1 - 0.22 * moisture);
        }
    }
    return {
        update,
        group,
        dispose() {
            group.removeFromParent();
            for (const child of group.children) {
                if (child.isLineSegments || child.isPoints) child.geometry.dispose();
                child.material.dispose();
            }
            cloudMap.dispose();
            snowMap.dispose();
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
            pieces = [countryPiece(a, 0xe7fa9a, earthMap), countryPiece(b, 0xffae75, earthMap)];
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
