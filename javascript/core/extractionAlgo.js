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

// Base class of the extraction algorithms (DOM-free): the parameters they
// declare and their saved form. A subclass gives
//
//   static get algoType()  the name saved as algoType (wpd.AutoDetectionData
//                          picks the class by it when a project loads)
//   static get params()    [{key, label, unit, value, parse, load}]:
//     key    the parameter's name in getParamList/setParams/getParams and in
//            the saved JSON; the value is kept in this['_' + key]
//     label  shown in the parameter table
//     unit   a string, or a function of the axes
//     value  the starting value
//     parse  (value, current, axes) → new value, for setParams (values
//            typed in the table come as strings); default parseFloat
//     show   (value, axes) → what the table shows (default the value)
//     align  (value, axes) → the value as the axes read it now (alignToAxes)
//     load   (value, current) → new value, for deserialize; default the
//            saved value as it is
//
// and overrides setAxesDefaults(axes) for starting values that depend on the
// axes (applied by getParamList until the algorithm has run), savedForm() to
// save more than algoType and the parameters, deserialize(obj) to read it.
// run(autoDetector, dataSeries, axes, imageData) sets _wasRun; serialize()
// gives null until then, so a dataset that never ran saves no algorithm.
wpd.ExtractionAlgo = class {
    static get algoType() {
        return null;
    }

    static get params() {
        return [];
    }

    constructor() {
        this._wasRun = false;
        for (const p of this.constructor.params) {
            this['_' + p.key] = p.value;
        }
    }

    // starting values from the axes (e.g. X/Y ranges from the calibration)
    setAxesDefaults(axes) {}

    // values brought in line with the axes (params with align: times of
    // day on a time-only axis); run calls it before using them
    alignToAxes(axes) {
        if (axes == null) {
            return;
        }
        for (const p of this.constructor.params) {
            if (p.align) {
                this['_' + p.key] = p.align(this['_' + p.key], axes);
            }
        }
    }
    // {key: [label, unit, value]}, the table wpd.algoManager renders
    getParamList(axes) {
        if (!this._wasRun && axes != null) {
            this.setAxesDefaults(axes);
        }
        this.alignToAxes(axes);
        const list = {};
        for (const p of this.constructor.params) {
            const value = this['_' + p.key];
            list[p.key] = [p.label, typeof p.unit === 'function' ? p.unit(axes) : p.unit, p.show ? p.show(value, axes) : value];
        }
        return list;
    }

    // params: {key: value}, as numbers or as typed in the table (strings,
    // read for the axes: dates on a date axis)
    setParams(params, axes) {
        const values = params || {};
        for (const p of this.constructor.params) {
            const field = '_' + p.key;
            this[field] = (p.parse || wpd.ExtractionAlgo.parse.number)(values[p.key], this[field], axes);
        }
    }

    getParams() {
        const values = {};
        for (const p of this.constructor.params) {
            values[p.key] = this['_' + p.key];
        }
        return values;
    }

    // what serialize() saves after a run: algoType, then the parameters in
    // their declared order
    savedForm() {
        return Object.assign({
            algoType: this.constructor.algoType
        }, this.getParams());
    }

    serialize() {
        return this._wasRun ? this.savedForm() : null;
    }

    deserialize(obj) {
        for (const p of this.constructor.params) {
            const field = '_' + p.key;
            this[field] = p.load ? p.load(obj[p.key], this[field]) : obj[p.key];
        }
        this._wasRun = true;
    }
};

