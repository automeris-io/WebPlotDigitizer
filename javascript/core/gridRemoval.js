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

// Grid removal (DOM-free).
//
// detect: the grid lines of a plot. The plot area comes from wpd.plotFrame
// (or opts.box), the paper from its commonest color. Every pixel gets a
// weight: how much of the grid color it holds over the paper (with
// opts.color), else how far it is from the paper. Horizontal and vertical
// lines are found separately: the tilt (scans, up to 3°) that makes the
// weights' projection sharpest, the projection's peaks as candidates, then
// along each candidate where it has ink (presence). A grid line runs across
// the plot area: present in nearly all of its stretches (dashed and dotted
// lines too), however little of it is ink, and straight (its middle does not
// wander: a curve's flat stretch does). Lines of one grid hold the same ink
// across (summed over the band) whatever their phase on the pixels, though a
// thin line between two rows looks lighter than one on a row: they are
// grouped by it, and the group's color is that of its line that shows it
// best. A line partly hidden (by a legend) is kept when it falls on the
// spacing of the others (even, or repeating with a period: log scales) and
// has their ink. Thick bands (bar edges, filled areas) are not lines. Lines
// far darker than the grid's color are axes (kept with keepFrame). Lines are
// major or minor by their strength (contrast × width).
//
// repair: the grid's pixels replaced, one set of parallel lines at a time.
// A pixel only grid color mixed with the paper is filled from the pixels
// either side of the line (across it: the shorter way out of the mask), so
// the paper's shade is kept and curves crossing the line join up, even in
// the grid's own color; any other pixel (a curve of another color on the
// line, a marker) is kept. Where a curve or text lies along the line (not
// crossing it), the pixel is seen through the line: divided by what the line
// alone is there (the same place across it, further along).
//
// The masks and colors are saved as the image edit (wpd.imageEdits), the
// repair is replayed by the pipeline's paint op.
wpd.gridRemoval = (function() {
    const MAX_ANGLE = 3;
    // the farthest a line's band reaches from its middle (px), the widest
    // band that is still a line
    const MAX_HALF = 6,
        MAX_WIDTH = 8;
    // stretches along a line for its presence
    const STRETCHES = 20;

    const dist = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

    // how much of `color` over `paper` a pixel holds: [a, residual], a the
    // share of the way from paper to color, residual the distance off it
    function mixOf(r, g, b, paper, color, most = 1) {
        const gr = color[0] - paper[0],
            gg = color[1] - paper[1],
            gb = color[2] - paper[2];
        const g2 = gr * gr + gg * gg + gb * gb;
        if (g2 < 1) {
            return [0, Infinity];
        }
        const dr = r - paper[0],
            dg = g - paper[1],
            db = b - paper[2];
        const a = (dr * gr + dg * gg + db * gb) / g2;
        const ac = Math.max(0, Math.min(most, a));
        const er = dr - ac * gr,
            eg = dg - ac * gg,
            eb = db - ac * gb;
        return [a, Math.sqrt(er * er + eg * eg + eb * eb)];
    }

    // the residual a grid pixel may have: anti-aliasing and compression
    const tolerance = (paper, color) => 20 + 0.15 * dist(paper, color);

    // the plot area: [x0, y0, x1, y1) and the test of a pixel being inside
    function plotArea(im, opts) {
        const W = im.width,
            H = im.height;
        if (opts.box) {
            const b = opts.box;
            const box = [Math.max(0, Math.floor(b.x0)), Math.max(0, Math.floor(b.y0)),
                Math.min(W, Math.ceil(b.x1)), Math.min(H, Math.ceil(b.y1))
            ];
            return {
                box,
                inside: () => true,
                frame: false
            };
        }
        const f = wpd.plotFrame ? wpd.plotFrame.detect(im) : null;
        if (f == null) {
            return {
                box: panel(im) || [0, 0, W, H],
                inside: () => true,
                frame: false
            };
        }
        // tilted frames: the box around the area's corners, pixels inside it
        const xs = f.corners.map((c) => c[0]),
            ys = f.corners.map((c) => c[1]);
        let box = [Math.max(0, Math.floor(Math.min(...xs))), Math.max(0, Math.floor(Math.min(...ys))),
            Math.min(W, Math.ceil(Math.max(...xs))), Math.min(H, Math.ceil(Math.max(...ys)))
        ];
        let inside = (x, y) => f.contains(x + 0.5, y + 0.5);
        if (f.kind === 'grid') {
            // the outermost grid lines frame it: take them in
            box = [Math.max(0, box[0] - 4), Math.max(0, box[1] - 4), Math.min(W, box[2] + 4), Math.min(H, box[3] + 4)];
            inside = () => true;
        }
        return {
            box,
            inside,
            frame: f.kind !== 'grid'
        };
    }

    // a plot area filled with its own color (ggplot's gray panel): the rows
    // and columns mostly of the color in the middle of the image, when it
    // isn't the page's
    function panel(im) {
        const W = im.width,
            H = im.height;
        const page = wpd.colorUtils.paperColor(im);
        const inner = wpd.colorUtils.paperColor(im, {
            rect: [Math.floor(W / 4), Math.floor(H / 4), Math.ceil(3 * W / 4), Math.ceil(3 * H / 4)],
            area: true,
            step: Math.max(1, Math.floor(Math.sqrt(W * H / 160000))),
            method: 'mode'
        });
        if (dist(page, inner) < 10) {
            return null;
        }
        const rows = new Uint32Array(H),
            cols = new Uint32Array(W);
        const d = im.data;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const k = (y * W + x) * 4;
                if (Math.abs(d[k] - inner[0]) + Math.abs(d[k + 1] - inner[1]) + Math.abs(d[k + 2] - inner[2]) <= 15) {
                    rows[y]++;
                    cols[x]++;
                }
            }
        }
        const span = (counts, n, other) => {
            let lo = -1,
                hi = -1;
            for (let i = 0; i < n; i++) {
                if (counts[i] >= 0.3 * other) {
                    if (lo < 0) {
                        lo = i;
                    }
                    hi = i;
                }
            }
            return lo < 0 ? null : [lo, hi + 1];
        };
        const ys = span(rows, H, W),
            xs = span(cols, W, H);
        if (ys == null || xs == null || (xs[1] - xs[0]) * (ys[1] - ys[0]) < 0.1 * W * H) {
            return null;
        }
        return [xs[0], ys[0], xs[1], ys[1]];
    }

    // The paper under each pixel of the box (3 bytes per pixel): the
    // commonest color of each 16 px block (thin lines never are), blended
    // between the four nearest blocks when they agree (shading, gradients),
    // else the block color nearest the pixel's (the edge of a bar or panel).
    const BLOCK = 16;

    function localPaper(im, box) {
        const [x0, y0, x1, y1] = box;
        const bw = x1 - x0,
            bh = y1 - y0;
        const nx = Math.ceil(bw / BLOCK),
            ny = Math.ceil(bh / BLOCK);
        const modes = new Float32Array(nx * ny * 3);
        const d = im.data,
            W = im.width;
        const counts = new Map();
        for (let by = 0; by < ny; by++) {
            for (let bx = 0; bx < nx; bx++) {
                counts.clear();
                let bestKey = -1,
                    bestN = 0;
                for (let y = y0 + by * BLOCK; y < Math.min(y1, y0 + (by + 1) * BLOCK); y++) {
                    for (let x = x0 + bx * BLOCK; x < Math.min(x1, x0 + (bx + 1) * BLOCK); x++) {
                        const k = (y * W + x) * 4;
                        const key = ((d[k] >> 3) << 10) | ((d[k + 1] >> 3) << 5) | (d[k + 2] >> 3);
                        const n = (counts.get(key) || 0) + 1;
                        counts.set(key, n);
                        if (n > bestN) {
                            bestN = n;
                            bestKey = key;
                        }
                    }
                }
                // the mean of the commonest bin's pixels
                let r = 0,
                    g = 0,
                    b = 0,
                    n = 0;
                for (let y = y0 + by * BLOCK; y < Math.min(y1, y0 + (by + 1) * BLOCK); y++) {
                    for (let x = x0 + bx * BLOCK; x < Math.min(x1, x0 + (bx + 1) * BLOCK); x++) {
                        const k = (y * W + x) * 4;
                        if ((((d[k] >> 3) << 10) | ((d[k + 1] >> 3) << 5) | (d[k + 2] >> 3)) === bestKey) {
                            r += d[k];
                            g += d[k + 1];
                            b += d[k + 2];
                            n++;
                        }
                    }
                }
                const o = (by * nx + bx) * 3;
                modes[o] = r / n;
                modes[o + 1] = g / n;
                modes[o + 2] = b / n;
            }
        }
        const out = new Uint8ClampedArray(bw * bh * 3);
        const blockAt = (bx, by) => (Math.max(0, Math.min(ny - 1, by)) * nx + Math.max(0, Math.min(nx - 1, bx))) * 3;
        // per cell between four block middles: whether they agree
        const agree = new Uint8Array((nx + 1) * (ny + 1));
        for (let j = -1; j < ny; j++) {
            for (let i = -1; i < nx; i++) {
                const c = [blockAt(i, j), blockAt(i + 1, j), blockAt(i, j + 1), blockAt(i + 1, j + 1)];
                let spread = 0;
                for (let q = 1; q < 4; q++) {
                    spread = Math.max(spread, Math.sqrt((modes[c[0]] - modes[c[q]]) ** 2 + (modes[c[0] + 1] - modes[c[q] + 1]) ** 2 +
                        (modes[c[0] + 2] - modes[c[q] + 2]) ** 2));
                }
                agree[(j + 1) * (nx + 1) + (i + 1)] = spread < 24 ? 1 : 0;
            }
        }
        for (let y = y0; y < y1; y++) {
            const fy = (y - y0 + 0.5) / BLOCK - 0.5;
            const by = Math.floor(fy),
                ty = fy - by;
            for (let x = x0; x < x1; x++) {
                const fx = (x - x0 + 0.5) / BLOCK - 0.5;
                const bx = Math.floor(fx),
                    tx = fx - bx;
                const c00 = blockAt(bx, by),
                    c10 = blockAt(bx + 1, by),
                    c01 = blockAt(bx, by + 1),
                    c11 = blockAt(bx + 1, by + 1);
                const o = ((y - y0) * bw + (x - x0)) * 3;
                if (agree[(by + 1) * (nx + 1) + (bx + 1)]) {
                    for (let c = 0; c < 3; c++) {
                        out[o + c] = (modes[c00 + c] * (1 - tx) + modes[c10 + c] * tx) * (1 - ty) +
                            (modes[c01 + c] * (1 - tx) + modes[c11 + c] * tx) * ty;
                    }
                } else {
                    const k = (y * W + x) * 4;
                    let near = c00,
                        nearD = Infinity;
                    for (const q of [c00, c10, c01, c11]) {
                        const dq = (modes[q] - d[k]) ** 2 + (modes[q + 1] - d[k + 1]) ** 2 + (modes[q + 2] - d[k + 2]) ** 2;
                        if (dq < nearD) {
                            nearD = dq;
                            near = q;
                        }
                    }
                    out[o] = modes[near];
                    out[o + 1] = modes[near + 1];
                    out[o + 2] = modes[near + 2];
                }
            }
        }
        return out;
    }

    // per pixel of the box: how much grid ink it holds (0..1), over the
    // paper under it. Without a color, ink is what stands out from the paper
    // by more than its grain (noise: from the median distance, which is the
    // paper's)
    function weights(im, box, papers, color) {
        const [x0, y0, x1, y1] = box;
        const bw = x1 - x0,
            bh = y1 - y0;
        const w = new Float32Array(bw * bh);
        const d = im.data,
            W = im.width;
        const paper = [0, 0, 0];
        const e = new Float32Array(bw * bh);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const k = (y * W + x) * 4;
                const i = (y - y0) * bw + (x - x0);
                e[i] = Math.sqrt((d[k] - papers[i * 3]) ** 2 + (d[k + 1] - papers[i * 3 + 1]) ** 2 + (d[k + 2] - papers[i * 3 + 2]) ** 2);
            }
        }
        const sample = [];
        for (let i = 0; i < e.length; i += Math.max(1, Math.floor(e.length / 20000))) {
            sample.push(e[i]);
        }
        const grain = wpd.stats.median(sample, {
            empty: 0
        });
        const minInk = Math.max(6, 3 * grain);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const k = (y * W + x) * 4;
                const i = (y - y0) * bw + (x - x0);
                let v;
                if (color) {
                    paper[0] = papers[i * 3];
                    paper[1] = papers[i * 3 + 1];
                    paper[2] = papers[i * 3 + 2];
                    const [a, res] = mixOf(d[k], d[k + 1], d[k + 2], paper, color);
                    v = a >= 0.12 && res <= tolerance(paper, color) + 2 * grain ? Math.min(1, a) : 0;
                } else {
                    v = e[i] < minInk ? 0 : Math.min(1, e[i] / 60);
                }
                w[i] = v;
            }
        }
        return w;
    }

    // Lines of one direction. horizontal: u = x along the line, v = y.
    function linesOf(im, area, w, papers, paper, horizontal) {
        const [x0, y0, x1, y1] = area.box;
        const bw = x1 - x0;
        const u0 = horizontal ? x0 : y0,
            u1 = horizontal ? x1 : y1;
        const v0 = horizontal ? y0 : x0,
            v1 = horizontal ? y1 : x1;
        const len = u1 - u0,
            uc = (u0 + u1) / 2;
        const wAt = (u, v) => {
            if (u < u0 || u >= u1 || v < v0 || v >= v1) {
                return 0;
            }
            return horizontal ? w[(v - y0) * bw + (u - x0)] : w[(u - y0) * bw + (v - x0)];
        };
        // under something else (a bar, a filled legend): the paper here is
        // not the plot's
        const covered = (u, v) => {
            if (u < u0 || u >= u1 || v < v0 || v >= v1) {
                return false;
            }
            const i = 3 * (horizontal ? (v - y0) * bw + (u - x0) : (u - y0) * bw + (v - x0));
            return Math.abs(papers[i] - paper[0]) + Math.abs(papers[i + 1] - paper[1]) + Math.abs(papers[i + 2] - paper[2]) > 45;
        };
        if (len < 20 || v1 - v0 < 5) {
            return [];
        }

        // ink pixels (a sample of them on large images)
        const pts = [];
        for (let v = v0; v < v1; v++) {
            for (let u = u0; u < u1; u++) {
                const val = wAt(u, v);
                if (val > 0.05) {
                    pts.push(u + 0.5 - uc, v + 0.5, val);
                }
            }
        }
        const stride = Math.max(1, Math.floor(pts.length / 3 / 80000)) * 3;
        const nBins = v1 - v0 + 2 * Math.ceil(len * Math.tan(MAX_ANGLE * Math.PI / 180)) + 4;
        const off = Math.ceil(len * Math.tan(MAX_ANGLE * Math.PI / 180)) + 2 - v0;
        const hist = new Float64Array(nBins);
        // the projection along slope, 1 px bins split linearly
        const project = (slope, all) => {
            hist.fill(0);
            const step = all ? 3 : stride;
            for (let i = 0; i < pts.length; i += step) {
                const t = pts[i + 1] - pts[i] * slope + off - 0.5;
                const b = Math.floor(t),
                    f = t - b;
                if (b >= 0 && b + 1 < nBins) {
                    hist[b] += pts[i + 2] * (1 - f);
                    hist[b + 1] += pts[i + 2] * f;
                }
            }
            let s = 0;
            for (let b = 0; b < nBins; b++) {
                s += hist[b] * hist[b];
            }
            return s;
        };
        // the tilt: the sharpest projection, then finer around it
        let best = 0,
            bestScore = -1;
        for (let a = -MAX_ANGLE; a <= MAX_ANGLE + 1e-9; a += 0.1) {
            const sc = project(Math.tan(a * Math.PI / 180));
            if (sc > bestScore * 1.0001) {
                bestScore = sc;
                best = a;
            }
        }
        const coarse = best;
        for (let a = coarse - 0.1; a <= coarse + 0.1 + 1e-9; a += 0.02) {
            const sc = project(Math.tan(a * Math.PI / 180));
            if (sc > bestScore * 1.0001) {
                bestScore = sc;
                best = a;
            }
        }
        const slope = Math.tan(best * Math.PI / 180);
        project(slope, true);

        // candidates: peaks of the projection (bin b's middle is at v = b - off + 0.5)
        const cands = [];
        for (let b = 1; b + 1 < nBins; b++) {
            if (hist[b] >= 0.04 * len && hist[b] >= hist[b - 1] && hist[b] > hist[b + 1]) {
                let s = 0,
                    sv = 0;
                for (let k = b - 1; k <= b + 1; k++) {
                    s += hist[k];
                    sv += hist[k] * (k - off + 0.5);
                }
                cands.push({
                    c: sv / s,
                    votes: hist[b]
                });
            }
        }

        // the strongest candidates (noise and curves make many weak ones)
        cands.sort((a, b) => b.votes - a.votes);
        cands.length = Math.min(cands.length, 200);
        // positions along the line: every one up to ~800 of them
        const us = Math.max(1, Math.floor(len / 800));
        // thin bands only (a band reaching into a curve or a filled area is
        // not a line), the better line of two at the same place
        const measured = cands.map((c) => measure(c.c)).filter((l) => l != null && 2 * l.half <= MAX_WIDTH + 1 && l.width <= MAX_WIDTH)
            .sort((a, b) => b.coverage * b.spread - a.coverage * a.spread);
        const lines = [];
        for (const line of measured) {
            if (!lines.some((l) => Math.abs(l.c - line.c) < Math.max(2, l.half + line.half))) {
                lines.push(line);
            }
        }
        return lines.sort((a, b) => a.c - b.c);

        // a candidate's band across (middle, half width, ink width), then
        // its presence along it and its color
        function measure(c0) {
            const at = (u) => c0 + (u + 0.5 - uc) * slope;
            // across: the weight per quarter pixel of offset, a mean of all
            // positions but the top 15 % (a curve touching the line for a
            // stretch, lines crossing it, are not the line)
            const NB = 4 * (2 * MAX_HALF + 2);
            const vals = Array.from({
                length: NB
            }, () => []);
            for (let u = u0; u < u1; u += us) {
                const vc = at(u);
                for (let v = Math.floor(vc - MAX_HALF - 1); v <= Math.ceil(vc + MAX_HALF + 1); v++) {
                    const bin = Math.floor((v + 0.5 - vc + MAX_HALF + 1) * 4);
                    if (bin >= 0 && bin < NB) {
                        vals[bin].push(wAt(u, v));
                    }
                }
            }
            const cnt = vals.map((v) => v.length);
            const raw = vals.map((v) => {
                if (v.length === 0) {
                    return 0;
                }
                v.sort((a, b) => a - b);
                const n = Math.max(1, Math.floor(0.85 * v.length));
                let t = 0;
                for (let i = 0; i < n; i++) {
                    t += v[i];
                }
                return t / n;
            });
            // less the floor every offset has (lines across this one, a
            // curve passing): the lower quartile of the offsets 3 px or more
            // out (lines close beside it are above it)
            const outer = [];
            for (let i = 0; i < NB; i++) {
                if (cnt[i] && Math.abs((i + 0.5) / 4 - MAX_HALF - 1) >= 3) {
                    outer.push(raw[i]);
                }
            }
            const floor = outer.length ? wpd.stats.quantile(outer, 0.25) : 0;
            const prof = raw.map((v) => Math.max(0, v - floor));
            // the band: offsets where the mean weight is a fair share of its
            // peak near the middle, its centroid the line's middle (bins no
            // pixel fell in are passed over: on an untilted line every pixel
            // has the same offsets)
            const mid = Math.floor((MAX_HALF + 1) * 4);
            let top = -1;
            for (let i = mid - 6; i <= mid + 6; i++) {
                if (cnt[i] && (top < 0 || prof[i] > prof[top])) {
                    top = i;
                }
            }
            if (top < 0 || prof[top] <= 0) {
                return null;
            }
            const pk = prof[top];
            // (out to where it falls below a fifth of the peak or rises
            // again: something else beside the line)
            const grow = (from, dir) => {
                let edge = from;
                for (let i = from + dir; i >= 0 && i < NB; i += dir) {
                    if (!cnt[i]) {
                        continue;
                    }
                    if (prof[i] < 0.2 * pk || prof[i] > prof[edge] * 1.15 + 1e-6) {
                        break;
                    }
                    edge = i;
                }
                return edge;
            };
            const lo = grow(top, -1),
                hi = grow(top, 1);
            let s = 0,
                so = 0;
            for (let i = lo; i <= hi; i++) {
                s += prof[i];
                so += prof[i] * ((i + 0.5) / 4 - MAX_HALF - 1);
            }
            const shift = so / s;
            const half = Math.max(Math.abs((lo / 4 - MAX_HALF - 1) - shift), Math.abs(((hi + 1) / 4 - MAX_HALF - 1) - shift));
            const c = c0 + shift;

            // along: the strongest ink in the band at each position; where
            // the ink goes on across the band on both sides (a line or curve
            // crossing, a filled area), or the line is under something, the
            // position tells nothing
            const reach = Math.max(1, half + 0.5);
            const peak = new Float32Array(len);
            const crossing = new Uint8Array(len);
            for (let u = u0; u < u1; u += us) {
                const vc = c + (u + 0.5 - uc) * slope;
                let m = 0;
                for (let v = Math.floor(vc - reach - 0.5); v <= Math.ceil(vc + reach); v++) {
                    if (Math.abs(v + 0.5 - vc) <= reach) {
                        m = Math.max(m, wAt(u, v));
                    }
                }
                // ink all the way out from the band (not a line beside it)
                const side = (dir) => {
                    let o = Infinity;
                    for (let k = 0.5; k <= 2.5; k += 1) {
                        o = Math.min(o, wAt(u, Math.floor(vc + dir * (reach + k))));
                    }
                    return o;
                };
                peak[u - u0] = m;
                if ((m > 0 && Math.min(side(-1), side(1)) >= 0.5 * m) || covered(u, Math.floor(vc))) {
                    crossing[u - u0] = 1;
                }
            }
            const open = [];
            for (let i = 0; i < len; i += us) {
                if (!crossing[i]) {
                    open.push(peak[i]);
                }
            }
            if (open.length < 0.15 * Math.ceil(len / us)) {
                return null;
            }
            open.sort((a, b) => a - b);
            const strong = open[Math.floor(0.9 * (open.length - 1))];
            if (strong < 0.08) {
                return null;
            }
            const thr = Math.max(0.06, 0.35 * strong);
            let present = 0;
            const stretch = new Uint32Array(STRETCHES);
            const per = new Uint32Array(STRETCHES);
            for (let i = 0; i < len; i += us) {
                if (crossing[i]) {
                    continue;
                }
                const k = Math.min(STRETCHES - 1, Math.floor(i * STRETCHES / len));
                per[k]++;
                if (peak[i] >= thr) {
                    present++;
                    stretch[k]++;
                }
            }
            let spread = 0;
            for (let k = 0; k < STRETCHES; k++) {
                if (per[k] === 0 || stretch[k] >= Math.max(1, 0.12 * per[k])) {
                    spread++;
                }
            }
            const coverage = present / open.length;
            // the ink across: the weights summed over the band where present
            const width = s / 4 / Math.max(1e-9, coverage);
            // the color: per position with ink, its strongest pixel; the
            // median of those (what the line is along most of it, not a
            // curve lying on it for a stretch)
            const strongPx = [],
                inkSums = [];
            const centers = Array.from({
                length: STRETCHES
            }, () => []);
            const dd = im.data,
                W = im.width;
            for (let u = u0; u < u1; u += us) {
                if (crossing[u - u0] || peak[u - u0] < thr) {
                    continue;
                }
                const vc = c + (u + 0.5 - uc) * slope;
                let bestV = null,
                    bestW = -1;
                const sum = [0, 0, 0];
                let sw = 0,
                    swo = 0;
                for (let v = Math.floor(vc - reach - 0.5); v <= Math.ceil(vc + reach); v++) {
                    if (Math.abs(v + 0.5 - vc) > reach || v < v0 || v >= v1) {
                        continue;
                    }
                    const wv = wAt(u, v);
                    if (wv > bestW) {
                        bestW = wv;
                        bestV = v;
                    }
                    sw += wv;
                    swo += wv * (v + 0.5 - vc);
                    const x = horizontal ? u : v,
                        y = horizontal ? v : u;
                    const k = (y * W + x) * 4,
                        i = 3 * ((y - y0) * bw + (x - x0));
                    for (let ch = 0; ch < 3; ch++) {
                        sum[ch] += dd[k + ch] - papers[i + ch];
                    }
                }
                const x = horizontal ? u : bestV,
                    y = horizontal ? bestV : u;
                const k = (y * W + x) * 4;
                strongPx.push([dd[k], dd[k + 1], dd[k + 2]]);
                inkSums.push(sum);
                const kk = Math.min(STRETCHES - 1, Math.floor((u - u0) * STRETCHES / len));
                if (sw > 0) {
                    centers[kk].push(swo / sw);
                }
            }
            if (strongPx.length === 0) {
                return null;
            }
            // the median of those, then as strong as the strongest tenth of
            // them (a thin anti-aliased line never shows its full color)
            const med = [0, 1, 2].map((ch) => wpd.stats.median(strongPx.map((p) => p[ch]), {
                upper: true
            }));
            const shares = [];
            for (const p of strongPx) {
                const [a, res] = mixOf(p[0], p[1], p[2], paper, med);
                if (res <= tolerance(paper, med)) {
                    shares.push(a);
                }
            }
            shares.sort((a, b) => a - b);
            const full = shares.length ? Math.max(1, shares[Math.floor(0.9 * (shares.length - 1))]) : 1;
            const color = [0, 1, 2].map((ch) => Math.max(0, Math.min(255, Math.round(paper[ch] + full * (med[ch] - paper[ch])))));
            // the ink across the line per unit of length (whatever its
            // phase on the pixels: the same for every line of one grid), and
            // how far its middle wanders along it (a curve's flat stretch)
            const ink = [0, 1, 2].map((ch) => wpd.stats.median(inkSums.map((p) => p[ch])));
            const offs = centers.filter((cs) => cs.length).map((cs) => Math.abs(wpd.stats.median(cs)));
            const wobble = offs.length ? wpd.stats.median(offs) : 0;
            return {
                c,
                ink,
                wobble,
                slope,
                angle: best,
                half,
                width,
                coverage,
                spread: spread / STRETCHES,
                color,
                horizontal
            };
        }
    }

    // keep the lines that are the grid
    function choose(lines, area, paper, opts) {
        const [x0, y0, x1, y1] = area.box;
        // straight lines only (a curve's flat stretch wanders across)
        const thin = lines.filter((l) => l.wobble <= 0.6);
        // lines of one grid hold the same ink across, whatever their phase
        // on the pixels (a thin line between two rows shows a lighter
        // color than one on a row); a grid's color is that of its line
        // that shows it best (darkest), or of its ink when none of them
        // does (all thinner than a pixel)
        const inkLen = (l) => Math.sqrt(l.ink[0] ** 2 + l.ink[1] ** 2 + l.ink[2] ** 2);
        const sameInk = (a, b, tol) => dist(a.ink, b.ink) <= tol * Math.max(inkLen(a), inkLen(b));
        const isSolid = (l) => l.spread >= 0.85 && l.coverage >= 0.2;
        const groups = [];
        for (const l of thin.filter(isSolid).sort((a, b) => b.coverage * b.spread - a.coverage * a.spread)) {
            const g = groups.find((g) => sameInk(g[0], l, 0.12));
            if (g) {
                g.push(l);
            } else {
                groups.push([l]);
            }
        }
        for (const g of groups) {
            if (g.length < 2) {
                continue;
            }
            const best = g.reduce((a, b) => (dist(b.color, paper) > dist(a.color, paper) ? b : a));
            let color = best.color;
            const thinner = g.every((l) => l.half <= 0.8);
            if (thinner && dist(best.color, paper) < 0.7 * inkLen(best)) {
                color = [0, 1, 2].map((ch) => Math.max(0, Math.min(255, Math.round(paper[ch] + best.ink[ch]))));
            }
            for (const l of g) {
                l.seen = l.color;
                l.color = color.slice();
                l.grouped = true;
            }
        }
        const solid = thin.filter(isSolid);
        // the grids: groups of two or more whole lines
        const grids = groups.filter((g) => g.length >= 2);
        // the even spacing of the solid lines, per direction
        const fits = [true, false].map((h) => {
            const same = solid.filter((s) => s.horizontal === h).map((s) => s.c).sort((a, b) => a - b);
            const fit = same.length >= 3 ? wpd.vision.ransac1D(same, {
                tol: 1.5,
                maxSteps: 8
            }) : null;
            return fit != null && fit.inliers.length >= 3 ? fit : null;
        });
        // uneven spacing (log scales): the period the whole lines repeat
        // at (a decade), the shift that lands most of them on others
        const periods = [true, false].map((h) => {
            const same = solid.filter((s) => s.horizontal === h).map((s) => s.c).sort((a, b) => a - b);
            const hits = (P) => same.filter((c) => same.some((o) => Math.abs(o - c - P) <= 1.5)).length;
            let best = null,
                bestHits = 2;
            for (let i = 0; i < same.length; i++) {
                for (let j = i + 1; j < same.length; j++) {
                    const P = same[j] - same[i];
                    const n = hits(P);
                    // (the shortest of equally good ones: not twice it)
                    if (P >= 8 && (n > bestHits || (n === bestHits && best != null && P < best.P))) {
                        bestHits = n;
                        best = {
                            P,
                            same
                        };
                    }
                }
            }
            // a pattern: every line but the last period's lands on another
            return best != null && bestHits >= 0.5 * same.length ? best : null;
        });
        const onPeriod = (l) => {
            const p = periods[l.horizontal ? 0 : 1];
            if (p == null) {
                return false;
            }
            for (let k = -6; k <= 6; k++) {
                if (k !== 0 && p.same.some((o) => Math.abs(o - (l.c + k * p.P)) <= 1.5)) {
                    return true;
                }
            }
            return false;
        };
        const onSpacing = (l) => {
            const fit = fits[l.horizontal ? 0 : 1];
            if (onPeriod(l)) {
                return true;
            }
            if (fit == null) {
                return false;
            }
            const k = Math.round((l.c - fit.offset) / fit.step);
            // half spacing too (minor lines between major ones)
            const kh = Math.round(2 * (l.c - fit.offset) / fit.step);
            return Math.abs(fit.offset + k * fit.step - l.c) <= 2 || Math.abs(fit.offset + kh * fit.step / 2 - l.c) <= 2;
        };
        // a line partly hidden: straight, on the spacing and with the ink
        // of the whole lines
        const wobbles = solid.map((l) => l.wobble);
        const maxWobble = Math.max(0.3, 3 * wpd.stats.median(wobbles, {
            empty: 0
        }));
        const partial = (l) => {
            if (l.spread < 0.3 || l.coverage < 0.12 || l.wobble > maxWobble || !onSpacing(l)) {
                return false;
            }
            const g = grids.find((g) => g.some((s) => sameInk(s, l, 0.2)));
            if (g) {
                l.color = g[0].color.slice();
            }
            return g != null;
        };
        let chosen = thin.filter((l) => isSolid(l) || partial(l));
        // the frame's own lines at the edges of the area
        if (area.frame && opts.keepFrame !== false) {
            chosen = chosen.filter((l) => {
                const lo = l.horizontal ? y0 : x0,
                    hi = l.horizontal ? y1 : x1;
                return l.c - lo > l.half + 2 && hi - l.c > l.half + 2;
            });
        }
        if (chosen.length === 0) {
            return [];
        }
        // the grid's colors: of its clearly whole lines; a line far from
        // all of them (a flat stretch of a curve) is not the grid's
        if (!opts.color) {
            const whole = chosen.filter((l) => l.spread >= 0.95 && l.coverage >= 0.6);
            const refs = [];
            for (const l of whole.length ? whole : chosen) {
                if (!refs.some((r) => dist(r, l.color) < 24)) {
                    refs.push(l.color);
                }
            }
            chosen = chosen.filter((l) => refs.some((r) => dist(r, l.color) <= 60));
        }
        // the grid's color: of the most lines; far darker ones are axes
        const lum = (c) => wpd.colorUtils.luma(c[0], c[1], c[2]);
        const ref = chosen.slice().sort((a, b) => b.coverage * b.spread - a.coverage * a.spread);
        const gridColor = [0, 1, 2].map((ch) => wpd.stats.median(ref.map((l) => l.color[ch]), {
            upper: true
        }));
        if (opts.keepFrame !== false && !opts.color) {
            chosen = chosen.filter((l) => !(dist(l.color, gridColor) > 80 && lum(l.color) < lum(gridColor) - 60 &&
                lum(l.color) < 100));
        }
        // a lone line is no grid (a reference line, a curve's flat stretch),
        // unless lines of its color run the other way
        // (a line with the ink of no other is alike by color only on the
        // grid's spacing: a curve straight across in the grid's color is
        // thicker or thinner; and a thin line's color depends on its phase)
        const near = (a, b) => dist(a, b) <= 40;
        const alike = (l, others) => others.filter((o) => sameInk(o, l, 0.15) ||
            ((l.grouped || onSpacing(l)) && (near(o.color, l.color) || near(o.seen || o.color, l.seen || l.color)))).length;
        const hs = chosen.filter((l) => l.horizontal),
            vs = chosen.filter((l) => !l.horizontal);
        chosen = chosen.filter((l) => {
            const same = l.horizontal ? hs : vs,
                other = l.horizontal ? vs : hs;
            return alike(l, same) >= 2 || alike(l, other) >= 2;
        });
        if (chosen.length === 0) {
            return [];
        }
        // major and minor: by strength, split at the largest jump
        const strength = (l) => dist(l.color, paper) * Math.max(0.5, l.width);
        const st = chosen.map(strength).sort((a, b) => a - b);
        let cut = -Infinity;
        let gap = 1.4;
        for (let i = 1; i < st.length; i++) {
            if (st[i] / Math.max(1e-9, st[i - 1]) > gap) {
                gap = st[i] / st[i - 1];
                cut = st[i];
            }
        }
        for (const l of chosen) {
            l.kind = strength(l) < cut ? 'minor' : 'major';
        }
        return chosen;
    }

    // Find the grid. opts: box ({x0, y0, x1, y1}: the plot area, else
    // wpd.plotFrame's), color ([r, g, b]: the grid's, else any ink),
    // horizontal/vertical (false: leave those out), keepFrame (true: leave
    // the frame and axes). Returns {box, paper, color, lines: [{horizontal,
    // c (the middle at the box's middle), slope, angle, half, width,
    // coverage, spread, color (its grid's), ink (summed across the line,
    // per channel, less the paper), wobble (px), kind}]}.
    function detect(imageData, opts) {
        opts = opts || {};
        const area = plotArea(imageData, opts);
        const [x0, y0, x1, y1] = area.box;
        const paper = opts.paper || wpd.colorUtils.paperColor(imageData, {
            rect: [x0, y0, x1, y1],
            area: true,
            step: Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 40000)))
        });
        const papers = localPaper(imageData, area.box);
        const w = weights(imageData, area.box, papers, opts.color);
        let lines = [];
        if (opts.horizontal !== false) {
            lines = lines.concat(linesOf(imageData, area, w, papers, paper, true));
        }
        if (opts.vertical !== false) {
            lines = lines.concat(linesOf(imageData, area, w, papers, paper, false));
        }
        lines = choose(lines, area, paper, opts);
        // the grid's colors, alike ones as the strongest of them (a pixel
        // may be a fainter mix of it)
        const colors = [];
        for (const l of lines) {
            const c = opts.color || l.color;
            const same = colors.findIndex((k) => dist(k, c) < 12);
            if (same < 0) {
                colors.push(c.slice());
            } else if (dist(c, paper) > dist(colors[same], paper)) {
                colors[same] = c.slice();
            }
        }
        return {
            box: {
                x0,
                y0,
                x1,
                y1
            },
            inside: area.inside,
            paper,
            colors,
            lines
        };
    }

    // The pixels to repair: two Sets (horizontal lines, vertical lines) of
    // pixel indices, each line's band and a pixel of margin, inside the area.
    function masks(width, height, found, lines) {
        lines = lines || found.lines;
        const out = [new Set(), new Set()];
        const {
            x0,
            y0,
            x1,
            y1
        } = found.box;
        const inside = found.inside || (() => true);
        for (const l of lines) {
            const set = out[l.horizontal ? 0 : 1];
            const reach = l.half + 0.75;
            const u0 = l.horizontal ? x0 : y0,
                u1 = l.horizontal ? x1 : y1;
            const uc = (u0 + u1) / 2;
            for (let u = u0; u < u1; u++) {
                const vc = l.c + (u + 0.5 - uc) * l.slope;
                for (let v = Math.floor(vc - reach - 0.5); v <= Math.ceil(vc + reach); v++) {
                    if (Math.abs(v + 0.5 - vc) > reach) {
                        continue;
                    }
                    const x = l.horizontal ? u : v,
                        y = l.horizontal ? v : u;
                    if (x < x0 || x >= x1 || y < y0 || y >= y1 || x < 0 || y < 0 || x >= width || y >= height ||
                        !inside(x, y)) {
                        continue;
                    }
                    set.add(y * width + x);
                }
            }
        }
        return out;
    }

    // Repair the grid's pixels: sets (one or more masks of parallel lines,
    // repaired in turn), colors (the grid's), paper. Returns a new image.
    function repair(imageData, sets, opts) {
        const W = imageData.width,
            H = imageData.height;
        const out = typeof ImageData !== 'undefined' ?
            new ImageData(new Uint8ClampedArray(imageData.data), W, H) : {
                data: new Uint8ClampedArray(imageData.data),
                width: W,
                height: H
            };
        const paper = opts.paper || [255, 255, 255];
        const colors = (opts.colors && opts.colors.length) ? opts.colors : [
            [128, 128, 128]
        ];
        const CAP = 2 * MAX_HALF + 4;
        const ALONG = 32;
        for (const set of sets) {
            const m = new Uint8Array(W * H);
            for (const i of set) {
                if (i >= 0 && i < W * H) {
                    m[i] = 1;
                }
            }
            const src = new Uint8ClampedArray(out.data);
            const d = src;
            const run = (x, y, dx, dy) => {
                let n = 0;
                while (n <= CAP) {
                    const xx = x + dx * (n + 1),
                        yy = y + dy * (n + 1);
                    if (xx < 0 || yy < 0 || xx >= W || yy >= H || !m[yy * W + xx]) {
                        break;
                    }
                    n++;
                }
                return n;
            };
            // the line's own color at a pixel: the median of the pixels at
            // the same place across it, along it; null unless most of them
            // agree (a curve lying on the line for a long stretch, dashes,
            // a gap at a label, a tilted line's changing phase)
            const keys = new Float64Array(ALONG);
            const lineAlone = (x, y, along) => {
                // (sum of the channels and step, as one number: a typed
                // array sorts fast)
                // (every other step: odd ones)
                let n = 0;
                for (let t = 1 - ALONG; t < ALONG; t += 2) {
                    const xx = x + t * along[0],
                        yy = y + t * along[1];
                    if (xx >= 0 && yy >= 0 && xx < W && yy < H && m[yy * W + xx]) {
                        const e = (yy * W + xx) * 4;
                        keys[n++] = (d[e] + d[e + 1] + d[e + 2]) * 128 + (t + ALONG);
                    }
                }
                if (n < ALONG / 2) {
                    return null;
                }
                const sorted = keys.subarray(0, n).sort();
                const midKey = sorted[n >> 1];
                const mid = Math.floor(midKey / 128);
                let agree = 0;
                for (let q = 0; q < n; q++) {
                    if (Math.abs(Math.floor(sorted[q] / 128) - mid) <= 45) {
                        agree++;
                    }
                }
                if (agree < 0.7 * n) {
                    return null;
                }
                const t = midKey % 128 - ALONG;
                const e = ((y + t * along[1]) * W + x + t * along[0]) * 4;
                return [d[e], d[e + 1], d[e + 2]];
            };
            // pixels like P in a row along the line through (x, y)
            const darkRun = (x, y, along, P) => {
                let n = 1;
                for (const sgn of [-1, 1]) {
                    for (let k = 1; k <= 8; k++) {
                        const xx = x + sgn * k * along[0],
                            yy = y + sgn * k * along[1];
                        if (xx < 0 || yy < 0 || xx >= W || yy >= H) {
                            break;
                        }
                        const e = (yy * W + xx) * 4;
                        if (dist([d[e], d[e + 1], d[e + 2]], P) > 40) {
                            break;
                        }
                        n++;
                    }
                }
                return n;
            };
            for (const i of set) {
                if (i < 0 || i >= W * H) {
                    continue;
                }
                const x = i % W,
                    y = (i - x) / W;
                const up = run(x, y, 0, -1),
                    down = run(x, y, 0, 1),
                    left = run(x, y, -1, 0),
                    right = run(x, y, 1, 0);
                const vSpan = up + down + 1,
                    hSpan = left + right + 1;
                let ax, ay, bx, by, t;
                if (vSpan <= hSpan) {
                    if (vSpan > CAP) {
                        continue;
                    }
                    ax = x;
                    ay = y - up - 1;
                    bx = x;
                    by = y + down + 1;
                    t = (up + 1) / (vSpan + 1);
                } else {
                    if (hSpan > CAP) {
                        continue;
                    }
                    ax = x - left - 1;
                    ay = y;
                    bx = x + right + 1;
                    by = y;
                    t = (left + 1) / (hSpan + 1);
                }
                const k = i * 4;
                const P = [d[k], d[k + 1], d[k + 2]];
                const end = (ex, ey) => {
                    if (ex < 0 || ey < 0 || ex >= W || ey >= H) {
                        return null;
                    }
                    const e = (ey * W + ex) * 4;
                    return [d[e], d[e + 1], d[e + 2]];
                };
                let A = end(ax, ay),
                    B = end(bx, by);
                if (A == null && B == null) {
                    A = B = paper;
                } else if (A == null) {
                    A = B;
                } else if (B == null) {
                    B = A;
                }
                // the paper here: the end nearer the paper, unless both ends
                // are ink (a curve crossing the line)
                const dA = dist(A, paper),
                    dB = dist(B, paper);
                const local = Math.min(dA, dB) <= 60 ? (dA <= dB ? A : B) : paper;
                // already paper (relative to the grid's contrast: a white
                // grid on a light gray panel is faint)
                let contrast = Infinity;
                for (const G of colors) {
                    contrast = Math.min(contrast, dist(G, local));
                }
                if (dist(P, local) < Math.min(10, Math.max(2.5, 0.2 * contrast))) {
                    continue;
                }
                let explained = false;
                for (const G of colors) {
                    for (const base of local === paper ? [paper] : [local, paper]) {
                        const [a, res] = mixOf(P[0], P[1], P[2], base, G, 2);
                        // (up to twice the color: where two anti-aliased lines
                        // cross, both cover the pixel)
                        if (a >= 0.08 && a <= 2 && res <= tolerance(base, G)) {
                            explained = true;
                        }
                    }
                }
                if (!explained) {
                    continue;
                }
                // ink on both sides: something crosses the line, join it up
                // (straight across, or slanting: a diagonal curve has ink
                // above on one side and below on the other); on one side
                // only it ends at the line (or is a neighbor's edge): paper
                const isInk = (c) => c != null && dist(c, local) > 40;
                let from = A,
                    to = B,
                    tt = t;
                if (!(isInk(A) && isInk(B))) {
                    const across = vSpan <= hSpan ? [0, 1] : [1, 0];
                    const along = vSpan <= hSpan ? [1, 0] : [0, 1];
                    let joined = false;
                    for (const sgn of [1, -1]) {
                        // walk both ways one step along per step across
                        const dx = across[0] + sgn * along[0],
                            dy = across[1] + sgn * along[1];
                        const n1 = run(x, y, -dx, -dy),
                            n2 = run(x, y, dx, dy);
                        const E1 = end(x - dx * (n1 + 1), y - dy * (n1 + 1)),
                            E2 = end(x + dx * (n2 + 1), y + dy * (n2 + 1));
                        if (n1 + n2 + 1 <= CAP && isInk(E1) && isInk(E2)) {
                            from = E1;
                            to = E2;
                            tt = (n1 + 1) / (n1 + n2 + 2);
                            joined = true;
                            break;
                        }
                    }
                    if (!joined) {
                        // a curve or text running along the line, over it:
                        // what the line alone is here (the same place
                        // across it, further along), and the pixel seen
                        // through it
                        const E = lineAlone(x, y, along);
                        // (where the line is not, along it: a long mark
                        // here is a curve beside it, a short one a dot of
                        // a dotted line)
                        if (E != null && (dist(E, local) >= 0.25 * contrast || darkRun(x, y, along, P) >= 8)) {
                            const C = [0, 1, 2].map((ch) => Math.min(local[ch], local[ch] * P[ch] / Math.max(1, E[ch])));
                            if (E.every((v) => v >= 25) && dist(C, local) > 40) {
                                for (let ch = 0; ch < 3; ch++) {
                                    out.data[k + ch] = Math.round(C[ch]);
                                }
                                out.data[k + 3] = 255;
                                continue;
                            }
                        }
                        from = isInk(A) ? B : A;
                        to = isInk(B) ? A : B;
                    }
                }
                for (let ch = 0; ch < 3; ch++) {
                    out.data[k + ch] = Math.round(from[ch] + tt * (to[ch] - from[ch]));
                }
                out.data[k + 3] = 255;
            }
        }
        return out;
    }

    // detect, then repair: {image, found, sets}
    // The image with its grid removed, the last one kept: extraction with
    // "Ignore grid lines" reads it (each control asks again; the same image
    // object gives the same result).
    let last = null;

    function removedFor(imageData) {
        if (last == null || last.input !== imageData) {
            last = {
                input: imageData,
                output: remove(imageData).image
            };
        }
        return last.output;
    }

    function remove(imageData, opts) {
        const found = detect(imageData, opts);
        const sets = masks(imageData.width, imageData.height, found);
        return {
            image: repair(imageData, sets, {
                colors: found.colors,
                paper: found.paper
            }),
            found,
            sets
        };
    }

    return {
        detect: detect,
        masks: masks,
        repair: repair,
        remove: remove,
        removedFor: removedFor
    };
})();
