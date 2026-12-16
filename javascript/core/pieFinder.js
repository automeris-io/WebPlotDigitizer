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

// Pie and donut charts (DOM-free). `findDisc` finds the pie: ink that is not
// paper, closed (white separators between wedges) and opened (labels, leader
// lines), the most disc-like large piece; its convex hull gives the center
// (centroid) and an ellipse (second moments: tilted pies) and the hole of a
// donut. `wedges` reads the colors around rings inside the pie (median over
// the rings: printed labels drop out) and puts a boundary where one color
// gives way to the next or a separator line crosses, to a fraction of a
// degree. Angles are in the ellipse's unit-circle frame (a tilted pie is a
// squashed circle), radians, image y down (clockwise on screen).
// Pixel x spans x..x+1.
wpd.pieFinder = (function() {
    const lab = (r, g, b) => wpd.colorAnalyzer.rgbToLab(r, g, b);
    const dE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

    function median(v) {
        const s = Array.from(v).sort((a, b) => a - b);
        const n = s.length;
        return n === 0 ? NaN : (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2);
    }

    // median color of the image border
    function paperColor(img) {
        const W = img.width,
            H = img.height,
            d = img.data;
        const r = [],
            g = [],
            b = [];
        const add = (x, y) => {
            const i = 4 * (y * W + x);
            r.push(d[i]);
            g.push(d[i + 1]);
            b.push(d[i + 2]);
        };
        for (let x = 0; x < W; x++) {
            add(x, 0);
            add(x, H - 1);
        }
        for (let y = 0; y < H; y++) {
            add(0, y);
            add(W - 1, y);
        }
        return [median(r), median(g), median(b)];
    }

    // unit circle <-> image through the ellipse {cx, cy, a, b, phi}
    function toUnit(e, x, y) {
        const dx = x - e.cx,
            dy = y - e.cy,
            c = Math.cos(e.phi),
            s = Math.sin(e.phi);
        return {
            u: (dx * c + dy * s) / e.a,
            v: (-dx * s + dy * c) / e.b
        };
    }

    function fromUnit(e, u, v) {
        const c = Math.cos(e.phi),
            s = Math.sin(e.phi);
        return {
            x: e.cx + e.a * u * c - e.b * v * s,
            y: e.cy + e.a * u * s + e.b * v * c
        };
    }

    // Pie angles: the unit-circle angle plus the tilt, so that for a round
    // pie they are plain image angles (radians, y down: clockwise on screen)
    function angleOf(e, x, y) {
        const q = toUnit(e, x, y);
        return Math.atan2(q.v, q.u) + e.phi;
    }

    // the point at a pie angle, f times the rim's distance out
    function pointAt(e, angle, f) {
        return fromUnit(e, f * Math.cos(angle - e.phi), f * Math.sin(angle - e.phi));
    }

    // convex hull (monotone chain) of points [[x, y], ...], counterclockwise
    // in y-up terms
    function hull(points) {
        const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        if (p.length < 3) {
            return p;
        }
        const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        const lower = [],
            upper = [];
        for (const q of p) {
            while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) {
                lower.pop();
            }
            lower.push(q);
        }
        for (let i = p.length - 1; i >= 0; i--) {
            const q = p[i];
            while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) {
                upper.pop();
            }
            upper.push(q);
        }
        lower.pop();
        upper.pop();
        return lower.concat(upper);
    }

    // area, centroid and central second moments of a polygon
    function polygonMoments(poly) {
        let A = 0,
            Cx = 0,
            Cy = 0,
            Ixx = 0,
            Iyy = 0,
            Ixy = 0;
        for (let i = 0; i < poly.length; i++) {
            const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
            const c = x0 * y1 - x1 * y0;
            A += c;
            Cx += (x0 + x1) * c;
            Cy += (y0 + y1) * c;
            Ixx += (x0 * x0 + x0 * x1 + x1 * x1) * c; // integral of x^2
            Iyy += (y0 * y0 + y0 * y1 + y1 * y1) * c;
            Ixy += (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * c;
        }
        A /= 2;
        Cx /= 6 * A;
        Cy /= 6 * A;
        Ixx = Ixx / 12 / A - Cx * Cx;
        Iyy = Iyy / 12 / A - Cy * Cy;
        Ixy = Ixy / 24 / A - Cx * Cy;
        return {
            area: Math.abs(A),
            cx: Cx,
            cy: Cy,
            sxx: Ixx,
            syy: Iyy,
            sxy: Ixy
        };
    }

    // the ellipse with the moments of a uniform ellipse: covariance
    // eigenvalues a^2/4 and b^2/4
    function ellipseOf(m) {
        const tr = m.sxx + m.syy,
            det = m.sxx * m.syy - m.sxy * m.sxy;
        const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
        const l1 = tr / 2 + disc,
            l2 = Math.max(1e-9, tr / 2 - disc);
        let phi = 0.5 * Math.atan2(2 * m.sxy, m.sxx - m.syy);
        let a = 2 * Math.sqrt(l1),
            b = 2 * Math.sqrt(l2);
        // round pies stay circles (no spurious tilt)
        if (Math.abs(a - b) <= 0.01 * a) {
            a = b = (a + b) / 2;
            phi = 0;
        }
        return {
            cx: m.cx,
            cy: m.cy,
            a: a,
            b: b,
            phi: phi
        };
    }

    // options: {hint: {x, y} (a click inside the pie), threshold (color
    // distance from the paper, default 8)}. Returns {cx, cy, a, b, phi,
    // inner (hole radius over the rim's, 0 for a pie), paper: [r, g, b],
    // score} or null.
    function findDisc(img, options) {
        const opts = Object.assign({
            hint: null,
            threshold: 8
        }, options || {});
        const W = img.width,
            H = img.height,
            d = img.data,
            N = W * H;
        const paper = paperColor(img);
        const paperLab = lab(paper[0], paper[1], paper[2]);
        const ink = new Uint8Array(N);
        for (let i = 0; i < N; i++) {
            const k = 4 * i;
            if (d[k + 3] > 0 && dE(lab(d[k], d[k + 1], d[k + 2]), paperLab) > opts.threshold) {
                ink[i] = 1;
            }
        }
        // closing (separators up to ~6 px), then opening (strokes under ~8 px)
        const V = wpd.vision;
        const dt = (m, to) => V.distanceTransform(m, {
            width: W,
            height: H,
            to: to
        });
        const thresholdMask = (f, test) => {
            const m = new Uint8Array(N);
            for (let i = 0; i < N; i++) {
                m[i] = test(f[i]) ? 1 : 0;
            }
            return m;
        };
        const dilate = (m, r) => thresholdMask(dt(m, 'mask'), (v) => v <= r);
        const erode = (m, r) => thresholdMask(dt(m), (v) => v > r);
        const closed = erode(dilate(ink, 3), 3);
        const opened = dilate(erode(closed, 4), 4);
        const cc = V.connectedComponents(opened, {
            width: W,
            height: H
        });
        const minArea = Math.max(200, 0.002 * N);
        let best = null;
        for (const c of cc.components) {
            if (c.area < minArea) {
                continue;
            }
            // hull of the pixel squares, from each row's extremes
            const rows = new Map();
            for (let y = c.bbox.y0; y <= c.bbox.y1; y++) {
                for (let x = c.bbox.x0; x <= c.bbox.x1; x++) {
                    if (cc.labels[y * W + x] === c.label) {
                        const r = rows.get(y);
                        if (r == null) {
                            rows.set(y, [x, x]);
                        } else {
                            r[1] = x;
                        }
                    }
                }
            }
            const pts = [];
            rows.forEach(([x0, x1], y) => {
                pts.push([x0, y], [x0, y + 1], [x1 + 1, y], [x1 + 1, y + 1]);
            });
            const poly = hull(pts);
            const m = polygonMoments(poly);
            const e = ellipseOf(m);
            // a disc fills its hull like an ellipse does; a donut's ring
            // fills less of it
            const ellipseFit = m.area / (Math.PI * e.a * e.b);
            const solidity = c.area / m.area;
            if (Math.abs(ellipseFit - 1) > 0.08 || solidity < 0.35 || e.b < 0.25 * e.a || e.a < 8) {
                continue;
            }
            let score = c.area * (1 - Math.abs(ellipseFit - 1) * 5);
            if (opts.hint != null) {
                const q = toUnit(e, opts.hint.x, opts.hint.y);
                if (q.u * q.u + q.v * q.v <= 1) {
                    score *= 100;
                }
            }
            if (best == null || score > best.score) {
                best = Object.assign(e, {
                    score: score
                });
            }
        }
        if (best == null) {
            return null;
        }
        best.paper = paper;
        refineRim(img, best, paperLab);
        best.inner = holeOf(best, closed, W, H);
        return best;
    }

    // The rim to a fraction of a pixel: along rays out from the center, where
    // the color passes halfway from the wedge's to the paper's; then the
    // ellipse through those points by Gauss-Newton with trimmed residuals
    // (labels or leader lines touching the rim lengthen a few rays)
    function refineRim(img, e, paperLab) {
        const rays = 360;
        const pts = [];
        const R = Math.max(e.a, e.b);
        const step = 0.25 / R;
        for (let k = 0; k < rays; k++) {
            const t = 2 * Math.PI * (k + 0.5) / rays;
            const c = Math.cos(t),
                s = Math.sin(t);
            const at = (f) => {
                const p = fromUnit(e, f * c, f * s);
                const rgb = sample(img, p.x, p.y);
                return dE(lab(rgb[0], rgb[1], rgb[2]), paperLab);
            };
            const d0 = at(0.85);
            if (d0 < 15) {
                continue; // a separator or a pale wedge
            }
            const half = d0 / 2;
            let prev = d0,
                found = null;
            for (let f = 0.85 + step; f < 1.3; f += step) {
                const d = at(f);
                if (d < half) {
                    found = f - step * (half - d) / (prev - d);
                    break;
                }
                prev = d;
            }
            if (found != null) {
                pts.push(fromUnit(e, found * c, found * s));
            }
        }
        if (pts.length < 20) {
            return;
        }
        const round = e.a === e.b;
        let par = [e.cx, e.cy, e.a, e.b, e.phi];
        const resid = (q, p) => {
            const u = toUnit({
                cx: q[0],
                cy: q[1],
                a: q[2],
                b: q[3],
                phi: q[4]
            }, p.x, p.y);
            return (Math.hypot(u.u, u.v) - 1) * Math.sqrt(q[2] * q[3]);
        };
        let use = pts;
        for (let it = 0; it < 12; it++) {
            // keep the residuals within 3 robust sigmas of the fit
            const r = pts.map((p) => resid(par, p));
            const sig = Math.max(0.15, 1.4826 * median(r.map(Math.abs)));
            use = pts.filter((p, i) => Math.abs(r[i]) < 3 * sig);
            const nPar = round ? 3 : 5;
            const J = [],
                F = [];
            for (const p of use) {
                const f0 = resid(par, p);
                const row = [];
                for (let j = 0; j < nPar; j++) {
                    const q = par.slice();
                    const h = j === 4 ? 1e-5 : 1e-4;
                    if (round && j === 2) {
                        q[2] += h;
                        q[3] += h;
                    } else {
                        q[j] += h;
                    }
                    row.push((resid(q, p) - f0) / h);
                }
                J.push(row);
                F.push(f0);
            }
            // normal equations
            const A = Array.from({
                length: nPar
            }, () => new Array(nPar).fill(0));
            const g = new Array(nPar).fill(0);
            for (let i = 0; i < J.length; i++) {
                for (let a = 0; a < nPar; a++) {
                    g[a] += J[i][a] * F[i];
                    for (let b = 0; b < nPar; b++) {
                        A[a][b] += J[i][a] * J[i][b];
                    }
                }
            }
            const dx = solve(A, g.map((v) => -v));
            if (dx == null) {
                break;
            }
            if (round) {
                par = [par[0] + dx[0], par[1] + dx[1], par[2] + dx[2], par[3] + dx[2], par[4]];
            } else {
                par = par.map((v, j) => v + dx[j]);
            }
            if (Math.hypot(dx[0], dx[1], dx[2]) < 1e-4) {
                break;
            }
        }
        if (par[2] > 0 && par[3] > 0 && Math.hypot(par[0] - e.cx, par[1] - e.cy) < 0.2 * R) {
            e.cx = par[0];
            e.cy = par[1];
            e.a = par[2];
            e.b = par[3];
            e.phi = par[4];
        }
    }

    // Gaussian elimination with partial pivoting; null if singular
    function solve(A, b) {
        const n = b.length;
        const M = A.map((row, i) => row.concat([b[i]]));
        for (let c = 0; c < n; c++) {
            let piv = c;
            for (let r = c + 1; r < n; r++) {
                if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) {
                    piv = r;
                }
            }
            if (Math.abs(M[piv][c]) < 1e-12) {
                return null;
            }
            [M[c], M[piv]] = [M[piv], M[c]];
            for (let r = 0; r < n; r++) {
                if (r !== c) {
                    const f = M[r][c] / M[c][c];
                    for (let k = c; k <= n; k++) {
                        M[r][k] -= f * M[c][k];
                    }
                }
            }
        }
        return M.map((row, i) => row[n] / row[i]);
    }

    // a donut's hole: along rays out from the center, where the ink starts
    // (median over the rays); 0 for a pie
    function holeOf(e, ink, W, H) {
        const starts = [];
        const steps = 200;
        for (let k = 0; k < 90; k++) {
            const t = 2 * Math.PI * k / 90;
            let found = null;
            for (let j = 0; j <= steps; j++) {
                const f = j / steps;
                const p = fromUnit(e, f * Math.cos(t), f * Math.sin(t));
                const x = Math.floor(p.x),
                    y = Math.floor(p.y);
                if (x >= 0 && y >= 0 && x < W && y < H && ink[y * W + x]) {
                    found = f;
                    break;
                }
            }
            starts.push(found == null ? 1 : found);
        }
        const m = median(starts);
        return m > 0.12 ? m : 0;
    }

    // bilinear color at an image position (pixel centers at i + 0.5)
    function sample(img, x, y) {
        const W = img.width,
            H = img.height,
            d = img.data;
        const fx = Math.min(W - 1, Math.max(0, x - 0.5)),
            fy = Math.min(H - 1, Math.max(0, y - 0.5));
        const x0 = Math.floor(fx),
            y0 = Math.floor(fy),
            x1 = Math.min(W - 1, x0 + 1),
            y1 = Math.min(H - 1, y0 + 1);
        const tx = fx - x0,
            ty = fy - y0;
        const out = [0, 0, 0];
        for (let c = 0; c < 3; c++) {
            const v00 = d[4 * (y0 * W + x0) + c],
                v10 = d[4 * (y0 * W + x1) + c],
                v01 = d[4 * (y1 * W + x0) + c],
                v11 = d[4 * (y1 * W + x1) + c];
            out[c] = (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
        }
        return out;
    }

    // the wedges of the pie e (from findDisc, or {cx, cy, a, b, phi, inner}).
    // options: {minWedge (degrees, default 0.4)}. Returns {boundaries: [t,
    // ...] (radians, increasing), wedges: [{t0, t1, sweep (radians), color:
    // [r, g, b]}]} with wedge k from boundaries[k] to the next one.
    function wedges(img, e, options) {
        const opts = Object.assign({
            minWedge: 0.4
        }, options || {});
        const inner = e.inner || 0;
        // the outer part only: near the center a pixel spans many degrees
        const r0 = Math.max(0.45, inner + 0.12 * (1 - inner)),
            r1 = 0.92;
        const RINGS = 7;
        const radii = [];
        for (let k = 0; k < RINGS; k++) {
            radii.push(r0 + (r1 - r0) * k / (RINGS - 1));
        }
        const R = Math.max(e.a, e.b);
        const N = Math.max(720, Math.min(7200, Math.round(2 * Math.PI * R * r1 / 0.3)));
        const dt = 2 * Math.PI / N;
        // ring-median color per angle, in Lab, and RGB for the wedge colors
        const P = new Array(N),
            RGB = new Array(N),
            ringLab = radii.map(() => new Array(N));
        const ls = new Float64Array(RINGS),
            as = new Float64Array(RINGS),
            bs = new Float64Array(RINGS);
        const rr = new Float64Array(RINGS),
            gg = new Float64Array(RINGS),
            bb = new Float64Array(RINGS);
        for (let k = 0; k < N; k++) {
            const t = k * dt;
            for (let j = 0; j < RINGS; j++) {
                const p = pointAt(e, t, radii[j]);
                const c = sample(img, p.x, p.y);
                const L = lab(c[0], c[1], c[2]);
                ringLab[j][k] = L;
                ls[j] = L[0];
                as[j] = L[1];
                bs[j] = L[2];
                rr[j] = c[0];
                gg[j] = c[1];
                bb[j] = c[2];
            }
            P[k] = [median(ls), median(as), median(bs)];
            RGB[k] = [median(rr), median(gg), median(bb)];
        }
        // stable samples: like both neighbors
        const STABLE = 4,
            SAME = 7;
        const stable = new Uint8Array(N);
        for (let k = 0; k < N; k++) {
            const a = P[(k - 1 + N) % N],
                b = P[(k + 1) % N];
            stable[k] = dE(P[k], a) < STABLE && dE(P[k], b) < STABLE ? 1 : 0;
        }
        // start where the color changes most (a boundary, if there is one;
        // a soft edge can have every sample "stable")
        let s0 = 0,
            maxChange = -1;
        for (let k = 0; k < N; k++) {
            const c = dE(P[(k - 1 + N) % N], P[(k + 1) % N]);
            if (c > maxChange) {
                maxChange = c;
                s0 = k;
            }
        }
        stable[s0] = 0;
        // runs of stable samples of one color (indices unwrapped from s0)
        const minRun = Math.max(3, Math.round(opts.minWedge / 360 * N / 2));
        let runs = [];
        let cur = null;
        for (let j = 1; j <= N; j++) {
            const k = (s0 + j) % N;
            if (stable[k] && (cur == null || dE(P[k], cur.color) < SAME)) {
                if (cur == null) {
                    cur = {
                        a: s0 + j,
                        b: s0 + j,
                        color: P[k].slice(),
                        n: 1
                    };
                } else {
                    // the run's color: its running mean (a run that starts
                    // on an edge's blend settles on the wedge's color)
                    cur.b = s0 + j;
                    cur.n++;
                    for (let c = 0; c < 3; c++) {
                        cur.color[c] += (P[k][c] - cur.color[c]) / cur.n;
                    }
                }
            } else {
                if (cur != null) {
                    runs.push(cur);
                }
                cur = stable[k] ? {
                    a: s0 + j,
                    b: s0 + j,
                    color: P[k].slice(),
                    n: 1
                } : null;
            }
        }
        if (cur != null) {
            runs.push(cur);
        }
        runs = runs.filter((r) => r.n >= minRun);
        // each run's color: the median of its samples
        for (const r of runs) {
            const l = [],
                a = [],
                b = [],
                cr = [],
                cg = [],
                cb = [];
            for (let i = r.a; i <= r.b; i++) {
                const p = P[i % N],
                    c = RGB[i % N];
                l.push(p[0]);
                a.push(p[1]);
                b.push(p[2]);
                cr.push(c[0]);
                cg.push(c[1]);
                cb.push(c[2]);
            }
            r.color = [median(l), median(a), median(b)];
            r.rgb = [median(cr), median(cg), median(cb)].map(Math.round);
        }
        if (runs.length === 0) {
            return {
                boundaries: [],
                wedges: []
            };
        }
        // short runs that are not wedges: blends at an anti-aliased edge
        // (a color between its neighbors') and separator lines (paper or
        // dark), a few pixels wide on the outer ring
        // the length on the outer ring (pixels) of samples i..j (a tilted
        // pie's ring is shorter across its narrow ends)
        const arcPx = (i, j) => {
            let len = 0;
            for (let q = i; q <= j; q++) {
                const u = q * dt - e.phi;
                len += r1 * Math.hypot(e.a * Math.sin(u), e.b * Math.cos(u)) * dt;
            }
            return len;
        };
        const paperLab = e.paper ? lab(e.paper[0], e.paper[1], e.paper[2]) : [100, 0, 0];
        const segDist = (p, a, b) => {
            const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            const L2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
            let t = L2 > 0 ? ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / L2 : 0;
            t = Math.max(0, Math.min(1, t));
            return dE(p, [a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]]);
        };
        // a run is a wedge only if most rings show its color across it
        // (labels printed in a wedge cover only some rings)
        const ringShare = (X) => {
            let best = 0;
            for (const f of [0.25, 0.5, 0.75]) {
                const k = Math.round(X.a + f * (X.b - X.a));
                let n = 0;
                for (let j = 0; j < RINGS; j++) {
                    if (dE(ringLab[j][((k % N) + N) % N], X.color) < SAME) {
                        n++;
                    }
                }
                best = Math.max(best, n / RINGS);
            }
            return best;
        };
        for (let changed = true; changed && runs.length > 2;) {
            changed = false;
            for (let k = 0; k < runs.length; k++) {
                const X = runs[k],
                    A = runs[(k - 1 + runs.length) % runs.length],
                    C = runs[(k + 1) % runs.length];
                const width = arcPx(X.a, X.b);
                const blend = width < 4 && segDist(X.color, A.color, C.color) < SAME &&
                    dE(X.color, A.color) >= SAME && dE(X.color, C.color) >= SAME;
                const separator = width < 5 && (dE(X.color, paperLab) < 12 || X.color[0] < 25) &&
                    dE(A.color, paperLab) >= 12 && dE(C.color, paperLab) >= 12;
                // an anti-aliasing seam (paper showing through two edges)
                const seam = width < 1.6;
                const partial = ringShare(X) < 0.6;
                if (blend || separator || seam || partial) {
                    runs.splice(k, 1);
                    // a label inside one wedge: its two sides are one run
                    if (partial && !blend && !separator && !seam && runs.length > 1 && dE(A.color, C.color) < SAME) {
                        const ia = runs.indexOf(A),
                            ic = runs.indexOf(C);
                        if (ic === (ia + 1) % runs.length) {
                            if (ic > ia) {
                                A.b = C.b;
                            } else {
                                A.b = C.b + N;
                            }
                            runs.splice(ic, 1);
                        }
                    }
                    changed = true;
                    break;
                }
            }
        }
        // two runs of one color with a gap between them are one wedge unless
        // the gap crosses most rings (a separator line runs out radially; a
        // label covers only some rings)
        const gapIsRadial = (A, C, cEnd) => {
            if (arcPx(A.b + 1, cEnd - 1) > 8) {
                return false; // wider than a separator line: a label
            }
            let best = 0;
            for (let q = A.b + 1; q < cEnd; q++) {
                const off = (j) => dE(ringLab[j][q % N], A.color) >= SAME;
                if (!off(0) || !off(RINGS - 1)) {
                    continue; // a separator reaches the innermost and outermost rings
                }
                let n = 0;
                for (let j = 0; j < RINGS; j++) {
                    if (off(j)) {
                        n++;
                    }
                }
                best = Math.max(best, n / RINGS);
            }
            return best >= 0.85;
        };
        for (let k = 0; runs.length > 1 && k < runs.length; k++) {
            const A = runs[k],
                C = runs[(k + 1) % runs.length];
            const wrap = k + 1 === runs.length;
            const cStart = C.a + (wrap ? N : 0);
            if (dE(A.color, C.color) < SAME && cStart > A.b + 1 && !gapIsRadial(A, C, cStart)) {
                if (wrap) {
                    C.a = A.a - N;
                    runs.pop();
                } else {
                    A.b = C.b;
                    runs.splice(k + 1, 1);
                }
                k--;
            }
        }
        // a run of the same color right after the last (no gap between
        // them) is the same wedge
        const merged = [];
        for (const r of runs) {
            const prev = merged[merged.length - 1];
            if (prev && r.a === prev.b + 1 && dE(prev.color, r.color) < SAME) {
                prev.b = r.b;
            } else {
                merged.push(r);
            }
        }
        runs = merged;
        if (runs.length > 1) {
            const first = runs[0],
                last = runs[runs.length - 1];
            if (last.b + 1 === first.a + N && dE(first.color, last.color) < SAME) {
                first.a = last.a - N;
                runs.pop();
            }
        }
        if (runs.length === 1) {
            const r = runs[0];
            return {
                boundaries: [-Math.PI / 2],
                wedges: [{
                    t0: -Math.PI / 2,
                    t1: 1.5 * Math.PI,
                    sweep: 2 * Math.PI,
                    color: r.rgb
                }]
            };
        }
        // the boundary between run A and the next run B: halfway between
        // where the color leaves A (half its largest departure) and where it
        // arrives at B (from the other side, likewise)
        const at = (i) => P[((i % N) + N) % N];
        const boundaries = [];
        for (let k = 0; k < runs.length; k++) {
            const A = runs[k],
                B = runs[(k + 1) % runs.length];
            const i = A.b,
                j = B.a + (k + 1 === runs.length ? N : 0);
            let maxA = 0,
                maxB = 0;
            for (let q = i; q <= j; q++) {
                maxA = Math.max(maxA, dE(at(q), A.color));
                maxB = Math.max(maxB, dE(at(q), B.color));
            }
            const hA = maxA / 2,
                hB = maxB / 2;
            let pA = (i + j) / 2,
                pB = (i + j) / 2;
            for (let q = i; q < j; q++) {
                const d0 = dE(at(q), A.color),
                    d1 = dE(at(q + 1), A.color);
                if (d0 < hA && d1 >= hA) {
                    pA = q + (hA - d0) / (d1 - d0);
                    break;
                }
            }
            for (let q = j; q > i; q--) {
                const d0 = dE(at(q), B.color),
                    d1 = dE(at(q - 1), B.color);
                if (d0 < hB && d1 >= hB) {
                    pB = q - (hB - d0) / (d1 - d0);
                    break;
                }
            }
            boundaries.push({
                pos: (pA + pB) / 2,
                next: B
            });
        }
        const norm = (t) => {
            const two = 2 * Math.PI;
            return ((t % two) + two) % two;
        };
        const out = boundaries.map((b) => ({
            t: norm(b.pos * dt),
            run: b.next
        })).sort((a, b) => a.t - b.t);
        const ws = out.map((b, k) => {
            const n = out[(k + 1) % out.length];
            let sweep = n.t - b.t;
            if (sweep <= 0) {
                sweep += 2 * Math.PI;
            }
            return {
                t0: b.t,
                t1: b.t + sweep,
                sweep: sweep,
                color: b.run.rgb
            };
        });
        return {
            boundaries: out.map((b) => b.t),
            wedges: ws
        };
    }

    return {
        paperColor: paperColor,
        findDisc: findDisc,
        wedges: wedges,
        toUnit: toUnit,
        fromUnit: fromUnit,
        angleOf: angleOf,
        pointAt: pointAt,
        hull: hull,
        polygonMoments: polygonMoments
    };
})();
