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

// Guided trace ("livewire", DOM-free): the user clicks points along one
// curve and the path between consecutive clicks follows the ink, as the
// cheapest 8-connected path where a step costs little on the curve's color
// and much off it. The path is then moved onto the stroke's middle (the
// coverage-weighted center across it) and sampled every few pixels along
// its length, so loops, vertical parts and curves of any shape work.
wpd.guidedTrace = (function() {
    const EPS = 0.02;

    // how much each pixel looks like the color, 0..1. A pixel of a thin,
    // anti-aliased stroke is the color mixed with the paper: its coverage is
    // the share of the color in the mix, while the pixel is near that mix
    // (full within half the distance of it, none beyond the distance); other
    // colors (an axis line under a colored curve) have none. paper: the
    // background color (white by default).
    function coverage(imageData, color, distance, paper) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const cov = new Float32Array(W * H);
        const half = Math.max(1, distance / 2);
        const P = paper || [255, 255, 255];
        const dr0 = color[0] - P[0],
            dg0 = color[1] - P[1],
            db0 = color[2] - P[2];
        const len2 = dr0 * dr0 + dg0 * dg0 + db0 * db0;
        const fit = (dist) => dist <= half ? 1 : dist >= distance ? 0 : (distance - dist) / half;
        // a pixel the same as the one before it has the same coverage (most
        // of an image is runs of paper)
        let pr = -1,
            pg = -1,
            pb = -1,
            pa = -1,
            last = 0;
        for (let i = 0; i < W * H; i++) {
            const k = 4 * i;
            const r0 = d[k],
                g0 = d[k + 1],
                b0 = d[k + 2],
                a0 = d[k + 3];
            if (r0 === pr && g0 === pg && b0 === pb && a0 === pa) {
                cov[i] = last;
                continue;
            }
            pr = r0;
            pg = g0;
            pb = b0;
            pa = a0;
            // transparent pixels are white (as colorUtils.rgbAt 'over-white')
            const a = a0 / 255;
            const r = r0 * a + 255 * (1 - a),
                g = g0 * a + 255 * (1 - a),
                b = b0 * a + 255 * (1 - a);
            // as near the color itself
            const full = fit(Math.hypot(r - color[0], g - color[1], b - color[2]));
            let mixed = 0;
            if (len2 > 400) {
                // the mix of paper and color nearest the pixel
                const t = Math.max(0, Math.min(1, ((r - P[0]) * dr0 + (g - P[1]) * dg0 + (b - P[2]) * db0) / len2));
                const off = Math.hypot(r - P[0] - t * dr0, g - P[1] - t * dg0, b - P[2] - t * db0);
                mixed = t * fit(off);
            }
            last = Math.max(full, mixed);
            cov[i] = last;
        }
        return {
            cov: cov,
            width: W,
            height: H
        };
    }

    // how much an [r, g, b] looks like color c (distance c.distance) over the
    // paper P: as in coverage()
    function coverageOf(r, g, b, c, P) {
        const half = Math.max(1, c.distance / 2);
        const fit = (dist) => dist <= half ? 1 : dist >= c.distance ? 0 : (c.distance - dist) / half;
        const full = fit(Math.hypot(r - c.r, g - c.g, b - c.b));
        const dr0 = c.r - P[0],
            dg0 = c.g - P[1],
            db0 = c.b - P[2];
        const len2 = dr0 * dr0 + dg0 * dg0 + db0 * db0;
        if (len2 <= 400) {
            return full;
        }
        const t = Math.max(0, Math.min(1, ((r - P[0]) * dr0 + (g - P[1]) * dg0 + (b - P[2]) * db0) / len2));
        return Math.max(full, t * fit(Math.hypot(r - P[0] - t * dr0, g - P[1] - t * dg0, b - P[2] - t * db0)));
    }

    // the color of the curve under a click: each pixel within 5 px votes
    // for the palette color it looks most like (anti-aliased edges
    // included), the nearer the click the more. Curves are what is traced:
    // a colored one close to the click wins over the black or gray of an
    // axis, grid line or text beside it.
    function colorAt(imageData, palette, x, y) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const colors = (palette || []).filter((c) => c.kind !== 'background');
        if (colors.length === 0) {
            return null;
        }
        const bg = (palette || []).find((c) => c.kind === 'background');
        const P = bg ? [bg.r, bg.g, bg.b] : [255, 255, 255];
        const score = new Map();
        const sigma = 1.5;
        const R = 5;
        for (let yy = Math.max(0, Math.floor(y) - R); yy <= Math.min(H - 1, Math.floor(y) + R); yy++) {
            for (let xx = Math.max(0, Math.floor(x) - R); xx <= Math.min(W - 1, Math.floor(x) + R); xx++) {
                const i = 4 * (yy * W + xx);
                let near = null,
                    nearCov = 0.2;
                for (const c of colors) {
                    const v = coverageOf(d[i], d[i + 1], d[i + 2], c, P);
                    if (v > nearCov) {
                        nearCov = v;
                        near = c;
                    }
                }
                if (near == null) {
                    continue;
                }
                const dd = Math.hypot(xx + 0.5 - x, yy + 0.5 - y);
                score.set(near, (score.get(near) || 0) + nearCov * Math.exp(-dd * dd / (2 * sigma * sigma)));
            }
        }
        let best = null,
            bestScore = 0,
            chroma = null,
            chromaScore = 0;
        for (const [c, v] of score) {
            if (v > bestScore) {
                bestScore = v;
                best = c;
            }
            if (c.kind === 'chromatic' && v > chromaScore) {
                chromaScore = v;
                chroma = c;
            }
        }
        if (best != null && best.kind !== 'chromatic' && chroma != null && chromaScore >= 0.3 * bestScore) {
            best = chroma;
        }
        return best == null ? null : {
            color: [best.r, best.g, best.b],
            distance: best.distance
        };
    }

    // a click moved onto the ink within r px (the nearest well-covered pixel)
    function snap(cm, x, y, r) {
        r = r == null ? 6 : r;
        const W = cm.width,
            H = cm.height;
        const x0 = Math.floor(x),
            y0 = Math.floor(y);
        let best = null,
            bestScore = -Infinity;
        for (let yy = Math.max(0, y0 - r); yy <= Math.min(H - 1, y0 + r); yy++) {
            for (let xx = Math.max(0, x0 - r); xx <= Math.min(W - 1, x0 + r); xx++) {
                const c = cm.cov[yy * W + xx];
                const dd = Math.hypot(xx + 0.5 - x, yy + 0.5 - y);
                if (c >= 0.5 && dd <= r && c - 0.05 * dd > bestScore) {
                    bestScore = c - 0.05 * dd;
                    best = [xx, yy];
                }
            }
        }
        return best || [Math.min(W - 1, Math.max(0, x0)), Math.min(H - 1, Math.max(0, y0))];
    }

    // binary min-heap of (key, value); pop() gives the value, its key is
    // then in lastKey
    class Heap {
        constructor() {
            this.k = [];
            this.v = [];
            this.lastKey = 0;
        }
        push(key, val) {
            const k = this.k,
                v = this.v;
            let i = k.length;
            k.push(key);
            v.push(val);
            while (i > 0) {
                const p = (i - 1) >> 1;
                if (k[p] <= key) {
                    break;
                }
                k[i] = k[p];
                v[i] = v[p];
                i = p;
            }
            k[i] = key;
            v[i] = val;
        }
        pop() {
            const k = this.k,
                v = this.v;
            const top = v[0],
                topKey = k[0];
            const lastK = k.pop(),
                lastV = v.pop();
            if (k.length > 0) {
                let i = 0;
                const n = k.length;
                for (;;) {
                    let c = 2 * i + 1;
                    if (c >= n) {
                        break;
                    }
                    if (c + 1 < n && k[c + 1] < k[c]) {
                        c++;
                    }
                    if (k[c] >= lastK) {
                        break;
                    }
                    k[i] = k[c];
                    v[i] = v[c];
                    i = c;
                }
                k[i] = lastK;
                v[i] = lastV;
            }
            this.lastKey = topKey;
            return top;
        }
        get size() {
            return this.k.length;
        }
    }

    const DX = [1, -1, 0, 0, 1, 1, -1, -1],
        DY = [0, 0, 1, -1, 1, -1, 1, -1],
        LEN = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

    // the cheapest paths from a seed pixel to every pixel of a window
    // {x0, y0, x1, y1} (inclusive), for the live preview and the segments.
    // With a target [x, y] the search stops once the target's path is final
    // (Dijkstra: popped), so only pathTo(target) is valid then.
    class Wire {
        constructor(cm, seed, win, target) {
            const W = cm.width,
                H = cm.height;
            this.cm = cm;
            this.seed = seed;
            this.x0 = Math.max(0, Math.floor(win.x0));
            this.y0 = Math.max(0, Math.floor(win.y0));
            this.x1 = Math.min(W - 1, Math.ceil(win.x1));
            this.y1 = Math.min(H - 1, Math.ceil(win.y1));
            const ww = this.x1 - this.x0 + 1,
                wh = this.y1 - this.y0 + 1;
            this.ww = ww;
            const dist = new Float64Array(ww * wh).fill(Infinity);
            const prev = new Int32Array(ww * wh).fill(-1);
            const s = (seed[1] - this.y0) * ww + (seed[0] - this.x0);
            dist[s] = 0;
            const tx = target ? Math.floor(target[0]) : 0,
                ty = target ? Math.floor(target[1]) : 0;
            const t = target && this.contains(tx, ty) ? (ty - this.y0) * ww + (tx - this.x0) : -1;
            const heap = new Heap();
            heap.push(0, s);
            const cov = cm.cov;
            while (heap.size) {
                const i = heap.pop(),
                    dk = heap.lastKey;
                if (dk > dist[i]) {
                    continue;
                }
                if (i === t) {
                    break;
                }
                const x = i % ww,
                    y = (i - x) / ww;
                for (let k = 0; k < 8; k++) {
                    const nx = x + DX[k],
                        ny = y + DY[k];
                    if (nx < 0 || ny < 0 || nx >= ww || ny >= wh) {
                        continue;
                    }
                    const c = cov[(ny + this.y0) * W + nx + this.x0];
                    const nd = dk + LEN[k] * (EPS + (1 - c) * (1 - c));
                    const j = ny * ww + nx;
                    if (nd < dist[j]) {
                        dist[j] = nd;
                        prev[j] = i;
                        heap.push(nd, j);
                    }
                }
            }
            this.dist = dist;
            this.prev = prev;
        }

        contains(x, y) {
            return x >= this.x0 && y >= this.y0 && x <= this.x1 && y <= this.y1;
        }

        // pixels [x, y] from the seed to (x, y), or null outside the window
        pathTo(x, y) {
            x = Math.floor(x);
            y = Math.floor(y);
            if (!this.contains(x, y)) {
                return null;
            }
            const out = [];
            let i = (y - this.y0) * this.ww + (x - this.x0);
            while (i >= 0) {
                const px = i % this.ww;
                out.push([px + this.x0, (i - px) / this.ww + this.y0]);
                i = this.prev[i];
            }
            return out.reverse();
        }
    }

    // the window around a seed for the live preview
    function wireAround(cm, seed, radius) {
        radius = radius || 200;
        return new Wire(cm, seed, {
            x0: seed[0] - radius,
            y0: seed[1] - radius,
            x1: seed[0] + radius,
            y1: seed[1] + radius
        });
    }

    // the cheapest path between two pixels, in their box with a margin
    function shortestPath(cm, a, b) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const m = Math.max(20, 0.3 * len);
        const wire = new Wire(cm, a, {
            x0: Math.min(a[0], b[0]) - m,
            y0: Math.min(a[1], b[1]) - m,
            x1: Math.max(a[0], b[0]) + m,
            y1: Math.max(a[1], b[1]) + m
        }, b);
        return wire.pathTo(b[0], b[1]);
    }

    // pixel path → points on the stroke's middle: each pixel center moved
    // along the path's normal to the coverage-weighted center of the run of
    // ink across it (up to 8 px each way)
    function centerline(cm, path) {
        const W = cm.width,
            H = cm.height,
            cov = cm.cov;
        const at = (x, y) => {
            const xi = Math.floor(x),
                yi = Math.floor(y);
            return xi < 0 || yi < 0 || xi >= W || yi >= H ? 0 : cov[yi * W + xi];
        };
        const n = path.length;
        return path.map((p, i) => {
            const a = path[Math.max(0, i - 3)],
                b = path[Math.min(n - 1, i + 3)];
            let tx = b[0] - a[0],
                ty = b[1] - a[1];
            const tl = Math.hypot(tx, ty);
            const cx = p[0] + 0.5,
                cy = p[1] + 0.5;
            if (tl === 0 || at(cx, cy) < 0.2) {
                return [cx, cy];
            }
            tx /= tl;
            ty /= tl;
            const nx = -ty,
                ny = tx;
            let sw = 0,
                ss = 0;
            for (const dir of [1, -1]) {
                for (let s = dir > 0 ? 0 : -0.5; Math.abs(s) <= 8; s += 0.5 * dir) {
                    const c = at(cx + s * nx, cy + s * ny);
                    if (c < 0.2) {
                        break;
                    }
                    sw += c;
                    ss += c * s;
                }
            }
            const off = sw > 0 ? ss / sw : 0;
            return [cx + off * nx, cy + off * ny];
        });
    }

    // points every `step` px along a polyline (its ends included), after a
    // light smoothing that removes the pixel staircase
    function resample(pts, step) {
        if (pts.length === 0) {
            return [];
        }
        const sm = pts.map((p, i) => {
            if (i === 0 || i === pts.length - 1) {
                return p;
            }
            let sx = 0,
                sy = 0,
                n = 0;
            for (let k = Math.max(0, i - 2); k <= Math.min(pts.length - 1, i + 2); k++) {
                sx += pts[k][0];
                sy += pts[k][1];
                n++;
            }
            return [sx / n, sy / n];
        });
        const out = [sm[0]];
        let carry = 0;
        for (let i = 1; i < sm.length; i++) {
            const [ax, ay] = sm[i - 1], [bx, by] = sm[i];
            const seg = Math.hypot(bx - ax, by - ay);
            let t = step - carry;
            while (t <= seg) {
                out.push([ax + (bx - ax) * t / seg, ay + (by - ay) * t / seg]);
                t += step;
            }
            carry = seg - (t - step);
        }
        const last = sm[sm.length - 1];
        const tail = out[out.length - 1];
        if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > 0.3 * step) {
            out.push(last);
        }
        return out;
    }

    // the whole trace through the clicks (already snapped), sampled every
    // step px: [[x, y]] in image pixels
    function trace(cm, clicks, step) {
        let path = [];
        for (let i = 1; i < clicks.length; i++) {
            const seg = shortestPath(cm, clicks[i - 1], clicks[i]) || [];
            path = path.concat(i > 1 ? seg.slice(1) : seg);
        }
        return resample(centerline(cm, path), step || 10);
    }

    return {
        coverage: coverage,
        colorAt: colorAt,
        snap: snap,
        Wire: Wire,
        wireAround: wireAround,
        shortestPath: shortestPath,
        centerline: centerline,
        resample: resample,
        trace: trace
    };
})();
