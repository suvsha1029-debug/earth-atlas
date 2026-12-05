import { climateJobs } from './climate-jobs.js?v=monthly1';
import { loadNormals, patchFor, point, cellPosition } from './monthly-response.js';
import * as T from './vendor/three.module.min.js';
import { makeField, loadElevation, stroke, restore, copyTerrain, limit } from './sculpt-model.js?v=soi2';
import { createGlobeLayer } from './sculpt-globe.js?v=monthly1';
import { terrainLighting, makeTerrain, scales, difference } from './sculpt-terrain.js?v=monthly1';
import { createWeather, createSwapFlight } from './sculpt-effects.js?v=monthly1';
// The embedded editor shares the catalog already decoded by the globe.
const countries={...window.frameElement?.countryCatalog};
const $ = (id) => document.getElementById(id);
const brushTools = [
    ['raise', 'Raise', 'Raise mountains', 'M2 21 10 6l4 7 3-4 5 12ZM7 12l3-1 3 2'],
    ['lower', 'Lower', 'Lower the ground', 'M2 19l5-7 4 4 5-3 6 6M12 2v9m-4-4 4 4 4-4'],
    ['level', 'Level', 'Flatten land to the selected elevation', 'M2 20l6-10h9l5 10M5 5h14'],
    ['valley', 'Valley', 'Carve a valley', 'M2 5l5 3 4 11 3-8 8-5M2 9l4 2 2 6m9-3 5-3'],
    [
        'lake',
        'Lake',
        'Fill a lake',
        'M3 15c3-3 5 3 9 0s5 3 9 0M3 20c3-3 5 3 9 0s5 3 9 0M12 2s-4 4-4 7a4 4 0 0 0 8 0c0-3-4-7-4-7Z',
    ],
    [
        'forest',
        'Forest',
        'Plant a forest',
        'M7 3 2 12h3l-4 6h12l-4-6h3ZM7 18v4m10-18-3 6 3 5h-2l-2 3h10l-4-6h2Zm0 14v4',
    ],
];
for (const [key, label, title, d] of brushTools) {
    const b = document.createElement('button');
    b.dataset.brush = key;
    b.title = title;
    b.setAttribute('aria-pressed', key === 'raise');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>' + label;
    $('brushes').append(b);
}
const formatCoord = ([lat, lon]) =>
    Math.abs(lat).toFixed(1) +
    '°' +
    (lat < 0 ? 'S' : 'N') +
    '  ' +
    Math.abs(lon).toFixed(1) +
    '°' +
    (lon < 0 ? 'W' : 'E');
