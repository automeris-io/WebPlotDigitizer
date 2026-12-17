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

QUnit.module("Image transform tests");

function xyAxes() {
    const calib = new wpd.Calibration(2);
    calib.addPoint(100, 500, "0", "0");
    calib.addPoint(700, 500, "10", "0");
    calib.addPoint(100, 500, "0", "0");
    calib.addPoint(100, 100, "0", "100");
    const axes = new wpd.XYAxes();
    axes.calibrate(calib, false, false);
    return axes;
}

function dataset(points) {
    const ds = new wpd.Dataset();
    for (const [x, y] of points) {
        ds.addPixel(x, y);
    }
    return ds;
}

function geometry(op, width, height) {
    return Object.assign({
        inputWidth: width,
        inputHeight: height
    }, wpd.imagePipeline.opGeometry(op, width, height));
}

function dataValues(axes, ds) {
    const out = [];
    for (let i = 0; i < ds.getCount(); i++) {
        const p = ds.getPixel(i);
        out.push(axes.pixelToData(p.x, p.y));
    }
    return out;
}

function assertValuesClose(assert, actual, expected, tol, msg) {
    let maxErr = 0;
    actual.forEach((v, i) => v.forEach((c, j) => {
        maxErr = Math.max(maxErr, Math.abs(c - expected[i][j]));
    }));
    assert.true(maxErr < tol, `${msg}: max error ${maxErr}`);
}

QUnit.test("data values survive crop, rotation, flip, resample and perspective", (assert) => {
    const ops = [{
            type: 'crop',
            x: 50,
            y: 40,
            width: 700,
            height: 500
        },
        {
            type: 'rotate',
            degrees: 90
        },
        {
            type: 'rotate',
            degrees: -3.5
        },
        {
            type: 'flip',
            axis: 'h'
        },
        {
            type: 'resample',
            scale: 1.5,
            method: 'bicubic'
        }
    ];
    for (const op of ops) {
        const axes = xyAxes();
        const ds = dataset([
            [100, 500],
            [400, 300],
            [655.5, 120.25]
        ]);
        const before = dataValues(axes, ds);
        const objects = {
            axes: [axes],
            datasets: [ds],
            measurements: []
        };
        const g = geometry(op, 800, 600);
        wpd.imageTransform.apply(objects, g);
        assertValuesClose(assert, dataValues(axes, ds), before, 1e-9, op.type + " keeps values");
        wpd.imageTransform.unapply(objects, g);
        assert.true(Math.abs(ds.getPixel(2).x - 655.5) < 1e-9 && Math.abs(ds.getPixel(2).y - 120.25) < 1e-9,
            op.type + " undo restores pixels");
    }
});

QUnit.test("perspective keeps values of points on the plot plane", (assert) => {
    // the plot plane is the full image; correcting a mild keystone moves
    // points and calibration together, so values match up to the
    // projective distortion between calibration points (none for points on
    // the calibration lines)
    const axes = xyAxes();
    const ds = dataset([
        [400, 500],
        [100, 300]
    ]);
    const before = dataValues(axes, ds);
    const op = {
        type: 'perspective',
        corners: [
            [0, 0],
            [800, 0],
            [800, 600],
            [0, 600]
        ],
        width: 400,
        height: 300
    };
    wpd.imageTransform.apply({
        axes: [axes],
        datasets: [ds]
    }, geometry(op, 800, 600));
    assertValuesClose(assert, dataValues(axes, ds), before, 1e-9, "scaled plane");
    assert.true(Math.abs(ds.getPixel(0).x - 200) < 1e-9, "pixel moved with the image");
});

QUnit.test("measurements move with the image", (assert) => {
    const dist = new wpd.DistanceMeasurement();
    dist.addConnection([10, 20, 110, 20]);
    const g = geometry({
        type: 'crop',
        x: 5,
        y: 10,
        width: 200,
        height: 100
    }, 300, 200);
    wpd.imageTransform.apply({
        measurements: [dist]
    }, g);
    assert.deepEqual(dist.getConnectionAt(0), [5, 10, 105, 10]);
    wpd.imageTransform.unapply({
        measurements: [dist]
    }, g);
    assert.deepEqual(dist.getConnectionAt(0), [10, 20, 110, 20]);
});

QUnit.test("map axes measure from the new image corner", (assert) => {
    const calib = new wpd.Calibration(2);
    calib.addPoint(10, 10);
    calib.addPoint(10, 110);
    const axes = new wpd.MapAxes();
    axes.calibrate(calib, "50", "m", "bottom-left", 200);
    const ds = dataset([
        [60, 60]
    ]);
    const before = dataValues(axes, ds)[0];
    wpd.imageTransform.apply({
        axes: [axes],
        datasets: [ds]
    }, geometry({
        type: 'crop',
        x: 0,
        y: 50,
        width: 200,
        height: 150
    }, 200, 200));
    assert.equal(axes.getImageHeight(), 150, "image height updated");
    const after = dataValues(axes, ds)[0];
    assert.true(Math.abs(after[0] - before[0]) < 1e-9, "x from the left edge unchanged");
    assert.true(Math.abs(after[1] - before[1]) < 1e-9, "y from the bottom edge unchanged");
});

