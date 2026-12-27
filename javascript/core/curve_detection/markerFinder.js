/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This file is part of WebPlotDigitizer.

    WebPlotDigitizer is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    WebPlotDigitizer is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with WebPlotDigitizer.  If not, see <http://www.gnu.org/licenses/>.
*/

var wpd = wpd || {};

// Marker finder (DOM-free): markers of one color, with no shape or size to
// give. The marker's look is learned from the chart itself: the commonest
// compact piece size is the marker, and the isolated markers of that size,
// averaged, make the template. Isolated pieces like the template are
// markers; larger pieces (overlapping markers, markers on a line of their
// color) are explained away one template at a time, where the template
// covers unexplained ink and little background.
wpd.markerFinder = (function() {
    const median = (v) => wpd.stats.median(v, {
        upper: true,
        empty: 0
    });

    // opts: size (marker width in px, else estimated), minLikeness (0.6).
    // Returns {markers: [{x, y, likeness}] (pixel centers, sub-pixel),
    // size (the marker width used), template: {r, w} or null}.
    function find(mask, W, H, opts) {
        opts = opts || {};
        const minLikeness = opts.minLikeness != null ? opts.minLikeness : 0.6;
        const ink = new Uint8Array(W * H);
        mask.forEach((i) => {
            ink[i] = 1;
        });
        const cc = wpd.vision.connectedComponents(mask, {
            width: W,
            height: H
        });
        const labels = cc.labels;
        const comps = cc.components.map((c) => {
            const w = c.bbox.x1 - c.bbox.x0 + 1,
                h = c.bbox.y1 - c.bbox.y0 + 1;
            return Object.assign(c, {
                w: w,
                h: h,
                extent: Math.max(w, h),
                compact: Math.max(w, h) <= 2 * Math.min(w, h) && c.area >= 3 && c.area >= 0.25 * w * h
            });
        });

        // the marker's area: the most common compact size (count × √area)
        let area = 0;
        if (opts.size > 0) {
            // a filled marker of that width (a disc's area, the template
            // then takes the real shape)
            const near = comps.filter(c => c.compact && Math.abs(c.extent - opts.size) <= Math.max(1.5, 0.25 * opts.size));
            area = near.length ? median(near.map(c => c.area)) : Math.PI * opts.size * opts.size / 4;
        } else {
            const compactAreas = comps.filter(c => c.compact).map(c => c.area).sort((a, b) => a - b);
            const countNear = (a) => {
                const tol = 0.25 * a;
                let lo = 0,
                    hi = compactAreas.length;
                while (lo < hi) {
                    const mid = (lo + hi) >> 1;
                    if (compactAreas[mid] < a - tol) {
                        lo = mid + 1;
                    } else {
                        hi = mid;
                    }
                }
                let lo2 = lo,
                    hi2 = compactAreas.length;
                while (lo2 < hi2) {
                    const mid = (lo2 + hi2) >> 1;
                    if (compactAreas[mid] <= a + tol) {
                        lo2 = mid + 1;
                    } else {
                        hi2 = mid;
                    }
                }
                return lo2 - lo;
            };
            let best = 0;
            for (const c of comps) {
                if (!c.compact) {
                    continue;
                }
                const n = countNear(c.area);
                const score = n * Math.sqrt(c.area);
                if (n >= 2 && (score > best || (score === best && c.area > area))) {
                    best = score;
                    area = c.area;
                }
            }
            // pairs of overlapping markers are about twice a marker: a group
            // at about half the area, at least half as common, is the marker
            if (area > 0) {
                const n = countNear(area);
                let half = 0,
                    halfN = 0;
                for (const c of comps) {
                    if (c.compact && c.area >= 0.4 * area && c.area <= 0.7 * area) {
                        const m = countNear(c.area);
                        if (m > halfN) {
                            halfN = m;
                            half = c.area;
                        }
                    }
                }
                if (halfN >= Math.max(2, 0.5 * n)) {
                    area = half;
                }
            }
        }
        let singles = area > 0 ? comps.filter(c => c.compact && Math.abs(c.area - area) <= 0.25 * area) : [];
        let medExtent = median(singles.map(c => c.extent));
        singles = singles.filter(c => c.extent <= 1.5 * medExtent);
        // no marker stands alone (all on a line of their color): the size
        // and shape measured on the thick spots of the line (strokeClass)
        let drawn = null;
        if (singles.length === 0) {
            let size = opts.size > 0 ? opts.size : 0,
                shape = 'circle';
            const cls = wpd.strokeClass.classify(mask, W, H);
            if (!(size > 0) && cls.markerSize > 0) {
                size = cls.markerSize;
            }
            if (cls.markerShape === 'square') {
                shape = 'square';
            }
            if (!(size > 2)) {
                return {
                    markers: [],
                    size: 0,
                    template: null
                };
            }
            drawn = {
                size: size,
                shape: shape
            };
            area = shape === 'square' ? size * size : Math.PI * size * size / 4;
            medExtent = size;
        }

        // the template: the singles averaged around their centers
        const center = (c) => {
            let sx = 0,
                sy = 0,
                n = 0;
            for (let y = c.bbox.y0; y <= c.bbox.y1; y++) {
                for (let x = c.bbox.x0; x <= c.bbox.x1; x++) {
                    if (labels[y * W + x] === c.label) {
                        sx += x + 0.5;
                        sy += y + 0.5;
                        n++;
                    }
                }
            }
            return [sx / n, sy / n];
        };
        let maxSingleExtent = 0;
        for (const c of singles) {
            if (c.extent > maxSingleExtent) {
                maxSingleExtent = c.extent;
            }
        }
        const r = Math.ceil((drawn ? drawn.size : maxSingleExtent) / 2) + 1;
        const tw = 2 * r + 1;
        const T = new Float32Array(tw * tw);
        if (drawn) {
            // a filled disc or square of that width, edges by area (4×4
            // samples per cell)
            const h = drawn.size / 2;
            for (let ty = 0; ty < tw; ty++) {
                for (let tx = 0; tx < tw; tx++) {
                    let n = 0;
                    for (let sy = 0; sy < 4; sy++) {
                        for (let sx = 0; sx < 4; sx++) {
                            const x = tx - r - 0.5 + (sx + 0.5) / 4,
                                y = ty - r - 0.5 + (sy + 0.5) / 4;
                            n += (drawn.shape === 'square' ? Math.max(Math.abs(x), Math.abs(y)) <= h : x * x + y * y <= h * h) ? 1 : 0;
                        }
                    }
                    T[ty * tw + tx] = n / 16;
                }
            }
        }
        for (const c of singles) {
            const [cx, cy] = center(c);
            c.center = [cx, cy];
            for (let y = c.bbox.y0; y <= c.bbox.y1; y++) {
                for (let x = c.bbox.x0; x <= c.bbox.x1; x++) {
                    if (labels[y * W + x] === c.label) {
                        const tx = Math.round(x + 0.5 - cx) + r,
                            ty = Math.round(y + 0.5 - cy) + r;
                        if (tx >= 0 && ty >= 0 && tx < tw && ty < tw) {
                            T[ty * tw + tx] += 1 / singles.length;
                        }
                    }
                }
            }
        }
        let energy = 0,
            tt = 0;
        for (const v of T) {
            energy += v;
            tt += v * v;
        }
        // template cells that count: the marker's own pixels
        const cells = [];
        for (let ty = 0; ty < tw; ty++) {
            for (let tx = 0; tx < tw; tx++) {
                if (T[ty * tw + tx] > 0.05) {
                    cells.push([tx - r, ty - r, T[ty * tw + tx]]);
                }
            }
        }
        // the cells as flat arrays (the loops below run over them often)
        const nc = cells.length,
            CX = new Int32Array(nc),
            CY = new Int32Array(nc),
            CT = new Float64Array(nc);
        cells.forEach(([dx, dy, t], k) => {
            CX[k] = dx;
            CY[k] = dy;
            CT[k] = t;
        });
        const size = 2 * Math.sqrt(area / Math.PI);
        // the template's own center (a marker centered between pixels
        // makes a template half a pixel off its middle cell)
        let tcx = 0,
            tcy = 0;
        for (const [dx, dy, t] of cells) {
            tcx += dx * t;
            tcy += dy * t;
        }
        const csum = cells.reduce((a, c) => a + c[2], 0) || 1;
        tcx /= csum;
        tcy /= csum;

        const markers = [];
        // (explainAway: the pixels of a piece already under a placed template)
        let explained = null;
        let posToQ = null;
        // likeness of the ink around (cx, cy) to the template (cosine)
        const likeness = (cx, cy, only) => {
            let tp = 0,
                pp = 0;
            const x0 = Math.round(cx - 0.5),
                y0 = Math.round(cy - 0.5);
            for (let dy = -r; dy <= r; dy++) {
                for (let dx = -r; dx <= r; dx++) {
                    const x = x0 + dx,
                        y = y0 + dy;
                    const p = x >= 0 && y >= 0 && x < W && y < H && (only == null ? ink[y * W + x] : labels[y * W + x] === only) ? 1 : 0;
                    tp += p * T[(dy + r) * tw + dx + r];
                    pp += p;
                }
            }
            return pp > 0 ? tp / Math.sqrt(tt * pp) : 0;
        };

        for (const c of comps) {
            if (c.area < 0.5 * area) {
                continue;
            }
            const single = c.compact && Math.abs(c.area - area) <= 0.25 * area && c.extent <= 1.5 * medExtent;
            if (single) {
                const [cx, cy] = c.center || center(c);
                // the best within a pixel (thin outlines: a pixel off
                // halves the overlap)
                let like = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        like = Math.max(like, likeness(cx + dx, cy + dy, c.label));
                    }
                }
                if (like >= minLikeness) {
                    markers.push({
                        x: cx,
                        y: cy,
                        likeness: +like.toFixed(3)
                    });
                }
                continue;
            }
            if (c.area <= 1.25 * area) {
                continue;
            }
            explainAway(c);
        }

        // a larger piece: templates placed where they cover unexplained ink
        // of the piece and little background, best first
        function explainAway(c) {
            // giant filled/background blobs are not overlapping markers
            if (c.area > Math.min(250000, 0.35 * W * H)) {
                return;
            }
            const placed = [];
            const L = c.label;
            if (explained == null) {
                explained = new Uint8Array(W * H);
            }
            if (posToQ == null) {
                posToQ = new Int32Array(W * H).fill(-1);
            }
            // the piece's pixels: those labeled L (all in its box)
            const inPiece = (j) => labels[j] === L;
            const centers = [];
            for (let y = c.bbox.y0; y <= c.bbox.y1; y++) {
                for (let x = c.bbox.x0; x <= c.bbox.x1; x++) {
                    if (labels[y * W + x] === L) {
                        posToQ[y * W + x] = centers.length;
                        centers.push(y * W + x);
                    }
                }
            }
            const score = (i) => {
                const x0 = i % W,
                    y0 = (i - x0) / W;
                let s = 0;
                for (let k = 0; k < nc; k++) {
                    const x = x0 + CX[k],
                        y = y0 + CY[k],
                        t = CT[k];
                    if (x < 0 || y < 0 || x >= W || y >= H) {
                        s -= t;
                        continue;
                    }
                    const j = y * W + x;
                    if (labels[j] === L && !explained[j]) {
                        s += t;
                    } else if (!ink[j]) {
                        s -= t;
                    }
                }
                return s;
            };
            // scores of the centers not yet taken, in the pixels' order
            // (the first best wins)
            const nC = centers.length,
                scores = new Float64Array(nC),
                alive = new Uint8Array(nC).fill(1);
            for (let q = 0; q < nC; q++) {
                scores[q] = score(centers[q]);
            }
            for (let guard = 0; guard < 10000; guard++) {
                let bi = -1,
                    bq = -1,
                    bs = -Infinity;
                for (let q = 0; q < nC; q++) {
                    if (alive[q] && scores[q] > bs) {
                        bs = scores[q];
                        bi = centers[q];
                        bq = q;
                    }
                }
                if (bi < 0 || bs < 0.5 * energy) {
                    break;
                }
                const bx = bi % W,
                    by = (bi - bx) / W;
                // sub-pixel: a parabola through the scores either side
                const sAt = (x, y) => x >= 0 && y >= 0 && x < W && y < H ? score(y * W + x) : -Infinity;
                const peak = (a, b, m) => {
                    const den = a - 2 * m + b;
                    return isFinite(a) && isFinite(b) && den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - b) / den)) : 0;
                };
                const ox = peak(sAt(bx - 1, by), sAt(bx + 1, by), bs),
                    oy = peak(sAt(bx, by - 1), sAt(bx, by + 1), bs);
                const m = {
                    x: bx + 0.5 + ox + tcx,
                    y: by + 0.5 + oy + tcy,
                    likeness: +Math.min(1, bs / energy).toFixed(3)
                };
                markers.push(m);
                placed.push(m);
                // the ink under the template is explained
                for (let k = 0; k < nc; k++) {
                    if (CT[k] >= 0.25) {
                        const j = (by + CY[k]) * W + bx + CX[k];
                        if (inPiece(j)) {
                            explained[j] = 1;
                        }
                    }
                }
                // scores change only near the placed template
                const uy0 = Math.max(c.bbox.y0, by - 2 * r),
                    uy1 = Math.min(c.bbox.y1, by + 2 * r),
                    ux0 = Math.max(c.bbox.x0, bx - 2 * r),
                    ux1 = Math.min(c.bbox.x1, bx + 2 * r);
                for (let y = uy0; y <= uy1; y++) {
                    const row = y * W;
                    for (let x = ux0; x <= ux1; x++) {
                        const q = posToQ[row + x];
                        if (q >= 0 && alive[q]) {
                            scores[q] = score(row + x);
                        }
                    }
                }
                alive[bq] = 0;
            }
            for (let q = 0; q < nC; q++) {
                posToQ[centers[q]] = -1;
            }
            // each center again with the others in place: the ink they
            // explain left out (twice, nearest neighbors first)
            for (let round = 0; round < 2 && placed.length > 1; round++) {
                for (const m of placed) {
                    const others = placed.filter(o => o !== m && Math.abs(o.x - m.x) <= 2 * r + 1 && Math.abs(o.y - m.y) <= 2 * r + 1);
                    if (!others.length) {
                        continue;
                    }
                    const taken = new Set();
                    for (const o of others) {
                        const ox = Math.floor(o.x - tcx),
                            oy = Math.floor(o.y - tcy);
                        for (let k = 0; k < nc; k++) {
                            if (CT[k] >= 0.25) {
                                taken.add((oy + CY[k]) * W + ox + CX[k]);
                            }
                        }
                    }
                    const sc = (x0, y0) => {
                        let v = 0;
                        for (let k = 0; k < nc; k++) {
                            const x = x0 + CX[k],
                                y = y0 + CY[k],
                                t = CT[k];
                            if (x < 0 || y < 0 || x >= W || y >= H) {
                                v -= t;
                                continue;
                            }
                            const j = y * W + x;
                            if (!ink[j]) {
                                v -= t;
                            } else if (!taken.has(j)) {
                                v += t;
                            }
                        }
                        return v;
                    };
                    const mx = Math.floor(m.x - tcx),
                        my = Math.floor(m.y - tcy);
                    let bx = mx,
                        by = my,
                        bv = sc(bx, by);
                    for (let dy = -2; dy <= 2; dy++) {
                        for (let dx = -2; dx <= 2; dx++) {
                            const v = sc(mx + dx, my + dy);
                            if (v > bv) {
                                bv = v;
                                bx = mx + dx;
                                by = my + dy;
                            }
                        }
                    }
                    const peak = (a, b) => {
                        const den = a - 2 * bv + b;
                        return den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - b) / den)) : 0;
                    };
                    m.x = bx + 0.5 + tcx + peak(sc(bx - 1, by), sc(bx + 1, by));
                    m.y = by + 0.5 + tcy + peak(sc(bx, by - 1), sc(bx, by + 1));
                }
            }
        }

        // a drawn template from a measured size: the marker's size is the
        // largest the ink fills (≥ 85%) at the markers found (the measure
        // on the line's thick spots runs small; the positions are as good)
        let foundSize = size;
        if (drawn && markers.length) {
            const filled = (sz) => {
                const h = sz / 2;
                let on = 0,
                    n = 0;
                for (const m of markers) {
                    for (let y = Math.floor(m.y - h); y <= Math.ceil(m.y + h); y++) {
                        for (let x = Math.floor(m.x - h); x <= Math.ceil(m.x + h); x++) {
                            const dx = x + 0.5 - m.x,
                                dy = y + 0.5 - m.y;
                            const inside = drawn.shape === 'square' ? Math.max(Math.abs(dx), Math.abs(dy)) <= h : dx * dx + dy * dy <= h * h;
                            if (inside && x >= 0 && y >= 0 && x < W && y < H) {
                                n++;
                                on += ink[y * W + x];
                            }
                        }
                    }
                }
                return n ? on / n : 0;
            };
            let best = drawn.size;
            for (let sz = drawn.size + 0.5; sz <= 2 * drawn.size; sz += 0.5) {
                if (filled(sz) < 0.85) {
                    break;
                }
                best = sz;
            }
            foundSize = best;
        }

        markers.sort((a, b) => a.x - b.x || a.y - b.y);
        return {
            markers: markers,
            size: +foundSize.toFixed(1),
            template: {
                r: r,
                w: T
            }
        };
    }

    return {
        find: find
    };
})();

