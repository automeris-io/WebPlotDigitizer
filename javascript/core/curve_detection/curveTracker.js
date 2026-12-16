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

// Multi-curve tracker (DOM-free): curves of one color that cross or run
// close, followed column by column. Each track predicts its next y from a
// line through its last points; runs of ink in the column go to the tracks
// whose prediction they hold (nearest first). A run that two tracks claim is
// a crossing: each follows its own prediction inside it, and those points
// are flagged interpolated. Runs no track claims start new tracks; a track
// ends after a gap, and pieces are joined again across gaps (dashed lines)
// where one's end, extended, meets the other's start.
wpd.curveTracker = (function() {
    const median = (v) => {
        if (!v.length) {
            return 0;
        }
        const s = v.slice().sort((a, b) => a - b);
        const m = s.length >> 1;
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };

    // least-squares line through the last `hist` points: [slope, y at x]
    function fit(pts, hist) {
        const P = pts.slice(-hist);
        if (P.length < 3) {
            return {
                slope: 0,
                at: () => P[P.length - 1][1]
            };
        }
        let sx = 0,
            sy = 0,
            sxx = 0,
            sxy = 0;
        for (const [px, py] of P) {
            sx += px;
            sy += py;
            sxx += px * px;
            sxy += px * py;
        }
        const n = P.length,
            den = n * sxx - sx * sx;
        const m = den ? (n * sxy - sx * sy) / den : 0;
        return {
            slope: m,
            at: (x) => sy / n + m * (x - sx / n)
        };
    }

    // mask: wpd.Mask or Set of the curves' pixels; opts: box {x0, x1} (the
    // columns to scan), maxGap (columns without ink before a track ends, 12),
    // hist (points in the prediction, 10), minLength (columns, 15), xStep
    // (output spacing in px, 1). Returns tracks, longest first: {points:
    // [[x, y, interpolated]], crossings: [[x0, x1]] (the stretches followed
    // by prediction), x0, x1, interpolated (share)}.
    function track(mask, width, height, opts) {
        opts = opts || {};
        const maxGap = opts.maxGap != null ? opts.maxGap : 12;
        const hist = opts.hist || 10;
        const minLength = opts.minLength != null ? opts.minLength : 15;
        const x0 = Math.max(0, Math.floor(opts.box ? opts.box.x0 : 0)),
            x1 = Math.min(width, Math.ceil(opts.box ? opts.box.x1 : width));
        const tracks = [];
        const widths = [];
        for (let x = x0; x < x1; x++) {
            const runs = wpd.vision.columnRuns(mask, x, width, height);
            if (!runs.length) {
                continue;
            }
            runs.forEach((r) => {
                if (widths.length < 50 || r.weight <= 3 * median(widths.slice(-200))) {
                    widths.push(r.weight);
                }
            });
            const tw = Math.max(1, median(widths.slice(-200)));
            const active = tracks.filter((t) => !t.ended && x - t.lastX <= maxGap);
            tracks.forEach((t) => {
                if (!t.ended && x - t.lastX > maxGap) {
                    t.ended = true;
                }
            });
            // (track, run) pairs within the gate, cheapest first
            const pairs = [];
            for (const t of active) {
                const f = fit(t.pts, hist);
                t._p = f.at(x + 0.5);
                t._slope = f.slope;
                const gate = Math.max(3, tw) + 0.5 * (x - t.lastX - 1) + 0.5 * Math.abs(f.slope);
                for (const r of runs) {
                    const a = r.a,
                        b = r.b + 1;
                    const dist = t._p < a ? a - t._p : t._p > b ? t._p - b : 0;
                    if (dist <= gate) {
                        pairs.push([dist + 0.1 * Math.abs(t._p - r.center), t, r]);
                    }
                }
            }
            pairs.sort((p, q) => p[0] - q[0]);
            const claimed = new Map(),
                placed = new Set();
            for (const [, t, r] of pairs) {
                if (placed.has(t)) {
                    continue;
                }
                placed.add(t);
                if (!claimed.has(r)) {
                    claimed.set(r, []);
                }
                claimed.get(r).push(t);
            }
            for (const [r, ts] of claimed) {
                if (ts.length === 1) {
                    // one curve: the middle of its run (steep parts make tall
                    // runs; their middle is still on the curve)
                    const t = ts[0];
                    const tall = r.weight > 1.8 * tw + Math.abs(t._slope) + 1;
                    // a run much taller than the slope explains, e.g. another
                    // curve touching: follow the prediction inside it
                    const y = tall ? Math.min(r.b + 1, Math.max(r.a, t._p)) : r.center;
                    t.pts.push([x + 0.5, y, tall]);
                    t.lastX = x;
                } else {
                    // crossing: each its own prediction inside the run
                    for (const t of ts) {
                        t.pts.push([x + 0.5, Math.min(r.b + 1, Math.max(r.a, t._p)), true]);
                        t.lastX = x;
                    }
                }
            }
            for (const r of runs) {
                if (!claimed.has(r) && r.weight <= 3 * tw) {
                    tracks.push({
                        pts: [
                            [x + 0.5, r.center, false]
                        ],
                        lastX: x,
                        ended: false
                    });
                }
            }
        }

        // join pieces across gaps: a piece starting after another ends, where
        // the end extended (by its slope) meets the start
        let pieces = tracks.filter((t) => t.pts.length >= 3);
        pieces.sort((a, b) => a.pts[0][0] - b.pts[0][0]);
        const joinGap = Math.max(4 * maxGap, 40);
        let joined = true;
        while (joined) {
            joined = false;
            let best = null;
            for (const a of pieces) {
                const end = a.pts[a.pts.length - 1];
                const fa = fit(a.pts, hist);
                for (const b of pieces) {
                    if (a === b) {
                        continue;
                    }
                    const start = b.pts[0];
                    const gap = start[0] - end[0];
                    if (gap <= 0 || gap > joinGap) {
                        continue;
                    }
                    const off = Math.abs(fa.at(start[0]) - start[1]);
                    const gate = 3 + 0.15 * gap;
                    if (off <= gate && (best == null || off + 0.05 * gap < best.cost)) {
                        best = {
                            a: a,
                            b: b,
                            cost: off + 0.05 * gap
                        };
                    }
                }
            }
            if (best) {
                // b must not have a better predecessor ending later
                best.a.pts = best.a.pts.concat(best.b.pts);
                pieces = pieces.filter((p) => p !== best.b);
                joined = true;
            }
        }

        const xStep = Math.max(1, opts.xStep || 1);
        return pieces.map((t) => {
            const n = t.pts.length;
            const interpolated = t.pts.filter((p) => p[2]).length / n;
            // one point every xStep px, keeping the ends
            const out = [];
            let next = -Infinity;
            t.pts.forEach((p, k) => {
                if (p[0] >= next || k === n - 1) {
                    out.push([+p[0].toFixed(2), +p[1].toFixed(2), !!p[2]]);
                    next = p[0] + xStep;
                }
            });
            // the stretches followed by prediction (crossings), at full
            // resolution: [[x0, x1]]
            const crossings = [];
            let run = null;
            t.pts.forEach((p, k) => {
                if (p[2] && run == null) {
                    run = [p[0], p[0]];
                } else if (p[2]) {
                    run[1] = p[0];
                }
                if ((!p[2] || k === n - 1) && run != null) {
                    crossings.push(run);
                    run = null;
                }
            });
            return {
                points: out,
                crossings: crossings,
                columns: n,
                x0: t.pts[0][0],
                x1: t.pts[n - 1][0],
                interpolated: interpolated
            };
        }).filter((t) => t.columns >= minLength && t.interpolated < 0.6).sort((a, b) => b.columns - a.columns);
    }

    // a distinct point color for the k-th curve after the first
    const COLORS = [
        [200, 0, 0],
        [0, 90, 200],
        [0, 150, 60],
        [180, 0, 180],
        [210, 110, 0],
        [0, 150, 160],
        [120, 70, 20]
    ];

    function trackColor(k) {
        return COLORS[k % COLORS.length].slice();
    }

    // "swap curves here": the points of datasets a and b from pixel x on
    // (x included) change places, e.g. where the tracker followed the wrong
    // branch at a crossing. Swapping again at the same x undoes it.
    function swapFrom(a, b, x) {
        const split = (ds) => {
            const pts = ds.getAllPixels();
            return [pts.filter(p => p.x < x), pts.filter(p => p.x >= x)];
        };
        const [a0, a1] = split(a),
            [b0, b1] = split(b);
        const byX = (p, q) => p.x - q.x;
        a.setAllPixels(a0.concat(b1).sort(byX));
        b.setAllPixels(b0.concat(a1).sort(byX));
        return {
            moved: [a1.length, b1.length]
        };
    }

    // the dataset (other than ds) with a point nearest to pixel p, within
    // maxDistance px: the curve crossing ds there
    function crossingPartner(ds, datasets, p, maxDistance) {
        let best = null,
            bestD = maxDistance == null ? 15 : maxDistance;
        for (const other of datasets) {
            if (other === ds) {
                continue;
            }
            for (const q of other.getAllPixels()) {
                const d = Math.hypot(q.x - p.x, q.y - p.y);
                if (d <= bestD) {
                    bestD = d;
                    best = other;
                }
            }
        }
        return best;
    }

    return {
        track: track,
        trackColor: trackColor,
        swapFrom: swapFrom,
        crossingPartner: crossingPartner
    };
})();
