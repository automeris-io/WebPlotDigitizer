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

QUnit.module("X step with interpolation tests");
QUnit.test("Linear XY axes", function(assert) {
    // Given linearly aligned axes
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 99, "0", "0"); // X1 = 0 at (0, 99)px
    calib.addPoint(99, 99, "100", "0"); // X2 = 100 at (99, 99)px
    calib.addPoint(0, 99, "0", "0"); // Y1 = 0 at (0, 99)px
    calib.addPoint(0, 0, "0", "10"); // Y2 = 10 at (0, 0)px

    const xyaxes = new wpd.XYAxes();
    xyaxes.calibrate(calib, false, false);

    // Given autodetection object with some pre-defined data using a function
    const dataFn = function(x) {
        return Math.sin(x) + 2;
    };
    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    for (let x = 0; x <= 100; x += 1) { // jump pixels as this algo can interpolate
        const y = dataFn(x);
        const pix = xyaxes.dataToPixel(x, y);
        const imgIndex = parseInt(pix.y, 10) * 100 + parseInt(pix.x, 10);
        autodetection.binaryData.add(imgIndex);
    }

    // X step w/ Interpolation
    const algo = new wpd.XStepWithInterpolationAlgo();
    algo.setParams({
        xmin: 0,
        delx: 1,
        xmax: 100,
        ymin: 0,
        ymax: 10,
        smoothing: 0
    });

    const ds = new wpd.Dataset();

    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 101, "Simple Linear XY");

    // Apply on just a small window
    algo.setParams({
        xmin: 10,
        delx: 2,
        xmax: 40,
        ymin: 0,
        ymax: 10,
        smoothing: 0
    });

    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 16, "Simple Linear XY - Bounded with step size");

    // discontinuous sin(x) in a window with custom step size
    autodetection.binaryData = new Set();
    for (let x = 9; x <= 41; x += 2) { // jump pixels as this algo can interpolate, also make sure end point have data
        const y = dataFn(x);
        const pix = xyaxes.dataToPixel(x, y);
        const imgIndex = parseInt(pix.y, 10) * 100 + parseInt(pix.x, 10);
        autodetection.binaryData.add(imgIndex);
    }

    algo.setParams({
        xmin: 10,
        delx: 2,
        xmax: 40,
        ymin: 0,
        ymax: 10,
        smoothing: 0
    });
    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 16, "Simple Linear XY - Discontinuous sin(x)");
});

QUnit.test("Linear negative XY axes", function(assert) {
    // Given linearly aligned axes
    const calib = new wpd.Calibration(2);
    calib.addPoint(99, 0, "0", "0"); // X1 = 0 at (99,0)px
    calib.addPoint(0, 0, "-100", "0"); // X2 = -100 at (0, 0)px
    calib.addPoint(99, 0, "0", "0"); // Y1 = 0 at (99,0)px
    calib.addPoint(99, 99, "0", "-10"); // Y2 = -10 at (99, 99)px

    const xyaxes = new wpd.XYAxes();
    xyaxes.calibrate(calib, false, false);

    // Given autodetection object with some pre-defined data using a function
    const dataFn = function(x) {
        return Math.sin(x) - 3;
    };
    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    for (let x = -100; x <= 0; x += 1) { // jump pixels as this algo can interpolate
        const y = dataFn(x);
        const pix = xyaxes.dataToPixel(x, y);
        const imgIndex = parseInt(pix.y, 10) * 100 + parseInt(pix.x, 10);
        autodetection.binaryData.add(imgIndex);
    }

    // X step w/ Interpolation
    const algo = new wpd.XStepWithInterpolationAlgo();
    algo.setParams({
        xmin: -100,
        delx: 1,
        xmax: 0,
        ymin: -10,
        ymax: 0,
        smoothing: 0
    });

    const ds = new wpd.Dataset();

    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 101, "Simple Linear XY");

    // Apply on just a small window
    algo.setParams({
        xmin: -40,
        delx: 2,
        xmax: -10,
        ymin: -10,
        ymax: 0,
        smoothing: 0
    });
    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 16, "Simple Linear XY - Bounded with step size");

    // discontinuous sin(x) in a window with custom step size
    autodetection.binaryData = new Set();
    for (let x = -41; x <= -9; x += 2) { // jump pixels as this algo can interpolate, also make sure end point have data
        const y = dataFn(x);
        const pix = xyaxes.dataToPixel(x, y);
        const imgIndex = parseInt(pix.y, 10) * 100 + parseInt(pix.x, 10);
        autodetection.binaryData.add(imgIndex);
    }

    algo.setParams({
        xmin: -40,
        delx: 2,
        xmax: -10,
        ymin: -10,
        ymax: 0,
        smoothing: 0
    });
    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 16, "Simple Linear XY - Discontinuous sin(x)");
});

