// Globe input ownership, persistent session pins and paired point comparisons.
const workbench = (() => {
    const names = {
        navigate: 'Navigate',
        select: 'Select / exchange',
        terraform: 'Terraform',
        pin: 'Place pin',
    };
    const tips = {
        navigate: 'Hover to inspect · Drag to orbit · Scroll to zoom',
        select: 'Choose a country, trace land or draw a box.',
        terraform: 'Choose terrain to sculpt in the studio.',
        pin: 'Click the surface to place a pin.',
    };
    const icons = {
        navigate: 'M12 2v20M2 12h20m-13-7 3-3 3 3M5 9l-3 3 3 3m14-6 3 3-3 3m-10 4 3 3 3-3',
        select: 'M3 7h16m-4-4 4 4-4 4M21 17H5m4-4-4 4 4 4',
        terraform: 'm2 19 7-13 5 9 3-5 5 9ZM7 10l2 2 2-2',
        pin: 'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    };
    let tool = 'navigate',
        selected = null,
        nextId = 0,
        revision = 0;
    const pins = [],
        boundaries = new Map();
    for (const [id, name] of Object.entries(names)) {
        const b = document.createElement('button');
        b.dataset.tool = id;
        b.innerHTML =
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
            icons[id] +
            '"/></svg><span>' +
            name +
            '</span>';
        b.onclick = () => activate(id);
        $('tool-modes').append(b);
    }
    // Group the existing map layers and utilities into one scrollable workbench.
    const sidebar = document.querySelector('main>aside');
    $('bench-body').append($('atlas-tools'), $('atlas-tools-panel'), sidebar);
    const closeAtlas = () => {
        if (document.body.classList.contains('atlas-menu')) $('atlas-tools').click();
    };
    function activate(id, cancel = true) {
        if (cancel && document.body.classList.contains('move-picking')) regionTools.cancel();
        closeAtlas();
        tool = id;
        document.body.dataset.tool = id;
        for (const b of $('tool-modes').children) b.setAttribute('aria-pressed', b.dataset.tool === id);
        $('tool-hint').textContent = tips[id];
        $('tool-options').hidden = id !== 'select' && id !== 'terraform';
        $('pin-options').hidden = id !== 'pin';
        $('sculpt-home').textContent = id === 'select' ? 'Preview country exchange' : 'Open terrain studio';
        $('studio-region').previousElementSibling.textContent =
            id === 'select' ? 'Source country' : 'Edit existing land';
        dirty = true;
    }
    $('sculpt-home').onclick = () => {
        const code = $('studio-region').value;
        if (tool === 'select')
            studioBridge.show({ code, second: code === 'USA' ? 'IND' : 'USA' }, 'exchange-' + code);
        else studioBridge.show({ code }, code);
    };
    $('collapse-tools').onclick = () => {
        const collapsed = !$('bench-body').hidden;
        $('bench-body').hidden = collapsed;
        $('collapse-tools').textContent = collapsed ? '+' : '−';
        $('collapse-tools').setAttribute('aria-expanded', !collapsed);
        $('collapse-tools').setAttribute('aria-label', collapsed ? 'Expand workbench' : 'Collapse workbench');
        dirty = true;
    };
    $('fold-result').onclick = () => {
        document.body.classList.add('folded-result');
        $('show-result').hidden = false;
        dirty = true;
    };
    $('show-result').onclick = () => {
        dismiss();
        document.body.classList.remove('folded-result');
        $('show-result').hidden = true;
        dirty = true;
    };
    function selectCountry([a, b]) {
        for (const [code, r] of Object.entries(countries)) {
            const x = r.west + ((((b - r.west) % 360) + 360) % 360);
            if (x > r.west + r.span || a > r.north || a < r.north - r.tall) continue;
            if (!boundaries.has(code)) {
                const path = new Path2D(),
                    p = r.precision || 10000;
                for (const ring of r.rings) {
                    let lon = 0,
                        lat = 0;
                    for (let k = 0; k < ring.length; k += 2) {
                        lon += ring[k];
                        lat += ring[k + 1];
                        if (k) path.lineTo(lon / p, lat / p);
                        else path.moveTo(lon / p, lat / p);
                    }
                    path.closePath();
                }
                boundaries.set(code, path);
            }
            if (test.isPointInPath(boundaries.get(code), x, a, 'evenodd')) {
                $('studio-region').value = code;
                $('studio-region').onchange();
                $('tool-hint').textContent = 'Source · ' + r.name;
                return;
            }
        }
        $('tool-hint').textContent = 'No selectable country here';
    }
    const test = document.createElement('canvas').getContext('2d');
    const { transport, source } = surfaceProbe;
    function sample(point, state, after) {
        for (const item of [...(state?.items || [])].reverse()) {
            const f = item.field,
                r = f.region,
                p = after ? transport(point, item.at, r.anchor) : point;
            const u = ((((p[1] - r.west) % 360) + 360) % 360) / r.span,
                v = (r.north - p[0]) / r.tall;
            if (u > 1 || v < 0 || v > 1 || !f.inside(u, v)) continue;
            const i = Math.round(v * f.rows) * (f.cols + 1) + Math.round(u * f.cols);
            if (f.land[i]) return { item, i };
        }
        return null;
    }
    function attachInfo(p, state) {
        const item = state?.items.find((d) => d.field === p.field);
        return item ? { item, i: p.i } : null;
    }
    function place(x, y, pos) {
        let hit;
        if ($('pin-kind').value === 'land') {
            hit = studioBridge.attachedHit(x, y);
            if (!hit) {
                $('tool-hint').textContent = 'Choose land in an applied terrain scenario.';
                return;
            }
        }
        const p = { id: ++nextId, pos, field: hit?.item.field, i: hit?.i };
        if (hit) p.pos = source(p.field, p.i);
        const button = document.createElement('button');
        p.marker = button;
        button.className = 'map-pin';
        button.textContent = p.id;
        button.setAttribute('aria-label', 'Inspect pin ' + p.id);
        button.onclick = () => open(p);
        $('earth').after(button);
        pins.push(p);
        open(p);
    }
    function shelf() {
        $('pin-shelf').replaceChildren();
        for (const p of pins) {
            const b = element('button', 'Pin ' + p.id);
            b.setAttribute('aria-pressed', selected === p);
            b.onclick = () => open(p);
            $('pin-shelf').append(b);
            p.marker.setAttribute('aria-pressed', selected === p);
        }
    }
    function open(p) {
        selected = p;
        closeAtlas();
        $('pin-inspector').hidden = false;
        document.body.classList.add('inspect-pin');
        shelf();
        refresh();
        dirty = true;
    }
    function dismiss() {
        revision++;
        selected = null;
        $('pin-inspector').hidden = true;
        document.body.classList.remove('inspect-pin');
        shelf();
        dirty = true;
    }
    $('pin-close').onclick = dismiss;
    $('remove-location').onclick = () => {
        if (!selected) return;
        selected.marker.remove();
        pins.splice(pins.indexOf(selected), 1);
        dismiss();
    };
    const fallbackElevation = async (point) => {
        if (!heights) {
            if (!heightLoad)
                heightLoad = imageAt(assets.heights || './src/heights.png')
                    .then((im) => (heights = pixels(im)))
                    .finally(() => (heightLoad = null));
            await heightLoad;
        }
        const i = indexAt(...point, 3600, 1800) * 4;
        return heights[i] * 256 + heights[i + 1] - 12000;
    };
    let useDMS = false;
    const monthSelect = $('pin-month');
    for (let month = 0; month < 12; month++) {
        const label = new Date(2000, month, 1).toLocaleString('en', { month: 'long' });
        monthSelect.add(new Option(label, month));
    }
    monthSelect.value = new Date().getMonth();
    monthSelect.onchange = () => {
        probeDirty = true;
        if (studioBridge.applied()) studioBridge.setMonth(+monthSelect.value);
        else refresh();
    };
    let cursor,
        probeDirty = false,
        probeVersion = 0,
        lastProbe = -Infinity;
    const probeBox = $('surface-probe');
    function hideProbe(event) {
        if (event?.type === 'pointerleave' && probeBox.contains(event.relatedTarget)) {
            cursor = null;
            probeDirty = false;
            return;
        }
        cursor = null;
        probeVersion++;
        surfaceProbe.hide();
    }
    canvas.addEventListener('pointermove', (event) => {
        if (event.buttons || event.pointerType === 'touch') return hideProbe();
        cursor = [event.clientX, event.clientY];
        probeDirty = true;
    });
    for (const event of ['pointerleave', 'pointerdown', 'pointercancel'])
        canvas.addEventListener(event, hideProbe);
    probeBox.addEventListener('pointerleave', (e) => {
        if (!probeBox.classList.contains('probe-dragging') && e.relatedTarget !== canvas) hideProbe();
    });
    window.addEventListener('blur', hideProbe);
    function probe(now) {
        if (!cursor || !probeDirty || now - lastProbe < 80) return;
        probeDirty = false;
        lastProbe = now;
        const token = ++probeVersion,
            [x, y] = cursor;
        if (document.elementFromPoint(x, y) !== canvas) return hideProbe();
        const state = mode === 'infrared' ? null : studioBridge.current();
        const picked = state && studioBridge.attachedHit(x, y);
        const month = state?.month ?? +monthSelect.value;
        const period = monthSelect.options[month].text.slice(0, 3);
        if (picked) {
            const { item, i } = picked;
            surfaceProbe.terrain(item.field, i, item.at, item.base, item.modified, period + ' · simulated');
            return;
        }
        const ray = hit(view(), x, y);
        if (!ray) return surfaceProbe.hide();
        const point = angles(ray);
        if (studioBridge.pending() && mode !== 'infrared') {
            surfaceProbe.show('Updating scenario…', point, null, [null], [null]);
            return;
        }
        if (state && state.mode !== 'before') {
            const old = sample(point, state, false);
            if (old && !sample(point, state, true)) {
                surfaceProbe.show(
                    'Vacated land · now water · ' + period,
                    point,
                    point,
                    [old.item.field.original.height[old.i], null],
                    [old.item.base.temp[old.i], null],
                    true,
                );
                return;
            }
        }
        const nearby=state?.nearby(point);
        if(nearby){
            surfaceProbe.show(period+' · nearby · simulated',point,point,nearby.map(m=>m.height),nearby.map(m=>m.temp),false,nearby);
            return;
        }
        const label = period + ' · 1991–2020 regional average';
        surfaceProbe.show(label, point, null, [null], [null]);
        Promise.allSettled([fallbackElevation(point), pinWeather.sample(point, month)]).then(
            ([height, weather]) => {
                if (token === probeVersion)
                    surfaceProbe.show(label, point, null, [height.value], [weather.value?.temperature]);
            },
        );
    }
    function pinCoordinates(point) {
        if (!useDMS) return coordinates(...point);
        return point
            .map((value, i) => {
                const seconds = Math.round(Math.abs(value) * 3600);
                const degrees = Math.floor(seconds / 3600),
                    minutes = Math.floor((seconds % 3600) / 60);
                const hemisphere = i ? (value < 0 ? 'W' : 'E') : value < 0 ? 'S' : 'N';
                return degrees + '° ' + minutes + '′ ' + (seconds % 60) + '″ ' + hemisphere;
            })
            .join(' · ');
    }
    $('coord-format').onclick = () => {
        useDMS = !useDMS;
        $('coord-format').setAttribute('aria-pressed', useDMS);
        $('coord-format').setAttribute(
            'aria-label',
            useDMS ? 'Use decimal degrees' : 'Use degrees, minutes and seconds',
        );
        refresh();
    };
    function refresh() {
        probeDirty = true;
        if (!selected) return;
        const token = ++revision,
            p = selected,
            state = studioBridge.current(),
            attached = attachInfo(p, state);
        const pending = studioBridge.pending();
        if (state) monthSelect.value = state.month;
        const original = p.pos,
            current = attached
                ? transport(original, attached.item.field.region.anchor, attached.item.at)
                : original;
        $('pin-title').textContent = 'Pin ' + p.id + ' · ' + (p.field ? p.field.region.name : 'Geographic');
        const moved = attached && attached.item.at.some((v, i) => v !== p.field.region.anchor[i]);
        $('pin-location').textContent =
            (p.field ? 'Terrain anchor · ' : '') +
            (moved ? 'Current · ' : '') +
            pinCoordinates(current) +
            (moved ? '\nOriginal · ' + pinCoordinates(original) : '');
        $('pin-period').textContent = pending
            ? 'Updating climate…'
            : state
              ? (state.mode === 'before' ? 'Before' : state.mode === 'delta' ? 'Change' : 'After') +
                ' · ' +
                state.months.options[state.month].text +
                ' · ' +
                String(Math.floor(state.hour)).padStart(2, '0') +
                ':' +
                (state.hour % 1 ? '30' : '00') +
                ' · simulated estimates'
              : 'Reference geography';
        $('pin-values').replaceChildren();
        $('pin-summary').textContent = '';
        const sides = [false, true].map((after) => (p.field ? attached : sample(original, state, after)));
        const reference = !pending && !p.field && !sides.some(Boolean);
        $('pin-columns').hidden = reference;
        function add(...values) {
            const row = document.createElement('tr');
            for (const [i, v] of values.entries()) row.append(element(i ? 'td' : 'th', v ?? '—'));
            $('pin-values').append(row);
            return row;
        }
        const mapped = (point, name) => {
            const g = grids[name];
            return g?.classes[g.data[indexAt(...point, g.width, g.height)]]?.[0];
        };
        const nearby = reference && state?.nearby(original);
        if (nearby) {
            $('pin-columns').hidden=false;
            for(const [key,label] of Object.entries({height:'Elevation · m',mean:'Month mean · °C',temp:'Air · °C',amplitude:'Daily range · °C',rain:'Rain · mm',snow:'Snow water · mm',flow:'Wind · m/s'})){
                const [a,b]=nearby.map(m=>m[key]);
                add(label,a.toFixed(1),b.toFixed(1),(b-a).toFixed(1));
            }
            $('pin-summary').textContent='Nearby terrain effect · 300 km range';
            return;
        }
        if (reference) {
            $('pin-period').textContent = 'Typical month · 1991–2020';
            const air = add('Air temperature', '…'),
                precip = add('Precipitation', '…'),
                wind = add('Wind speed', '…');
            const height = add('Elevation', '—');
            add('Climate', mapped(original, 'climate') || '—');
            add('Moisture', mapped(original, 'aridity') || '—');
            const credit = element('a', 'NOAA PSL · NCEP + GPCP');
            credit.href = 'https://github.com/suvsha1029-debug/earth-atlas/blob/main/src/monthly-model.md';
            credit.target = '_blank';
            credit.rel = 'noopener';
            $('pin-summary').append(
                credit,
                ' · Regional averages on a roughly 2° grid. Precipitation includes snow as water.',
            );
            fallbackElevation(original)
                .then((v) => {
                    if (token === revision) height.cells[1].textContent = v + ' m';
                })
                .catch(() => {});
            pinWeather
                .sample(original, +monthSelect.value)
                .then(({ temperature, precipitation, wind: speed }) => {
                    if (token !== revision) return;
                    air.cells[1].textContent = temperature.toFixed(1) + ' °C';
                    precip.cells[1].textContent = Math.round(precipitation) + ' mm/mo';
                    wind.cells[1].textContent = speed.toFixed(1) + ' m/s';
                })
                .catch(() => {
                    if (token !== revision) return;
                    for (const row of [air, precip, wind]) row.cells[1].textContent = '—';
                    const retry = element('button', 'Retry');
                    retry.onclick = refresh;
                    $('pin-summary').replaceChildren('Monthly weather unavailable. ', retry);
                });
            return;
        }
        const vacated = !p.field && sides[0] && !sides[1];
        const both = sides.every(Boolean);
        for (const [key, label, places] of [
            ['height', 'Elevation · m', 0],
            ['temp', 'Air · °C', 1],
            ['mean','Month mean · °C',1], ['amplitude','Daily range · °C',1],
            ['rain', 'Rain · mm/mo', 1],
            ['flow', 'Wind · m/s', 1],
            ['vegetation', 'Growth · /100', 0],
            ['snow', 'Snow · mm/mo', 1],
        ]) {
            const values = sides.map((d, i) => d?.item[i ? 'modified' : 'base'].metrics[key][d.i]);
            const fmt = (v) => (v === undefined ? '—' : (+v.toFixed(places)).toFixed(places));
            const change = both ? values[1] - values[0] : undefined;
            const row = add(
                label,
                ...values.map(fmt),
                change === undefined ? '—' : (change > 0 ? '+' : '') + fmt(change),
            );
            if (key === 'height' && !p.field && !both)
                fallbackElevation(original)
                    .then((v) => {
                        if (token !== revision) return;
                        if (!sides[0]) row.cells[1].textContent = v;
                        if (!sides[1] && !pending) row.cells[2].textContent = vacated ? 'Water' : v;
                        if (!sides[0] && !sides[1] && !pending) row.cells[3].textContent = '0';
                    })
                    .catch(() => {});
        }
        const directions = sides.map((d,k)=>{
            const angle=d?.item[k?'modified':'base'].bearing[d.i];
            return Number.isFinite(angle)?(Math.round(angle)%360)+'°':'—';
        });
        add('Downwind', ...directions, both ? (directions[0] === directions[1] ? 'Same' : 'Turned') : '—');
        const zoneRows = ['climate', 'aridity'].map((k) =>
            add(
                k === 'climate' ? 'Climate' : 'Moisture',
                mapped(original, k) || '—',
                pending || vacated ? '—' : mapped(original, k) || '—',
                '—',
            ),
        );
        $('pin-summary').textContent = pending
            ? 'Updating climate…'
            : p.field && !attached
              ? 'Attached terrain outside the active scenario.'
              : !both
                ? 'Monthly estimates unavailable outside modeled land.'
                : 'Vegetation measures potential long-term suitability.';
        if (!state || !sides.some(Boolean)) return;
        Promise.all(sides.map((d) => (d ? studioBridge.annual(d.item) : null)))
            .then((z) => {
                if (token !== revision) return;
                for (const [j, k] of ['climate', 'aridity'].entries()) {
                    const vals = sides.map((d, n) => {
                        if (!d) return vacated && n ? null : mapped(original, k);
                        const reference = mapped(source(d.item.field, d.i), k);
                        return n && z[n][0][k][d.i] !== z[n][1][k][d.i] ? z[n][1][k][d.i] : reference;
                    });
                    const cells = zoneRows[j].cells;
                    cells[1].textContent = vals[0] || '—';
                    cells[2].textContent = vals[1] || '—';
                    cells[3].textContent = vals.every(Boolean)
                        ? vals[0] === vals[1]
                            ? 'Same'
                            : 'Changed'
                        : '—';
                    if (k === 'aridity' && vals.every(Boolean)) {
                        const label = (id) => grids.aridity.classes.find((c) => c?.[0] === id)?.[1] || id;
                        $('pin-summary').textContent =
                            'Annual moisture · ' + label(vals[0]) + ' → ' + label(vals[1]) + '.';
                    }
                }
            })
            .catch(() => {
                if (token === revision) $('pin-summary').textContent = 'Annual classification unavailable.';
            });
    }
    const selectionCanvas = document.createElement('canvas');
    selectionCanvas.id = 'selection-ink';
    selectionCanvas.hidden = true;
    $('earth').after(selectionCanvas);
    let selectedCode,
        sourceLines = [];
    function sourceOutline(v) {
        selectionCanvas.hidden =
            tool !== 'select' ||
            document.body.classList.contains('move-picking') ||
            document.body.classList.contains('playing-world');
        if (selectionCanvas.hidden) return;
        const code = $('studio-region').value,
            r = countries[code];
        if (!r) return;
        // Skip only subpixel movements. Fixed vertex strides cut across bends
        // and erase long sections where the source has uneven vertex spacing.
        const precision = r.precision || 10000;
        const step = 2 ** Math.floor(Math.log2(.3 * (v.d-1) / v.f * 180 / Math.PI * precision));
        const key = code + '/' + step;
        if (key !== selectedCode) {
            selectedCode = key;
            sourceLines = r.rings.map((ring) => {
                let x = 0,
                    y = 0;
                const points = [];
                let lastX, lastY;
                for (let i = 0; i < ring.length; i += 2) {
                    x += ring[i];
                    y += ring[i + 1];
                    if (i<6 || i===ring.length-2 || Math.abs(x-lastX)+Math.abs(y-lastY)>=step) {
                        points.push(basis(y/precision, x/precision).n);
                        lastX=x;
                        lastY=y;
                    }
                }
                return points;
            });
        }
        const { ctx } = setupSurface(selectionCanvas);
        ctx.beginPath();
        for (const ring of sourceLines) {
            let pen = false;
            for (let i = 0; i <= ring.length; i++) {
                const p = ring[i % ring.length];
                if (!p) continue;
                const z = dot(p, v.n);
                if (z * v.d <= 1) {
                    pen = false;
                    continue;
                }
                const k = v.f / (v.d - z),
                    x = v.cx + dot(p, v.right) * k,
                    y = v.cy - dot(p, v.up) * k;
                if (pen) ctx.lineTo(x, y);
                else ctx.moveTo(x, y);
                pen = true;
            }
        }
        ctx.strokeStyle = '#30232b';
        ctx.lineWidth = 3.8;
        ctx.stroke();
        ctx.strokeStyle = '#e8ca8a';
        ctx.lineWidth = 1.8;
        ctx.stroke();
    }
    function markers(v) {
        probeDirty = true;
        sourceOutline(v);
        const state = studioBridge.current();
        for (const p of pins) {
            const a = attachInfo(p, state);
            if (p.field && !a) {
                p.marker.hidden = true;
                continue;
            }
            let x, y;
            if (a) {
                const screen = studioBridge.projectCell(p.field, p.i);
                if (!screen) {
                    p.marker.hidden = true;
                    continue;
                }
                x = ((screen.x + 1) * v.w) / 2;
                y = ((1 - screen.y) * v.h) / 2;
            } else {
                const n = basis(...p.pos).n,
                    z = dot(n, v.n);
                if (z * v.d < 1) {
                    p.marker.hidden = true;
                    continue;
                }
                x = v.cx + (v.f * dot(n, v.right)) / (v.d - z);
                y = v.cy - (v.f * dot(n, v.up)) / (v.d - z);
            }
            p.marker.hidden = false;
            p.marker.style.left = x + 'px';
            p.marker.style.top = y + 'px';
        }
    }
    function center(w) {
        const right =
            document.body.classList.contains('inspect-pin') ||
            (document.body.classList.contains('studio-result') &&
                !document.body.classList.contains('folded-result'));
        return w < 700 ? w * 0.5 : (w + Math.min(w * 0.23, 232) - (right ? Math.min(334, w * 0.29) : 0)) / 2;
    }
    activate('navigate', false);
    return { activate, selectCountry, place, dismiss, markers, refresh, center, probe, mode: () => tool };
})();
