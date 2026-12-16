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

// Heatmaps (DOM-free): the color bar as a curve of colors in OKLab with a
// value at each point (two labeled ticks give the scale, linear or log; the
// bar is followed to its ends), colors turned into values (the nearest point
// on the curve, the distance telling how well it fits), the heatmap's
// region (where the colors are the bar's) and its cell grid (evenly spaced
// color changes), and one value per cell (the median color of its middle).
wpd.heatmapFinder = (function() {

    // OKLab, scaled by 100 (distances read like ΔE)
    function oklab(r, g, b) {
        const lin = (c) => {
            c /= 255;
            return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        };
        const R = lin(r),
            G = lin(g),
            B = lin(b);
        const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
        const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
        const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
        return [
            100 * (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s),
            100 * (1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s),
            100 * (0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)
        ];
    }

    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const median = (v) => {
        const s = v.slice().sort((a, b) => a - b);
        const m = s.length >> 1;
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };

    function pixelAt(imageData, x, y) {
        const W = imageData.width,
            H = imageData.height;
        const xi = Math.max(0, Math.min(W - 1, Math.floor(x))),
            yi = Math.max(0, Math.min(H - 1, Math.floor(y)));
        const i = (yi * W + xi) * 4;
        const d = imageData.data;
        return d[i + 3] === 0 ? [255, 255, 255] : [d[i], d[i + 1], d[i + 2]];
    }

    // the median color (OKLab) of a set of pixels
    function medianLab(labs) {
        return [0, 1, 2].map(k => median(labs.map(l => l[k])));
    }

    // the paper: the commonest light color along the image's border
    function paperOf(imageData) {
        const W = imageData.width,
            H = imageData.height;
        const counts = new Map();
        const add = (x, y) => {
            const c = pixelAt(imageData, x, y).map(v => v >> 3);
            const key = (c[0] << 10) | (c[1] << 5) | c[2];
            counts.set(key, (counts.get(key) || 0) + 1);
        };
        for (let x = 0; x < W; x += 2) {
            add(x, 0);
            add(x, H - 1);
        }
        for (let y = 0; y < H; y += 2) {
            add(0, y);
            add(W - 1, y);
        }
        let best = 0,
            n = -1;
        for (const [k, c] of counts) {
            if (c > n) {
                n = c;
                best = k;
            }
        }
        return [(best >> 10) * 8 + 4, ((best >> 5) & 31) * 8 + 4, (best & 31) * 8 + 4];
    }

    // The color bar from two labeled ticks: p1, p2 ({x, y}) with values v1,
    // v2 (log: a log scale). The clicks may be on the bar or on its ticks
    // beside it: the bar's middle is found across, then the bar is followed
    // along to both ends (paper or an outline). Returns {lut: [{x, y, lab,
    // value}] every half pixel from one end to the other, ends: [{x, y}] x2,
    // width, axis: [{x, y}] x2 (the middle line through the clicks),
    // ambiguous: [lo, hi] (values whose colors are alike although far apart
    // on the bar) or null} or null.
    function colorBar(imageData, p1, p2, v1, v2, opts) {
        opts = opts || {};
        const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        if (!(len >= 4) || !isFinite(v1) || !isFinite(v2) || v1 === v2 || (opts.log && (v1 <= 0 || v2 <= 0))) {
            return null;
        }
        const paper = oklab(...(opts.paper || paperOf(imageData)));
        const u = {
                x: (p2.x - p1.x) / len,
                y: (p2.y - p1.y) / len
            },
            n = {
                x: -u.y,
                y: u.x
            };
        const at = (t, d) => oklab(...pixelAt(imageData, p1.x + u.x * t + n.x * d, p1.y + u.y * t + n.y * d));
        // across: the offsets where the line along the clicks runs over the
        // bar (no paper, colors changing along it)
        const samples = 24;
        const onBar = (d) => {
            let ink = 0;
            const labs = [];
            for (let k = 0; k < samples; k++) {
                const l = at(len * (k + 0.5) / samples, d);
                labs.push(l);
                if (dist(l, paper) > 6) {
                    ink++;
                }
            }
            let change = 0;
            for (let k = 1; k < labs.length; k++) {
                change += dist(labs[k], labs[k - 1]);
            }
            // (diverging maps are paper-colored in the middle)
            return ink >= 0.75 * samples && change > 8;
        };
        const reach = Math.max(40, Math.round(0.5 * len));
        let d0 = null;
        for (let r = 0; r <= reach && d0 == null; r++) {
            for (const d of r === 0 ? [0] : [-r, r]) {
                if (onBar(d)) {
                    d0 = d;
                    break;
                }
            }
        }
        if (d0 == null) {
            return null;
        }
        let a = d0,
            b = d0;
        while (a - 1 >= d0 - 200 && onBar(a - 1)) {
            a--;
        }
        while (b + 1 <= d0 + 200 && onBar(b + 1)) {
            b++;
        }
        const mid = (a + b) / 2,
            width = b - a + 1;
        // the color across the middle half at t
        const half = Math.max(0, Math.floor(width / 4));
        const colorAt = (t) => {
            const labs = [];
            for (let d = -half; d <= half; d++) {
                labs.push(at(t, mid + d));
            }
            return medianLab(labs);
        };
        // along: to both ends (paper, or a jump much larger than the bar's
        // own steps with paper soon after: its outline; a discrete bar's
        // steps go on)
        const step = 0.5;
        const inner = [];
        for (let t = 0; t <= len + 1e-9; t += step) {
            inner.push(colorAt(t));
        }
        const steps = [];
        for (let k = 1; k < inner.length; k++) {
            steps.push(dist(inner[k], inner[k - 1]));
        }
        const typical = Math.max(1, median(steps));
        const jump = Math.max(12, 8 * typical);
        const follow = (dir) => {
            let t = dir < 0 ? 0 : len,
                prev = colorAt(t);
            const out = [];
            for (let k = 0; k < 4 * len + 400; k++) {
                const tn = t + dir * step;
                const c = colorAt(tn);
                if (dist(c, paper) < 4) {
                    break;
                }
                if (dist(c, prev) > jump) {
                    let outline = false;
                    for (let a = 1; a <= 8 && !outline; a++) {
                        outline = dist(colorAt(tn + dir * a * step), paper) < 4;
                    }
                    if (outline) {
                        break;
                    }
                }
                out.push({
                    t: tn,
                    lab: c
                });
                t = tn;
                prev = c;
            }
            return out;
        };
        const before = follow(-1).reverse(),
            after = follow(1);
        const pts = before.concat(inner.map((lab, k) => ({
            t: k * step,
            lab: lab
        })), after);
        // a pixel's color is the bar's over its whole pixel: the first and
        // last samples (edge blends) are left out
        if (pts.length > 6) {
            pts.splice(0, 1);
            pts.splice(pts.length - 1, 1);
        }
        const valueAt = (t) => {
            if (opts.log) {
                const l1 = Math.log10(v1),
                    l2 = Math.log10(v2);
                return Math.pow(10, l1 + (l2 - l1) * t / len);
            }
            return v1 + (v2 - v1) * t / len;
        };
        const point = (t) => ({
            x: p1.x + u.x * t + n.x * mid,
            y: p1.y + u.y * t + n.y * mid
        });
        const lut = pts.map(p => Object.assign(point(p.t), {
            t: p.t,
            lab: p.lab,
            value: valueAt(p.t)
        }));
        // alike colors far apart on the bar (rainbow maps around cyan, or
        // a map that returns to its start)
        let ambiguous = null;
        const span = lut[lut.length - 1].t - lut[0].t;
        for (let i = 0; i < lut.length && ambiguous == null; i += 2) {
            for (let j = i + 1; j < lut.length; j += 2) {
                if (lut[j].t - lut[i].t > 0.15 * span && dist(lut[i].lab, lut[j].lab) < 3) {
                    ambiguous = [Math.min(lut[i].value, lut[j].value), Math.max(lut[i].value, lut[j].value)];
                    break;
                }
            }
        }
        return {
            lut: lut,
            ends: [point(lut[0].t), point(lut[lut.length - 1].t)],
            axis: [point(0), point(len)],
            width: width,
            ambiguous: ambiguous,
            log: !!opts.log
        };
    }

    // a color (OKLab) as a value: the nearest point on the bar's curve
    // (between samples too); alike colors along a step of a discrete bar
    // give the step's middle. {value, dist}
    function valueOf(bar, lab) {
        const lut = bar.lut;
        let best = Infinity,
            bestT = 0;
        const hits = [];
        for (let k = 0; k + 1 < lut.length; k++) {
            const a = lut[k].lab,
                b = lut[k + 1].lab;
            const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            const den = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
            let f = den > 0 ? ((lab[0] - a[0]) * ab[0] + (lab[1] - a[1]) * ab[1] + (lab[2] - a[2]) * ab[2]) / den : 0;
            f = Math.max(0, Math.min(1, f));
            const p = [a[0] + f * ab[0], a[1] + f * ab[1], a[2] + f * ab[2]];
            const d = dist(p, lab);
            const t = lut[k].t + f * (lut[k + 1].t - lut[k].t);
            hits.push([d, t]);
            if (d < best) {
                best = d;
                bestT = t;
            }
        }
        if (lut.length === 1) {
            best = dist(lut[0].lab, lab);
            bestT = lut[0].t;
        }
        // a run of samples as near as the best (a flat step): its middle,
        // when the run is contiguous with the best
        const near = hits.filter(h => h[0] <= best + 0.5).map(h => h[1]).sort((a, b) => a - b);
        if (near.length > 2) {
            // walk out from the best both ways through the sorted list
            const gapMax = 1.5;
            const i = Math.max(0, near.findIndex(t => t >= bestT - 1e-9));
            let lo = near[i],
                hi = near[i];
            for (let k = i - 1; k >= 0 && lo - near[k] <= gapMax; k--) {
                lo = near[k];
            }
            for (let k = i + 1; k < near.length && near[k] - hi <= gapMax; k++) {
                hi = near[k];
            }
            bestT = (lo + hi) / 2;
        }
        const first = lut[0],
            last = lut[lut.length - 1];
        const len = Math.hypot(bar.axis[1].x - bar.axis[0].x, bar.axis[1].y - bar.axis[0].y);
        // the value at bestT, on the bar's scale
        const v0 = first.value,
            v1 = last.value;
        let value;
        if (bar.log) {
            const l0 = Math.log10(v0),
                l1 = Math.log10(v1);
            value = Math.pow(10, l0 + (l1 - l0) * (bestT - first.t) / (last.t - first.t || 1));
        } else {
            value = v0 + (v1 - v0) * (bestT - first.t) / (last.t - first.t || 1);
        }
        return {
            value: value,
            dist: best,
            t: bestT,
            len: len
        };
    }

    // where the image has the bar's colors (not the bar itself): the box
    // whose rows and columns hold at least a third of the busiest one's
    // such pixels; {x0, y0, x1, y1} or null
    function region(imageData, bar, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const skip = barBox(bar, 4);
        const paper = oklab(...(opts.paper || paperOf(imageData)));
        const cols = new Float64Array(W),
            rows = new Float64Array(H);
        const cache = new Map();
        const d = imageData.data;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                if (x >= skip.x0 && x <= skip.x1 && y >= skip.y0 && y <= skip.y1) {
                    continue;
                }
                const i = (y * W + x) * 4;
                const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
                let on = cache.get(key);
                if (on === undefined) {
                    // the paper is left out (white in the middle of
                    // diverging maps)
                    const l = oklab(d[i], d[i + 1], d[i + 2]);
                    on = dist(l, paper) > 3 && valueOf(bar, l).dist < 4;
                    cache.set(key, on);
                }
                if (on) {
                    cols[x]++;
                    rows[y]++;
                }
            }
        }
        const span = (arr) => {
            let max = 0;
            for (const v of arr) {
                max = Math.max(max, v);
            }
            if (max === 0) {
                return null;
            }
            // the longest run over a third of the max (gaps of a few px
            // between cells joined)
            let best = null,
                start = -1,
                lastOn = -10;
            for (let k = 0; k <= arr.length; k++) {
                const on = k < arr.length && arr[k] >= max / 3;
                if (on) {
                    if (start < 0 || k - lastOn > 6) {
                        start = k;
                    }
                    lastOn = k;
                    if (best == null || lastOn - start > best[1] - best[0]) {
                        best = [start, lastOn];
                    }
                }
            }
            return best;
        };
        const sx = span(cols),
            sy = span(rows);
        if (sx == null || sy == null) {
            return null;
        }
        return {
            x0: sx[0],
            y0: sy[0],
            x1: sx[1] + 1,
            y1: sy[1] + 1
        };
    }

    // the bar's box (pixels), grown by `pad`
    function barBox(bar, pad) {
        const half = bar.width / 2 + pad;
        const xs = [],
            ys = [];
        const [a, b] = bar.ends;
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const n = {
            x: -(b.y - a.y) / len,
            y: (b.x - a.x) / len
        };
        for (const p of [a, b]) {
            for (const s of [-1, 1]) {
                xs.push(p.x + s * n.x * half);
                ys.push(p.y + s * n.y * half);
            }
        }
        return {
            x0: Math.floor(Math.min(...xs) - pad),
            y0: Math.floor(Math.min(...ys) - pad),
            x1: Math.ceil(Math.max(...xs) + pad),
            y1: Math.ceil(Math.max(...ys) + pad)
        };
    }

    // cell boundaries along one axis of the box: where many rows (columns)
    // change color at once, evenly spaced; [b0, b1, ...] (pixel edges,
    // sub-pixel) or null
    function boundaries(labs, bw, bh, alongX) {
        const n = alongX ? bw : bh,
            m = alongX ? bh : bw;
        const get = (i, j) => alongX ? labs[j * bw + i] : labs[i * bw + j];
        // the median change over the rows (columns): a cell side changes
        // most of them, text inside cells (aligned too) only a few
        const score = new Float64Array(n);
        const row = new Float64Array(m);
        for (let i = 0; i + 1 < n; i++) {
            for (let j = 0; j < m; j++) {
                row[j] = Math.min(20, dist(get(i, j), get(i + 1, j)));
            }
            score[i] = median(Array.from(row));
        }
        // peaks well above the typical change
        const sorted = Array.from(score).sort((a, b) => a - b);
        const base = sorted[Math.floor(0.5 * sorted.length)];
        const peaks = [];
        for (let i = 1; i + 2 < n; i++) {
            if (score[i] >= score[i - 1] && score[i] > score[i + 1] && score[i] > base + 1.5) {
                // the edge between pixels i and i + 1, moved by the parabola
                const a = score[i - 1],
                    b = score[i],
                    c = score[i + 1];
                const den = a - 2 * b + c;
                const off = den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0;
                peaks.push({
                    pos: i + 1 + off,
                    s: b
                });
            }
        }
        // the two sides of a gap between cells: its middle
        const merged = [];
        for (const p of peaks) {
            const last = merged[merged.length - 1];
            if (last && p.pos - last.pos < 4) {
                last.pos = (last.pos + p.pos) / 2;
                last.s = Math.max(last.s, p.s);
            } else {
                merged.push(Object.assign({}, p));
            }
        }
        if (merged.length < 2) {
            return null;
        }
        const fit = wpd.vision.ransac1D(merged.map(p => p.pos), {
            tol: 1.5,
            minStep: 4,
            maxSteps: 6
        });
        if (fit == null || fit.inliers.length < Math.max(2, 0.5 * merged.length)) {
            return null;
        }
        // the boundaries within half a cell of the box, clamped to it; the
        // box's sides when the outermost are further in
        const out = [];
        for (let k = Math.ceil((-0.5 * fit.step - fit.offset) / fit.step); fit.offset + k * fit.step < n + 0.5 * fit.step; k++) {
            const pos = Math.max(0, Math.min(n, fit.offset + k * fit.step));
            if (out.length === 0 || pos - out[out.length - 1] > 0.25 * fit.step) {
                out.push(pos);
            }
        }
        if (out.length && out[0] > 0.25 * fit.step) {
            out.unshift(0);
        }
        if (out.length && n - out[out.length - 1] > 0.25 * fit.step) {
            out.push(n);
        }
        return out.length >= 2 ? {
            edges: out,
            step: fit.step
        } : null;
    }

    // The cells of the heatmap in box: [{x, y, row, col, value, dist}] at
    // cell centers (opts.cell: px per cell when there is no grid; default
    // 10). Cells whose color is not on the bar (dist > 10) are left out.
    function cells(imageData, bar, box, opts) {
        opts = opts || {};
        const W = imageData.width;
        const x0 = Math.max(0, Math.floor(box.x0)),
            y0 = Math.max(0, Math.floor(box.y0));
        const x1 = Math.min(W, Math.ceil(box.x1)),
            y1 = Math.min(imageData.height, Math.ceil(box.y1));
        const bw = x1 - x0,
            bh = y1 - y0;
        if (bw < 2 || bh < 2) {
            return {
                cells: [],
                grid: null
            };
        }
        const labs = new Array(bw * bh);
        const d = imageData.data;
        const cache = new Map();
        for (let y = 0; y < bh; y++) {
            for (let x = 0; x < bw; x++) {
                const i = ((y + y0) * W + x + x0) * 4;
                const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
                let l = cache.get(key);
                if (l === undefined) {
                    l = oklab(d[i], d[i + 1], d[i + 2]);
                    cache.set(key, l);
                }
                labs[y * bw + x] = l;
            }
        }
        const even = (n, size) => {
            const k = Math.max(1, Math.round(n / size));
            const out = [];
            for (let i = 0; i <= k; i++) {
                out.push(i * n / k);
            }
            return out;
        };
        const cell = opts.cell > 0 ? opts.cell : null;
        const gx = cell ? null : boundaries(labs, bw, bh, true);
        const gy = cell ? null : boundaries(labs, bw, bh, false);
        const xs = gx ? gx.edges : even(bw, cell || 10),
            ys = gy ? gy.edges : even(bh, cell || 10);
        const skip = bar ? barBox(bar, 2) : null;
        const out = [];
        for (let r = 0; r + 1 < ys.length; r++) {
            for (let c = 0; c + 1 < xs.length; c++) {
                const cx0 = xs[c],
                    cx1 = xs[c + 1],
                    cy0 = ys[r],
                    cy1 = ys[r + 1];
                const cx = x0 + (cx0 + cx1) / 2,
                    cy = y0 + (cy0 + cy1) / 2;
                if (skip && cx >= skip.x0 && cx <= skip.x1 && cy >= skip.y0 && cy <= skip.y1) {
                    continue;
                }
                // the middle of the cell (a quarter in from each side)
                const sample = [];
                const ax = Math.floor(cx0 + 0.25 * (cx1 - cx0)),
                    bx = Math.max(ax, Math.ceil(cx1 - 0.25 * (cx1 - cx0)) - 1);
                const ay = Math.floor(cy0 + 0.25 * (cy1 - cy0)),
                    by = Math.max(ay, Math.ceil(cy1 - 0.25 * (cy1 - cy0)) - 1);
                for (let y = Math.max(0, ay); y <= Math.min(bh - 1, by); y++) {
                    for (let x = Math.max(0, ax); x <= Math.min(bw - 1, bx); x++) {
                        sample.push(labs[y * bw + x]);
                    }
                }
                if (sample.length === 0) {
                    continue;
                }
                const v = valueOf(bar, medianLab(sample));
                if (v.dist > 10) {
                    continue;
                }
                out.push({
                    x: cx,
                    y: cy,
                    row: r,
                    col: c,
                    value: v.value,
                    dist: v.dist
                });
            }
        }
        return {
            cells: out,
            grid: {
                x: !!gx,
                y: !!gy,
                cols: xs.length - 1,
                rows: ys.length - 1
            }
        };
    }

    return {
        oklab: oklab,
        paperOf: paperOf,
        colorBar: colorBar,
        valueOf: valueOf,
        region: region,
        barBox: barBox,
        cells: cells
    };
})();
