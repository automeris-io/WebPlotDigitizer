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

wpd.XYAxes = class extends wpd.AxesBase {
    constructor() {
        super();
        this._isCalibrated = false;
        this._isLogScaleX = false;
        this._isLogScaleY = false;
        this._isLogScaleXNegative = false;
        this._isLogScaleYNegative = false;
        this._isXDate = false;
        this._isYDate = false;
        this._noRotation = false;
        this._initialFormattingX = null;
        this._initialFormattingY = null;

        this._xmin = 0;
        this._xmax = 0;
        this._ymin = 0;
        this._ymax = 0;
        this._aMat = [0, 0, 0, 0];
        this._aInvMat = [0, 0, 0, 0];
        this._cVec = [0, 0];

        // Broken axes: more parts of the X or Y axis, each with its own
        // scale from two ticks ({p1: {x, y}, p2: {x, y}, v1, v2}: image
        // pixels and values). Positions along the axis are the main
        // calibration's (linear, or log10) values; a part maps them on
        // with its own line. Parts meet halfway between their nearest
        // ticks.
        this._breaks = {
            x: [],
            y: []
        };
        this._parts = {
            x: null,
            y: null
        };

        this.calibration = null;
        this.name = "XY";
    }

    // the main calibration's linear values at a pixel (before log)
    _rawAt(px, py) {
        const d = wpd.mat.mult2x2Vec(this._aMat, [px, py]);
        return [d[0] + this._cVec[0], d[1] + this._cVec[1]];
    }

    // a value in an axis' linear space (log10 on a log axis)
    _toLinear(axis, v) {
        const isLog = axis === 'x' ? this._isLogScaleX : this._isLogScaleY;
        const isNeg = axis === 'x' ? this._isLogScaleXNegative : this._isLogScaleYNegative;
        if (!isLog) {
            return v;
        }
        return isNeg ? Math.log10(-v) : Math.log10(v);
    }

    _parseValue(v) {
        if (typeof v === 'number') {
            return v;
        }
        const ip = new wpd.InputParser();
        const n = ip.parse(String(v));
        return ip.isValid ? n : NaN;
    }

    // the parts of each broken axis in order along it: {lo, hi (the
    // range of main-calibration positions), alpha, beta (linear value
    // = alpha + beta * position)}
    _prepareBreaks() {
        for (const axis of ['x', 'y']) {
            this._parts[axis] = null;
            if (!this._breaks[axis].length) {
                continue;
            }
            const idx = axis === 'x' ? 0 : 1;
            const main = axis === 'x' ? [this._xmin, this._xmax] : [this._ymin, this._ymax];
            const list = [{
                alpha: 0,
                beta: 1,
                ticks: main.slice().sort((a, b) => a - b)
            }];
            for (const b of this._breaks[axis]) {
                const u1 = this._rawAt(b.p1.x, b.p1.y)[idx];
                const u2 = this._rawAt(b.p2.x, b.p2.y)[idx];
                const l1 = this._toLinear(axis, this._parseValue(b.v1));
                const l2 = this._toLinear(axis, this._parseValue(b.v2));
                if (!(Number.isFinite(u1) && Number.isFinite(u2) && Number.isFinite(l1) && Number.isFinite(l2)) || u1 === u2) {
                    continue;
                }
                const beta = (l2 - l1) / (u2 - u1);
                list.push({
                    alpha: l1 - beta * u1,
                    beta,
                    ticks: [u1, u2].sort((a, b) => a - b)
                });
            }
            if (list.length < 2) {
                continue;
            }
            list.sort((a, b) => a.ticks[0] + a.ticks[1] - b.ticks[0] - b.ticks[1]);
            for (let k = 0; k < list.length; k++) {
                list[k].lo = k === 0 ? -Infinity : (list[k - 1].ticks[1] + list[k].ticks[0]) / 2;
                list[k].hi = k === list.length - 1 ? Infinity : (list[k].ticks[1] + list[k + 1].ticks[0]) / 2;
            }
            this._parts[axis] = list;
        }
    }

    _partAt(axis, u) {
        const list = this._parts[axis];
        for (const p of list) {
            if (u >= p.lo && u < p.hi) {
                return p;
            }
        }
        return list[list.length - 1];
    }

    // the main-calibration position of a linear value: in the part
    // whose range has it, else the nearest part
    _positionOf(axis, lin) {
        let best = null;
        let bestD = Infinity;
        for (const p of this._parts[axis]) {
            const u = (lin - p.alpha) / p.beta;
            const d = u < p.lo ? p.lo - u : (u > p.hi ? u - p.hi : 0);
            if (d < bestD) {
                bestD = d;
                best = u;
            }
        }
        return best;
    }

    _processCalibration(cal, isLogX, isLogY, noRotationCorrection) {
        if (cal.getCount() < 4) {
            return false;
        }

        const cp1 = cal.getPoint(0);
        const cp2 = cal.getPoint(1);
        const cp3 = cal.getPoint(2);
        const cp4 = cal.getPoint(3);
        const ip = new wpd.InputParser();

        const x1 = cp1.px;
        const y1 = cp1.py;
        const x2 = cp2.px;
        const y2 = cp2.py;
        const x3 = cp3.px;
        const y3 = cp3.py;
        const x4 = cp4.px;
        const y4 = cp4.py;

        // Validate X-Axes:
        let xmin = ip.parse(cp1.dx);
        if (!ip.isValid) {
            return false;
        }
        this._isXDate = ip.isDate;
        let xmax = ip.parse(cp2.dx);
        if (!ip.isValid || (ip.isDate !== this._isXDate)) {
            return false;
        }
        this._initialFormattingX = ip.formatting;

        // Validate Y-Axes:
        let ymin = ip.parse(cp3.dy);
        if (!ip.isValid) {
            return false;
        }
        this._isYDate = ip.isDate;
        let ymax = ip.parse(cp4.dy);
        if (!ip.isValid || (ip.isDate !== this._isYDate)) {
            return false;
        }
        this._initialFormattingY = ip.formatting;

        // log scales need both calibration values to be non-zero
        // and of the same sign, otherwise the result is NaN/Infinity
        const isValidLogRange = (a, b) => (a > 0 && b > 0) || (a < 0 && b < 0);
        if ((isLogX === true && !isValidLogRange(xmin, xmax)) ||
            (isLogY === true && !isValidLogRange(ymin, ymax))) {
            return false;
        }

        this._isLogScaleX = isLogX;
        this._isLogScaleY = isLogY;
        // reset in case this axes was previously calibrated with negative values
        this._isLogScaleXNegative = false;
        this._isLogScaleYNegative = false;
        this._noRotation = noRotationCorrection;

        // If x-axis is log scale
        if (this._isLogScaleX === true) {
            if (xmin < 0 && xmax < 0) {
                this._isLogScaleXNegative = true;
                xmin = Math.log10(-xmin);
                xmax = Math.log10(-xmax);
            } else {
                xmin = Math.log10(xmin);
                xmax = Math.log10(xmax);
            }
        }

        // If y-axis is log scale
        if (this._isLogScaleY === true) {
            if (ymin < 0 && ymax < 0) {
                this._isLogScaleYNegative = true;
                ymin = Math.log10(-ymin);
                ymax = Math.log10(-ymax);
            } else {
                ymin = Math.log10(ymin);
                ymax = Math.log10(ymax);
            }
        }

        this._xmin = xmin;
        this._xmax = xmax;
        this._ymin = ymin;
        this._ymax = ymax;

        const datMat = [xmin - xmax, 0, 0, ymin - ymax];
        const pixMat = [x1 - x2, x3 - x4, y1 - y2, y3 - y4];
        const aMat = wpd.mat.mult2x2(datMat, wpd.mat.inv2x2(pixMat));

        if (this._noRotation) {
            // avoid rotating the axes if this is selected.
            if (Math.abs(aMat[0] * aMat[3]) > Math.abs(aMat[1] * aMat[2])) {
                // snap to zero deg
                aMat[1] = 0;
                aMat[2] = 0;
                aMat[0] = (xmax - xmin) / (x2 - x1);
                aMat[3] = (ymax - ymin) / (y4 - y3);
            } else {
                // snap to +/- 90 deg since it appears x-axis is vertical and y is horizontal
                aMat[0] = 0;
                aMat[3] = 0;
                aMat[1] = (xmax - xmin) / (y2 - y1);
                aMat[2] = (ymax - ymin) / (x4 - x3);
            }
        }

        this._aMat = aMat;
        this._aInvMat = wpd.mat.inv2x2(aMat);
        this._cVec = [
            xmin - aMat[0] * x1 - aMat[1] * y1,
            ymin - aMat[2] * x3 - aMat[3] * y3
        ];

        this._prepareBreaks();
        return true;
    }

    getBounds() {
        return {
            x1: this._isLogScaleX ? Math.pow(10, this._xmin) : this._xmin,
            x2: this._isLogScaleX ? Math.pow(10, this._xmax) : this._xmax,
            y3: this._isLogScaleY ? Math.pow(10, this._ymin) : this._ymin,
            y4: this._isLogScaleY ? Math.pow(10, this._ymax) : this._ymax
        };
    }

    isCalibrated() {
        return this._isCalibrated;
    }

    calibrate(calib, isLogX, isLogY, noRotationCorrection) {
        this.calibration = calib;
        this._isCalibrated = this._processCalibration(calib, isLogX, isLogY, noRotationCorrection);
        return this._isCalibrated;
    }

    pixelToData(pxi, pyi) {
        const xp = parseFloat(pxi);
        const yp = parseFloat(pyi);
        const datVec = wpd.mat.mult2x2Vec(this._aMat, [xp, yp]);
        let xf = datVec[0] + this._cVec[0];
        let yf = datVec[1] + this._cVec[1];

        // broken axes: the part's own scale
        if (this._parts.x != null) {
            const p = this._partAt('x', xf);
            xf = p.alpha + p.beta * xf;
        }
        if (this._parts.y != null) {
            const p = this._partAt('y', yf);
            yf = p.alpha + p.beta * yf;
        }

        // if x-axis is log scale
        if (this._isLogScaleX === true) {
            xf = this._isLogScaleXNegative ? -Math.pow(10, xf) : Math.pow(10, xf);
        }

        // if y-axis is log scale
        if (this._isLogScaleY === true) {
            yf = this._isLogScaleYNegative ? -Math.pow(10, yf) : Math.pow(10, yf);
        }

        return [xf, yf];
    }

    dataToPixel(x, y) {
        if (this._isLogScaleX) {
            x = this._isLogScaleXNegative ? Math.log10(-x) : Math.log10(x);
        }
        if (this._isLogScaleY) {
            y = this._isLogScaleYNegative ? Math.log10(-y) : Math.log10(y);
        }
        if (this._parts.x != null) {
            x = this._positionOf('x', x);
        }
        if (this._parts.y != null) {
            y = this._positionOf('y', y);
        }

        const rtnPix = wpd.mat.mult2x2Vec(this._aInvMat, [x - this._cVec[0], y - this._cVec[1]]);
        return {
            x: rtnPix[0],
            y: rtnPix[1]
        };
    }

    pixelToLiveString(pxi, pyi) {
        const dataVal = this.pixelToData(pxi, pyi);
        const xStr = this._isXDate ?
            wpd.dateConverter.formatDateNumber(dataVal[0], this._initialFormattingX) :
            dataVal[0].toExponential(4);
        const yStr = this._isYDate ?
            wpd.dateConverter.formatDateNumber(dataVal[1], this._initialFormattingY) :
            dataVal[1].toExponential(4);
        return `${xStr}, ${yStr}`;
    }

    isDate(varIndex) {
        return varIndex === 0 ? this._isXDate : this._isYDate;
    }

    getInitialDateFormat(varIndex) {
        return varIndex === 0 ? this._initialFormattingX : this._initialFormattingY;
    }

    isLogX() {
        return this._isLogScaleX;
    }

    isLogXNegative() {
        return this._isLogScaleXNegative;
    }

    isLogY() {
        return this._isLogScaleY;
    }

    isLogYNegative() {
        return this._isLogScaleYNegative;
    }

    noRotation() {
        return this._noRotation;
    }

    getOrientation() {
        // Used by histogram auto-extract method only at the moment.
        // Just indicate increasing y-axis at the moment so that we can work with histograms.
        return {
            axes: 'Y',
            direction: 'increasing',
            angle: 90
        };
    }

    // {x: [...], y: [...]}: the breaks (two ticks of another part each)
    getBreaks() {
        return JSON.parse(JSON.stringify(this._breaks));
    }

    hasBreaks() {
        return this._breaks.x.length > 0 || this._breaks.y.length > 0;
    }

    setBreaks(obj) {
        const clean = (list) => Array.isArray(list) ? list.filter((b) => b != null && b.p1 != null && b.p2 != null)
            .map((b) => ({
                p1: {
                    x: +b.p1.x,
                    y: +b.p1.y
                },
                p2: {
                    x: +b.p2.x,
                    y: +b.p2.y
                },
                v1: b.v1,
                v2: b.v2
            })) : [];
        this._breaks = {
            x: clean(obj && obj.x),
            y: clean(obj && obj.y)
        };
        if (this._isCalibrated) {
            this._prepareBreaks();
        }
    }

    // Another part of the X or Y axis from two of its ticks; false when
    // the ticks are not usable (same place, bad values, a log axis with
    // values of the other sign) or overlap a part already there
    addBreak(axis, b) {
        if ((axis !== 'x' && axis !== 'y') || !this._isCalibrated) {
            return false;
        }
        const idx = axis === 'x' ? 0 : 1;
        const u1 = this._rawAt(b.p1.x, b.p1.y)[idx];
        const u2 = this._rawAt(b.p2.x, b.p2.y)[idx];
        const l1 = this._toLinear(axis, this._parseValue(b.v1));
        const l2 = this._toLinear(axis, this._parseValue(b.v2));
        if (!(Number.isFinite(l1) && Number.isFinite(l2)) || l1 === l2 || !(Math.abs(u2 - u1) > 1e-9)) {
            return false;
        }
        const lo = Math.min(u1, u2);
        const hi = Math.max(u1, u2);
        const taken = [axis === 'x' ? [this._xmin, this._xmax] : [this._ymin, this._ymax]];
        for (const o of this._breaks[axis]) {
            taken.push([this._rawAt(o.p1.x, o.p1.y)[idx], this._rawAt(o.p2.x, o.p2.y)[idx]]);
        }
        for (const t of taken) {
            if (lo < Math.max(t[0], t[1]) && hi > Math.min(t[0], t[1])) {
                return false;
            }
        }
        const next = this.getBreaks();
        next[axis].push(b);
        this.setBreaks(next);
        return true;
    }

    // Where the parts meet, as lines across the image (for drawing):
    // [{axis, a: {x, y}, b: {x, y}}]
    getBreakLines() {
        const out = [];
        for (const axis of ['x', 'y']) {
            if (this._parts[axis] == null) {
                continue;
            }
            for (let k = 1; k < this._parts[axis].length; k++) {
                const u = this._parts[axis][k].lo;
                // the line u = const, from one end of the other axis to
                // the other (main calibration values) and a bit beyond
                const other = axis === 'x' ? [this._ymin, this._ymax] : [this._xmin, this._xmax];
                const span = other[1] - other[0];
                const ends = [other[0] - 0.05 * span, other[1] + 0.05 * span].map((w) => {
                    const v = axis === 'x' ? [u - this._cVec[0], w - this._cVec[1]] : [w - this._cVec[0], u - this._cVec[1]];
                    const q = wpd.mat.mult2x2Vec(this._aInvMat, v);
                    return {
                        x: q[0],
                        y: q[1]
                    };
                });
                out.push({
                    axis,
                    a: ends[0],
                    b: ends[1]
                });
            }
        }
        return out;
    }

    numCalibrationPointsRequired() {
        return 4;
    }

    getDimensions() {
        return 2;
    }

    getAxesLabels() {
        return ['X', 'Y'];
    }

    getSettings() {
        const settings = {
            isLogX: this.isLogX(),
            isLogY: this.isLogY(),
            noRotation: this.noRotation()
        };
        if (this.hasBreaks()) {
            settings.breaks = this.getBreaks();
        }
        return settings;
    }

    calibrateWithSettings(calibration, settings, context) {
        const ok = this.calibrate(calibration, settings.isLogX, settings.isLogY, settings.noRotation);
        // breaks are moved with the image edit itself
        if (settings.breaks != null && !(context && context.recalibrate)) {
            this.setBreaks(settings.breaks);
        }
        return ok;
    }
};

wpd.axesTypes.register(wpd.XYAxes, 'XYAxes', {
    dimensions: 2,
    labels: ['X1', 'X2', 'Y1', 'Y2'],
    labelPositions: ['N', 'N', 'E', 'E'],
    maxPointCount: 4
});

// a secondary Y axes (metadata secondaryOf) has its Y points on the right
wpd.XYAxes.calibrationSpecFor = function(saved) {
    const spec = wpd.XYAxes.calibrationSpec;
    if (saved.metadata && saved.metadata.secondaryOf != null) {
        spec.labelPositions = ['N', 'N', 'W', 'W'];
    }
    return spec;
};