QUnit.test("recalibrate keeps each axes type's settings", (assert) => {
    const polarCal = new wpd.Calibration(2);
    polarCal.addPoint(100, 100, 0, 0);
    polarCal.addPoint(200, 100, 10, 0);
    polarCal.addPoint(100, 0, 10, 90);
    const polar = new wpd.PolarAxes();
    polar.calibrate(polarCal, true, false, false);
    wpd.imageTransform.recalibrate(polar, 300);
    assert.true(polar.isThetaDegrees(), "degrees kept");

    const ternCal = new wpd.Calibration(3);
    ternCal.addPoint(0, 100);
    ternCal.addPoint(100, 100);
    ternCal.addPoint(50, 13.4);
    const tern = new wpd.TernaryAxes();
    tern.calibrate(ternCal, true, false);
    wpd.imageTransform.recalibrate(tern, 300);
    assert.false(tern.isNormalOrientation(), "orientation kept");
    assert.true(tern.isRange100(), "range kept");

    assert.true(wpd.imageTransform.recalibrate(new wpd.ImageAxes(), 300), "image axes");
});

QUnit.test("masks move with the image and come back exactly on undo", (assert) => {
    const dd = new wpd.AutoDetectionData();
    // 10 x 10 image, mask on a diagonal
    dd.mask = new Set([0, 11, 22, 33, 44]);
    dd.imageWidth = 10;
    dd.imageHeight = 10;
    const objects = {
        detectionData: [dd]
    };
    const g = geometry({
        type: 'rotate',
        degrees: 13
    }, 10, 10);
    const before = wpd.imageTransform.snapshotMasks(objects);
    wpd.imageTransform.apply(objects, g);
    const after = wpd.imageTransform.snapshotMasks(objects);
    assert.equal(dd.imageWidth, g.width, "width updated");
    assert.true(dd.mask.size >= 4, "mask moved: " + dd.mask.size + " pixels");
    wpd.imageTransform.unapply(objects, g, before, after);
    assert.deepEqual(Array.from(dd.mask).sort((a, b) => a - b), [0, 11, 22, 33, 44], "exact undo");
    assert.equal(dd.imageWidth, 10);

    // a mask changed after the edit is moved back instead
    wpd.imageTransform.apply(objects, g);
    const after2 = wpd.imageTransform.snapshotMasks(objects);
    dd.mask = new Set([...dd.mask]);
    wpd.imageTransform.unapply(objects, g, before, after2);
    assert.true(dd.mask.has(22) && dd.mask.has(33), "moved back by the inverse");
});

QUnit.test("crop and flip move masks exactly", (assert) => {
    const mask = new Set([0, 1, 5, 24]); // 5 x 5 image
    const crop = wpd.imageTransform.transformMask(mask, 5, 5,
        (x, y) => ({
            x: x + 1,
            y: y
        }), (x, y) => ({
            x: x - 1,
            y: y
        }), 4, 5);
    assert.deepEqual(Array.from(crop).sort((a, b) => a - b), [0, 19], "crop by one column");
    const g = geometry({
        type: 'flip',
        axis: 'v'
    }, 5, 5);
    const flipped = wpd.imageTransform.transformMask(mask, 5, 5, g.inverse, g.forward, 5, 5);
    assert.deepEqual(Array.from(flipped).sort((a, b) => a - b), [4, 15, 20, 21], "flip");
});

QUnit.test("grid mask bounds follow the mask", (assert) => {
    const gd = new wpd.GridDetectionData();
    gd.gridMask = {
        xmin: 0,
        xmax: 3,
        ymin: 0,
        ymax: 0,
        pixels: new Set([0, 1, 2, 3])
    };
    gd.imageWidth = 4;
    gd.imageHeight = 2;
    wpd.imageTransform.apply({
        gridData: gd
    }, geometry({
        type: 'flip',
        axis: 'v'
    }, 4, 2));
    assert.deepEqual(Array.from(gd.gridMask.pixels).sort(), [4, 5, 6, 7]);
    assert.equal(gd.gridMask.ymin, 1);
    assert.equal(gd.gridMask.ymax, 1);
});

QUnit.test("ternary orientation is saved in projects", (assert) => {
    const plotData = new wpd.PlotData();
    const cal = new wpd.Calibration(3);
    cal.addPoint(0, 100);
    cal.addPoint(100, 100);
    cal.addPoint(50, 13.4);
    const tern = new wpd.TernaryAxes();
    tern.calibrate(cal, false, true);
    tern.name = "T";
    plotData.addAxes(tern);
    const json = JSON.parse(JSON.stringify(plotData.serialize()));
    assert.strictEqual(json.axesColl[0].isNormalOrientation, true);
});

QUnit.test("transformMask keeps a wpd.Mask a wpd.Mask (same pixels as a Set)", (assert) => {
    const set = new Set([0, 1, 6, 12, 18, 24]);
    const g = geometry({
        type: 'flip',
        axis: 'h'
    }, 5, 5);
    const fromSet = wpd.imageTransform.transformMask(set, 5, 5, g.inverse, g.forward, 5, 5);
    const fromMask = wpd.imageTransform.transformMask(wpd.Mask.fromSet(set, 5, 5), 5, 5, g.inverse, g.forward, 5, 5);
    assert.true(fromMask instanceof wpd.Mask);
    assert.deepEqual(Array.from(fromMask), Array.from(fromSet).sort((a, b) => a - b));
});
