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

wpd.MapAxes = (function() {
    var AxesObj = function() {
        var isCalibrated = false,
            projection = 'scale-bar',
            projectionParams = {},
            projModel = null,
            localUnitsPerPx = 1,

            scaleLength, scaleUnits, dist, originLocation, imageHeight,

            processCalibration = function(cal, length, units, origin, height) {
                var cp0 = cal.getPoint(0),
                    cp1 = cal.getPoint(1);
                dist = Math.sqrt((cp0.px - cp1.px) * (cp0.px - cp1.px) +
                    (cp0.py - cp1.py) * (cp0.py - cp1.py));
                scaleLength = parseFloat(length);
                scaleUnits = units;
                originLocation = origin != null ? origin : "top-left";
                imageHeight = parseFloat(height);
                projection = 'scale-bar';
                projectionParams = {};
                projModel = null;
                return true;
            },

            estimateLocalScale = function(cal, model, units) {
                var n = cal.getCount();
                var cx = 0,
                    cy = 0;
                for (var i = 0; i < n; i++) {
                    var p = cal.getPoint(i);
                    cx += p.px;
                    cy += p.py;
                }
                cx /= n;
                cy /= n;
                var step = 10;
                var c = model.pixelToLonLat(cx, cy);
                var rx = model.pixelToLonLat(cx + step, cy);
                var ry = model.pixelToLonLat(cx, cy + step);
                if (c != null && rx != null && ry != null) {
                    var dxKm = wpd.mapProjections.geodesicDistanceKm(c.lon, c.lat, rx.lon, rx.lat);
                    var dyKm = wpd.mapProjections.geodesicDistanceKm(c.lon, c.lat, ry.lon, ry.lat);
                    if (Number.isFinite(dxKm) && Number.isFinite(dyKm) && (dxKm + dyKm) > 0) {
                        var avgKmPerPx = (dxKm + dyKm) / (2 * step);
                        return avgKmPerPx * wpd.mapProjections.unitFactorFromKm(units);
                    }
                }
                return 1;
            },

            processProjectedCalibration = function(cal, projId, params, units) {
                if (cal == null || !wpd.mapProjections) {
                    return false;
                }
                var meta = wpd.mapProjections.getMeta(projId);
                if (meta == null || projId === 'scale-bar' || cal.getCount() < meta.minPoints) {
                    return false;
                }
                var gcps = [];
                for (var i = 0; i < cal.getCount(); i++) {
                    var p = cal.getPoint(i);
                    var lon = wpd.mapProjections.parseCoordinate(p.dx, 'lon');
                    var lat = wpd.mapProjections.parseCoordinate(p.dy, 'lat');
                    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
                        return false;
                    }
                    gcps.push({
                        px: p.px,
                        py: p.py,
                        lon: lon,
                        lat: lat
                    });
                }
                var model = wpd.mapProjections.fit(projId, gcps, params);
                if (model == null) {
                    return false;
                }
                projection = projId;
                projectionParams = Object.assign({}, model.params);
                projModel = model;
                scaleUnits = units || 'km';
                scaleLength = 1;
                dist = 1;
                originLocation = 'top-left';
                imageHeight = 0;
                localUnitsPerPx = estimateLocalScale(cal, model, scaleUnits);
                return true;
            },

            samplePolygonLonLat = function(pixelList, stepsPerEdge) {
                var n = Math.floor(pixelList.length / 2);
                if (n < 3) {
                    return [];
                }
                var pts = [];
                var steps = stepsPerEdge || 8;
                for (var i = 0; i < n; i++) {
                    var x1 = pixelList[2 * i],
                        y1 = pixelList[2 * i + 1];
                    var j = (i + 1) % n;
                    var x2 = pixelList[2 * j],
                        y2 = pixelList[2 * j + 1];
                    for (var s = 0; s < steps; s++) {
                        var t = s / steps;
                        var ll = projModel.pixelToLonLat(x1 + t * (x2 - x1), y1 + t * (y2 - y1));
                        if (ll == null) {
                            return [];
                        }
                        pts.push(ll);
                    }
                }
                return pts;
            };

        this.calibration = null;

        this.isCalibrated = function() {
            return isCalibrated;
        };

        this.isProjected = function() {
            return projection !== 'scale-bar' && projModel != null;
        };

        this.getProjection = function() {
            return projection;
        };

        this.getProjectionParams = function() {
            return Object.assign({}, projectionParams);
        };

        this.getFitRmsErrorPx = function() {
            return projModel != null ? projModel.rmsErrorPx : 0;
        };

        this.getPointErrorsPx = function() {
            return projModel != null ? projModel.pointErrorsPx.slice() : [];
        };

        this.calibrate = function(calib, length, units, origin, height) {
            this.calibration = calib;
            isCalibrated = processCalibration(calib, length, units, origin, height);
            return isCalibrated;
        };

        this.calibrateProjected = function(calib, projId, params, units) {
            this.calibration = calib;
            isCalibrated = processProjectedCalibration(calib, projId, params, units);
            return isCalibrated;
        };

        this.pixelToData = function(pxi, pyi) {
            if (this.isProjected()) {
                var ll = projModel.pixelToLonLat(pxi, pyi);
                if (ll == null) {
                    return [NaN, NaN];
                }
                return [ll.lon, ll.lat];
            }
            var data = [];
            data[0] = pxi * scaleLength / dist;
            if (originLocation === "top-left") {
                data[1] = pyi * scaleLength / dist;
            } else if (originLocation === "bottom-left") {
                data[1] = (imageHeight - pyi - 1) * scaleLength / dist;
            }
            return data;
        };

        this.pixelToDataDistance = function(distancePx) {
            if (this.isProjected()) {
                return distancePx * localUnitsPerPx;
            }
            return distancePx * scaleLength / dist;
        };

        this.pixelToDataArea = function(areaPx) {
            if (this.isProjected()) {
                return areaPx * localUnitsPerPx * localUnitsPerPx;
            }
            return areaPx * scaleLength * scaleLength / (dist * dist);
        };

        // Geodesic distance along a pixel polyline [x0, y0, x1, y1, ...] in calibrated units.
        this.measureDistance = function(pixelList) {
            if (!Array.isArray(pixelList) || pixelList.length < 4) {
                return 0;
            }
            if (!this.isProjected()) {
                var totalPx = 0;
                for (var i = 2; i < pixelList.length; i += 2) {
                    totalPx += Math.hypot(pixelList[i] - pixelList[i - 2], pixelList[i + 1] - pixelList[i - 1]);
                }
                return this.pixelToDataDistance(totalPx);
            }
            var factor = wpd.mapProjections.unitFactorFromKm(scaleUnits);
            var totalKm = 0;
            for (var k = 2; k < pixelList.length; k += 2) {
                var p1 = projModel.pixelToLonLat(pixelList[k - 2], pixelList[k - 1]);
                var p2 = projModel.pixelToLonLat(pixelList[k], pixelList[k + 1]);
                if (p1 == null || p2 == null) {
                    return NaN;
                }
                totalKm += wpd.mapProjections.geodesicDistanceKm(p1.lon, p1.lat, p2.lon, p2.lat);
            }
            return totalKm * factor;
        };

        // Geodesic perimeter of a closed polygon [x0, y0, ...] in calibrated units.
        this.measurePerimeter = function(pixelList) {
            if (!Array.isArray(pixelList) || pixelList.length < 4) {
                return 0;
            }
            var n = Math.floor(pixelList.length / 2);
            if (!this.isProjected()) {
                var totalPx = 0;
                for (var i = 1; i < n; i++) {
                    totalPx += Math.hypot(pixelList[2 * i] - pixelList[2 * i - 2],
                        pixelList[2 * i + 1] - pixelList[2 * i - 1]);
                }
                if (n >= 3) {
                    totalPx += Math.hypot(pixelList[2 * n - 2] - pixelList[0],
                        pixelList[2 * n - 1] - pixelList[1]);
                }
                return this.pixelToDataDistance(totalPx);
            }
            var pts = n >= 3 ? samplePolygonLonLat(pixelList, 8) : [
                projModel.pixelToLonLat(pixelList[0], pixelList[1]),
                projModel.pixelToLonLat(pixelList[2], pixelList[3])
            ].filter(Boolean);
            if (pts.length < 2) {
                return NaN;
            }
            var factor = wpd.mapProjections.unitFactorFromKm(scaleUnits);
            var totalKm = 0;
            var edges = n >= 3 ? pts.length : pts.length - 1;
            for (var k = 0; k < edges; k++) {
                var a = pts[k],
                    b = pts[(k + 1) % pts.length];
                totalKm += wpd.mapProjections.geodesicDistanceKm(a.lon, a.lat, b.lon, b.lat);
            }
            return totalKm * factor;
        };

        // Geodesic area of a closed polygon [x0, y0, ...] in calibrated units^2.
        this.measureArea = function(pixelList) {
            if (!Array.isArray(pixelList) || pixelList.length < 6) {
                return 0;
            }
            if (!this.isProjected()) {
                var areaPx = 0;
                var n = Math.floor(pixelList.length / 2);
                for (var i = 0; i < n; i++) {
                    var j = (i + 1) % n;
                    areaPx += pixelList[2 * i] * pixelList[2 * j + 1] -
                        pixelList[2 * j] * pixelList[2 * i + 1];
                }
                return this.pixelToDataArea(Math.abs(areaPx) / 2);
            }
            var pts = samplePolygonLonLat(pixelList, 8);
            if (pts.length < 3) {
                return NaN;
            }
            var factor = wpd.mapProjections.unitFactorFromKm(scaleUnits);
            return wpd.mapProjections.geodesicPolygonAreaKm2(pts) * factor * factor;
        };

        this.dataToPixel = function(a, b) {
            if (this.isProjected()) {
                return projModel.lonLatToPixel(a, b);
            }
            if (!isCalibrated || !scaleLength) {
                return {
                    x: 0,
                    y: 0
                };
            }
            var px = a * dist / scaleLength;
            var py = originLocation === "bottom-left" ?
                imageHeight - 1 - (b * dist / scaleLength) :
                b * dist / scaleLength;
            return {
                x: px,
                y: py
            };
        };

        this.pixelToLiveString = function(pxi, pyi) {
            var dataVal = this.pixelToData(pxi, pyi);
            if (this.isProjected()) {
                if (!Number.isFinite(dataVal[0]) || !Number.isFinite(dataVal[1])) {
                    return '--, --';
                }
                return wpd.mapProjections.formatCoordinate(dataVal[0], 'lon', 4) + ', ' +
                    wpd.mapProjections.formatCoordinate(dataVal[1], 'lat', 4);
            }
            return dataVal[0].toExponential(4) + ', ' + dataVal[1].toExponential(4);
        };

        this.getScaleLength = function() {
            return scaleLength;
        };

        this.getUnits = function() {
            return scaleUnits;
        };

        this.getOriginLocation = function() {
            return originLocation;
        };

        this.getImageHeight = function() {
            return imageHeight;
        };

        this.getAxesLabels = function() {
            return this.isProjected() ? ['Longitude', 'Latitude'] : ['X', 'Y'];
        };

        this.name = "Map";
    };

    AxesObj.prototype.numCalibrationPointsRequired = function() {
        if (this.isProjected() && wpd.mapProjections) {
            var meta = wpd.mapProjections.getMeta(this.getProjection());
            return meta ? meta.minPoints : 2;
        }
        return 2;
    };

    AxesObj.prototype.getDimensions = function() {
        return 2;
    };

    AxesObj.prototype.getAxesLabels = function() {
        return this.isProjected() ? ['Longitude', 'Latitude'] : ['X', 'Y'];
    };

    wpd.axesTypes.register(AxesObj, 'MapAxes', {
        dimensions: 2,
        labels: ['P1', 'P2'],
        labelPositions: ['S', 'S'],
        maxPointCount: 2
    });

    // Dynamic calibration spec when loading projected maps with 2, 3, 4+ control points
    AxesObj.calibrationSpecFor = function(savedAxes) {
        if (savedAxes != null && savedAxes.projection != null && savedAxes.projection !== 'scale-bar') {
            var meta = wpd.mapProjections ? wpd.mapProjections.getMeta(savedAxes.projection) : null;
            var minPts = meta ? meta.minPoints : 2;
            var savedCount = Array.isArray(savedAxes.calibrationPoints) ? savedAxes.calibrationPoints.length : 0;
            var n = Math.max(minPts, savedCount);
            var labels = [];
            var labelPositions = [];
            for (var i = 0; i < n; i++) {
                labels.push('P' + (i + 1));
                labelPositions.push('S');
            }
            return {
                dimensions: 2,
                labels: labels,
                labelPositions: labelPositions,
                maxPointCount: n
            };
        }
        return AxesObj.calibrationSpec;
    };

    AxesObj.prototype.getSettings = function() {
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
    };

    // the origin may be at the bottom: the image height comes from the
    // context when the image changed
    AxesObj.prototype.calibrateWithSettings = function(calibration, settings, context) {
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
    };

    return AxesObj;
})();
