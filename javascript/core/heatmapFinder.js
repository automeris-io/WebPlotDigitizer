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
    const oklab = (r, g, b) => wpd.colorAnalyzer.rgbToOklab(r, g, b);

    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const median = (v) => wpd.stats.median(v);

    function pixelAt(imageData, x, y) {
        const W = imageData.width,
            H = imageData.height;
        const xi = Math.max(0, Math.min(W - 1, Math.floor(x))),
            yi = Math.max(0, Math.min(H - 1, Math.floor(y)));
        const i = (yi * W + xi) * 4;
        const d = imageData.data;
        return wpd.colorUtils.rgbAt(d, i, 'clear-white');
    }

    // the median color (OKLab) of a set of pixels
    function medianLab(labs) {
        return [0, 1, 2].map(k => median(labs.map(l => l[k])));
    }

    // the paper: the commonest color along the image's border (every other
    // pixel; transparent pixels white)
    function paperOf(imageData) {
        return wpd.colorUtils.paperColor(imageData, {
            method: 'mode',
            step: 2,
            alpha: 'clear-white'
        });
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
        const base = wpd.stats.quantile(score, 0.5, {
            empty: undefined
        });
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

    // The color bar found by itself: a long thin strip of colors changing
    // along it and alike across it (a non-paper piece at least 2.5 times as
    // long as wide; the pieces of a bar cut by a paper-colored middle are
    // joined), followed to its ends by colorBar, then its tick marks (short
    // lines across the side of the bar, outside an outline) and their labels
    // (wpd.textDetection beside the ticks; with no tick marks, the labels'
    // middles). opts: paper. Returns {orientation ('vertical'|'horizontal'),
    // ends: [{x, y}] x2 (bottom/left first), width, side ('left', 'right',
    // 'top', 'bottom' or null), ticks: [{x, y, label: {x0, y0, x1, y1}
    // (inclusive) or null}] from the bottom/left, p1, p2 (the outermost
    // labeled ticks, or the outermost ticks; on the bar's middle line; null
    // with fewer than two)} or null.
    function findColorBar(imageData, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const d = imageData.data;
        const paperRgb = opts.paper || paperOf(imageData);
        const paper = oklab(...paperRgb);
        // the pixels' colors as palette entries
        const idx = new Int32Array(W * H);
        const palette = [];
        const keys = new Map();
        const ink = new wpd.Mask(W, H);
        for (let i = 0; i < W * H; i++) {
            const c = wpd.colorUtils.rgbAt(d, 4 * i, 'clear-white');
            const key = (c[0] << 16) | (c[1] << 8) | c[2];
            let k = keys.get(key);
            if (k === undefined) {
                k = palette.length;
                const l = oklab(c[0], c[1], c[2]);
                palette.push({
                    lab: l,
                    paper: dist(l, paper)
                });
                keys.set(key, k);
            }
            idx[i] = k;
            if (palette[k].paper > 6) {
                ink.add(i);
            }
        }
        const labAt = (x, y) => palette[idx[y * W + x]].lab;
        const minLen = Math.max(30, 0.1 * Math.min(W, H));
        const cc = wpd.vision.connectedComponents(ink);
        // strips: per piece, the longest run of columns (rows) alike across
        // (median change < 3) that are mostly ink along the piece, with
        // colors changing along it
        const strips = [];
        for (const comp of cc.components) {
            const b = comp.bbox;
            const bw = b.x1 - b.x0 + 1,
                bh = b.y1 - b.y0 + 1;
            const vertical = bh >= bw;
            const L = vertical ? bh : bw,
                S = vertical ? bw : bh;
            if (L < minLen || L < 2.5 * S || S < 2) {
                continue;
            }
            // (across a, along t) → pixel
            const at = vertical ? (a, t) => labAt(a, t) : (a, t) => labAt(t, a);
            const inkAt = vertical ? (a, t) => ink.has(t * W + a) : (a, t) => ink.has(a * W + t);
            const a0 = vertical ? b.x0 : b.y0,
                a1 = vertical ? b.x1 : b.y1;
            const t0 = vertical ? b.y0 : b.x0,
                t1 = vertical ? b.y1 : b.x1;
            const full = [];
            for (let a = a0; a <= a1; a++) {
                let n = 0;
                for (let t = t0; t <= t1; t++) {
                    n += inkAt(a, t) ? 1 : 0;
                }
                full.push(n >= 0.7 * L);
            }
            const alike = (a) => {
                const ch = [];
                for (let t = t0; t <= t1; t++) {
                    ch.push(dist(at(a, t), at(a + 1, t)));
                }
                return median(ch) < 3;
            };
            let best = null,
                start = null;
            for (let a = a0; a <= a1; a++) {
                const on = full[a - a0] && (start == null || alike(a - 1));
                if (on && start == null) {
                    start = a;
                } else if (!on && start != null) {
                    start = full[a - a0] ? a : null;
                }
                if (start != null && (best == null || a - start > best[1] - best[0])) {
                    best = [start, a];
                }
            }
            if (best == null) {
                continue;
            }
            const am = Math.floor((best[0] + best[1]) / 2);
            // the colors along the middle: their spread (the farthest from
            // the median color, both ways)
            const labs = [];
            for (let t = t0; t <= t1; t++) {
                if (inkAt(am, t)) {
                    labs.push(at(am, t));
                }
            }
            const m = medianLab(labs);
            const far = labs.map(l => dist(l, m)).sort((p, q) => p - q);
            const spread = far.length ? far[Math.floor(0.9 * (far.length - 1))] : 0;
            if (spread < 8) {
                continue;
            }
            strips.push({
                vertical: vertical,
                a: am,
                width: best[1] - best[0] + 1,
                t0: t0,
                t1: t1,
                score: L * spread
            });
        }
        // the pieces of one bar (a paper-colored middle between them) as one
        for (let i = 0; i < strips.length; i++) {
            for (let j = strips.length - 1; j > i; j--) {
                const p = strips[i],
                    q = strips[j];
                const gap = Math.max(p.t0, q.t0) - Math.min(p.t1, q.t1);
                if (p.vertical === q.vertical && Math.abs(p.a - q.a) <= 2 && Math.abs(p.width - q.width) <= 2 &&
                    gap > 0 && gap <= 0.5 * (p.t1 - p.t0 + q.t1 - q.t0)) {
                    p.t0 = Math.min(p.t0, q.t0);
                    p.t1 = Math.max(p.t1, q.t1);
                    p.score += q.score;
                    strips.splice(j, 1);
                }
            }
        }
        strips.sort((p, q) => q.score - p.score);
        for (const s of strips) {
            const pos = (t) => s.vertical ? {
                x: s.a + 0.5,
                y: t
            } : {
                x: t,
                y: s.a + 0.5
            };
            const L = s.t1 - s.t0 + 1;
            const bar = colorBar(imageData, pos(s.t0 + 0.3 * L), pos(s.t0 + 0.7 * L), 0, 1, {
                paper: paperRgb
            });
            if (bar == null) {
                continue;
            }
            const span = Math.hypot(bar.ends[1].x - bar.ends[0].x, bar.ends[1].y - bar.ends[0].y);
            if (span < 0.5 * L) {
                continue;
            }
            return Object.assign(barTicks(imageData, bar, s.vertical, palette, idx, paperRgb), {
                width: bar.width
            });
        }
        return null;
    }

    // the tick marks and labels of a bar found by findColorBar
    function barTicks(imageData, bar, vertical, palette, idx, paperRgb) {
        const W = imageData.width,
            H = imageData.height;
        // along t (y down a vertical bar, x along a horizontal one), across a
        const ends = bar.ends.slice().sort((p, q) => vertical ? q.y - p.y : p.x - q.x);
        const mid = vertical ? ends[0].x : ends[0].y;
        const tLo = Math.min(...ends.map(e => vertical ? e.y : e.x)),
            tHi = Math.max(...ends.map(e => vertical ? e.y : e.x));
        const strength = (a, t) => {
            const x = vertical ? a : t,
                y = vertical ? t : a;
            return x < 0 || y < 0 || x >= W || y >= H ? 0 : palette[idx[y * W + x]].paper;
        };
        const tickInk = 15;
        const ta = Math.floor(tLo),
            tb = Math.floor(tHi);
        const sides = [];
        for (const s of [-1, 1]) {
            // pixel columns (rows) outside the bar, out from its edge
            const first = Math.floor(mid + s * ((bar.width - 1) / 2 + 1));
            const col = (k) => first + s * k;
            const frac = (k) => {
                let n = 0;
                for (let t = ta; t <= tb; t++) {
                    n += strength(col(k), t) > tickInk ? 1 : 0;
                }
                return n / (tb - ta + 1);
            };
            // an outline (most of the bar's length) is passed
            let k0 = 0;
            while (k0 < 4 && frac(k0) > 0.6) {
                k0++;
            }
            // tick marks: thin runs across the side starting at one column
            // (row) next to the bar or its outline (a gap of up to 3 px)
            const ticksAt = (kk) => {
                const found = [];
                let run = null;
                const close = () => {
                    if (run && run.t1 - run.t0 <= 3 && run.len >= 2 && run.len <= 24) {
                        found.push({
                            t: run.sw / run.w,
                            end: kk - k0 + run.len
                        });
                    }
                    run = null;
                };
                for (let t = ta - 2; t <= tb + 2; t++) {
                    const w = strength(col(kk), t);
                    if (w > tickInk && strength(col(kk - 1), t) <= tickInk || w > tickInk && kk === k0) {
                        let len = 1;
                        while (len <= 25 && strength(col(kk + len), t) > tickInk) {
                            len++;
                        }
                        if (run == null) {
                            run = {
                                t0: t,
                                t1: t,
                                sw: 0,
                                w: 0,
                                len: 0
                            };
                        }
                        run.t1 = t;
                        run.sw += w * (t + 0.5);
                        run.w += w;
                        run.len = Math.max(run.len, len);
                    } else {
                        close();
                    }
                }
                close();
                return found;
            };
            let ticks = [];
            for (let kk = k0; kk <= k0 + 3 && frac(k0) <= 0.6; kk++) {
                const found = ticksAt(kk);
                if (found.length > ticks.length) {
                    ticks = found;
                }
            }
            // the text beside the ticks (or the bar)
            const tickEnd = ticks.length ? Math.max(...ticks.map(k => k.end)) : 0;
            const from = col(k0 + tickEnd),
                to = col(k0 + tickEnd + 120);
            const across = [Math.max(0, Math.min(from, to)), Math.min(vertical ? W : H, Math.max(from, to) + 1)];
            const along = [Math.max(0, ta - 30), Math.min(vertical ? H : W, tb + 31)];
            const box = vertical ? [across[0], along[0], across[1], along[1]] : [along[0], across[0], along[1], across[1]];
            const lines = box[2] - box[0] > 2 && box[3] - box[1] > 2 ? wpd.textDetection.find(imageData, {
                box: box,
                background: paperRgb,
                frame: {
                    contains: () => false
                }
            }).lines : [];
            // a label: the nearest text whose middle along the bar is at
            // the tick, starting near it
            const near = lines.filter(l => {
                const start = vertical ? (s > 0 ? l.x0 - from : from - l.x1) : (s > 0 ? l.y0 - from : from - l.y1);
                return start >= -1 && start <= 30;
            });
            const center = (l) => vertical ? (l.y0 + l.y1 + 1) / 2 : (l.x0 + l.x1 + 1) / 2;
            const extent = (l) => vertical ? l.y1 - l.y0 + 1 : l.x1 - l.x0 + 1;
            let marks = ticks.map(k => ({
                t: k.t,
                label: null
            }));
            if (marks.length === 0) {
                marks = near.filter(l => center(l) >= tLo - 2 && center(l) <= tHi + 2).map(l => ({
                    t: center(l),
                    label: l
                }));
            } else {
                for (const l of near) {
                    let bestK = null;
                    for (const k of marks) {
                        const off = Math.abs(center(l) - k.t);
                        if (off <= Math.max(4, 0.6 * extent(l)) && (bestK == null || off < Math.abs(center(l) - bestK.t))) {
                            bestK = k;
                        }
                    }
                    if (bestK && bestK.label == null) {
                        bestK.label = l;
                    }
                }
            }
            sides.push({
                side: vertical ? (s > 0 ? 'right' : 'left') : (s > 0 ? 'bottom' : 'top'),
                marks: marks,
                labeled: marks.filter(k => k.label).length
            });
        }
        sides.sort((p, q) => q.labeled - p.labeled || q.marks.length - p.marks.length);
        const side = sides[0].marks.length ? sides[0] : null;
        const point = (t) => vertical ? {
            x: mid,
            y: t
        } : {
            x: t,
            y: mid
        };
        // from the bottom (left) end
        const marks = side ? side.marks.slice().sort((p, q) => vertical ? q.t - p.t : p.t - q.t) : [];
        const ticks = marks.map(k => Object.assign(point(k.t), {
            label: k.label ? {
                x0: k.label.x0,
                y0: k.label.y0,
                x1: k.label.x1,
                y1: k.label.y1
            } : null
        }));
        const labeled = ticks.filter(k => k.label);
        const use = labeled.length >= 2 ? labeled : ticks;
        return {
            orientation: vertical ? 'vertical' : 'horizontal',
            ends: ends.map(e => ({
                x: e.x,
                y: e.y
            })),
            side: side ? side.side : null,
            ticks: ticks,
            p1: use.length >= 2 ? {
                x: use[0].x,
                y: use[0].y
            } : null,
            p2: use.length >= 2 ? {
                x: use[use.length - 1].x,
                y: use[use.length - 1].y
            } : null
        };
    }

    return {
        oklab: oklab,
        paperOf: paperOf,
        colorBar: colorBar,
        findColorBar: findColorBar,
        valueOf: valueOf,
        region: region,
        barBox: barBox,
        cells: cells
    };
})();
