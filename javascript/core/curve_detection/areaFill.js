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

// "Area Fill" (XY axes): the upper edge of an area of the picked color every
// ΔX px (wpd.areaFinder), for area charts filled solid or translucent,
// outlined or not, alone, overlapping or stacked. A stacked layer (lower
// edge off the zero line) also gets lower (the value of its lower edge) and
// height (upper - lower) columns. Outside a mask the plot frame limits it.
wpd.AreaFillAlgo = class {
    constructor() {
        this._xStep = 5;
        this._wasRun = false;
    }

    getParamList() {
        return {
            xStep: ['ΔX', 'Px', this._xStep]
        };
    }

    setParams(params) {
        const v = parseFloat(params.xStep);
        if (v > 0) {
            this._xStep = v;
        }
    }

    getParams() {
        return {
            xStep: this._xStep
        };
    }

    serialize() {
        return this._wasRun ? {
            algoType: 'AreaFillAlgo',
            xStep: this._xStep
        } : null;
    }

    deserialize(obj) {
        this.setParams(obj);
        this._wasRun = true;
    }

    // where the value 0 lies in a column (y, in pixels), or null
    static zeroAt(axes, px, py) {
        if (axes.isLogY && axes.isLogY()) {
            return null;
        }
        const x = axes.pixelToData(px, py)[0];
        const p = axes.dataToPixel(x, 0);
        return p != null && isFinite(p.y) ? p.y : null;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        dataSeries.clearAll();
        if (imageData == null || imageData.data == null) {
            return;
        }
        const opts = {
            step: this._xStep,
            lower: true
        };
        if (autoDetector.mask != null && autoDetector.mask.size > 0) {
            opts.mask = autoDetector.mask;
        } else {
            const frame = wpd.plotFrame.detect(imageData);
            if (frame != null && frame.box != null) {
                // the frame keeps legends and labels outside it out; a few
                // pixels more (fills reaching the frame can shift its
                // lines), the frame's own lines are not the fill's color
                const b = frame.box;
                opts.box = {
                    x0: Math.floor(b.x0) - 8,
                    y0: Math.floor(b.y0) - 8,
                    x1: Math.ceil(b.x1) + 8,
                    y1: Math.ceil(b.y1) + 8
                };
            }
        }
        let color = autoDetector.fgColor;
        if (autoDetector.colorDetectionMode === 'fg' && color != null) {
            // translucent layers: their overlaps with the others too
            const comp = wpd.areaFinder.composites(imageData, color);
            opts.composites = comp.colors;
            opts.without = comp.without;
        } else {
            opts.base = autoDetector.binaryData;
            color = color || [0, 0, 0];
        }
        const pts = wpd.areaFinder.trace(imageData, color, autoDetector.colorDistance, opts);
        this.lastResult = pts;
        if (pts.length === 0) {
            return;
        }
        // stacked: the lower edge is off the zero line in a fifth of the
        // columns (or, without one, it is not level)
        let off = 0;
        let lo = Infinity,
            hi = -Infinity;
        for (const p of pts) {
            const z = wpd.AreaFillAlgo.zeroAt(axes, p.x, p.top);
            if (z != null && Math.abs(p.bottom - z) > 3) {
                off++;
            }
            lo = Math.min(lo, p.bottom);
            hi = Math.max(hi, p.bottom);
        }
        const hasZero = wpd.AreaFillAlgo.zeroAt(axes, pts[0].x, pts[0].top) != null;
        const stacked = hasZero ? off >= 0.2 * pts.length : hi - lo > 6;
        if (stacked) {
            dataSeries.setMetadataKeys(['lower', 'height']);
        }
        for (const p of pts) {
            if (stacked) {
                const top = axes.pixelToData(p.x, p.top)[1],
                    lower = axes.pixelToData(p.x, p.bottom)[1];
                dataSeries.addPixel(p.x, p.top, {
                    lower: lower,
                    height: top - lower
                });
            } else {
                dataSeries.addPixel(p.x, p.top);
            }
        }
    }
};

wpd.extractionAlgorithms.register({
    key: 'areaFill',
    type: 'AreaFillAlgo',
    label: 'area-fill',
    cls: () => wpd.AreaFillAlgo,
    order: 100,
    applies: (axes) => axes instanceof wpd.XYAxes,
    check: null
});
