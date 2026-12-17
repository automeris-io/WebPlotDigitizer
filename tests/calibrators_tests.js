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

QUnit.module("Calibrator metadata contract tests");

const ALL_CALIBRATORS = [
    wpd.XYAxesCalibrator,
    wpd.BarAxesCalibrator,
    wpd.PolarAxesCalibrator,
    wpd.TernaryAxesCalibrator,
    wpd.MapAxesCalibrator,
    wpd.CircularChartRecorderCalibrator,
];

QUnit.test("Every calibrator has a non-empty typeString", (assert) => {
    for (const C of ALL_CALIBRATORS) {
        assert.ok(typeof C.typeString === "string" && C.typeString.length > 0,
            `${C.name} has typeString`);
    }
});

QUnit.test("Every calibrator has an axesClass that is a function", (assert) => {
    for (const C of ALL_CALIBRATORS) {
        assert.equal(typeof C.axesClass, "function", `${C.name} axesClass is a constructor`);
    }
});

QUnit.test("calibrationSpec: maxPointCount is positive and labels length matches", (assert) => {
    for (const C of ALL_CALIBRATORS) {
        const spec = C.calibrationSpec;
        assert.ok(spec.maxPointCount > 0, `${C.name} maxPointCount > 0`);
        assert.equal(spec.labels.length, spec.maxPointCount,
            `${C.name} labels.length matches maxPointCount`);
        assert.equal(spec.labelPositions.length, spec.maxPointCount,
            `${C.name} labelPositions.length matches maxPointCount`);
    }
});

QUnit.test("Every calibrator instance has a non-empty calibrateButtonId", (assert) => {
    for (const C of ALL_CALIBRATORS) {
        const instance = new C(new wpd.Calibration(2));
        assert.ok(typeof instance.calibrateButtonId === "string" &&
            instance.calibrateButtonId.length > 0,
            `${C.name} instance has calibrateButtonId`);
    }
});

// The form-based calibrators read their sidebar's fields by name and fill
// them back when the axes is edited (U7): Align, then Edit shows the same
// values.
QUnit.module("Calibrator fields", {
    afterEach: () => {
        sinon.restore();
        document.querySelectorAll('.calibrator-field-test').forEach($e => $e.remove());
    }
});

// fields: {name: value (string; boolean: a checkbox)}
function makeFields(prefix, fields) {
    for (const [name, value] of Object.entries(fields)) {
        const $el = document.createElement('input');
        $el.className = 'calibrator-field-test';
        $el.id = prefix + name;
        if (typeof value === 'boolean') {
            $el.type = 'checkbox';
            $el.checked = value;
        } else {
            $el.value = value;
        }
        document.body.appendChild($el);
    }
}

function clearFields(prefix, fields) {
    for (const [name, value] of Object.entries(fields)) {
        const $el = document.getElementById(prefix + name);
        if (typeof value === 'boolean') {
            $el.checked = !value;
        } else {
            $el.value = '';
        }
    }
}

function calibrationOf(points) {
    const cal = new wpd.Calibration(2);
    points.forEach(([x, y]) => cal.addPoint(x, y, 0, 0));
    cal.maxPointCount = points.length;
    return cal;
}

