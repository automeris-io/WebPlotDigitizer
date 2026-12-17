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

var wpd = wpd || {};

// Pie and donut charts. Calibration: the center (point 0) and a point on the
// rim where angles start (point 1), the direction (clockwise by default) and
// the pie's shape (round, or an ellipse for a tilted pie: axis ratio and
// tilt, from "Detect Pie"). Data points are wedge boundaries: each wedge
// runs from its boundary to the next one in the direction, so the wedges
// always add up to 100% whatever order the boundaries were added in.
wpd.PieAxes = class extends wpd.AxesBase {
    constructor() {
        super();
        this.name = "Pie";
        this.calibration = null;
        this.dataPointsHaveLabels = true;
        this.dataPointsLabelPrefix = 'Wedge';
        // value overrides (R in Adjust Point) do not apply to wedges
        this.supportsValueOverrides = false;
        this._isCalibrated = false;
        this._clockwise = true;
        this._ratio = 1; // minor/major axis of a tilted pie
        this._tilt = 0; // the major axis' angle (radians)
        this._inner = 0; // a donut's hole radius over the rim's
        this._metadata = {};
        this._e = null;
        this._start = 0;
    }

    calibrate(calibration, isClockwise, shape) {
        this.calibration = calibration;
        this._isCalibrated = false;
        if (calibration == null || calibration.getCount() < 2) {
            return false;
        }
        this._clockwise = isClockwise !== false;
        if (shape != null) {
            this._ratio = shape.ratio > 0 && shape.ratio <= 1 ? shape.ratio : 1;
            this._tilt = isFinite(shape.tilt) ? shape.tilt : 0;
            this._inner = shape.inner > 0 && shape.inner < 1 ? shape.inner : 0;
        }
        const c = calibration.getPoint(0),
            s = calibration.getPoint(1);
        // the ellipse through the start point
        const e0 = {
            cx: c.px,
            cy: c.py,
            a: 1,
            b: this._ratio,
            phi: this._tilt
        };
        const q = wpd.pieFinder.toUnit(e0, s.px, s.py);
        const scale = Math.hypot(q.u, q.v);
        if (!(scale > 1e-6)) {
            return false;
        }
        this._e = {
            cx: c.px,
            cy: c.py,
            a: scale,
            b: scale * this._ratio,
            phi: this._tilt
        };
        this._start = wpd.pieFinder.angleOf(this._e, s.px, s.py);
        this._isCalibrated = true;
        return true;
    }

    isCalibrated() {
        return this._isCalibrated;
    }

    isClockwise() {
        return this._clockwise;
    }

    getShape() {
        return {
            ratio: this._ratio,
            tilt: this._tilt,
            inner: this._inner
        };
    }

    // (call calibrate afterwards)
    setShape(shape) {
        this._ratio = shape.ratio;
        this._tilt = shape.tilt;
        this._inner = shape.inner;
    }

    setClockwise(isClockwise) {
        this._clockwise = isClockwise;
    }

    // the ellipse of the rim through the start point ({cx, cy, a, b, phi})
    getEllipse() {
        return this._e == null ? null : Object.assign({}, this._e);
    }

    // degrees from the start, in the direction, 0 <= angle < 360
    angleAt(px, py) {
        let d = wpd.pieFinder.angleOf(this._e, px, py) - this._start;
        if (!this._clockwise) {
            d = -d;
        }
        let deg = d * 180 / Math.PI;
        deg = ((deg % 360) + 360) % 360;
        return deg >= 360 - 1e-9 ? 0 : deg;
    }

    // [angle (degrees from the start), the same as a percentage of the circle]
    pixelToData(px, py) {
        const a = this.angleAt(px, py);
        return [a, a / 3.6];
    }

    // the point at an angle (degrees from the start) f times out to the rim
    dataToPixel(angle, f) {
        const sign = this._clockwise ? 1 : -1;
        const t = this._start + sign * angle * Math.PI / 180;
        return wpd.pieFinder.pointAt(this._e, t, f == null ? 1 : f);
    }

    pixelToLiveString(px, py) {
        const d = this.pixelToData(px, py);
        return d[0].toFixed(2) + '° (' + d[1].toFixed(2) + '%)';
    }

    // The wedges of a dataset's boundary points, one per point, in point
    // order: {index, start (degrees), sweep (degrees), percent}
    wedgesOf(dataset) {
        const pts = [];
        for (let i = 0; i < dataset.getCount(); i++) {
            const p = dataset.getPixel(i);
            pts.push({
                index: i,
                start: this.angleAt(p.x, p.y)
            });
        }
        const sorted = pts.slice().sort((a, b) => a.start - b.start || a.index - b.index);
        for (let k = 0; k < sorted.length; k++) {
            const next = sorted[(k + 1) % sorted.length];
            let sweep = next.start - sorted[k].start;
            if (sweep <= 0 && sorted.length > 1) {
                sweep += 360;
            }
            if (sorted.length === 1) {
                sweep = 360;
            }
            sorted[k].sweep = sweep;
            sorted[k].percent = sweep / 3.6;
        }
        return pts;
    }


    numCalibrationPointsRequired() {
        return 2;
    }

    getDimensions() {
        return 2;
    }

    getAxesLabels() {
        return ['Angle', 'Percent'];
    }

    getSettings() {
        const shape = this.getShape();
        return {
            isClockwise: this.isClockwise(),
            ratio: shape.ratio,
            tilt: shape.tilt,
            inner: shape.inner
        };
    }

    calibrateWithSettings(calibration, settings) {
        return this.calibrate(calibration, settings.isClockwise !== false, {
            ratio: settings.ratio,
            tilt: settings.tilt,
            inner: settings.inner
        });
    }
};

wpd.axesTypes.register(wpd.PieAxes, 'PieAxes', {
    dimensions: 2,
    labels: ['Center', 'Start'],
    labelPositions: ['E', 'N'],
    maxPointCount: 2
});