// log scale
QUnit.test("Log scale in X direction", function(assert) {
    // Given linearly aligned axes
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 99, "1e-5", "0"); // X1 = 1e-5 at (0, 99)px
    calib.addPoint(99, 99, "10", "0"); // X2 = 10 at (99, 99)px
    calib.addPoint(0, 99, "0", "0"); // Y1 = 0 at (0, 99)px
    calib.addPoint(0, 0, "0", "10"); // Y2 = 10 at (0, 0)px

    const xyaxes = new wpd.XYAxes();
    xyaxes.calibrate(calib, true, false);

    // Given autodetection object with some pre-defined data using a function
    const dataFn = function(x) {
        return 5;
    };

    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    for (let x = 1e-5; x <= 10; x *= 10) { // jump pixels as this algo can interpolate
        const y = dataFn(x);
        const pix = xyaxes.dataToPixel(x, y);
        const imgIndex = parseInt(pix.y, 10) * 100 + parseInt(pix.x, 10);
        autodetection.binaryData.add(imgIndex);
    }

    // X step w/ Interpolation
    const algo = new wpd.XStepWithInterpolationAlgo();
    algo.setParams({
        xmin: 1e-5,
        delx: 10,
        xmax: 10,
        ymin: 0,
        ymax: 10,
        smoothing: 0
    });

    const ds = new wpd.Dataset();

    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 7, "Simple log scale in X direction");
});

// log scale
QUnit.test("Log scale in negative X direction", function(assert) {
    // Given linearly aligned axes
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 99, "-1e-5", "0"); // X1 = 1e-5 at (0, 99)px
    calib.addPoint(99, 99, "-10", "0"); // X2 = 10 at (99, 99)px
    calib.addPoint(0, 99, "0", "0"); // Y1 = 0 at (0, 99)px
    calib.addPoint(0, 0, "0", "10"); // Y2 = 10 at (0, 0)px

    const xyaxes = new wpd.XYAxes();
    xyaxes.calibrate(calib, true, false);

    // Given autodetection object with some pre-defined data using a function
    const dataFn = function(x) {
        return 5;
    };

    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    for (let x = -1e-5; x >= -10; x *= 10) { // jump pixels as this algo can interpolate
        const y = dataFn(x);
        const pix = xyaxes.dataToPixel(x, y);
        const imgIndex = parseInt(pix.y, 10) * 100 + parseInt(pix.x, 10);
        autodetection.binaryData.add(imgIndex);
    }

    // X step w/ Interpolation
    const algo = new wpd.XStepWithInterpolationAlgo();
    algo.setParams({
        xmin: -10,
        delx: -10,
        xmax: -1e-5,
        ymin: 0,
        ymax: 10,
        smoothing: 0
    });

    const ds = new wpd.Dataset();

    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 4, "Simple log scale in negative X direction");
});

QUnit.test("Log scale in Y direction", function(assert) {
    // Given linearly aligned axes
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 99, "0", "0"); // X1 = 0 at (0, 99)px
    calib.addPoint(99, 99, "100", "0"); // X2 = 100 at (99, 99)px
    calib.addPoint(0, 99, "0", "1e-5"); // Y1 = 1e-5 at (0, 99)px
    calib.addPoint(0, 0, "0", "1000"); // Y2 = 1000 at (0, 0)px

    const xyaxes = new wpd.XYAxes();
    xyaxes.calibrate(calib, false, true);

    // Given autodetection object with some pre-defined data using a function
    const dataFn = function(x) {
        return Math.pow(10, 2 * Math.sin(x));
    };

    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    for (let x = 0; x <= 100; x += 1) { // jump pixels as this algo can interpolate
        const y = dataFn(x);
        const pix = xyaxes.dataToPixel(x, y);
        const imgIndex = parseInt(pix.y, 10) * 100 + parseInt(pix.x, 10);
        autodetection.binaryData.add(imgIndex);
    }

    // X step w/ Interpolation
    const algo = new wpd.XStepWithInterpolationAlgo();
    algo.setParams({
        xmin: 0,
        delx: 1,
        xmax: 100,
        ymin: 1e-5,
        ymax: 1000,
        smoothing: 0
    });

    const ds = new wpd.Dataset();

    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 101, "Simple log scale in Y direction");
});

