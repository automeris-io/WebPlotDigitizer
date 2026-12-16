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

// Radar (spider) charts, DOM-free: the spokes (thin lines out from the
// center) and where a series' outline crosses each spoke.
wpd.radarFinder = (function() {

    function lum(d, i) {
        return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }

    // The angular profile of thin radial lines: for each direction (step
    // 0.25°), the share of radii (from 0.3 to 0.95 of the radius) where the
    // darkest pixel within 2.5 px of the ray is darker than both pixels 5 px
    // beside the ray (a center clicked a little off still finds them).
    function profile(imageData, cx, cy, radius) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const bins = 1440;
        const out = new Float32Array(bins);
        const r0 = Math.max(3, 0.3 * radius),
            r1 = 0.95 * radius;
        const at = (x, y) => {
            const xi = Math.floor(x),
                yi = Math.floor(y);
            if (xi < 0 || yi < 0 || xi >= W || yi >= H) {
                return -1;
            }
            return lum(d, (yi * W + xi) * 4);
        };
        for (let b = 0; b < bins; b++) {
            const a = b * 2 * Math.PI / bins;
            const ux = Math.cos(a),
                uy = Math.sin(a);
            let hits = 0,
                n = 0;
            for (let r = r0; r <= r1; r += 1) {
                const x = cx + r * ux,
                    y = cy + r * uy;
                let mid = 1e9;
                for (let o = -2.5; o <= 2.5; o += 0.5) {
                    const v = at(x - o * uy, y + o * ux);
                    if (v >= 0 && v < mid) {
                        mid = v;
                    }
                }
                const s1 = at(x - 5 * uy, y + 5 * ux),
                    s2 = at(x + 5 * uy, y - 5 * ux);
                if (mid > 1e8 || s1 < 0 || s2 < 0) {
                    continue;
                }
                n++;
                if (mid < s1 - 8 && mid < s2 - 8) {
                    hits++;
                }
            }
            out[b] = n > 0 ? hits / n : 0;
        }
        return out;
    }

    // luminance at a point (bilinear), -1 off the image. neutral: strongly
    // colored pixels (a series' line) count as paper, so gray grid lines are
    // measured where series lines run close to them (a spoke tinted by a
    // translucent fill stays)
    function lumAt(imageData, x, y, neutral) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const x0 = Math.floor(x - 0.5),
            y0 = Math.floor(y - 0.5);
        if (x0 < 0 || y0 < 0 || x0 + 1 >= W || y0 + 1 >= H) {
            return -1;
        }
        const fx = x - 0.5 - x0,
            fy = y - 0.5 - y0;
        const l = (xi, yi) => {
            const i = (yi * W + xi) * 4;
            if (neutral && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 60) {
                return 255;
            }
            return lum(d, i);
        };
        return (1 - fy) * ((1 - fx) * l(x0, y0) + fx * l(x0 + 1, y0)) + fy * ((1 - fx) * l(x0, y0 + 1) + fx * l(x0 + 1, y0 + 1));
    }

    // the middle of a dark line across a point (direction ux, uy along the
    // line) within w px: the darkness-weighted offset, or null
    function lineMiddle(imageData, x, y, ux, uy, w, neutral) {
        const prof = [];
        for (let o = -w; o <= w + 1e-9; o += 0.25) {
            prof.push(lumAt(imageData, x - o * uy, y + o * ux, neutral));
        }
        if (prof.some((v) => v < 0)) {
            return null;
        }
        const bg = Math.max(prof[0], prof[prof.length - 1]);
        // the line's core: faint anti-aliased edges of other lines left out
        const cut = Math.max(4, 0.3 * (bg - Math.min(...prof)));
        let sw = 0,
            so = 0;
        prof.forEach((v, i) => {
            const wt = Math.max(0, bg - v - cut);
            sw += wt;
            so += wt * (-w + 0.25 * i);
        });
        return sw < 20 ? null : so / sw;
    }

    // a line fitted to points (total least squares), pointing along (ux, uy)
    function fitLine(pts, ux, uy) {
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

    // A spoke's line from the center out (angle a): first its inner half
    // (the line's middle across it within 4 px), then all of it within
    // 2.5 px of that line, points off it (lines crossing) dropped. Gray
    // pixels only, unless that finds too little (colored spokes).
    // {px, py, dx, dy} or null.
    function spokeLine(imageData, cx, cy, radius, a) {
        return spokeLineOf(imageData, cx, cy, radius, a, true) || spokeLineOf(imageData, cx, cy, radius, a, false);
    }

    function spokeLineOf(imageData, cx, cy, radius, a, neutral) {
        const ux = Math.cos(a),
            uy = Math.sin(a);
        const inner = [];
        for (let r = 0.25 * radius; r <= 0.55 * radius; r += 2) {
            const off = lineMiddle(imageData, cx + r * ux, cy + r * uy, ux, uy, 4, neutral);
            if (off != null) {
                inner.push([cx + r * ux - off * uy, cy + r * uy + off * ux]);
            }
        }
        if (inner.length < 5) {
            return null;
        }
        let L = fitLine(inner, ux, uy);
        // along the first fit, out to 0.92 of the radius
        const t0 = (L.px - cx) * L.dx + (L.py - cy) * L.dy;
        let pts = [];
        for (let r = 0.25 * radius; r <= 0.92 * radius; r += 2) {
            const x = L.px + (r - t0) * L.dx,
                y = L.py + (r - t0) * L.dy;
            const off = lineMiddle(imageData, x, y, L.dx, L.dy, 2.5, neutral);
            if (off != null) {
                pts.push([x - off * L.dy, y + off * L.dx]);
            }
        }
        if (pts.length < 5) {
            return neutral ? null : L;
        }
        for (let iter = 0; iter < 2; iter++) {
            L = fitLine(pts, ux, uy);
            const keep = pts.filter((p) => Math.abs((p[0] - L.px) * -L.dy + (p[1] - L.py) * L.dx) < 0.6);
            if (keep.length < 5 || keep.length === pts.length) {
                break;
            }
            pts = keep;
        }
        return fitLine(pts, ux, uy);
    }

    // The spokes from the center and the end of one spoke: their number,
    // the first spoke's angle (its line nearest the clicked end), the center
    // where the spokes' lines meet and the end's radius on the outer ring
    // (else as clicked). {count, start (radians), angles, scores, center:
    // {x, y}, radius} or null.
    function spokes(imageData, cx, cy, tx, ty) {
        const res = countSpokes(imageData, cx, cy, tx, ty);
        if (res == null) {
            return null;
        }
        let radius = Math.hypot(tx - cx, ty - cy);
        let c = {
            x: cx,
            y: cy
        };
        let start = res.start;
        const n = res.count;
        // the center: the least squares meeting point of the spokes' lines,
        // lines that miss it (a series' line followed instead) dropped
        const meet = (lines) => {
            let a11 = 0,
                a12 = 0,
                a22 = 0,
                b1 = 0,
                b2 = 0;
            for (const L of lines) {
                const nx = -L.dy,
                    ny = L.dx;
                a11 += nx * nx;
                a12 += nx * ny;
                a22 += ny * ny;
                const q = nx * L.px + ny * L.py;
                b1 += nx * q;
                b2 += ny * q;
            }
            const det = a11 * a22 - a12 * a12;
            return Math.abs(det) > 1e-6 ? {
                x: (a22 * b1 - a12 * b2) / det,
                y: (a11 * b2 - a12 * b1) / det
            } : null;
        };
        const miss = (L, p) => Math.abs((p.x - L.px) * -L.dy + (p.y - L.py) * L.dx);
        let good = [];
        for (let iter = 0; iter < 2; iter++) {
            const lines = [];
            for (let k = 0; k < n; k++) {
                const L = spokeLine(imageData, c.x, c.y, radius, start + k * 2 * Math.PI / n);
                if (L != null) {
                    L.k = k;
                    lines.push(L);
                }
            }
            let use = lines;
            let nc = use.length >= 3 ? meet(use) : null;
            for (let drop = 0; drop < 3 && nc != null; drop++) {
                const keep = use.filter((L) => miss(L, nc) < 0.7);
                if (keep.length === use.length || keep.length < 3) {
                    break;
                }
                use = keep;
                nc = meet(use);
            }
            if (nc == null || Math.hypot(nc.x - cx, nc.y - cy) > 6) {
                break;
            }
            c = nc;
            good = use.filter((L) => miss(L, c) < 0.7);
            // the first spoke's angle: the mean over the spokes that meet
            // there (evenly spaced)
            if (good.length) {
                let sx = 0,
                    sy = 0;
                for (const L of good) {
                    const a = Math.atan2(L.py + 50 * L.dy - c.y, L.px + 50 * L.dx - c.x) - L.k * 2 * Math.PI / n;
                    sx += Math.cos(a);
                    sy += Math.sin(a);
                }
                start = Math.atan2(sy, sx);
            }
        }
        // the end: the outer ring's middle where it crosses the spokes,
        // within 8 px of the click's radius; the median over the spokes.
        // On each, the ring's middle 3 and 6 px to each side of the spoke,
        // carried on to the spoke (a polygon ring runs back from the spoke in
        // a straight line; a circle hardly moves). Else where the first
        // spoke's line stops.
        const r0 = Math.hypot(tx - c.x, ty - c.y);
        // how far in the ring is looked for (a triangle's ring runs back
        // 10 px at 6 px beside a spoke; not as far as the next ring in)
        const back = Math.min(24, Math.max(12, 0.12 * r0));
        const ringOn = (a) => {
            const ux = Math.cos(a),
                uy = Math.sin(a);
            const ringAt = (o) => {
                const out = [];
                for (const sgn of [-1, 1]) {
                    const prof = [];
                    for (let t = r0 - back; t <= r0 + 8.001; t += 0.25) {
                        prof.push(lumAt(imageData, c.x + t * ux - sgn * o * uy, c.y + t * uy + sgn * o * ux, true));
                    }
                    if (prof.some((v) => v < 0)) {
                        return null;
                    }
                    const bg = Math.max(...prof);
                    const peak = bg - Math.min(...prof);
                    if (peak < 8) {
                        return null;
                    }
                    let sw = 0,
                        st = 0;
                    prof.forEach((v, i) => {
                        const w = Math.max(0, bg - v - peak / 2);
                        sw += w;
                        st += w * (r0 - back + 0.25 * i);
                    });
                    out.push(st / sw);
                }
                return Math.abs(out[0] - out[1]) < 1.5 ? (out[0] + out[1]) / 2 : null;
            };
            const t3 = ringAt(3),
                t6 = ringAt(6);
            if (t3 != null && t6 != null && Math.abs(t3 - t6) < 8 && Math.abs(2 * t3 - t6 - r0) < 8) {
                return 2 * t3 - t6;
            }
            return null;
        };
        const rings = [];
        for (let k = 0; k < n; k++) {
            const t = ringOn(start + k * 2 * Math.PI / n);
            if (t != null) {
                rings.push(t);
            }
        }
        rings.sort((p, q) => p - q);
        radius = r0;
        if (rings.length) {
            radius = rings[Math.floor(rings.length / 2)];
        } else {
            const ux = Math.cos(start),
                uy = Math.sin(start);
            const dark = (t) => {
                const mid = lumAt(imageData, c.x + t * ux, c.y + t * uy);
                const s1 = lumAt(imageData, c.x + t * ux - 3 * uy, c.y + t * uy + 3 * ux),
                    s2 = lumAt(imageData, c.x + t * ux + 3 * uy, c.y + t * uy - 3 * ux);
                return mid < 0 || s1 < 0 || s2 < 0 ? 0 : Math.min(s1, s2) - mid;
            };
            const ref = [];
            for (let t = Math.max(4, r0 - 30); t <= r0 - 10; t += 1) {
                ref.push(dark(t));
            }
            ref.sort((p, q) => p - q);
            const level = ref.length ? ref[Math.floor(ref.length / 2)] : 0;
            if (level > 12) {
                let prev = null;
                for (let t = r0 - 8; t <= r0 + 8.001; t += 0.25) {
                    const v = dark(t);
                    if (prev != null && prev >= level / 2 && v < level / 2) {
                        radius = t - 0.25 + 0.25 * (prev - level / 2) / (prev - v);
                    }
                    prev = v;
                }
            }
        }
        return {
            count: res.count,
            start: start,
            angles: res.angles.map((a) => a - res.start + start),
            scores: res.scores,
            center: c,
            radius: radius
        };
    }

    function countSpokes(imageData, cx, cy, tx, ty) {
        const radius = Math.hypot(tx - cx, ty - cy);
        if (!(radius > 12)) {
            return null;
        }
        const prof = profile(imageData, cx, cy, radius);
        const bins = prof.length,
            step = 2 * Math.PI / bins;
        const val = (a) => {
            let b = Math.round(a / step) % bins;
            b = (b + bins) % bins;
            // within 1.5°: seen from a center clicked a little off, the
            // spokes are not quite evenly spaced
            let m = 0;
            for (let j = -6; j <= 6; j++) {
                m = Math.max(m, prof[(b + j + bins) % bins]);
            }
            return m;
        };
        // the first spoke: the strongest direction within 4° of the click
        const a0 = Math.atan2(ty - cy, tx - cx);
        let best = -1,
            start = a0;
        for (let k = -16; k <= 16; k++) {
            const a = a0 + k * step;
            let b = Math.round(a / step) % bins;
            b = (b + bins) % bins;
            if (prof[b] > best) {
                best = prof[b];
                start = b * step;
            }
        }
        if (best < 0.4) {
            return null;
        }
        // refine: the weighted middle of the peak
        let sw = 0,
            sa = 0;
        for (let k = -3; k <= 3; k++) {
            let b = Math.round(start / step) + k;
            b = ((b % bins) + bins) % bins;
            const w = Math.max(0, prof[b] - 0.25);
            sw += w;
            sa += w * k * step;
        }
        if (sw > 0) {
            start += sa / sw;
        }
        // the most spokes that are all there (6 spokes also pass for 3)
        let count = 0,
            scores = null;
        for (let n = 3; n <= 36; n++) {
            const s = [];
            for (let k = 0; k < n; k++) {
                s.push(val(start + k * 2 * Math.PI / n));
            }
            if (Math.min(...s) >= 0.4) {
                // and nothing as strong halfway between them
                let between = 0;
                for (let k = 0; k < n; k++) {
                    between = Math.max(between, val(start + (k + 0.5) * 2 * Math.PI / n));
                }
                if (between < 0.4) {
                    count = n;
                    scores = s;
                }
            }
        }
        if (count === 0) {
            return null;
        }
        const angles = [];
        for (let k = 0; k < count; k++) {
            angles.push(start + k * 2 * Math.PI / count);
        }
        return {
            count: count,
            start: start,
            angles: angles,
            scores: scores
        };
    }

    // Where a series (mask of its color) crosses each spoke: the outermost
    // piece of the mask along the spoke (out to 1.03 of the radius: labels beyond), its
    // middle (a line or marker) or, when it is long (a fill), its outer
    // end. Then a corner of an outline is where its two edges meet: each
    // edge's middle across its stroke, between 20% and 80% of the way to the
    // next corner, fitted with a line (stroke joins make the ink along the
    // spoke uneven). A list per spoke of {x, y, f (share of the radius)} or
    // null. geom: {cx, cy, radius, angles}. opts.distanceAt(x, y): the
    // color distance of a pixel from the series' color; then pieces whose
    // closest pixel is far worse than the best piece's (anti-aliased text,
    // blends where other lines cross) are passed over. opts.corners = false:
    // no corner fit (angles that are not all the spokes in order).
    function vertices(mask, W, H, geom, opts) {
        const o = opts || {};
        const reach = o.reach || 1.03;
        const step = 0.5;
        const has = (x, y) => {
            const xi = Math.floor(x),
                yi = Math.floor(y);
            return xi >= 0 && yi >= 0 && xi < W && yi < H && mask.has(yi * W + xi);
        };
        const first = geom.angles.map((a) => {
            const ux = Math.cos(a),
                uy = Math.sin(a);
            const runs = [];
            let cur = null,
                gap = 0;
            for (let t = 0; t <= reach * geom.radius; t += step) {
                const x = geom.cx + t * ux,
                    y = geom.cy + t * uy;
                // a thin line crossing between samples: look half a pixel
                // to each side too
                const on = has(x, y) || has(x - 0.5 * uy, y + 0.5 * ux) || has(x + 0.5 * uy, y - 0.5 * ux);
                if (on) {
                    if (cur != null && gap <= 1.5) {
                        cur.t1 = t;
                    } else {
                        cur = {
                            t0: t,
                            t1: t,
                            best: Infinity
                        };
                        runs.push(cur);
                    }
                    if (o.distanceAt) {
                        cur.best = Math.min(cur.best, o.distanceAt(x, y));
                    }
                    gap = 0;
                } else if (cur != null) {
                    gap += step;
                }
            }
            if (runs.length === 0) {
                return null;
            }
            let pick = runs;
            if (o.distanceAt) {
                const best = Math.min(...runs.map((r) => r.best));
                pick = runs.filter((r) => r.best <= best + (o.slack || 20));
            }
            const run = pick[pick.length - 1];
            const len = run.t1 - run.t0;
            const filled = len > Math.max(14, 0.08 * geom.radius);
            const t = filled ? run.t1 : (run.t0 + run.t1) / 2;
            return {
                x: geom.cx + t * ux,
                y: geom.cy + t * uy,
                f: t / geom.radius,
                filled: filled
            };
        });
        const n = first.length;
        if (o.corners === false) {
            return first.map((v) => v == null ? null : {
                x: v.x,
                y: v.y,
                f: v.f
            });
        }
        // an edge's line from one corner to the next: {px, py, dx, dy} or null
        const edge = (P, Q) => {
            if (P == null || Q == null || P.filled || Q.filled) {
                return null;
            }
            const L = Math.hypot(Q.x - P.x, Q.y - P.y);
            if (!(L > 8)) {
                return null;
            }
            const dx = (Q.x - P.x) / L,
                dy = (Q.y - P.y) / L;
            const nx = -dy,
                ny = dx;
            const pts = [];
            const ds = Math.max(1, L / 40);
            for (let sAlong = 0.2 * L; sAlong <= 0.8 * L; sAlong += ds) {
                const bx = P.x + sAlong * dx,
                    by = P.y + sAlong * dy;
                // the run across the stroke nearest the straight line
                let best = null;
                let cur = null;
                for (let m = -6; m <= 6; m += 0.25) {
                    if (has(bx + m * nx, by + m * ny)) {
                        if (cur == null) {
                            cur = {
                                m0: m,
                                m1: m
                            };
                        } else {
                            cur.m1 = m;
                        }
                    } else if (cur != null) {
                        const mid = (cur.m0 + cur.m1) / 2;
                        if (best == null || Math.abs(mid) < Math.abs(best)) {
                            best = mid;
                        }
                        cur = null;
                    }
                }
                if (cur != null) {
                    const mid = (cur.m0 + cur.m1) / 2;
                    if (best == null || Math.abs(mid) < Math.abs(best)) {
                        best = mid;
                    }
                }
                if (best != null) {
                    pts.push([bx + best * nx, by + best * ny]);
                }
            }
            if (pts.length < 4) {
                return null;
            }
            // total least squares
            let mx = 0,
                my = 0;
            for (const p of pts) {
                mx += p[0];
                my += p[1];
            }
            mx /= pts.length;
            my /= pts.length;
            let sxx = 0,
                syy = 0,
                sxy = 0;
            for (const p of pts) {
                sxx += (p[0] - mx) * (p[0] - mx);
                syy += (p[1] - my) * (p[1] - my);
                sxy += (p[0] - mx) * (p[1] - my);
            }
            const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
            return {
                px: mx,
                py: my,
                dx: Math.cos(th),
                dy: Math.sin(th)
            };
        };
        const edges = [];
        for (let k = 0; k < n; k++) {
            edges.push(edge(first[k], first[(k + 1) % n]));
        }
        return first.map((v, k) => {
            if (v == null) {
                return null;
            }
            const out = {
                x: v.x,
                y: v.y,
                f: v.f
            };
            const e1 = edges[(k - 1 + n) % n],
                e2 = edges[k];
            if (v.filled || e1 == null || e2 == null) {
                return out;
            }
            const cr = e1.dx * e2.dy - e1.dy * e2.dx;
            // nearly straight through the corner: the middle is right
            if (Math.abs(cr) < Math.sin(12 * Math.PI / 180)) {
                return out;
            }
            const s1 = ((e2.px - e1.px) * e2.dy - (e2.py - e1.py) * e2.dx) / cr;
            const x = e1.px + s1 * e1.dx,
                y = e1.py + s1 * e1.dy;
            if (Math.hypot(x - v.x, y - v.y) > 6) {
                return out;
            }
            // its place along the spoke
            const a = geom.angles[k];
            const t = (x - geom.cx) * Math.cos(a) + (y - geom.cy) * Math.sin(a);
            return {
                x: geom.cx + t * Math.cos(a),
                y: geom.cy + t * Math.sin(a),
                f: t / geom.radius
            };
        });
    }

    return {
        profile: profile,
        spokes: spokes,
        vertices: vertices
    };
})();
