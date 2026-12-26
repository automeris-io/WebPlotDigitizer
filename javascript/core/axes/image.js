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

wpd.ImageAxes = class extends wpd.AxesBase {
    constructor() {
        super();
        this.name = "Image";
    }

    isCalibrated() {
        return true;
    }

    calibrate() {
        return true;
    }

    pixelToData(pxi, pyi) {
        return [pxi, pyi];
    }

    dataToPixel(x, y) {
        return {
            x,
            y
        };
    }

    pixelToLiveString(pxi, pyi) {
        const dataVal = this.pixelToData(pxi, pyi);
        return `${dataVal[0].toFixed(2)}, ${dataVal[1].toFixed(2)}`;
    }

    numCalibrationPointsRequired() {
        return 0;
    }

    getDimensions() {
        return 2;
    }

    getAxesLabels() {
        return ['X', 'Y'];
    }

    calibrateWithSettings() {
        return this.calibrate();
    }
};

wpd.axesTypes.register(wpd.ImageAxes, 'ImageAxes', null);
