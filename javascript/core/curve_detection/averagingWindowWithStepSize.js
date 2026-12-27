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

wpd.AveragingWindowWithStepSizeAlgo = class extends wpd.ExtractionAlgo {
    static get algoType() {
        return 'AveragingWindowWithStepSizeAlgo';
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
        }, dates.step(0, 'Units')), Object.assign({
            key: 'xmax',
            label: 'X_max',
            value: 0
        }, dates.value(0, 'Units')), Object.assign({
            key: 'ymin',
            label: 'Y_min',
            value: 0
        }, dates.value(1, 'Units')), Object.assign({
            key: 'ymax',
            label: 'Y_max',
            value: 0
        }, dates.value(1, 'Units')), {
            key: 'lineWidth',
            label: 'Line width',
            unit: 'Px',
            value: 30
        }];
    }

    // X and Y ranges from the calibration
    setAxesDefaults(axes) {
        if (axes instanceof wpd.XYAxes) {
            let bounds = axes.getBounds();
            this._xmin = bounds.x1;
            this._xmax = bounds.x2;
            this._ymin = bounds.y3;
            this._ymax = bounds.y4;
            // dates are in milliseconds: a step of 0.1 would take forever
            if (axes.isDate(0)) {
                this._delx = wpd.ExtractionAlgo.dates.niceStep(bounds.x1, bounds.x2, 100);
            } else if (isFinite(bounds.x1) && isFinite(bounds.x2) && bounds.x2 !== bounds.x1) {
                this._delx = Math.abs(bounds.x2 - bounds.x1) / 50.0;
            }
        }
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        this.alignToAxes(axes);
        let pointsPicked = 0,
            sampler = new wpd.XColumnSampler(autoDetector, axes),
            blobx = [],
            bloby = [],
            xi, xminPix, xmaxPix, yminPix, ymaxPix, dpix,
            rUnitPerPix, stepPix, blobActive, blobEntry, blobExit, blobExitLocked, ii, yi,
            meanIi, meanYi, pdata;

        dataSeries.clearAll();

        // a step that is zero, negative or too small to reach X_max in a
        // reasonable number of iterations would hang the browser
        const maxSteps = 100000;
        const steps = (this._xmax - this._xmin) / this._delx;
        if (!(this._delx > 0) || !isFinite(this._delx) || !isFinite(steps) ||
            steps < 0 || steps > maxSteps) {
            return;
        }
        const maxDpix = Math.max(autoDetector.imageWidth, autoDetector.imageHeight, 1000) * 4;
        let totalSamples = 0;
        const maxTotalSamples = 2e7;

        for (xi = this._xmin; xi <= this._xmax; xi += this._delx) {
            stepPix = 1;

            pdata = axes.dataToPixel(xi, this._ymin);
            xminPix = pdata.x;
            yminPix = pdata.y;

            pdata = axes.dataToPixel(xi, this._ymax);
            xmaxPix = pdata.x;
            ymaxPix = pdata.y;

            dpix = Math.sqrt((ymaxPix - yminPix) * (ymaxPix - yminPix) +
                (xmaxPix - xminPix) * (xmaxPix - xminPix));
            if (!isFinite(dpix) || dpix <= 0) {
                continue;
            }
            if (dpix > maxDpix) {
                dpix = maxDpix;
            }
            totalSamples += dpix + 1;
            if (totalSamples > maxTotalSamples) {
                break;
            }
            rUnitPerPix = (this._ymax - this._ymin) / dpix;

            blobActive = false;
            blobEntry = 0;
            blobExit = 0;
            // To account for noise or if actual thickness is less than specified thickness.
            // This flag helps to set blobExit at the end of the thin part or account for noise.
            blobExitLocked = false;

            for (ii = 0; ii <= dpix; ii++) {
                yi = -ii * stepPix * rUnitPerPix + this._ymax;
                pdata = axes.dataToPixel(xi, yi);

                if (sampler.contains(pdata)) {
                    if (sampler.isInk(pdata)) {
                        if (blobActive === false) {
                            blobEntry = ii;
                            blobExit = blobEntry;
                            blobActive = true;
                            blobExitLocked = false;
                        }
                        // Resume collection, it was just noise
                        if (blobExitLocked === true) {
                            blobExit = ii;
                            blobExitLocked = false;
                        }
                    } else {

                        // collection ended before line thickness was hit. It could just be noise
                        // or it could be the actual end.
                        if (blobExitLocked === false) {
                            blobExit = ii;
                            blobExitLocked = true;
                        }
                    }

                    if (blobActive === true) {

                        if ((ii > blobEntry + this._lineWidth) || (ii == dpix - 1)) {
                            blobActive = false;

                            if (blobEntry > blobExit) {
                                blobExit = ii;
                            }

                            meanIi = (blobEntry + blobExit) / 2.0;
                            meanYi = -meanIi * stepPix * rUnitPerPix + this._ymax;

                            pdata = axes.dataToPixel(xi, meanYi);
                            dataSeries.addPixel(parseFloat(pdata.x), parseFloat(pdata.y));
                            pointsPicked = pointsPicked + 1;
                        }
                    }
                }
            }
        }
    }
}

wpd.extractionAlgorithms.register({
    key: 'XStep',
    type: 'AveragingWindowWithStepSizeAlgo',
    label: 'x-step',
    cls: () => wpd.AveragingWindowWithStepSizeAlgo,
    order: 50,
    applies: (axes) => axes instanceof wpd.XYAxes,
    check: 'line'
});