QUnit.test("Log scale in negative Y direction", function(assert) {
    // Given linearly aligned axes
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 99, "0", "0"); // X1 = 0 at (0, 99)px
    calib.addPoint(99, 99, "100", "0"); // X2 = 100 at (99, 99)px
    calib.addPoint(0, 99, "0", "-1e-5"); // Y1 = -1e-5 at (0, 99)px
    calib.addPoint(0, 0, "0", "-1000"); // Y2 = -1000 at (0, 0)px

    const xyaxes = new wpd.XYAxes();
    xyaxes.calibrate(calib, false, true);

    // Given autodetection object with some pre-defined data using a function
    const dataFn = function(x) {
        return -Math.pow(10, 2 * Math.sin(x));
    };

    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    for (let x = 0; x <= 100; x += 1) { // jump pixels as this algo can interpolate
        const y = dataFn(x);
        const pix = xyaxes.dataToPixel(x, y);
        const imgIndex = parseInt(pix.y, 10) * 100 + parseInt(pix.x, 10);
        autodetection.binaryData.add(imgIndex);
    }

    // X step w/ Interpolation
    const algo = new wpd.XStepWithInterpolationAlgo();
    algo.setParams({
        xmin: 0,
        delx: 1,
        xmax: 100,
        ymin: -1000,
        ymax: -1e-5,
        smoothing: 0
    });

    const ds = new wpd.Dataset();

    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 101, "Simple log scale in negative Y direction");
});

QUnit.test("Log scale in Y direction, base 2", function(assert) {
    // Given linearly aligned axes
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 99, "0", "0"); // X1 = 0 at (0, 99)px
    calib.addPoint(99, 99, "100", "0"); // X2 = 100 at (99, 99)px
    calib.addPoint(0, 99, "0", Math.pow(2, -5).toString()); // Y1 = 2^-5 at (0, 99)px
    calib.addPoint(0, 0, "0", Math.pow(2, 3).toString()); // Y2 = 2^3 at (0, 0)px

    const xyaxes = new wpd.XYAxes();
    xyaxes.calibrate(calib, false, true);

    // Given autodetection object with some pre-defined data using a function
    const dataFn = function(x) {
        return Math.pow(2, 2 * Math.sin(x));
    };

    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();

    for (let x = 0; x <= 100; x += 1) { // jump pixels as this algo can interpolate
        const y = dataFn(x);
        const pix = xyaxes.dataToPixel(x, y);
        const imgIndex = parseInt(pix.y, 10) * 100 + parseInt(pix.x, 10);
        autodetection.binaryData.add(imgIndex);
    }

    // X step w/ Interpolation
    const algo = new wpd.XStepWithInterpolationAlgo();
    algo.setParams({
        xmin: 0,
        delx: 1,
        xmax: 100,
        ymin: Math.pow(2, -5),
        ymax: Math.pow(2, 3),
        smoothing: 0
    });

    const ds = new wpd.Dataset();

    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 101, "Simple log scale in Y direction");

    let totError = 0;
    for (let pi = 0; pi < ds.getCount(); pi++) {
        const px = ds.getPixel(pi);
        const data = xyaxes.pixelToData(px.x, px.y);
        totError += Math.abs(dataFn(data[0]) - data[1]);
    }
    totError /= ds.getCount();
    assert.ok(totError < 1, "total error less than 1");
});

