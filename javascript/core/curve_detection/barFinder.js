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


// Bar finder (v2): bars of one color in a binary mask, in "bar coordinates":
// u runs along the categories, v along the values (for vertical bars u = x,
// v = y). Positions are continuous: pixel n spans n..n+1.
//  1. a baseline line of the bar color (a row of set pixels across most of
//     the bars, e.g. a black x axis under black bars) is left out
//  2. per column, the runs of set pixels (gaps of up to `bridge` px of other
//     ink bridged); the run touching the baseline, else the longest; its
//     ends to a fraction of a pixel from the anti-aliased end pixels
//  3. neighboring columns form a bar while both ends agree within
//     `tolerance` px; up to 3 columns that disagree (error-bar stems, hatch
//     lines) stay in the bar without counting; a bar's ends are the medians
//     of its columns'; bars under `minWidth` px are dropped
//  4. when bars stand on the baseline, the pieces off it that are narrower
//     than those bars (legend swatches, text) are dropped; floating bars of
//     the bars' width stay
//  5. histograms (most neighbors touch): the bin width is the period that
//     best aligns all bar sides; every bin is reported, empty ones and
//     equal neighbors included
// findAll runs it for every color of the palette: grouped bars (a series
// per color, side by side) and stacked bars (a color on top of another),
// with the bars of all series assigned to category slots.
var wpd = wpd || {};

