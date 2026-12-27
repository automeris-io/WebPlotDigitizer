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

// Build a Set of pixel indices for a W×H image where pixel (x, y) is at index y*W + x.
function makePixelSet(pixels, width) {
    const s = new Set();
    pixels.forEach(([x, y]) => s.add(y * width + x));
    return s;
}

QUnit.module("AveragingWindowCore tests");

QUnit.test("single pixel - returns one point at pixel center", function(assert) {
    const eps = 1e-10;
    const W = 10,
        H = 10;
    const binaryData = makePixelSet([
        [5, 3]
    ], W);
    const ds = new wpd.Dataset();
    const core = new wpd.AveragingWindowCore(binaryData, H, W, 0.4, 0.4, ds);
    core.run();
    assert.equal(ds.getCount(), 1, "one output point for one input pixel");
    const pt = ds.getPixel(0);
    assert.ok(Math.abs(pt.x - 5.5) < eps, "x = 5.5 (pixel center)");
    assert.ok(Math.abs(pt.y - 3.5) < eps, "y = 3.5 (pixel center)");
});

QUnit.test("empty binary data - no output points", function(assert) {
    const W = 10,
        H = 10;
    const binaryData = new Set();
    const ds = new wpd.Dataset();
    const core = new wpd.AveragingWindowCore(binaryData, H, W, 2, 2, ds);
    core.run();
    assert.equal(ds.getCount(), 0, "empty input → empty output");
});

QUnit.test("single horizontal line - dx < column spacing keeps separate points", function(assert) {
    const eps = 1e-6;
    // 5×3 image. Row y=1 (all 5 columns). dx=0.4, dy=0.4 → no merging across columns.
    const W = 5,
        H = 3;
    const pixels = [];
    for (let x = 0; x < W; x++) pixels.push([x, 1]);
    const binaryData = makePixelSet(pixels, W);
    const ds = new wpd.Dataset();
    const core = new wpd.AveragingWindowCore(binaryData, H, W, 0.4, 0.4, ds);
    core.run();
    assert.equal(ds.getCount(), W, `${W} columns → ${W} output points`);
    // All y-values should be at y=1.5 (pixel center)
    for (let i = 0; i < ds.getCount(); i++) {
        const pt = ds.getPixel(i);
        assert.ok(Math.abs(pt.y - 1.5) < eps, `point ${i} y ≈ 1.5`);
    }
});

QUnit.test("two parallel horizontal lines - distinct y values per column", function(assert) {
    // 4×5 image. Rows y=1 and y=3. dx=0.4, dy=0.4.
    // Each column gets 2 blobs → 8 points total.
    const W = 4,
        H = 5;
    const pixels = [];
    for (let x = 0; x < W; x++) {
        pixels.push([x, 1]);
        pixels.push([x, 3]);
    }
    const binaryData = makePixelSet(pixels, W);
    const ds = new wpd.Dataset();
    const core = new wpd.AveragingWindowCore(binaryData, H, W, 0.4, 0.4, ds);
    core.run();
    assert.equal(ds.getCount(), 2 * W, "2 rows × 4 cols = 8 points");

    // Collect unique y-values: should contain 1.5 and 3.5
    const ys = new Set();
    for (let i = 0; i < ds.getCount(); i++) {
        ys.add(Math.round(ds.getPixel(i).y * 10) / 10);
    }
    assert.true(ys.has(1.5), "y=1.5 present (row 1 centers)");
    assert.true(ys.has(3.5), "y=3.5 present (row 3 centers)");
});

QUnit.test("large dx merges adjacent column points", function(assert) {
    // 6×3 image, row y=1, all 6 columns. dx=5 means xStep=5.
    // Starting from x=0.5, all points within |newX - 0.5| ≤ 5 and within inRange cutoff
    // get merged into fewer output points.
    const W = 6,
        H = 3;
    const pixels = [];
    for (let x = 0; x < W; x++) pixels.push([x, 1]);
    const binaryData = makePixelSet(pixels, W);
    const ds = new wpd.Dataset();
    const core = new wpd.AveragingWindowCore(binaryData, H, W, 5, 5, ds);
    core.run();
    // With dx=5, many points get merged; output count should be less than W
    assert.ok(ds.getCount() < W, `merged output (${ds.getCount()}) < ${W} input columns`);
});

QUnit.test("dataset is cleared before run", function(assert) {
    const W = 5,
        H = 3;
    const ds = new wpd.Dataset();
    // Pre-populate the dataset with a stale point
    ds.addPixel(999, 999);
    assert.equal(ds.getCount(), 1, "stale point exists before run");

    const binaryData = makePixelSet([
        [2, 1]
    ], W);
    const core = new wpd.AveragingWindowCore(binaryData, H, W, 0.4, 0.4, ds);
    core.run();
    assert.equal(ds.getCount(), 1, "stale point cleared; only new point present");
    const pt = ds.getPixel(0);
    assert.ok(Math.abs(pt.x - 2.5) < 1e-10, "new point is at x=2.5");
});

QUnit.test("non-positive step sizes and dense masks stay fast (#499)", function(assert) {
    const W = 200,
        H = 200;
    const m = new wpd.Mask(W, H);
    for (let i = 0; i < W * H; i++) {
        m.add(i);
    }
    const ds = new wpd.Dataset();
    const t0 = performance.now();
    new wpd.AveragingWindowCore(m, H, W, 0, 0, ds).run();
    const ms = performance.now() - t0;
    assert.ok(ds.getCount() > 0, "non-positive dx/dy falls back cleanly");
    assert.ok(ms < 500, `dense 200x200 mask finished in ${Math.round(ms)} ms`);

    // BlobDetectorAlgo on a filled 100x100 square computes exact area, centroid and moment
    const bW = 100,
        bH = 100;
    const bm = new wpd.Mask(bW, bH);
    for (let y = 10; y < 20; y++) {
        for (let x = 30; x < 40; x++) {
            bm.add(y * bW + x);
        }
    }
    const ad = new wpd.AutoDetectionData();
    ad.imageWidth = bW;
    ad.imageHeight = bH;
    ad.binaryData = bm;
    const bds = new wpd.Dataset();
    const blobAlgo = new wpd.BlobDetectorAlgo();
    blobAlgo.setParams({
        minDia: 0,
        maxDia: 5000
    });
    blobAlgo.run(ad, bds, new wpd.ImageAxes());
    assert.equal(bds.getCount(), 1, "one 10x10 blob");
    const bpt = bds.getPixel(0);
    assert.ok(Math.abs(bpt.x - 35) < 1e-6 && Math.abs(bpt.y - 15) < 1e-6, "centroid at (35, 15)");
    assert.equal(bpt.metadata.area, 100, "area = 100");
    // sum of (x - 34.5)^2 + (y - 14.5)^2 over 10x10 grid = 2 * 10 * (10*(10^2-1)/12) = 1650
    assert.ok(Math.abs(bpt.metadata.moment - 1650) < 1e-6, "moment = 1650");
});
