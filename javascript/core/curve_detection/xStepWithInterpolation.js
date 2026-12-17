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
        return [{
            key: 'xmin',
            label: 'X_min',
            unit: 'Units',
            value: 0
        }, {
            key: 'delx',
            label: 'ΔX Step',
            // on a log X axis, ΔX is a ratio between successive X values
            unit: (axes) => axes != null && axes instanceof wpd.XYAxes && axes.isLogX() ? 'Ratio (log X)' : 'Units',
            value: 0.1
        }, {
            key: 'xmax',
            label: 'X_max',
            unit: 'Units',
            value: 1
        }, {
            key: 'ymin',
            label: 'Y_min',
            unit: 'Units',
            value: 0
        }, {
            key: 'ymax',
            label: 'Y_max',
            unit: 'Units',
            value: 0
        }, {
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
        var pointsPicked = 0,
            sampler = new wpd.XColumnSampler(autoDetector, axes, {
                logScaled: true
            }),
            xi,
            dist_y_px, dist_x_px, ii, jj, mean_yi, y_count, pdata, pdata0, pdata1, xpoints = [],
            ypoints = [],
            xpoints_mean = [],
            ypoints_mean = [],
            mean_x, mean_y, delx, dely, xinterp,
            yinterp, param_width = Math.abs(this._delx * (this._smoothing / 100.0)),
            cs,
            isLogX = axes.isLogX(),
            isLogY = axes.isLogY(),
            isLogXNegative = axes.isLogXNegative(),
            isLogYNegative = axes.isLogYNegative(),
            logXFactor = isLogXNegative ? -1.0 : 1.0,
            logYFactor = isLogYNegative ? -1.0 : 1.0,
            isDateX = axes.isDate(0),
            isDateY = axes.isDate(1),
            scaled_param_xmin = this._xmin,
            scaled_param_xmax = this._xmax,
            scaled_param_ymin = this._ymin,
            scaled_param_ymax = this._ymax,
            scaled_param_width = param_width,
            scaled_param_delx = this._delx;

        dataSeries.clearAll();

        if (isLogX) {
            scaled_param_xmax = Math.log10(logXFactor * scaled_param_xmax);
            scaled_param_xmin = Math.log10(logXFactor * scaled_param_xmin);
            scaled_param_width = Math.abs(Math.log10(logXFactor * this._delx) * this._smoothing / 100.0);
            scaled_param_delx = logXFactor * Math.log10(logXFactor * scaled_param_delx);
        }
        if (isLogY) {
            scaled_param_ymin = Math.log10(logYFactor * scaled_param_ymin);
            scaled_param_ymax = Math.log10(logYFactor * scaled_param_ymax);
        }

        // Calculate pixel distance between y_min and y_max:
        pdata0 = axes.dataToPixel(this._xmin, this._ymin);
        pdata1 = axes.dataToPixel(this._xmin, this._ymax);
        dist_y_px = Math.sqrt((pdata0.x - pdata1.x) * (pdata0.x - pdata1.x) +
            (pdata0.y - pdata1.y) * (pdata0.y - pdata1.y));
        dely = (scaled_param_ymax - scaled_param_ymin) / dist_y_px;

        // Calculate pixel distance between x_min and x_max:
        pdata1 = axes.dataToPixel(this._xmax, this._ymin);
        dist_x_px = Math.sqrt((pdata0.x - pdata1.x) * (pdata0.x - pdata1.x) +
            (pdata0.y - pdata1.y) * (pdata0.y - pdata1.y));
        delx = (scaled_param_xmax - scaled_param_xmin) / dist_x_px;

        if (Math.abs(scaled_param_width / delx) > 0 && Math.abs(scaled_param_width / delx) < 1) {
            scaled_param_width = delx;
        }

        xi = delx > 0 ? scaled_param_xmin - 2 * delx : scaled_param_xmin + 2 * delx;
        while ((delx > 0 && xi <= scaled_param_xmax + 2 * delx) ||
            (delx < 0 && xi >= scaled_param_xmax - 2 * delx)) {

            mean_yi = 0;
            y_count = 0;
            for (const yi of sampler.column(xi, scaled_param_ymin, dely, scaled_param_ymax)) {
                mean_yi = (mean_yi * y_count + yi) / (parseFloat(y_count + 1));
                y_count++;
            }

            if (y_count > 0) {
                xpoints[pointsPicked] = parseFloat(xi);
                ypoints[pointsPicked] = parseFloat(mean_yi);
                pointsPicked = pointsPicked + 1;
            }

            xi = xi + delx;
        }

        if (xpoints.length <= 0 || ypoints.length <= 0) {
            return; // kill if nothing was detected so far.
        }

        if (scaled_param_width > 0) {
            xpoints_mean = [];
            ypoints_mean = [];

            xi = xpoints[0];
            while ((delx > 0 && xi <= xpoints[xpoints.length - 1]) ||
                (delx < 0 && xi >= xpoints[xpoints.length - 1])) {
                mean_x = 0;
                mean_y = 0;
                y_count = 0;
                for (ii = 0; ii < xpoints.length; ii++) {
                    if (xpoints[ii] <= xi + scaled_param_width &&
                        xpoints[ii] >= xi - scaled_param_width) {
                        mean_x = (mean_x * y_count + xpoints[ii]) / parseFloat(y_count + 1);
                        mean_y = (mean_y * y_count + ypoints[ii]) / parseFloat(y_count + 1);
                        y_count++;
                    }
                }

                if (y_count > 0) {
                    xpoints_mean[xpoints_mean.length] = mean_x;
                    ypoints_mean[ypoints_mean.length] = mean_y;
                }

                // on a log X axis, step through log space like xpoints are
                const stepWidth = isLogX ? Math.abs(scaled_param_width) : param_width;
                if (delx > 0) {
                    xi = xi + stepWidth;
                } else {
                    xi = xi - stepWidth;
                }
            }

        } else {
            xpoints_mean = xpoints;
            ypoints_mean = ypoints;
        }

        if (xpoints_mean.length <= 0 || ypoints_mean.length <= 0) {
            return;
        }

        xinterp = [];
        ii = 0;
        xi = scaled_param_xmin;

        // the step must move from X_min towards X_max, otherwise the loop
        // below never ends. On a log X axis the step is log10(ΔX), so this
        // also rejects ΔX <= 1 there.
        if (!isFinite(scaled_param_delx) || scaled_param_delx === 0 ||
            (delx < 0 && scaled_param_delx > 0) || (delx > 0 && scaled_param_delx < 0)) {
            return;
        }

        while ((delx > 0 && xi <= scaled_param_xmax) || (delx < 0 && xi >= scaled_param_xmax)) {
            xinterp[ii] = xi;
            ii++;
            xi = xi + scaled_param_delx;
        }

        if (delx < 0) {
            xpoints_mean = xpoints_mean.reverse();
            ypoints_mean = ypoints_mean.reverse();
        }

        // Cubic spline interpolation:
        cs = wpd.cspline(xpoints_mean, ypoints_mean);
        if (cs != null) {
            yinterp = [];
            for (ii = 0; ii < xinterp.length; ++ii) {
                if (!isNaN(xinterp[ii])) {
                    yinterp[ii] = wpd.cspline_interp(cs, xinterp[ii]);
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
