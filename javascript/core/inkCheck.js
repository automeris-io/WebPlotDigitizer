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

// Render-and-compare check of extracted series (DOM-free): each series'
// points are drawn back (a line through them, or a disc per marker) and
// compared with the ink of its color: how much of the ink they explain, the
// ink they leave out (boxes; for markers only marker-shaped leftovers, not a
// line joining them), points with no ink near them, jumps (a step
// between neighbors that leaves the ink, usually a switch at a crossing),
// and series that sit on the same ink as another.
wpd.inkCheck = (function() {
    const median = (v) => wpd.stats.median(v, {
        empty: 0
    });

    // pixels of `color` within `distance`, inside `area` (a Mask or null),
    // not in `exclude`
    function inkMask(imageData, color, distance, area, exclude) {
        return wpd.colorUtils.colorMask(imageData, color, distance, {
            pixels: area || null,
            exclude: exclude
        });
    }

    // a thick segment (half-width r) into mask m
    function drawSegment(m, W, H, ax, ay, bx, by, r) {
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r)),
            x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + r)),
            y0 = Math.max(0, Math.floor(Math.min(ay, by) - r)),
            y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by) + r));
        const dx = bx - ax,
            dy = by - ay,
            len2 = dx * dx + dy * dy;
        const r2 = r * r;
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                // pixel centers
                const px = x + 0.5 - ax,
                    py = y + 0.5 - ay;
                const t = len2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
                const ex = px - t * dx,
                    ey = py - t * dy;
                if (ex * ex + ey * ey <= r2) {
                    m.add(y * W + x);
                }
            }
        }
    }

    // series: [{name, points: [[x, y]] (image pixels), color: [r, g, b],
    // distance, area (wpd.Mask or null), kind: 'line' or 'markers',
    // strokeWidth, markerSize (measured when missing), ordered (a line
    // through the points in their order, not in x order)}]; opts.exclude: a Mask
    // of pixels to leave out (text, legend). Returns one result per series:
    // {name, kind, sparse (points far apart: only offInk is checked),
    // inkPixels, explained (0..1), unexplained: [[x0, y0, x1,
    // y1, pixels]] (largest first), offInk: [point index], jumps: [[x, y]]
    // (middles; jumpSegments: [[x0, y0, x1, y1]] the steps),
    // sameInkAs: name or null, redraw (Mask), ink (Mask)}.
    function check(imageData, series, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const results = series.map((s) => {
            const ink = inkMask(imageData, s.color, s.distance != null ? s.distance : wpd.tuning.colorDistance, s.area || null, opts.exclude);
            const pts = (s.points || []).filter((p) => isFinite(p[0]) && isFinite(p[1]));
            let kind = s.kind;
            let stroke = s.strokeWidth;
            let marker = s.markerSize;
            if (!kind || (kind === 'line' && !stroke) || (kind === 'markers' && !marker)) {
                const cls = wpd.strokeClass.classify(ink, W, H);
                kind = kind || (cls.kind === 'markers' ? 'markers' : 'line');
                stroke = stroke || cls.strokeWidth || wpd.strokeClass.strokeWidth(ink, W, H) || 2;
                marker = marker || cls.markerSize || 8;
            }
            const r = kind === 'markers' ? marker / 2 + 1.5 : Math.max(1, stroke) / 2 + 1.5;
            let sparse = false;
            const redraw = new wpd.Mask(W, H);
            const order = pts.map((p, i) => i);
            const jumps = [],
                jumpSegments = [];
            if (kind === 'markers') {
                pts.forEach((p) => drawSegment(redraw, W, H, p[0], p[1], p[0], p[1], r));
            } else {
                // a line through the points in x order (or in their own
                // order: a traced path, loops included); neighbors farther
                // apart than the usual spacing are not joined
                const gap = s.ordered ? (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]) : (a, b) => b[0] - a[0];
                if (!s.ordered) {
                    order.sort((a, b) => pts[a][0] - pts[b][0] || pts[a][1] - pts[b][1]);
                }
                const steps = [];
                for (let k = 1; k < order.length; k++) {
                    steps.push(gap(pts[order[k - 1]], pts[order[k]]));
                }
                const spacing = median(steps.filter((v) => v > 0.25));
                // points far apart (chosen x values): a straight line between
                // them does not follow the curve
                sparse = spacing > Math.max(15, 5 * stroke);
                const link = Math.max(12, 3 * spacing);
                pts.forEach((p) => drawSegment(redraw, W, H, p[0], p[1], p[0], p[1], r));
                for (let k = 1; k < order.length && !sparse; k++) {
                    const a = pts[order[k - 1]],
                        b = pts[order[k]];
                    if (gap(a, b) > link) {
                        continue;
                    }
                    // a jump: a tall step whose middle is off the ink
                    if (Math.abs(b[1] - a[1]) > Math.max(6, 3 * stroke)) {
                        let on = 0,
                            n = 0;
                        for (let t = 0.25; t <= 0.75; t += 0.125, n++) {
                            const x = Math.floor(a[0] + t * (b[0] - a[0])),
                                y = Math.floor(a[1] + t * (b[1] - a[1]));
                            let hit = false;
                            const q = Math.max(2, Math.ceil(r));
                            for (let dy = -q; dy <= q && !hit; dy++) {
                                for (let dx = -q; dx <= q && !hit; dx++) {
                                    hit = ink.has((y + dy) * W + x + dx);
                                }
                            }
                            on += hit ? 1 : 0;
                        }
                        if (on < 0.5 * n) {
                            jumps.push([+((a[0] + b[0]) / 2).toFixed(1), +((a[1] + b[1]) / 2).toFixed(1)]);
                            jumpSegments.push([a[0], a[1], b[0], b[1]].map((v) => +v.toFixed(1)));
                            continue;
                        }
                    }
                    drawSegment(redraw, W, H, a[0], a[1], b[0], b[1], r);
                }
            }
            // explained ink, and what is left
            let covered = 0,
                explained = 1;
            const left = new wpd.Mask(W, H);
            ink.forEach((i) => {
                if (redraw.has(i)) {
                    covered++;
                } else {
                    left.add(i);
                }
            });
            const comps = left.size && !sparse ? wpd.vision.connectedComponents(left, {
                width: W,
                height: H
            }).components : [];
            let missed;
            if (kind === 'markers') {
                // only marker-shaped leftovers are missed markers (a line
                // joining the markers is not)
                missed = comps.filter((c) => {
                    const w = c.bbox.x1 - c.bbox.x0 + 1,
                        h = c.bbox.y1 - c.bbox.y0 + 1;
                    return Math.min(w, h) >= 0.5 * marker && Math.max(w, h) <= 2.5 * marker && c.area >= 0.3 * w * h;
                });
                const other = left.size - missed.reduce((sum, c) => sum + c.area, 0);
                explained = ink.size - other > 0 ? covered / (ink.size - other) : 1;
            } else {
                const minArea = Math.max(8, 3 * stroke * stroke),
                    minExtent = Math.max(6, 3 * stroke);
                missed = comps.filter((c) => c.area >= minArea &&
                    Math.max(c.bbox.x1 - c.bbox.x0, c.bbox.y1 - c.bbox.y0) + 1 >= minExtent);
                explained = ink.size ? covered / ink.size : 1;
            }
            const unexplained = missed.sort((a, b) => b.area - a.area)
                .map((c) => [c.bbox.x0, c.bbox.y0, c.bbox.x1 + 1, c.bbox.y1 + 1, c.area]);
            // points with no ink near them
            const offInk = [];
            const reach = Math.ceil(r + 1);
            pts.forEach((p, i) => {
                const cx = Math.floor(p[0]),
                    cy = Math.floor(p[1]);
                for (let dy = -reach; dy <= reach; dy++) {
                    for (let dx = -reach; dx <= reach; dx++) {
                        const x = cx + dx,
                            y = cy + dy;
                        if (x >= 0 && y >= 0 && x < W && y < H && dx * dx + dy * dy <= reach * reach && ink.has(y * W + x)) {
                            return;
                        }
                    }
                }
                offInk.push(i);
            });
            return {
                name: s.name,
                kind: kind,
                strokeWidth: kind === 'line' ? +(+stroke).toFixed(1) : undefined,
                markerSize: kind === 'markers' ? +(+marker).toFixed(1) : undefined,
                points: pts.length,
                sparse: sparse,
                inkPixels: ink.size,
                explained: explained,
                unexplained: unexplained,
                offInk: offInk,
                jumps: jumps,
                jumpSegments: jumpSegments,
                sameInkAs: null,
                redraw: redraw,
                ink: ink,
                _pts: pts,
                _r: r
            };
        });
        // series on the same ink: most points of one lie on the other's
        // redraw
        results.forEach((a, i) => {
            results.forEach((b, j) => {
                if (i === j || a.sameInkAs || !a._pts.length) {
                    return;
                }
                const on = a._pts.filter((p) => b.redraw.has(Math.floor(p[1]) * W + Math.floor(p[0]))).length;
                if (on >= 0.6 * a._pts.length && (j < i || on < 0.6 * b._pts.length)) {
                    a.sameInkAs = b.name;
                }
            });
        });
        results.forEach((r) => {
            delete r._pts;
            delete r._r;
        });
        return results;
    }

    // one line per series, e.g. "96% of the ink explained; 2 unexplained
    // regions [x0,y0,x1,y1]...; 1 jump at (x, y)"; ok when nothing is worth a
    // look
    function summary(res) {
        const issues = [];
        const pct = Math.round(100 * res.explained);
        if (res.explained < 0.9 && res.inkPixels > 0 && !res.sparse) {
            issues.push(`${pct}% of the ink explained`);
        }
        if (res.unexplained.length) {
            const show = res.unexplained.slice(0, 3).map((u) => '[' + u.slice(0, 4).join(',') + ']').join(' ');
            issues.push(`${res.unexplained.length} unexplained ink region(s) ${show}${res.unexplained.length > 3 ? ' ...' : ''}`);
        }
        if (res.offInk.length) {
            issues.push(`${res.offInk.length} point(s) off the ink`);
        }
        if (res.jumps.length) {
            issues.push(`${res.jumps.length} jump(s) at ` + res.jumps.slice(0, 3).map((j) => `(${j[0]}, ${j[1]})`).join(' '));
        }
        if (res.sameInkAs) {
            issues.push(`on the same ink as "${res.sameInkAs}"`);
        }
        return {
            ok: issues.length === 0,
            text: issues.length ? issues.join('; ') : res.sparse ? `OK, ${res.points} points on the ink` : `OK, ${pct}% of the ink explained`
        };
    }

    // What a check result means for the user, as places to look at:
    // {missed: stretches of a line with no points, or marks with no point
    // (ink left out next to the points); other: ink of the color away from the
    // points (text, a legend, another curve); offInk: [{index, rect}] points
    // with no ink; jumps: steps between curves}. Each place is {rect: [x0,
    // y0, x1, y1]} (image pixels); left-out pieces close together (the letters
    // of a word) are one place; a point stepped out to and back from is a
    // stray point (offInk), and a step that keeps the slope beside it follows
    // a bend (no jump). points: the [x, y] given to check().
    function issues(res, points) {
        const pts = points || [];
        const xs = pts.map((p) => p[0]).sort((a, b) => a - b);
        const steps = [];
        for (let k = 1; k < xs.length; k++) {
            if (xs[k] - xs[k - 1] > 0.25) {
                steps.push(xs[k] - xs[k - 1]);
            }
        }
        const stroke = res.strokeWidth || 2;
        const near = Math.max(20, 4 * median(steps), 3 * stroke);
        const isNear = (r, sortedPts, limit) => {
            // binary search first point with x >= r[0] - limit
            let lo = 0,
                hi = sortedPts.length;
            const xMin = r[0] - limit,
                xMax = r[2] + limit;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (sortedPts[mid][0] < xMin) {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            const lim2 = limit * limit;
            for (let k = lo; k < sortedPts.length && sortedPts[k][0] <= xMax; k++) {
                const p = sortedPts[k];
                const dx = Math.max(r[0] - p[0], 0, p[0] - r[2]),
                    dy = Math.max(r[1] - p[1], 0, p[1] - r[3]);
                if (dx * dx + dy * dy <= lim2) {
                    return true;
                }
            }
            return false;
        };
        // pieces whose boxes come within `gap` px of each other: one place
        // (sweep-line passes sorted by x0 instead of O(M^3) restart-on-merge)
        const group = (rects, gap) => {
            let out = rects.map((r) => r.slice(0, 4));
            let merged = true;
            while (merged && out.length > 1) {
                merged = false;
                out.sort((a, b) => a[0] - b[0]);
                const alive = new Uint8Array(out.length).fill(1);
                for (let i = 0; i < out.length; i++) {
                    if (!alive[i]) {
                        continue;
                    }
                    const a = out[i];
                    for (let j = i + 1; j < out.length; j++) {
                        if (!alive[j]) {
                            continue;
                        }
                        const b = out[j];
                        if (b[0] - gap > a[2]) {
                            break;
                        }
                        if (a[1] - gap <= b[3] && b[1] - gap <= a[3]) {
                            if (b[0] < a[0]) a[0] = b[0];
                            if (b[1] < a[1]) a[1] = b[1];
                            if (b[2] > a[2]) a[2] = b[2];
                            if (b[3] > a[3]) a[3] = b[3];
                            alive[j] = 0;
                            merged = true;
                        }
                    }
                }
                if (merged) {
                    out = out.filter((r, i) => alive[i]);
                }
            }
            return out.map((r) => ({
                rect: r
            }));
        };
        const r = res.kind === 'markers' ? (res.markerSize || 8) : 6;
        // the jumps, as steps between neighbors in x order
        const order = pts.map((p, i) => i).sort((a, b) => pts[a][0] - pts[b][0] || pts[a][1] - pts[b][1]);
        const at = (x, y) => {
            let lo = 0,
                hi = order.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (pts[order[mid]][0] < x - 0.06) {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            for (let k = lo; k < order.length && pts[order[k]][0] <= x + 0.06; k++) {
                if (Math.abs(pts[order[k]][1] - y) < 0.06) {
                    return k;
                }
            }
            return -1;
        };
        const tall = Math.max(6, 3 * stroke);
        const offInk = new Set(res.offInk);
        let steps2 = (res.jumpSegments || []).map((s) => ({
            seg: s,
            a: at(s[0], s[1]),
            b: at(s[2], s[3])
        })).filter((j) => j.a >= 0 && j.b === j.a + 1);
        // a step that keeps the slope on either side of it follows the curve
        // (a chord across a bend), not a switch
        const slope = (k) => {
            const p = pts[order[k]],
                q = pts[order[k + 1]];
            return q[0] - p[0] > 0.25 ? (q[1] - p[1]) / (q[0] - p[0]) : null;
        };
        steps2 = steps2.filter((j) => {
            const p = pts[order[j.a]],
                q = pts[order[j.b]];
            const fits = (k) => {
                const m = k >= 0 && k + 1 < order.length ? slope(k) : null;
                // within a share of the step itself: a bend, not a switch
                return m != null && Math.abs(q[1] - p[1] - m * (q[0] - p[0])) < Math.max(tall, 0.5 * Math.abs(q[1] - p[1]));
            };
            return !fits(j.a - 1) && !fits(j.b);
        });
        // a step to or from a point off the ink is that point's
        steps2 = steps2.filter((j) => !offInk.has(order[j.a]) && !offInk.has(order[j.b]));
        // out to a point and back (a spike): that point is a stray one, not a
        // switch between curves
        const strays = new Set();
        for (let k = 0; k + 1 < steps2.length; k++) {
            const j = steps2[k],
                n = steps2[k + 1];
            if (j.b === n.a && Math.abs(pts[order[n.b]][1] - pts[order[j.a]][1]) < 2 * tall) {
                strays.add(order[j.b]);
            }
        }
        for (const i of strays) {
            offInk.add(i);
        }
        steps2 = steps2.filter((j) => !strays.has(order[j.a]) && !strays.has(order[j.b]));
        // ink left out next to the points on the curve is a part of it they
        // missed; elsewhere it is something else of the color
        const good = pts.filter((p, i) => !offInk.has(i)).sort((a, b) => a[0] - b[0]);
        let missed = [],
            other = [];
        if (res.kind === 'markers') {
            missed = res.unexplained.map((u) => ({
                rect: u.slice(0, 4)
            }));
        } else {
            const m = [],
                o = [];
            for (const u of res.unexplained) {
                (isNear(u, good, near) ? m : o).push(u);
            }
            missed = group(m, 2 * stroke + 2);
            other = group(o, Math.max(12, 4 * stroke));
        }
        return {
            missed: missed,
            other: other,
            offInk: [...offInk].sort((a, b) => pts[a][0] - pts[b][0]).map((i) => ({
                index: i,
                rect: [pts[i][0] - r, pts[i][1] - r, pts[i][0] + r, pts[i][1] + r]
            })),
            jumps: steps2.map(({
                seg: s
            }) => ({
                rect: [Math.min(s[0], s[2]), Math.min(s[1], s[3]), Math.max(s[0], s[2]), Math.max(s[1], s[3])]
            }))
        };
    }

    return {
        check: check,
        summary: summary,
        issues: issues,
        inkMask: inkMask
    };
})();
