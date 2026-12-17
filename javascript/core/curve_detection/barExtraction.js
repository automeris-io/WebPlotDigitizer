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

// Bar extraction: one point per bar at its end (wpd.barFinder does the
// work). Params: delVal, how far (px) a column's ends may be from the bar's
// to belong to it, and minWidth, the narrowest bar (px).
wpd.BarExtractionAlgo = class {

    constructor() {
        this._delVal = 1.5;
        this._minWidth = 2;
        this._wasRun = false;
    }

    getParamList(axes) {
        return {
            delVal: ['ΔVal', 'Px', this._delVal],
            minWidth: ['Min Width', 'Px', this._minWidth]
        };
    }

    setParams(params) {
        if (params.delVal != null && isFinite(parseFloat(params.delVal))) {
            this._delVal = parseFloat(params.delVal);
        }
        if (params.minWidth != null && isFinite(parseFloat(params.minWidth))) {
            this._minWidth = parseFloat(params.minWidth);
        }
    }

    getParams() {
        return {
            delVal: this._delVal,
            minWidth: this._minWidth
        };
    }

    serialize() {
        return this._wasRun ? {
                algoType: "BarExtractionAlgo",
                version: 2,
                delVal: this._delVal,
                minWidth: this._minWidth
            } :
            null;
    }

    deserialize(obj) {
        // projects before version 2 saved a grouping distance (default 10 px)
        // that would merge neighboring bars here: keep the defaults
        if (obj.version >= 2) {
            this.setParams(obj);
        }
        this._wasRun = true;
    }

    // where the value 0 lies on the value axis (v, in pixels), or null (log)
    static baselineOf(axes, vertical, width, height) {
        if (axes.isLog && axes.isLog()) {
            return null;
        }
        const at = (v) => (vertical ? axes.pixelToData(width / 2, v) : axes.pixelToData(v, height / 2))[0];
        const a = at(0),
            b = at(1000);
        if (!isFinite(a) || !isFinite(b) || a === b) {
            return null;
        }
        return -a * 1000 / (b - a);
    }

    // the category names typed for bar axes (axes metadata), or []
    static categoriesOf(axes) {
        const meta = axes.getMetadata ? axes.getMetadata() : {};
        return Array.isArray(meta.categories) ? meta.categories : [];
    }

    // Bars (from wpd.barFinder) as points at their ends. Labels: the
    // category names of the axes by slot (bar.slot, else the order), else
    // Bar0, Bar1... Bars that float off the baseline (stack layers, floating
    // bars) add base and segment (= value - base) columns.
    static writeBars(dataSeries, axes, bars, vertical, baseline) {
        dataSeries.clearAll();
        const categories = wpd.BarExtractionAlgo.categoriesOf(axes);
        const prefix = axes.dataPointsLabelPrefix || 'Bar';
        const value = (v, b) => (vertical ? axes.pixelToData(b.center, v) : axes.pixelToData(v, b.center))[0];
        const floating = baseline != null && bars.some(b => b.base != null || Math.abs(b.near - baseline) > 4.5);
        const keys = [];
        if (axes.dataPointsHaveLabels) {
            keys.push('label');
        }
        if (floating) {
            keys.push('base', 'segment');
        }
        if (keys.length) {
            dataSeries.setMetadataKeys(keys);
        }
        bars.forEach((bar, k) => {
            const slot = bar.slot != null ? bar.slot : k;
            const meta = {};
            if (axes.dataPointsHaveLabels) {
                meta.label = slot < categories.length ? categories[slot] : prefix + slot;
            }
            if (floating) {
                const top = value(bar.far, bar),
                    base = Math.abs(bar.near - baseline) > 4.5 ? value(bar.near, bar) : 0;
                meta.base = base;
                meta.segment = top - base;
            }
            const x = vertical ? bar.center : bar.far,
                y = vertical ? bar.far : bar.center;
            if (keys.length) {
                dataSeries.addPixel(x, y, meta);
            } else {
                dataSeries.addPixel(x, y);
            }
        });
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        dataSeries.clearAll();
        const orientation = axes.getOrientation();
        const vertical = orientation.axes === 'Y';
        const width = autoDetector.imageWidth,
            height = autoDetector.imageHeight;
        // without a baseline, the base is where the values are low
        const lowAtLargeV = vertical ? orientation.direction === 'increasing' : orientation.direction === 'decreasing';
        const found = wpd.barFinder.find({
            mask: autoDetector.binaryData,
            width: width,
            height: height,
            vertical: vertical,
            baseline: wpd.BarExtractionAlgo.baselineOf(axes, vertical, width, height),
            baseSide: lowAtLargeV ? 1 : -1,
            imageData: imageData && imageData.data && imageData.width === width ? imageData : null,
            tolerance: this._delVal,
            minWidth: this._minWidth
        });
        this.lastResult = found;

        wpd.BarExtractionAlgo.writeBars(dataSeries, axes, found.bars, vertical, found.baseline);
    }
};

wpd.extractionAlgorithms.register({
    key: 'barExtraction',
    type: 'BarExtractionAlgo',
    label: 'bar-extraction',
    cls: () => wpd.BarExtractionAlgo,
    order: 20,
    applies: (axes) => axes instanceof wpd.BarAxes,
    check: null
});

wpd.extractionAlgorithms.register({
    key: 'histogram',
    type: 'BarExtractionAlgo',
    label: 'histogram',
    cls: () => wpd.BarExtractionAlgo,
    order: 90,
    applies: (axes) => axes instanceof wpd.XYAxes,
    check: null
});
