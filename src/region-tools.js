const ink = $('scenario-globe');
function setupSurface(canvas) {
    const w = canvas.clientWidth,
        h = canvas.clientHeight,
        r = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
        canvas.width = Math.round(w * r);
        canvas.height = Math.round(h * r);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
}
// Clip an arbitrary geographic selection to the same Natural Earth shoreline tiles as the atlas.
function selectedLand(points) {
    const xs = points.map((p) => p[1]),
        ys = points.map((p) => p[0]);
    const west = Math.min(...xs),
        north = Math.max(...ys),
        span = Math.max(...xs) - west,
        tall = north - Math.min(...ys);
    if (span < 0.2 || tall < 0.2 || span >= 180)
        throw Error('Choose a region at least 0.2° wide and under 180° across.');
    const mask = document.createElement('canvas');
    const texW = (mask.width = Math.max(64, Math.round(1280 * Math.min(1, span / tall))));
    const texH = (mask.height = Math.max(64, Math.round(1280 * Math.min(1, tall / span))));
    const ctx = mask.getContext('2d', { willReadFrequently: true }),
        clip = new Path2D();
    const line = (path, i, x, y) =>
        path[i ? 'lineTo' : 'moveTo'](((x - west) / span) * texW, ((north - y) / tall) * texH);
    points.forEach(([y, x], i) => line(clip, i, x, y));
    clip.closePath();
    ctx.clip(clip, 'evenodd');
    const shore = new Path2D();
    for (let x = Math.floor(west / 10) * 10; x < west + span; x += 10) {
        const column = wrap(x);
        for (let y = Math.floor((north - tall) / 10) * 10; y < north; y += 10) {
            for (const ring of shorelines.tiles[column + ',' + y] || []) {
                let a = 0,
                    b = 0;
                for (let i = 0; i < ring.length; i += 2) {
                    a += ring[i];
                    b += ring[i + 1];
                    line(shore, i, a / 1000 + x - column, b / 1000);
                }
                shore.closePath();
            }
        }
    }
    ctx.fillStyle = 'white';
    ctx.fill(shore, 'evenodd');
    const region = studioBridge.region({ mask, texW, texH }, { west, north, span, tall }, [
        north - tall / 2,
        wrap(west + span / 2),
    ]);
    if (!region.rings.length)
        throw Error('This selection contains no mapped land. Choose a coastline or inland area.');
    return region;
}
const regionTools = (() => {
    let stage = null,
        points = [],
        hover = null,
        region = null,
        rings = [],
        at = null,
        footprint = null,
        originalPath = null;
    const ctx = ink.getContext('2d');
    function cancel() {
        stage = null;
        points = [];
        hover = region = at = footprint = originalPath = null;
        rings = [];
        $('move-pick').hidden = true;
        document.body.classList.remove('move-picking');
        canvas.classList.remove('picking');
        dirty = true;
    }
    function begin(kind) {
        cancel();
        workbench.activate('select', false);
        setRotate(false);
        stage = kind;
        $('move-tip').textContent =
            kind === 'box' ? 'Pick two opposite corners.' : 'Trace land · Double-click to finish.';
        $('move-position').textContent = '';
        $('move-pick').hidden = false;
        $('place-selection').hidden = $('sculpt-selection').hidden = true;
        $('trace-finish').hidden = $('trace-undo').hidden = kind !== 'trace';
        $('trace-finish').disabled = $('trace-undo').disabled = true;
        $('move-pick').querySelector('details').open = false;
        document.body.classList.add('move-picking');
        canvas.classList.add('picking');
        canvas.focus();
    }
    function finish(corners) {
        try {
            region = selectedLand(corners);
        } catch (error) {
            $('move-tip').textContent = error.message;
            if (stage === 'box') points = [];
            dirty = true;
            return;
        }
        const axes = basis(...region.anchor);
        rings = region.rings.map((ring) => {
            let x = 0,
                y = 0;
            const vertices = [];
            for (let i = 0; i < ring.length; i += 2) {
                x += ring[i];
                y += ring[i + 1];
                const n = basis(y / region.precision, x / region.precision).n;
                vertices.push([dot(n, axes.right), dot(n, axes.up), dot(n, axes.n)]);
            }
            return vertices;
        });
        stage = 'destination';
        hover = null;
        at = null;
        footprint = originalPath = null;
        $('trace-finish').hidden = $('trace-undo').hidden = true;
        $('sculpt-selection').hidden = false;
        $('move-tip').textContent = 'Sculpt in place or choose a destination.';
        $('move-position').textContent = coordinates(...region.anchor);
        fly(...region.anchor, clamp(Math.max(region.span, region.tall) / 28, 0.035, 1.6));
        dirty = true;
    }
    function box(a, b) {
        return [a, [a[0], b[1]], b, [b[0], a[1]]];
    }
    function add(p) {
        if (!stage) return false;
        if (stage === 'destination') {
            at = p;
            $('move-position').textContent = coordinates(...at);
            $('place-selection').hidden = false;
            $('move-tip').textContent = 'Valid destination · Dashed outline marks the source.';
        } else {
            const last = points.at(-1);
            const q = [p[0], last ? last[1] + wrap(p[1] - last[1]) : p[1]];
            if (stage === 'box' && last) finish(box(last, q));
            else if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.0001) {
                points.push(q);
                $('move-position').textContent = coordinates(...p);
                if (stage === 'box') $('move-tip').textContent = 'Pick the opposite corner.';
                else {
                    $('trace-undo').disabled = false;
                    $('trace-finish').disabled = points.length < 3;
                }
            }
        }
        dirty = true;
        return true;
    }
    function pathFor(v, loops) {
        const path = new Path2D();
        for (const loop of loops) {
            let pen = false,
                all = true;
            for (let i = 0; i <= loop.length; i++) {
                const n = loop[i % loop.length];
                if (!n) continue;
                const z = dot(n, v.n);
                if (z * v.d <= 1) {
                    pen = false;
                    all = false;
                    continue;
                }
                const k = v.f / (v.d - z),
                    x = v.cx + dot(n, v.right) * k,
                    y = v.cy - dot(n, v.up) * k;
                if (pen) path.lineTo(x, y);
                else path.moveTo(x, y);
                pen = true;
            }
            if (all) path.closePath();
        }
        return path;
    }
    function drawPath(path, dashed = false) {
        ctx.save();
        ctx.setLineDash(dashed ? [6, 4] : []);
        ctx.strokeStyle = dashed ? '#f1e8d8' : '#edcc87';
        ctx.lineWidth = 2;
        if (!dashed) {
            ctx.fillStyle = '#d3ad662c';
            ctx.fill(path, 'evenodd');
        }
        ctx.stroke(path);
        ctx.restore();
    }
    function paint(v) {
        if (!stage) return false;
        setupSurface(ink);
        if (region) {
            const movedPath = (anchor) => {
                const axes = basis(...anchor);
                return pathFor(
                    v,
                    rings.map((ring) =>
                        ring.map(([x, y, z]) =>
                            axes.n.map((n, i) => n * z + axes.right[i] * x + axes.up[i] * y),
                        ),
                    ),
                );
            };
            originalPath = movedPath(region.anchor);
            if (at) drawPath(originalPath, true);
            footprint = at ? movedPath(at) : originalPath;
            drawPath(footprint);
        } else if (points.length) {
            const end = hover
                ? [hover[0], points.at(-1)[1] + wrap(hover[1] - points.at(-1)[1])]
                : points.at(-1);
            const outline = stage === 'box' ? box(points[0], end) : [...points, end];
            footprint = pathFor(v, [outline.map((p) => basis(...p).n)]);
            drawPath(footprint, true);
        }
        return true;
    }
    function onPath(x, y, edge = false) {
        if (!edge && !footprint) return false;
        ctx.save();
        ctx.resetTransform();
        ctx.lineWidth = 12;
        // Only committed edges can cancel a trace. The rubber-band preview
        // always ends at the pointer and must not intercept double-click to finish.
        const yes = edge
            ? points.length > 1 &&
              ctx.isPointInStroke(pathFor(view(), [points.map((p) => basis(...p).n)]), x, y)
            : ctx.isPointInPath(footprint, x, y, 'evenodd');
        ctx.restore();
        return yes;
    }
    function grab(x, y) {
        if (stage !== 'destination' || !onPath(x, y)) return false;
        const n = hit(view(), x, y);
        if (!n) return false;
        const [a, b] = angles(n),
            anchor = at || region.anchor;
        return [anchor[0] - a, wrap(anchor[1] - b)];
    }
    function edit(move) {
        if (!region || (move && !at)) return;
        const selection = { region, at: move ? at : region.anchor },
            id = JSON.stringify([region.rings, selection.at]);
        cancel();
        studioBridge.show(selection, id);
    }
    $('atlas-trace').onclick = () => begin('trace');
    $('atlas-box').onclick = () => begin('box');
    $('place-selection').onclick = () => edit(true);
    $('sculpt-selection').onclick = () => edit(false);
    $('trace-finish').onclick = () => {
        if (points.length >= 3) finish(points);
    };
    $('trace-undo').onclick = () => {
        points.pop();
        $('trace-finish').disabled = points.length < 3;
        $('trace-undo').disabled = !points.length;
        dirty = true;
    };
    $('move-cancel').onclick = cancel;
    $('move-coordinates').onsubmit = (e) => {
        e.preventDefault();
        const f = e.currentTarget.elements;
        add([+f.latitude.value, +f.longitude.value]);
        e.currentTarget.reset();
    };
    canvas.addEventListener('pointermove', (e) => {
        if (stage && !region && !pointers.size) {
            const n = hit(view(), e.clientX, e.clientY);
            hover = n ? angles(n) : null;
            dirty = true;
        }
    });
    $('atlas-tools').onclick = () => {
        const show = $('atlas-tools-panel').hidden;
        $('atlas-tools-panel').hidden = !show;
        $('atlas-tools').setAttribute('aria-expanded', show);
        document.body.classList.toggle('atlas-menu', show);
    };
    return {
        cancel,
        paint,
        grab,
        pickPoint: add,
        pickContext: (x, y) =>
            stage === 'destination' && onPath(x, y)
                ? 'piece'
                : stage === 'trace' && onPath(x, y, true)
                  ? 'edge'
                  : stage,
        doublePick: (context) => {
            if (context === 'piece' || context === 'edge') cancel();
            else if (context === 'trace' && points.length >= 3) finish(points);
        },
    };
})();
