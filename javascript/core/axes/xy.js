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

wpd.XYAxes = (function() {
    var AxesObj = function() {
        var calibration, isCalibrated = false,
            isLogScaleX = false,
            isLogScaleY = false,
            isLogScaleXNegative = false,
            isLogScaleYNegative = false,

            isXDate = false,
            isYDate = false,
            noRotation = false,


            initialFormattingX, initialFormattingY,

            x1, x2, x3, x4, y1, y2, y3, y4, xmin, xmax, ymin, ymax,
            a_mat = [0, 0, 0, 0],
            a_inv_mat = [0, 0, 0, 0],
            c_vec = [0, 0],

            // Broken axes: more parts of the X or Y axis, each with its own
            // scale from two ticks ({p1: {x, y}, p2: {x, y}, v1, v2}: image
            // pixels and values). Positions along the axis are the main
            // calibration's (linear, or log10) values; a part maps them on
            // with its own line. Parts meet halfway between their nearest
            // ticks.
            breaks = {
                x: [],
                y: []
            },
            parts = {
                x: null,
                y: null
            },

            // the main calibration's linear values at a pixel (before log)
            rawAt = function(px, py) {
                const d = wpd.mat.mult2x2Vec(a_mat, [px, py]);
                return [d[0] + c_vec[0], d[1] + c_vec[1]];
            },

            // a value in an axis' linear space (log10 on a log axis)
            toLinear = function(axis, v) {
                const isLog = axis === 'x' ? isLogScaleX : isLogScaleY;
                const isNeg = axis === 'x' ? isLogScaleXNegative : isLogScaleYNegative;
                if (!isLog) {
                    return v;
                }
                return isNeg ? Math.log(-v) / Math.log(10) : Math.log(v) / Math.log(10);
            },

            parseValue = function(v) {
                if (typeof v === 'number') {
                    return v;
                }
                const ip = new wpd.InputParser();
                const n = ip.parse(String(v));
                return ip.isValid ? n : NaN;
            },

            // the parts of each broken axis in order along it: {lo, hi (the
            // range of main-calibration positions), alpha, beta (linear value
            // = alpha + beta * position)}
            prepareBreaks = function() {
                for (const axis of ['x', 'y']) {
                    parts[axis] = null;
                    if (!breaks[axis].length) {
                        continue;
                    }
                    const idx = axis === 'x' ? 0 : 1;
                    const main = axis === 'x' ? [xmin, xmax] : [ymin, ymax];
                    const list = [{
                        alpha: 0,
                        beta: 1,
                        ticks: main.slice().sort((a, b) => a - b)
                    }];
                    for (const b of breaks[axis]) {
                        const u1 = rawAt(b.p1.x, b.p1.y)[idx],
                            u2 = rawAt(b.p2.x, b.p2.y)[idx];
                        const l1 = toLinear(axis, parseValue(b.v1)),
                            l2 = toLinear(axis, parseValue(b.v2));
                        if (!(Number.isFinite(u1) && Number.isFinite(u2) && Number.isFinite(l1) && Number.isFinite(l2)) || u1 === u2) {
                            continue;
                        }
                        const beta = (l2 - l1) / (u2 - u1);
                        list.push({
                            alpha: l1 - beta * u1,
                            beta: beta,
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
                    parts[axis] = list;
                }
            },

            partAt = function(axis, u) {
                const list = parts[axis];
                for (const p of list) {
                    if (u >= p.lo && u < p.hi) {
                        return p;
                    }
                }
                return list[list.length - 1];
            },

            // the main-calibration position of a linear value: in the part
            // whose range has it, else the nearest part
            positionOf = function(axis, lin) {
                let best = null,
                    bestD = Infinity;
                for (const p of parts[axis]) {
                    const u = (lin - p.alpha) / p.beta;
                    const d = u < p.lo ? p.lo - u : (u > p.hi ? u - p.hi : 0);
                    if (d < bestD) {
                        bestD = d;
                        best = u;
                    }
                }
                return best;
            },

            processCalibration = function(cal, isLogX, isLogY, noRotationCorrection) {
                if (cal.getCount() < 4) {
                    return false;
                }

                let cp1 = cal.getPoint(0),
                    cp2 = cal.getPoint(1),
                    cp3 = cal.getPoint(2),
                    cp4 = cal.getPoint(3),
                    ip = new wpd.InputParser(),
                    dat_mat, pix_mat;

                x1 = cp1.px;
                y1 = cp1.py;
                x2 = cp2.px;
                y2 = cp2.py;
                x3 = cp3.px;
                y3 = cp3.py;
                x4 = cp4.px;
                y4 = cp4.py;

                xmin = cp1.dx;
                xmax = cp2.dx;
                ymin = cp3.dy;
                ymax = cp4.dy;

                // Check for dates, validity etc.

                // Validate X-Axes:
                xmin = ip.parse(xmin);
                if (!ip.isValid) {
                    return false;
                }
                isXDate = ip.isDate;
                xmax = ip.parse(xmax);
                if (!ip.isValid || (ip.isDate != isXDate)) {
                    return false;
                }
                initialFormattingX = ip.formatting;

                // Validate Y-Axes:
                ymin = ip.parse(ymin);
                if (!ip.isValid) {
                    return false;
                }
                isYDate = ip.isDate;
                ymax = ip.parse(ymax);
                if (!ip.isValid || (ip.isDate != isYDate)) {
                    return false;
                }
                initialFormattingY = ip.formatting;

                // log scales need both calibration values to be non-zero
                // and of the same sign, otherwise the result is NaN/Infinity
                const isValidLogRange = (a, b) => (a > 0 && b > 0) || (a < 0 && b < 0);
                if ((isLogX === true && !isValidLogRange(xmin, xmax)) ||
                    (isLogY === true && !isValidLogRange(ymin, ymax))) {
                    return false;
                }

                isLogScaleX = isLogX;
                isLogScaleY = isLogY;
                // reset in case this axes was previously calibrated with negative values
                isLogScaleXNegative = false;
                isLogScaleYNegative = false;
                noRotation = noRotationCorrection;

                // If x-axis is log scale
                if (isLogScaleX === true) {
                    if (xmin < 0 && xmax < 0) {
                        isLogScaleXNegative = true;
                        xmin = Math.log(-xmin) / Math.log(10);
                        xmax = Math.log(-xmax) / Math.log(10);
                    } else {
                        xmin = Math.log(xmin) / Math.log(10);
                        xmax = Math.log(xmax) / Math.log(10);
                    }
                }

                // If y-axis is log scale
                if (isLogScaleY === true) {
                    if (ymin < 0 && ymax < 0) {
                        isLogScaleYNegative = true;
                        ymin = Math.log(-ymin) / Math.log(10);
                        ymax = Math.log(-ymax) / Math.log(10);
                    } else {
                        ymin = Math.log(ymin) / Math.log(10);
                        ymax = Math.log(ymax) / Math.log(10);
                    }
                }

                dat_mat = [xmin - xmax, 0, 0, ymin - ymax];
                pix_mat = [x1 - x2, x3 - x4, y1 - y2, y3 - y4];

                a_mat = wpd.mat.mult2x2(dat_mat, wpd.mat.inv2x2(pix_mat));

                if (noRotation) {
                    // avoid rotating the axes if this is selected.
                    if (Math.abs(a_mat[0] * a_mat[3]) > Math.abs(a_mat[1] * a_mat[2])) {
                        // snap to zero deg
                        a_mat[1] = 0;
                        a_mat[2] = 0;
                        a_mat[0] = (xmax - xmin) / (x2 - x1);
                        a_mat[3] = (ymax - ymin) / (y4 - y3);
                    } else {
                        // snap to +/- 90 deg since it appears x-axis is vertical and y is horizontal
                        a_mat[0] = 0;
                        a_mat[3] = 0;
                        a_mat[1] = (xmax - xmin) / (y2 - y1);
                        a_mat[2] = (ymax - ymin) / (x4 - x3);
                    }
                }

                a_inv_mat = wpd.mat.inv2x2(a_mat);
                c_vec[0] = xmin - a_mat[0] * x1 - a_mat[1] * y1;
                c_vec[1] = ymin - a_mat[2] * x3 - a_mat[3] * y3;

                calibration = cal;
                prepareBreaks();
                return true;
            };

        this.getBounds = function() {
            return {
                x1: isLogScaleX ? Math.pow(10, xmin) : xmin,
                x2: isLogScaleX ? Math.pow(10, xmax) : xmax,
                y3: isLogScaleY ? Math.pow(10, ymin) : ymin,
                y4: isLogScaleY ? Math.pow(10, ymax) : ymax
            };
        };

        this.isCalibrated = function() {
            return isCalibrated;
        };

        this.calibration = null;

        this.calibrate = function(calib, isLogX, isLogY, noRotationCorrection) {
            this.calibration = calib;
            isCalibrated = processCalibration(calib, isLogX, isLogY, noRotationCorrection);
            return isCalibrated;
        };

        this.pixelToData = function(pxi, pyi) {
            let data = [],
                xp, yp, xf, yf, dat_vec;

            xp = parseFloat(pxi);
            yp = parseFloat(pyi);

            dat_vec = wpd.mat.mult2x2Vec(a_mat, [xp, yp]);
            dat_vec[0] = dat_vec[0] + c_vec[0];
            dat_vec[1] = dat_vec[1] + c_vec[1];

            xf = dat_vec[0];
            yf = dat_vec[1];

            // broken axes: the part's own scale
            if (parts.x != null) {
                const p = partAt('x', xf);
                xf = p.alpha + p.beta * xf;
            }
            if (parts.y != null) {
                const p = partAt('y', yf);
                yf = p.alpha + p.beta * yf;
            }

            // if x-axis is log scale
            if (isLogScaleX === true) {
                xf = isLogScaleXNegative ? -Math.pow(10, xf) : Math.pow(10, xf);
            }

            // if y-axis is log scale
            if (isLogScaleY === true) {
                yf = isLogScaleYNegative ? -Math.pow(10, yf) : Math.pow(10, yf);
            }

            data[0] = xf;
            data[1] = yf;

            return data;
        };

        this.dataToPixel = function(x, y) {
            let xf, yf, dat_vec, rtnPix;

            if (isLogScaleX) {
                x = isLogScaleXNegative ? Math.log(-x) / Math.log(10) : Math.log(x) / Math.log(10);
            }
            if (isLogScaleY) {
                y = isLogScaleYNegative ? Math.log(-y) / Math.log(10) : Math.log(y) / Math.log(10);
            }
            if (parts.x != null) {
                x = positionOf('x', x);
            }
            if (parts.y != null) {
                y = positionOf('y', y);
            }

            dat_vec = [x - c_vec[0], y - c_vec[1]];
            rtnPix = wpd.mat.mult2x2Vec(a_inv_mat, dat_vec);

            xf = rtnPix[0];
            yf = rtnPix[1];

            return {
                x: xf,
                y: yf
            };
        };

        this.pixelToLiveString = function(pxi, pyi) {
            let rtnString = '';
            const dataVal = this.pixelToData(pxi, pyi);
            if (isXDate) {
                rtnString += wpd.dateConverter.formatDateNumber(dataVal[0], initialFormattingX);
            } else {
                rtnString += dataVal[0].toExponential(4);
            }
            rtnString += ', ';

            if (isYDate) {
                rtnString += wpd.dateConverter.formatDateNumber(dataVal[1], initialFormattingY);
            } else {
                rtnString += dataVal[1].toExponential(4);
            }
            return rtnString;
        };

        this.isDate = function(varIndex) {
            if (varIndex === 0) {
                return isXDate;
            } else {
                return isYDate;
            }
        };

        this.getInitialDateFormat = function(varIndex) {
            if (varIndex === 0) {
                return initialFormattingX;
            } else {
                return initialFormattingY;
            }
        };

        this.isLogX = function() {
            return isLogScaleX;
        };

        this.isLogXNegative = function() {
            return isLogScaleXNegative;
        }

        this.isLogY = function() {
            return isLogScaleY;
        };

        this.isLogYNegative = function() {
            return isLogScaleYNegative;
        }

        this.noRotation = function() {
            return noRotation;
        };

        this.getOrientation = function() {
            // Used by histogram auto-extract method only at the moment.
            // Just indicate increasing y-axis at the moment so that we can work with histograms.
            return {
                axes: 'Y',
                direction: 'increasing',
                angle: 90
            };
        };

        // {x: [...], y: [...]}: the breaks (two ticks of another part each)
        this.getBreaks = function() {
            return JSON.parse(JSON.stringify(breaks));
        };

        this.hasBreaks = function() {
            return breaks.x.length > 0 || breaks.y.length > 0;
        };

        this.setBreaks = function(obj) {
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
            breaks = {
                x: clean(obj && obj.x),
                y: clean(obj && obj.y)
            };
            if (isCalibrated) {
                prepareBreaks();
            }
        };

        // Another part of the X or Y axis from two of its ticks; false when
        // the ticks are not usable (same place, bad values, a log axis with
        // values of the other sign) or overlap a part already there
        this.addBreak = function(axis, b) {
            if ((axis !== 'x' && axis !== 'y') || !isCalibrated) {
                return false;
            }
            const idx = axis === 'x' ? 0 : 1;
            const u1 = rawAt(b.p1.x, b.p1.y)[idx],
                u2 = rawAt(b.p2.x, b.p2.y)[idx];
            const l1 = toLinear(axis, parseValue(b.v1)),
                l2 = toLinear(axis, parseValue(b.v2));
            if (!(Number.isFinite(l1) && Number.isFinite(l2)) || l1 === l2 || !(Math.abs(u2 - u1) > 1e-9)) {
                return false;
            }
            const lo = Math.min(u1, u2),
                hi = Math.max(u1, u2);
            const taken = [axis === 'x' ? [xmin, xmax] : [ymin, ymax]];
            for (const o of breaks[axis]) {
                taken.push([rawAt(o.p1.x, o.p1.y)[idx], rawAt(o.p2.x, o.p2.y)[idx]]);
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
        };

        // Where the parts meet, as lines across the image (for drawing):
        // [{axis, a: {x, y}, b: {x, y}}]
        this.getBreakLines = function() {
            const out = [];
            for (const axis of ['x', 'y']) {
                if (parts[axis] == null) {
                    continue;
                }
                for (let k = 1; k < parts[axis].length; k++) {
                    const u = parts[axis][k].lo;
                    // the line u = const, from one end of the other axis to
                    // the other (main calibration values) and a bit beyond
                    const other = axis === 'x' ? [ymin, ymax] : [xmin, xmax];
                    const span = other[1] - other[0];
                    const ends = [other[0] - 0.05 * span, other[1] + 0.05 * span].map((w) => {
                        const v = axis === 'x' ? [u - c_vec[0], w - c_vec[1]] : [w - c_vec[0], u - c_vec[1]];
                        const q = wpd.mat.mult2x2Vec(a_inv_mat, v);
                        return {
                            x: q[0],
                            y: q[1]
                        };
                    });
                    out.push({
                        axis: axis,
                        a: ends[0],
                        b: ends[1]
                    });
                }
            }
            return out;
        };


        this.name = "XY";
    };

    AxesObj.prototype.numCalibrationPointsRequired = function() {
        return 4;
    };

    AxesObj.prototype.getDimensions = function() {
        return 2;
    };

    AxesObj.prototype.getAxesLabels = function() {
        return ['X', 'Y'];
    };

    wpd.axesTypes.register(AxesObj, 'XYAxes', {
        dimensions: 2,
        labels: ['X1', 'X2', 'Y1', 'Y2'],
        labelPositions: ['N', 'N', 'E', 'E'],
        maxPointCount: 4
    });

    // a secondary Y axes (metadata secondaryOf) has its Y points on the right
    AxesObj.calibrationSpecFor = function(saved) {
        const spec = AxesObj.calibrationSpec;
        if (saved.metadata && saved.metadata.secondaryOf != null) {
            spec.labelPositions = ['N', 'N', 'W', 'W'];
        }
        return spec;
    };

    AxesObj.prototype.getSettings = function() {
        const settings = {
            isLogX: this.isLogX(),
            isLogY: this.isLogY(),
            noRotation: this.noRotation()
        };
        if (this.hasBreaks()) {
            settings.breaks = this.getBreaks();
        }
        return settings;
    };

    AxesObj.prototype.calibrateWithSettings = function(calibration, settings, context) {
        const ok = this.calibrate(calibration, settings.isLogX, settings.isLogY, settings.noRotation);
        // breaks are moved with the image edit itself
        if (settings.breaks != null && !(context && context.recalibrate)) {
            this.setBreaks(settings.breaks);
        }
        return ok;
    };

    return AxesObj;
})();
