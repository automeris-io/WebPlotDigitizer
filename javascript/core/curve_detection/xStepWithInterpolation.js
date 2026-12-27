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

wpd.XStepWithInterpolationAlgo = class extends wpd.ExtractionAlgo {
    static get algoType() {
        return 'XStepWithInterpolationAlgo';
    }

    static get params() {
        const dates = wpd.ExtractionAlgo.dates;
        return [Object.assign({
            key: 'xmin',
            label: 'X_min',
            value: 0
        }, dates.value(0, 'Units')), Object.assign({
            key: 'delx',
            label: 'ΔX Step',
            value: 0.1
            // on a log X axis, ΔX is a ratio between successive X values
        }, dates.step(0, (axes) => axes != null && axes instanceof wpd.XYAxes && axes.isLogX() ? 'Ratio (log X)' : 'Units')), Object.assign({
            key: 'xmax',
            label: 'X_max',
            value: 1
        }, dates.value(0, 'Units')), Object.assign({
            key: 'ymin',
            label: 'Y_min',
            value: 0
        }, dates.value(1, 'Units')), Object.assign({
            key: 'ymax',
            label: 'Y_max',
            value: 0
        }, dates.value(1, 'Units')), {
            key: 'smoothing',
            label: 'Smoothing',
            unit: '% of ΔX',
            value: 0
        }];
    }

    // X and Y ranges from the calibration, 50 steps over X
    setAxesDefaults(axes) {
        if (axes instanceof wpd.XYAxes) {
            let bounds = axes.getBounds();
            this._xmin = bounds.x1;
            this._xmax = bounds.x2;
            if (axes.isLogX() && bounds.x1 !== 0 && bounds.x2 / bounds.x1 > 0) {
                this._delx = Math.pow(Math.abs(bounds.x2 / bounds.x1), 1.0 / 50.0);
            } else if (axes.isDate(0)) {
                this._delx = wpd.ExtractionAlgo.dates.niceStep(bounds.x1, bounds.x2, 50);
            } else {
                this._delx = (bounds.x2 - bounds.x1) / 50.0;
            }
            this._ymin = bounds.y3;
            this._ymax = bounds.y4;
            this._smoothing = 0;
        }
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        this.alignToAxes(axes);
        let pointsPicked = 0,
            sampler = new wpd.XColumnSampler(autoDetector, axes, {
                logScaled: true
            }),
            xi,
            distYPx, distXPx, ii, jj, meanYi, yCount, pdata, pdata0, pdata1, xpoints = [],
            ypoints = [],
            xpointsMean = [],
            ypointsMean = [],
            meanX, meanY, delx, dely, xinterp,
            yinterp, paramWidth = Math.abs(this._delx * (this._smoothing / 100.0)),
            cs,
            isLogX = axes.isLogX(),
            isLogY = axes.isLogY(),
            isLogXNegative = axes.isLogXNegative(),
            isLogYNegative = axes.isLogYNegative(),
            logXFactor = isLogXNegative ? -1.0 : 1.0,
            logYFactor = isLogYNegative ? -1.0 : 1.0,
            isDateX = axes.isDate(0),
            isDateY = axes.isDate(1),
            scaledParamXmin = this._xmin,
            scaledParamXmax = this._xmax,
            scaledParamYmin = this._ymin,
            scaledParamYmax = this._ymax,
            scaledParamWidth = paramWidth,
            scaledParamDelx = this._delx;

        dataSeries.clearAll();

        if (isLogX) {
            scaledParamXmax = Math.log10(logXFactor * scaledParamXmax);
            scaledParamXmin = Math.log10(logXFactor * scaledParamXmin);
            scaledParamWidth = Math.abs(Math.log10(logXFactor * this._delx) * this._smoothing / 100.0);
            scaledParamDelx = logXFactor * Math.log10(logXFactor * scaledParamDelx);
        }
        if (isLogY) {
            scaledParamYmin = Math.log10(logYFactor * scaledParamYmin);
            scaledParamYmax = Math.log10(logYFactor * scaledParamYmax);
        }

        // Calculate pixel distance between y_min and y_max:
        pdata0 = axes.dataToPixel(this._xmin, this._ymin);
        pdata1 = axes.dataToPixel(this._xmin, this._ymax);
        distYPx = Math.sqrt((pdata0.x - pdata1.x) * (pdata0.x - pdata1.x) +
            (pdata0.y - pdata1.y) * (pdata0.y - pdata1.y));
        const maxScanPx = Math.max(autoDetector.imageWidth, autoDetector.imageHeight, 1000) * 4;
        if (!isFinite(distYPx) || distYPx <= 0) {
            return;
        }
        distYPx = Math.min(distYPx, maxScanPx);
        dely = (scaledParamYmax - scaledParamYmin) / distYPx;

        // Calculate pixel distance between x_min and x_max:
        pdata1 = axes.dataToPixel(this._xmax, this._ymin);
        distXPx = Math.sqrt((pdata0.x - pdata1.x) * (pdata0.x - pdata1.x) +
            (pdata0.y - pdata1.y) * (pdata0.y - pdata1.y));
        if (!isFinite(distXPx) || distXPx <= 0) {
            return;
        }
        distXPx = Math.min(distXPx, maxScanPx);
        delx = (scaledParamXmax - scaledParamXmin) / distXPx;
        if (!isFinite(delx) || delx === 0 || !isFinite(dely) || dely === 0) {
            return;
        }

        if (Math.abs(scaledParamWidth / delx) > 0 && Math.abs(scaledParamWidth / delx) < 1) {
            scaledParamWidth = Math.abs(delx);
        }

        const maxScanSteps = maxScanPx + 10;
        xi = delx > 0 ? scaledParamXmin - 2 * delx : scaledParamXmin + 2 * delx;
        for (let step = 0; step < maxScanSteps && ((delx > 0 && xi <= scaledParamXmax + 2 * delx) ||
                (delx < 0 && xi >= scaledParamXmax - 2 * delx)); step++) {

            meanYi = 0;
            yCount = 0;
            for (const yi of sampler.column(xi, scaledParamYmin, dely, scaledParamYmax)) {
                meanYi = (meanYi * yCount + yi) / (parseFloat(yCount + 1));
                yCount++;
            }

            if (yCount > 0) {
                xpoints[pointsPicked] = parseFloat(xi);
                ypoints[pointsPicked] = parseFloat(meanYi);
                pointsPicked = pointsPicked + 1;
            }

            xi = xi + delx;
        }

        if (xpoints.length <= 0 || ypoints.length <= 0) {
            return; // kill if nothing was detected so far.
        }

        if (scaledParamWidth > 0) {
            xpointsMean = [];
            ypointsMean = [];

            // on a log X axis, step through log space like xpoints are;
            // never step smaller than one scan pixel
            const stepWidth = Math.max(Math.abs(delx), isLogX ? Math.abs(scaledParamWidth) : paramWidth);
            if (!(stepWidth > 0) || !isFinite(stepWidth)) {
                return;
            }

            xi = xpoints[0];
            for (let step = 0; step < maxScanSteps && ((delx > 0 && xi <= xpoints[xpoints.length - 1]) ||
                    (delx < 0 && xi >= xpoints[xpoints.length - 1])); step++) {
                meanX = 0;
                meanY = 0;
                yCount = 0;
                for (ii = 0; ii < xpoints.length; ii++) {
                    if (xpoints[ii] <= xi + scaledParamWidth &&
                        xpoints[ii] >= xi - scaledParamWidth) {
                        meanX = (meanX * yCount + xpoints[ii]) / parseFloat(yCount + 1);
                        meanY = (meanY * yCount + ypoints[ii]) / parseFloat(yCount + 1);
                        yCount++;
                    }
                }

                if (yCount > 0) {
                    xpointsMean[xpointsMean.length] = meanX;
                    ypointsMean[ypointsMean.length] = meanY;
                }

                if (delx > 0) {
                    xi = xi + stepWidth;
                } else {
                    xi = xi - stepWidth;
                }
            }

        } else {
            xpointsMean = xpoints;
            ypointsMean = ypoints;
        }

        if (xpointsMean.length <= 0 || ypointsMean.length <= 0) {
            return;
        }

        xinterp = [];
        ii = 0;
        xi = scaledParamXmin;

        // the step must move from X_min towards X_max, otherwise the loop
        // below never ends. On a log X axis the step is log10(ΔX), so this
        // also rejects ΔX <= 1 there. Also reject an unreasonably huge step count.
        const interpSteps = Math.abs((scaledParamXmax - scaledParamXmin) / scaledParamDelx);
        if (!isFinite(scaledParamDelx) || scaledParamDelx === 0 || !isFinite(interpSteps) ||
            interpSteps > 100000 ||
            (delx < 0 && scaledParamDelx > 0) || (delx > 0 && scaledParamDelx < 0)) {
            return;
        }

        while (ii <= 100000 && ((delx > 0 && xi <= scaledParamXmax) || (delx < 0 && xi >= scaledParamXmax))) {
            xinterp[ii] = xi;
            ii++;
            xi = xi + scaledParamDelx;
        }

        if (delx < 0) {
            xpointsMean = xpointsMean.reverse();
            ypointsMean = ypointsMean.reverse();
        }

        // Cubic spline interpolation:
        cs = wpd.cspline(xpointsMean, ypointsMean);
        if (cs != null) {
            yinterp = [];
            for (ii = 0; ii < xinterp.length; ++ii) {
                if (!isNaN(xinterp[ii])) {
                    yinterp[ii] = wpd.csplineInterp(cs, xinterp[ii]);
                    if (yinterp[ii] !== null) {
                        pdata = sampler.toPixel(xinterp[ii], yinterp[ii]);
                        dataSeries.addPixel(pdata.x, pdata.y);
                    }
                }
            }
        }
    }
};

wpd.extractionAlgorithms.register({
    key: 'XStepWithInterpolation',
    type: 'XStepWithInterpolationAlgo',
    label: 'x-step-with-interpolation',
    cls: () => wpd.XStepWithInterpolationAlgo,
    order: 40,
    applies: (axes) => axes instanceof wpd.XYAxes,
    check: 'line'
});
