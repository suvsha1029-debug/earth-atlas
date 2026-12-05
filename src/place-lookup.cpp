// zig c++ -target wasm32-freestanding -O3 -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--export=lookup -Wl,--export=__heap_base -o place-lookup.wasm place-lookup.cpp
// A packed polygon has a bounding box followed by delta-encoded closed rings.
// Test even/odd crossing parity across all rings so interior holes stay empty.
static bool contains(const int* data, int rings, int x, int y) {
    bool inside = false;
    while (rings--) {
        int count = *data++;
        int first_x = *data++, first_y = *data++, ax = first_x, ay = first_y;
        for (int i = 1; i <= count; ++i) {
            int bx = first_x, by = first_y;
            if (i < count) {
                bx = ax + *data++;
                by = ay + *data++;
            }
            if ((ay > y) != (by > y)) {
                long long cross = (long long)(bx-ax)*(y-ay) - (long long)(by-ay)*(x-ax);
                if (cross == 0) return true;
                if ((cross > 0) == (by > ay)) inside = !inside;
            } else if (ay == y && by == y && ((ax <= x && x <= bx) || (bx <= x && x <= ax))) {
                return true;
            }
            ax = bx;
            ay = by;
        }
    }
    return inside;
}

extern "C" void lookup(const int* data, int words, int x, int y, int* ids) {
    const int* end = data + words;
    int owner = -1;
    ids[0] = ids[1] = ids[2] = -1;
    for (auto p = data; p < end; p += p[0]) {
        const int kind = p[1];
        if (kind && owner < 0) break;
        if (ids[kind] >= 0 || (kind == 1 && p[2] != owner)) continue;
        if (x < p[4] || y < p[5] || x > p[6] || y > p[7]) continue;
        if (contains(p+9, p[8], x, y)) {
            ids[kind] = p[3];
            if (kind == 0) owner = p[2];
        }
    }
}
