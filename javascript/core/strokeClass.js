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

// What the pixels of one color in the plot area draw (DOM-free), to choose
// the extraction algorithm: 'bars', 'area', 'line', 'line+markers',
// 'dashed', 'dotted', 'markers' or 'mixed'. Measured from its connected
// components: how much of the area long pieces hold, the stroke width
// (area / skeleton length), how alike and how elongated the pieces are, and
// the thick spots along a line (markers on it).
wpd.strokeClass = (function() {
    const median = (v) => wpd.stats.median(v, {
        empty: 0
    });
    // coefficient of variation
    const spread = (v) => {
        const m = v.reduce((a, b) => a + b, 0) / v.length;
        return m > 0 ? Math.sqrt(v.reduce((a, b) => a + (b - m) * (b - m), 0) / v.length) / m : 0;
    };

    // The width of the strokes in a mask, across them: single runs down
    // columns where the stroke is flatter than 45 degrees and along rows
    // where it is steeper, times the cosine of the local slope; the median.
    function strokeWidth(mask, width, height) {
        const est = [];
        // a Mask's bytes are read directly, and only its extent is scanned
        // (lines outside it have no run)
        const bytes = mask instanceof wpd.Mask && mask.data.length === width * height ? mask.data : null;
        const has = bytes ? (i) => bytes[i] === 1 : (i) => mask.has(i);
        let ex0 = 0,
            ex1 = width - 1,
            ey0 = 0,
            ey1 = height - 1;
        if (bytes) {
            ex0 = width;
            ex1 = -1;
            ey0 = height;
            ey1 = -1;
            for (let y = 0; y < height; y++) {
                const row = y * width;
                for (let x = 0; x < width; x++) {
                    if (bytes[row + x]) {
                        if (y < ey0) {
                            ey0 = y;
                        }
                        ey1 = y;
                        if (x < ex0) {
                            ex0 = x;
                        }
                        if (x > ex1) {
                            ex1 = x;
                        }
                    }
                }
            }
        }
        // lines k0..k1 of n, samples j0..j1 of m along each
        const scan = (n, m, at, k0, k1, j0, j1) => {
            // runs of line k (a column or row): one run only, else null
            const runOf = (k) => {
                if (k < k0 || k > k1) {
                    return null;
                }
                let a = -1,
                    b = -1,
                    runs = 0;
                for (let j = j0; j <= j1; j++) {
                    if (has(at(k, j))) {
                        if (b !== j - 1 || a < 0) {
                            runs++;
                            a = j;
                        }
                        b = j;
                    }
                }
                return runs === 1 ? [a, b] : null;
            };
            let prev = null,
                cur = runOf(0);
            for (let k = 1; k < n - 1; k++) {
                const next = runOf(k + 1);
                if (prev && cur && next) {
                    const slope = ((next[0] + next[1]) - (prev[0] + prev[1])) / 4;
                    // a stroke runs on across: the run through the middle the
                    // other way is longer, by 1/slope on a sloped stroke (a
                    // round marker's is about as long)
                    const mid = (cur[0] + cur[1]) >> 1;
                    let across = 1;
                    for (let d = 1; d <= 2 * (cur[1] - cur[0] + 1) && k - d >= 0 && has(at(k - d, mid)); d++) {
                        across++;
                    }
                    for (let d = 1; d <= 2 * (cur[1] - cur[0] + 1) && k + d < n && has(at(k + d, mid)); d++) {
                        across++;
                    }
                    const need = Math.min(2, 0.8 / Math.max(Math.abs(slope), 0.01));
                    if (Math.abs(slope) <= 1 && across >= need * (cur[1] - cur[0] + 1)) {
                        est.push((cur[1] - cur[0] + 1) / Math.sqrt(1 + slope * slope));
                    }
                }
                prev = cur;
                cur = next;
            }
        };
        scan(width, height, (x, y) => y * width + x, ex0, ex1, ey0, ey1);
        scan(height, width, (y, x) => y * width + x, ey0, ey1, ex0, ex1);
        return median(est);
    }

    // mask: wpd.Mask (or Set) of one color, text and legend left out;
    // opts.box: the plot area {x0, y0, x1, y1} (coverage is along its width;
    // default: the mask's extent). Returns {kind, components, pixels,
    // xCoverage (share of the box's columns with ink), strokeWidth (px, lines),
    // markerSize (px, markers), markerShape ('circle', 'square',
    // 'triangle/diamond', 'hollow'; from the fill), dashes (count,
    // dashed/dotted)}.
    function classify(mask, width, height, opts) {
        opts = opts || {};
        const cc = wpd.vision.connectedComponents(mask, {
            width: width,
            height: height
        });
        const comps = cc.components.filter(c => c.area >= 3);
        const total = comps.reduce((s, c) => s + c.area, 0);
        const out = {
            kind: 'none',
            components: comps.length,
            pixels: total,
            xCoverage: 0
        };
        if (total < 12) {
            return out;
        }
        for (const c of comps) {
            const b = c.bbox;
            c.w = b.x1 - b.x0 + 1;
            c.h = b.y1 - b.y0 + 1;
            c.fill = c.area / (c.w * c.h);
            // elongation from the covariance: sqrt(largest / smallest
            // eigenvalue)
            const [sxx, sxy, syy] = c.cov;
            const tr = sxx + syy,
                det = sxx * syy - sxy * sxy;
            const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
            const l1 = tr / 2 + disc,
                l2 = Math.max(1e-6, tr / 2 - disc);
            c.elong = Math.sqrt(l1 / l2);
            c.length = Math.max(c.w, c.h);
        }
        let box = opts.box;
        if (!box) {
            let x0 = Infinity,
                x1 = -Infinity,
                y0 = Infinity,
                y1 = -Infinity;
            for (const c of comps) {
                if (c.bbox.x0 < x0) x0 = c.bbox.x0;
                if (c.bbox.x1 > x1) x1 = c.bbox.x1;
                if (c.bbox.y0 < y0) y0 = c.bbox.y0;
                if (c.bbox.y1 > y1) y1 = c.bbox.y1;
            }
            box = {
                x0: x0,
                x1: x1 + 1,
                y0: y0,
                y1: y1 + 1
            };
        }
        const bw = Math.max(1, box.x1 - box.x0);
        // coverage along x
        const cols = new Uint8Array(width);
        mask.forEach((i) => {
            cols[i % width] = 1;
        });
        let covered = 0;
        for (let x = Math.max(0, Math.floor(box.x0)); x < Math.min(width, Math.ceil(box.x1)); x++) {
            covered += cols[x];
        }
        out.xCoverage = covered / bw;
        const share = (list) => list.reduce((s, c) => s + c.area, 0) / total;

        // a rectangle: filled, or its pixels run around its box (an outline,
        // hatched or not)
        const isRect = (c) => {
            if (c.w < 5 || c.h < 3) {
                return false;
            }
            if (c.fill >= 0.85) {
                return true;
            }
            if (c.w < 8 || c.h < 8) {
                return false;
            }
            const on = (x, y) => cc.labels[y * width + x] === c.label;
            const band = (x, y, dx, dy) => {
                for (let k = 0; k < 3; k++) {
                    if (on(x + k * dx, y + k * dy)) {
                        return true;
                    }
                }
                return false;
            };
            let hit = 0,
                n = 0;
            for (let x = c.bbox.x0; x <= c.bbox.x1; x++, n += 2) {
                hit += band(x, c.bbox.y0, 0, 1) + band(x, c.bbox.y1, 0, -1);
            }
            for (let y = c.bbox.y0; y <= c.bbox.y1; y++, n += 2) {
                hit += band(c.bbox.x0, y, 1, 0) + band(c.bbox.x1, y, -1, 0);
            }
            return hit >= 0.8 * n;
        };
        // bars: rectangles of the same width (or height: horizontal bars),
        // or standing on a common base; not dashes (all thin and alike)
        const rects = comps.filter(isRect);
        if (rects.length >= 2 && share(rects) >= 0.7) {
            const alike = (v) => v.filter(x => Math.abs(x - median(v)) <= 2).length >= 0.8 * v.length;
            const common = (v) => v.filter(x => Math.abs(x - median(v)) <= 3).length >= 0.7 * rects.length;
            const edges = (a, b, maxCoord) => {
                // the base: the edge value shared by most rectangles (within ±3 px),
                // computed in O(R + maxCoord) via a difference array
                const len = Math.max(1, maxCoord) + 8;
                const diff = new Int32Array(len);
                for (const c of rects) {
                    const u = Math.round(a(c)),
                        v = Math.round(b(c));
                    const lo1 = Math.max(0, Math.min(u, v) - 3),
                        hi1 = Math.min(len - 2, Math.min(u, v) + 3);
                    const lo2 = Math.max(0, Math.max(u, v) - 3),
                        hi2 = Math.min(len - 2, Math.max(u, v) + 3);
                    if (lo2 <= hi1 + 1) {
                        diff[lo1]++;
                        diff[hi2 + 1]--;
                    } else {
                        diff[lo1]++;
                        diff[hi1 + 1]--;
                        diff[lo2]++;
                        diff[hi2 + 1]--;
                    }
                }
                let best = 0,
                    cur = 0;
                for (let e = 0; e < len; e++) {
                    cur += diff[e];
                    if (cur > best) {
                        best = cur;
                    }
                }
                return best >= 0.7 * rects.length;
            };
            const dashes = rects.every(c => c.h < 8) && alike(rects.map(c => c.h)) ||
                rects.every(c => c.w < 8) && alike(rects.map(c => c.w));
            // small, about square and all alike: markers
            const markers = rects.filter(c => c.length <= 24 && Math.abs(c.w - c.h) <= 0.35 * c.length).length >=
                0.7 * rects.length && alike(rects.map(c => c.w)) && alike(rects.map(c => c.h));
            if (!dashes && !markers && (alike(rects.map(c => c.w)) || alike(rects.map(c => c.h)) ||
                    edges(c => c.bbox.y0, c => c.bbox.y1, height) || edges(c => c.bbox.x0, c => c.bbox.x1, width) ||
                    common(rects.map(c => c.bbox.y1)))) {
                out.kind = 'bars';
                return out;
            }
        }
        const big = comps.filter(c => c.area >= 0.5 * total && c.fill >= 0.25 && c.w >= 20 && c.h >= 10);
        if (big.length) {
            const c = big[0];
            const tops = [],
                bottoms = [];
            for (let x = c.bbox.x0; x <= c.bbox.x1; x++) {
                let t = -1,
                    b = -1;
                for (let y = c.bbox.y0; y <= c.bbox.y1; y++) {
                    if (cc.labels[y * width + x] === c.label) {
                        if (t < 0) {
                            t = y;
                        }
                        b = y;
                    }
                }
                if (t >= 0) {
                    tops.push(t);
                    bottoms.push(b);
                }
            }
            const mb = median(bottoms);
            if (c.fill >= 0.45 && bottoms.filter(b => Math.abs(b - mb) <= 2).length >= 0.8 * bottoms.length) {
                let steps = 0,
                    flat = 0;
                for (let k = 1; k < tops.length; k++) {
                    const d = Math.abs(tops[k] - tops[k - 1]);
                    if (d === 0) {
                        flat++;
                    } else if (d > 2) {
                        steps++;
                    }
                }
                out.kind = flat >= 0.7 * (tops.length - 1) && steps >= 1 ? 'bars' : 'area';
                return out;
            }
            // a layer of a stacked area: off the axis, but much thicker than
            // a line all along
            if (c.w >= 60 && median(tops.map((t, k) => bottoms[k] - t)) >= 12) {
                out.kind = 'area';
                return out;
            }
        }

        // long pieces: lines (with markers on them, or not)
        // (a wavy curve is not elongated overall, but fills little of its box)
        const long = comps.filter(c => c.length >= Math.max(40, 0.15 * bw) && (c.elong >= 3 || c.fill <= 0.3));
        if (long.length && share(long) >= 0.6) {
            const lm = new wpd.Mask(width, height);
            for (const c of long) {
                for (let y = c.bbox.y0; y <= c.bbox.y1; y++) {
                    for (let x = c.bbox.x0; x <= c.bbox.x1; x++) {
                        if (cc.labels[y * width + x] === c.label) {
                            lm.add(y * width + x);
                        }
                    }
                }
            }
            // very dense masks (e.g. background color selected) are not lines;
            // avoid thinning millions of pixels
            if (lm.size > 0.35 * width * height) {
                out.kind = 'mixed';
                return out;
            }
            const skel = wpd.vision.skeleton(lm, {
                width: width,
                height: height,
                maxPasses: 40
            });
            out.strokeWidth = +strokeWidth(lm, width, height).toFixed(1);
            // thick spots along the skeleton: markers on the line. The
            // distance transform is read only on the lines, so it is taken
            // over their box and a pixel more each way: the nearest pixel off
            // the lines is always in there (the box's border is off them), so
            // the distances are the same as over the whole image.
            let minX = width,
                minY = height,
                maxX = -1,
                maxY = -1;
            for (const c of long) {
                if (c.bbox.x0 < minX) minX = c.bbox.x0;
                if (c.bbox.y0 < minY) minY = c.bbox.y0;
                if (c.bbox.x1 > maxX) maxX = c.bbox.x1;
                if (c.bbox.y1 > maxY) maxY = c.bbox.y1;
            }
            const bx0 = Math.max(0, minX - 1),
                by0 = Math.max(0, minY - 1),
                bx1 = Math.min(width - 1, maxX + 1),
                by1 = Math.min(height - 1, maxY + 1);
            const cw = bx1 - bx0 + 1,
                ch = by1 - by0 + 1;
            const crop = new Uint8Array(cw * ch);
            for (let y = by0; y <= by1; y++) {
                crop.set(lm.data.subarray(y * width + bx0, y * width + bx1 + 1), (y - by0) * cw);
            }
            const cdt = wpd.vision.distanceTransform(crop, {
                width: cw,
                height: ch
            });
            const dtAt = (i) => {
                const x = i % width;
                return cdt[((i - x) / width - by0) * cw + x - bx0];
            };
            const along = [];
            skel.forEach((i) => {
                along.push(dtAt(i));
            });
            const typical = median(along);
            const thick = new wpd.Mask(width, height);
            skel.forEach((i) => {
                if (dtAt(i) >= Math.max(2.5, 2 * typical)) {
                    thick.add(i);
                }
            });
            const spots = thick.size ? wpd.vision.connectedComponents(thick, {
                width: width,
                height: height
            }) : null;
            if (spots && spots.components.length >= 3) {
                // the marker's radius: the largest distance in each spot
                const radius = new Map();
                thick.forEach((i) => {
                    const l = spots.labels[i];
                    radius.set(l, Math.max(radius.get(l) || 0, dtAt(i)));
                });
                out.kind = 'line+markers';
                out.markerSize = Math.round(2 * median(spots.components.map(s => radius.get(s.label))));
            } else {
                out.kind = 'line';
            }
            return out;
        }

        // many small pieces
        // dots close together along a path (scattered small dots are markers)
        const dots = comps.filter(c => c.length <= 4 && c.area <= 12);
        const nearestWithin = (list, limit) => {
            const cell = Math.max(4, limit);
            const grid = new Map();
            for (let i = 0; i < list.length; i++) {
                const gx = Math.floor(list[i].centroid[0] / cell);
                const gy = Math.floor(list[i].centroid[1] / cell);
                const key = gx + ',' + gy;
                let bucket = grid.get(key);
                if (!bucket) {
                    bucket = [];
                    grid.set(key, bucket);
                }
                bucket.push(i);
            }
            const step = Math.max(1, Math.floor(list.length / 2000));
            const dists = [];
            for (let i = 0; i < list.length; i += step) {
                const a = list[i];
                const gx = Math.floor(a.centroid[0] / cell);
                const gy = Math.floor(a.centroid[1] / cell);
                let best = Infinity;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const bucket = grid.get((gx + dx) + ',' + (gy + dy));
                        if (!bucket) {
                            continue;
                        }
                        for (const j of bucket) {
                            if (j !== i) {
                                const d = Math.hypot(a.centroid[0] - list[j].centroid[0], a.centroid[1] - list[j].centroid[1]);
                                if (d < best) {
                                    best = d;
                                }
                            }
                        }
                    }
                }
                dists.push(best);
            }
            return median(dists);
        };
        if (dots.length >= 8 && share(dots) >= 0.6) {
            const dotLimit = 4 * median(dots.map(c => c.length)) + 2;
            if (nearestWithin(dots, dotLimit) <= dotLimit) {
                out.kind = 'dotted';
                out.dashes = dots.length;
                return out;
            }
        }
        const dashes = comps.filter(c => c.elong >= 2.5 && c.length >= 4 && c.length <= Math.max(40, 0.15 * bw));
        if (dashes.length >= 5 && share(dashes) >= 0.6 && spread(dashes.map(c => c.length)) <= 0.4) {
            out.kind = 'dashed';
            out.dashes = dashes.length;
            out.strokeWidth = +median(dashes.map(c => c.area / c.length)).toFixed(1);
            return out;
        }
        const blobs = comps.filter(c => c.elong <= 2 && (c.area >= 12 || c.length >= 3) && c.length <= 40);
        if (blobs.length >= 3 && share(blobs) >= 0.5 && spread(blobs.map(c => c.area)) <= 0.5) {
            out.kind = 'markers';
            out.components = blobs.length;
            out.markerSize = median(blobs.map(c => c.length));
            const fill = median(blobs.map(c => c.fill));
            out.markerShape = fill < 0.45 ? 'hollow' : fill >= 0.9 ? 'square' : fill < 0.62 ? 'triangle/diamond' :
                'circle';
            return out;
        }
        out.kind = 'mixed';
        return out;
    }

    return {
        classify: classify,
        strokeWidth: strokeWidth
    };
})();
