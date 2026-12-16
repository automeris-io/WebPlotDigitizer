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

// The binary image as a Uint8Array (1 = set) from a Set of indices, a
// Uint8Array, or a wpd.Mask (or its structured clone, {data: Uint8Array}).
function maskBytes(binaryData, imageWidth, imageHeight) {
    if (binaryData instanceof Uint8Array) {
        return binaryData;
    }
    if (binaryData != null && binaryData.data instanceof Uint8Array) {
        return binaryData.data;
    }
    const out = new Uint8Array(imageWidth * imageHeight);
    if (binaryData != null) {
        for (const i of binaryData) {
            if (i >= 0 && i < out.length) {
                out[i] = 1;
            }
        }
    }
    return out;
}

// Summed-area table: S[y * (W + 1) + x] = set pixels in [0, x) x [0, y).
function summedArea(M, W, H) {
    const S = new Int32Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) {
        let row = 0;
        for (let x = 0; x < W; x++) {
            row += M[y * W + x];
            S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row;
        }
    }
    return S;
}

// Keep the best match in each w x h neighbourhood: for each match not yet
// covered (in scan order), the highest score among the matches within
// (w/2, h/2) of it, the first one on ties; the same result as comparing
// every pair, with a grid of cells to find the neighbours.
function filterMatches(matches, w, h, imageWidth) {
    const cw = w / 2,
        ch = h / 2;
    const cells = new Map();
    const cellOf = (x, y) => Math.floor(x / cw) + ',' + Math.floor(y / ch);
    matches.forEach((m, k) => {
        const key = cellOf(m[0], m[1]);
        let list = cells.get(key);
        if (!list) {
            list = [];
            cells.set(key, list);
        }
        list.push(k);
    });
    const covered = new Uint8Array(matches.length);
    const filtered = [];
    const seen = new Set();
    for (let k = 0; k < matches.length; k++) {
        if (covered[k]) {
            continue;
        }
        const m = matches[k];
        covered[k] = 1;
        const cx = Math.floor(m[0] / cw),
            cy = Math.floor(m[1] / ch);
        const near = [];
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const list = cells.get((cx + dx) + ',' + (cy + dy));
                if (list) {
                    near.push(...list);
                }
            }
        }
        near.sort((a, b) => a - b);
        let best = m[2],
            xf = m[0],
            yf = m[1];
        for (const j of near) {
            const t = matches[j];
            if (Math.abs(m[0] - t[0]) < w / 2 && Math.abs(m[1] - t[1]) < h / 2) {
                if (t[2] > best) {
                    best = t[2];
                    xf = t[0];
                    yf = t[1];
                }
                covered[j] = 1;
            }
        }
        const i = yf * imageWidth + xf;
        if (!seen.has(i)) {
            seen.add(i);
            filtered.push([xf, yf, best]);
        }
    }
    return filtered;
}

function matchTemplate(templ, matchThreshold, binaryData, imageWidth, imageHeight) {
    /*
        Normalized cross-correlation (TM_CCORR_NORMED in OpenCV) on binary
        masks: R = t1/sqrt(t2*t3), 1 for a perfect match
            t1 = sum(T_ij*I_ij)  (integer: template pixels set in the image)
            t2 = sum(T_ij^2)     (template pixel count)
            t3 = sum(I_ij^2)     (image pixels in the window, from a
                                  summed-area table in O(1))
        Every window is scored (no subsampling); windows with fewer than
        half the template's pixel count are skipped.
    */
    const templData = templ.data;
    if (templData == null) {
        return null;
    }
    const w = templ.boundingBox.xmax - templ.boundingBox.xmin;
    const h = templ.boundingBox.ymax - templ.boundingBox.ymin;
    if (w <= 0 || h <= 0) {
        return null;
    }
    const W = imageWidth,
        H = imageHeight;
    const M = maskBytes(binaryData, W, H);
    const S = summedArea(M, W, H);
    // template pixels as offsets
    const tx = [],
        ty = [];
    for (const bi of templData) {
        if (bi >= 0 && bi < w * h) {
            tx.push(bi % w);
            ty.push(Math.floor(bi / w));
        }
    }
    const tCount = tx.length;
    if (tCount === 0) {
        return [];
    }
    const W1 = W + 1;
    const matches = [];
    for (let x = 0; x < W; x++) {
        const x1 = Math.min(W, x + w);
        for (let y = 0; y < H; y++) {
            const y1 = Math.min(H, y + h);
            const count = S[y1 * W1 + x1] - S[y * W1 + x1] - S[y1 * W1 + x] + S[y * W1 + x];
            if (count === 0 || count < tCount / 2) {
                continue;
            }
            let t1 = 0;
            for (let k = 0; k < tCount; k++) {
                const px = x + tx[k],
                    py = y + ty[k];
                if (px < W && py < H) {
                    t1 += M[py * W + px];
                }
            }
            const score = t1 / Math.sqrt(tCount * count);
            if (score > matchThreshold) {
                matches.push([x + w / 2, y + h / 2, score]);
            }
        }
    }
    return filterMatches(matches, w, h, W);
}

// Sub-pixel positions for matches of matchTemplate: a parabola through the
// scores one pixel to each side, in x and in y (shifts of at most half a
// pixel). Returns new [x, y, score] entries.
function refineMatches(templ, matches, binaryData, imageWidth, imageHeight) {
    const w = templ.boundingBox.xmax - templ.boundingBox.xmin;
    const h = templ.boundingBox.ymax - templ.boundingBox.ymin;
    const W = imageWidth,
        H = imageHeight;
    const M = maskBytes(binaryData, W, H);
    const tx = [],
        ty = [];
    for (const bi of templ.data) {
        if (bi >= 0 && bi < w * h) {
            tx.push(bi % w);
            ty.push(Math.floor(bi / w));
        }
    }
    const n = tx.length;
    // the score of the window with its top left corner at (x, y)
    const score = (x, y) => {
        let t1 = 0,
            count = 0;
        for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy++) {
            for (let xx = Math.max(0, x); xx < Math.min(W, x + w); xx++) {
                count += M[yy * W + xx];
            }
        }
        if (count === 0) {
            return 0;
        }
        for (let k = 0; k < n; k++) {
            const px = x + tx[k],
                py = y + ty[k];
            if (px >= 0 && py >= 0 && px < W && py < H) {
                t1 += M[py * W + px];
            }
        }
        return t1 / Math.sqrt(n * count);
    };
    const vertex = (a, b, c) => {
        const d = a - 2 * b + c;
        return d < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * d))) : 0;
    };
    return matches.map(([cx, cy, sc]) => {
        const x = Math.round(cx - w / 2),
            y = Math.round(cy - h / 2);
        const s0 = score(x, y);
        return [cx + vertex(score(x - 1, y), s0, score(x + 1, y)), cy + vertex(score(x, y - 1), s0, score(x, y + 1)), sc];
    });
}

// as a worker: match on request (the page and the unit tests load this file
// as a plain script for matchTemplate)
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
    onmessage = function(m) {
        const data = m.data;
        const matches = matchTemplate(data.templ, data.matchThreshold, data.binaryData, data.imageWidth,
            data.imageHeight);
        postMessage(matches == null ? null : refineMatches(data.templ, matches, data.binaryData, data.imageWidth,
            data.imageHeight));
    };
}
