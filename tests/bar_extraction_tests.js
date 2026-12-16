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
    let calib = new wpd.Calibration(2);
    calib.addPoint(0, 89, "0", "0"); // P1
    calib.addPoint(0, 0, "0", "20"); // P2
    let barAxes = new wpd.BarAxes();
    barAxes.calibrate(calib, false, false);
    let orientation = barAxes.getOrientation();
    assert.equal(orientation.axes, "Y", "Orientation axes");
    assert.equal(orientation.direction, "increasing", "Orientation direction");
    assert.equal(orientation.angle, 90, "Orientation angle");

    // create dummy data
    let autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    // three bars, two positive, one negative
    for (let x = 10; x < 20; x++) {
        for (let y = 89; y >= 12; y--) {
            let index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    for (let x = 30; x < 50; x++) {
        for (let y = 97; y >= 88; y--) {
            let index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    for (let x = 60; x < 80; x++) {
        for (let y = 79; y >= 20; y--) {
            let index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    let algo = new wpd.BarExtractionAlgo();
    algo.setParams({
        delVal: 1
    });
    let ds = new wpd.Dataset();
    algo.run(autodetection, ds, barAxes);
    assert.equal(ds.getCount(), 3, "Dataset size");
    let pt1 = ds.getPixel(0);
    assert.equal(pt1.metadata["label"], "Bar0", "pt1 label");
    assert.equal(pt1.x, 15, "pt1 x");
    assert.equal(pt1.y, 12, "pt1 y: the bar's top edge");

    let pt2 = ds.getPixel(1);
    assert.equal(pt2.metadata["label"], "Bar1", "pt2 label");
    assert.equal(pt2.x, 40, "pt2 x");
    assert.equal(pt2.y, 98, "pt2 y: the bottom edge of the bar below zero");

    let pt3 = ds.getPixel(2);
    assert.equal(pt3.metadata["label"], "Bar2", "pt3 label");
    assert.equal(pt3.x, 70, "pt3 x");
    assert.equal(pt3.y, 20, "pt3 y");
});


QUnit.test("Linear axis, horizontal", function(assert) {

    // calibrate bar axes
    let calib = new wpd.Calibration(2);
    calib.addPoint(10, 5, "0", "0"); // P1
    calib.addPoint(99, 5, "0", "20"); // P2
    let barAxes = new wpd.BarAxes();
    barAxes.calibrate(calib, false, false);
    let orientation = barAxes.getOrientation();
    assert.equal(orientation.axes, "X", "Orientation axes");
    assert.equal(orientation.direction, "increasing", "Orientation direction");
    assert.equal(orientation.angle, 0, "Orientation angle");

    // create dummy data
    let autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    // two bars, one positive, one negative
    for (let y = 10; y < 20; y++) {
        for (let x = 5; x <= 12; x++) {
            let index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    for (let y = 30; y < 50; y++) {
        for (let x = 11; x <= 56; x++) {
            let index = y * 100 + x;
            autodetection.binaryData.add(index);
        }
    }

    let algo = new wpd.BarExtractionAlgo();
    algo.setParams({
        delVal: 1
    });
    let ds = new wpd.Dataset();
    algo.run(autodetection, ds, barAxes);
    assert.equal(ds.getCount(), 2, "Dataset size");
    let pt1 = ds.getPixel(0);
    assert.equal(pt1.metadata["label"], "Bar0", "pt1 label");
    assert.equal(pt1.x, 5, "pt1 x");
    assert.equal(pt1.y, 15, "pt1 y");

    let pt2 = ds.getPixel(1);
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
