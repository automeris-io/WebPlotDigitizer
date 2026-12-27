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

wpd.AveragingWindowCore = class {

    constructor(binaryData, imageHeight, imageWidth, dx, dy, dataSeries) {
        this._binaryData = binaryData;
        this._imageHeight = imageHeight;
        this._imageWidth = imageWidth;
        this._dx = dx;
        this._dy = dy;
        this._dataSeries = dataSeries;
    }

    run() {
        const dw = this._imageWidth;
        const dh = this._imageHeight;
        const xStep = isFinite(this._dx) && this._dx > 0 ? this._dx : 1;
        const yStep = isFinite(this._dy) && this._dy > 0 ? this._dy : 1;

        this._dataSeries.clearAll();
        if (!(dw > 0 && dh > 0) || this._binaryData == null || this._binaryData.size === 0) {
            return;
        }

        const bytes = this._binaryData instanceof wpd.Mask && this._binaryData.data.length === dw * dh ?
            this._binaryData.data : null;
        const has = bytes ? (idx) => bytes[idx] === 1 : (idx) => this._binaryData.has(idx);

        const xs = [];
        const ys = [];
        const colStart = new Int32Array(dw);
        const colEnd = new Int32Array(dw);
        const blobAvg = [];

        for (let coli = 0; coli < dw; coli++) {
            colStart[coli] = xs.length;
            let blobs = -1;
            let firstbloby = -2.0 * yStep;
            let bi = 0;

            // Scan vertically for blobs:
            for (let rowi = 0; rowi < dh; rowi++) {
                if (has(rowi * dw + coli)) {
                    if (rowi > firstbloby + yStep) {
                        blobs = blobs + 1;
                        bi = 1;
                        blobAvg[blobs] = rowi;
                        firstbloby = rowi;
                    } else {
                        bi = bi + 1;
                        blobAvg[blobs] = (blobAvg[blobs] * (bi - 1.0) + rowi) / bi;
                    }
                }
            }

            if (blobs >= 0) {
                const xi = coli + 0.5;
                for (let blbi = 0; blbi <= blobs; blbi++) {
                    xs.push(xi);
                    // add 0.5 to shift to the middle of the pixels instead of the starting edge
                    ys.push(blobAvg[blbi] + 0.5);
                }
            }
            colEnd[coli] = xs.length;
        }

        const xPointsPicked = xs.length;
        if (xPointsPicked === 0) {
            return;
        }

        const alive = new Uint8Array(xPointsPicked).fill(1);
        const lowerBound = (lo, hi, target) => {
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (ys[mid] < target) {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            return lo;
        };

        for (let pi = 0; pi < xPointsPicked; pi++) {
            if (!alive[pi]) {
                continue;
            }
            const oldX = xs[pi];
            const oldY = ys[pi];
            let avgX = oldX;
            let avgY = oldY;
            let matches = 1;
            alive[pi] = 0;

            const c0 = Math.floor(oldX);
            const cMax = Math.min(dw - 1, Math.floor(oldX + xStep - 0.5));
            const yLo = oldY - yStep;
            const yHi = oldY + yStep;

            for (let c = c0; c <= cMax; c++) {
                const end = colEnd[c];
                if (colStart[c] >= end) {
                    continue;
                }
                let k = lowerBound(colStart[c], end, yLo);
                if (c === c0 && k <= pi) {
                    k = pi + 1;
                }
                while (k < end && ys[k] <= yHi) {
                    if (alive[k]) {
                        avgX = (avgX * matches + xs[k]) / (matches + 1.0);
                        avgY = (avgY * matches + ys[k]) / (matches + 1.0);
                        matches = matches + 1;
                        alive[k] = 0;
                    }
                    k++;
                }
            }

            this._dataSeries.addPixel(avgX, avgY);
        }
        return this._dataSeries;
    }
};
