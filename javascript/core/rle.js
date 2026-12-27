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

// Run-length encoder/decoder (Mainly used for masks)
wpd.rle = {};

// wpd.rle.encode - Encode a sorted array of integers
wpd.rle.encode = function(sortedArray) {
    // return an array as [[pos, count], [pos, count], ... ]
    const ret = [];
    let prevVal = null;
    let item = [0, 0];
    for (const val of sortedArray) {
        if (prevVal == null) { // first item
            item = [val, 1];
        } else if (val == prevVal + 1) { // continued item
            item[1]++;
        } else { // item ended
            ret.push(item);
            item = [val, 1];
        }
        prevVal = val;
    }
    // add last item
    if (item[1] != 0) {
        ret.push(item);
    }

    return ret;
};

// wpd.rle.decode - Decode RLE array with data as [[pos, count], [pos, count], ... ] etc.
wpd.rle.decode = function(rleArray) {
    const ret = [];
    for (const item of rleArray) {
        const val = item[0];
        const count = item[1];
        for (let i = 0; i < count; ++i) {
            ret.push(val + i);
        }
    }
    return ret;
};

// wpd.rle.encodeMask - the runs of a wpd.Mask (or any pixel set: sorted
// first), as encode gives them for its sorted pixel indices
wpd.rle.encodeMask = function(mask) {
    if (mask == null) {
        return [];
    }
    if (mask.data == null || !(mask.data instanceof Uint8Array)) {
        return wpd.rle.encode(Array.from(mask).sort((a, b) => a - b));
    }
    const d = mask.data;
    const ret = [];
    let i = 0;
    while (i < d.length) {
        if (d[i]) {
            const start = i;
            while (i < d.length && d[i]) {
                i++;
            }
            ret.push([start, i - start]);
        } else {
            i++;
        }
    }
    return ret;
};

// wpd.rle.decodeMask - runs → a wpd.Mask of width × height (runs outside
// it left out)
wpd.rle.decodeMask = function(rleArray, width, height) {
    const data = new Uint8Array(width * height);
    for (const item of rleArray) {
        const a = Math.max(0, item[0]),
            b = Math.min(data.length, item[0] + item[1]);
        if (b > a) {
            data.fill(1, a, b);
        }
    }
    return new wpd.Mask(width, height, data);
};
