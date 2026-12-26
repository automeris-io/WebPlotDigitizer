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

wpd.MapAxes = class extends wpd.AxesBase {
    constructor() {
        super();
        this.name = "Map";
        this.calibration = null;
        this._isCalibrated = false;
        this._projection = 'scale-bar';
        this._projectionParams = {};
        this._projModel = null;
        this._localUnitsPerPx = 1;
        this._scaleLength = undefined;
        this._scaleUnits = undefined;
        this._dist = undefined;
        this._originLocation = undefined;
        this._imageHeight = undefined;
    }

    _estimateLocalScale(cal, model, units) {
        const n = cal.getCount();
        let cx = 0;
        let cy = 0;
        for (let i = 0; i < n; i++) {
            const p = cal.getPoint(i);
            cx += p.px;
            cy += p.py;
        }
        cx /= n;
        cy /= n;
        const step = 10;
        const c = model.pixelToLonLat(cx, cy);
        const rx = model.pixelToLonLat(cx + step, cy);
        const ry = model.pixelToLonLat(cx, cy + step);
        if (c != null && rx != null && ry != null) {
            const dxKm = wpd.mapProjections.geodesicDistanceKm(c.lon, c.lat, rx.lon, rx.lat);
            const dyKm = wpd.mapProjections.geodesicDistanceKm(c.lon, c.lat, ry.lon, ry.lat);
            if (Number.isFinite(dxKm) && Number.isFinite(dyKm) && (dxKm + dyKm) > 0) {
                const avgKmPerPx = (dxKm + dyKm) / (2 * step);
                return avgKmPerPx * wpd.mapProjections.unitFactorFromKm(units);
            }
        }
        return 1;
    }

    _samplePolygonLonLat(pixelList, stepsPerEdge = 8) {
        const n = Math.floor(pixelList.length / 2);
        if (n < 3) {
            return [];
        }
        const pts = [];
        for (let i = 0; i < n; i++) {
            const x1 = pixelList[2 * i];
            const y1 = pixelList[2 * i + 1];
            const j = (i + 1) % n;
            const x2 = pixelList[2 * j];
            const y2 = pixelList[2 * j + 1];
            for (let s = 0; s < stepsPerEdge; s++) {
                const t = s / stepsPerEdge;
                const ll = this._projModel.pixelToLonLat(x1 + t * (x2 - x1), y1 + t * (y2 - y1));
                if (ll == null) {
                    return [];
                }
                pts.push(ll);
            }
        }
        return pts;
    }

    isCalibrated() {
        return this._isCalibrated;
    }

    isProjected() {
        return this._projection !== 'scale-bar' && this._projModel != null;
    }

    getProjection() {
        return this._projection;
    }

    getProjectionParams() {
        return {
            ...this._projectionParams
        };
    }

    getFitRmsErrorPx() {
        return this._projModel != null ? this._projModel.rmsErrorPx : 0;
    }

    getPointErrorsPx() {
        return this._projModel != null ? this._projModel.pointErrorsPx.slice() : [];
    }

    calibrate(calib, length, units, origin, height) {
        this.calibration = calib;
        const cp0 = calib.getPoint(0);
        const cp1 = calib.getPoint(1);
        this._dist = Math.hypot(cp0.px - cp1.px, cp0.py - cp1.py);
        this._scaleLength = parseFloat(length);
        this._scaleUnits = units;
        this._originLocation = origin != null ? origin : "top-left";
        this._imageHeight = parseFloat(height);
        this._projection = 'scale-bar';
        this._projectionParams = {};
        this._projModel = null;
        this._isCalibrated = true;
        return this._isCalibrated;
    }

    calibrateProjected(calib, projId, params, units) {
        this.calibration = calib;
        this._isCalibrated = false;
        if (calib == null || !wpd.mapProjections) {
            return false;
        }
        const meta = wpd.mapProjections.getMeta(projId);
        if (meta == null || projId === 'scale-bar' || calib.getCount() < meta.minPoints) {
            return false;
        }
        const gcps = [];
        for (let i = 0; i < calib.getCount(); i++) {
            const p = calib.getPoint(i);
            const lon = wpd.mapProjections.parseCoordinate(p.dx, 'lon');
            const lat = wpd.mapProjections.parseCoordinate(p.dy, 'lat');
            if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
                return false;
            }
            gcps.push({
                px: p.px,
                py: p.py,
                lon,
                lat
            });
        }
        const model = wpd.mapProjections.fit(projId, gcps, params);
        if (model == null) {
            return false;
        }
        this._projection = projId;
        this._projectionParams = {
            ...model.params
        };
        this._projModel = model;
        this._scaleUnits = units || 'km';
        this._scaleLength = 1;
        this._dist = 1;
        this._originLocation = 'top-left';
        this._imageHeight = 0;
        this._localUnitsPerPx = this._estimateLocalScale(calib, model, this._scaleUnits);
        this._isCalibrated = true;
        return true;
    }

    pixelToData(pxi, pyi) {
        if (this.isProjected()) {
            const ll = this._projModel.pixelToLonLat(pxi, pyi);
            if (ll == null) {
                return [NaN, NaN];
            }
            return [ll.lon, ll.lat];
        }
        const data = [];
        data[0] = pxi * this._scaleLength / this._dist;
        if (this._originLocation === "top-left") {
            data[1] = pyi * this._scaleLength / this._dist;
        } else if (this._originLocation === "bottom-left") {
            data[1] = (this._imageHeight - pyi - 1) * this._scaleLength / this._dist;
        }
        return data;
    }

    pixelToDataDistance(distancePx) {
        if (this.isProjected()) {
            return distancePx * this._localUnitsPerPx;
        }
        return distancePx * this._scaleLength / this._dist;
    }

    pixelToDataArea(areaPx) {
        if (this.isProjected()) {
            return areaPx * this._localUnitsPerPx * this._localUnitsPerPx;
        }
        return areaPx * this._scaleLength * this._scaleLength / (this._dist * this._dist);
    }

    // Geodesic distance along a pixel polyline [x0, y0, x1, y1, ...] in calibrated units.
    measureDistance(pixelList) {
        if (!Array.isArray(pixelList) || pixelList.length < 4) {
            return 0;
        }
        if (!this.isProjected()) {
            let totalPx = 0;
            for (let i = 2; i < pixelList.length; i += 2) {
                totalPx += Math.hypot(pixelList[i] - pixelList[i - 2], pixelList[i + 1] - pixelList[i - 1]);
            }
            return this.pixelToDataDistance(totalPx);
        }
        const factor = wpd.mapProjections.unitFactorFromKm(this._scaleUnits);
        let totalKm = 0;
        for (let k = 2; k < pixelList.length; k += 2) {
            const p1 = this._projModel.pixelToLonLat(pixelList[k - 2], pixelList[k - 1]);
            const p2 = this._projModel.pixelToLonLat(pixelList[k], pixelList[k + 1]);
            if (p1 == null || p2 == null) {
                return NaN;
            }
            totalKm += wpd.mapProjections.geodesicDistanceKm(p1.lon, p1.lat, p2.lon, p2.lat);
        }
        return totalKm * factor;
    }

    // Geodesic perimeter of a closed polygon [x0, y0, ...] in calibrated units.
    measurePerimeter(pixelList) {
        if (!Array.isArray(pixelList) || pixelList.length < 4) {
            return 0;
        }
        const n = Math.floor(pixelList.length / 2);
        if (!this.isProjected()) {
            let totalPx = 0;
            for (let i = 1; i < n; i++) {
                totalPx += Math.hypot(pixelList[2 * i] - pixelList[2 * i - 2],
                    pixelList[2 * i + 1] - pixelList[2 * i - 1]);
            }
            if (n >= 3) {
                totalPx += Math.hypot(pixelList[2 * n - 2] - pixelList[0],
                    pixelList[2 * n - 1] - pixelList[1]);
            }
            return this.pixelToDataDistance(totalPx);
        }
        const pts = n >= 3 ? this._samplePolygonLonLat(pixelList, 8) : [
            this._projModel.pixelToLonLat(pixelList[0], pixelList[1]),
            this._projModel.pixelToLonLat(pixelList[2], pixelList[3])
        ].filter(Boolean);
        if (pts.length < 2) {
            return NaN;
        }
        const factor = wpd.mapProjections.unitFactorFromKm(this._scaleUnits);
        let totalKm = 0;
        const edges = n >= 3 ? pts.length : pts.length - 1;
        for (let k = 0; k < edges; k++) {
            const a = pts[k];
            const b = pts[(k + 1) % pts.length];
            totalKm += wpd.mapProjections.geodesicDistanceKm(a.lon, a.lat, b.lon, b.lat);
        }
        return totalKm * factor;
    }

    // Geodesic area of a closed polygon [x0, y0, ...] in calibrated units^2.
    measureArea(pixelList) {
        if (!Array.isArray(pixelList) || pixelList.length < 6) {
            return 0;
        }
        if (!this.isProjected()) {
            let areaPx = 0;
            const n = Math.floor(pixelList.length / 2);
            for (let i = 0; i < n; i++) {
                const j = (i + 1) % n;
                areaPx += pixelList[2 * i] * pixelList[2 * j + 1] -
                    pixelList[2 * j] * pixelList[2 * i + 1];
            }
            return this.pixelToDataArea(Math.abs(areaPx) / 2);
        }
        const pts = this._samplePolygonLonLat(pixelList, 8);
        if (pts.length < 3) {
            return NaN;
        }
        const factor = wpd.mapProjections.unitFactorFromKm(this._scaleUnits);
        return wpd.mapProjections.geodesicPolygonAreaKm2(pts) * factor * factor;
    }

    dataToPixel(a, b) {
        if (this.isProjected()) {
            return this._projModel.lonLatToPixel(a, b);
        }
        if (!this._isCalibrated || !this._scaleLength) {
            return {
                x: 0,
                y: 0
            };
        }
        const px = a * this._dist / this._scaleLength;
        const py = this._originLocation === "bottom-left" ?
            this._imageHeight - 1 - (b * this._dist / this._scaleLength) :
            b * this._dist / this._scaleLength;
        return {
            x: px,
            y: py
        };
    }

    pixelToLiveString(pxi, pyi) {
        const dataVal = this.pixelToData(pxi, pyi);
        if (this.isProjected()) {
            if (!Number.isFinite(dataVal[0]) || !Number.isFinite(dataVal[1])) {
                return '--, --';
            }
            return wpd.mapProjections.formatCoordinate(dataVal[0], 'lon', 4) + ', ' +
                wpd.mapProjections.formatCoordinate(dataVal[1], 'lat', 4);
        }
        return dataVal[0].toExponential(4) + ', ' + dataVal[1].toExponential(4);
    }

    getScaleLength() {
        return this._scaleLength;
    }

    getUnits() {
        return this._scaleUnits;
    }

    getOriginLocation() {
        return this._originLocation;
    }

    getImageHeight() {
        return this._imageHeight;
    }

    numCalibrationPointsRequired() {
        if (this.isProjected() && wpd.mapProjections) {
            const meta = wpd.mapProjections.getMeta(this.getProjection());
            return meta ? meta.minPoints : 2;
        }
        return 2;
    }

    getDimensions() {
        return 2;
    }

    getAxesLabels() {
        return this.isProjected() ? ['Longitude', 'Latitude'] : ['X', 'Y'];
    }

    getSettings() {
        if (this.isProjected()) {
            return {
                projection: this.getProjection(),
                projectionParams: this.getProjectionParams(),
                unitString: this.getUnits()
            };
        }
        return {
            scaleLength: this.getScaleLength(),
            unitString: this.getUnits(),
            originLocation: this.getOriginLocation(),
            imageHeight: this.getImageHeight()
        };
    }

    // the origin may be at the bottom: the image height comes from the
    // context when the image changed
    calibrateWithSettings(calibration, settings, context) {
        if (settings != null && settings.projection != null && settings.projection !== 'scale-bar') {
            return this.calibrateProjected(calibration, settings.projection,
                settings.projectionParams || {}, settings.unitString || 'km');
        }
        let imageHeight = settings.imageHeight != null ? parseInt(settings.imageHeight, 10) : 0;
        if (context && context.imageHeight != null) {
            imageHeight = context.imageHeight;
        }
        return this.calibrate(calibration, settings.scaleLength, settings.unitString,
            settings.originLocation != null ? settings.originLocation : "top-left", imageHeight);
    }
};

wpd.axesTypes.register(wpd.MapAxes, 'MapAxes', {
    dimensions: 2,
    labels: ['P1', 'P2'],
    labelPositions: ['S', 'S'],
    maxPointCount: 2
});

// Dynamic calibration spec when loading projected maps with 2, 3, 4+ control points
wpd.MapAxes.calibrationSpecFor = function(savedAxes) {
    if (savedAxes != null && savedAxes.projection != null && savedAxes.projection !== 'scale-bar') {
        const meta = wpd.mapProjections ? wpd.mapProjections.getMeta(savedAxes.projection) : null;
        const minPts = meta ? meta.minPoints : 2;
        const savedCount = Array.isArray(savedAxes.calibrationPoints) ? savedAxes.calibrationPoints.length : 0;
        const n = Math.max(minPts, savedCount);
        const labels = [];
        const labelPositions = [];
        for (let i = 0; i < n; i++) {
            labels.push('P' + (i + 1));
            labelPositions.push('S');
        }
        return {
            dimensions: 2,
            labels,
            labelPositions,
            maxPointCount: n
        };
    }
    return wpd.MapAxes.calibrationSpec;
};
