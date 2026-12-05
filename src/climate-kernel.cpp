// Freestanding C++17. Build from src with Zig 0.14.1 or a wasm32-capable Clang:
// zig c++ -target wasm32-freestanding -std=c++17 -O3 -nostdlib -ffp-contract=off -Wl,--no-entry -Wl,--export=climate_row -Wl,--export=__heap_base -o climate-kernel.wasm climate-kernel.cpp
static double limit(double x, double lo = 0, double hi = 1) {
    return x < lo ? lo : x > hi ? hi : x;
}

// Each row carries moisture downwind. The input and output planes are laid out
// by climate-wasm.js. Keep Float32 rounding at the same points as the JS model.
extern "C" void climate_row(float* grid, const unsigned char* land, const double* longitude,
                            double* sums, int cells, int start, int width, int wind,
                            double axis, double offset, double weight, double season, double supply,
                            double marine, double wet_season, double summer, double phase, int days) {
    const float *height = grid, *forest = height + cells, *lake = forest + cells;
    float *temp = grid + 3*cells, *rain = temp + cells, *liquid = rain + cells,
          *amplitude = liquid + cells, *snow = amplitude + cells, *veg = snow + cells,
          *cover = veg + cells, *flow = cover + cells;
    double moisture = supply, previous = 0;
    for (int k = 0; k < width; ++k) {
        const int c = wind > 0 ? k : width - 1 - k, i = start + c;
        const double z = height[i], sine = limit(axis + offset * longitude[c], -1, 1);
        const double air = 29 - 52 * (1 - __builtin_sqrt(1 - sine*sine)) + season*sine;
        if (!land[i]) {
            moisture += (supply - moisture) * 0.09;
            previous = 0;
            temp[i] = air - 0.006*z;
            rain[i] = moisture * 0.3;
            liquid[i] = amplitude[i] = snow[i] = veg[i] = cover[i] = flow[i] = 0;
            continue;
        }
        const double rise = limit((z - previous)/850, -1, 2);
        const double up = rise > 0 ? rise : 0, down = rise < 0 ? rise : 0;
        const double wet = lake[i], trees = forest[i];
        const double fall = limit(moisture*(0.35 + 1.35*up) + 0.13*wet + 0.1*trees);
        const double range = limit(15 - 6*marine - 4*trees - 6*wet - 4*fall + summer, 2, 20);
        const double daily = phase*range/2, mean = air - 0.0062*z - 1.8*trees - 0.8*wet;
        temp[i] = mean + daily;
        rain[i] = limit(fall + 0.2*down);
        const double precip = double(rain[i])*days*13*wet_season;
        snow[i] = precip * limit((2 - mean)/4);
        liquid[i] = precip > snow[i] ? precip - snow[i] : 0;
        amplitude[i] = range;
        cover[i] = trees*100;
        const double warmth = limit((mean+3)/16) * limit((48-mean)/15);
        const double water = limit(precip/(32 + 2.6*(mean > 0 ? mean : 0)));
        veg[i] = 100*limit(1-wet*2)*warmth*(trees + (1-trees)*water);
        flow[i] = limit((5-1.2*summer+2*marine+z/1900)*(1-0.26*trees-0.21*up), 1, 16);
        const double metrics[] = {z, temp[i], liquid[i], amplitude[i], snow[i], veg[i], cover[i], flow[i]};
        for (int j = 0; j < 8; ++j) sums[j] += weight*metrics[j];
        if (snow[i] > 0) sums[8] += weight;
        sums[9] += weight;
        sums[10] += weight*rain[i];
        sums[11] += weight*limit(1-__builtin_fabs(temp[i]-daily-20)/32)*limit(0.5+rain[i])
                  * limit(1-0.8*wet)*(0.65+0.35*trees);
        moisture = limit(moisture + ((0.45+0.35*marine)*wet_season-moisture)*0.018
                         - fall*0.075 + 0.016*trees + 0.12*wet, 0.035, 1);
        previous = z;
    }
}
