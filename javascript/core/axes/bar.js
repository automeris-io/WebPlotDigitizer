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

wpd.BarAxes = class extends wpd.AxesBase {
    constructor() {
        super();
        // Throughout this code, it is assumed that "y" is the continuous axes and "x" is
        // the discrete axes. In practice, this shouldn't matter even if the orientation
        // is different.
        this._isCalibrated = false;
        this._isLogScale = false;
        this._isRotatedAxes = false;
        this._x1 = 0;
        this._y1 = 0;
        this._x2 = 0;
        this._y2 = 0;
        this._p1 = 0;
        this._p2 = 0;
        this._orientation = null;

        this.calibration = null;
        this.dataPointsHaveLabels = true;
        this.dataPointsLabelPrefix = 'Bar';
        this.name = "Bar";
    }

    isCalibrated() {
        return this._isCalibrated;
    }

    calibrate(calibration, isLog, isRotated) {
        this.calibration = calibration;
        this._isCalibrated = false;
        const cp1 = calibration.getPoint(0);
        const cp2 = calibration.getPoint(1);

        this._x1 = cp1.px;
        this._y1 = cp1.py;
        this._x2 = cp2.px;
        this._y2 = cp2.py;
        this._p1 = parseFloat(cp1.dy);
        this._p2 = parseFloat(cp2.dy);

        if (Number.isNaN(this._p1) || Number.isNaN(this._p2)) {
            return false;
        }

        if (isLog) {
            if (!(this._p1 > 0 && this._p2 > 0)) {
                // log scale needs positive calibration values
                return false;
            }
            this._isLogScale = true;
            this._p1 = Math.log10(this._p1);
            this._p2 = Math.log10(this._p2);
        } else {
            this._isLogScale = false;
        }

        this._orientation = this.calculateOrientation();
        this._isRotatedAxes = isRotated;

        if (!isRotated) {
            // ignore rotation and assume axes is precisely vertical or horizontal
            if (this._orientation.axes === 'Y') {
                this._x2 = this._x1;
            } else {
                this._y2 = this._y1;
            }
            // recalculate orientation:
            this._orientation = this.calculateOrientation();
        }

        this._isCalibrated = true;
        return true;
    }

    pixelToData(pxi, pyi) {
        const dx = this._x2 - this._x1;
        const dy = this._y2 - this._y1;
        const cC2 = ((pyi - this._y1) * dy + dx * (pxi - this._x1)) / (dy * dy + dx * dx);
        // We could return X pixel value (or Y, depending on orientation) but that's not very
        // useful. For now, just return the bar value. That's it.
        let val = (this._p2 - this._p1) * cC2 + this._p1;
        if (this._isLogScale) {
            val = Math.pow(10, val);
        }
        return [val];
    }

    dataToPixel() {
        // not implemented yet
        return {
            x: 0,
            y: 0
        };
    }

    pixelToLiveString(pxi, pyi) {
        const dataVal = this.pixelToData(pxi, pyi);
        return dataVal[0].toExponential(4);
    }

    isLog() {
        return this._isLogScale;
    }

    isRotated() {
        return this._isRotatedAxes;
    }

    calculateOrientation() { // Used by auto-extract algo to switch orientation.
        const orientationAngle = wpd.taninverse(-(this._y2 - this._y1), this._x2 - this._x1) * 180 / Math.PI;
        const orientation = {
            axes: 'Y',
            direction: 'increasing',
            angle: orientationAngle
        };
        const tol = 30; // degrees.

        if (Math.abs(orientationAngle - 90) < tol) {
            orientation.axes = 'Y';
            orientation.direction = 'increasing';
        } else if (Math.abs(orientationAngle - 270) < tol) {
            orientation.axes = 'Y';
            orientation.direction = 'decreasing';
        } else if (Math.abs(orientationAngle - 0) < tol ||
            Math.abs(orientationAngle - 360) < tol) {
            orientation.axes = 'X';
            orientation.direction = 'increasing';
        } else if (Math.abs(orientationAngle - 180) < tol) {
            orientation.axes = 'X';
            orientation.direction = 'decreasing';
        }

        return orientation;
    }

    getOrientation() {
        return this._orientation;
    }

    numCalibrationPointsRequired() {
        return 2;
    }

    getDimensions() {
        return 2;
    }

    getAxesLabels() {
        return ['Label', 'Y'];
    }

    getSettings() {
        return {
            isLog: this.isLog(),
            isRotated: this.isRotated()
        };
    }

    calibrateWithSettings(calibration, settings) {
        return this.calibrate(calibration, settings.isLog, settings.isRotated == null ? false : settings.isRotated);
    }
};

wpd.axesTypes.register(wpd.BarAxes, 'BarAxes', {
    dimensions: 2,
    labels: ['P1', 'P2'],
    labelPositions: ['S', 'S'],
    maxPointCount: 2
});
