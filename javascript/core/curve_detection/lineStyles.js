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

// Lines of one color told apart by their dash pattern (DOM-free): several
// series drawn in one color (a black and white figure) as solid, dashed,
// dotted, dash-dot and long-dash lines. The pieces of ink are measured
// along their main axis (length, thickness); long pieces are solid lines
// (split into curves by wpd.curveTracker where they cross), short ones are
// dashes or dots, chained end to end into lines: the nearest ends first,
// where the gap continues both pieces' direction (a dot's line goes on
// straight through it). A chain's pattern comes from its pieces: dots
// (length up to twice the thickness), dashes, or both alternating; dashed
// lines with clearly longer dashes than the others (or over 6.5 stroke
// widths) are long-dash. A drawn pattern repeats (most dashes and gaps
// alike) and its gaps are paper. Chains of one pattern are joined across crossings
// and gaps where they continue each other. Legend swatches (left of a text
// line) are read the same way and matched to the patterns.
wpd.lineStyles = (function() {
    const median = (v) => wpd.stats.median(v, {
        empty: 0
    });
    const STYLES = ['solid', 'dashed', 'long-dash', 'dash-dot', 'dotted'];

    // the pieces of ink: pixels, centroid, main axis, length and thickness
    // along it, and the two ends (a stroke width in from the tips)
    function piecesOf(ink, W, H) {
        const cc = wpd.vision.connectedComponents(ink, {
            width: W,
            height: H
        });
        const pix = cc.components.map(() => []);
        const index = new Map(cc.components.map((c, k) => [c.label, k]));
        for (let i = 0; i < W * H; i++) {
            const l = cc.labels[i];
            if (l) {
                pix[index.get(l)].push(i);
            }
        }
        return cc.components.map((c, k) => {
            const [sxx, sxy, syy] = c.cov;
            // main axis of the covariance
            const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
            const ux = Math.cos(theta),
                uy = Math.sin(theta);
            let lo = Infinity,
                hi = -Infinity;
            for (const i of pix[k]) {
                const x = i % W,
                    y = (i - x) / W;
                const t = (x - c.centroid[0]) * ux + (y - c.centroid[1]) * uy;
                lo = Math.min(lo, t);
                hi = Math.max(hi, t);
            }
            const len = hi - lo + 1;
            const thick = c.area / len;
            // spread across the main axis (a crossing of two dashes, an X,
            // spreads more than a dash)
            const across = Math.sqrt(Math.max(0, 0.5 * (sxx + syy) - Math.sqrt(0.25 * (sxx - syy) ** 2 + sxy * sxy)));
            const half = Math.max(0, (len - thick) / 2);
            return {
                k: k,
                pix: pix[k],
                area: c.area,
                bbox: c.bbox,
                c: c.centroid,
                u: [ux, uy],
                len: len,
                thick: thick,
                across: across,
                dot: len <= 2 * thick + 0.5,
                ends: [
                    [c.centroid[0] - ux * half, c.centroid[1] - uy * half],
                    [c.centroid[0] + ux * half, c.centroid[1] + uy * half]
                ]
            };
        });
    }

    const angle = (a, b) => {
        const na = Math.hypot(a[0], a[1]),
            nb = Math.hypot(b[0], b[1]);
        if (na === 0 || nb === 0) {
            return 0;
        }
        return Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (na * nb))));
    };

    // Chain the short pieces end to end: candidate links between ends with a
    // small gap that continue the pieces' directions, best first; each end
    // takes one link (a dot two, on opposite sides), no loops. Returns
    // chains: [{pieces: [piece], gaps: [px]}] in order along the line.
    function chain(pieces, maxGap) {
        const MAX_TURN = 0.45; // radians
        const links = [];
        const cell = Math.max(8, 2 * maxGap);
        const grid = new Map();
        const key = (gx, gy) => gx + ',' + gy;
        pieces.forEach((p) => {
            const g = key(Math.floor(p.c[0] / cell), Math.floor(p.c[1] / cell));
            if (!grid.has(g)) {
                grid.set(g, []);
            }
            grid.get(g).push(p);
        });
        // (long dashes have long gaps: up to 0.7 of the shorter dash)
        const gapOf = (a, b) => Math.max(maxGap, 0.7 * Math.min(a.len, b.len));
        const reachOf = (p) => p.len / 2 + Math.max(maxGap, 0.7 * p.len) + 2;
        for (const a of pieces) {
            const gx = Math.floor(a.c[0] / cell),
                gy = Math.floor(a.c[1] / cell);
            const span = Math.ceil((2 * reachOf(a) + 30) / cell);
            for (let dy = -span; dy <= span; dy++) {
                for (let dx = -span; dx <= span; dx++) {
                    for (const b of grid.get(key(gx + dx, gy + dy)) || []) {
                        if (b.k <= a.k || Math.hypot(b.c[0] - a.c[0], b.c[1] - a.c[1]) > reachOf(a) + reachOf(b)) {
                            continue;
                        }
                        let best = null;
                        for (let ea = 0; ea < 2; ea++) {
                            for (let eb = 0; eb < 2; eb++) {
                                const pa = a.ends[ea],
                                    pb = b.ends[eb];
                                const v = [pb[0] - pa[0], pb[1] - pa[1]];
                                const gap = Math.max(0, Math.hypot(v[0], v[1]) - (a.thick + b.thick) / 2);
                                if (gap > gapOf(a, b)) {
                                    continue;
                                }
                                // the link's direction (centroids for a short gap)
                                const dir = Math.hypot(v[0], v[1]) >= 2 ? v : [b.c[0] - a.c[0], b.c[1] - a.c[1]];
                                let turn = 0;
                                if (!a.dot) {
                                    const out = ea ? a.u : [-a.u[0], -a.u[1]];
                                    turn = Math.max(turn, angle(out, dir));
                                }
                                if (!b.dot) {
                                    const inn = eb ? [-b.u[0], -b.u[1]] : b.u;
                                    turn = Math.max(turn, angle(inn, dir));
                                }
                                if (turn > MAX_TURN) {
                                    continue;
                                }
                                const cost = gap + 3 * turn;
                                if (best == null || cost < best.cost) {
                                    best = {
                                        a: a,
                                        b: b,
                                        ea: ea,
                                        eb: eb,
                                        gap: gap,
                                        cost: cost
                                    };
                                }
                            }
                        }
                        if (best) {
                            links.push(best);
                        }
                    }
                }
            }
        }
        links.sort((p, q) => p.cost - q.cost);
        const parent = pieces.map((p, k) => k);
        const root = (k) => {
            while (parent[k] !== k) {
                parent[k] = parent[parent[k]];
                k = parent[k];
            }
            return k;
        };
        // per piece: its links (a piece with a direction: one per end)
        const nb = pieces.map(() => []);
        const endUsed = pieces.map(() => [false, false]);
        const dotOk = (p, other) => {
            // a dot: at most two links, the line going on straight through it
            if (nb[p.k].length >= 2) {
                return false;
            }
            if (nb[p.k].length === 1) {
                const q = nb[p.k][0].to;
                const inDir = [p.c[0] - q.c[0], p.c[1] - q.c[1]];
                const outDir = [other.c[0] - p.c[0], other.c[1] - p.c[1]];
                return angle(inDir, outDir) <= MAX_TURN;
            }
            return true;
        };
        for (const l of links) {
            const a = l.a,
                b = l.b;
            if (root(a.k) === root(b.k)) {
                continue;
            }
            if (a.dot ? !dotOk(a, b) : endUsed[a.k][l.ea]) {
                continue;
            }
            if (b.dot ? !dotOk(b, a) : endUsed[b.k][l.eb]) {
                continue;
            }
            parent[root(a.k)] = root(b.k);
            endUsed[a.k][l.ea] = true;
            endUsed[b.k][l.eb] = true;
            nb[a.k].push({
                to: b,
                gap: l.gap
            });
            nb[b.k].push({
                to: a,
                gap: l.gap
            });
        }
        // walk each chain from one of its ends
        const seen = new Uint8Array(pieces.length);
        const chains = [];
        for (const p of pieces) {
            if (seen[p.k] || nb[p.k].length > 1) {
                continue;
            }
            const out = {
                pieces: [],
                gaps: []
            };
            let cur = p,
                prev = null;
            for (;;) {
                seen[cur.k] = 1;
                out.pieces.push(cur);
                const next = nb[cur.k].find((n) => n.to !== prev);
                if (!next || seen[next.to.k]) {
                    break;
                }
                out.gaps.push(next.gap);
                prev = cur;
                cur = next.to;
            }
            chains.push(out);
        }
        return chains;
    }

    // the pattern of a run of pieces: 'dotted', 'dash-dot' or 'dashed' (long
    // dashes told later), with the median dash and gap lengths in px
    function patternOf(pieces, gaps) {
        const dots = pieces.filter((p) => p.dot).length;
        const f = dots / pieces.length;
        const dashes = pieces.filter((p) => !p.dot).map((p) => p.len);
        const style = f >= 0.75 ? 'dotted' : f >= 0.25 ? 'dash-dot' : 'dashed';
        const dash = median(dashes.length ? dashes : pieces.map((p) => p.len)),
            gap = median(gaps);
        // a drawn pattern repeats: most dashes (or dots) and gaps alike (a
        // faint line broken up, or markers, are not)
        const alike = (v, m, tol) => Math.abs(v - m) <= Math.max(1.5, tol * m);
        const own = style === 'dotted' ? pieces : pieces.filter((p) => !p.dot);
        const regular = own.filter((p) => alike(p.len, dash, 0.35)).length / Math.max(1, own.length) >= 0.6 &&
            gaps.filter((g) => alike(g, gap, 0.5)).length / Math.max(1, gaps.length) >= 0.6;
        return {
            style: style,
            dash: +dash.toFixed(2),
            gap: +gap.toFixed(2),
            regular: regular
        };
    }

    // points along a chain: per column the middle of its ink, one every
    // xStep px
    function chainPoints(pieces, W, xStep) {
        // per column the middle of one piece's ink (the first piece there)
        const cols = new Map();
        for (const p of pieces) {
            const own = new Map();
            for (const i of p.pix) {
                const x = i % W,
                    y = (i - x) / W;
                const c = own.get(x);
                if (c) {
                    c[0] += y;
                    c[1]++;
                } else {
                    own.set(x, [y, 1]);
                }
            }
            for (const [x, c] of own) {
                if (!cols.has(x)) {
                    cols.set(x, c);
                }
            }
        }
        const xs = [...cols.keys()].sort((a, b) => a - b);
        const out = [];
        let next = -Infinity;
        xs.forEach((x, k) => {
            if (x >= next || k === xs.length - 1) {
                const c = cols.get(x);
                out.push([x + 0.5, +(c[0] / c[1] + 0.5).toFixed(2), false]);
                next = x + xStep;
            }
        });
        return out;
    }

    // the direction a chain leaves at one end (from its last pieces)
    function endDirection(ch, atEnd) {
        const ps = atEnd ? ch.pieces.slice(-3) : ch.pieces.slice(0, 3).reverse();
        if (ps.length >= 2) {
            const a = ps[0].c,
                b = ps[ps.length - 1].c;
            return [b[0] - a[0], b[1] - a[1]];
        }
        const p = ps[0];
        return atEnd ? p.u : [-p.u[0], -p.u[1]];
    }

    // mask: the color's pixels (wpd.Mask, Set or Uint8Array); opts: xStep
    // (px between points, 1), minPieces (3), imageData with color and
    // distance (the mask's: then thin lines broken up by anti-aliasing,
    // inked between their pieces, are not taken for dashes or dots). Returns {strokeWidth, groups:
    // [{style ('solid', 'dashed', 'long-dash', 'dash-dot', 'dotted'), dash,
    // gap (median lengths in px), curves: [{points: [[x, y, interpolated]],
    // crossings (solid lines: [[x0, x1]] followed through crossings), x0, x1,
    // pieces}]}] (most ink first)}.
    function find(mask, W, H, opts) {
        opts = opts || {};
        const xStep = Math.max(1, opts.xStep || 1);
        const minPieces = opts.minPieces || 3;
        const ink = mask instanceof Uint8Array ? mask : new Uint8Array(W * H);
        if (!(mask instanceof Uint8Array)) {
            mask.forEach((i) => {
                ink[i] = 1;
            });
        }
        const pieces = piecesOf(ink, W, H);
        const sw = Math.max(1, wpd.strokeClass.strokeWidth(new wpd.Mask(W, H, ink), W, H) || median(pieces.map((p) => p.thick)));
        // long pieces are solid lines, specks are noise
        const solidLen = Math.max(36, 14 * sw);
        const solid = pieces.filter((p) => p.len >= solidLen);
        // dashes and dots (not the blobs where two dashed lines cross: the
        // lines are joined across them)
        const short = pieces.filter((p) => p.len < solidLen && (p.dot || p.across <= 0.35 * sw + 0.6));
        short.forEach((p, k) => {
            p.k = k;
        });
        const maxGap = Math.max(6, 4 * sw);
        let chains = chain(short, maxGap).filter((c) => c.pieces.length >= minPieces);
        chains.forEach((c) => {
            // left to right
            const a = c.pieces[0].c,
                b = c.pieces[c.pieces.length - 1].c;
            if (b[0] < a[0]) {
                c.pieces.reverse();
                c.gaps.reverse();
            }
            Object.assign(c, patternOf(c.pieces, c.gaps));
            c.x0 = Math.min(...c.pieces.map((p) => p.bbox.x0));
            c.x1 = Math.max(...c.pieces.map((p) => p.bbox.x1));
        });
        // the gaps of a drawn pattern are paper; those of a thin line broken
        // up by anti-aliasing are partly inked (with the image: the color's
        // coverage in the middle of each gap)
        if (opts.imageData && opts.color) {
            const cov = wpd.guidedTrace.coverage(opts.imageData, opts.color, opts.distance || 120).cov;
            const at = (x, y) => {
                const xi = Math.floor(x),
                    yi = Math.floor(y);
                return xi >= 0 && yi >= 0 && xi < W && yi < H ? cov[yi * W + xi] : 0;
            };
            chains.forEach((c) => {
                const v = [];
                for (let k = 1; k < c.pieces.length; k++) {
                    const a = c.pieces[k - 1],
                        b = c.pieces[k];
                    let best = null;
                    for (const ea of a.ends) {
                        for (const eb of b.ends) {
                            const d = Math.hypot(eb[0] - ea[0], eb[1] - ea[1]);
                            if (best == null || d < best.d) {
                                best = {
                                    d: d,
                                    ea: ea,
                                    eb: eb
                                };
                            }
                        }
                    }
                    const mx = (best.ea[0] + best.eb[0]) / 2,
                        my = (best.ea[1] + best.eb[1]) / 2;
                    const n = best.d > 0 ? [-(best.eb[1] - best.ea[1]) / best.d, (best.eb[0] - best.ea[0]) / best.d] : [0, 1];
                    v.push(Math.max(at(mx, my), at(mx + n[0], my + n[1]), at(mx - n[0], my - n[1])));
                }
                c.gapInk = median(v);
            });
            chains = chains.filter((c) => c.gapInk <= 0.35);
        }
        chains = chains.filter((c) => c.regular);
        // dashed: long dashes are clearly longer than the others' (or over
        // 6.5 stroke widths when there is one length)
        const dashed = chains.filter((c) => c.style === 'dashed').sort((a, b) => a.dash - b.dash);
        if (dashed.length) {
            let cut = -1,
                ratio = 1;
            for (let k = 1; k < dashed.length; k++) {
                const r = dashed[k].dash / Math.max(0.5, dashed[k - 1].dash);
                if (r > ratio) {
                    ratio = r;
                    cut = k;
                }
            }
            if (ratio >= 1.6) {
                dashed.slice(cut).forEach((c) => {
                    c.style = 'long-dash';
                });
            } else if (median(dashed.map((c) => c.dash)) >= 6.5 * sw) {
                dashed.forEach((c) => {
                    c.style = 'long-dash';
                });
            }
        }
        // chains of one pattern continuing each other (across a crossing or
        // a gap): joined, nearest first
        const joinGap = Math.max(30, 8 * maxGap);
        for (let joined = true; joined;) {
            joined = false;
            let best = null;
            for (const a of chains) {
                const ea = a.pieces[a.pieces.length - 1].ends;
                const pa = ea[0][0] > ea[1][0] ? ea[0] : ea[1];
                const da = endDirection(a, true);
                for (const b of chains) {
                    if (a === b || a.style !== b.style || b.x0 < a.x1 - 2) {
                        continue;
                    }
                    const eb = b.pieces[0].ends;
                    const pb = eb[0][0] < eb[1][0] ? eb[0] : eb[1];
                    const v = [pb[0] - pa[0], pb[1] - pa[1]];
                    const d = Math.hypot(v[0], v[1]);
                    if (d > joinGap) {
                        continue;
                    }
                    const db = endDirection(b, false);
                    const turn = Math.max(angle(da, v), angle(v, [-db[0], -db[1]]));
                    if (turn > 0.7) {
                        continue;
                    }
                    const cost = d * (1 + 2 * turn);
                    if (best == null || cost < best.cost) {
                        best = {
                            a: a,
                            b: b,
                            cost: cost,
                            gap: d
                        };
                    }
                }
            }
            if (best) {
                best.a.pieces = best.a.pieces.concat(best.b.pieces);
                best.a.gaps = best.a.gaps.concat([best.gap], best.b.gaps);
                best.a.x1 = Math.max(best.a.x1, best.b.x1);
                chains = chains.filter((c) => c !== best.b);
                joined = true;
            }
        }
        const groups = new Map();
        const add = (style, curve, dash, gap) => {
            if (!groups.has(style)) {
                groups.set(style, {
                    style: style,
                    curves: [],
                    dashes: [],
                    gaps: [],
                    ink: 0
                });
            }
            const g = groups.get(style);
            g.curves.push(curve);
            g.dashes.push(dash);
            g.gaps.push(gap);
            g.ink += curve.ink;
        };
        for (const c of chains) {
            const pts = chainPoints(c.pieces, W, xStep);
            add(c.style, {
                points: pts,
                crossings: [],
                x0: c.x0,
                x1: c.x1 + 1,
                pieces: c.pieces.length,
                ink: c.pieces.reduce((s, p) => s + p.area, 0)
            }, c.dash, c.gap);
        }
        if (solid.length) {
            const sm = new wpd.Mask(W, H);
            solid.forEach((p) => p.pix.forEach((i) => sm.add(i)));
            for (const t of wpd.curveTracker.track(sm, W, H, {
                    xStep: xStep
                })) {
                if (t.x1 - t.x0 < solidLen) {
                    continue;
                }
                add('solid', {
                    points: t.points,
                    crossings: t.crossings,
                    x0: t.x0,
                    x1: t.x1,
                    pieces: 1,
                    ink: t.columns * sw
                }, 0, 0);
            }
        }
        const out = [...groups.values()].map((g) => ({
            style: g.style,
            dash: +median(g.dashes).toFixed(2),
            gap: +median(g.gaps).toFixed(2),
            ink: g.ink,
            // top curve first, where it starts
            curves: g.curves.sort((a, b) => a.points[0][1] - b.points[0][1])
        })).sort((a, b) => b.ink - a.ink);
        out.forEach((g) => delete g.ink);
        return {
            strokeWidth: +sw.toFixed(2),
            groups: out
        };
    }

    // The pattern of a legend swatch: the flat pieces of the color in a
    // strip left of a text line's letters (a swatch can be taken into the
    // line as a minus sign), from the label leftwards while the gaps stay
    // small. Returns {style, dash, swatch: [x0, y0, x1, y1] (inclusive)} or
    // null.
    function swatchOf(imageData, line, color, distance, sw) {
        const W = imageData.width,
            H = imageData.height;
        const th = line.y1 - line.y0 + 1;
        const mid = (line.y0 + line.y1) / 2;
        const x0 = Math.max(0, Math.floor(line.x0 - 12 * th)),
            x1 = Math.min(W - 1, line.x1);
        const y0 = Math.max(0, Math.floor(mid - Math.max(3, 0.45 * th))),
            y1 = Math.min(H - 1, Math.ceil(mid + Math.max(3, 0.45 * th)));
        if (x1 - x0 < 6) {
            return null;
        }
        const w = x1 - x0 + 1,
            h = y1 - y0 + 1;
        const local = new Uint8Array(w * h);
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                const rgb = wpd.colorUtils.rgbAt(imageData.data, 4 * (y * W + x), 'over-white');
                if (wpd.colorUtils.rgbDist(rgb, color) <= distance) {
                    local[(y - y0) * w + (x - x0)] = 1;
                }
            }
        }
        // flat pieces only (letters and markers are not a line's dashes),
        // left of the label's first letter
        const all = piecesOf(local, w, h);
        const flat = (p) => p.bbox.y1 - p.bbox.y0 + 1 <= Math.max(4, 2.5 * sw) && p.bbox.y0 > 0 && p.bbox.y1 < h - 1;
        const letters = all.filter((p) => !flat(p) && p.bbox.x0 + x0 >= line.x0 - 1);
        const label = letters.length ? Math.min(...letters.map((p) => p.bbox.x0)) : line.x0 - x0;
        const ps = all.filter((p) => p.area >= 2 && flat(p) && p.bbox.x1 < label).sort((a, b) => b.bbox.x1 - a.bbox.x1);
        if (!ps.length || ps[0].bbox.x1 < label - 1 - Math.max(12, 1.5 * th)) {
            return null;
        }
        // (a piece over 2.2 text heights is a whole solid swatch; gaps grow
        // with the dashes, long dashes have long gaps)
        const wide = (p) => p.bbox.x1 - p.bbox.x0 + 1;
        const run = [ps[0]],
            gaps = [];
        for (const p of ps.slice(1)) {
            const last = run[run.length - 1];
            if (wide(last) >= 2.2 * th) {
                break;
            }
            const gap = last.bbox.x0 - p.bbox.x1 - 1;
            if (gap < 0) {
                continue;
            }
            if (gap > Math.max(6, 0.6 * th, 0.8 * Math.min(wide(p), wide(last))) || Math.abs(p.c[1] - last.c[1]) > 2) {
                break;
            }
            run.push(p);
            gaps.push(gap);
        }
        const width = run[0].bbox.x1 - run[run.length - 1].bbox.x0 + 1;
        if (width < Math.max(10, 1.2 * th)) {
            return null;
        }
        run.reverse();
        // (horizontal: lengths along x)
        run.forEach((p) => {
            p.len = p.bbox.x1 - p.bbox.x0 + 1;
            p.thick = p.area / p.len;
            p.dot = p.len <= 2 * p.thick + 0.5;
        });
        const pat = run.length === 1 ? {
            style: 'solid',
            dash: 0
        } : run.length >= 3 ? patternOf(run, gaps) : {
            style: 'dashed',
            dash: median(run.map((p) => p.len))
        };
        return {
            style: pat.style,
            dash: pat.dash,
            swatch: [run[0].bbox.x0 + x0, Math.min(...run.map((p) => p.bbox.y0)) + y0,
                run[run.length - 1].bbox.x1 + x0, Math.max(...run.map((p) => p.bbox.y1)) + y0
            ]
        };
    }

    // Match legend swatches (lines of the color left of a text line) to the
    // groups: the same pattern, dashes alike for dashed and long-dash. The
    // swatches themselves are not lines of the chart: lines inside one are
    // left out (and groups left with none). Sets group.legend = {index (top
    // to bottom), swatch, label} and returns the swatches found.
    function matchLegend(result, imageData, color, distance, opts) {
        opts = opts || {};
        const text = opts.text || wpd.textDetection.find(imageData);
        const sw = result.strokeWidth || 1.5;
        const entries = [];
        for (const line of text.lines) {
            const s = swatchOf(imageData, line, color, distance, sw);
            if (s) {
                s.label = [Math.max(line.x0, s.swatch[2] + 1), line.y0, line.x1, line.y1];
                entries.push(s);
            }
        }
        const inSwatch = (c) => entries.some((e) => c.points.every(([x, y]) => x >= e.swatch[0] - 2 && x <= e.swatch[2] + 3 &&
            y >= e.swatch[1] - 2 && y <= e.swatch[3] + 3));
        result.groups.forEach((g) => {
            g.curves = g.curves.filter((c) => !inSwatch(c));
        });
        result.groups = result.groups.filter((g) => g.curves.length > 0);
        entries.sort((a, b) => a.swatch[1] - b.swatch[1] || a.swatch[0] - b.swatch[0]);
        entries.forEach((e, k) => {
            e.index = k;
        });
        const DASHED = ['dashed', 'long-dash'];
        const pairs = [];
        entries.forEach((e) => {
            result.groups.forEach((g) => {
                let cost = null;
                if (e.style === g.style) {
                    cost = 0;
                } else if (DASHED.includes(e.style) && DASHED.includes(g.style)) {
                    cost = 1;
                }
                if (cost == null) {
                    return;
                }
                if (DASHED.includes(g.style) && e.dash > 0 && g.dash > 0) {
                    cost += Math.abs(Math.log(e.dash / g.dash));
                }
                pairs.push([cost, e, g]);
            });
        });
        pairs.sort((a, b) => a[0] - b[0]);
        const usedE = new Set(),
            usedG = new Set();
        for (const [, e, g] of pairs) {
            if (usedE.has(e) || usedG.has(g)) {
                continue;
            }
            usedE.add(e);
            usedG.add(g);
            g.legend = {
                index: e.index,
                swatch: e.swatch,
                label: e.label
            };
        }
        return entries;
    }

    // a style name as typed: lower case, 'dash dot' and 'dashdot' as
    // 'dash-dot'; null when not one
    function styleOf(v) {
        const s = String(v == null ? '' : v).trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/^dashdot$/, 'dash-dot')
            .replace(/^longdash$/, 'long-dash');
        return STYLES.includes(s) ? s : null;
    }

    return {
        find: find,
        matchLegend: matchLegend,
        styleOf: styleOf,
        STYLES: STYLES
    };
})();
