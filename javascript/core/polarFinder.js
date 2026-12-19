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

// Polar plots (DOM-free): the grid's center, its concentric circles (rings)
// and its radial lines (spokes). Grid ink is neutral (gray or black) and
// darker than the paper. Line-like ink votes for the center along its own
// direction (spokes point at it) and across it (ring normals point at it);
// the rings are the radii where most directions meet ink; one circle fit
// with a shared center through the middles of all rings (sub-pixel) gives
// the center and radii; the spokes are the directions where most radii meet
// ink, each angle fitted through its middles. Half and quarter plots work
// (rings need ink over a fifth of the turn).
// Angles are degrees counterclockwise from the +x direction as seen on
// screen (y up), 0..360.
wpd.polarFinder = (function() {

    const INK = 25;

    // neutral ink: how much darker than the paper each pixel is (0 for
    // strongly colored pixels: data)
    function inkOf(imageData, paper) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const lp = wpd.colorUtils.luma(paper[0], paper[1], paper[2]);
        const ink = new Float32Array(W * H);
        for (let i = 0; i < W * H; i++) {
            const c = wpd.colorUtils.rgbAt(d, 4 * i, 'over-white');
            if (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) > 60) {
                continue;
            }
            ink[i] = Math.max(0, lp - wpd.colorUtils.luma(c[0], c[1], c[2]));
        }
        return ink;
    }

    // ink at a point (bilinear between pixel centers)
    function sampler(ink, W, H) {
        return (x, y) => {
            const x0 = Math.floor(x - 0.5),
                y0 = Math.floor(y - 0.5);
            if (x0 < 0 || y0 < 0 || x0 + 1 >= W || y0 + 1 >= H) {
                return 0;
            }
            const fx = x - 0.5 - x0,
                fy = y - 0.5 - y0;
            const i = y0 * W + x0;
            return (ink[i] * (1 - fx) + ink[i + 1] * fx) * (1 - fy) + (ink[i + W] * (1 - fx) + ink[i + W + 1] * fx) * fy;
        };
    }

    // the center by votes: each line-like ink pixel (its 7 × 7 neighborhood
    // stretched along one direction) adds to the lines along and across it,
    // on a half-size grid. {x, y} or null.
    function voteCenter(ink, W, H) {
        const f = 2,
            AW = Math.ceil(W / f),
            AH = Math.ceil(H / f);
        const acc = new Float32Array(AW * AH);
        const pts = [];
        for (let y = 3; y < H - 3; y++) {
            for (let x = 3; x < W - 3; x++) {
                if (ink[y * W + x] >= INK) {
                    pts.push(y * W + x);
                }
            }
        }
        if (pts.length < 50) {
            return null;
        }
        const stride = Math.max(1, Math.floor(pts.length / 20000));
        const T = Math.hypot(AW, AH);
        const vote = (x0, y0, ux, uy, w) => {
            // clip t to the grid
            let lo = -T,
                hi = T;
            const clip = (p, u, n) => {
                if (Math.abs(u) < 1e-9) {
                    if (p < 0 || p >= n) {
                        hi = lo - 1;
                    }
                    return;
                }
                const a = (0 - p) / u,
                    b = (n - 1e-6 - p) / u;
                lo = Math.max(lo, Math.min(a, b));
                hi = Math.min(hi, Math.max(a, b));
            };
            clip(x0, ux, AW);
            clip(y0, uy, AH);
            for (let t = Math.ceil(lo); t <= hi; t++) {
                const ax = Math.floor(x0 + t * ux),
                    ay = Math.floor(y0 + t * uy);
                if (ax >= 0 && ay >= 0 && ax < AW && ay < AH) {
                    acc[ay * AW + ax] += w;
                }
            }
        };
        for (let k = 0; k < pts.length; k += stride) {
            const i = pts[k];
            const x = i % W,
                y = (i - x) / W;
            let sw = 0,
                sx = 0,
                sy = 0,
                sxx = 0,
                sxy = 0,
                syy = 0;
            for (let dy = -3; dy <= 3; dy++) {
                for (let dx = -3; dx <= 3; dx++) {
                    const w = ink[(y + dy) * W + x + dx];
                    if (w >= INK) {
                        sw += w;
                        sx += w * dx;
                        sy += w * dy;
                        sxx += w * dx * dx;
                        sxy += w * dx * dy;
                        syy += w * dy * dy;
                    }
                }
            }
            const mx = sx / sw,
                my = sy / sw;
            const a = sxx / sw - mx * mx,
                b = sxy / sw - mx * my,
                c = syy / sw - my * my;
            const tr = a + c,
                det = Math.sqrt(Math.max(0, (a - c) * (a - c) / 4 + b * b));
            const l1 = tr / 2 + det,
                l2 = tr / 2 - det;
            if (!(l1 > 0) || (l1 - l2) / (l1 + l2) < 0.7) {
                continue;
            }
            const phi = 0.5 * Math.atan2(2 * b, a - c);
            const ux = Math.cos(phi),
                uy = Math.sin(phi);
            const w = (l1 - l2) / (l1 + l2);
            const gx = (x + 0.5) / f,
                gy = (y + 0.5) / f;
            vote(gx, gy, ux, uy, w);
            vote(gx, gy, -uy, ux, w);
        }
        // the highest 3 × 3 sum
        let best = -1,
            bi = -1;
        for (let y = 1; y < AH - 1; y++) {
            for (let x = 1; x < AW - 1; x++) {
                let s = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        s += acc[(y + dy) * AW + x + dx];
                    }
                }
                if (s > best) {
                    best = s;
                    bi = y * AW + x;
                }
            }
        }
        if (bi < 0) {
            return null;
        }
        const ax = bi % AW,
            ay = (bi - ax) / AW;
        return {
            x: (ax + 0.5) * f,
            y: (ay + 0.5) * f
        };
    }

    // the share of directions with ink within 1.5 px of each radius
    function radialProfile(at, cx, cy, rMax) {
        const prof = new Float32Array(Math.ceil(rMax) + 1);
        for (let r = 4; r <= rMax; r++) {
            const n = Math.max(90, Math.ceil(2 * Math.PI * r));
            let hits = 0;
            for (let k = 0; k < n; k++) {
                const a = 2 * Math.PI * k / n;
                const ux = Math.cos(a),
                    uy = Math.sin(a);
                for (const t of [r - 1, r, r + 1]) {
                    if (at(cx + t * ux, cy + t * uy) >= INK) {
                        hits++;
                        break;
                    }
                }
            }
            prof[r] = hits / n;
        }
        return prof;
    }

    // the middle of the ink across a line at (x, y) along (nx, ny) within
    // ±reach: the offset (ink-weighted) when the ink is narrower than
    // maxSpan, else null
    function middleAcross(at, x, y, nx, ny, reach, maxSpan) {
        let sw = 0,
            so = 0,
            lo = Infinity,
            hi = -Infinity;
        for (let o = -reach; o <= reach + 1e-9; o += 0.5) {
            const w = at(x + o * nx, y + o * ny);
            sw += w;
            so += w * o;
            if (w >= INK) {
                lo = Math.min(lo, o);
                hi = Math.max(hi, o);
            }
        }
        if (hi < lo || hi - lo > maxSpan) {
            return null;
        }
        return so / sw;
    }

    // the middles of a ring of radius r about (cx, cy): one per px of arc
    function ringPoints(at, cx, cy, r) {
        const pts = [];
        const n = Math.max(90, Math.ceil(2 * Math.PI * r));
        for (let k = 0; k < n; k++) {
            const a = 2 * Math.PI * k / n;
            const ux = Math.cos(a),
                uy = Math.sin(a);
            const off = middleAcross(at, cx + r * ux, cy + r * uy, ux, uy, 4, 4);
            if (off != null) {
                pts.push([cx + (r + off) * ux, cy + (r + off) * uy]);
            }
        }
        return pts;
    }

    // circles with one center through groups of points (Gauss-Newton, the
    // radii eliminated; points far off their circle dropped).
    // {cx, cy, radii, rms: [per ring], n: [per ring]}
    function fitRings(groups, cx, cy) {
        let sets = groups.map(g => g.slice());
        let radii = [];
        for (let iter = 0; iter < 12; iter++) {
            let a = 0,
                b = 0,
                c = 0,
                gx = 0,
                gy = 0;
            radii = sets.map(pts => {
                let s = 0;
                for (const p of pts) {
                    s += Math.hypot(p[0] - cx, p[1] - cy);
                }
                return s / pts.length;
            });
            sets.forEach((pts, k) => {
                // the Jacobian (minus its mean: the radius is free)
                let mjx = 0,
                    mjy = 0;
                const js = pts.map(p => {
                    const d = Math.hypot(p[0] - cx, p[1] - cy) || 1;
                    const j = [-(p[0] - cx) / d, -(p[1] - cy) / d, d - radii[k]];
                    mjx += j[0];
                    mjy += j[1];
                    return j;
                });
                mjx /= pts.length;
                mjy /= pts.length;
                for (const j of js) {
                    const jx = j[0] - mjx,
                        jy = j[1] - mjy;
                    a += jx * jx;
                    b += jx * jy;
                    c += jy * jy;
                    gx += jx * j[2];
                    gy += jy * j[2];
                }
            });
            const det = a * c - b * b;
            if (!(Math.abs(det) > 1e-12)) {
                break;
            }
            const dx = -(c * gx - b * gy) / det,
                dy = -(a * gy - b * gx) / det;
            cx += dx;
            cy += dy;
            if (iter === 4 || iter === 8) {
                // outliers: crossings, data on the ring, text
                sets = sets.map((pts, k) => {
                    const r = radii[k];
                    const res = pts.map(p => Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - r));
                    const rms = Math.sqrt(res.reduce((s, v) => s + v * v, 0) / res.length);
                    const keep = pts.filter((p, i) => res[i] <= Math.max(0.75, 2.5 * rms));
                    return keep.length >= 20 ? keep : pts;
                });
            }
            if (Math.hypot(dx, dy) < 1e-4 && iter > 8) {
                break;
            }
        }
        radii = sets.map(pts => pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length);
        const rms = sets.map((pts, k) => Math.sqrt(pts.reduce((s, p) => s + (Math.hypot(p[0] - cx, p[1] - cy) - radii[k]) ** 2, 0) /
            pts.length));
        return {
            cx: cx,
            cy: cy,
            radii: radii,
            rms: rms,
            n: sets.map(s => s.length)
        };
    }

    // screen angle (degrees counterclockwise from +x, y up) of a direction
    function angleOf(dx, dy) {
        const a = Math.atan2(-dy, dx) * 180 / Math.PI;
        return a < 0 ? a + 360 : a;
    }

    // The grid of a polar plot: {center: {x, y}, rings: [{r, score, rms}]
    // inner to outer (score: share of the turn with ink), outer (the
    // largest ring's radius), spokes: [{angle, score}] counterclockwise
    // from +x (score: share of the radius with ink)} or null. opts: paper,
    // hint ({x, y}: an approximate center, instead of the votes).
    function detect(imageData, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const paper = opts.paper || wpd.colorUtils.paperColor(imageData, {
            method: 'mode',
            step: 2,
            alpha: 'over-white'
        });
        const ink = inkOf(imageData, paper);
        const at = sampler(ink, W, H);
        let c = opts.hint || voteCenter(ink, W, H);
        if (c == null) {
            return null;
        }
        // twice: rings about the voted center, then about the fitted one
        let rings = null;
        for (let round = 0; round < 2; round++) {
            const rMax = Math.max(Math.hypot(c.x, c.y), Math.hypot(W - c.x, c.y), Math.hypot(c.x, H - c.y),
                Math.hypot(W - c.x, H - c.y));
            const prof = radialProfile(at, c.x, c.y, Math.min(rMax, 4000));
            const groups = [],
                scores = [];
            for (let r = 5; r < prof.length; r++) {
                let max = prof[r] >= 0.2;
                for (let o = -3; o <= 3 && max; o++) {
                    const v = prof[r + o] || 0;
                    max = o === 0 || v < prof[r] || (v === prof[r] && o > 0);
                }
                if (!max) {
                    continue;
                }
                const pts = ringPoints(at, c.x, c.y, r);
                if (pts.length >= 40 && pts.length >= 0.2 * 2 * Math.PI * r) {
                    groups.push(pts);
                    scores.push(prof[r]);
                }
            }
            if (groups.length === 0) {
                return null;
            }
            const fit = fitRings(groups, c.x, c.y);
            c = {
                x: fit.cx,
                y: fit.cy
            };
            rings = scores.map((score, i) => ({
                r: fit.radii[i],
                score: score,
                rms: fit.rms[i]
            })).filter(rg => rg.rms < 1.5).sort((p, q) => p.r - q.r);
            if (rings.length === 0) {
                return null;
            }
        }
        // rings closer than 3 px are one
        const merged = [];
        for (const rg of rings) {
            const last = merged[merged.length - 1];
            if (last && rg.r - last.r < 3) {
                if (rg.score > last.score) {
                    merged[merged.length - 1] = rg;
                }
            } else {
                merged.push(rg);
            }
        }
        rings = merged.map(rg => ({
            r: +rg.r.toFixed(3),
            score: +rg.score.toFixed(3),
            rms: +rg.rms.toFixed(3)
        }));
        const R = rings[rings.length - 1].r;
        // spokes: per 0.5°, the share of radii (0.15..0.97 R, away from the
        // rings) with ink within 1 px across
        const bins = 720;
        const share = new Float32Array(bins);
        const offRing = (r) => rings.every(rg => Math.abs(r - rg.r) > 3);
        for (let b = 0; b < bins; b++) {
            const a = 2 * Math.PI * b / bins;
            const ux = Math.cos(a),
                uy = -Math.sin(a);
            let hits = 0,
                n = 0;
            for (let r = 0.15 * R; r <= 0.97 * R; r += 1) {
                if (!offRing(r)) {
                    continue;
                }
                n++;
                const x = c.x + r * ux,
                    y = c.y + r * uy;
                if (at(x, y) >= INK || at(x - uy, y + ux) >= INK || at(x + uy, y - ux) >= INK) {
                    hits++;
                }
            }
            share[b] = n ? hits / n : 0;
        }
        const spokes = [];
        for (let b = 0; b < bins; b++) {
            let max = share[b] >= 0.5;
            for (let o = -4; o <= 4 && max; o++) {
                const v = share[(b + o + bins) % bins];
                max = o === 0 || v < share[b] || (v === share[b] && o > 0);
            }
            if (!max) {
                continue;
            }
            // the angle through the spoke's middles
            const a0 = 2 * Math.PI * b / bins;
            const ux = Math.cos(a0),
                uy = -Math.sin(a0);
            let sxx = 0,
                sxy = 0,
                syy = 0,
                n = 0;
            for (let r = 0.2 * R; r <= 0.95 * R; r += 2) {
                if (!offRing(r)) {
                    continue;
                }
                const x = c.x + r * ux,
                    y = c.y + r * uy;
                const off = middleAcross(at, x, y, -uy, ux, 3, 3.5);
                if (off == null) {
                    continue;
                }
                const px = x - off * uy - c.x,
                    py = y + off * ux - c.y;
                sxx += px * px;
                sxy += px * py;
                syy += py * py;
                n++;
            }
            let angle = b * 360 / bins;
            if (n >= 5) {
                const phi = 0.5 * Math.atan2(2 * sxy, sxx - syy);
                let dx = Math.cos(phi),
                    dy = Math.sin(phi);
                if (dx * ux + dy * uy < 0) {
                    dx = -dx;
                    dy = -dy;
                }
                angle = angleOf(dx, dy);
            }
            spokes.push({
                angle: +angle.toFixed(3),
                score: +share[b].toFixed(3)
            });
        }
        return {
            center: {
                x: +c.x.toFixed(3),
                y: +c.y.toFixed(3)
            },
            rings: rings,
            outer: R,
            spokes: spokes
        };
    }

    // the image point at radius r (px) and screen angle (degrees)
    function pointAt(result, r, angle) {
        const a = angle * Math.PI / 180;
        return {
            x: result.center.x + r * Math.cos(a),
            y: result.center.y - r * Math.sin(a)
        };
    }

    return {
        detect: detect,
        pointAt: pointAt,
        angleOf: angleOf
    };
})();
