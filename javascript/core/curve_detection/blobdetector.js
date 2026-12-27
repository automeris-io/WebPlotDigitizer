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

wpd.BlobDetectorAlgo = class extends wpd.ExtractionAlgo {
    static get algoType() {
        return 'BlobDetectorAlgo';
    }

    static get params() {
        // diameters in the map's units on map axes
        const unit = (axes) => axes != null && axes instanceof wpd.MapAxes ? 'Units' : 'Px';
        return [{
            key: 'minDia',
            label: 'Min Diameter',
            unit: unit,
            value: 0
        }, {
            key: 'maxDia',
            label: 'Max Diameter',
            unit: unit,
            value: 5000
        }];
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        const dw = autoDetector.imageWidth;
        const dh = autoDetector.imageHeight;

        if (dw <= 0 || dh <= 0 || autoDetector.binaryData == null ||
            autoDetector.binaryData.size === 0) {
            return;
        }

        dataSeries.clearAll();
        dataSeries.setMetadataKeys(["area", "moment"]);

        const bytes = autoDetector.binaryData instanceof wpd.Mask &&
            autoDetector.binaryData.data.length === dw * dh ?
            autoDetector.binaryData.data : null;
        const has = bytes ? (idx) => bytes[idx] === 1 : (idx) => autoDetector.binaryData.has(idx);

        const total = dw * dh;
        const pixelVisited = new Uint8Array(total);
        const queue = new Int32Array(Math.min(total, autoDetector.binaryData.size + 1));

        for (let xi = 0; xi < dw; xi++) {
            for (let yi = 0; yi < dh; yi++) {
                const startIdx = yi * dw + xi;
                if (!pixelVisited[startIdx] && has(startIdx)) {
                    pixelVisited[startIdx] = 1;
                    let head = 0;
                    let tail = 0;
                    queue[tail++] = startIdx;

                    // accumulate shifted sums relative to (xi, yi) for numerical stability
                    let sx = 0;
                    let sy = 0;
                    let sxx = 0;
                    let syy = 0;
                    let count = 1;

                    while (head < tail) {
                        const cur = queue[head++];
                        const bxi = cur % dw;
                        const byi = (cur - bxi) / dw;

                        for (let nxi = bxi - 1; nxi <= bxi + 1; nxi++) {
                            if (nxi < 0 || nxi >= dw) {
                                continue;
                            }
                            for (let nyi = byi - 1; nyi <= byi + 1; nyi++) {
                                if (nyi < 0 || nyi >= dh) {
                                    continue;
                                }
                                const nIdx = nyi * dw + nxi;
                                if (!pixelVisited[nIdx] && has(nIdx)) {
                                    pixelVisited[nIdx] = 1;
                                    queue[tail++] = nIdx;
                                    const dx = nxi - xi;
                                    const dy = nyi - yi;
                                    sx += dx;
                                    sy += dy;
                                    sxx += dx * dx;
                                    syy += dy * dy;
                                    count++;
                                }
                            }
                        }
                    }

                    const centroidX = xi + sx / count;
                    const centroidY = yi + sy / count;
                    const moment = Math.max(0, (sxx - sx * sx / count) + (syy - sy * sy / count));
                    let area = count;
                    if (axes instanceof wpd.MapAxes) {
                        area = axes.pixelToDataArea(area);
                    }

                    const dia = 2.0 * Math.sqrt(area / Math.PI);
                    if (dia <= this._maxDia && dia >= this._minDia) {
                        // add 0.5 pixel offset to shift to the center of the pixels.
                        dataSeries.addPixel(centroidX + 0.5, centroidY + 0.5, {
                            "area": area,
                            "moment": moment
                        });
                    }
                }
            }
        }
    }
}

wpd.extractionAlgorithms.register({
    key: 'blobDetector',
    type: 'BlobDetectorAlgo',
    label: 'blob-detector',
    cls: () => wpd.BlobDetectorAlgo,
    order: 70,
    applies: (axes) => !(axes instanceof wpd.BarAxes),
    check: 'markers'
});