QUnit.test("Log X axis: ΔX is a ratio and ΔX <= 1 does not hang (#317)", function(assert) {
    // log X from 1 to 1000 over 99 px, linear Y from 0 to 10
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 99, "1", "0");
    calib.addPoint(99, 99, "1000", "0");
    calib.addPoint(0, 99, "0", "0");
    calib.addPoint(0, 0, "0", "10");
    const xyaxes = new wpd.XYAxes();
    assert.ok(xyaxes.calibrate(calib, true, false), "calibrated");

    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set();
    for (let px = 0; px < 100; px++) {
        autodetection.binaryData.add(50 * 100 + px); // horizontal line at y = 50px
    }

    const algo = new wpd.XStepWithInterpolationAlgo();
    const ds = new wpd.Dataset();

    algo.setParams({
        xmin: 1,
        delx: 10,
        xmax: 1000,
        ymin: 0,
        ymax: 10,
        smoothing: 0
    });
    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 4, "ΔX = 10 gives one point per decade: 1, 10, 100, 1000");

    algo.setParams({
        xmin: 1,
        delx: 0.5,
        xmax: 1000,
        ymin: 0,
        ymax: 10,
        smoothing: 0
    });
    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 0, "ΔX < 1 on a log axis returns no points instead of hanging");

    algo.setParams({
        xmin: 1,
        delx: 1,
        xmax: 1000,
        ymin: 0,
        ymax: 10,
        smoothing: 0
    });
    algo.run(autodetection, ds, xyaxes);
    assert.equal(ds.getCount(), 0, "ΔX = 1 on a log axis returns no points instead of hanging");
});

QUnit.test("X step: non-positive ΔX does not hang (#317)", function(assert) {
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 99, "0", "0");
    calib.addPoint(99, 99, "100", "0");
    calib.addPoint(0, 99, "0", "0");
    calib.addPoint(0, 0, "0", "10");
    const xyaxes = new wpd.XYAxes();
    xyaxes.calibrate(calib, false, false);
    const autodetection = new wpd.AutoDetectionData();
    autodetection.imageHeight = 100;
    autodetection.imageWidth = 100;
    autodetection.binaryData = new Set([50 * 100 + 50]);

    const algo = new wpd.AveragingWindowWithStepSizeAlgo();
    const ds = new wpd.Dataset();
    for (const delx of [0, -1]) {
        algo.setParams({
            xmin: 0,
            delx: delx,
            xmax: 100,
            ymin: 0,
            ymax: 10,
            lineWidth: 1
        });
        algo.run(autodetection, ds, xyaxes);
        assert.equal(ds.getCount(), 0, "ΔX = " + delx);
    }
});

QUnit.test("Date X axes: X_min/X_max shown and typed as dates, ΔX in days", function(assert) {
    // X from 2000/01/01 (px 0) to 2010/01/01 (px 999), Y 0..10
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 499, "2000/01/01", "0");
    calib.addPoint(999, 499, "2010/01/01", "0");
    calib.addPoint(0, 499, "2000/01/01", "0");
    calib.addPoint(0, 0, "2000/01/01", "10");
    const axes = new wpd.XYAxes();
    axes.calibrate(calib, false, false);
    assert.ok(axes.isDate(0), "a date X axis");
    const DAY = 24 * 3600 * 1000;
    const y = (x) => 5 + 3 * Math.sin(x / 120);
    const ad = new wpd.AutoDetectionData();
    ad.imageWidth = 1000;
    ad.imageHeight = 500;
    ad.binaryData = new Set();
    for (let x = 0; x < 1000; x++) {
        const v = y(x);
        const py = axes.dataToPixel(axes.pixelToData(x + 0.5, 0)[0], v).y;
        ad.binaryData.add(Math.floor(py) * 1000 + x);
    }
    for (const [Algo, steps, label] of [
            [wpd.XStepWithInterpolationAlgo, 50, 'X step w/ interpolation'],
            [wpd.AveragingWindowWithStepSizeAlgo, 100, 'X step']
        ]) {
        const algo = new Algo();
        const list = algo.getParamList(axes);
        assert.equal(list.xmin[1], "Date", label + ": X_min's unit");
        assert.equal(list.xmin[2], "2000/01/01", label + ": X_min shown as a date");
        assert.equal(list.xmax[2], "2010/01/01", label + ": X_max shown as a date");
        assert.equal(list.delx[1], "Days", label + ": ΔX in days");
        assert.equal(list.delx[2], Math.round(3653 / steps), label + ": ΔX a whole number of days, about 1/" + steps + " of the range");
        assert.equal(list.ymin[2], 0, label + ": Y_min a number");
        // as the table gives them back: strings
        const typed = {};
        for (const k of Object.keys(list)) {
            typed[k] = String(list[k][2]);
        }
        typed.xmin = "2002/01/01";
        typed.delx = "30";
        typed.xmax = "2003/01/01";
        typed.ymax = "10";
        algo.setParams(typed, axes);
        const p = algo.getParams();
        assert.equal(p.xmin, Date.UTC(2002, 0, 1), label + ": X_min read as a date");
        assert.equal(p.delx, 30 * DAY, label + ": ΔX read in days");
        // numbers are kept as they are (saved values)
        const again = new Algo();
        again.setParams(p, axes);
        assert.deepEqual(again.getParams(), p, label + ": numbers kept");
        const ds = new wpd.Dataset();
        algo.run(ad, ds, axes);
        // (X step leaves out steps where it finds no blob)
        assert.ok(ds.getCount() >= 8 && ds.getCount() <= 14, label + ": points over 2002: " + ds.getCount());
        let off = 0;
        for (let i = 1; i < ds.getCount(); i++) {
            const dx = axes.pixelToData(ds.getPixel(i).x, 0)[0] - axes.pixelToData(ds.getPixel(i - 1).x, 0)[0];
            off = Math.max(off, Math.abs(dx / (30 * DAY) - Math.round(dx / (30 * DAY))));
        }
        assert.ok(off < 0.1, label + ": steps of 30 days (off by " + off.toFixed(3) + " step)");
        const first = axes.pixelToData(ds.getPixel(0).x, ds.getPixel(0).y)[0];
        assert.ok(Math.abs(first - Date.UTC(2002, 0, 1)) < 2 * DAY, label + ": starts at X_min");
    }
});