const FIELD_CASES = [{
    C: () => wpd.XYAxesCalibrator,
    points: [
        [10, 100],
        [110, 100],
        [10, 100],
        [10, 0]
    ],
    fields: {
        x1: '1',
        x2: '1000',
        y1: '2',
        y2: '7',
        xscale: 'log',
        yscale: 'linear',
        'skip-rotation': true
    },
    check: (assert, axes) => {
        assert.ok(axes.isLogX() && !axes.isLogY() && axes.noRotation());
        assert.deepEqual(axes.pixelToData(60, 50).map(v => +v.toFixed(6)), [31.622777, 4.5]);
    }
}, {
    C: () => wpd.BarAxesCalibrator,
    points: [
        [10, 100],
        [10, 0]
    ],
    fields: {
        p1: '0',
        p2: '50',
        scale: 'linear',
        rotated: false,
        categories: 'A, B'
    },
    check: (assert, axes) => {
        assert.deepEqual(axes.getMetadata().categories, ['A', 'B']);
        assert.equal(axes.pixelToData(10, 50)[0], 25);
    }
}, {
    C: () => wpd.PolarAxesCalibrator,
    points: [
        [100, 100],
        [200, 100],
        [100, 0]
    ],
    fields: {
        r1: '10',
        theta1: '0',
        r2: '10',
        theta2: '90',
        'angular-units': 'degrees',
        'angular-orientation': 'anticlockwise',
        scale: 'linear'
    },
    check: (assert, axes) => assert.ok(axes.isThetaDegrees() && !axes.isThetaClockwise() && !axes.isRadialLog())
}, {
    C: () => wpd.TernaryAxesCalibrator,
    points: [
        [0, 100],
        [100, 100],
        [50, 13.4]
    ],
    fields: {
        scale: 'scale100',
        normal: true
    },
    check: (assert, axes) => assert.ok(axes.isRange100() && axes.isNormalOrientation())
}, {
    C: () => wpd.MapAxesCalibrator,
    points: [
        [0, 100],
        [100, 100]
    ],
    fields: {
        scale: '5',
        units: 'km',
        origin: 'bottom-left'
    },
    check: (assert, axes) => assert.equal(axes.getScaleLength(), 5)
}, {
    C: () => wpd.CircularChartRecorderCalibrator,
    points: [
        [1, 1],
        [1.6, 1.8],
        [1.707, 1.707],
        [1, 2],
        [0, 1]
    ],
    fields: {
        t0: '2020/01/01 00:00',
        r0: '0',
        r2: '1',
        tstart: '2020/01/02 00:00',
        'rotation-time': 'week',
        direction: 'clockwise'
    },
    check: (assert, axes) => assert.equal(axes.getRotationDirection(), 'clockwise')
}];

QUnit.test("Align reads the fields; editing fills them back", (assert) => {
    sinon.stub(wpd.graphicsWidget, "setTool");
    sinon.stub(wpd.graphicsWidget, "getImageSize").returns({
        width: 300,
        height: 200
    });
    sinon.stub(wpd.sidebar, "show");
    sinon.stub(wpd.alignAxes, "chooseAxesName").returns("Axes");
    const added = sinon.stub(wpd.alignAxes, "addAxes");
    const active = sinon.stub(wpd.tree, "getActiveAxes");
    for (const c of FIELD_CASES) {
        const C = c.C();
        const probe = new C(new wpd.Calibration(2), false);
        makeFields(probe.fieldPrefix, c.fields);
        const $btn = document.createElement('button');
        $btn.className = 'calibrator-field-test';
        $btn.id = probe.calibrateButtonId;
        document.body.appendChild($btn);

        const cal = calibrationOf(c.points);
        assert.ok(new C(cal, false).align(), C.name + " aligned");
        const axes = added.lastCall.args[0];
        assert.ok(axes instanceof C.axesClass, C.name + " added its axes");
        c.check(assert, axes);

        // edit: the fields as they were typed
        clearFields(probe.fieldPrefix, c.fields);
        active.returns(axes);
        new C(calibrationOf(c.points), true).pickCorners();
        const back = wpd.dom.readFields(probe.fieldPrefix, Object.keys(c.fields));
        for (const [name, value] of Object.entries(c.fields)) {
            if (C === wpd.BarAxesCalibrator && name === 'categories') {
                assert.equal(back[name], 'A, B', C.name + " categories");
            } else {
                assert.equal(String(back[name]), String(value), C.name + " " + name);
            }
        }
        document.querySelectorAll('.calibrator-field-test').forEach($e => $e.remove());
    }
});

QUnit.test("wpd.dom: fields by prefix; lists", (assert) => {
    makeFields('t-', {
        a: '1',
        b: true
    });
    assert.deepEqual(wpd.dom.readFields('t-', ['a', 'b']), {
        a: '1',
        b: true
    });
    wpd.dom.writeFields('t-', {
        a: 'x',
        b: false
    });
    assert.deepEqual(wpd.dom.readFields('t-', ['a', 'b']), {
        a: 'x',
        b: false
    });
    assert.deepEqual(wpd.dom.listOf(' A, B;;C\n '), ['A', 'B', 'C']);
    assert.deepEqual(wpd.dom.listOf(''), []);
});
