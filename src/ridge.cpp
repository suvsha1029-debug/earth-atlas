// zig c++ -target wasm32-freestanding -O3 -nostdlib -ffp-contract=off -Wl,--no-entry -Wl,--strip-all -Wl,--export=ridge -Wl,--export=__heap_base -o ridge.wasm ridge.cpp
// A signed height contrast along a local wind transect. Distances are km.
static double sample(const float* h, int w, int rows, double x, double y) {
    if (x < 0 || y < 0 || x >= w-1 || y >= rows-1) return 0;
    int c = int(x), r = int(y);
    double u = x-c, v = y-r;
    const float* p = h + r*w+c;
    return (p[0]*(1-u)+p[1]*u)*(1-v) + (p[w]*(1-u)+p[w+1]*u)*v;
}

extern "C" double ridge(const float* h, int w, int rows, double x, double y, double dx, double dy) {
    double contrast = 0;
    for (int i=0; i<24; ++i) {
        double d = (i+0.5)*12.5;
        double weight = (1-d/300)*(1-d/300);
        contrast += weight*(sample(h,w,rows,x+d*dx,y+d*dy) - sample(h,w,rows,x-d*dx,y-d*dy));
    }
    return contrast/8;
}
