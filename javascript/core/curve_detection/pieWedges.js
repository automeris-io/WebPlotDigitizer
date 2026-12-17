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

// "Pie Wedges" (pie axes): every wedge of the pie, whatever its color
// (wpd.pieFinder), as a boundary point near the rim, labeled in order from
// the start (the axes' wedge names, else Wedge0, Wedge1...) with the wedge's
// color.
wpd.PieWedgesAlgo = class {
    constructor() {
        this._minWedge = 0.4;
        this._wasRun = false;
    }

    getParamList() {
        return {
            minWedge: ['Min Wedge', '°', this._minWedge]
        };
    }

    setParams(params) {
        const v = parseFloat(params.minWedge);
        this._minWedge = v > 0 ? v : 0.4;
    }

    getParams() {
        return {
            minWedge: this._minWedge
        };
    }

    serialize() {
        return this._wasRun ? {
            algoType: 'PieWedgesAlgo',
            minWedge: this._minWedge
        } : null;
    }

    deserialize(obj) {
        this._minWedge = obj.minWedge == null ? 0.4 : obj.minWedge;
        this._wasRun = true;
    }

    // the pie to read: the detected one when it agrees with the axes' center,
    // else the axes' own ellipse
    static pieOf(axes, imageData) {
        const own = axes.getEllipse();
        const shape = axes.getShape();
        const found = wpd.pieFinder.findDisc(imageData, {
            hint: {
                x: own.cx,
                y: own.cy
            }
        });
        if (found != null && Math.hypot(found.cx - own.cx, found.cy - own.cy) < 0.05 * Math.max(found.a, 1)) {
            return found;
        }
        return Object.assign(own, {
            inner: shape.inner
        });
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        dataSeries.clearAll();
        if (!(axes instanceof wpd.PieAxes) || !axes.isCalibrated() || imageData == null) {
            return;
        }
        const e = wpd.PieWedgesAlgo.pieOf(axes, imageData);
        const res = wpd.pieFinder.wedges(imageData, e, {
            minWedge: this._minWedge
        });
        const n = res.wedges.length;
        if (n === 0) {
            return;
        }
        // each boundary with the color of the wedge that follows it in the
        // axes' direction
        const items = res.wedges.map((w, k) => {
            const p = wpd.pieFinder.pointAt(e, w.t0, 0.9);
            const color = axes.isClockwise() ? w.color : res.wedges[(k - 1 + n) % n].color;
            return {
                x: p.x,
                y: p.y,
                angle: axes.angleAt(p.x, p.y),
                color: color
            };
        });
        // a boundary a hair before the start (a start clicked or detected
        // on it) is the first one
        for (const it of items) {
            if (it.angle > 359.5) {
                it.angle -= 360;
            }
        }
        items.sort((a, b) => a.angle - b.angle);
        const categories = wpd.BarExtractionAlgo.categoriesOf(axes);
        const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
        dataSeries.setMetadataKeys(['label', 'color']);
        items.forEach((it, k) => {
            dataSeries.addPixel(it.x, it.y, {
                label: k < categories.length ? categories[k] : axes.dataPointsLabelPrefix + k,
                color: hex(it.color)
            });
        });
    }
};

wpd.extractionAlgorithms.register({
    key: 'pieWedges',
    type: 'PieWedgesAlgo',
    label: 'pie-wedges',
    cls: () => wpd.PieWedgesAlgo,
    order: 0,
    applies: (axes) => axes instanceof wpd.PieAxes,
    only: true,
    check: null
});
