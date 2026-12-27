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

QUnit.module("Bar extraction algorithm tests");
QUnit.test("Linear axis, vertical", function(assert) {

    // calibrate bar axes
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 89, "0", "0"); // P1
    calib.addPoint(0, 0, "0", "20"); // P2
    const barAxes = new wpd.BarAxes();
    barAxes.calibrate(calib, false, false);
    const orientation = barAxes.getOrientation();
    assert.equal(orientation.axes, "Y", "Orientation axes");
    assert.equal(orientation.direction, "increasing", "Orientation direction");
    assert.equal(orientation.angle, 90, "Orientation angle");

    // create dummy data
    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    // three bars, two positive, one negative
    for (let x = 10; x < 20; x++) {
        for (let y = 89; y >= 12; y--) {
            const index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    for (let x = 30; x < 50; x++) {
        for (let y = 97; y >= 88; y--) {
            const index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    for (let x = 60; x < 80; x++) {
        for (let y = 79; y >= 20; y--) {
            const index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    const algo = new wpd.BarExtractionAlgo();
    algo.setParams({
        delVal: 1
    });
    const ds = new wpd.Dataset();
    algo.run(autodetection, ds, barAxes);
    assert.equal(ds.getCount(), 3, "Dataset size");
    const pt1 = ds.getPixel(0);
    assert.equal(pt1.metadata["label"], "Bar0", "pt1 label");
    assert.equal(pt1.x, 15, "pt1 x");
    assert.equal(pt1.y, 12, "pt1 y: the bar's top edge");

    const pt2 = ds.getPixel(1);
    assert.equal(pt2.metadata["label"], "Bar1", "pt2 label");
    assert.equal(pt2.x, 40, "pt2 x");
    assert.equal(pt2.y, 98, "pt2 y: the bottom edge of the bar below zero");

    const pt3 = ds.getPixel(2);
    assert.equal(pt3.metadata["label"], "Bar2", "pt3 label");
    assert.equal(pt3.x, 70, "pt3 x");
    assert.equal(pt3.y, 20, "pt3 y");
});


QUnit.test("Linear axis, horizontal", function(assert) {

    // calibrate bar axes
    const calib = new wpd.Calibration(2);
    calib.addPoint(10, 5, "0", "0"); // P1
    calib.addPoint(99, 5, "0", "20"); // P2
    const barAxes = new wpd.BarAxes();
    barAxes.calibrate(calib, false, false);
    const orientation = barAxes.getOrientation();
    assert.equal(orientation.axes, "X", "Orientation axes");
    assert.equal(orientation.direction, "increasing", "Orientation direction");
    assert.equal(orientation.angle, 0, "Orientation angle");

    // create dummy data
    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    // two bars, one positive, one negative
    for (let y = 10; y < 20; y++) {
        for (let x = 5; x <= 12; x++) {
            const index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    for (let y = 30; y < 50; y++) {
        for (let x = 11; x <= 56; x++) {
            const index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    const algo = new wpd.BarExtractionAlgo();
    algo.setParams({
        delVal: 1
    });
    const ds = new wpd.Dataset();
    algo.run(autodetection, ds, barAxes);
    assert.equal(ds.getCount(), 2, "Dataset size");
    const pt1 = ds.getPixel(0);
    assert.equal(pt1.metadata["label"], "Bar0", "pt1 label");
    assert.equal(pt1.x, 5, "pt1 x");
    assert.equal(pt1.y, 15, "pt1 y");

    const pt2 = ds.getPixel(1);
    assert.equal(pt2.metadata["label"], "Bar1", "pt2 label");
    assert.equal(pt2.x, 57, "pt2 x");
    assert.equal(pt2.y, 40, "pt2 y");
});


function barMask(W, H, rects) {
    const m = new wpd.Mask(W, H);
    for (const [x0, y0, x1, y1] of rects) {
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                m.add(y * W + x);
            }
        }
    }
    return m;
}

const barValues = (res, base) => res.bars.map(b => base - b.far);

QUnit.test("bar finder: legend swatch, error bars and an axis line of the bar color", function(assert) {
    const W = 400,
        H = 300,
        B = 250;
    const heights = [100, 150, 80, 120];
    const rects = heights.map((h, i) => [40 + i * 80, B - h, 90 + i * 80, B]);
    // a legend swatch, error bars (stem and cap) and the x axis line
    rects.push([300, 10, 320, 20]);
    heights.forEach((h, i) => {
        rects.push([64 + i * 80, B - h - 20, 66 + i * 80, B - h]);
        rects.push([58 + i * 80, B - h - 21, 72 + i * 80, B - h - 19]);
    });
    rects.push([0, B, W, B + 2]);
    const res = wpd.barFinder.find({
        mask: barMask(W, H, rects),
        width: W,
        height: H,
        baseline: B
    });
    assert.deepEqual(barValues(res, B), heights);
    assert.deepEqual(res.bars.map(b => b.center), [65, 145, 225, 305]);
    assert.deepEqual(res.line, {
        v0: 250,
        v1: 252
    }, "the axis line");
    // no baseline given (log axes): the line gives it
    const noBase = wpd.barFinder.find({
        mask: barMask(W, H, rects),
        width: W,
        height: H,
        baseSide: 1
    });
    assert.deepEqual(barValues(noBase, B), heights);
});

QUnit.test("bar finder: equal neighbors, negative bars, horizontal bars", function(assert) {
    const W = 400,
        H = 300,
        B = 150;
    const eq = wpd.barFinder.find({
        mask: barMask(W, H, [0, 1, 2, 3, 4, 5].map(i => [40 + i * 25, B - 100, 60 + i * 25, B])),
        width: W,
        height: H,
        baseline: B
    });
    assert.equal(eq.bars.length, 6, "5 px gaps keep equal bars apart");
    assert.equal(eq.histogram, null);
    const neg = wpd.barFinder.find({
        mask: barMask(W, H, [
            [40, B - 60, 90, B],
            [120, B, 170, B + 40],
            [200, B - 30, 250, B]
        ]),
        width: W,
        height: H,
        baseline: B
    });
    assert.deepEqual(barValues(neg, B), [60, -40, 30]);
    // horizontal bars: u = y, v = x, base at the left (x = 50)
    const hor = wpd.barFinder.find({
        mask: barMask(W, H, [
            [50, 20, 170, 40],
            [50, 60, 230, 80]
        ]),
        width: W,
        height: H,
        vertical: false,
        baseline: 50
    });
    assert.deepEqual(hor.bars.map(b => [b.center, b.far]), [
        [30, 170],
        [70, 230]
    ]);
});

QUnit.test("bar finder: histogram bins, empty bins and equal neighbors", function(assert) {
    const W = 400,
        H = 300,
        B = 250;
    // 30 px bins from x = 40: 50, 50, (empty), 80, 20
    const res = wpd.barFinder.find({
        mask: barMask(W, H, [
            [40, B - 50, 100, B],
            [130, B - 80, 160, B],
            [160, B - 20, 190, B]
        ]),
        width: W,
        height: H,
        baseline: B
    });
    assert.ok(res.histogram && Math.abs(res.histogram.period - 30) < 0.01, "bin width " + (res.histogram && res.histogram.period));
    assert.deepEqual(barValues(res, B).map(v => Math.round(v * 100) / 100), [50, 50, 0, 80, 20]);
    assert.deepEqual(res.bars.map(b => Math.round(b.center * 100) / 100), [55, 85, 115, 145, 175]);
    assert.ok(res.bars[2].empty, "the empty bin");
});

QUnit.test("bar finder: sub-pixel ends from anti-aliased pixels", function(assert) {
    // a bar whose top is at y = 100.4: pixel 100 is 60% covered
    const W = 60,
        H = 200,
        B = 180;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    const m = new wpd.Mask(W, H);
    const fg = [40, 80, 160];
    for (let y = 100; y < B; y++) {
        for (let x = 20; x < 40; x++) {
            const cover = y === 100 ? 0.6 : 1;
            const i = (y * W + x) * 4;
            for (let c = 0; c < 3; c++) {
                data[i + c] = Math.round(255 + cover * (fg[c] - 255));
            }
            m.add(y * W + x);
        }
    }
    const res = wpd.barFinder.find({
        mask: m,
        width: W,
        height: H,
        baseline: B,
        imageData: {
            data: data,
            width: W,
            height: H
        }
    });
    assert.equal(res.bars.length, 1);
    assert.ok(Math.abs(res.bars[0].far - 100.4) < 0.02, "top at " + res.bars[0].far);
});

QUnit.test("bar extraction: old projects' settings and log axes", function(assert) {
    const algo = new wpd.BarExtractionAlgo();
    algo.deserialize({
        algoType: "BarExtractionAlgo",
        delX: 30,
        delVal: 10
    });
    assert.deepEqual(algo.getParams(), {
        delVal: 1.5,
        minWidth: 2
    }, "the old coarse grouping is not reused");
    algo.setParams({
        delVal: 2,
        minWidth: 4
    });
    const again = new wpd.BarExtractionAlgo();
    again.deserialize(algo.serialize());
    assert.deepEqual(again.getParams(), {
        delVal: 2,
        minWidth: 4
    });
    // log axes have no zero: the base side decides
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 250, "0", "1");
    calib.addPoint(0, 50, "0", "100");
    const axes = new wpd.BarAxes();
    axes.calibrate(calib, true, false);
    assert.equal(wpd.BarExtractionAlgo.baselineOf(axes, true, 400, 300), null);
    const ad = new wpd.AutoDetectionData();
    ad.imageWidth = 400;
    ad.imageHeight = 300;
    ad.binaryData = barMask(400, 300, [
        [40, 150, 90, 250],
        [120, 50, 170, 250]
    ]);
    const ds = new wpd.Dataset();
    again.run(ad, ds, axes);
    assert.deepEqual([0, 1].map(i => Math.round(axes.pixelToData(ds.getPixel(i).x, ds.getPixel(i).y)[0])), [10, 100]);
});

// a bar chart with its frame, gray grid lines, black text and a legend
function barChartImage(drawBars) {
    const canvas = document.createElement('canvas');
    canvas.width = 500;
    canvas.height = 350;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 500, 350);
    ctx.strokeStyle = '#ccc';
    ctx.lineWidth = 1;
    for (let y = 60; y < 300; y += 60) {
        ctx.beginPath();
        ctx.moveTo(50, y + 0.5);
        ctx.lineTo(470, y + 0.5);
        ctx.stroke();
    }
    for (let x = 110; x < 470; x += 120) {
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 30);
        ctx.lineTo(x + 0.5, 300);
        ctx.stroke();
    }
    drawBars(ctx);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.strokeRect(50, 30, 420, 270);
    ctx.fillStyle = '#000';
    ctx.font = '13px sans-serif';
    ['Q1', 'Q2', 'Q3'].forEach((t, i) => ctx.fillText(t, 105 + i * 140, 318));
    return ctx.getImageData(0, 0, 500, 350);
}

function barAxes0to100() {
    // value 0 at y = 300, 100 at y = 30
    const calib = new wpd.Calibration(2);
    calib.addPoint(50, 300, "0", "0");
    calib.addPoint(50, 30, "0", "100");
    const axes = new wpd.BarAxes();
    axes.calibrate(calib, false, false);
    return axes;
}

function findAllOn(im, axes) {
    return wpd.barFinder.findAll({
        width: im.width,
        height: im.height,
        vertical: true,
        baseline: wpd.BarExtractionAlgo.baselineOf(axes, true, im.width, im.height),
        baseSide: 1,
        imageData: im,
        palette: wpd.colorAnalyzer.getPalette(im)
    });
}

QUnit.test("all colors: grouped bars, without a mask", function(assert) {
    const colors = ['#4c72b0', '#dd8452', '#55a868'];
    const values = [
        [40, 70, 55],
        [60, 30, 80],
        [25, 45, 35]
    ];
    const im = barChartImage((ctx) => {
        values.forEach((vals, k) => {
            ctx.fillStyle = colors[k];
            vals.forEach((v, c) => ctx.fillRect(80 + c * 140 + k * 27, 300 - 2.7 * v, 27, 2.7 * v));
            // a legend swatch
            ctx.fillRect(400, 40 + k * 14, 12, 8);
        });
    });
    const axes = barAxes0to100();
    const series = findAllOn(im, axes);
    assert.equal(series.length, 3, "three series (not the frame, grid or text)");
    assert.equal(series.slots, 3, "three categories");
    series.forEach((s, k) => {
        const ds = new wpd.Dataset();
        wpd.BarExtractionAlgo.writeBars(ds, axes, s.bars, true, s.baseline);
        const got = [0, 1, 2].map(i => Math.round(axes.pixelToData(ds.getPixel(i).x, ds.getPixel(i).y)[0] * 10) / 10);
        assert.deepEqual(got, values[k], colors[k]);
        assert.deepEqual([0, 1, 2].map(i => ds.getPixel(i).metadata.label), ['Bar0', 'Bar1', 'Bar2'],
            "labels by category, the same in every series");
        assert.deepEqual(ds.getMetadataKeys(), ['label'], "standing bars: no base/segment");
    });
});

QUnit.test("all colors: stacked bars get base and segment", function(assert) {
    const colors = ['#4c72b0', '#dd8452', '#55a868'];
    const segs = [
        [20, 30, 15],
        [25, 10, 30],
        [15, 35, 20]
    ];
    const im = barChartImage((ctx) => {
        const tops = [0, 0, 0];
        segs.forEach((vals, k) => {
            ctx.fillStyle = colors[k];
            vals.forEach((v, c) => {
                ctx.fillRect(90 + c * 140, 300 - 2.7 * (tops[c] + v), 60, 2.7 * v);
                tops[c] += v;
            });
        });
    });
    const axes = barAxes0to100();
    const meta = axes.getMetadata();
    meta.categories = ['Q1', 'Q2', 'Q3'];
    axes.setMetadata(meta);
    const series = findAllOn(im, axes);
    assert.deepEqual(series.map(s => s.layer), [0, 1, 2], "layers in order");
    series.forEach((s, k) => {
        const ds = new wpd.Dataset();
        wpd.BarExtractionAlgo.writeBars(ds, axes, s.bars, true, s.baseline);
        const rows = [0, 1, 2].map(i => ds.getPixel(i).metadata);
        assert.deepEqual(rows.map(m => m.label), ['Q1', 'Q2', 'Q3'], "category names");
        if (k === 0) {
            assert.deepEqual(ds.getMetadataKeys(), ['label'], "the bottom layer stands on the baseline");
        } else {
            assert.deepEqual(ds.getMetadataKeys(), ['label', 'base', 'segment']);
            assert.deepEqual(rows.map(m => Math.round(m.segment * 10) / 10), segs[k], "segments of " + colors[k]);
            assert.ok(rows.every(m => m.base > 0));
        }
    });
});

QUnit.test("category slots across series", function(assert) {
    const bar = (u0, u1) => ({
        u0: u0,
        u1: u1,
        width: u1 - u0
    });
    // two series side by side per category, then a lone bar of series 0
    const series = [{
        bars: [bar(10, 20), bar(50, 60), bar(90, 100)]
    }, {
        bars: [bar(20, 30), bar(60, 70)]
    }];
    assert.equal(wpd.barFinder.assignSlots(series), 3);
    assert.deepEqual(series[0].bars.map(b => b.slot), [0, 1, 2]);
    assert.deepEqual(series[1].bars.map(b => b.slot), [0, 1]);
    // one series with narrow gaps: every bar its own category
    const one = [{
        bars: [bar(10, 20), bar(21, 31), bar(32, 42)]
    }];
    assert.equal(wpd.barFinder.assignSlots(one), 3);
});

// bars drawn on a 400×300 white canvas, with a black frame (50..350,
// 20..250); value 0 at y = 250, 100 at y = 50
function strokedBars(draw) {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 400, 300);
    draw(ctx);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.strokeRect(50, 20, 300, 230);
    return ctx.getImageData(0, 0, 400, 300);
}

// pixels of a color, optionally only inside box [x0, y0, x1, y1)
function maskOfColor(im, rgb, distance, box) {
    const m = new wpd.Mask(im.width, im.height);
    const d = im.data;
    for (let i = 0; i < im.width * im.height; i++) {
        const x = i % im.width,
            y = Math.floor(i / im.width);
        if (box && (x < box[0] || y < box[1] || x >= box[2] || y >= box[3])) {
            continue;
        }
        if (Math.hypot(d[4 * i] - rgb[0], d[4 * i + 1] - rgb[1], d[4 * i + 2] - rgb[2]) <= distance) {
            m.add(i);
        }
    }
    return m;
}

// inside the frame, as a user's box mask would be
const INSIDE = [53, 23, 348, 252];

const STROKED = [
    [100, 40],
    [170, 75],
    [240, 55],
    [300, 20]
];

function findStroked(im, rgb, extra, box) {
    return wpd.barFinder.find(Object.assign({
        mask: maskOfColor(im, rgb, 60, box || INSIDE),
        width: im.width,
        height: im.height,
        vertical: true,
        baseline: 250,
        imageData: im
    }, extra || {}));
}

QUnit.test("outline bars", function(assert) {
    const im = strokedBars((ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        for (const [x, v] of STROKED) {
            ctx.strokeRect(x - 20, 250 - 2 * v, 40, 2 * v);
        }
    });
    const res = findStroked(im, [0, 0, 0]);
    assert.equal(res.bars.length, 4, "four bars");
    res.bars.forEach((b, k) => {
        assert.ok(Math.abs(b.center - STROKED[k][0]) <= 0.5, "center " + b.center);
        assert.ok(Math.abs(b.far - (250 - 2 * STROKED[k][1])) <= 0.25, "end at the stroke's middle: " + b.far);
        assert.ok(Math.abs(b.width - 40) <= 1, "width " + b.width);
    });
    const plain = findStroked(im, [0, 0, 0], {
        outline: false
    });
    assert.notEqual(plain.bars.length, 4, "outline: false leaves them alone");
});

QUnit.test("a frame around solid bars of its color is not an outline bar", function(assert) {
    const im = strokedBars((ctx) => {
        ctx.fillStyle = '#000';
        for (const [x, v] of STROKED) {
            ctx.fillRect(x - 20, 250 - 2 * v, 40, 2 * v);
        }
    });
    // the whole image: the frame's sides stand on the baseline too
    const res = findStroked(im, [0, 0, 0], {}, [0, 0, 400, 300]);
    assert.ok(res.bars.every(b => b.width < 60), "no bar spans the frame");
    const solid = res.bars.filter(b => b.width > 30);
    assert.deepEqual(solid.map(b => b.far), STROKED.map(s => 250 - 2 * s[1]));
});

QUnit.test("vertical hatching in the outline's color", function(assert) {
    const im = strokedBars((ctx) => {
        ctx.strokeStyle = '#000';
        for (const [x, v] of STROKED) {
            ctx.lineWidth = 2;
            ctx.strokeRect(x - 20, 250 - 2 * v, 40, 2 * v);
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let h = x - 14; h < x + 20; h += 7) {
                ctx.moveTo(h + 0.5, 250 - 2 * v);
                ctx.lineTo(h + 0.5, 250);
            }
            ctx.stroke();
        }
    });
    const res = findStroked(im, [0, 0, 0]);
    assert.deepEqual(res.bars.map(b => Math.round(b.center)), STROKED.map(s => s[0]));
    res.bars.forEach((b, k) => assert.ok(Math.abs(b.far - (250 - 2 * STROKED[k][1])) <= 0.25, "end " + b.far));
});

QUnit.test("a filled bar's dark edge is crossed to its middle, sub-pixel", function(assert) {
    const im = strokedBars((ctx) => {
        for (const [x, v] of STROKED) {
            ctx.fillStyle = '#4c72b0';
            ctx.fillRect(x - 20, 250 - 2 * v - 0.4, 40, 2 * v + 0.4);
            ctx.strokeStyle = '#333';
            ctx.lineWidth = 3;
            ctx.strokeRect(x - 20, 250 - 2 * v - 0.4, 40, 2 * v + 0.4);
        }
    });
    const res = findStroked(im, [76, 114, 176]);
    assert.equal(res.bars.length, 4);
    res.bars.forEach((b, k) => assert.ok(Math.abs(b.far - (250 - 2 * STROKED[k][1] - 0.4)) <= 0.2, "end " + b.far));
    // a light gap before a legend swatch of the same color is not an edge
    const im2 = strokedBars((ctx) => {
        ctx.fillStyle = '#4c72b0';
        ctx.fillRect(80, 170, 40, 80);
        ctx.fillRect(130, 170, 40, 80);
        ctx.fillRect(85, 164, 14, 2);
    });
    const res2 = findStroked(im2, [76, 114, 176]);
    assert.deepEqual(res2.bars.map(b => b.far), [170, 170]);
});

QUnit.test("horizontal outline bars", function(assert) {
    // value 0 at x = 60, bars growing right
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 300, 200);
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2;
    const H = [
        [40, 120],
        [90, 60],
        [140, 180]
    ];
    for (const [y, len] of H) {
        ctx.strokeRect(60, y - 15, len, 30);
    }
    const im = ctx.getImageData(0, 0, 300, 200);
    const res = wpd.barFinder.find({
        mask: maskOfColor(im, [34, 34, 34], 60),
        width: 300,
        height: 200,
        vertical: false,
        baseline: 60,
        imageData: im
    });
    assert.deepEqual(res.bars.map(b => Math.round(b.center)), [40, 90, 140]);
    res.bars.forEach((b, k) => assert.ok(Math.abs(b.far - (60 + H[k][1])) <= 0.25, "end " + b.far));
});
