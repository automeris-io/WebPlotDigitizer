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

// "Heatmap" (XY, image and map axes): one point per cell of a heatmap at the
// cell's center with its value read off the color bar (wpd.heatmapFinder),
// and its row and column (top to bottom, left to right; exports add the
// cells as a matrix). The color bar: two labeled ticks (image pixels) and
// their values, linear or log. Cell: 'auto' (the grid from the colors), or
// px per cell for images without one (spectrograms, maps). The region: the
// mask, else where the image has the bar's colors.
wpd.HeatmapAlgo = class extends wpd.ExtractionAlgo {
    static get algoType() {
        return 'HeatmapAlgo';
    }

    static get params() {
        return [{
            key: 'cell',
            label: 'Cell',
            unit: 'Px',
            value: 'auto',
            // px > 0, else 'auto'; left as it is when not given
            parse: (v, current) => v != null ? wpd.ExtractionAlgo.parse.positiveOrAuto(v) : current
        }];
    }

    constructor() {
        super();
        this._bar = null;
        this._geometry = null;
    }

    // cell, and colorBar ({p1, p2, v1, v2, log}; points as {x, y} or [x, y];
    // left as it is without p1 and p2)
    setParams(params, axes) {
        super.setParams(params, axes);
        if (params.colorBar != null && params.colorBar.p1 != null && params.colorBar.p2 != null) {
            const pt = (p) => Array.isArray(p) ? {
                x: p[0],
                y: p[1]
            } : p;
            this.setColorBar(Object.assign({}, params.colorBar, {
                p1: pt(params.colorBar.p1),
                p2: pt(params.colorBar.p2)
            }));
        }
    }

    // {p1: {x, y}, p2: {x, y}, v1, v2, log} or null
    setColorBar(bar) {
        this._bar = bar == null ? null : {
            p1: {
                x: bar.p1.x,
                y: bar.p1.y
            },
            p2: {
                x: bar.p2.x,
                y: bar.p2.y
            },
            v1: bar.v1 == null || bar.v1 === '' ? null : parseFloat(bar.v1),
            v2: bar.v2 == null || bar.v2 === '' ? null : parseFloat(bar.v2),
            log: !!bar.log
        };
        this._geometry = null;
    }

    getColorBar() {
        return this._bar;
    }

    // the color bar read from the image (wpd.heatmapFinder.colorBar), or
    // null when its ticks and values are not all set or it is not found
    readColorBar(imageData) {
        const b = this._bar;
        if (b == null || !Number.isFinite(b.v1) || !Number.isFinite(b.v2) || imageData == null) {
            this._geometry = null;
            return null;
        }
        this._geometry = wpd.heatmapFinder.colorBar(imageData, b.p1, b.p2, b.v1, b.v2, {
            log: b.log
        });
        return this._geometry;
    }

    // the last color bar read (for drawing), or null
    getGeometry() {
        return this._geometry;
    }

    savedForm() {
        return Object.assign(super.savedForm(), {
            colorBar: this._bar
        });
    }

    // saved once the color bar is set, run or not
    serialize() {
        return this._wasRun || this._bar != null ? this.savedForm() : null;
    }

    deserialize(obj) {
        this.setParams(obj);
        if (obj.colorBar != null) {
            this.setColorBar(obj.colorBar);
        }
        this._wasRun = true;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        dataSeries.clearAll();
        this.lastResult = null;
        const bar = this.readColorBar(imageData);
        if (bar == null) {
            this.lastResult = {
                error: this._bar == null ? 'no-bar' : 'bar-not-found'
            };
            return;
        }
        const W = imageData.width;
        let box = null;
        const mask = autoDetector.mask;
        if (mask != null && mask.size > 0) {
            let x0 = Infinity,
                y0 = Infinity,
                x1 = -Infinity,
                y1 = -Infinity;
            mask.forEach((i) => {
                const x = i % W,
                    y = (i - x) / W;
                x0 = Math.min(x0, x);
                y0 = Math.min(y0, y);
                x1 = Math.max(x1, x + 1);
                y1 = Math.max(y1, y + 1);
            });
            box = {
                x0,
                y0,
                x1,
                y1
            };
        } else {
            box = wpd.heatmapFinder.region(imageData, bar);
        }
        if (box == null) {
            this.lastResult = {
                error: 'no-cells',
                bar: bar
            };
            return;
        }
        const res = wpd.heatmapFinder.cells(imageData, bar, box, {
            cell: this._cell === 'auto' ? null : this._cell
        });
        let cells = res.cells;
        if (mask != null && mask.size > 0) {
            cells = cells.filter(c => mask.has(Math.floor(c.y) * W + Math.floor(c.x)));
        }
        dataSeries.setMetadataKeys(['value', 'row', 'col']);
        for (const c of cells) {
            dataSeries.addPixel(c.x, c.y, {
                value: c.value,
                row: c.row,
                col: c.col
            });
        }
        this.lastResult = {
            cells: cells.length,
            rows: res.grid ? res.grid.rows : 0,
            cols: res.grid ? res.grid.cols : 0,
            grid: res.grid,
            box: box,
            ambiguous: bar.ambiguous
        };
    }
};

wpd.extractionAlgorithms.register({
    key: 'heatmap',
    type: 'HeatmapAlgo',
    label: 'heatmap',
    cls: () => wpd.HeatmapAlgo,
    order: 110,
    applies: (axes) => axes instanceof wpd.XYAxes || axes instanceof wpd.ImageAxes || axes instanceof wpd.MapAxes,
    check: null
});