// parse functions for params: (value, current) → new value
wpd.ExtractionAlgo.parse = {
    // any number, NaN included
    number: (v) => parseFloat(v),
    // a finite number, else the current value
    finite: (v, current) => v != null && isFinite(parseFloat(v)) ? parseFloat(v) : current,
    // a positive number, else the current value
    positive: (v, current) => parseFloat(v) > 0 ? parseFloat(v) : current,
    // a positive number, else 'auto'
    positiveOrAuto: (v) => parseFloat(v) > 0 ? parseFloat(v) : 'auto'
};
// Params in data units on a date axis (X: 0, Y: 1 of XY axes), whose values
// are milliseconds: shown and typed as dates or times in the axis' format,
// steps in a unit that suits the axis' range (days over two days or more,
// minutes over two hours or more, else seconds: 1 pm to 3 pm steps in
// minutes). Numbers are kept as they are (saved values, the digitize tool);
// strings are read as the table shows them.
wpd.ExtractionAlgo.dates = (function() {
    const SECOND = 1000,
        MINUTE = 60 * SECOND,
        DAY = 24 * 60 * MINUTE;
    const isDate = (axes, i) => axes != null && axes instanceof wpd.XYAxes && axes.isDate(i);
    const format = (axes, i) => axes.getInitialDateFormat(i) || 'yyyy/mm/dd';
    // the step unit for an axis range (ms)
    const unitFor = (range) => range >= 2 * DAY ? {
        name: 'Days',
        ms: DAY
    } : range >= 2 * 60 * MINUTE ? {
        name: 'Minutes',
        ms: MINUTE
    } : {
        name: 'Seconds',
        ms: SECOND
    };
    const rangeOf = (axes, i) => {
        const b = axes.getBounds();
        return Math.abs(i === 0 ? b.x2 - b.x1 : b.y4 - b.y3);
    };
    const stepUnit = (axes, i) => unitFor(rangeOf(axes, i));
    // a time alone (no date in the axis' format) is a time of day: 0..DAY ms
    const isTimeOnly = (axes, i) => isDate(axes, i) && !/y/i.test(format(axes, i));
    const other = (unit, axes) => typeof unit === 'function' ? unit(axes) : unit;
    return {
        DAY: DAY,
        MINUTE: MINUTE,
        SECOND: SECOND,
        isDate: isDate,
        isTimeOnly: isTimeOnly,
        unitFor: unitFor,
        // a value on axis i as the axis reads it now: on a time-only axis,
        // the time of day (projects saved before times were on a fixed day
        // kept the day they were made on)
        normalize(v, axes, i) {
            if (isTimeOnly(axes, i) && typeof v === 'number' && isFinite(v) && (v >= DAY || v < 0)) {
                return ((v % DAY) + DAY) % DAY;
            }
            return v;
        },
        // a value on axis i: {unit, show, parse}, other units as `unit`
        value(i, unit) {
            return {
                unit: (axes) => isDate(axes, i) ? (isTimeOnly(axes, i) ? 'Time' : 'Date') : other(unit, axes),
                align: (v, axes) => wpd.ExtractionAlgo.dates.normalize(v, axes, i),
                show: (v, axes) => isDate(axes, i) && typeof v === 'number' && isFinite(v) ? wpd.dateConverter.formatDateNumber(v, format(axes, i)) : v,
                parse: (v, current, axes) => {
                    if (typeof v === 'string' && isDate(axes, i)) {
                        const d = wpd.dateConverter.parse(v.trim());
                        if (d != null) {
                            return d;
                        }
                    }
                    return parseFloat(v);
                }
            };
        },
        // a step along axis i: days, minutes or seconds on a date axis
        step(i, unit) {
            return {
                unit: (axes) => isDate(axes, i) ? stepUnit(axes, i).name : other(unit, axes),
                show: (v, axes) => isDate(axes, i) && typeof v === 'number' && isFinite(v) ? +(v / stepUnit(axes, i).ms).toPrecision(6) : v,
                parse: (v, current, axes) => typeof v === 'string' && isDate(axes, i) ? parseFloat(v) * stepUnit(axes, i).ms : parseFloat(v)
            };
        },
        // a step of about (x2 - x1) / n on a date axis: a whole number of
        // the range's step unit, when one or more
        niceStep(x1, x2, n) {
            const ms = unitFor(Math.abs(x2 - x1)).ms;
            const d = (x2 - x1) / n / ms;
            return (d >= 1 ? Math.round(d) : d) * ms;
        }
    };
})();

// The binary mask (autoDetector.binaryData, indices y * W + x) sampled at
// points given in axes units, for the X-step algorithms that walk the curve
// over X values rather than image columns. A point is ink when its pixel
// (the one holding it: x..x+1, y..y+1) is in the mask. With logScaled, x and
// y given to toPixel/column are log10 of the values on log axes (negative
// log axes: of minus the value).
wpd.XColumnSampler = class {
    constructor(autoDetector, axes, options) {
        this._mask = autoDetector.binaryData;
        this._width = autoDetector.imageWidth;
        this._height = autoDetector.imageHeight;
        this._axes = axes;
        const logScaled = options != null && !!options.logScaled;
        this._isLogX = logScaled && axes.isLogX();
        this._isLogY = logScaled && axes.isLogY();
        this._logXFactor = logScaled && axes.isLogXNegative() ? -1.0 : 1.0;
        this._logYFactor = logScaled && axes.isLogYNegative() ? -1.0 : 1.0;
    }

    // image pixel {x, y} of a (scaled) data point
    toPixel(x, y) {
        return this._axes.dataToPixel(this._isLogX ? this._logXFactor * Math.pow(10, x) : x,
            this._isLogY ? this._logYFactor * Math.pow(10, y) : y);
    }

    // p (image px) inside the image
    contains(p) {
        return p.x >= 0 && p.y >= 0 && p.x < this._width && p.y < this._height;
    }

    // the pixel holding p (inside the image) is in the mask
    isInk(p) {
        return this._mask.has(parseInt(p.y, 10) * this._width + parseInt(p.x, 10));
    }

    // the y values (scaled) with ink at x (scaled): y from `from` by `step`
    // while it has not passed `to` (none for a step of 0 or NaN)
    column(x, from, step, to) {
        const hits = [];
        if (!isFinite(step) || step === 0 || !isFinite(from) || !isFinite(to)) {
            return hits;
        }
        const maxSteps = Math.max(this._width, this._height, 1000) * 8;
        let y = from;
        for (let k = 0; k < maxSteps && ((step > 0 && y <= to) || (step < 0 && y >= to)); k++) {
            const p = this.toPixel(x, y);
            if (this.contains(p) && this.isInk(p)) {
                hits.push(y);
            }
            y = y + step;
        }
        return hits;
    }
};
