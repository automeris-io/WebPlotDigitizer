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
    const median = (v) => {
        if (!v.length) {
            return 0;
        }
        const s = v.slice().sort((a, b) => a - b);
        const m = s.length >> 1;
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };

    // pixels of `color` within `distance`, inside `area` (a Mask or null),
    // not in `exclude`
    function inkMask(imageData, color, distance, area, exclude) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const m = new wpd.Mask(W, H);
        const d2 = distance * distance;
        const visit = (i) => {
            const dr = d[4 * i] - color[0],
                dg = d[4 * i + 1] - color[1],
                db = d[4 * i + 2] - color[2];
            if (dr * dr + dg * dg + db * db <= d2 && !(exclude && exclude.has(i))) {
                m.add(i);
            }
        };
        if (area) {
            for (const i of area) {
                visit(i);
            }
        } else {
            for (let i = 0; i < W * H; i++) {
                visit(i);
            }
        }
        return m;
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
            const ink = inkMask(imageData, s.color, s.distance != null ? s.distance : 60, s.area || null, opts.exclude);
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
            for (const i of ink) {
                if (redraw.has(i)) {
                    covered++;
                } else {
                    left.add(i);
                }
            }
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

    return {
        check: check,
        summary: summary,
        inkMask: inkMask
    };
})();
