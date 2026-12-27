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


// Shared image primitives for the extraction algorithms (DOM-free):
// - wpd.Mask: a binary mask as a Uint8Array, usable where a Set of pixel
//   indices was (has, add, delete, size, iteration in index order)
// - wpd.vision: column/row runs, connected components, Euclidean distance
//   transform, skeleton, line fits (weighted least squares, total least
//   squares, robust Huber) and evenly spaced positions (RANSAC, for ticks)
// Pixel (x, y) has index y * width + x and its centre at (x + 0.5, y + 0.5),
// as everywhere in WPD.
var wpd = wpd || {};

wpd.Mask = class {
    constructor(width, height, data) {
        this.width = width | 0;
        this.height = height | 0;
        this.data = data || new Uint8Array(this.width * this.height);
        let n = 0;
        if (data) {
            for (let i = 0; i < data.length; i++) {
                if (data[i]) {
                    data[i] = 1;
                    n++;
                }
            }
        }
        this._size = n;
    }

    // a mask of the pixel indices in `set` (any iterable)
    static fromSet(set, width, height) {
        const m = new wpd.Mask(width, height);
        for (const i of set) {
            m.add(i);
        }
        return m;
    }

    get size() {
        return this._size;
    }

    has(i) {
        return this.data[i] === 1;
    }

    add(i) {
        if (i >= 0 && i < this.data.length && this.data[i] === 0) {
            this.data[i] = 1;
            this._size++;
        }
        return this;
    }

    delete(i) {
        if (this.data[i] === 1) {
            this.data[i] = 0;
            this._size--;
            return true;
        }
        return false;
    }

    clear() {
        this.data.fill(0);
        this._size = 0;
    }

    * values() {
        const d = this.data;
        for (let i = 0; i < d.length; i++) {
            if (d[i]) {
                yield i;
            }
        }
    }

    keys() {
        return this.values();
    }

    [Symbol.iterator]() {
        return this.values();
    }

    forEach(fn) {
        const d = this.data;
        for (let i = 0; i < d.length; i++) {
            if (d[i]) {
                fn(i, i, this);
            }
        }
    }

    toSet() {
        return new Set(this.values());
    }
};

