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
        effects = { wind: false, rain: false, opacity: 0.54 };
    let sequence = 0,
        calculating = false;
    const nativeNames = {
        satellite: 'Satellite',
        terrain: 'Terrain',
        climate: 'Climate zones',
        aridity: 'Aridity',
    };
    const years = new Map();
    let native = null;
    const categorical = () => native === 'climate' || native === 'aridity';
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
        if(frame?.chooseCountry && countries[id] && countries[key] && id!==key){
            frame.chooseCountry(id);
            key=id;
        }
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
            frame.countryCatalog = countries;
            frame.placeLookup = surfaceProbe.lookupPlaces;
            frame.publish = publish;
            frame.src = './terraform.html?v=monthly1';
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
    $('open-studio').onclick = () => {
        if(!frame){show({code:select.value},select.value);return}
        setRotate(false);
        dialog.showModal();
    };
    $('resume-studio').onclick = () => dialog.showModal();
    $('clear-studio').onclick = () => clear();
    function clear() {
        native = null;
        sequence++;
        calculating = false;
        years.clear();
        document.body.classList.remove('folded-result');
        $('show-result').hidden = true;
        $('scenario-tools').hidden = true;
        state = controller = null;
        selected = null;
        globe?.clear();
        surface.hidden = mark.hidden = true;
        result.hidden = true;
        document.body.classList.remove('studio-result');
        workbench.refresh();
        dirty = true;
    }
    // Vectorise the already clipped shoreline and selection together, including holes.
    function region(skin, bounds, anchor) {
        const { west, north } = bounds,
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
            name: 'Selected region',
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
        regionTools.cancel();
        choose('satellite');
        pin = null;
        showPin();
        $('key').open = false;
        document.body.classList.remove('atlas-menu');
        $('atlas-tools-panel').hidden = true;
        $('atlas-tools').setAttribute('aria-expanded', 'false');
        workbench.dismiss();
        workbench.activate('navigate', false);
        document.body.classList.remove('folded-result');
        $('show-result').hidden = true;
        controller = api;
        if (!globe) globe = (draw.atlas || controller).createGlobeLayer(surface, draw.atlas);
        result.hidden = surface.hidden = false;
        document.body.classList.add('studio-result');
        years.clear();
        effects = { ...frame.contentWindow.studioAtmosphere };
        // A return from the studio carries the actual preview material.
        native = null;
        state = null;
        $('scenario-tools').hidden = false;

        update({}, true);
    }
    function closeTools() {
        if (!$('atlas-tools-panel').hidden) $('atlas-tools').click();
    }
    function selectAtlas(name) {
        choose(name, true);
        if (!state) return;
        result.hidden = surface.hidden = name === 'infrared';
        mark.hidden = true;
        if (name === 'infrared') return;
        native = name;
        closeTools();
        update();
    }
    $('scenario-tools').onclick = (e) => {
        if (e.target.dataset.local) {
            closeTools();
            update({ layer: e.target.dataset.local });
        }
    };
    // Preserve published categories wherever the modeled baseline and scenario
    // agree. Else use the new annual category instead of recolouring the world.
    function categories(item) {
        const f = item.field,
            r = f.region,
            grid = grids[native];

        const cache = years.get(f);
        if (!cache[native]) {
            const original = new Uint8Array(f.land.length),
                ids = new Uint8Array(f.land.length);
            const counts = [new Map(), new Map()];
            let total = 0,
                changed = 0;
            const codes = new Map(grid.classes.map((c, i) => [c?.[0], i]));
            for (let i = 0; i < f.land.length; i++)
                if (f.land[i]) {
                    const lat = r.north - (Math.floor(i / (f.cols + 1)) / f.rows) * r.tall;
                    const lon = r.west + ((i % (f.cols + 1)) / f.cols) * r.span;
                    const a = (original[i] = grid.data[indexAt(lat, lon, grid.width, grid.height)]);
                    const model = cache.after[native][i];
                    const b = cache.before[native][i] === model ? a : codes.get(model) || a;
                    const weight = Math.cos(lat * rad);
                    total += weight;
                    if (a !== b) {
                        ids[i] = b;
                        changed += weight;
                    }
                    for (const [index, id] of [a, b].entries())
                        counts[index].set(id, (counts[index].get(id) || 0) + weight);
                }
            const dominant = counts.map((group) => [...group].sort((a, b) => b[1] - a[1])[0]?.[0] || 0);
            cache[native] = { original, ids, dominant, changed: total ? (100 * changed) / total : 0 };
        }
        return cache[native];
    }
    function mapKey(item) {
        const el = result.querySelector('.map-key');
        if (categorical()) {
            const zone = categories(item),
                at = selected;
            const ids = at === null ? zone.dominant : [zone.original[at], zone.ids[at] || zone.original[at]];
            el.replaceChildren(
                element('strong', nativeNames[native] + ' · ' + (at === null ? 'dominant class' : 'point')),
            );
            ids.forEach((id, n) => {
                const [code, title, tint] = grids[native].classes[id] || ['–', 'No reference', '#677'];
                const label = element('p', (n ? 'After' : 'Before') + ' · ' + code + ' · ' + title);
                label.style.borderLeft = '6px solid ' + tint;
                el.append(label);
            });
            el.append(element('small', zone.changed.toFixed(1) + '% changed class · annual estimate'));
            if (state.mode === 'delta')
                el.insertAdjacentHTML(
                    'beforeend',
                    '<span style="color:#fa8a3c">■ Changed</span>　<span style="color:#c4d1c7">■ Same</span>',
                );
            el.title = 'Reference classes plus simulated annual changes';
        } else if (native === 'terrain' && state.mode !== 'delta') {
            el.innerHTML =
                '<strong>Elevation · m</strong><i style="background:linear-gradient(90deg,#50846a,#b2b175 11%,#be9a68 23%,#9b775f 46%,#f7f8f5)"></i><div><span>0</span><span>3,000</span><span>6,500+</span></div>';
            el.title = 'GEBCO relief and edited heights';
        } else if (native === 'satellite' && state.mode !== 'delta') {
            el.innerHTML =
                '<strong>Satellite · simulated surface</strong><small>Relief · vegetation · lakes · snowfall</small>';
            el.title = 'NASA imagery with simulated changes';
        } else {
            copy(el, state.legend);
            if (state.layer === 'vegetation') el.append(element('small', 'Growth potential · 0–100'));
        }
    }
    function minimumZoom() {
        if (!state) return null;
        return Math.max(
            0.001,
            ...state.items.map(({ field: f }) => Math.min(0.019, (f.region.tall * rad) / f.depth) * 3.3),
        );
    }
    async function update(changes = {}, fresh = false) {
        if (changes.layer) {
            if (Object.hasOwn(nativeNames, changes.layer)) {
                selectAtlas(changes.layer);
                return;
            }
            native = null;
            choose('satellite', true);
            result.hidden = surface.hidden = false;
        }
        const prev = state?.mode;
        if (native && !categorical() && (changes.mode || prev) === 'delta') changes.layer = 'height';
        const ticket = ++sequence;
        calculating = true;
        $('scenario-status').textContent = 'Updating climate…';
        result.classList.add('pending');
        mark.hidden = true;
        dirty = true;
        workbench.refresh();
        try {
            const next = await controller.state(changes);
            if (ticket !== sequence) return;
            const { items, layer, month, mode, credit } = next;
            if (categorical())
                await Promise.all(
                    items.map(async (item) => {
                        const f = item.field;
                        if (years.has(f)) return;
                        const [before, after] = await Promise.all([
                            controller.zones(f, true, f.region.anchor),
                            controller.zones(f, false, item.at),
                        ]);
                        if (ticket === sequence) years.set(f, { before, after });
                    }),
                );
            if (ticket !== sequence) return;
            state = next;
            calculating = false;
            result.classList.remove('pending');
            $('scenario-status').textContent =
                (mode === 'delta' ? 'Change' : mode === 'before' ? 'Before' : 'After') +
                ' · ' +
                state.months.options[month].text +
                ' · Ready';
            syncAtmosphere();
            if (fresh) {
                active = items.length - 1;
                selected = null;
                time = state.time;
                copy($('result-month'), state.months);
                copy($('result-layer'), state.layers);
                const group = document.createElement('optgroup');
                group.label = 'Atlas layers';
                for (const [id, label] of Object.entries(nativeNames)) group.append(new Option(label, id));
                $('result-layer').prepend(group);
            }
            if (categorical()) for (const item of items) item.ids = categories(item).ids;
            const display = native && (mode !== 'delta' || categorical()) ? native : layer;
            globe.update(items, display, mode);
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
            $('result-layer').value = native || layer;
            for (const b of $('result-modes').children)
                b.setAttribute('aria-pressed', b.dataset.result === mode);

            copy($('result-credit'), credit);
            const reliefCredit = document.createElement('a');
            reliefCredit.href = './src/terrain-attribution.md';
            reliefCredit.textContent = 'Mapzen terrain sources';
            reliefCredit.target = '_blank';
            reliefCredit.rel = 'noopener';
            $('result-credit').append(' ', reliefCredit);

            readings();
            dirty = true;
            workbench.refresh();
        } catch (e) {
            if (ticket === sequence) {
                calculating = true;
                $('scenario-status').textContent = 'Climate unavailable';
                dirty = true;
                workbench.refresh();
            }
            console.error(e);
        }
    }
    function readings() {
        const item = state.items[active],
            pair = [item.base, item.modified],
            region = item.field.region;
        mapKey(item);
        $('result-name').textContent = region.name;
        $('result-boundary').textContent = item.at.some((a, i) => a !== region.anchor[i])
            ? 'Solid gold · placed land　 Dashed · former coast'
            : 'Solid outline · ' + (state.mode === 'before' ? 'original land' : 'applied terrain');
        $('result-other').hidden = state.items.length !== 2;
        $('linked-world').hidden=state.items.length<2;
        $('result-country').hidden=state.items.length<3;
        if(state.items.length>=3){
            $('result-country').replaceChildren(...state.items.map(d=>new Option(d.field.region.name,d.code)));
            $('result-country').value=item.code;
        }
        $('delhi-result').hidden=!state.delhi;
        if(state.delhi)$('delhi-result').textContent=state.delhi.text;
        const at = state.mode === 'before' ? region.anchor : item.at;
        const moved = at.some((v, i) => v !== region.anchor[i]);
        $('result-place').textContent = (moved ? 'Moved · ' : 'Home · ') + coordinates(...at);
        $('result-all').hidden = selected === null;
        $('result-scope').firstElementChild.textContent =
            selected === null ? 'Region · tap land to inspect' : 'Selected point';
        const rows = $('result-rows');
        rows.replaceChildren();
        const keys = new Set(['height', 'temp','mean', 'rain', 'snow', 'flow','vegetation']);
        if (!native && state.layer !== 'land') keys.add(state.layer);
        for (const key of keys) {
            const [label, unit] = state.scales[key];
            const row = document.createElement('button');
            row.className = 'result-row';
            row.setAttribute(
                'aria-pressed',
                native ? native === 'terrain' && key === 'height' : state.layer === key,
            );
            if (key === 'vegetation') row.title = 'Growth potential from warmth, water and planting';
            row.append(element('span', key === 'vegetation' ? label : label + ' · ' + unit));
            for (const wx of pair) {
                const value = selected === null ? wx.means[key] : wx.metrics[key][selected];
                const number = value > 0 && value < 0.05 ? '<0.1' : value.toFixed(key === 'height' ? 0 : 1);
                row.append(element('b', (key === 'flow' ? surfaceProbe.windArrow(wx,selected) : '') + number));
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
    $('result-other').onclick = () => update({country:state.items[1-active].code},true);
    $('linked-world').onclick=()=>{
        let x=0,y=0,z=0;
        for(const item of state.items){
            const [a,b]=(state.mode==='before'?item.field.region.anchor:item.at).map(v=>v*Math.PI/180);
            x+=Math.cos(a)*Math.cos(b);
            y+=Math.cos(a)*Math.sin(b);
            z+=Math.sin(a);
        }
        fly(Math.atan2(z,Math.hypot(x,y))*180/Math.PI,Math.atan2(y,x)*180/Math.PI,2.4);
    };
    $('result-country').onchange=e=>update({country:e.target.value},true);
    $('delhi-result').onclick=()=>{
        if(calculating || !state?.delhi)return;
        selected=state.delhi.i;
        const at=state.mode==='before'?surfaceProbe.source(state.items[active].field,selected):state.delhi.at;
        fly(at[0],at[1],.23);
        readings();
    };
    $('result-layer').onchange = (e) => update({ layer: e.target.value });
    $('result-month').onchange = (e) => update({ month: +e.target.value });
    $('result-snow').onclick = () => update({ layer: 'snow' });
    $('result-modes').onclick = (e) => {
        if (e.target.dataset.result) update({ mode: e.target.dataset.result });
    };
    function syncAtmosphere() {
        $('wind-toggle').checked = effects.wind;
        $('rain-toggle').checked = effects.rain;
        $('rain-opacity').value = effects.opacity * 100;
        $('rain-legend').hidden = !effects.rain;
        $('wind-legend').hidden = !effects.wind;
        for (const id of ['wind-toggle', 'rain-toggle', 'rain-opacity'])
            $(id).disabled = state?.mode === 'delta';
    }
    for (const id of ['wind-toggle', 'rain-toggle', 'rain-opacity'])
        $(id).oninput = () => {
            effects = {
                wind: $('wind-toggle').checked,
                rain: $('rain-toggle').checked,
                opacity: +$('rain-opacity').value / 100,
            };
            controller?.setAtmosphere(effects);
            syncAtmosphere();
            dirty = true;
        };
    $('result-all').onclick = () => {
        selected = null;
        mark.hidden = true;
        readings();
    };
    async function inspect(x, y) {
        if (!state || calculating || mode === 'infrared') return false;
        const hit = globe.pick((2 * x) / canvas.clientWidth - 1, 1 - (2 * y) / canvas.clientHeight);
        if (!hit) return false;
        if (state.items.indexOf(hit.item) !== active) await update({ country:hit.item.code }, true);
        if (calculating || state?.items[active]?.field !== hit.item.field) return false;
        closeTools();
        selected = hit.i;
        pin = null;
        showPin();
        readings();
        dirty = true;
        return true;
    }
    function drawPieces(v) {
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
        if (!state || calculating || mode === 'infrared') return false;
        const { ctx } = setupSurface(ink);
        drawPieces(v);
        globe.outlines(ctx, v);
        return true;
    }
    let revision = '';
    function animate(now) {
        if (document.body.classList.contains('move-picking')) return;
        if (state && mode !== 'infrared') {
            const detail = state.items.map((i) => i.field.detailRevision || 0).join(',');
            if (detail !== revision) {
                revision = detail;
                dirty = true;
            }
        }
        if (
            state &&
            mode !== 'infrared' &&
            !calculating &&
            effects.wind &&
            !reduced &&
            state.mode !== 'delta' &&
            !state.paused &&
            now - last >= 40
        ) {
            draw.atlas?.redraw();
            drawPieces(view());
        }
    }
    return {
        show,
        clear,
        region,
        paint,
        animate,
        inspect,
        minimumZoom,
        selectAtlas,
        applied: () => !!state,
        setMonth: (month) => update({ month }),
        current: () => (calculating ? null : state),
        pending: () => calculating,
        attachedHit: (x, y) =>
            !calculating && globe?.pick((2 * x) / canvas.clientWidth - 1, 1 - (2 * y) / canvas.clientHeight),
        projectCell: (field, i) => {
            const k = state?.items.findIndex((item) => item.field === field);
            return k >= 0 && !calculating ? globe.marker(k, i) : null;
        },
        annual: (item) =>
            Promise.all([
                controller.zones(item.field, true, item.field.region.anchor),
                controller.zones(item.field, false, item.at),
            ]),
    };
})();
