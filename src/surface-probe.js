// Shared spherical coordinates and terrain-cell readout for both views.
const rad = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
    wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const unit = (a) => {
    const len = Math.hypot(...a);
    return a.map((x) => x / len);
};
function basis(lat, lon) {
    const a = lat * rad,
        b = lon * rad,
        c = Math.cos(a),
        s = Math.sin(a),
        x = Math.cos(b),
        y = Math.sin(b);
    return { n: [c * x, c * y, s], right: [-y, x, 0], up: [-s * x, -s * y, c] };
}
function angles(p) {
    return [Math.asin(clamp(p[2], -1, 1)) / rad, Math.atan2(p[1], p[0]) / rad];
}
function coordinates(lat, lon) {
    return (
        Math.abs(lat).toFixed(2) +
        '° ' +
        (lat < 0 ? 'S' : 'N') +
        ' · ' +
        Math.abs(lon).toFixed(2) +
        '° ' +
        (lon < 0 ? 'W' : 'E')
    );
}
const surfaceProbe = (() => {
    // Change between the two tangent frames using the same rigid rotation as the mesh.
    function transport(point, from, to) {
        if (from[0] === to[0] && from[1] === to[1]) return point;
        const a = basis(...from),
            b = basis(...to),
            n = basis(...point).n;
        const x = dot(n, a.right),
            y = dot(n, a.up),
            z = dot(n, a.n);
        return angles(b.n.map((k, i) => z * k + x * b.right[i] + y * b.up[i]));
    }
    const source = (f, i) => [
        f.region.north - (Math.floor(i / (f.cols + 1)) / f.rows) * f.region.tall,
        wrap(f.region.west + ((i % (f.cols + 1)) / f.cols) * f.region.span),
    ];
    const box = document.getElementById('surface-probe');
    const title = document.createElement('strong'),
        table = document.createElement('table');
    box.append(title, table);
    const rows = ['Location', 'Latitude', 'Longitude', 'Elevation', 'Air temp.'].map((label) => {
        const row = table.insertRow();
        const head = document.createElement('th');
        head.scope = 'row';
        head.textContent = label;
        row.append(head);
        row.insertCell();
        row.insertCell();
        return row;
    });
    function show(label, from, to, elevations, temperatures) {
        const coord = (v, a, b) => Math.abs(v).toFixed(2) + '° ' + (v < 0 ? a : b);
        const number = (v, places, unit) => (Number.isFinite(v) ? v.toFixed(places) + unit : '—');
        const values = [
            to ? ['Original', 'Current'] : ['At cursor'],
            [from, to].filter(Boolean).map((p) => coord(p[0], 'S', 'N')),
            [from, to].filter(Boolean).map((p) => coord(p[1], 'W', 'E')),
            elevations.map((v) => number(v, 0, ' m')),
            temperatures.map((v) => number(v, 1, ' °C')),
        ];
        if (title.textContent !== label) title.textContent = label;
        for (let i = 0; i < rows.length; i++) {
            const cells = rows[i].cells;
            cells[2].hidden = !to;
            for (const [j, text] of values[i].entries()) {
                if (cells[j + 1].textContent !== text) cells[j + 1].textContent = text;
            }
        }
        box.hidden = false;
    }
    function terrain(f, i, at, base, modified, period) {
        const original = source(f, i);
        show(
            f.region.name + ' · ' + period,
            original,
            transport(original, f.region.anchor, at),
            [f.original.height[i], f.height[i]],
            [base?.temp[i], modified?.temp[i]],
        );
    }
    return {
        source,
        transport,
        show,
        terrain,
        hide: () => {
            box.hidden = true;
        },
    };
})();