QUnit.test("Time X axes (1 pm to 3 pm): X_min/X_max shown and typed as times, ΔX in minutes", function(assert) {
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 499, "13:00", "0");
    calib.addPoint(999, 499, "15:00", "0");
    calib.addPoint(0, 499, "13:00", "0");
    calib.addPoint(0, 0, "13:00", "10");
    const axes = new wpd.XYAxes();
    axes.calibrate(calib, false, false);
    assert.ok(axes.isDate(0), "a time X axis");
    const MINUTE = 60 * 1000;
    const t0 = wpd.dateConverter.parse("13:00");
    const ad = new wpd.AutoDetectionData();
    ad.imageWidth = 1000;
    ad.imageHeight = 500;
    ad.binaryData = new Set();
    for (let x = 0; x < 1000; x++) {
        ad.binaryData.add(Math.floor(250 + 100 * Math.sin(x / 80)) * 1000 + x);
    }
    for (const [Algo, step, label] of [
            [wpd.XStepWithInterpolationAlgo, 2, 'X step w/ interpolation'],
            [wpd.AveragingWindowWithStepSizeAlgo, 1, 'X step']
        ]) {
        const algo = new Algo();
        const list = algo.getParamList(axes);
        assert.equal(list.xmin[1], "Time", label + ": X_min's unit");
        assert.equal(list.xmin[2], "13:00", label + ": X_min shown as a time");
        assert.equal(list.xmax[2], "15:00", label + ": X_max shown as a time");
        assert.equal(list.delx[1], "Minutes", label + ": ΔX in minutes");
        assert.equal(list.delx[2], step, label + ": ΔX a whole number of minutes");
        const typed = {};
        for (const k of Object.keys(list)) {
            typed[k] = String(list[k][2]);
        }
        typed.xmin = "13:20";
        typed.delx = "10";
        typed.xmax = "14:40";
        algo.setParams(typed, axes);
        const p = algo.getParams();
        assert.equal(p.xmin, t0 + 20 * MINUTE, label + ": X_min read as a time");
        assert.equal(p.delx, 10 * MINUTE, label + ": ΔX read in minutes");
        const ds = new wpd.Dataset();
        algo.run(ad, ds, axes);
        assert.equal(ds.getCount(), 9, label + ": a point every 10 minutes from 13:20 to 14:40");
        for (let i = 0; i < ds.getCount(); i++) {
            const x = axes.pixelToData(ds.getPixel(i).x, ds.getPixel(i).y)[0];
            assert.ok(Math.abs(x - (p.xmin + i * 10 * MINUTE)) < 0.2 * MINUTE, label + ": point " + i + " at its time");
        }
    }
});

