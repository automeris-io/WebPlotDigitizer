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

wpd.AveragingWindowAlgo = class extends wpd.ExtractionAlgo {
    static get algoType() {
        return 'AveragingWindowAlgo';
    }

    static get params() {
        return [{
            key: 'xStep',
            label: 'ΔX',
            unit: 'Px',
            value: 10
        }, {
            key: 'yStep',
            label: 'ΔY',
            unit: 'Px',
            value: 10
        }];
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        let algoCore = new wpd.AveragingWindowCore(
            autoDetector.binaryData, autoDetector.imageHeight, autoDetector.imageWidth, this._xStep,
            this._yStep, dataSeries);
        algoCore.run();
    }
};

wpd.extractionAlgorithms.register({
    key: 'averagingWindow',
    type: 'AveragingWindowAlgo',
    label: 'averaging-window',
    cls: () => wpd.AveragingWindowAlgo,
    order: 10,
    applies: (axes) => !(axes instanceof wpd.BarAxes),
    check: 'line'
});
