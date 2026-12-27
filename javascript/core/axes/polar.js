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

wpd.PolarAxes = class extends wpd.AxesBase {
    constructor() {
        super();
        this._isCalibrated = false;
        this._isDegrees = false;
        this._isClockwise = false;
        this._isLog = false;
        this._x0 = 0;
        this._y0 = 0;
        this._r1 = 0;
        this._r2 = 0;
        this._dist10 = 0;
        this._dist12 = 0;
        this._alpha0 = 0;

        this.calibration = null;
        this.name = "Polar";
    }

    _processCalibration(cal, inDegrees, clockwise, isLogR) {
        const cp0 = cal.getPoint(0);
        const cp1 = cal.getPoint(1);
        const cp2 = cal.getPoint(2);
        this._x0 = cp0.px;
        this._y0 = cp0.py;

        let r1 = cp1.dx;
        let theta1 = cp1.dy;
        let r2 = cp2.dx;

        this._isDegrees = inDegrees;
        this._isClockwise = clockwise;

        if (this._isDegrees === true) { // if degrees
            theta1 = (Math.PI / 180.0) * theta1;
        }

        if (isLogR) {
            if (!(parseFloat(r1) > 0 && parseFloat(r2) > 0)) {
                // log scale needs positive radii
                return false;
            }
            this._isLog = true;
            r1 = Math.log10(r1);
            r2 = Math.log10(r2);
        } else {
            this._isLog = false;
        }

        this._r1 = r1;
        this._r2 = r2;

        // Distance between 1 and 0, and 2 and 0.
        this._dist10 = Math.hypot(cp1.px - this._x0, cp1.py - this._y0);
        const dist20 = Math.hypot(cp2.px - this._x0, cp2.py - this._y0);

        // Radial Distance between 1 and 2.
        this._dist12 = dist20 - this._dist10;

        const phi0 = wpd.taninverse(-(cp1.py - this._y0), cp1.px - this._x0);
        this._alpha0 = this._isClockwise ? phi0 + theta1 : phi0 - theta1;

        return true;
    }

    isCalibrated() {
        return this._isCalibrated;
    }

    calibrate(calib, inDegrees, clockwise, isLogR) {
        this.calibration = calib;
        this._isCalibrated = this._processCalibration(calib, inDegrees, clockwise, isLogR);
        return this._isCalibrated;
    }

    isThetaDegrees() {
        return this._isDegrees;
    }

    isThetaClockwise() {
        return this._isClockwise;
    }

    isRadialLog() {
        return this._isLog;
    }

    pixelToData(pxi, pyi) {
        const xp = parseFloat(pxi);
        const yp = parseFloat(pyi);

        let rp = ((this._r2 - this._r1) / this._dist12) *
            (Math.hypot(xp - this._x0, yp - this._y0) - this._dist10) +
            this._r1;

        let thetap = this._isClockwise ?
            this._alpha0 - wpd.taninverse(-(yp - this._y0), xp - this._x0) :
            wpd.taninverse(-(yp - this._y0), xp - this._x0) - this._alpha0;

        if (thetap < 0) {
            thetap += 2 * Math.PI;
        }

        if (this._isDegrees === true) {
            thetap = 180.0 * thetap / Math.PI;
        }

        if (this._isLog) {
            rp = Math.pow(10, rp);
        }

        return [rp, thetap];
    }

    dataToPixel() {
        return {
            x: 0,
            y: 0
        };
    }

    pixelToLiveString(pxi, pyi) {
        const dataVal = this.pixelToData(pxi, pyi);
        return `${dataVal[0].toExponential(4)}, ${dataVal[1].toExponential(4)}`;
    }

    numCalibrationPointsRequired() {
        return 3;
    }

    getDimensions() {
        return 2;
    }

    getAxesLabels() {
        return ['r', 'θ'];
    }

    getSettings() {
        return {
            isDegrees: this.isThetaDegrees(),
            isClockwise: this.isThetaClockwise(),
            isLog: this.isRadialLog()
        };
    }

    calibrateWithSettings(calibration, settings) {
        return this.calibrate(calibration, settings.isDegrees, settings.isClockwise, settings.isLog);
    }
};

wpd.axesTypes.register(wpd.PolarAxes, 'PolarAxes', {
    dimensions: 2,
    labels: ['Origin', 'P1', 'P2'],
    labelPositions: ['E', 'S', 'S'],
    maxPointCount: 3
});
