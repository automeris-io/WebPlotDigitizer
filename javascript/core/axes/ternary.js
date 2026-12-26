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

wpd.TernaryAxes = class extends wpd.AxesBase {
    constructor() {
        super();
        this._isCalibrated = false;
        this._x0 = 0;
        this._y0 = 0;
        this._L = 0;
        this._phi0 = 0;
        this._root3 = Math.sqrt(3);
        this._isRange0to100 = false;
        this._isOrientationNormal = true;

        this.calibration = null;
        this.name = "Ternary";
    }

    _processCalibration(cal, range100, isNormal) {
        const cp0 = cal.getPoint(0);
        const cp1 = cal.getPoint(1);

        this._x0 = cp0.px;
        this._y0 = cp0.py;
        this._L = Math.hypot(cp0.px - cp1.px, cp0.py - cp1.py);
        this._phi0 = wpd.taninverse(-(cp1.py - cp0.py), cp1.px - cp0.px);
        this._isRange0to100 = range100;
        this._isOrientationNormal = isNormal;
        return true;
    }

    isCalibrated() {
        return this._isCalibrated;
    }

    calibrate(calib, range100, isNormal) {
        this.calibration = calib;
        this._isCalibrated = this._processCalibration(calib, range100, isNormal);
        return this._isCalibrated;
    }

    isRange100() {
        return this._isRange0to100;
    }

    isNormalOrientation() {
        return this._isOrientationNormal;
    }

    pixelToData(pxi, pyi) {
        const xp = parseFloat(pxi);
        const yp = parseFloat(pyi);

        const rp = Math.hypot(xp - this._x0, yp - this._y0);
        const thetap = wpd.taninverse(-(yp - this._y0), xp - this._x0) - this._phi0;

        const xx = (rp * Math.cos(thetap)) / this._L;
        const yy = (rp * Math.sin(thetap)) / this._L;

        let ap = 1.0 - xx - yy / this._root3;
        let bp = xx - yy / this._root3;
        let cp = 2.0 * yy / this._root3;

        if (this._isOrientationNormal === false) {
            // reverse axes orientation
            [ap, bp, cp] = [cp, ap, bp];
        }

        if (this._isRange0to100 === true) {
            ap *= 100;
            bp *= 100;
            cp *= 100;
        }

        return [ap, bp, cp];
    }

    dataToPixel() {
        return {
            x: 0,
            y: 0
        };
    }

    pixelToLiveString(pxi, pyi) {
        const dataVal = this.pixelToData(pxi, pyi);
        return `${dataVal[0].toExponential(4)}, ${dataVal[1].toExponential(4)}, ${dataVal[2].toExponential(4)}`;
    }

    numCalibrationPointsRequired() {
        return 3;
    }

    getDimensions() {
        return 3;
    }

    getAxesLabels() {
        return ['a', 'b', 'c'];
    }

    getSettings() {
        return {
            isRange100: this.isRange100(),
            isNormalOrientation: this.isNormalOrientation()
        };
    }

    calibrateWithSettings(calibration, settings) {
        return this.calibrate(calibration, settings.isRange100, settings.isNormalOrientation);
    }
};

wpd.axesTypes.register(wpd.TernaryAxes, 'TernaryAxes', {
    dimensions: 2,
    labels: ['A', 'B', 'C'],
    labelPositions: ['S', 'S', 'E'],
    maxPointCount: 3
});