wpd.vision = (function() {
    // a Mask or a Set of indices -> Uint8Array
    function bytesOf(mask, width, height) {
        if (mask instanceof wpd.Mask) {
            return mask.data;
        }
        if (mask instanceof Uint8Array) {
            return mask;
        }
        const out = new Uint8Array(width * height);
        for (const i of mask) {
            if (i >= 0 && i < out.length) {
                out[i] = 1;
            }
        }
        return out;
    }

    function dims(mask, width, height) {
        return {
            w: mask && mask.width != null ? mask.width : width,
            h: mask && mask.height != null ? mask.height : height
        };
    }

    // Runs of set pixels down column x: [{a, b, center, weight}], a and b the
    // first and last row (inclusive), center the run's middle in pixel
    // coordinates ((a + b + 1) / 2), weight its length.
    function columnRuns(mask, x, width, height) {
        const {
            w,
            h
        } = dims(mask, width, height);
        const d = bytesOf(mask, w, h);
        const runs = [];
        let a = -1;
        for (let y = 0; y <= h; y++) {
            const on = y < h && d[y * w + x] === 1;
            if (on && a < 0) {
                a = y;
            } else if (!on && a >= 0) {
                runs.push({
                    a: a,
                    b: y - 1,
                    center: (a + y) / 2,
                    weight: y - a
                });
                a = -1;
            }
        }
        return runs;
    }

    // Runs of set pixels along row y (a and b are columns).
    function rowRuns(mask, y, width, height) {
        const {
            w,
            h
        } = dims(mask, width, height);
        const d = bytesOf(mask, w, h);
        const runs = [];
        let a = -1;
        const row = y * w;
        for (let x = 0; x <= w; x++) {
            const on = x < w && d[row + x] === 1;
            if (on && a < 0) {
                a = x;
            } else if (!on && a >= 0) {
                runs.push({
                    a: a,
                    b: x - 1,
                    center: (a + x) / 2,
                    weight: x - a
                });
                a = -1;
            }
        }
        return runs;
    }

    // Connected components (8- or 4-connected) by runs and union-find, in one
    // pass. Returns {labels: Int32Array (0 = background, else component
    // number), components: [{label, area, bbox: {x0, y0, x1, y1} (inclusive),
    // centroid: [x, y], cov: [sxx, sxy, syy]}]} with components in order of
    // their first pixel (row by row).
    function connectedComponents(mask, options) {
        const opts = options || {};
        const {
            w,
            h
        } = dims(mask, opts.width, opts.height);
        const d = bytesOf(mask, w, h);
        const conn = opts.connectivity === 4 ? 0 : 1;
        const parent = [0];
        const find = (i) => {
            while (parent[i] !== i) {
                parent[i] = parent[parent[i]];
                i = parent[i];
            }
            return i;
        };
        const union = (a, b) => {
            a = find(a);
            b = find(b);
            if (a !== b) {
                if (a < b) {
                    parent[b] = a;
                } else {
                    parent[a] = b;
                }
            }
        };
        const runLabel = [];
        let prev = [];
        for (let y = 0; y < h; y++) {
            const runs = [];
            let a = -1;
            const row = y * w;
            for (let x = 0; x <= w; x++) {
                const on = x < w && d[row + x] === 1;
                if (on && a < 0) {
                    a = x;
                } else if (!on && a >= 0) {
                    const r = {
                        y: y,
                        a: a,
                        b: x - 1,
                        label: 0
                    };
                    for (const p of prev) {
                        if (p.b + conn >= r.a && p.a - conn <= r.b) {
                            if (r.label === 0) {
                                r.label = p.label;
                            } else {
                                union(r.label, p.label);
                            }
                        }
                    }
                    if (r.label === 0) {
                        r.label = parent.length;
                        parent.push(r.label);
                    }
                    runs.push(r);
                    runLabel.push(r);
                    a = -1;
                }
            }
            prev = runs;
        }
        // compact labels in order of first appearance
        const labels = new Int32Array(w * h);
        const remap = new Map();
        const acc = [];
        for (const r of runLabel) {
            const root = find(r.label);
            let k = remap.get(root);
            if (k == null) {
                k = acc.length + 1;
                remap.set(root, k);
                acc.push({
                    label: k,
                    n: 0,
                    sx: 0,
                    sy: 0,
                    sxx: 0,
                    sxy: 0,
                    syy: 0,
                    x0: Infinity,
                    y0: Infinity,
                    x1: -Infinity,
                    y1: -Infinity
                });
            }
            const c = acc[k - 1];
            const n = r.b - r.a + 1;
            const cy = r.y + 0.5;
            // sums over x + 0.5 for x = a..b
            const sx = n * (r.a + r.b + 1) / 2;
            let sxx = 0;
            for (let x = r.a; x <= r.b; x++) {
                labels[r.y * w + x] = k;
                sxx += (x + 0.5) * (x + 0.5);
            }
            c.n += n;
            c.sx += sx;
            c.sy += n * cy;
            c.sxx += sxx;
            c.sxy += sx * cy;
            c.syy += n * cy * cy;
            c.x0 = Math.min(c.x0, r.a);
            c.x1 = Math.max(c.x1, r.b);
            c.y0 = Math.min(c.y0, r.y);
            c.y1 = Math.max(c.y1, r.y);
        }
        const components = acc.map(c => {
            const mx = c.sx / c.n,
                my = c.sy / c.n;
            return {
                label: c.label,
                area: c.n,
                bbox: {
                    x0: c.x0,
                    y0: c.y0,
                    x1: c.x1,
                    y1: c.y1
                },
                centroid: [mx, my],
                cov: [c.sxx / c.n - mx * mx, c.sxy / c.n - mx * my, c.syy / c.n - my * my]
            };
        });
        return {
            labels: labels,
            components: components
        };
    }

    // 1-D squared distance transform (Felzenszwalb & Huttenlocher) of f
    // (length n) into out, with scratch arrays v (Int32) and z (Float64).
    function edt1d(f, n, out, v, z) {
        let k = 0;
        v[0] = 0;
        z[0] = -Infinity;
        z[1] = Infinity;
        for (let q = 1; q < n; q++) {
            if (f[q] === Infinity) {
                continue;
            }
            if (f[v[k]] === Infinity) {
                v[k] = q;
                continue;
            }
            let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
            while (s <= z[k]) {
                k--;
                s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
            }
            k++;
            v[k] = q;
            z[k] = s;
            z[k + 1] = Infinity;
        }
        if (f[v[0]] === Infinity) {
            for (let q = 0; q < n; q++) {
                out[q] = Infinity;
            }
            return;
        }
        k = 0;
        for (let q = 0; q < n; q++) {
            while (z[k + 1] < q) {
                k++;
            }
            out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
        }
    }

    // Exact Euclidean distance transform. By default, every pixel's distance
    // to the nearest pixel outside the mask (0 outside; the stroke
    // half-width inside); with {to: 'mask'}, the distance to the nearest
    // mask pixel. Returns a Float32Array (Infinity when there is none).
    function distanceTransform(mask, options) {
        const opts = options || {};
        const {
            w,
            h
        } = dims(mask, opts.width, opts.height);
        const d = bytesOf(mask, w, h);
        const toMask = opts.to === 'mask';
        const grid = new Float64Array(w * h);
        for (let i = 0; i < w * h; i++) {
            const inside = d[i] === 1;
            // sources (distance 0) are the pixels we measure distance to
            grid[i] = (toMask ? inside : !inside) ? 0 : Infinity;
        }
        const n = Math.max(w, h);
        const f = new Float64Array(n),
            out = new Float64Array(n),
            v = new Int32Array(n),
            z = new Float64Array(n + 1);
        for (let x = 0; x < w; x++) {
            for (let y = 0; y < h; y++) {
                f[y] = grid[y * w + x];
            }
            edt1d(f, h, out, v, z);
            for (let y = 0; y < h; y++) {
                grid[y * w + x] = out[y];
            }
        }
        const res = new Float32Array(w * h);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                f[x] = grid[y * w + x];
            }
            edt1d(f, w, out, v, z);
            for (let x = 0; x < w; x++) {
                res[y * w + x] = Math.sqrt(out[x]);
            }
        }
        return res;
    }

    // The pixels within Euclidean distance r (an integer) of a set pixel of
    // the mask: a dilation by a disc, the same pixels as distanceTransform(
    // mask, {to: 'mask'}) <= r without the whole transform. The disc is a
    // stack of rows (half width k: the largest with k² + dy² <= r² at dy),
    // so a row of the result is the runs of the rows dy away widened by k.
    // Returns a Uint8Array.
    function dilateDisc(mask, r, options) {
        const opts = options || {};
        const {
            w,
            h
        } = dims(mask, opts.width, opts.height);
        const src = bytesOf(mask, w, h);
        const out = new Uint8Array(w * h);
        const half = [];
        for (let dy = 0; dy <= r; dy++) {
            let k = 0;
            while ((k + 1) * (k + 1) + dy * dy <= r * r) {
                k++;
            }
            half.push(k);
        }
        // the runs of each row: starts and ends (inclusive) from first[y]
        const first = new Int32Array(h + 1);
        let starts = [],
            ends = [];
        for (let y = 0; y < h; y++) {
            first[y] = starts.length;
            const row = y * w;
            let a = -1;
            for (let x = 0; x <= w; x++) {
                const on = x < w && src[row + x] !== 0;
                if (on && a < 0) {
                    a = x;
                } else if (!on && a >= 0) {
                    starts.push(a);
                    ends.push(x - 1);
                    a = -1;
                }
            }
        }
        first[h] = starts.length;
        starts = Int32Array.from(starts);
        ends = Int32Array.from(ends);
        for (let y = 0; y < h; y++) {
            const o = y * w;
            for (let dy = -r; dy <= r; dy++) {
                const yy = y + dy;
                if (yy < 0 || yy >= h) {
                    continue;
                }
                const k = half[Math.abs(dy)];
                for (let q = first[yy]; q < first[yy + 1]; q++) {
                    out.fill(1, o + Math.max(0, starts[q] - k), o + Math.min(w - 1, ends[q] + k) + 1);
                }
            }
        }
        return out;
    }

    // Zhang-Suen thinning to a one-pixel skeleton, then staircase pruning
    // (corner pixels whose two neighbours already touch). Returns a Mask.
    function skeleton(mask, options) {
        const opts = options || {};
        const {
            w,
            h
        } = dims(mask, opts.width, opts.height);
        const src = bytesOf(mask, w, h);
        const s = new Uint8Array(w * h);
        // the pixels still set, in index order (compacted after each pass):
        // a pass only looks at these, not at the whole image
        let n = 0;
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                if (src[y * w + x]) {
                    s[y * w + x] = 1;
                    n++;
                }
            }
        }
        const list = new Int32Array(n);
        n = 0;
        for (let i = 0; i < w * h; i++) {
            if (s[i]) {
                list[n++] = i;
            }
        }
        // neighbours p2..p9: N, NE, E, SE, S, SW, W, NW
        const off = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1];
        const del = new Int32Array(n);
        const maxPasses = opts.maxPasses != null ? opts.maxPasses : 200;
        let changed = true;
        let iter = 0;
        while (changed && iter < maxPasses) {
            iter++;
            changed = false;
            for (let pass = 0; pass < 2; pass++) {
                let nd = 0;
                for (let q = 0; q < n; q++) {
                    const i = list[q];
                    const p0 = s[i - w],
                        p1 = s[i - w + 1],
                        p2 = s[i + 1],
                        p3 = s[i + w + 1],
                        p4 = s[i + w],
                        p5 = s[i + w - 1],
                        p6 = s[i - 1],
                        p7 = s[i - w - 1];
                    const b = p0 + p1 + p2 + p3 + p4 + p5 + p6 + p7;
                    if (b < 2 || b > 6) {
                        continue;
                    }
                    // 0 → 1 transitions around the ring
                    const a = (!p0 & p1) + (!p1 & p2) + (!p2 & p3) + (!p3 & p4) +
                        (!p4 & p5) + (!p5 & p6) + (!p6 & p7) + (!p7 & p0);
                    if (a !== 1) {
                        continue;
                    }
                    // p2*p4*p6 and p4*p6*p8 (first pass) or p2*p4*p8 and
                    // p2*p6*p8 (second pass)
                    if (pass === 0 ? (p0 && p2 && p4) || (p2 && p4 && p6) :
                        (p0 && p2 && p6) || (p0 && p4 && p6)) {
                        continue;
                    }
                    del[nd++] = i;
                }
                if (nd > 0) {
                    for (let k = 0; k < nd; k++) {
                        s[del[k]] = 0;
                    }
                    let m = 0;
                    for (let q = 0; q < n; q++) {
                        if (s[list[q]]) {
                            list[m++] = list[q];
                        }
                    }
                    n = m;
                    changed = true;
                }
            }
        }
        // staircase pruning: a pixel whose only neighbours are two 4-neighbours
        // at a right angle (and maybe the diagonal between them)
        const pairs = [
            [0, 2, 1],
            [2, 4, 3],
            [4, 6, 5],
            [6, 0, 7]
        ];
        for (let q = 0; q < n; q++) {
            const i = list[q];
            if (!s[i]) {
                continue;
            }
            for (const [a, b, diag] of pairs) {
                if (!s[i + off[a]] || !s[i + off[b]]) {
                    continue;
                }
                let others = 0;
                for (let k = 0; k < 8; k++) {
                    if (k !== a && k !== b && k !== diag && s[i + off[k]]) {
                        others++;
                    }
                }
                if (others === 0) {
                    s[i] = 0;
                    break;
                }
            }
        }
        return new wpd.Mask(w, h, s);
    }

    const median = (values) => wpd.stats.median(values);

    // Weighted least-squares line y = slope * x + intercept through xs, ys
    // (ws: weights, or null for 1 each). opts.eps: the slope is 0 when the
    // determinant's size is at most eps (0: only when it is exactly 0).
    // Returns {slope, intercept, meanX, meanY, sw (sum of the weights)}.
    function linearFit(xs, ys, ws, opts) {
        const eps = opts && opts.eps != null ? opts.eps : 0;
        const n = xs.length;
        let sw = 0,
            sx = 0,
            sy = 0,
            sxx = 0,
            sxy = 0;
        for (let i = 0; i < n; i++) {
            const w = ws ? ws[i] : 1;
            sw += w;
            sx += w * xs[i];
            sy += w * ys[i];
            sxx += w * xs[i] * xs[i];
            sxy += w * xs[i] * ys[i];
        }
        const det = sw * sxx - sx * sx;
        const slope = Math.abs(det) > eps ? (sw * sxy - sx * sy) / det : 0;
        return {
            slope: slope,
            intercept: (sy - slope * sx) / sw,
            meanX: sx / sw,
            meanY: sy / sw,
            sw: sw
        };
    }

    // Total least-squares line through points [[x, y]] (the principal axis
    // of their scatter), pointing along (ux, uy) (its sign only).
    // Returns {px, py (the points' mean), dx, dy (unit direction)}.
    function fitLineTLS(pts, ux, uy) {
        let mx = 0,
            my = 0;
        pts.forEach((p) => {
            mx += p[0];
            my += p[1];
        });
        mx /= pts.length;
        my /= pts.length;
        let sxx = 0,
            syy = 0,
            sxy = 0;
        pts.forEach((p) => {
            sxx += (p[0] - mx) ** 2;
            syy += (p[1] - my) ** 2;
            sxy += (p[0] - mx) * (p[1] - my);
        });
        const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
        let dx = Math.cos(th),
            dy = Math.sin(th);
        if (dx * ux + dy * uy < 0) {
            dx = -dx;
            dy = -dy;
        }
        return {
            px: mx,
            py: my,
            dx: dx,
            dy: dy
        };
    }

    // Robust line y = slope * x + intercept (Huber loss, iteratively
    // reweighted least squares; the scale from the residuals' MAD).
    function huberFit(xs, ys, options) {
        const opts = options || {};
        const k = opts.k != null ? opts.k : 1.345;
        const n = xs.length;
        let wts = new Array(n).fill(1);
        let slope = 0,
            intercept = 0;
        for (let it = 0; it < (opts.iterations || 20); it++) {
            const f = linearFit(xs, ys, wts, {
                eps: 1e-12
            });
            const ns = f.slope;
            const ni = f.intercept;
            const done = Math.abs(ns - slope) < 1e-10 && Math.abs(ni - intercept) < 1e-10 && it > 0;
            slope = ns;
            intercept = ni;
            if (done) {
                break;
            }
            const res = xs.map((x, i) => ys[i] - (slope * x + intercept));
            const scale = wpd.tuning.madToSigma * median(res.map(Math.abs)) || 1e-9;
            wts = res.map(r => {
                const a = Math.abs(r) / scale;
                return a <= k ? 1 : k / a;
            });
        }
        const residuals = xs.map((x, i) => ys[i] - (slope * x + intercept));
        return {
            slope: slope,
            intercept: intercept,
            residuals: residuals
        };
    }

    // a seeded random generator (mulberry32) in [0, 1)
    function random(seed) {
        let a = seed >>> 0;
        return function() {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // The evenly spaced subset of `positions` (e.g. tick marks among glyph
    // edges): positions ~ offset + k * step within `tol`. Tries every pair
    // (or `samples` seeded random pairs when there are many) and up to
    // `maxSteps` steps between them; keeps the best score, inliers minus
    // `gapPenalty` (0.5) per empty slot between the first and last inlier
    // (so half the true step, which leaves every other slot empty, loses),
    // then the smallest residual; refined by least squares.
    // Returns {offset, step, inliers: [index], k: [k per inlier], rms} or
    // null.
    function ransac1D(positions, options) {
        const opts = options || {};
        const tol = opts.tol != null ? opts.tol : 1;
        const minStep = opts.minStep != null ? opts.minStep : 2 * tol;
        const maxSteps = opts.maxSteps || 4;
        const gapPenalty = opts.gapPenalty != null ? opts.gapPenalty : 0.5;
        const n = positions.length;
        if (n < 2) {
            return null;
        }
        const pairs = [];
        if (n * (n - 1) / 2 <= (opts.samples || 2000)) {
            for (let i = 0; i < n; i++) {
                for (let j = i + 1; j < n; j++) {
                    pairs.push([i, j]);
                }
            }
        } else {
            const rnd = random(opts.seed != null ? opts.seed : 1);
            for (let s = 0; s < (opts.samples || 2000); s++) {
                const i = Math.floor(rnd() * n);
                let j = Math.floor(rnd() * (n - 1));
                if (j >= i) {
                    j++;
                }
                pairs.push([i, j]);
            }
        }
        const score = (offset, step) => {
            const inl = [],
                ks = [];
            let err = 0,
                kmin = Infinity,
                kmax = -Infinity;
            const slots = new Set();
            for (let i = 0; i < n; i++) {
                const k = Math.round((positions[i] - offset) / step);
                const r = Math.abs(positions[i] - (offset + k * step));
                if (r <= tol) {
                    inl.push(i);
                    ks.push(k);
                    err += r * r;
                    slots.add(k);
                    kmin = Math.min(kmin, k);
                    kmax = Math.max(kmax, k);
                }
            }
            const empty = inl.length ? (kmax - kmin + 1) - slots.size : 0;
            return {
                inl: inl,
                ks: ks,
                err: err,
                score: inl.length - gapPenalty * empty
            };
        };
        let best = null;
        for (const [i, j] of pairs) {
            const span = Math.abs(positions[j] - positions[i]);
            for (let m = 1; m <= maxSteps; m++) {
                const step = span / m;
                if (step < minStep) {
                    break;
                }
                const s = score(positions[i], step);
                if (best == null || s.score > best.score + 1e-9 ||
                    (Math.abs(s.score - best.score) <= 1e-9 && s.err < best.err - 1e-9)) {
                    best = Object.assign(s, {
                        offset: positions[i],
                        step: step
                    });
                }
            }
        }
        if (best == null || best.inl.length < 2) {
            return null;
        }
        // least squares on the inliers: position = offset + k * step
        const fit = huberFit(best.ks, best.inl.map(i => positions[i]), {
            k: 1e9,
            iterations: 1
        });
        const k0 = Math.min.apply(null, best.ks);
        const rms = Math.sqrt(fit.residuals.reduce((s, r) => s + r * r, 0) / fit.residuals.length);
        return {
            offset: fit.intercept + k0 * fit.slope,
            step: fit.slope,
            inliers: best.inl,
            k: best.ks.map(k => k - k0),
            rms: rms
        };
    }

    return {
        bytesOf: bytesOf,
        columnRuns: columnRuns,
        rowRuns: rowRuns,
        connectedComponents: connectedComponents,
        distanceTransform: distanceTransform,
        dilateDisc: dilateDisc,
        skeleton: skeleton,
        linearFit: linearFit,
        fitLineTLS: fitLineTLS,
        huberFit: huberFit,
        ransac1D: ransac1D,
        median: median,
        random: random
    };
})();
