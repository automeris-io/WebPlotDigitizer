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
            const bounds = axes.getBounds();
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

        const inputParser = new wpd.InputParser();
        const parsedVals = inputParser.parse(this._xvals);
        if (parsedVals == null || !inputParser.isArray) {
            return;
        }
        const isXDate = inputParser.isDate;
        const isLogX = axes.isLogX();
        const isLogY = axes.isLogY();
        const isLogXNegative = axes.isLogXNegative();
        const isLogYNegative = axes.isLogYNegative();
        const logXFactor = isLogXNegative ? -1.0 : 1.0;
        const logYFactor = isLogYNegative ? -1.0 : 1.0;
        if (isLogXNegative) {
            parsedVals.sort((a, b) => {
                return b - a;
            });
        } else {
            parsedVals.sort((a, b) => {
                return a - b;
            });
        }
        const xmin = isXDate ? wpd.dateConverter.parse(parsedVals[0]) : parsedVals[0];
        const xmax = isXDate ? wpd.dateConverter.parse(parsedVals[parsedVals.length - 1]) : parsedVals[parsedVals.length - 1];
        const ymin = this._ymin;
        const ymax = this._ymax;

        let scaledXmin = xmin;
        let scaledXmax = xmax;
        let scaledYmin = ymin;
        let scaledYmax = ymax;

        if (isLogX) {
            scaledXmin = Math.log10(logXFactor * scaledXmin);
            scaledXmax = Math.log10(logXFactor * scaledXmax);
        }
        if (isLogY) {
            scaledYmin = Math.log10(logYFactor * scaledYmin);
            scaledYmax = Math.log10(logYFactor * scaledYmax);
        }

        // pixel distance between xmin and xmax, ymin and ymax:
        const xminYminPx = axes.dataToPixel(xmin, this._ymin);
        const xmaxYminPx = axes.dataToPixel(xmax, this._ymin);
        const xminYmaxPx = axes.dataToPixel(xmin, this._ymax);
        const distX = Math.sqrt((xminYminPx.x - xmaxYminPx.x) * (xminYminPx.x - xmaxYminPx.x) + (xminYminPx.y - xmaxYminPx.y) * (xminYminPx.y - xmaxYminPx.y));
        const distY = Math.sqrt((xminYminPx.x - xminYmaxPx.x) * (xminYminPx.x - xminYmaxPx.x) + (xminYminPx.y - xminYmaxPx.y) * (xminYminPx.y - xminYmaxPx.y));

        // change in axes units per pixel:
        const delX = (scaledXmax - scaledXmin) / distX;
        const delY = (scaledYmax - scaledYmin) / distY;

        const sampler = new wpd.XColumnSampler(autoDetector, axes, {
            logScaled: true
        });
        const xpoints = [];
        const ypoints = [];

        const overflowPixels = this._curveWidth > 2.0 ? this._curveWidth : 2.0;
        for (let xi = scaledXmin - overflowPixels * delX; xi <= scaledXmax + overflowPixels * delX; xi += delX) {
            let meanYi = 0;
            let yCount = 0;
            // upward from the lower of Y min and Y max
            const ylo = delY > 0 ? scaledYmin : scaledYmax,
                yhi = delY > 0 ? scaledYmax : scaledYmin;
            for (const yi of sampler.column(xi, ylo, Math.abs(delY), yhi)) {
                meanYi += yi;
                yCount++;
            }

            if (yCount > 0) {
                meanYi /= yCount;
                xpoints.push(parseFloat(xi));
                ypoints.push(parseFloat(meanYi));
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
                const currPx = sampler.toPixel(xpoints[ptIdx], ypoints[ptIdx]);
                for (let nIdx = 0; nIdx < xpoints.length; nIdx++) {
                    const nPx = sampler.toPixel(xpoints[nIdx], ypoints[nIdx]);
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
        const cs = wpd.cspline(xpointsMean, ypointsMean);
        if (cs == null) {
            return;
        }

        for (let ptIdx = 0; ptIdx < parsedVals.length; ptIdx++) {
            const pVal = isXDate ? wpd.dateConverter.parse(parsedVals[ptIdx]) : parsedVals[ptIdx];
            if (isNaN(pVal)) {
                continue;
            }

            const scaledX = isLogX ? Math.log10(logXFactor * pVal) : pVal;
            let yinterp = wpd.csplineInterp(cs, scaledX);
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

            const px = axes.dataToPixel(pVal, isLogY ? logYFactor * Math.pow(10, yinterp) : yinterp);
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