wpd.barFinder = (function() {
    function median(values) {
        const v = values.slice().sort((a, b) => a - b);
        const n = v.length;
        return n === 0 ? NaN : n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
    }

    // opts: {mask (wpd.Mask, Set or Uint8Array), width, height, vertical,
    // baseline (v of the value 0, or null), baseSide (+1: the bars' base is
    // at larger v, used without a baseline), imageData, bridge (3),
    // tolerance (1.5), minWidth (2), histogram ('auto', true or false)}
    function find(opts) {
        const W = opts.width,
            H = opts.height;
        // M may get outline bars filled in (a copy then); orig stays as given
        const orig = wpd.vision.bytesOf(opts.mask, W, H);
        let M = orig;
        const vertical = opts.vertical !== false;
        const U = vertical ? W : H,
            V = vertical ? H : W;
        const idx = vertical ? (u, v) => v * W + u : (u, v) => u * W + v;
        const bridge = opts.bridge != null ? opts.bridge : 3;
        const tol = opts.tolerance != null ? opts.tolerance : 1.5;
        const minWidth = opts.minWidth != null ? opts.minWidth : 2;
        let v0 = opts.baseline != null && isFinite(opts.baseline) ? opts.baseline : null;
        const baseSide = opts.baseSide || 1;

        // 1. baseline line: rows (along u) set over most of the occupied span
        const rowCount = new Int32Array(V);
        const colAny = new Uint8Array(U);
        for (let u = 0; u < U; u++) {
            for (let v = 0; v < V; v++) {
                if (M[idx(u, v)]) {
                    rowCount[v]++;
                    colAny[u] = 1;
                }
            }
        }
        let first = -1,
            last = -1;
        for (let u = 0; u < U; u++) {
            if (colAny[u]) {
                if (first < 0) {
                    first = u;
                }
                last = u;
            }
        }
        const span = last - first + 1;
        const lineRow = new Uint8Array(V);
        let line = null;
        if (first >= 0 && span >= 20) {
            for (let v = 0; v < V; v++) {
                // a line runs through the gaps between bars as well
                if (rowCount[v] >= 0.9 * span) {
                    lineRow[v] = 1;
                }
            }
            // keep the line block nearest the baseline (or the base side)
            const blocks = [];
            for (let v = 0; v < V; v++) {
                if (lineRow[v] && (v === 0 || !lineRow[v - 1])) {
                    let e = v;
                    while (e + 1 < V && lineRow[e + 1]) {
                        e++;
                    }
                    blocks.push([v, e + 1]);
                }
            }
            lineRow.fill(0);
            if (blocks.length) {
                const ref = v0 != null ? v0 : (baseSide > 0 ? V : 0);
                blocks.sort((a, b) => Math.abs((a[0] + a[1]) / 2 - ref) - Math.abs((b[0] + b[1]) / 2 - ref));
                const [a, b] = blocks[0];
                // only thin lines, which also show alone in some columns (the
                // gaps between bars); not the common base of touching bars
                let alone = 0;
                for (let u = first; u <= last && b - a <= 6; u++) {
                    let other = false;
                    for (let v = 0; v < V && !other; v++) {
                        other = M[idx(u, v)] === 1 && (v < a || v >= b);
                    }
                    if (!other) {
                        alone++;
                    }
                }
                if (b - a <= 6 && alone >= 3) {
                    line = {
                        v0: a,
                        v1: b
                    };
                    for (let v = a; v < b; v++) {
                        lineRow[v] = 1;
                    }
                    if (v0 == null) {
                        v0 = baseSide > 0 ? a : b;
                    }
                }
            }
        }
        const baseTol = 3 + (line ? line.v1 - line.v0 : 0);

        // 2. one run per column
        const px = opts.imageData ? opts.imageData.data : null;
        const color = (u, v) => {
            const i = idx(u, v) * 4;
            return [px[i], px[i + 1], px[i + 2]];
        };
        // share of pixel (u, v) covered by the color fg over background bg
        const coverage = (u, v, fg, bg) => {
            if (v < 0 || v >= V) {
                return 0;
            }
            const c = color(u, v);
            const d = [fg[0] - bg[0], fg[1] - bg[1], fg[2] - bg[2]];
            const L = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
            if (L < 900) {
                return null;
            }
            const t = ((c[0] - bg[0]) * d[0] + (c[1] - bg[1]) * d[1] + (c[2] - bg[2]) * d[2]) / L;
            return Math.max(0, Math.min(1, t));
        };
        const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
        // distance of c from the segment p..q (blends of p and q are near it)
        const offSegment = (c, p, q) => {
            const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
            const L = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
            const t = L > 0 ? Math.max(0, Math.min(1, ((c[0] - p[0]) * d[0] + (c[1] - p[1]) * d[1] +
                (c[2] - p[2]) * d[2]) / L)) : 0;
            return dist(c, [p[0] + t * d[0], p[1] + t * d[1], p[2] + t * d[2]]);
        };
        // A thin dark stroke (a bar's edge) just past the end pixel e of a
        // filled bar: the bar ends at the stroke's middle (its center of
        // mass), so the value is where the edge is drawn.
        const strokeEnd = (u, e, dir, fill) => {
            const far = e + 6 * dir;
            if (far < 0 || far >= V) {
                return null;
            }
            const bg = color(u, far);
            // the same color past a gap: not an edge of the bar
            if (dist(bg, fill) < 60) {
                return null;
            }
            let best = -1,
                bestD = 0;
            for (let j = 1; j <= 3; j++) {
                const c = color(u, e + j * dir);
                const d = offSegment(c, fill, bg);
                if (d > bestD) {
                    bestD = d;
                    best = j;
                }
            }
            const stroke = color(u, e + best * dir);
            // edges are drawn darker than the fill and what lies beyond (a
            // light gap, e.g. before a legend, is not an edge)
            const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
            if (bestD < 80 || lum(stroke) > Math.min(lum(fill), lum(bg)) - 30) {
                return null;
            }
            let mass = 0,
                moment = 0;
            for (let j = 0; j <= 6; j++) {
                const v = e + j * dir;
                const t = coverage(u, v, stroke, j <= best ? fill : bg);
                if (t == null) {
                    return null;
                }
                if (j === 6 && t > 0.3) {
                    // a large object, not a thin edge
                    return null;
                }
                mass += t;
                moment += t * (v + 0.5);
            }
            if (mass < 0.5 || mass > 4) {
                return null;
            }
            return moment / mass;
        };
        // the middle of the stroke (in the given mask) whose outer pixel is e,
        // the bar growing outward in dir: the center of mass of the stroke
        // color's coverage, or the middle of its pixels without the image
        const strokeMiddle = (u, e, dir) => {
            let k = 0;
            while (k < 6 && e - k * dir >= 0 && e - k * dir < V && orig[idx(u, e - k * dir)]) {
                k++;
            }
            const hardMid = (dir < 0 ? e : e + 1) - dir * k / 2;
            const out2 = e + 2 * dir;
            if (px == null || k === 0 || out2 < 0 || out2 >= V) {
                return hardMid;
            }
            const fg = color(u, e - dir * Math.floor((k - 1) / 2)),
                bg = color(u, out2);
            let mass = 0,
                moment = 0;
            for (let j = -1; j <= k; j++) {
                const v = e - j * dir;
                const t = coverage(u, v, fg, bg);
                if (t == null) {
                    return hardMid;
                }
                mass += t;
                moment += t * (v + 0.5);
            }
            return mass > 0 ? moment / mass : hardMid;
        };
        // the continuous position of a run's end pixel e going outward (dir)
        const endEdge = (u, e, dir, a, b) => {
            const hard = dir > 0 ? e + 1 : e;
            if (px == null) {
                return hard;
            }
            // in a filled outline bar, the stroke itself is the bar's color
            let inside = e - 2 * dir;
            if (filled && filled[u] && !orig[idx(u, inside)]) {
                inside = orig[idx(u, e - dir)] ? e - dir : e;
            }
            const out2 = e + 2 * dir;
            if (inside < a || inside > b || out2 < 0 || out2 >= V || M[idx(u, e + dir)] && !lineRow[e + dir]) {
                return hard;
            }
            const fg = color(u, inside),
                bg = color(u, out2);
            if (!(filled && filled[u])) {
                const crossed = strokeEnd(u, e, dir, fg);
                if (crossed != null) {
                    return crossed;
                }
            }
            const t0 = coverage(u, e, fg, bg),
                t1 = coverage(u, e + dir, fg, bg);
            if (t0 == null || t1 == null) {
                return hard;
            }
            return (dir > 0 ? e : e + 1) + dir * (t0 + t1);
        };
        // the run of column u touching the baseline (allowing for a line
        // between), else the longest; touches: whether it is on the baseline
        const columnRun = (u) => {
            const runs = [];
            let a = -1;
            for (let v = 0; v <= V; v++) {
                const on = v < V && M[idx(u, v)] === 1 && !lineRow[v];
                if (on && a < 0) {
                    a = v;
                } else if (!on && a >= 0) {
                    const last = runs[runs.length - 1];
                    if (last && a - last.b - 1 <= bridge && !lineBetween(last.b, a)) {
                        last.b = v - 1;
                    } else {
                        runs.push({
                            a: a,
                            b: v - 1
                        });
                    }
                    a = -1;
                }
            }
            if (runs.length === 0) {
                return null;
            }
            if (v0 != null) {
                let run = null,
                    bd = Infinity;
                for (const r of runs) {
                    const d = r.a > v0 ? r.a - v0 : r.b + 1 < v0 ? v0 - (r.b + 1) : 0;
                    if (d <= baseTol && d < bd) {
                        bd = d;
                        run = r;
                    }
                }
                if (run) {
                    run.touches = true;
                    return run;
                }
            }
            return runs.reduce((p, r) => (r.b - r.a > p.b - p.a ? r : p));
        };

        // 1b. outline (and hatched) bars: thin sides standing on the
        // baseline, joined by a line at the far end, are filled in
        let outlineSides = [];
        const filled = v0 != null && opts.outline !== false ? fillOutlines() : null;

        const cols = new Array(U).fill(null);
        for (let u = 0; u < U; u++) {
            if (!colAny[u]) {
                continue;
            }
            const run = columnRun(u);
            if (run == null) {
                continue;
            }
            let lo = endEdge(u, run.a, -1, run.a, run.b),
                hi = endEdge(u, run.b, 1, run.a, run.b);
            if (filled && filled[u]) {
                // an outline bar's end is the middle of its far stroke
                if (Math.abs(run.b + 1 - v0) < Math.abs(run.a - v0)) {
                    lo = strokeMiddle(u, run.a, -1);
                } else {
                    hi = strokeMiddle(u, run.b, 1);
                }
            }
            // near: the end at the baseline (or on the base side)
            let nearIsHi;
            if (v0 != null) {
                nearIsHi = Math.abs(hi - v0) < Math.abs(lo - v0);
            } else {
                nearIsHi = baseSide > 0;
            }
            cols[u] = {
                u: u,
                near: nearIsHi ? hi : lo,
                far: nearIsHi ? lo : hi
            };
        }

        function lineBetween(b, a) {
            for (let v = b + 1; v < a; v++) {
                if (lineRow[v]) {
                    return true;
                }
            }
            return false;
        }

        // Sides: groups of at most 4 columns whose baseline run is at least
        // 6 px long. Between two neighboring sides that grow the same way,
        // the farthest row set in 80% of the columns, up to the shorter
        // side's end, is the bar's end (a dip between taller neighbors
        // included); the columns between are filled from it to the sides'
        // near ends.
        // Not when a solid bar stands between (a frame around solid bars).
        function fillOutlines() {
            const runOf = new Array(U).fill(null);
            for (let u = 0; u < U; u++) {
                if (colAny[u]) {
                    const r = columnRun(u);
                    if (r && r.touches && r.b - r.a + 1 >= 6) {
                        runOf[u] = r;
                    }
                }
            }
            const sides = [];
            for (let u = 0; u < U; u++) {
                if (runOf[u] && (u === 0 || !runOf[u - 1])) {
                    let e = u;
                    while (e + 1 < U && runOf[e + 1]) {
                        e++;
                    }
                    const rs = runOf.slice(u, e + 1);
                    const a = Math.min(...rs.map(r => r.a)),
                        b = Math.max(...rs.map(r => r.b));
                    sides.push({
                        u0: u,
                        u1: e + 1,
                        a: a,
                        b: b,
                        // -1: the bar grows toward smaller v
                        dir: Math.abs(b + 1 - v0) < Math.abs(a - v0) ? -1 : 1
                    });
                }
            }
            const thin = sides.filter(sd => sd.u1 - sd.u0 <= 4);
            if (thin.length < 2) {
                return null;
            }
            const out = new Uint8Array(U);
            let copy = null;
            const used = new Set();
            for (let k = 1; k < thin.length; k++) {
                const L = thin[k - 1],
                    R = thin[k];
                const n = R.u0 - L.u1;
                if (n < 2 || L.dir !== R.dir) {
                    continue;
                }
                // a solid bar (a wide side) between: not one outline bar
                if (sides.some(sd => sd.u0 >= L.u1 && sd.u1 <= R.u0 && sd.u1 - sd.u0 > 4)) {
                    continue;
                }
                const dir = L.dir;
                // rows from the shorter side's end toward the baseline
                const start = dir < 0 ? Math.max(L.a, R.a) : Math.min(L.b, R.b);
                const base = dir < 0 ? Math.floor(v0) - 1 : Math.ceil(v0);
                let top = -1;
                for (let v = start; dir < 0 ? v < base - 2 : v > base + 2; v -= dir) {
                    if (lineRow[v]) {
                        continue;
                    }
                    let on = 0;
                    for (let u = L.u1; u < R.u0; u++) {
                        on += M[idx(u, v)];
                    }
                    if (on >= 0.8 * n) {
                        top = v;
                        break;
                    }
                }
                if (top < 0) {
                    continue;
                }
                if (copy == null) {
                    copy = new Uint8Array(M);
                }
                // to the sides' near ends (the mask may stop short of the
                // baseline)
                const v1 = dir < 0 ? top : Math.max(L.a, R.a),
                    v2 = dir < 0 ? Math.min(L.b, R.b) : top;
                for (let u = L.u1; u < R.u0; u++) {
                    for (let v = v1; v <= v2; v++) {
                        if (!lineRow[v]) {
                            copy[idx(u, v)] = 1;
                        }
                    }
                    out[u] = 1;
                }
                used.add(L);
                used.add(R);
            }
            if (copy == null) {
                return null;
            }
            outlineSides = [...used].map(sd => (sd.u0 + sd.u1) / 2);
            M = copy;
            return out;
        }

        // 3. columns -> bars
        const agree = (c, g) => Math.abs(c.far - g.far) <= tol && Math.abs(c.near - g.near) <= tol;
        const groups = [];
        let g = null;
        const close = () => {
            if (g) {
                groups.push(g);
                g = null;
            }
        };
        const stats = (grp) => ({
            far: median(grp.cols.map(c => c.far)),
            near: median(grp.cols.map(c => c.near))
        });
        for (let u = 0; u < U; u++) {
            const c = cols[u];
            if (c == null) {
                close();
                continue;
            }
            if (g == null) {
                g = {
                    u0: u,
                    u1: u + 1,
                    cols: [c],
                    skipped: 0
                };
                continue;
            }
            const s = stats(g);
            if (agree(c, s)) {
                g.cols.push(c);
                g.u1 = u + 1;
                continue;
            }
            // a few disagreeing columns inside a bar: the bar continues after
            let back = -1;
            for (let k = 1; k <= 3 && u + k < U; k++) {
                const n = cols[u + k];
                if (n == null) {
                    break;
                }
                if (agree(n, s)) {
                    back = k;
                    break;
                }
            }
            if (back > 0 && g.cols.length >= 2) {
                g.u1 = u + back;
                g.skipped += back;
                u += back - 1;
                continue;
            }
            close();
            g = {
                u0: u,
                u1: u + 1,
                cols: [c],
                skipped: 0
            };
        }
        close();
        let bars = groups.map(grp => {
            const s = stats(grp);
            return {
                u0: grp.u0,
                u1: grp.u1,
                center: (grp.u0 + grp.u1) / 2,
                width: grp.u1 - grp.u0,
                near: s.near,
                far: s.far,
                touchesBaseline: v0 != null && Math.abs(s.near - v0) <= baseTol
            };
        }).filter(b => b.width >= minWidth && Math.abs(b.far - b.near) >= 0.5);
        // an outline bar's sides are the middles of its side strokes
        if (outlineSides.length) {
            const snap = (x) => {
                let best = x;
                for (const c of outlineSides) {
                    if (Math.abs(c - x) <= 4 && Math.abs(c - x) < Math.abs(best - x) + (best === x ? 5 : 0)) {
                        best = c;
                    }
                }
                return best;
            };
            for (const b of bars) {
                if (filled[Math.floor(b.center)]) {
                    b.u0 = snap(b.u0);
                    b.u1 = snap(b.u1);
                    b.center = (b.u0 + b.u1) / 2;
                    b.width = b.u1 - b.u0;
                }
            }
        }

        // 4. baseline filter
        if (v0 != null && bars.length >= 2) {
            const on = bars.filter(b => b.touchesBaseline);
            if (on.length >= 2) {
                const typical = median(on.map(b => b.width));
                bars = bars.filter(b => b.touchesBaseline || b.width >= 0.75 * typical);
            }
        }

        // 5. histograms
        let histogram = null;
        if (opts.histogram !== false && bars.length >= 2) {
            let touching = 0;
            for (let k = 1; k < bars.length; k++) {
                if (bars[k].u0 - bars[k - 1].u1 <= 1) {
                    touching++;
                }
            }
            if (opts.histogram === true || touching >= 0.5 * (bars.length - 1)) {
                histogram = binGrid(bars);
                if (histogram) {
                    bars = histogramBins(histogram, cols, v0, bars);
                }
            }
        }
        return {
            bars: bars,
            baseline: v0,
            line: line,
            histogram: histogram
        };
    }

    // the period and offset that best align the bars' sides
    function binGrid(bars) {
        const sides = [];
        for (const b of bars) {
            sides.push(b.u0, b.u1);
        }
        // up to the widest bar (a bar cut by the mask can be the narrowest),
        // from about half the typical bar (a bar is a bin, or a few equal
        // ones merged; sides all on even or all on odd columns must not
        // make a 2 px grid)
        const widest = Math.max(...bars.map(b => b.width));
        const pMin = Math.max(2, 0.45 * median(bars.map(b => b.width)));
        const resultant = (p) => {
            let c = 0,
                s = 0;
            for (const x of sides) {
                c += Math.cos(2 * Math.PI * x / p);
                s += Math.sin(2 * Math.PI * x / p);
            }
            return {
                r: Math.hypot(c, s) / sides.length,
                phase: Math.atan2(s, c)
            };
        };
        let best = null;
        const found = [];
        for (let k = 0; pMin + k * 0.02 <= widest + 1.001; k++) {
            const p = pMin + k * 0.02;
            const r = resultant(p);
            found.push([p, r]);
            if (best == null || r.r > best.r) {
                best = r;
            }
        }
        if (best == null || best.r < 0.9) {
            return null;
        }
        // the largest period about as good (smaller ones are its fractions)
        let p = pMin,
            phase = 0;
        for (const [q, r] of found) {
            if (r.r >= best.r - 0.01) {
                p = q;
                phase = r.phase;
            }
        }
        // least squares on side = offset + k * period, over the sides on the
        // grid (a side cut by the mask is not)
        let offset = phase / (2 * Math.PI) * p;
        const ks = sides.map(x => Math.round((x - offset) / p));
        const on = sides.map((x, i) => Math.abs(x - offset - ks[i] * p) <= 1);
        const n = on.filter(Boolean).length;
        if (n >= 2) {
            let mk = 0,
                mx = 0;
            sides.forEach((x, i) => {
                if (on[i]) {
                    mk += ks[i] / n;
                    mx += x / n;
                }
            });
            let sxy = 0,
                sxx = 0;
            sides.forEach((x, i) => {
                if (on[i]) {
                    sxy += (ks[i] - mk) * (x - mx);
                    sxx += (ks[i] - mk) * (ks[i] - mk);
                }
            });
            if (sxx > 0) {
                p = sxy / sxx;
                offset = mx - p * mk;
            }
        }
        const kmin = Math.min(...ks),
            kmax = Math.max(...ks);
        return {
            period: p,
            start: offset + kmin * p,
            bins: kmax - kmin
        };
    }

    // one bar per bin: the median far end of the columns well inside it, the
    // baseline for an empty bin
    function histogramBins(grid, cols, v0, bars) {
        const out = [];
        const touch = bars.every(b => b.touchesBaseline);
        for (let k = 0; k < grid.bins; k++) {
            const a = grid.start + k * grid.period,
                b = a + grid.period;
            const fars = [],
                nears = [];
            let n = 0;
            for (let u = Math.ceil(a + 1); u < Math.floor(b - 1); u++) {
                n++;
                if (cols[u]) {
                    fars.push(cols[u].far);
                    nears.push(cols[u].near);
                }
            }
            if (n > 0 && fars.length >= n / 2) {
                out.push({
                    u0: a,
                    u1: b,
                    center: (a + b) / 2,
                    width: grid.period,
                    near: median(nears),
                    far: median(fars),
                    touchesBaseline: touch
                });
            } else if (v0 != null) {
                out.push({
                    u0: a,
                    u1: b,
                    center: (a + b) / 2,
                    width: grid.period,
                    near: v0,
                    far: v0,
                    touchesBaseline: true,
                    empty: true
                });
            }
        }
        return out;
    }

    // Category slots across series: bars in order along u; a bar joins the
    // current slot when its series has no bar there yet and it starts at most
    // half a bar width after the slot's end (side by side or stacked);
    // otherwise it opens the next slot. Sets bar.slot; returns the count.
    function assignSlots(series) {
        const all = [];
        series.forEach((s, k) => s.bars.forEach(b => all.push({
            bar: b,
            series: k
        })));
        all.sort((a, b) => a.bar.u0 - b.bar.u0 || a.series - b.series);
        let slot = -1,
            end = -Infinity,
            members = new Set();
        for (const item of all) {
            const b = item.bar;
            if (slot < 0 || members.has(item.series) || b.u0 > end + 0.5 * b.width) {
                slot++;
                members = new Set();
                end = -Infinity;
            }
            members.add(item.series);
            end = Math.max(end, b.u1);
            b.slot = slot;
        }
        return slot + 1;
    }

    // Every series of bars in an image: opts as for find, plus imageData,
    // palette (wpd.colorAnalyzer.getPalette), userMask (a Set or Mask the
    // search is limited to, optional), minShare (0.2% of the pixels). A
    // color is a series when at least two of its bars stand on the baseline,
    // or when most of its bars sit on the bars of a series (a stack layer).
    // Returns [{color: [r, g, b], distance, bars, layer, mask}] with the
    // bars' slot (category) set; stack layers carry bar.base (the near end).
    function findAll(opts) {
        const W = opts.width,
            H = opts.height;
        const data = opts.imageData.data;
        const total = W * H;
        const userMask = opts.userMask && opts.userMask.size > 0 ? opts.userMask : null;
        const candidates = (opts.palette || []).filter(c => c.kind !== 'background' &&
            (c.pixels + (c.aaPixels || 0)) >= (opts.minShare != null ? opts.minShare : 0.002) * total);
        const found = [];
        for (const c of candidates) {
            const rgb = [c.r, c.g, c.b];
            const dist = c.distance || 60;
            const m = new wpd.Mask(W, H);
            const visit = (i) => {
                const k = i * 4;
                const dr = data[k] - rgb[0],
                    dg = data[k + 1] - rgb[1],
                    db = data[k + 2] - rgb[2];
                if (dr * dr + dg * dg + db * db <= dist * dist) {
                    m.add(i);
                }
            };
            if (userMask) {
                for (const i of userMask) {
                    visit(i);
                }
            } else {
                for (let i = 0; i < total; i++) {
                    visit(i);
                }
            }
            const res = find(Object.assign({}, opts, {
                mask: m,
                // frame sides and grid lines are 1-2 px wide
                minWidth: Math.max(3, opts.minWidth || 0)
            }));
            if (res.bars.length > 0) {
                found.push({
                    color: rgb,
                    distance: dist,
                    bars: res.bars,
                    baseline: res.baseline,
                    mask: m,
                    layer: null
                });
            }
        }
        // layer 0: series standing on the baseline, with bars of about the
        // others' width (not a frame or grid of the axes' color)
        const series = [];
        const typical = median([].concat(...found.map(f => f.bars.filter(b => b.touchesBaseline).map(b => b.width))));
        for (const f of found) {
            const own = f.bars.filter(b => b.touchesBaseline);
            if (own.length >= 2 && median(own.map(b => b.width)) >= 0.4 * typical) {
                f.bars = f.bars.filter(b => b.touchesBaseline || !b.empty);
                f.layer = 0;
                series.push(f);
            }
        }
        // stack layers: most bars sit on a bar of an accepted series
        const sitsOn = (b, below) => below.bars.some(a => Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0) >= 0.6 *
            Math.min(a.width, b.width) && Math.abs(a.far - b.near) <= 2.5);
        let added = true;
        while (added) {
            added = false;
            for (const f of found) {
                if (f.layer != null || f.bars.length === 0) {
                    continue;
                }
                const on = series.filter(sr => f.bars.filter(b => sitsOn(b, sr)).length >= 0.6 * f.bars.length);
                if (on.length) {
                    f.layer = Math.max(...on.map(sr => sr.layer)) + 1;
                    f.bars = f.bars.filter(b => series.some(sr => sitsOn(b, sr)));
                    for (const b of f.bars) {
                        b.base = b.near;
                    }
                    series.push(f);
                    added = true;
                }
            }
        }
        // duplicates (a color that is another's shade): bars that coincide
        const same = (a, b) => a.bars.length === b.bars.length && a.bars.every((x, i) =>
            Math.abs(x.u0 - b.bars[i].u0) <= 2 && Math.abs(x.u1 - b.bars[i].u1) <= 2 && Math.abs(x.far - b.bars[i].far) <= 2);
        const out = [];
        for (const s of series) {
            const dup = out.find(o => same(o, s));
            if (dup == null) {
                out.push(s);
            } else if (s.mask.size > dup.mask.size) {
                out[out.indexOf(dup)] = s;
            }
        }
        // in order along u (first bar), then by layer
        out.sort((a, b) => a.layer - b.layer || a.bars[0].u0 - b.bars[0].u0);
        const slots = assignSlots(out);
        out.slots = slots;
        return out;
    }

    return {
        find: find,
        findAll: findAll,
        assignSlots: assignSlots,
        median: median
    };
})();