// "Marker Finder" in the algorithm list: markers of the picked color, the
// template learned from the chart (wpd.markerFinder); Marker Size is "auto"
// or a width in px. Shape ("all", or a shape name of wpd.markerShapes, e.g.
// "hollow circle": set by Separate by Shape) keeps only the markers of that
// shape (the group of that name with the most markers).
wpd.MarkerFinderAlgo = class extends wpd.ExtractionAlgo {
    static get algoType() {
        return 'MarkerFinderAlgo';
    }

    static get params() {
        return [{
            key: 'markerSize',
            label: 'Marker Size',
            unit: 'Px',
            value: 'auto',
            // px > 0, else (blank, "auto", 0, not a number) 'auto'
            parse: wpd.ExtractionAlgo.parse.positiveOrAuto,
            load: (v) => v == null ? 'auto' : v
        }, {
            key: 'shape',
            label: 'Shape',
            unit: '',
            value: 'all',
            parse: (v) => wpd.markerShapes.isName(v) ? String(v).trim().toLowerCase() : 'all',
            load: (v) => v == null ? 'all' : v
        }];
    }

    constructor() {
        super();
        this._found = null;
    }

    // the estimated marker width of the last run (px)
    getFoundSize() {
        return this._found;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        const W = autoDetector.imageWidth,
            H = autoDetector.imageHeight;
        dataSeries.clearAll();
        if (!(W > 0 && H > 0) || autoDetector.binaryData == null || autoDetector.binaryData.size === 0) {
            return;
        }
        if (this._shape !== 'all') {
            const group = wpd.markerShapes.find(autoDetector.binaryData, W, H).groups.find(g => g.name === this._shape);
            this._found = group ? group.size : null;
            for (const m of group ? group.markers : []) {
                dataSeries.addPixel(m.x, m.y);
            }
            return;
        }
        const res = wpd.markerFinder.find(autoDetector.binaryData, W, H, {
            size: this._markerSize === 'auto' ? null : this._markerSize
        });
        this._found = res.size;
        for (const m of res.markers) {
            dataSeries.addPixel(m.x, m.y);
        }
    }
};

wpd.extractionAlgorithms.register({
    key: 'markerFinder',
    type: 'MarkerFinderAlgo',
    label: 'marker-finder',
    cls: () => wpd.MarkerFinderAlgo,
    order: 80,
    applies: (axes) => !(axes instanceof wpd.BarAxes),
    check: 'markers'
});
