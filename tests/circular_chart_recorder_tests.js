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

QUnit.module("Circular chart recorder tests");

// A chart turning about (400, 300) under a pen swinging on a 200 px arc about
// (600, 300); side -1 puts the pen's arc above the line between them, +1
// below. Values 0 at 50 px from the center, 100 at 150 px; T0 = T_Start.
function ccrAxes(side, direction) {
    const penAt = (r) => {
        const a = r * r / 400;
        return [400 + a, 300 + side * Math.sqrt(r * r - a * a)];
    };
    const calib = new wpd.Calibration(2);
    const pts = [penAt(50), penAt(100), penAt(150), [400, 450],
        [250, 300]
    ];
    pts.forEach(([x, y]) => calib.addPoint(x, y, 0, 0));
    calib.setDataAt(0, "2024/01/01 00:00", 0);
    calib.setDataAt(1, "2024/01/01 00:00", 0);
    calib.setDataAt(2, "2024/01/01 00:00", 100);
    calib.setDataAt(3, 0, 100);
    calib.setDataAt(4, 0, 100);
    const axes = new wpd.CircularChartRecorderAxes();
    axes.calibrate(calib, "2024/01/01 00:00", "day", direction);
    return {
        axes,
        penAt
    };
}

// hours after T0 of a point, and its value
function ccrRead(axes, x, y) {
    const d = axes.pixelToData(x, y);
    return [(d[0] - Date.UTC(2024, 0, 1)) / 3600000, d[1]];
}

// the point turned about the chart's center by deg (clockwise on screen)
function ccrTurn([x, y], deg) {
    const t = deg * Math.PI / 180;
    const dx = x - 400,
        dy = y - 300;
    return [400 + dx * Math.cos(t) - dy * Math.sin(t), 300 + dx * Math.sin(t) + dy * Math.cos(t)];
}

QUnit.test("Calibration: points under the pen at T0, a quarter turn later or earlier", function(assert) {
    for (const side of [-1, 1]) {
        for (const direction of ["anticlockwise", "clockwise"]) {
            const {
                axes,
                penAt
            } = ccrAxes(side, direction);
            const what = "pen arc side " + side + ", " + direction;
            for (const r of [50, 100, 150]) {
                const [h, v] = ccrRead(axes, ...penAt(r));
                assert.ok(Math.abs(h) < 1e-6 || Math.abs(h - 24) < 1e-6, what + ": T0 at " + r + " px (" + h + " h)");
                assert.ok(Math.abs(v - (r - 50)) < 1e-6, what + ": value at " + r + " px (" + v + ")");
            }
            // later times are clockwise of earlier ones on a chart turning
            // anticlockwise, and the other way round
            const later = direction === "anticlockwise" ? 90 : -90;
            const [h6] = ccrRead(axes, ...ccrTurn(penAt(100), later));
            const [h18] = ccrRead(axes, ...ccrTurn(penAt(100), -later));
            assert.ok(Math.abs(h6 - 6) < 1e-6, what + ": a quarter turn is 6 h (" + h6 + ")");
            assert.ok(Math.abs(h18 - 18) < 1e-6, what + ": three quarters is 18 h (" + h18 + ")");
        }
    }
});

QUnit.test("A point just out of the pen's reach reads as at its end", function(assert) {
    const {
        axes
    } = ccrAxes(-1, "anticlockwise");
    // the pen reaches up to 400 px from the chart's center (pivot 200 px
    // away, arm 200 px): 401 px out, beyond the pivot
    const [h, v] = ccrRead(axes, 801, 300);
    assert.ok(isFinite(h), "a time, not NaN (" + h + ")");
    assert.ok(Math.abs(v - 351) < 1e-6, "its value (" + v + ")");
});
