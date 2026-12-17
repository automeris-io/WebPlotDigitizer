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

// "Radar Vertices" (radar axes): where the series of the picked color
// crosses each spoke (wpd.radarFinder.vertices), a point per spoke in spoke
// order. A spoke where the picked color is not found (e.g. its line under
// another series' translucent fill) is looked at again with a looser color
// distance. Spokes still not found are left out (lastResult.missing).
wpd.RadarAlgo = class {
    constructor() {
        this._wasRun = false;
        this.lastResult = null;
    }

    getParamList() {
        return {};
    }

    setParams() {}

    getParams() {
        return {};
    }

    serialize() {
        return this._wasRun ? {
            algoType: 'RadarAlgo'
        } : null;
    }

    deserialize() {
        this._wasRun = true;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        this.lastResult = null;
        dataSeries.clearAll();
        const W = autoDetector.imageWidth,
            H = autoDetector.imageHeight;
        if (!(axes instanceof wpd.RadarAxes) || !axes.isCalibrated() || autoDetector.binaryData == null || !(W > 0)) {
            return;
        }
        const n = axes.getSpokeCount();
        const angles = [];
        for (let k = 0; k < n; k++) {
            angles.push(axes.spokeAngle(k));
        }
        const c = axes.getCenter();
        // the color distance of a pixel from the picked color (foreground)
        const fg = autoDetector.fgColor;
        const distanceAt = imageData != null && fg != null && autoDetector.colorDetectionMode !== 'bg' ? (x, y) => {
            const i = (Math.floor(y) * W + Math.floor(x)) * 4;
            const d = imageData.data;
            return wpd.colorUtils.rgbDist([d[i], d[i + 1], d[i + 2]], fg);
        } : null;
        const found = wpd.radarFinder.vertices(autoDetector.binaryData, W, H, {
            cx: c.x,
            cy: c.y,
            radius: axes.getRadius(),
            angles: angles
        }, {
            distanceAt: distanceAt
        });
        // the spokes not found: again with a looser distance
        const lost = [];
        found.forEach((v, k) => {
            if (v == null) {
                lost.push(k);
            }
        });
        if (lost.length && distanceAt != null) {
            const cd = autoDetector.colorDistance > 0 ? autoDetector.colorDistance : wpd.tuning.colorDistance;
            const loose = Math.min(150, Math.max(1.8 * cd, cd + 40));
            const looseMask = {
                has: (i) => distanceAt(i % W, Math.floor(i / W)) < loose
            };
            const again = wpd.radarFinder.vertices(looseMask, W, H, {
                cx: c.x,
                cy: c.y,
                radius: axes.getRadius(),
                angles: lost.map((k) => angles[k])
            }, {
                distanceAt: distanceAt,
                corners: false
            });
            lost.forEach((k, j) => {
                found[k] = again[j];
            });
        }
        const missing = [];
        found.forEach((v, k) => {
            if (v == null) {
                missing.push(k);
            } else {
                dataSeries.addPixel(v.x, v.y);
            }
        });
        this.lastResult = {
            found: n - missing.length,
            spokes: n,
            missing: missing
        };
    }
};

wpd.extractionAlgorithms.register({
    key: 'radar',
    type: 'RadarAlgo',
    label: 'radar-vertices',
    cls: () => wpd.RadarAlgo,
    order: 0,
    applies: (axes) => axes instanceof wpd.RadarAxes,
    only: true,
    check: null
});
