// Keep the embedded workshop alive when returning to the globe.
const studioBridge = (() => {
    const dialog = $('studio-dialog'),
        result = $('studio-result');
    let frame,
        key,
        patches = [];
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
            frame = document.createElement('iframe');
            frame.title = 'Three-dimensional terrain editor';
            frame.selection = selection;
            frame.publish = publish;
            frame.src = './terraform.html?v=climate2';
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
        patches = [];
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
    function mesh(data, sea) {
        const { region, at, texture, height, cols, rows } = data;
        const source = basis(...region.anchor),
            dest = basis(...at);
        const W = Math.ceil(cols / 2),
            H = Math.ceil(rows / 2),
            vertices = [];
        for (let j = 0; j <= H; j++)
            for (let i = 0; i <= W; i++) {
                const u = i / W,
                    v = j / H;
                const n = basis(region.north - region.tall * v, region.west + region.span * u).n;
                const x = dot(n, source.right),
                    y = dot(n, source.up),
                    z = dot(n, source.n);
                const point = sea ? n : dest.n.map((a, k) => a * z + dest.right[k] * x + dest.up[k] * y);
                const elevation = sea ? 0 : height[Math.round(v * rows) * (cols + 1) + Math.round(u * cols)];
                vertices.push({ point, radius: 1 + (elevation * 8) / 6371000 });
            }
        let image = texture;
        if (sea) {
            image = cutoutCanvas(texture.width, texture.height);
            const ctx = image.getContext('2d');
            ctx.drawImage(texture, 0, 0);
            ctx.globalCompositeOperation = 'source-in';
            ctx.fillStyle = '#23546a';
            ctx.fillRect(0, 0, image.width, image.height);
        }
        return { W, H, vertices, levels: cutoutLevels(image), sea };
    }
    function publish(items, title, legend, credit) {
        dialog.close();
        islandStudy.endPick();
        endSelection();
        choose('satellite');
        pin = null;
        showPin();
        $('key').open = false;
        patches = items
            .filter((d) => d.at.some((v, i) => v !== d.region.anchor[i]))
            .map((d) => mesh(d, true))
            .concat(items.map((d) => mesh(d, false)));
        const { at, region } = items.at(-1);
        fly(...at, clamp(Math.max(region.span, region.tall) / 31, 0.028, 1.4));
        result.querySelector('strong').textContent = title;
        result
            .querySelector('.map-key')
            .replaceChildren(...Array.from(legend.childNodes, (n) => document.importNode(n, true)));
        const note = result.querySelector('small');
        note.textContent = 'Simulated snapshot';
        if (credit.firstChild) {
            note.append(document.createElement('br'), document.importNode(credit.firstChild, true));
        }
        result.hidden = false;
        document.body.classList.add('studio-result');
        dirty = true;
    }
    function paint(v) {
        if (!patches.length) return false;
        const { ctx, w, h } = setupSurface(ink);
        vectorNeighbourhood(ctx, v);
        for (const patch of patches) {
            const points = patch.vertices.map(({ point, radius }) => {
                const z = dot(point, v.n),
                    scale = (v.f * radius) / (v.d - radius * z);
                return [
                    v.cx + scale * dot(point, v.right),
                    v.cy - scale * dot(point, v.up),
                    radius * z,
                    z * v.d >= 1,
                ];
            });
            drawCutout(ctx, w, h, points, patch.W, patch.H, patch.levels, !patch.sea);
        }
        return true;
    }
    return { show, clear, region, paint };
})();
