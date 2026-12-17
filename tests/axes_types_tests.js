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

// wpd.axesTypes: every axes type saves, loads and recalibrates through its
// own settings and calibration spec.
QUnit.module("Axes types");

const savedAxes = {
    XYAxes: {
        type: "XYAxes",
        name: "XY",
        isLogX: false,
        isLogY: true,
        noRotation: false,
        calibrationPoints: [
            [100, 500, "0", "1"],
            [600, 500, "10", "1"],
            [100, 500, "0", "1"],
            [100, 100, "0", "1000"]
        ]
    },
    BarAxes: {
        type: "BarAxes",
        name: "Bar",
        isLog: false,
        isRotated: true,
        calibrationPoints: [
            [100, 500, 0, "0"],
            [600, 500, 0, "50"]
        ]
    },
    PolarAxes: {
        type: "PolarAxes",
        name: "Polar",
        isDegrees: true,
        isClockwise: false,
        isLog: false,
        calibrationPoints: [
            [300, 300, 0, 0],
            [400, 300, 10, 0],
            [300, 200, 10, 90]
        ]
    },
    TernaryAxes: {
        type: "TernaryAxes",
        name: "Ternary",
        isRange100: true,
        isNormalOrientation: true,
        calibrationPoints: [
            [100, 500, 0, 0],
            [500, 500, 0, 0],
            [300, 154, 0, 0]
        ]
    },
    MapAxes: {
        type: "MapAxes",
        name: "Map",
        scaleLength: 25,
        unitString: "mm",
        originLocation: "bottom-left",
        imageHeight: 600,
        calibrationPoints: [
            [100, 500, 0, 0],
            [200, 500, 0, 0]
        ]
    },
    ImageAxes: {
        type: "ImageAxes",
        name: "Image"
    },
    PieAxes: {
        type: "PieAxes",
        name: "Pie",
        isClockwise: false,
        ratio: 0.8,
        tilt: 0.1,
        inner: 0.4,
        calibrationPoints: [
            [300, 300, 0, 0],
            [300, 200, 0, 0]
        ]
    },
    RadarAxes: {
        type: "RadarAxes",
        name: "Radar",
        spokes: 5,
        isClockwise: true,
        min: 0,
        max: 10,
        ranges: null,
        calibrationPoints: [
            [300, 300, 0, 0],
            [300, 150, 0, 0]
        ]
    },
    CircularChartRecorderAxes: {
        type: "CircularChartRecorderAxes",
        name: "Recorder",
        startTime: "2024/01/02",
        rotationTime: "week",
        rotationDirection: "clockwise",
        calibrationPoints: [
            [100, 100, "2024/01/01", "0"],
            [160, 180, "2024/01/01", "0"],
            [170.7, 170.7, "2024/01/01", "1"],
            [100, 200, "2024/01/01", "1"],
            [0, 100, "2024/01/01", "1"]
        ]
    }
};

// the saved form with points as {px, py, dx, dy, dz}
function savedForm(type) {
    const data = JSON.parse(JSON.stringify(savedAxes[type]));
    if (data.calibrationPoints) {
        data.calibrationPoints = data.calibrationPoints.map(([px, py, dx, dy]) => ({
            px: px,
            py: py,
            dx: dx,
            dy: dy,
            dz: null
        }));
    }
    return data;
}

QUnit.test("every axes type is registered under the name projects save", function(assert) {
    for (const type of Object.keys(savedAxes)) {
        assert.strictEqual(wpd.axesTypes.get(type), wpd[type], type);
        assert.equal(wpd.axesTypes.typeNameOf(new wpd[type]()), type);
        assert.ok(new wpd[type]() instanceof wpd.AxesBase, type + " is an AxesBase");
    }
    assert.equal(wpd.axesTypes.get("NoSuchAxes"), null);
    assert.equal(wpd.axesTypes.get("toString"), null, "only registered names");
    assert.equal(wpd.axesTypes.fromJSON({
        type: "NoSuchAxes"
    }), null);
});

