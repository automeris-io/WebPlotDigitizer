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

// Radar (spider) charts. Calibration: the center (point 0) and the outer end
// of the first spoke (point 1), the number of spokes (evenly spaced from the
// first, clockwise by default) and the values at the center and at the
// spoke's end (the tip's radius is the same on every spoke). A spoke with
// its own scale has its own [center, tip] values (ranges). A data point
// belongs to the nearest spoke; its value is how far out along that spoke
// it is (its projection on the spoke).
wpd.RadarAxes = class extends wpd.AxesBase {
    constructor() {
        super();
        this.name = "Radar";
        this.calibration = null;
        this.dataPointsHaveLabels = false;
        // value overrides (R in Adjust Point) and the guided trace do not
        // apply to spokes
        this.supportsValueOverrides = false;
        this.supportsTrace = false;
        this._isCalibrated = false;
        this._spokes = 5;
        this._clockwise = true;
        this._min = 0;
        this._max = 100;
        this._ranges = null;
        this._metadata = {};
        this._c = null;
        this._r = 0;
        this._start = 0;
    }

    // options: {spokes, clockwise, min, max, ranges ([min, max] or null per
    // spoke)}
    calibrate(calibration, options) {
        this.calibration = calibration;
        this._isCalibrated = false;
        if (calibration == null || calibration.getCount() < 2) {
            return false;
        }
        const o = options || {};
        if (o.spokes != null) {
            const n = Math.round(Number(o.spokes));
            if (!(n >= 3 && n <= 360)) {
                return false;
            }
            this._spokes = n;
        }
        if (o.clockwise != null) {
            this._clockwise = o.clockwise !== false;
        }
        if (o.min != null) {
            this._min = Number(o.min);
        }
        if (o.max != null) {
            this._max = Number(o.max);
        }
        if (!Number.isFinite(this._min) || !Number.isFinite(this._max) || this._min === this._max) {
            return false;
        }
        if (o.ranges !== undefined) {
            this._ranges = wpd.RadarAxes.cleanRanges(o.ranges);
        }
        const c = calibration.getPoint(0),
            t = calibration.getPoint(1);
        const r = Math.hypot(t.px - c.px, t.py - c.py);
        if (!(r > 1)) {
            return false;
        }
        this._c = {
            x: c.px,
            y: c.py
        };
        this._r = r;
        this._start = Math.atan2(t.py - c.py, t.px - c.px);
        this._isCalibrated = true;
        return true;
    }

    // [[min, max] or null] per spoke, null when none is set
    static cleanRanges(ranges) {
        if (!Array.isArray(ranges)) {
            return null;
        }
        const out = ranges.map((r) => Array.isArray(r) && r.length === 2 && Number.isFinite(Number(r[0])) &&
            Number.isFinite(Number(r[1])) && Number(r[0]) !== Number(r[1]) ? [Number(r[0]), Number(r[1])] : null);
        return out.some((r) => r != null) ? out : null;
    }

    // "0:100, 0:5, , 10:20" (empty: the common scale) → ranges
    static parseRanges(text) {
        if (text == null || String(text).trim() === '') {
            return null;
        }
        return wpd.RadarAxes.cleanRanges(String(text).split(/[,;\n]/).map((part) => {
            const m = part.trim().match(/^(-?[\d.eE+]+)\s*(?::|\.\.|\s)\s*(-?[\d.eE+]+)$/);
            return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
        }));
    }

    static formatRanges(ranges) {
        return ranges == null ? '' : ranges.map((r) => r == null ? '' : r[0] + ':' + r[1]).join(', ');
    }

    isCalibrated() {
        return this._isCalibrated;
    }

    getOptions() {
        return {
            spokes: this._spokes,
            clockwise: this._clockwise,
            min: this._min,
            max: this._max,
            ranges: this._ranges == null ? null : this._ranges.map((r) => r == null ? null : r.slice())
        };
    }

    getSpokeCount() {
        return this._spokes;
    }

    isClockwise() {
        return this._clockwise;
    }

    setClockwise(isClockwise) {
        this._clockwise = isClockwise;
    }

    getCenter() {
        return Object.assign({}, this._c);
    }

    getRadius() {
        return this._r;
    }

    // the image angle (radians, y down) of spoke k (0-based)
    spokeAngle(k) {
        return this._start + (this._clockwise ? 1 : -1) * k * 2 * Math.PI / this._spokes;
    }

    // [value at the center, value at the tip] of spoke k
    rangeOf(k) {
        const r = this._ranges != null ? this._ranges[k] : null;
        return r != null ? r : [this._min, this._max];
    }

    // the names of the spokes (axes metadata categories, else Spoke 1...)
    spokeName(k) {
        const cats = Array.isArray(this._metadata.categories) ? this._metadata.categories : [];
        return k < cats.length ? cats[k] : 'Spoke ' + (k + 1);
    }

    // the spoke nearest to a pixel (0-based)
    spokeAt(px, py) {
        const a = Math.atan2(py - this._c.y, px - this._c.x);
        let d = (a - this._start) * (this._clockwise ? 1 : -1);
        d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        return Math.round(d / (2 * Math.PI / this._spokes)) % this._spokes;
    }

    // [spoke (1-based), value]
    pixelToData(px, py) {
        const k = this.spokeAt(px, py);
        const a = this.spokeAngle(k);
        const f = ((px - this._c.x) * Math.cos(a) + (py - this._c.y) * Math.sin(a)) / this._r;
        const [lo, hi] = this.rangeOf(k);
        return [k + 1, lo + f * (hi - lo)];
    }

    // the pixel of a value on spoke (1-based)
    dataToPixel(spoke, value) {
        const k = Math.round(spoke) - 1;
        const [lo, hi] = this.rangeOf(k);
        const f = (value - lo) / (hi - lo);
        const a = this.spokeAngle(k);
        return {
            x: this._c.x + f * this._r * Math.cos(a),
            y: this._c.y + f * this._r * Math.sin(a)
        };
    }

    pixelToLiveString(px, py) {
        const d = this.pixelToData(px, py);
        return this.spokeName(d[0] - 1) + ': ' + d[1].toPrecision(4);
    }


    numCalibrationPointsRequired() {
        return 2;
    }

    getDimensions() {
        return 2;
    }

    getAxesLabels() {
        return ['Spoke', 'Value'];
    }

    getSettings() {
        const opts = this.getOptions();
        return {
            spokes: opts.spokes,
            isClockwise: opts.clockwise,
            min: opts.min,
            max: opts.max,
            ranges: opts.ranges
        };
    }

    calibrateWithSettings(calibration, settings) {
        return this.calibrate(calibration, {
            spokes: settings.spokes,
            clockwise: settings.isClockwise !== false,
            min: settings.min,
            max: settings.max,
            ranges: settings.ranges
        });
    }
};

wpd.axesTypes.register(wpd.RadarAxes, 'RadarAxes', {
    dimensions: 2,
    labels: ['Center', 'Tip'],
    labelPositions: ['E', 'N'],
    maxPointCount: 2
});
