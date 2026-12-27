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

wpd.CircularChartRecorderAxes = class extends wpd.AxesBase {
    isCalibrated() {
        return false;
    }

    xChart = 0;
    yChart = 0;

    xPen = 0;
    yPen = 0;
    rPen = 0;
    rMax = 0;
    rMin = 0;
    rMinPx = 0;
    rMaxPx = 0;

    chartToPenDist = 0;
    thetac0 = 0;
    penSide = -1;
    thetaStartOffset = 0;
    timeFormat = null;
    time0 = 0;
    timeMax = 0;
    tStart = null;
    tEnd = null;
    rotationDirection = 'anticlockwise';
    rotationTime = 'week';

    calibrate(calib, startTimeInput, rotationTime, rotationDirection) {

        const cp0 = calib.getPoint(0);
        const cp1 = calib.getPoint(1);
        const cp2 = calib.getPoint(2);
        const cp3 = calib.getPoint(3);
        const cp4 = calib.getPoint(4);

        const ip = new wpd.InputParser();
        const t0 = cp0.dx;
        this.time0 = ip.parse(t0);
        if (ip.isDate) {
            this.timeFormat = ip.formatting;
        }
        const date0 = new Date(this.time0);
        this.tStart = ip.parse(startTimeInput);
        const dateEnd = new Date(this.tStart);

        if (rotationTime === "week") {
            this.timeMax = parseFloat(date0.setDate(date0.getDate() + 7));
            this.tEnd = parseFloat(dateEnd.setDate(dateEnd.getDate() + 7));
        } else if (rotationTime === "day") {
            this.timeMax = parseFloat(date0.setHours(date0.getHours() + 24));
            this.tEnd = parseFloat(dateEnd.setHours(dateEnd.getHours() + 24));
        }

        const r0 = cp0.dy;
        const r2 = cp2.dy;

        const penArcPts = [
            [cp0.px, cp0.py],
            [cp1.px, cp1.py],
            [cp2.px, cp2.py],
        ];
        const penCircle = wpd.getCircleFrom3Pts(penArcPts);

        const chartArcPts = [
            [cp2.px, cp2.py],
            [cp3.px, cp3.py],
            [cp4.px, cp4.py],
        ];
        const chartCircle = wpd.getCircleFrom3Pts(chartArcPts);

        this.thetac0 = wpd.taninverse(penCircle.y0 - chartCircle.y0, penCircle.x0 - chartCircle.x0) * 180.0 / Math.PI;

        // the side of the line from the chart's center to the pen's pivot
        // the pen's arc is on (the points at T0 are): +1 clockwise of it on
        // screen, -1 the other way
        this.penSide = ((penCircle.x0 - chartCircle.x0) * (cp2.py - chartCircle.y0) -
            (penCircle.y0 - chartCircle.y0) * (cp2.px - chartCircle.x0)) >= 0 ? 1 : -1;

        // find offset for tStart:
        this.thetaStartOffset = 360.0 * (this.tStart - this.time0) / (this.timeMax - this.time0);

        this.xChart = chartCircle.x0;
        this.yChart = chartCircle.y0;
        this.xPen = penCircle.x0;
        this.yPen = penCircle.y0;
        this.rPen = penCircle.radius;
        this.rMin = r0;
        this.rMax = r2;
        this.rMinPx = wpd.dist2d(cp0.px, cp0.py, chartCircle.x0, chartCircle.y0);
        this.rMaxPx = wpd.dist2d(cp2.px, cp2.py, chartCircle.x0, chartCircle.y0);
        this.chartToPenDist = wpd.dist2d(chartCircle.x0, chartCircle.y0, penCircle.x0, penCircle.y0);
        this.rotationDirection = rotationDirection;
        this.rotationTime = rotationTime;
        this.calibration = calib;

        return true;
    }

    pixelToData(pxi, pyi) {
        const data = [0, 1];

        const rPx = wpd.dist2d(pxi, pyi, this.xChart, this.yChart);

        // calc range
        const r = (this.rMax - this.rMin) * (rPx - this.rMinPx) / (this.rMaxPx - this.rMinPx) + this.rMin;

        // calc time angle
        const thetap = wpd.taninverse(pyi - this.yChart, pxi - this.xChart);
        // the angle at the chart's center between the pen's pivot and where
        // the pen's arc crosses this radius (a point just out of its reach,
        // e.g. by rounding, is taken as at its end)
        const cosAlpha = (this.chartToPenDist * this.chartToPenDist + rPx * rPx - this.rPen * this.rPen) / (2.0 * this.chartToPenDist * rPx);
        const alpha = Math.acos(Math.max(-1, Math.min(1, cosAlpha)));
        // the chart's angle when the pen drew this point: turned until the
        // point was under the pen. On screen (y down) angles grow clockwise,
        // and a chart turning anticlockwise puts later times clockwise.
        const thetac = thetap - this.penSide * alpha;
        const thetacDeg = wpd.normalizeAngleDeg(thetac * 180.0 / Math.PI);
        const sense = this.rotationDirection === 'clockwise' ? -1 : 1;
        const timeVal = (this.tEnd - this.tStart) *
            wpd.normalizeAngleDeg(sense * (thetacDeg - this.thetac0) - this.thetaStartOffset) / 360.0 + this.tStart;
        data[0] = timeVal;
        data[1] = r;

        return data;
    }

    dataToPixel(t, r) {
        // calc thetac

        // calc range

        // calc coords

        return {
            "x": 0,
            "y": 0
        };
    }

    pixelToLiveString(pxi, pyi) {
        const dataVal = this.pixelToData(pxi, pyi);
        if (this.timeFormat == null) {
            return "calibration error!";
        }
        const timeStr = wpd.dateConverter.formatDateNumber(dataVal[0], this.timeFormat);
        return timeStr + ', ' + dataVal[1].toExponential(4);
    }

    name = "Circular Chart";
    calibration = null;
    _metadata = {};

    getStartTime() {
        if (this.timeFormat == null || this.tStart == null) {
            return null;
        }
        return wpd.dateConverter.formatDateNumber(this.tStart, this.timeFormat);
    }

    getRotationTime() {
        return this.rotationTime;
    }

    getRotationDirection() {
        return this.rotationDirection;
    }

    getTimeFormat() {
        return this.timeFormat;
    }

    getInitialDateFormat(col) {
        if (col == 0) {
            return this.timeFormat;
        }
        return null;
    }

    isDate(col) {
        return (col === 0) ? true : false;
    }

    numCalibrationPointsRequired() {
        return 5;
    }

    getDimensions() {
        return 2;
    }

    getAxesLabels() {
        return ['Time', 'Magnitude'];
    }

    getSettings() {
        return {
            startTime: this.getStartTime(),
            rotationTime: this.getRotationTime(),
            rotationDirection: this.getRotationDirection()
        };
    }

    calibrateWithSettings(calibration, settings) {
        return this.calibrate(calibration, settings.startTime,
            settings.rotationTime == null ? "week" : settings.rotationTime,
            settings.rotationDirection == null ? "anticlockwise" : settings.rotationDirection);
    }
};

wpd.axesTypes.register(wpd.CircularChartRecorderAxes, 'CircularChartRecorderAxes', {
    dimensions: 2,
    labels: ['(T0,R0)', '(T0,R1)', '(T0,R2)', '(T1,R2)', '(T2,R2)'],
    labelPositions: ['S', 'S', 'S', 'S', 'S'],
    maxPointCount: 5
});
