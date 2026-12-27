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
    const median = (v) => wpd.stats.median(v, {
        empty: 0
    });

    // least-squares line through the last `hist` points: [slope, y at x]
    function fit(pts, hist) {
        const P = pts.slice(-hist);
        if (P.length < 3) {
            return {
                slope: 0,
                at: () => P[P.length - 1][1]
            };
        }
        const f = wpd.vision.linearFit(P.map(p => p[0]), P.map(p => p[1]), null);
        const m = f.slope;
        return {
            slope: m,
            at: (x) => f.meanY + m * (x - f.meanX)
        };
    }

    // least-squares polynomial (degree 1 or 2) through points [[x, y]]:
    // a function of x
    function polyFit(P, degree) {
        const n = P.length;
        const xm = P.reduce((a, p) => a + p[0], 0) / n;
        const d = Math.min(degree, n - 1);
        // normal equations in centered x
        const m = d + 1;
        const A = Array.from({
            length: m
        }, () => new Array(m + 1).fill(0));
        for (const [x, y] of P) {
            const u = x - xm;
            const pw = [1, u, u * u];
            for (let i = 0; i < m; i++) {
                for (let j = 0; j < m; j++) {
                    A[i][j] += pw[i] * pw[j];
                }
                A[i][m] += pw[i] * y;
            }
        }
        // Gaussian elimination
        for (let i = 0; i < m; i++) {
            let piv = i;
            for (let k = i + 1; k < m; k++) {
                if (Math.abs(A[k][i]) > Math.abs(A[piv][i])) {
                    piv = k;
                }
            }
            [A[i], A[piv]] = [A[piv], A[i]];
            if (Math.abs(A[i][i]) < 1e-12) {
                return null;
            }
            for (let k = 0; k < m; k++) {
                if (k !== i) {
                    const f = A[k][i] / A[i][i];
                    for (let j = i; j <= m; j++) {
                        A[k][j] -= f * A[i][j];
                    }
                }
            }
        }
        const c = A.map((row, i) => row[m] / row[i]);
        return (x) => {
            const u = x - xm;
            return c[0] + (m > 1 ? c[1] * u : 0) + (m > 2 ? c[2] * u * u : 0);
        };
    }

    // The global step: where two tracks run merged (both followed by
    // prediction, closer than two strokes), the pairing of the branches
    // entering and leaving is decided by the curves on both sides: smooth
    // fits (quadratic) of each branch over up to `reach` px, extended into
    // the merged stretch, agree there for the right pairing (a crossing
    // continues straight on; touching curves turn back). The tracks are
    // swapped after the stretch when the other pairing agrees clearly
    // better, and the points inside it follow the fits (blended from the
    // entering to the leaving one).
    function resolveCrossings(pieces, tw, reach) {
        reach = reach || 60;
        const col = (p) => Math.floor(p[0]);
        const indexOf = (t) => {
            const m = new Map();
            t.pts.forEach((p, k) => m.set(col(p), k));
            return m;
        };
        const side = (t, a, b) => t.pts.filter((p) => !p[2] && p[0] >= a && p[0] <= b);
        // a line, or a quadratic where it fits better by more than its extra
        // parameter explains (a curve bending); stair-stepped strokes of
        // straight lines stay lines
        const rms = (f, P) => Math.sqrt(P.reduce((a, p) => a + (f(p[0]) - p[1]) ** 2, 0) / P.length);
        const fitSide = (P) => {
            if (P.length < 6) {
                return null;
            }
            const line = polyFit(P, 1);
            const span = P[P.length - 1][0] - P[0][0];
            if (line == null || span < 25 || P.length < 12) {
                return line;
            }
            const quad = polyFit(P, 2);
            if (quad == null) {
                return line;
            }
            const rl = rms(line, P),
                rq = rms(quad, P);
            // BIC: the quadratic's better fit must pay for its parameter
            const n = P.length;
            return n * Math.log((rl * rl + 1e-9) / (rq * rq + 1e-9)) > Math.log(n) ? quad : line;
        };
        // rms difference of two fits over [lo, hi]
        const disagree = (f, g, lo, hi) => {
            let sum = 0,
                n = 0;
            for (let x = lo; x <= hi; x += 1) {
                sum += (f(x) - g(x)) ** 2;
                n++;
            }
            return Math.sqrt(sum / n);
        };
        // A branch leaving a shared run: a piece starting beside a stretch
        // where two tracks share one run (e.g. a curve touching a line, its
        // track carried along the line). The track whose entering fit agrees
        // better with the piece continues on it.
        const cache = new Map();
        const at = (t, x) => {
            if (!cache.has(t)) {
                cache.set(t, indexOf(t));
            }
            const k = cache.get(t).get(x);
            return k == null ? null : t.pts[k];
        };
        for (let c = 0; c < pieces.length; c++) {
            const C = pieces[c];
            const xc = col(C.pts[0]);
            if (C.pts[0][2]) {
                continue;
            }
            // the tracks in a shared run just before the piece starts
            const sharing = pieces.filter((t) => {
                if (t === C || col(t.pts[0]) > xc - 1 || col(t.pts[t.pts.length - 1]) < xc - 1) {
                    return false;
                }
                const p = at(t, xc - 1);
                return p != null && p[2] && Math.abs(C.pts[0][1] - p[1]) <= 4 * tw + 3;
            });
            let pair = null;
            for (let i = 0; i < sharing.length && !pair; i++) {
                for (let j = i + 1; j < sharing.length && !pair; j++) {
                    if (Math.abs(at(sharing[i], xc - 1)[1] - at(sharing[j], xc - 1)[1]) <= 2 * tw + 1) {
                        pair = [sharing[i], sharing[j]];
                    }
                }
            }
            if (!pair) {
                continue;
            }
            const [A, B] = pair;
            // where the shared stretch began
            let xa = xc - 1;
            for (;;) {
                const pa = at(A, xa - 1),
                    pb = at(B, xa - 1);
                if (!(pa && pb && pa[2] && pb[2])) {
                    break;
                }
                xa--;
            }
            const span = Math.min(200, Math.max(reach, xc - xa));
            const AL = fitSide(side(A, xa - span, xa)),
                BL = fitSide(side(B, xa - span, xa)),
                CR = fitSide(side(C, xc, xc + span));
            if (!AL || !BL || !CR) {
                continue;
            }
            const pad = Math.max(0, (8 - (xc - xa)) / 2);
            const dA = disagree(AL, CR, xa - pad, xc + pad),
                dB = disagree(BL, CR, xa - pad, xc + pad);
            const rider = dA <= dB ? A : B,
                stays = rider === A ? B : A;
            rider.pts = rider.pts.filter((p) => p[0] < xc).concat(C.pts);
            // the other track no longer shares its run from here
            for (const p of stays.pts) {
                if (p[0] >= xc) {
                    p[2] = false;
                }
            }
            cache.delete(rider);
            cache.delete(C);
            pieces.splice(c, 1);
            c = -1;
        }

        // pairs of tracks that overlap and both have shared points (kept
        // per track, few: only those in crossings)
        const sharedPts = new Map();
        const sharedOf = (t) => {
            if (!sharedPts.has(t)) {
                sharedPts.set(t, t.pts.filter((p) => p[2]));
            }
            return sharedPts.get(t);
        };
        const shared = pieces.filter((t) => sharedOf(t).length > 0);
        for (let i = 0; i < shared.length; i++) {
            for (let j = i + 1; j < shared.length; j++) {
                const A = shared[i],
                    B = shared[j];
                if (col(A.pts[0]) > col(B.pts[B.pts.length - 1]) || col(B.pts[0]) > col(A.pts[A.pts.length - 1])) {
                    continue;
                }
                // the first shared point after column x
                const seek = (list, x) => {
                    let lo = 0,
                        hi = list.length;
                    while (lo < hi) {
                        const mid = (lo + hi) >> 1;
                        if (col(list[mid]) <= x) {
                            lo = mid + 1;
                        } else {
                            hi = mid;
                        }
                    }
                    return lo;
                };
                // only where both tracks are
                const overlapLo = Math.max(col(A.pts[0]), col(B.pts[0]));
                let sa = sharedOf(A),
                    sb = sharedOf(B),
                    ka = seek(sa, overlapLo - 1),
                    kb = seek(sb, overlapLo - 1);
                for (let guard = 0; guard < 50; guard++) {
                    // the next merged stretch: columns where both are shared
                    // and close (merge of the sorted lists)
                    let xa = null,
                        xb = null;
                    while (ka < sa.length && kb < sb.length) {
                        const ca = col(sa[ka]),
                            cb = col(sb[kb]);
                        if (ca < cb) {
                            ka++;
                        } else if (cb < ca) {
                            kb++;
                        } else {
                            if (Math.abs(sa[ka][1] - sb[kb][1]) <= 2 * tw + 1) {
                                if (xa == null) {
                                    xa = ca;
                                } else if (ca - xb > 3) {
                                    break;
                                }
                                xb = ca;
                            }
                            ka++;
                            kb++;
                        }
                    }
                    if (xa == null) {
                        break;
                    }
                    const span = Math.min(200, Math.max(reach, xb - xa));
                    const AL = fitSide(side(A, xa - span, xa)),
                        BL = fitSide(side(B, xa - span, xa)),
                        AR = fitSide(side(A, xb + 1, xb + 1 + span)),
                        BR = fitSide(side(B, xb + 1, xb + 1 + span));
                    if (!AL || !BL || !AR || !BR) {
                        continue;
                    }
                    // where they must meet: the stretch (at least 8 px)
                    const pad = Math.max(0, (8 - (xb + 1 - xa)) / 2);
                    const u0 = xa - pad,
                        u1 = xb + 1 + pad;
                    const keep = disagree(AL, AR, u0, u1) + disagree(BL, BR, u0, u1),
                        swap = disagree(AL, BR, u0, u1) + disagree(BL, AR, u0, u1);
                    const doSwap = swap < 0.5 * keep && keep - swap > 0.25;
                    if (doSwap) {
                        const cut = xb + 0.5;
                        const a0 = A.pts.filter((p) => p[0] < cut),
                            a1 = A.pts.filter((p) => p[0] >= cut),
                            b0 = B.pts.filter((p) => p[0] < cut),
                            b1 = B.pts.filter((p) => p[0] >= cut);
                        A.pts = a0.concat(b1);
                        B.pts = b0.concat(a1);
                        cache.delete(A);
                        cache.delete(B);
                        sharedPts.delete(A);
                        sharedPts.delete(B);
                    }
                    // carry on after the stretch
                    sa = sharedOf(A);
                    sb = sharedOf(B);
                    ka = seek(sa, xb);
                    kb = seek(sb, xb);
                    // inside the stretch: from the entering fit to the leaving one
                    const fill = (t, L, R) => {
                        for (const p of t.pts) {
                            if (p[0] >= xa && p[0] < xb + 1) {
                                const u = (p[0] - xa) / Math.max(1, xb + 1 - xa);
                                p[1] = (1 - u) * L(p[0]) + u * R(p[0]);
                            }
                        }
                    };
                    fill(A, AL, doSwap ? BR : AR);
                    fill(B, BL, doSwap ? AR : BR);
                }
            }
        }
    }

    // Tracks matched to runs ([cost, track, run] pairs within the gates):
    // each run to at most one track; per group of tracks linked by shared
    // runs, the most tracks matched, then the least total cost (exact for
    // groups of up to 6 tracks, nearest first beyond). Returns [[t, r]].
    function matchRuns(pairs) {
        const byTrack = new Map();
        for (const [cost, t, r] of pairs) {
            if (!byTrack.has(t)) {
                byTrack.set(t, []);
            }
            byTrack.get(t).push([cost, r]);
        }
        // groups: tracks linked through runs they could both take
        const tracks = [...byTrack.keys()];
        const groupOf = new Map();
        const runOwner = new Map();
        let groups = [];
        for (const t of tracks) {
            let g = null;
            for (const [, r] of byTrack.get(t)) {
                if (runOwner.has(r)) {
                    const h = runOwner.get(r);
                    if (g == null) {
                        g = h;
                    } else if (h !== g) {
                        // merge h into g
                        for (const u of h.tracks) {
                            g.tracks.push(u);
                            groupOf.set(u, g);
                        }
                        for (const [rr, owner] of runOwner) {
                            if (owner === h) {
                                runOwner.set(rr, g);
                            }
                        }
                        groups = groups.filter((x) => x !== h);
                    }
                }
            }
            if (g == null) {
                g = {
                    tracks: []
                };
                groups.push(g);
            }
            g.tracks.push(t);
            groupOf.set(t, g);
            for (const [, r] of byTrack.get(t)) {
                runOwner.set(r, g);
            }
        }
        const out = [];
        for (const g of groups) {
            const T = g.tracks;
            let states = 1;
            if (T.length <= 6) {
                for (const t of T) {
                    states *= (byTrack.get(t).length + 1);
                    if (states > 4096) {
                        break;
                    }
                }
            }
            if (T.length > 6 || states > 4096) {
                // nearest first
                const used = new Set();
                const all = [];
                for (const t of T) {
                    for (const [cost, r] of byTrack.get(t)) {
                        all.push([cost, t, r]);
                    }
                }
                all.sort((a, b) => a[0] - b[0]);
                const done = new Set();
                for (const [, t, r] of all) {
                    if (!done.has(t) && !used.has(r)) {
                        done.add(t);
                        used.add(r);
                        out.push([t, r]);
                    }
                }
                continue;
            }
            let best = null;
            const pick = [];
            const used = new Set();
            const search = (k, n, cost) => {
                if (k === T.length) {
                    if (best == null || n > best.n || (n === best.n && cost < best.cost - 1e-9)) {
                        best = {
                            n: n,
                            cost: cost,
                            pick: pick.slice()
                        };
                    }
                    return;
                }
                for (const [c, r] of byTrack.get(T[k])) {
                    if (!used.has(r)) {
                        used.add(r);
                        pick.push([T[k], r]);
                        search(k + 1, n + 1, cost + c);
                        pick.pop();
                        used.delete(r);
                    }
                }
                search(k + 1, n, cost);
            };
            search(0, 0, 0);
            out.push(...best.pick);
        }
        return out;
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
            // the stroke width: from the runs established tracks follow
            // alone (specks would make it thinner); every run at first
            if (widths.length < 20) {
                runs.forEach((r) => widths.push(r.weight));
            }
            const tw = Math.max(1, median(widths.slice(-200)));
            // a young track (a few points) ends sooner: with its gate
            // widening over a long gap it would pick up specks
            const gapOf = (t) => t.pts.length < 5 ? Math.min(3, maxGap) : maxGap;
            const active = tracks.filter((t) => !t.ended && x - t.lastX <= gapOf(t));
            tracks.forEach((t) => {
                if (!t.ended && x - t.lastX > gapOf(t)) {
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
            // a run to each established track first, nearest first; then
            // those left over share the run they are nearest (a crossing);
            // then young tracks (a few points, e.g. started by a speck beside
            // a curve) take runs no one has, never sharing one: they would
            // ride along a curve as its shadow
            const young = (t) => t.pts.length < 5;
            // a speck (a run much thinner than the strokes) is no place to
            // go unless it is the nearest: a track in a crossing would leave
            // the curve for it
            const nearest = new Map();
            for (const [cost, t] of pairs) {
                if (!nearest.has(t)) {
                    nearest.set(t, cost);
                }
            }
            const speck = (cost, t, r) => r.weight < 0.6 * tw && cost > nearest.get(t) + 0.5;
            // the established tracks matched to runs jointly: as many tracks
            // as possible on runs of their own, then the least total cost
            // (nearest-first could give one track's run to another and
            // leave it sharing)
            const ok = pairs.filter(([cost, t, r]) => !young(t) && !speck(cost, t, r));
            for (const [t, r] of matchRuns(ok)) {
                placed.add(t);
                claimed.set(r, [t]);
            }
            for (const [, t, r] of pairs) {
                if (placed.has(t) || !claimed.has(r) || young(t)) {
                    continue;
                }
                placed.add(t);
                claimed.get(r).push(t);
            }
            for (const [, t, r] of pairs) {
                if (placed.has(t) || claimed.has(r)) {
                    continue;
                }
                placed.add(t);
                claimed.set(r, [t]);
            }
            for (const [r, ts] of claimed) {
                if (ts.length === 1 && ts[0].pts.length >= 5 && r.weight <= 3 * tw) {
                    widths.push(r.weight);
                }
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
                // new tracks from stroke-sized runs (not specks)
                if (!claimed.has(r) && r.weight <= 3 * tw && r.weight >= 0.6 * tw) {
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
        const fitCache = new Map();
        const fitOf = (p) => {
            if (!fitCache.has(p)) {
                fitCache.set(p, fit(p.pts, hist));
            }
            return fitCache.get(p);
        };
        const lowerByStartX = (x) => {
            let lo = 0,
                hi = pieces.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (pieces[mid].pts[0][0] <= x) {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            return lo;
        };
        let joined = true;
        while (joined) {
            joined = false;
            let best = null;
            for (const a of pieces) {
                const end = a.pts[a.pts.length - 1];
                const fa = fitOf(a);
                const startIdx = lowerByStartX(end[0]);
                for (let bi = startIdx; bi < pieces.length; bi++) {
                    const b = pieces[bi];
                    if (a === b) {
                        continue;
                    }
                    const start = b.pts[0];
                    const gap = start[0] - end[0];
                    if (gap > joinGap) {
                        break;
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
                fitCache.delete(best.a);
                fitCache.delete(best.b);
                pieces = pieces.filter((p) => p !== best.b);
                joined = true;
            }
        }

        if (opts.resolve !== false) {
            resolveCrossings(pieces, Math.max(1, median(widths.slice(-200))));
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