const name = (code) => (code === 'USA' ? 'United States' : countries[code].name);
async function start() {
    const canvas = $('studio'),
        renderer = new T.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
        });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2.5));
    renderer.setClearColor(0, 0);
    const scene = new T.Scene(),
        camera = new T.OrthographicCamera(-8, 8, 6, -6, 0.1, 95);
    scene.fog = new T.Fog('#30282d', 30, 47);
    terrainLighting(scene);
    const floor = new T.GridHelper(74, 74, '#6b5b54', '#54434b');
    floor.position.y = -0.55;
    floor.material.transparent = true;
    floor.material.opacity = 0.28;
    scene.add(floor);
    const weather = createWeather(scene),
        flight = createSwapFlight(renderer),
        [dem, normals] = await Promise.all([loadElevation(),loadNormals()]);
    const calculate = climateJobs(normals);
    let worldKey, patches=[];
    let generation = 0,
        pending = Promise.resolve(),
        busy = false;
    let needsRender = true, renderedDetail;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion.addEventListener('change', () => { needsRender = true; });
    canvas.addEventListener('webglcontextrestored', () => { needsRender = true; });
    const atmosphere = { wind: false, rain: false, opacity: 0.54 };
    window.studioAtmosphere = atmosphere;
    const ray = new T.Raycaster(),
        ndc = new T.Vector2(),
        brushGeom = new T.BufferGeometry();
    brushGeom.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(65 * 3), 3));
    const brush = new T.Line(brushGeom, new T.LineBasicMaterial({ color: '#fff6b1', depthTest: false }));
    brush.frustumCulled = false;
    brush.renderOrder = 10;
    brush.visible = false;
    scene.add(brush);
    let codeA = 'IND',
        codeB = 'USA',
        active = 0,
        swapped = false,
        run = null,
        before = null,
        alpha = null,
        f,
        wx,
        baseWx;
    let yaw = 0.1,
        pitch = 0.93,
        zoom = 1,
        brushType = 'raise',
        orbit = false,
        paused = false,
        speed = 1,
        simTime = 0,
        flightTime = null;
    let reviewing = false;
    let pointer = null,
        hover = null,
        lastStroke = null,
        dirty = false,
        strokeChanged = false,
        challenge = null,
        layer = 'land',
        month = 6;
    const models = new Map(),
        params = new URLSearchParams(location.search),
        focus = new T.Vector3();
    const selection = window.frameElement?.selection;
    if (selection?.region) countries.LOCAL = selection.region;
    if (window.frameElement?.publish) {
        const back = document.querySelector('header a');
        const globe = document.createElement('button');
        globe.id = 'preview-globe';
        globe.textContent = 'Show on globe';
        globe.title = 'Apply terrain and weather to the globe';
        async function state(changes = {}) {
            if (changes.country) {
                if (swapped) { active=codes().indexOf(changes.country); enter(); }
                else chooseCountry(changes.country);
            }
            if (changes.month !== undefined) setMonth(changes.month);
            if (changes.layer) {
                $('layer').value = changes.layer;
                $('layer').onchange();
            }
            if (changes.mode) {
                $('view').value = changes.mode;
                $('view').onchange();
            }
            await pending;
            if (!wx || !baseWx) throw Error('Climate unavailable');
            const mode = division() === 1 ? 'before' : view === 'delta' ? 'delta' : 'after';
            const current = { code:codes()[active], field:f, at:locationFor(active), base:baseWx, modified:wx };
            const items = await Promise.all(worldFields().filter(d=>d.field!==f).map(async d=>{
                const [base,modified]=await Promise.all([
                    calculate(d.field,true,d.field.region.anchor,month,hour),
                    calculate(d.field,false,d.at,month,hour)
                ]);
                return {...d,base,modified};
            }));
            items.push(current);
            const world=patches, when=month, clockHour=hour;
            return {
                items,
                overlay: mode==='delta' && world.length ? await calculate.overlay(when,dem,scales,layer) : null,
                delhi: current.code==='IND' ? delhi(current.field,current.base,current.modified,current.at) : null,
                nearby(position){
                    if(!world.length)return null;
                    const z=Math.max(0,dem(...position));
                    const after=point(normals,position,z,when,clockHour,world);
                    if(Math.abs(after.exposure)<1e-6)return null;
                    return [point(normals,position,z,when,clockHour),after];
                },
                dem,
                atmosphere: { ...atmosphere },
                hour,
                mode,
                month,
                layer,
                scales,
                time: simTime,
                paused,
                speed,
                legend: $('map-key'),
                credit: $('boundary-credit'),
                months: $('month'),
                layers: $('layer'),
                snowStatus,
            };
        }
        let applied = false;
        globe.onclick = () => {
            if (flightTime !== null || pointer) return;
            applied = true;
            window.frameElement.publish({
                state,
                createGlobeLayer,
                zones: (field, original, at) => calculate(field, original, at, 0, 0, true),
                setAtmosphere,
            });
        };
        back.before(globe);
        back.textContent = 'Back to globe';
        back.onclick = (e) => {
            e.preventDefault();
            if (flightTime !== null || pointer) return;
            if (
                wx &&
                (applied ||
                    swapped ||
                    dirty ||
                    month !== 6 ||
                    layer !== 'land' ||
                    view !== 'after' ||
                    [...models.values()].some((m) => m.history.length || m.future.length))
            )
                globe.click();
            else window.frameElement.parentElement.close();
        };
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') e.preventDefault();
            if (e.key === 'Escape' && reviewing) {
                $('cancel-exchange').click();
                return;
            }
            if (e.key === 'Escape' && !pointer) back.click();
        });
    }
    let hour = 12,
        playback = false,
        elapsed = 0,
        view = 'after';
    const paired = () => view === 'pair';
    const division = () =>
        paired() ? 0.5 : view === 'before' ? 1 : view === 'wipe' ? +$('compare').value / 100 : 0;
    const descriptions = {
        mean: 'Monthly mean air temperature · drives the rain and snow split',
        amplitude: 'Daily maximum minus minimum',
        snow: 'Monthly snowfall as melted water',
        flow: 'Arrow points downwind · longer means faster',
        temp: 'At the simulated hour',
        rain: 'Estimated liquid rainfall this month',
        vegetation: 'Simulated growth potential from warmth, water and planting',
        forest: 'Illustrative tree cover',
        height: 'Surface above sea level',
    };
    for (const [key, [label, unit]] of Object.entries(scales)) {
        $('layer').add(new Option(label, key));
        const row = document.createElement('button');
        row.title = descriptions[key] + ' · Show map';
        row.innerHTML =
            '<span>' + label + ' <small>' + unit + '</small></span><b></b><b id="' + key + '"></b>';
        row.onclick = () => {
            $('layer').value = key;
            $('layer').onchange();
        };
        document.querySelector('.readings').append(row);
    }
    const clock = document.createElement('small');
    $('month').before(clock);
    $('compare').title = 'Original at home on the left · Current terrain on the right';
    if (countries[params.get('a')] && countries[params.get('b')] && params.get('a') !== params.get('b')) {
        codeA = params.get('a');
        codeB = params.get('b');
    }
    if (selection) {
        codeA = selection.code || 'LOCAL';
        codeB = selection.peer || selection.second || (codeA === 'USA' ? 'IND' : 'USA');
        swapped = !!selection.peer;
    }
    function exchangePanel(show) {
        $('pair-toggle').setAttribute('aria-expanded', show);
        for (const item of [$('country-b').parentElement, $('swap'), $('pieces')]) item.hidden = !show;
    }
    $('pair-toggle').onclick = () => exchangePanel($('swap').hidden);
    exchangePanel(!selection || !!selection.peer || !!selection.second);
    const codes = () => [codeA, codeB];
    function field(code) {
        if (!models.has(code)) {
            const data = makeField(countries[code], dem);
            if (selection?.edits && code === (selection.code || 'LOCAL')) {
                const [w, h] = selection.grid,
                    changes = new Float32Array(w * h);
                for (const [x, y, dz] of selection.edits) changes[x + w * y] = dz;
                for (let i = 0; i < data.land.length; i++)
                    if (data.land[i]) {
                        const u = (i % (data.cols + 1)) / data.cols,
                            v = Math.floor(i / (data.cols + 1)) / data.rows;
                        const x = Math.min(w - 1, Math.floor(u * w)),
                            y = Math.min(h - 1, Math.floor(v * h));
                        const delta = changes[x + w * y];
                        if (delta) data.height[i] = limit(data.height[i] + delta, Math.min(0, data.original.height[i]), 8800);
                    }
            }
            data.history = [];
            data.future = [];
            models.set(code, data);
        }
        return models.get(code);
    }
    for (const [code] of Object.entries(countries).sort(([a], [b]) => name(a).localeCompare(name(b)))) {
        for (const id of ['country-a', 'country-b']) $(id).add(new Option(name(code), code));
    }
    $('country-a').value = codeA;
    $('country-b').value = codeB;
    for (let i = 0; i < 12; i++)
        $('month').add(
            new Option(
                new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' }).format(
                    Date.UTC(2000, i, 1),
                ),
                i,
            ),
        );
    $('month').value = month;
    function locationFor(index) {
        if (!swapped && !selection?.peer && selection?.at && codes()[index] === (selection.code || 'LOCAL'))
            return selection.at;
        return countries[codes()[swapped ? 1 - index : index]].anchor;
    }
    function worldFields(){
        if(swapped)return codes().map((code,i)=>({code,field:field(code),at:locationFor(i)}));
        return [...models].filter(([code,data])=>data===f || data.edited)
            .map(([code,data])=>({code,field:data,at:data===f?locationFor(active):data.region.anchor}));
    }
    function syncWorld(){
        const fields=worldFields();
        const key=JSON.stringify(fields.map(d=>[d.code,d.field.version,d.at]));
        if(worldKey===key)return;
        patches=fields.map(d=>patchFor(d.field,d.at,dem)).filter(Boolean);
        calculate.world(patches);
        worldKey=key;
        $('world-count').textContent=swapped?'Exchange · 2 pieces':fields.length+' linked · switch country to sculpt';
    }
    function delhi(field,base,modified,at){
        const r=field.region;
        const col=Math.round((77.21-r.west)*field.cols/r.span);
        const row=Math.round((r.north-28.61)*field.rows/r.tall);
        const i=row*(field.cols+1)+col;
        const pair=(k,places)=>[base,modified].map(x=>x.metrics[k][i].toFixed(places)).join(' → ');
        const text='Delhi · Before → After\n'+$('month').selectedOptions[0].text+' mean '+pair('mean',1)+' °C\nRain '+pair('rain',1)+' mm\nSnow water '+pair('snow',1)+' mm';
        return {text,i,at:cellPosition(field,i,at)};
    }
    function cameraView() {
        needsRender = true;
        if (!canvas.clientHeight) return;
        const w = canvas.clientWidth,
            h = canvas.clientHeight,
            aspect = (paired() ? w / 2 : w) / h;
        const extent = Math.max(6.5, 7 / aspect) / zoom;
        camera.left = -extent * aspect;
        camera.right = extent * aspect;
        camera.top = extent;
        camera.bottom = -extent;
        camera.position.set(
            22 * Math.cos(pitch) * Math.sin(yaw),
            22 * Math.sin(pitch),
            22 * Math.cos(pitch) * Math.cos(yaw),
        );
        camera.position.add(focus);
        camera.lookAt(focus);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
    }
    function resize() {
        renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
        cameraView();
    }
    new ResizeObserver(resize).observe(canvas);
    resize();
    function syncHistory() {
        $('undo').disabled = !f.history.length;
        $('redo').disabled = !f.future.length;
    }
    function refreshGoal() {
        if (!challenge || !wx) return;
        const { key, base } = challenge,
            targets = { forest: 0.06, rain: 0.025, habitat: 0.025 },
            gain = wx.stats[key] - base;
        const p = limit(gain / targets[key]);
        $('progress').value = p;
        $('progress-label').textContent = p >= 1 ? 'Challenge complete' : Math.round(p * 100) + '% of target';
    }
    function snowStatus(data, i = null) {
        if (i !== null) return data.metrics.snow[i] > 0 ? 'Yes' : 'None';
        const pct = data.snowArea * 100;
        return pct === 0 ? 'None' : pct < 0.1 ? 'Yes · <0.1%' : 'Yes · ' + pct.toFixed(1) + '%';
    }
    function readings(i = null) {
        if (!wx || !baseWx || busy) return;
        $('snow-status').textContent = '❄ Snowfall  ' + snowStatus(baseWx, i) + ' → ' + snowStatus(wx, i);

        $('scope').textContent = i === null ? 'Region avg' : 'At cursor';
        for (const [key, [, , min, max]] of Object.entries(scales)) {
            const right = $(key);
            right.parentElement.setAttribute('aria-pressed', layer === key);
            for (const [cell, data] of [
                [right.previousElementSibling, baseWx],
                [right, wx],
            ]) {
                const value = i === null ? data.means[key] : data.metrics[key][i];
                cell.textContent =
                    (key === 'flow' ? surfaceProbe.windArrow(data,i) : '') +
                    (key === 'snow' && value > 0 && value < 0.05
                        ? '<0.1'
                        : value.toFixed(key === 'height' ? 0 : 1));
                cell.style.setProperty('--fill', limit((value - min) / (max - min)) * 100 + '%');
            }
        }
    }
    function updateStats() {
        readings();
        $('delhi-studio').hidden=codes()[active]!=='IND';
        if (!$('delhi-studio').hidden) $('delhi-studio').textContent=delhi(f,baseWx,wx,locationFor(active)).text;
        $('airflow').textContent='NOAA monthly winds · regional effects ≤300 km';
        refreshGoal();
    }
    function legend() {
        const el = $('map-key');
        if (layer === 'land') {
            el.title = 'Landscape colours';
            el.innerHTML = ['Dry', 'Trees', 'Rock', 'Snow', 'Lake']
                .map(
                    (text, i) =>
                        '<span style="border-top:4px solid ' +
                        ['#dda55b', '#398653', '#9c8277', '#f6f9ff', '#25afcb'][i] +
                        ';padding:3px 4px;display:inline-block">' +
                        text +
                        '</span>',
                )
                .join('');
            return;
        }
        const [label, unit, min, max, delta, ...ramp] = scales[layer],
            diff = view === 'delta';
        el.innerHTML =
            '<strong>' +
            (diff ? 'Δ ' : '') +
            label +
            ' · ' +
            (diff && layer === 'forest' ? 'points' : unit) +
            '</strong><i></i><div><span>≤ ' +
            (diff ? -delta : min) +
            '</span><span>' +
            (diff ? 0 : (min + max) / 2) +
            '</span><span>≥ ' +
            (diff ? '+' + delta : max) +
            '</span></div>';
        el.querySelector('i').style.background =
            'linear-gradient(90deg,' + (diff ? difference : ramp).join(',') + ')';
        if (diff) el.querySelector('strong').textContent += ' · After − Before';
        el.title = descriptions[layer] + (diff ? ' · Modified minus original' : '');
    }
    function setAtmosphere(values) {
        needsRender = true;
        Object.assign(atmosphere, values);
        $('studio-wind').checked = atmosphere.wind;
        $('studio-rain').checked = atmosphere.rain;
        $('studio-opacity').value = atmosphere.opacity * 100;
        run?.setRain(atmosphere.rain ? atmosphere.opacity : 0);
        before?.setRain(atmosphere.rain ? atmosphere.opacity : 0);
    }
    for (const id of ['studio-wind', 'studio-rain', 'studio-opacity'])
        $(id).oninput = () =>
            setAtmosphere({
                wind: $('studio-wind').checked,
                rain: $('studio-rain').checked,
                opacity: +$('studio-opacity').value / 100,
            });
    function redrawField() {
        if (!wx || !baseWx) return;
        before.update(f.original, baseWx, layer);
        run.update(f, wx, layer, view === 'delta' ? baseWx : null);
        setAtmosphere(atmosphere);
    }
    function updateField() {
        if(f.checkedVersion!==f.version || f.edited===undefined){
            f.edited=['height','forest','lake'].some(key=>f[key].some((v,i)=>v!==f.original[key][i]));
            f.checkedVersion=f.version;
        }
        syncWorld();
        $('delhi-studio').hidden=true;
        needsRender = true;
        const id = ++generation;
        busy = true;
        dirty = false;
        $('climate-status').textContent = 'Updating climate…';
        $('climate-status').dataset.state = 'pending';
        pending = Promise.all([
            calculate(f, true, f.region.anchor, month, hour),
            calculate(f, false, locationFor(active), month, hour),
        ])
            .then((pair) => {
                if (id !== generation) return;
                [baseWx, wx] = pair;
                busy = false;
                redrawField();
                updateStats();
                if (hover) preview(hover);
                if (!$('challenge-panel').hidden && !challenge) chooseChallenge();
                clock.textContent = String(Math.floor(hour)).padStart(2, '0') + (hour % 1 ? ':30' : ':00');
                $('climate-status').dataset.state = 'ready';
                $('climate-status').textContent =
                    'Ready · ' + $('month').selectedOptions[0].text + ' · revision ' + (f.version || 0);
            })
            .catch(() => {
                if (id === generation) {
                    busy = false;
                    wx = baseWx = null;
                    if(!$('loading').hidden)startup.fail('The terrain climate model could not start.');
                    $('climate-status').textContent = 'Climate unavailable';
                    $('climate-status').dataset.state = 'unavailable';
                }
            });
        return pending;
    }
    function updateReadout() {
        const current = codes()[active],
            other = codes()[1 - active];
        $('world-name').textContent = name(current);
        $('location').textContent =
            (swapped
                ? 'At ' + name(other) + ' · '
                : locationFor(active) === selection?.at
                  ? 'Moved terrain · '
                  : 'Home terrain · ') + formatCoord(locationFor(active));
        $('swap').lastElementChild.textContent = swapped ? 'Preview swap back' : 'Preview exchange';
        for (const [i, id] of ['piece-a', 'piece-b'].entries()) {
            $(id).textContent = name(codes()[i]);
            $(id).setAttribute('aria-pressed', i === active);
        }
        $('boundary-credit').replaceChildren();
        if (worldFields().some(({code})=>code==='IND'||countries[code].excludesIndia)) {
            const a = document.createElement('a');
            a.href = 'https://surveyofindia.gov.in/pages/outline-maps-of-india';
            a.textContent = 'India boundary · Survey of India, Government of India';
            a.target = '_blank';
            a.rel = 'noopener';
            $('boundary-credit').append(a);
        }
    }
    function chooseChallenge() {
        if ($('challenge-panel').hidden) {
            challenge = null;
            return;
        }
        const key = $('goal').value;
        if (!wx) return;
        challenge = { key, base: wx.stats[key], reference: { ...f, ...copyTerrain(f) } };
        $('goal-tip').textContent = {
            forest: 'Plant 6 more percentage points of forest cover.',
            rain: 'Lift a ridge or add lakes to raise rain potential by 2.5 points.',
            habitat: 'Plant forests and shape water to lift habitat suitability by 2.5 points.',
        }[key];
        refreshGoal();
    }
    function enter() {
        startup.begin();
        if (run) {
            scene.remove(run.group, before.group);
            run.dispose();
            before.dispose();
            alpha.dispose();
        }
        f = field(codes()[active]);
        wx = baseWx = null;
        challenge = null;
        alpha = new T.CanvasTexture(f.mask);
        alpha.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        run = makeTerrain(f, alpha);
        before = makeTerrain(f, alpha);
        scene.add(run.group, before.group);
        before.group.visible = false;
        brush.visible = false;
        hover = null;
        surfaceProbe.hide();
        updateField(true);
        updateReadout();
        syncHistory();
        chooseChallenge();
        brushSettings();
        $('home-view').click();
        $('swap').disabled = false;
    }
    function setPair() {
        let a = $('country-a').value,
            b = $('country-b').value;
        if (a === b) {
            a = codeB;
            b = codeA;
            $('country-a').value = a;
            $('country-b').value = b;
        }
        codeA = a;
        codeB = b;
        swapped = false;
        active = 0;
        exchangePanel(!$('swap').hidden);
        for (const [key,data] of models)
            if (!codes().includes(key) && !data.edited && !data.future.length && !data.history.length) models.delete(key);
        enter();
    }
    $('country-a').onchange = $('country-b').onchange = setPair;
    function chooseCountry(code){
        $('country-a').value=code;
        setPair();
    }
    if(window.frameElement)window.frameElement.chooseCountry=chooseCountry;
    $('june-example').onclick=()=>{
        for(const code of ['IND','HUN','RUS']){
            const g=field(code);
            putHistory(g.history,copyTerrain(g));
            g.future.length=0;
            for(let i=0;i<g.land.length;i++){
                if(!g.land[i])continue;
                const [lat,lon]=cellPosition(g,i,g.region.anchor), z=g.original.height[i];
                const bump=(x,y)=>Math.max(0,1-x*x-y*y)**2;
                let target=z;
                if(code==='IND'){
                    const northern=lat>29 || (lon>86 && lat>26.5);
                    if(northern)target=Math.min(z,500);
                    else target=z+3500*bump((lon-77.7)/1.25,(lat-12)/4);
                }
                if(code==='HUN')target=z+3200*bump((lon-19.3)/1.25,(lat-47.2)/.85);
                if(code==='RUS' && Math.abs(lon-60)<6 && lat>50 && lat<68)target=200;
                if(target!==z)g.height[i]=target;
            }
            g.version=(g.version||0)+1;
            g.edited=true;
        }
        if(!paused)$('pause').click();
        month=5;
        $('month').value=$('timeline').value=month;
        $('view').value=view='delta';
        $('layer').value=layer='rain';
        chooseCountry('IND');
        $('view').onchange();
    };
    function flightRegion(code) {
        const g = field(code);
        return { ...g.region, rings: g.rings, mask: g.mask };
    }
    $('swap').onclick = () => {
        preview(null);
        flight.start(flightRegion(codeA), flightRegion(codeB), swapped);
        reviewing = true;
        flightTime = performance.now();
        $('exchange-valid').textContent =
            'Valid placement · ' + formatCoord(locationFor(0)) + ' ⇄ ' + formatCoord(locationFor(1));
        $('commit-exchange').hidden = $('cancel-exchange').hidden = false;
        $('flight-title').hidden = false;
        $('flight-label').textContent = name(codeA) + ' ⇄ ' + name(codeB);
        document.querySelector('aside').inert = true;
        document.querySelector('.brush-dock').inert = true;
        brush.visible = false;
    };
    $('commit-exchange').onclick = () => {
        reviewing = false;
        flightTime = performance.now();
        $('commit-exchange').hidden = $('cancel-exchange').hidden = true;
    };
    $('cancel-exchange').onclick = () => {
        reviewing = false;
        flightTime = null;
        $('flight-title').hidden = true;
        document.querySelector('aside').inert = false;
        document.querySelector('.brush-dock').inert = false;
    };
    $('piece-a').onclick = () => {
        active = 0;
        enter();
    };
    $('piece-b').onclick = () => {
        active = 1;
        enter();
    };
    function setMonth(value) {
        month = value;
        $('timeline').value = $('month').value = month;
        elapsed = 0;
        updateField(true);
        preview(hover);
        if (challenge) {
            const c = challenge,
                token = generation;
            calculate(c.reference, false, locationFor(active), month, hour)
                .then((value) => {
                    if (challenge === c && generation === token) {
                        c.base = value.stats[c.key];
                        refreshGoal();
                    }
                })
                .catch(() => {});
        }
    }
    $('month').onchange = () => setMonth(+$('month').value);
    $('timeline').oninput = () => setMonth(+$('timeline').value);
    $('year').onclick = () => {
        playback = !playback;
        elapsed = 0;
        if (playback && paused) $('pause').click();
        $('year').setAttribute('aria-pressed', playback);
        $('year').textContent = playback ? 'Ⅱ Year' : '▷ Year';
    };
    $('layer').onchange = () => {
        layer = $('layer').value;
        if (layer === 'land' && view === 'delta') {
            $('view').value = 'after';
            $('view').onchange();
            return;
        }
        legend();
        redrawField();
    };
    function mode(use) {
        $('challenge-panel').hidden = !use;
        $('challenges').setAttribute('aria-expanded', use);
        $('sandbox').setAttribute('aria-pressed', !use);
        chooseChallenge();
    }
    $('sandbox').onclick = $('leave').onclick = () => mode(false);
    $('challenges').onclick = () => mode($('challenge-panel').hidden);
    $('goal').onchange = chooseChallenge;
    function putHistory(queue, snapshot) {
        queue.push(snapshot);
        if (queue.length > 28) queue.shift();
    }
    function travel(from, to) {
        if (!from.length) return;
        putHistory(to, copyTerrain(f));
        restore(f, from.pop());
        f.version = (f.version || 0) + 1;
        updateField();
        syncHistory();
    }
    $('undo').onclick = () => travel(f.history, f.future);
    $('redo').onclick = () => travel(f.future, f.history);
    $('reset').onclick = () => {
        putHistory(f.history, copyTerrain(f));
        restore(f, f.original);
        f.version = (f.version || 0) + 1;
        f.future.length = 0;
        updateField();
        syncHistory();
    };
    $('pause').onclick = () => {
        paused = !paused;
        $('pause').setAttribute('aria-pressed', paused);
        $('pause').textContent = paused ? '▷ Resume' : 'Ⅱ Pause';
    };
    $('speed').onclick = () => {
        speed = speed === 4 ? 1 : speed * 2;
        $('speed').textContent = speed + '× speed';
    };
    function setOrbit(on) {
        needsRender = true;
        orbit = on;
        $('orbit').setAttribute('aria-pressed', on);
        canvas.style.cursor = on ? 'grab' : 'crosshair';
        if (on) brush.visible = false;
    }
    $('orbit').onclick = () => setOrbit(!orbit);
    $('home-view').onclick = () => {
        pitch = 0.93;
        yaw = 0.1;
        zoom = 1;
        focus.set(0, 0, 0);
        cameraView();
    };
    $('brushes').onclick = (e) => {
        const b = e.target.closest('[data-brush]');
        if (!b) return;
        brushType = b.dataset.brush;
        $('level-setting').hidden = brushType !== 'level';
        if (division() === 1) {
            $('view').value = 'after';
            $('view').onchange();
        }
        setOrbit(false);
        brushSettings();
        for (const btn of $('brushes').children) btn.setAttribute('aria-pressed', btn === b);
        $('pointer-tip').textContent = b.title + ' · Drag on the land';
    };
    $('level').oninput = () => {
        $('level').nextElementSibling.textContent = $('level').value + ' m';
    };
    function positionDivider() {
        const split = division();
        $('split-line').hidden = split === 0 || split === 1;
        $('split-line').style.left = split * 100 + '%';
        $('split-line').classList.toggle('movable', view === 'wipe');
        preview(null);
    }
    $('view').onchange = () => {
        view = $('view').value;
        if (view === 'delta' && layer === 'land') $('layer').value = 'height';
        $('compare').value = view === 'before' ? 100 : view === 'wipe' || paired() ? 50 : 0;
        cameraView();
        positionDivider();
        $('layer').onchange();
    };
    $('compare').oninput = () => {
        const changed = view !== 'wipe';
        view = $('view').value = 'wipe';
        positionDivider();
        if (changed) {
            cameraView();
            $('layer').onchange();
        }
    };
    $('split-line').onpointerdown = (e) => {
        if (view === 'wipe') e.currentTarget.setPointerCapture(e.pointerId);
    };
    $('split-line').onpointermove = (e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        $('compare').value = limit(
            ((e.clientX - canvas.getBoundingClientRect().left) / canvas.clientWidth) * 100,
            1,
            99,
        );
        positionDivider();
    };
    function hit(e) {
        const rect = canvas.getBoundingClientRect(),
            sx = (e.clientX - rect.left) / rect.width;
        const original = sx < division();
        ndc.set((paired() ? (sx * 2) % 1 : sx) * 2 - 1, 1 - (2 * (e.clientY - rect.top)) / rect.height);
        ray.setFromCamera(ndc, camera);
        for (const h of (original ? before : run).pick(ray)) {
            const u = h.point.x / f.width + 0.5,
                v = h.point.z / f.depth + 0.5;
            if (f.inside(u, v)) return { u, v, original };
        }
        return null;
    }
    const radius = () => +$('size').value * 0.073;
    function preview(p) {
        needsRender = true;
        hover = p;
        let i = null;
        if (p) {
            i = Math.round(p.v * f.rows) * (f.cols + 1) + Math.round(p.u * f.cols);
            if (!f.land[i]) i = f.coastalSample[i];
            surfaceProbe.terrain(f, i, locationFor(active), busy ? null : baseWx, busy ? null : wx,
                $('month').selectedOptions[0].text + (busy ? ' · updating' : ' · simulated'));
        } else surfaceProbe.hide();
        if (!wx || !baseWx) return;
        readings(i);
        if (p?.original) {
            brush.visible = false;
            $('pointer-tip').textContent = 'Original · Sculpt the modified view';
            return;
        }
        brush.visible = !!p && !orbit;
        if (!brush.visible) {
            $('pointer-tip').textContent = orbit
                ? 'Drag to orbit · Scroll to zoom'
                : 'Drag to sculpt · Right-drag to orbit';
            return;
        }
        const x = (p.u - 0.5) * f.width,
            z = (p.v - 0.5) * f.depth,
            y = run.sample(x, z)?.y || 0.12;
        const change = layer === 'land' ? 0 : wx.metrics[layer][i] - baseWx.metrics[layer][i];
        $('pointer-tip').textContent =
            layer !== 'land'
                ? 'Δ ' +
                  scales[layer][0] +
                  '   ' +
                  (change > 0 ? '+' : '') +
                  change.toFixed(layer === 'height' ? 0 : 1) +
                  ' ' +
                  (layer === 'forest' ? 'points' : scales[layer][1])
                : Math.round(f.height[i]) +
                  ' m  ·  ' +
                  wx.temp[i].toFixed(1) +
                  ' °C  ·  ' +
                  Math.round(wx.metrics.rain[i]) + ' mm rain · ' + Math.round(wx.metrics.snow[i]) + ' mm snow water';
        if (busy) $('pointer-tip').textContent = Math.round(f.height[i]) + ' m · Updating climate…';
        for (let j = 0; j <= 64; j++) {
            const a = (j * Math.PI) / 32,
                px = x + radius() * Math.cos(a),
                pz = z + radius() * Math.sin(a);
            brushGeom.attributes.position.setXYZ(j, px, (run.sample(px, pz)?.y ?? y) + 0.045, pz);
        }
        brushGeom.attributes.position.needsUpdate = true;
    }
    function brushSettings() {
        const km = (radius() / f.depth) * f.region.tall * 111.2;
        $('brush-reading').textContent =
            brushType + ' · radius ' + km.toFixed(km < 10 ? 1 : 0) + ' km · ' + $('strength').value + '%';
        preview(hover);
    }
    $('size').oninput = $('strength').oninput = brushSettings;
    function paint(p) {
        if (!p) {
            lastStroke = null;
            return;
        }
        const distance = lastStroke
            ? Math.hypot((p.u - lastStroke.u) * f.width, (p.v - lastStroke.v) * f.depth)
            : 0;
        const spacing = radius() * 0.24;
        if (lastStroke && distance < spacing * 0.4) return;
        const n = Math.max(1, Math.ceil(distance / spacing)),
            from = lastStroke || p;
        for (let j = 1; j <= n; j++) {
            const t = j / n;
            strokeChanged =
                stroke(
                    f,
                    brushType,
                    from.u + (p.u - from.u) * t,
                    from.v + (p.v - from.v) * t,
                    radius(),
                    ((lastStroke ? 0.62 : 1) * +$('strength').value) / 100,
                    +$('level').value,
                ) || strokeChanged;
        }
        lastStroke = p;
        dirty = strokeChanged;
        if (dirty) {
            generation++;
            busy = true;
            $('climate-status').textContent = 'Terrain preview · release to apply';
            $('climate-status').dataset.state = 'pending';
        }
    }
    canvas.oncontextmenu = (e) => e.preventDefault();
    canvas.onpointerdown = (e) => {
        if (!wx || pointer || flightTime !== null || e.button > 2) return;
        const rotate = orbit || e.button !== 0 || e.shiftKey,
            p = rotate ? null : hit(e);
        if (!rotate && (!p || p.original)) return;
        pointer = {
            id: e.pointerId,
            rotate,
            x: e.clientX,
            y: e.clientY,
            snapshot: rotate ? null : copyTerrain(f),
        };
        canvas.setPointerCapture(e.pointerId);
        lastStroke = null;
        strokeChanged = false;
        if (!rotate) {
            paint(p);
            preview(p);
        }
    };
    canvas.onpointermove = (e) => {
        if (flightTime !== null || (pointer && pointer.id !== e.pointerId)) return;
        if (pointer?.rotate) {
            if (hover) preview(null);
            yaw -= (e.clientX - pointer.x) * 0.009;
            pitch = limit(pitch + (e.clientY - pointer.y) * 0.007, 0.26, 1.49);
            cameraView();
            pointer.x = e.clientX;
            pointer.y = e.clientY;
            return;
        }
        const p = hit(e);
        if (pointer) paint(p?.original ? null : p);
        preview(p);
    };
    function endStroke(e) {
        if (!pointer || e.pointerId !== pointer.id) return;
        if (!pointer.rotate && strokeChanged && e.type === 'pointercancel') {
            restore(f, pointer.snapshot);
            dirty = false;
            updateField();
        } else if (!pointer.rotate && strokeChanged) {
            f.version = (f.version || 0) + 1;
            updateField();
            putHistory(f.history, pointer.snapshot);
            f.future.length = 0;
            syncHistory();
        }
        pointer = null;
        lastStroke = null;
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && pointer) {
            endStroke({ pointerId: pointer.id, type: 'pointercancel' });
            preview(null);
        }
    });
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = endStroke;
    canvas.onpointerleave = () => {
        if (!pointer) preview(null);
    };
    canvas.addEventListener(
        'wheel',
        (e) => {
            e.preventDefault();
            const next = limit(zoom * Math.exp(-e.deltaY * 0.001), 0.55, 4);
            const rect = canvas.getBoundingClientRect();
            const target = new T.Vector3(
                2 * ((((e.clientX - rect.left) / rect.width) * (paired() ? 2 : 1)) % 1) - 1,
                1 - (2 * (e.clientY - rect.top)) / rect.height,
                0,
            ).unproject(camera);
            target.projectOnPlane(camera.getWorldDirection(new T.Vector3()));
            focus.lerp(target, 1 - zoom / next).clampLength(0, 7);
            zoom = next;
            cameraView();
            preview(null);
        },
        { passive: false },
    );
    enter();
    legend();
    let last = performance.now();
    renderer.setAnimationLoop((now) => {
        if (window.frameElement?.publish && !window.frameElement.parentElement.open) {
            last = now;
            return;
        }
        const dt = Math.min(0.12, Math.max(0, (now - last) / 1000));
        last = now;
        if (flightTime !== null) {
            needsRender = true;
            if (reviewing) {
                renderer.setScissorTest(false);
                flight.draw(1, canvas.clientWidth / canvas.clientHeight);
                return;
            }
            const duration = reducedMotion.matches ? 350 : 3400,
                p = (now - flightTime) / duration;
            if (p < 1) {
                renderer.setScissorTest(false);
                flight.draw(limit(p), canvas.clientWidth / canvas.clientHeight);
                return;
            }
            flightTime = null;
            swapped = !swapped;
            $('flight-title').hidden = true;
            document.querySelector('aside').inert = false;
            document.querySelector('.brush-dock').inert = false;
            enter();
        }
        if (!paused) {
            simTime += dt * speed;
            if (playback) {
                elapsed += dt * speed;
                if (elapsed >= 2.4) setMonth((month + 1) % 12);
            }
        }
        const nextHour = (12 + Math.floor(simTime / 1.5) * 0.5) % 24;
        if (!wx || !baseWx) return;
        if (dirty && pointer) {
            needsRender = true;
            run.update(f, wx, layer, view === 'delta' ? baseWx : null);
            dirty = false;
        }
        if (!pointer && !busy && nextHour !== hour) {
            const advance = nextHour !== hour;
            hour = nextHour;
            updateField(advance);
            preview(hover);
        }
        const movingWind = atmosphere.wind && !paused && !busy && view !== 'delta' && !reducedMotion.matches;
        if (!needsRender && renderedDetail === f.detailRevision && !movingWind) return;
        needsRender = false;
        renderedDetail = f.detailRevision;
        const split = division(),
            w = canvas.clientWidth,
            h = canvas.clientHeight,
            edge = Math.round(w * split);
        renderer.setScissorTest(split > 0);
        if (edge > 0) {
            before.group.visible = true;
            run.group.visible = false;
            brush.visible = false;
            weather.update(
                simTime,
                atmosphere.wind && !busy
                    ? { ...baseWx, width: f.width, depth: f.depth, sample: before.sample, density: zoom }
                    : null,
            );
            if (paired()) renderer.setViewport(0, 0, edge, h);
            renderer.setScissor(0, 0, edge, h);
            renderer.render(scene, camera);
        }
        before.group.visible = false;
        run.group.visible = true;
        if (edge < w) {
            if (split) renderer.setScissor(edge, 0, w - edge, h);
            if (paired()) renderer.setViewport(edge, 0, w - edge, h);
            brush.visible = !!hover && !hover.original && !orbit;
            weather.update(
                simTime,
                view === 'delta' || !atmosphere.wind || busy
                    ? null
                    : { width: f.width, depth: f.depth, wind: wx.wind, sample: run.sample, density: zoom },
            );
            renderer.render(scene, camera);
        }
        renderer.setScissorTest(false);
        if (paired()) renderer.setViewport(0, 0, w, h);
        startup.finish();
    });
}
start().catch((error) => {
    console.error(error);
    startup.fail('The terrain editor could not start. Check WebGL and retry.');
});
