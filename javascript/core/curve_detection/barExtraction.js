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

        if (axes.dataPointsHaveLabels) {
            const mkeys = dataSeries.getMetadataKeys();
            if (mkeys == null || mkeys[0] !== 'label') {
                dataSeries.setMetadataKeys(['label']);
            }
        }
        const prefix = axes.dataPointsLabelPrefix || 'Bar';
        found.bars.forEach((bar, k) => {
            const x = vertical ? bar.center : bar.far,
                y = vertical ? bar.far : bar.center;
            if (axes.dataPointsHaveLabels) {
                dataSeries.addPixel(x, y, {
                    "label": prefix + k
                });
            } else {
                dataSeries.addPixel(x, y);
            }
        });
    }
};