QUnit.test("Date step units follow the range", function(assert) {
    const u = wpd.ExtractionAlgo.dates.unitFor;
    const H = 3600 * 1000;
    assert.equal(u(10 * 365 * 24 * H).name, "Days", "years: days");
    assert.equal(u(2 * 24 * H).name, "Days", "two days: days");
    assert.equal(u(30 * H).name, "Minutes", "30 hours: minutes");
    assert.equal(u(2 * H).name, "Minutes", "two hours: minutes");
    assert.equal(u(0.5 * H).name, "Seconds", "half an hour: seconds");
});

QUnit.test("Time X axes: the same values whatever the day, projects saved on another day still run", function(assert) {
    const H = 3600 * 1000;
    assert.equal(wpd.dateConverter.parse("13:00"), 13 * H, "13:00 is 13 hours into 1970/01/01");
    assert.equal(wpd.dateConverter.parse("13:00:30.5"), 13 * H + 30500, "with seconds");
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 499, "13:00", "0");
    calib.addPoint(999, 499, "15:00", "0");
    calib.addPoint(0, 499, "13:00", "0");
    calib.addPoint(0, 0, "13:00", "10");
    const axes = new wpd.XYAxes();
    axes.calibrate(calib, false, false);
    assert.equal(axes.getBounds().x1, 13 * H, "the axis starts at 13:00 on the fixed day");
    const ad = new wpd.AutoDetectionData();
    ad.imageWidth = 1000;
    ad.imageHeight = 500;
    ad.binaryData = new Set();
    for (let x = 0; x < 1000; x++) {
        ad.binaryData.add(250 * 1000 + x);
    }
    // saved by an older WPD, which put times on the day they were typed
    const day = Date.UTC(2026, 5, 3);
    for (const Algo of [wpd.XStepWithInterpolationAlgo, wpd.AveragingWindowWithStepSizeAlgo]) {
        const algo = new Algo();
        algo.deserialize(Object.assign(algo.getParams(), {
            xmin: day + 13.5 * H,
            delx: 15 * 60 * 1000,
            xmax: day + 14.5 * H,
            ymin: 0,
            ymax: 10
        }));
        assert.equal(algo.getParamList(axes).xmin[2], "13:30", "X_min shown as its time");
        const ds = new wpd.Dataset();
        algo.run(ad, ds, axes);
        assert.equal(ds.getCount(), 5, "a point every 15 minutes from 13:30 to 14:30");
        assert.equal(algo.getParams().xmin, 13.5 * H, "saved again as the time of day");
    }
});

QUnit.test("X step and X step w/ interpolation bound extreme step counts and set wide numeric defaults (#499)", function(assert) {
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 99, "0", "0");
    calib.addPoint(99, 99, "10000", "0");
    calib.addPoint(0, 99, "0", "0");
    calib.addPoint(0, 0, "0", "10");
    const axes = new wpd.XYAxes();
    axes.calibrate(calib, false, false);

    const ad = new wpd.AutoDetectionData();
    ad.imageWidth = 100;
    ad.imageHeight = 100;
    ad.binaryData = new Set();
    for (let px = 0; px < 100; px++) {
        ad.binaryData.add(50 * 100 + px);
    }

    const xstep = new wpd.AveragingWindowWithStepSizeAlgo();
    const list = xstep.getParamList(axes);
    assert.equal(list.delx[2], 200, "X Step scales default ΔX to 1/50 of wide numeric X range");

    // Tiny ΔX does not hang in either algorithm
    const ds = new wpd.Dataset();
    xstep.setParams({
        xmin: 0,
        delx: 1e-6,
        xmax: 10000,
        ymin: 0,
        ymax: 10,
        lineWidth: 10
    });
    xstep.run(ad, ds, axes);
    assert.equal(ds.getCount(), 0, "X Step rejects excessive step count");

    const interp = new wpd.XStepWithInterpolationAlgo();
    interp.setParams({
        xmin: 0,
        delx: 1e-6,
        xmax: 10000,
        ymin: 0,
        ymax: 10,
        smoothing: 5
    });
    interp.run(ad, ds, axes);
    assert.equal(ds.getCount(), 0, "X Step w/ Interpolation rejects excessive step count");
});
