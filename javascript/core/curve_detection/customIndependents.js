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

// Simple curve extraction with interpolation, but at user provided independents (x, theta etc.)
wpd.CustomIndependents = class extends wpd.ExtractionAlgo {
    // y at x beyond the ends of the knots (xs, ys), along the end segment, when x
    // is within the range where ink was found (inkXs); null otherwise
    static extendEnd(inkXs, xs, ys, x) {
        const n = xs.length;
        const lo = Math.min(inkXs[0], inkXs[inkXs.length - 1]),
            hi = Math.max(inkXs[0], inkXs[inkXs.length - 1]);
        if (n === 0 || x < lo || x > hi) {
            return null;
        }
        const first = xs[0] < xs[n - 1] ? 0 : n - 1,
            last = n - 1 - first;
        const end = Math.abs(x - xs[first]) < Math.abs(x - xs[last]) ? first : last;
        const other = end === 0 ? Math.min(1, n - 1) : n - 2;
        if (n < 2 || xs[end] === xs[other]) {
            return ys[end];
        }
        return ys[end] + (x - xs[end]) * (ys[end] - ys[other]) / (xs[end] - xs[other]);
    }

    static get algoType() {
        return 'CustomIndependents';
    }

    static get params() {
        return [{
            key: 'ymin',
            label: 'Y min',
            unit: 'Units',
            value: 0
        }, {
            key: 'ymax',
            label: 'Y max',
            unit: 'Units',
            value: 0
        }, {
            key: 'curveWidth',
            label: 'Curve Width',
            unit: 'Px',
            value: 5
        }];
    }

    // the X values (a string, e.g. "[1, 2, 5]") are set apart from the
    // parameter table (setXVals)
    constructor() {
        super();
        this._xvals = [];
    }

    // the X range and Y range from the calibration
    setAxesDefaults(axes) {
        if (axes instanceof wpd.XYAxes) {
            let bounds = axes.getBounds();
            this._xvals = "[" + bounds.x1 + ", " + bounds.x2 + "]";
            this._ymin = bounds.y3;
            this._ymax = bounds.y4;
            this._curveWidth = 5;
        }
    }

    savedForm() {
        return Object.assign({
            algoType: wpd.CustomIndependents.algoType,
            xvals: this._xvals
        }, this.getParams());
    }

    deserialize(obj) {
        super.deserialize(obj);
        this._xvals = obj.xvals;
    }

    getXVals() {
        return this._xvals;
    }

    setXVals(str) {
        this._xvals = str;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        dataSeries.clearAll();

        let inputParser = new wpd.InputParser();
        let parsedVals = inputParser.parse(this._xvals);
        if (parsedVals == null || !inputParser.isArray) {
            return;
        }
        let isXDate = inputParser.isDate;
        let isLogX = axes.isLogX();
        let isLogY = axes.isLogY();
        let isLogXNegative = axes.isLogXNegative();
        let isLogYNegative = axes.isLogYNegative();
        let logXFactor = isLogXNegative ? -1.0 : 1.0;
        let logYFactor = isLogYNegative ? -1.0 : 1.0;
        if (isLogXNegative) {
            parsedVals.sort((a, b) => {
                return b - a;
            });
        } else {
            parsedVals.sort((a, b) => {
                return a - b;
            });
        }
        let xmin = isXDate ? wpd.dateConverter.parse(parsedVals[0]) : parsedVals[0];
        let xmax = isXDate ? wpd.dateConverter.parse(parsedVals[parsedVals.length - 1]) : parsedVals[parsedVals.length - 1];
        let ymin = this._ymin;
        let ymax = this._ymax;

        let scaled_xmin = xmin;
        let scaled_xmax = xmax;
        let scaled_ymin = ymin;
        let scaled_ymax = ymax;

        if (isLogX) {
            scaled_xmin = Math.log10(logXFactor * scaled_xmin);
            scaled_xmax = Math.log10(logXFactor * scaled_xmax);
        }
        if (isLogY) {
            scaled_ymin = Math.log10(logYFactor * scaled_ymin);
            scaled_ymax = Math.log10(logYFactor * scaled_ymax);
        }

        // pixel distance between xmin and xmax, ymin and ymax:
        let xmin_ymin_px = axes.dataToPixel(xmin, this._ymin);
        let xmax_ymin_px = axes.dataToPixel(xmax, this._ymin);
        let xmin_ymax_px = axes.dataToPixel(xmin, this._ymax);
        let distX = Math.sqrt((xmin_ymin_px.x - xmax_ymin_px.x) * (xmin_ymin_px.x - xmax_ymin_px.x) + (xmin_ymin_px.y - xmax_ymin_px.y) * (xmin_ymin_px.y - xmax_ymin_px.y));
        let distY = Math.sqrt((xmin_ymin_px.x - xmin_ymax_px.x) * (xmin_ymin_px.x - xmin_ymax_px.x) + (xmin_ymin_px.y - xmin_ymax_px.y) * (xmin_ymin_px.y - xmin_ymax_px.y));

        // change in axes units per pixel:
        let delX = (scaled_xmax - scaled_xmin) / distX;
        let delY = (scaled_ymax - scaled_ymin) / distY;

        const sampler = new wpd.XColumnSampler(autoDetector, axes, {
            logScaled: true
        });
        let xpoints = [];
        let ypoints = [];

        let overflowPixels = this._curveWidth > 2.0 ? this._curveWidth : 2.0;
        for (let xi = scaled_xmin - overflowPixels * delX; xi <= scaled_xmax + overflowPixels * delX; xi += delX) {
            let mean_yi = 0;
            let y_count = 0;
            // upward from the lower of Y min and Y max
            const ylo = delY > 0 ? scaled_ymin : scaled_ymax,
                yhi = delY > 0 ? scaled_ymax : scaled_ymin;
            for (const yi of sampler.column(xi, ylo, Math.abs(delY), yhi)) {
                mean_yi += yi;
                y_count++;
            }

            if (y_count > 0) {
                mean_yi /= y_count;
                xpoints.push(parseFloat(xi));
                ypoints.push(parseFloat(mean_yi));
            }
        }

        if (xpoints.length <= 0 || ypoints.length <= 0) {
            return;
        }

        let xpointsMean = [];
        let ypointsMean = [];
        if (this._curveWidth > 0) {
            let stepSize = parseInt(this._curveWidth / 2, 10);
            if (stepSize < 1) {
                stepSize = 1;
            }
            for (let ptIdx = 0; ptIdx < xpoints.length; ptIdx += stepSize) {
                let meanX = 0;
                let meanY = 0;
                let neighborCount = 0;
                let currPx = sampler.toPixel(xpoints[ptIdx], ypoints[ptIdx]);
                for (let nIdx = 0; nIdx < xpoints.length; nIdx++) {
                    let nPx = sampler.toPixel(xpoints[nIdx], ypoints[nIdx]);
                    if (Math.abs(currPx.x - nPx.x) < this._curveWidth && Math.abs(currPx.y - nPx.y) < this._curveWidth) {
                        meanX += xpoints[nIdx];
                        meanY += ypoints[nIdx];
                        neighborCount++;
                    }
                }
                meanX /= neighborCount;
                meanY /= neighborCount;
                xpointsMean.push(meanX);
                ypointsMean.push(meanY);
            }
        } else {
            xpointsMean = xpoints;
            ypointsMean = ypoints;
        }

        // Cubic spline
        let cs = wpd.cspline(xpointsMean, ypointsMean);
        if (cs == null) {
            return;
        }

        for (let ptIdx = 0; ptIdx < parsedVals.length; ptIdx++) {
            let pVal = isXDate ? wpd.dateConverter.parse(parsedVals[ptIdx]) : parsedVals[ptIdx];
            if (isNaN(pVal)) {
                continue;
            }

            const scaledX = isLogX ? Math.log10(logXFactor * pVal) : pVal;
            let yinterp = wpd.cspline_interp(cs, scaledX);
            if (yinterp == null) {
                // averaging over the curve width pulls the first and last knots
                // inward, so a value at the very end of the line (where ink
                // was found) falls just outside the spline: extend the end
                // segment linearly
                yinterp = wpd.CustomIndependents.extendEnd(xpoints, xpointsMean, ypointsMean, scaledX);
                if (yinterp == null) {
                    continue;
                }
            }

            let px = axes.dataToPixel(pVal, isLogY ? logYFactor * Math.pow(10, yinterp) : yinterp);
            dataSeries.addPixel(px.x, px.y);
        }
    }
};

wpd.extractionAlgorithms.register({
    key: 'CustomIndependents',
    type: 'CustomIndependents',
    label: 'custom-independents',
    cls: () => wpd.CustomIndependents,
    order: 60,
    applies: (axes) => axes instanceof wpd.XYAxes,
    check: 'line'
});
