/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

QUnit.module("Image analysis tests");

// A white w x h image; paint(x, y) returns a gray level or null for white.
function analysisImage(w, h, paint) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const v = paint ? paint(x, y) : null;
            const g = v == null ? 255 : v;
            const i = 4 * (y * w + x);
            data[i] = data[i + 1] = data[i + 2] = g;
            data[i + 3] = 255;
        }
    }
    return {
        width: w,
        height: h,
        data: data
    };
}

// Gray level of a disk of radius r at (cx, cy), anti-aliased by 4x4
// supersampling, on white.
function disk(cx, cy, r) {
    return (x, y) => {
        let inside = 0;
        for (let a = 0; a < 4; a++) {
            for (let b = 0; b < 4; b++) {
                const dx = x + (a + 0.5) / 4 - cx,
                    dy = y + (b + 0.5) / 4 - cy;
                inside += dx * dx + dy * dy <= r * r ? 1 : 0;
            }
        }
        return inside ? Math.round(255 * (1 - inside / 16)) : null;
    };
}

QUnit.test("bilinear samples and profiles", function(assert) {
    const IA = wpd.imageAnalysis;
    // a horizontal ramp: pixel x has value 10 x
    const img = analysisImage(20, 5, (x) => 10 * x);
    assert.equal(IA.sample(img, 3.5, 2.5), 30, "pixel center");
    assert.equal(IA.sample(img, 4, 2.5), 35, "halfway between centers");
    assert.equal(IA.sample(img, -5, 2.5), 0, "outside: the edge pixel");
    const prof = IA.profile(img, [
        [2.5, 2.5],
        [12.5, 2.5]
    ]);
    assert.deepEqual(prof.distance, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(prof.value.map(Math.round), [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);

    // a polyline: distances continue across the corner
    const poly = IA.profile(img, [
        [2.5, 0.5],
        [2.5, 3.5],
        [6.5, 3.5]
    ]);
    assert.equal(poly.distance.length, 8, "3 + 4 steps and the start");
    assert.equal(poly.distance[7], 7);
    assert.equal(Math.round(poly.value[7]), 60);

    // a 1-px dark line across a wide profile is averaged in
    const stripe = analysisImage(20, 9, (x, y) => (y === 4 ? 0 : null));
    const thin = IA.profile(stripe, [
        [10.5, 0.5],
        [10.5, 8.5]
    ], {
        width: 1
    });
    assert.equal(Math.min.apply(null, thin.value), 0, "crosses the line");
    const wide = IA.profile(stripe, [
        [0.5, 4.5],
        [19.5, 4.5]
    ], {
        width: 5
    });
    assert.equal(Math.round(wide.value[5]), 204, "1 of 5 rows is black: 255 * 4 / 5");
});

QUnit.test("regions and statistics", function(assert) {
    const IA = wpd.imageAnalysis;
    const square = [
        [2, 2],
        [12, 2],
        [12, 7],
        [2, 7]
    ];
    const region = IA.polygonRegion(square, 20, 10);
    let n = 0;
    region.data.forEach(v => n += v);
    assert.equal(n, 50, "10 x 5 pixels inside");
    assert.equal(IA.polygonArea(square), 50);
    assert.equal(IA.polylineLength(square, true), 30);

    // left half black, right half white inside the square
    const img = analysisImage(20, 10, (x) => (x < 7 ? 0 : null));
    const st = IA.regionStats(img, region);
    assert.equal(st.count, 50);
    assert.equal(st.min, 0);
    assert.equal(st.max, 255);
    assert.equal(st.mean, 127.5);
    assert.ok(Math.abs(st.sd - 127.5 * Math.sqrt(50 / 49)) < 1e-9, "sample SD");
    assert.equal(st.sum, 25 * 255);

    const clipped = IA.polygonRegion([
        [-5, -5],
        [5, -5],
        [5, 5],
        [-5, 5]
    ], 20, 10);
    assert.equal(clipped.width * clipped.height, 25, "clipped to the image");

    const e = IA.ellipseGeometry([10, 0], [0, 5]);
    assert.ok(Math.abs(e.area - Math.PI * 50) < 1e-9);
    assert.ok(Math.abs(e.perimeter - 48.442) < 0.01, "Ramanujan");
});

QUnit.test("Otsu threshold and components", function(assert) {
    const IA = wpd.imageAnalysis;
    const hist = new Float64Array(256);
    hist[40] = 100;
    hist[200] = 300;
    const tOtsu = IA.otsu(hist);
    assert.ok(tOtsu >= 40 && tOtsu < 200, "between the two levels: " + tOtsu);

    // two blobs touching diagonally are one 8-connected component
    const mask = new Uint8Array([
        1, 1, 0, 0, 0,
        1, 1, 0, 0, 0,
        0, 0, 1, 0, 1,
        0, 0, 0, 0, 1
    ]);
    const cc = IA.components(mask, 5, 4);
    assert.equal(cc.components.length, 2);
    assert.equal(cc.components[0].area, 5);
    assert.equal(cc.components[1].area, 2);
});

QUnit.test("particle shapes: disks, squares and a rod", function(assert) {
    const IA = wpd.imageAnalysis;
    const d1 = disk(30, 30, 12),
        d2 = disk(80, 40, 6);
    const img = analysisImage(160, 80, (x, y) => {
        const v = d1(x, y);
        if (v != null) return v;
        const w = d2(x, y);
        if (w != null) return w;
        if (x >= 110 && x < 130 && y >= 10 && y < 30) return 0; // 20 x 20 square
        if (x >= 20 && x < 140 && y >= 60 && y < 64) return 0; // 120 x 4 rod
        return null;
    });
    const res = IA.analyzeParticles(img, {
        minArea: 5
    });
    assert.equal(res.particles.length, 4);
    const [big, rod, small, sq] = [
        res.particles.find(p => Math.abs(p.cx - 30) < 1),
        res.particles.find(p => p.cy > 55),
        res.particles.find(p => Math.abs(p.cx - 80) < 1),
        res.particles.find(p => p.cx > 105 && p.cy < 35)
    ];
    const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, msg + ': ' + a + ' vs ' + b);
    near(big.area, Math.PI * 144, 20, "disk area");
    near(big.diameter, 24, 0.5, "equivalent diameter");
    near(big.perimeter, 2 * Math.PI * 12, 1, "disk perimeter");
    assert.ok(big.circularity > 0.9, "a disk is round: " + big.circularity);
    near(big.feretMax, 24, 0.5, "disk Feret max");
    near(big.feretMin, 24, 0.5, "disk Feret min");
    near(big.cx, 30, 0.05, "centroid x");
    near(big.cy, 30, 0.05, "centroid y");
    near(small.diameter, 12, 0.5, "small disk");

    assert.equal(sq.area, 400);
    near(sq.feretMax, 20 * Math.SQRT2, 1, "square diagonal (corners cut by half a pixel)");
    near(sq.feretMin, 20, 0.1, "square width");
    near(sq.perimeter, 80, 2.5, "square perimeter (corners cut by half a pixel)");

    assert.equal(rod.area, 480);
    near(rod.feretMax, 120, 0.2, "rod length");
    near(rod.feretMin, 4, 0.1, "rod width");
    assert.ok(rod.circularity < 0.4, "a rod is not round");
    assert.ok(rod.outline.length > 8, "outline polygon");

    // the outline encloses about the particle's area
    near(IA.polygonArea(sq.outline), 400, 25, "outline area");

    // size filter and edge exclusion
    assert.equal(IA.analyzeParticles(img, {
        minArea: 300
    }).particles.length, 3);
    const edge = analysisImage(40, 40, (x, y) => (x < 5 && y > 10 && y < 20) || (x > 20 && x < 30 && y > 20 && y < 30) ? 0 : null);
    assert.equal(IA.analyzeParticles(edge, {}).particles.length, 2);
    assert.equal(IA.analyzeParticles(edge, {
        excludeEdges: true
    }).particles.length, 1, "the one on the left edge is left out");

    // light particles on a dark background, inside a region
    const inv = analysisImage(40, 40, (x, y) => (x > 10 && x < 20 && y > 10 && y < 20) || (x > 25 && y > 25 && x < 35 && y < 35) ? 230 : 20);
    const inRegion = IA.analyzeParticles(inv, {
        polarity: 'light',
        region: IA.polygonRegion([
            [0, 0],
            [22, 0],
            [22, 22],
            [0, 22]
        ], 40, 40)
    });
    assert.equal(inRegion.particles.length, 1);
    assert.equal(inRegion.particles[0].area, 81);
    near(inRegion.particles[0].cx, 15.5, 1e-9, "image coordinates");
});

QUnit.test("scale bar detection to a fraction of a pixel", function(assert) {
    const IA = wpd.imageAnalysis;
    // a micrograph-like image: noise-free gray texture with blobs, and a
    // white bar from x = 150.3 to 250.0 (99.7 px), 6 px thick, on a dark
    // label box in the lower right corner
    const x0 = 150.3,
        x1 = 250.0;
    const img = analysisImage(300, 200, (x, y) => {
        if (y >= 170 && y < 176) {
            const cover = Math.max(0, Math.min(x + 1, x1) - Math.max(x, x0));
            if (cover > 0) {
                return Math.round(20 + 235 * cover);
            }
        }
        if (x >= 140 && x < 260 && y >= 160 && y < 186) {
            return 20;
        }
        return 120 + Math.round(30 * Math.sin(x / 7) * Math.cos(y / 9));
    });
    const bar = IA.detectScaleBar(img);
    assert.ok(bar != null, "found");
    assert.equal(bar.polarity, 'light');
    assert.ok(Math.abs(bar.length - 99.7) < 0.1, "length " + bar.length);
    assert.ok(Math.abs(bar.x0 - x0) < 0.1, "left end " + bar.x0);
    assert.equal(bar.thickness, 6);
    assert.equal(bar.y, 173);

    // a dark bar on white
    const dark = analysisImage(300, 200, (x, y) => (y >= 180 && y < 184 && x >= 20 && x < 80 ? 0 : null));
    const b2 = IA.detectScaleBar(dark);
    assert.equal(b2.polarity, 'dark');
    assert.ok(Math.abs(b2.length - 60) < 0.05, "length " + b2.length);

    assert.equal(IA.detectScaleBar(analysisImage(100, 100, disk(50, 50, 20))), null, "no bar");
});
