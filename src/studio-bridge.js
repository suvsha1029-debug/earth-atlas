// Keep the embedded workshop alive when returning to the globe.
const studioBridge = (() => {
    const dialog = $('studio-dialog'),
        result = $('studio-result');
    let frame,
        key,
        controller,
        globe,
        state,
        selected = null,
        active = 0,
        time = 0,
        last = 0,
        effects = true;
    let surface = document.createElement('canvas');
    surface.id = 'edited-globe';
    surface.hidden = true;
    ink.after(surface);
    const mark = document.createElement('span');
    mark.id = 'edited-point';
    mark.hidden = true;
    surface.after(mark);
    if (!location.protocol.startsWith('http')) document.body.classList.add('offline');
    const select = $('studio-region');
    for (const [code, c] of Object.entries(countries).sort((a, b) => a[1].name.localeCompare(b[1].name)))
        select.add(new Option(c.name, code));
    select.value = 'ITA';
    select.onchange = () => {
        const c = countries[select.value];
        setRotate(false);
        fly(...c.anchor, clamp(Math.max(c.span, c.tall) / 31, 0.07, 1.35));
    };
    function show(selection, id) {
        if (!frame || id !== key) {
            clear();
            if (globe) {
                globe.dispose();
                globe = null;
                const next = surface.cloneNode();
                surface.replaceWith(next);
                surface = next;
            }
            frame = document.createElement('iframe');
            frame.title = 'Three-dimensional terrain editor';
            frame.selection = selection;
            frame.publish = publish;
            frame.src = './terraform.html?v=globe3';
            dialog.replaceChildren(frame);
            key = id;
        }
        setRotate(false);
        dialog.showModal();
    }
    $('sculpt-home').onclick = () => show({ code: select.value }, select.value);
    dialog.addEventListener('close', () => {
        if (!countries[key]) return;
        const current = frame.contentDocument.getElementById('country-a')?.value;
        if (countries[current]) key = select.value = current;
    });
    $('open-studio').onclick = () => (frame ? dialog.showModal() : $('sculpt-home').click());
    $('resume-studio').onclick = () => dialog.showModal();
    $('clear-studio').onclick = () => clear();
    function clear() {
        state = controller = null;
        selected = null;
        globe?.clear();
        surface.hidden = mark.hidden = true;
        result.hidden = true;
        document.body.classList.remove('studio-result');
        dirty = true;
    }
    // Vectorise the already clipped shoreline and selection together, including holes.
    function region(skin, bounds, anchor) {
        const { west, north } = bounds || islandData,
            span = bounds?.span || skin.W / 10,
            tall = bounds?.tall || skin.H / 10;
        const { mask, texW, texH } = skin;
        const pixels = mask.getContext('2d').getImageData(0, 0, texW, texH).data;
        const alpha = Uint8Array.from({ length: texW * texH }, (_, i) => pixels[4 * i + 3]);
        const rings = d3
            .contours()
            .size([texW, texH])
            .contour(alpha, 127)
            .coordinates.flat()
            .map((ring) => {
                let x = 0,
                    y = 0;
                const packed = [];
                for (const [u, v] of ring) {
                    const a = Math.round((west + (u / texW) * span) * 1e7),
                        b = Math.round((north - (v / texH) * tall) * 1e7);
                    packed.push(a - x, b - y);
                    x = a;
                    y = b;
                }
                return packed;
            });
        return {
            name: bounds ? 'Selected region' : 'Gujarat',
            anchor,
            span,
            tall,
            west,
            north,
            rings,
            precision: 1e7,
        };
    }

    function copy(el, source) {
        el.replaceChildren(...Array.from(source.childNodes, (n) => document.importNode(n, true)));
        el.title = source.title;
    }
    function publish(api) {
        dialog.close();
        islandStudy.endPick();
        endSelection();
        choose('satellite');
        pin = null;
        showPin();
        $('key').open = false;
        document.body.classList.remove('atlas-menu');
        $('atlas-tools-panel').hidden = true;
        $('atlas-tools').setAttribute('aria-expanded', 'false');
        controller = api;
        if (!globe) globe = controller.createGlobeLayer(surface);
        result.hidden = surface.hidden = false;
        document.body.classList.add('studio-result');
        update({}, true);
    }
    function minimumZoom() {
        if (!state) return null;
        return Math.max(
            0.001,
            ...state.items.map(({ field: f }) => Math.min(0.019, (f.region.tall * rad) / f.depth) * 3.3),
        );
    }
    function update(changes = {}, fresh = false) {
        const prev = state?.mode;
        state = controller.state(changes);
        const { items, layer, month, mode, legend, credit } = state;
        if (fresh) {
            active = items.length - 1;
            selected = null;
            time = state.time;
            copy($('result-month'), state.months);
            copy($('result-layer'), state.layers);
        }
        globe.update(items, layer, mode);
        const {
            field: { region },
            at,
        } = items[active];
        const moved = at.some((a, i) => a !== region.anchor[i]);
        if (fresh || (moved && (prev === 'before') !== (mode === 'before'))) {
            const span = Math.max(region.span * Math.cos(region.anchor[0] * rad), region.tall);
            fly(...(mode === 'before' ? region.anchor : at), clamp(span / 33, 0.003, 1.45));
        }
        $('result-month').value = month;
        $('result-layer').value = layer;
        for (const b of $('result-modes').children) b.setAttribute('aria-pressed', b.dataset.result === mode);
        copy(result.querySelector('.map-key'), legend);
        copy($('result-credit'), credit);
        $('result-effects').disabled = mode === 'delta';
        readings();
        dirty = true;
    }
    function readings() {
        const item = state.items[active],
            pair = [item.base, item.modified],
            region = item.field.region;
        $('result-name').textContent = region.name;
        $('result-other').hidden = state.items.length < 2;
        const at = state.mode === 'before' ? region.anchor : item.at;
        const moved = at.some((v, i) => v !== region.anchor[i]);
        $('result-place').textContent = (moved ? 'Moved · ' : 'Home · ') + coordinates(...at);
        $('result-all').hidden = selected === null;
        $('result-scope').firstElementChild.textContent =
            selected === null ? 'Region · tap land to inspect' : 'Selected point';
        const rows = $('result-rows');
        rows.replaceChildren();
        const keys = new Set(['height', 'temp', 'rain', 'snow']);
        if (state.layer !== 'land') keys.add(state.layer);
        for (const key of keys) {
            const [label, unit] = state.scales[key];
            const row = document.createElement('button');
            row.className = 'result-row';
            row.setAttribute('aria-pressed', state.layer === key);
            row.append(element('span', label + ' · ' + unit.replace('/mo', '')));
            for (const wx of pair) {
                const value = selected === null ? wx.means[key] : wx.metrics[key][selected];
                const number = value > 0 && value < 0.05 ? '<0.1' : value.toFixed(key === 'height' ? 0 : 1);
                row.append(element('b', (key === 'flow' ? (wx.wind > 0 ? '→' : '←') : '') + number));
            }
            row.onclick = () => update({ layer: key });
            rows.append(row);
        }
        $('result-snow')
            .querySelectorAll('b')
            .forEach((el, n) => {
                el.textContent = state.snowStatus(pair[n], selected);
            });
        $('snow-note').textContent =
            'Monthly simulation · Snow in mm of water' +
            (selected === null ? ' · % of land receiving snowfall' : '');
    }
    $('result-other').onclick = () => update({ other: true }, true);
    $('result-layer').onchange = (e) => update({ layer: e.target.value });
    $('result-month').onchange = (e) => update({ month: +e.target.value });
    $('result-snow').onclick = () => update({ layer: 'snow' });
    $('result-modes').onclick = (e) => {
        if (e.target.dataset.result) update({ mode: e.target.dataset.result });
    };
    $('result-effects').onclick = () => {
        effects = !effects;
        $('result-effects').setAttribute('aria-pressed', effects);
        dirty = true;
    };
    $('result-all').onclick = () => {
        selected = null;
        mark.hidden = true;
        readings();
    };
    function inspect(x, y) {
        if (!state) return false;
        const hit = globe.pick((2 * x) / canvas.clientWidth - 1, 1 - (2 * y) / canvas.clientHeight);
        if (!hit) return false;
        if (state.items.indexOf(hit.item) !== active) update({ other: true }, true);
        selected = hit.i;
        pin = null;
        showPin();
        readings();
        dirty = true;
        return true;
    }
    function draw(v) {
        const now = performance.now();
        if (!state.paused) time += Math.min(0.15, (now - last) / 1000) * state.speed;
        last = now;
        globe.draw(v, time, effects);
        const point = selected !== null && globe.marker(active, selected);
        mark.hidden = !point;
        if (point) {
            mark.style.left = ((point.x + 1) * v.w) / 2 + 'px';
            mark.style.top = ((1 - point.y) * v.h) / 2 + 'px';
        }
    }
    function paint(v) {
        if (!state) return false;
        setupSurface(ink);
        draw(v);
        return true;
    }
    function animate(now) {
        if (state && effects && state.mode !== 'delta' && !state.paused && now - last >= 40) draw(view());
    }
    return { show, clear, region, paint, animate, inspect, minimumZoom };
})();