QUnit.test("save and load keep every type's settings, calibration and metadata", function(assert) {
    for (const type of Object.keys(savedAxes)) {
        const data = savedForm(type);
        data.metadata = {
            note: type
        };
        const axes = wpd.axesTypes.fromJSON(data);
        assert.ok(axes instanceof wpd[type], type);
        // (a circular chart recorder never says it is calibrated)
        assert.ok(axes.isCalibrated() || type === "CircularChartRecorderAxes", type + " calibrated");
        assert.equal(axes.name, data.name);
        const saved = wpd.axesTypes.toJSON(axes);
        assert.deepEqual(saved, data, type + ": saved as loaded");
        // and again
        const again = wpd.axesTypes.fromJSON(saved);
        assert.deepEqual(again.pixelToData(321, 234), axes.pixelToData(321, 234), type + ": same values");
        assert.deepEqual(again.getMetadata(), {
            note: type
        });
        // metadata is a copy
        again.getMetadata().note = "changed";
        assert.equal(again.getMetadata().note, type);
    }
});

QUnit.test("loaded calibrations match what calibrating them uses", function(assert) {
    for (const type of Object.keys(savedAxes)) {
        const Cls = wpd[type];
        const axes = wpd.axesTypes.fromJSON(savedForm(type));
        if (Cls.calibrationSpec == null) {
            assert.equal(type, "ImageAxes");
            continue;
        }
        const spec = Cls.calibrationSpec;
        assert.deepEqual(axes.calibration.labels, spec.labels, type + " labels");
        assert.deepEqual(axes.calibration.labelPositions, spec.labelPositions, type + " label sides");
        assert.equal(axes.calibration.maxPointCount, spec.maxPointCount);
        assert.equal(axes.calibration.getDimensions(), spec.dimensions, type + " dimensions");
    }
    // the calibrators use the same specs
    assert.deepEqual(wpd.TernaryAxesCalibrator.calibrationSpec, wpd.TernaryAxes.calibrationSpec);
    assert.deepEqual(wpd.XYAxesCalibrator.calibrationSpec, wpd.XYAxes.calibrationSpec);
    // a copy each time
    wpd.XYAxes.calibrationSpec.labels.push("Z");
    assert.equal(wpd.XYAxes.calibrationSpec.labels.length, 4);
});

QUnit.test("a secondary Y axes keeps its Y points on the right after loading", function(assert) {
    const data = savedForm("XYAxes");
    data.metadata = {
        secondaryOf: "XY"
    };
    const axes = wpd.axesTypes.fromJSON(data);
    assert.deepEqual(axes.calibration.labelPositions, ['N', 'N', 'W', 'W']);
    assert.deepEqual(wpd.axesTypes.fromJSON(savedForm("XYAxes")).calibration.labelPositions, ['N', 'N', 'E', 'E']);
});

QUnit.test("recalibrating after an edit keeps settings and breaks; map axes take the new height", function(assert) {
    const xy = wpd.axesTypes.fromJSON(savedForm("XYAxes"));
    xy.setBreaks({
        y: [{
            p1: {
                x: 100,
                y: 300
            },
            p2: {
                x: 100,
                y: 250
            },
            v1: "2000",
            v2: "3000"
        }]
    });
    const breaks = xy.getBreaks();
    xy.calibration.changePointPx(1, 650, 500);
    assert.ok(wpd.axesTypes.recalibrate(xy, 600));
    assert.ok(xy.isLogY(), "still log Y");
    assert.deepEqual(xy.getBreaks(), breaks, "breaks left to the edit");
    assert.ok(Math.abs(xy.pixelToData(650, 500)[0] - 10) < 1e-9, "new X2 position");

    const map = wpd.axesTypes.fromJSON(savedForm("MapAxes"));
    assert.equal(map.getImageHeight(), 600);
    wpd.axesTypes.recalibrate(map, 800);
    assert.equal(map.getImageHeight(), 800);
    assert.equal(map.getUnits(), "mm");
    assert.ok(wpd.axesTypes.recalibrate(wpd.axesTypes.fromJSON(savedForm("ImageAxes")), 10));
});

QUnit.test("older projects: every axes saves back as it was loaded", function(assert) {
    const done = assert.async();
    fetch('files/wpd4_2_with_masks.json').then(r => r.json()).then(json => {
        const plotData = new wpd.PlotData();
        plotData.deserialize(json);
        const out = plotData.serialize();
        assert.equal(out.axesColl.length, json.axesColl.length);
        json.axesColl.forEach((a, i) => {
            for (const k of Object.keys(a)) {
                assert.deepEqual(out.axesColl[i][k], a[k], a.type + "." + k);
            }
        });
        done();
    });
});
