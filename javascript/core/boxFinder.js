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

// Box plots (DOM-free). boxAt: the box around a point inside it (its sides,
// then the rows between them that the box covers), its edges (an outline's
// middle, or a filled box's edge at half coverage), the median (a stroke
// across the box inside it), the whiskers (wpd.errorBarFinder.followSide
// from the middle of each edge) and the outliers (compact marks beyond the
// whiskers in the box's band). findAll: every box in an area. 'y' boxes are
// vertical (values along y), 'x' boxes horizontal.
wpd.boxFinder = (function() {

    function view(imageData, dir) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const vertical = dir !== 'x';
        return {
            nAlong: vertical ? H : W,
            nAcross: vertical ? W : H,
            // the byte offset of pixel (c, r) in the image data
            offset: vertical ? (c, r) => (r * W + c) * 4 : (c, r) => (c * W + r) * 4,
            rgb: vertical ? (c, r) => {
                const i = (r * W + c) * 4;
                return [d[i], d[i + 1], d[i + 2]];
            } : (c, r) => {
                const i = (c * W + r) * 4;
                return [d[i], d[i + 1], d[i + 2]];
            },
            toImage: vertical ? (c, r) => ({
                x: c,
                y: r
            }) : (c, r) => ({
                x: r,
                y: c
            })
        };
    }

    function context(imageData, dir, paper) {
        const v = view(imageData, dir);
        paper = paper || wpd.colorUtils.paperColor(imageData);
        const paperLab = wpd.colorAnalyzer.rgbToLab(paper[0], paper[1], paper[2]);
        // Lab by color (24-bit RGB): an image has far fewer colors than
        // pixels; pixels of one color share the (read-only) array. Data
        // other than bytes: by pixel
        const d = imageData.data;
        const bytes = d instanceof Uint8ClampedArray || d instanceof Uint8Array;
        const cache = new Map();
        const lab = (c, r) => {
            const i = v.offset(c, r);
            const key = bytes ? (d[i] << 16) | (d[i + 1] << 8) | d[i + 2] : -1 - i;
            let e = cache.get(key);
            if (e === undefined) {
                e = wpd.colorAnalyzer.rgbToLab(d[i], d[i + 1], d[i + 2]);
                cache.set(key, e);
            }
            return e;
        };
        const inside = (c, r) => c >= 0 && r >= 0 && c < v.nAcross && r < v.nAlong;
        return {
            v: v,
            paper: paper,
            paperLab: paperLab,
            lab: lab,
            inside: inside,
            dE: (c, r, ref) => wpd.colorAnalyzer.deltaE(lab(c, r), ref),
            isPaper: (c, r) => !inside(c, r) || wpd.colorAnalyzer.deltaE(lab(c, r), paperLab) < wpd.tuning.paperDeltaE
        };
    }

    const median = (a) => wpd.stats.median(a, {
        upper: true,
        empty: null
    });

    // the box's color at the click: the commonest color along the value
    // axis near it (not a stroke the click may be on)
    function fillAt(ctx, c, r) {
        const labs = [];
        for (let k = -6; k <= 6; k++) {
            if (ctx.inside(c, r + k)) {
                labs.push(ctx.lab(c, r + k));
            }
        }
        let best = null,
            bestN = -1;
        for (const a of labs) {
            const n = labs.filter(b => wpd.colorAnalyzer.deltaE(a, b) < 10).length;
            if (n > bestN) {
                bestN = n;
                best = a;
            }
        }
        return best;
    }

    // a side of the box in row r, going from c in direction s: an outline's
    // middle or a fill's edge at half coverage (across coordinate), or null
    function sideIn(ctx, F, fillIsPaper, c, r, s, maxW) {
        const coverage = (cc) => {
            const full = wpd.colorAnalyzer.deltaE(F, ctx.paperLab);
            return full > 0 ? Math.max(0, Math.min(1, 1 - ctx.dE(cc, r, F) / full)) : 0;
        };
        for (let k = 1; k <= maxW; k++) {
            const cc = c + s * k;
            if (!ctx.inside(cc, r)) {
                return null;
            }
            if (ctx.dE(cc, r, F) < 12) {
                continue;
            }
            if (!ctx.isPaper(cc, r)) {
                // a stroke (the outline): its middle, weighted by ink
                let sw = 0,
                    sp = 0,
                    q = cc;
                while (ctx.inside(q, r) && !ctx.isPaper(q, r) && (fillIsPaper || ctx.dE(q, r, F) >= 12) && Math.abs(q - cc) < 8) {
                    const w = Math.min(1, ctx.dE(q, r, ctx.paperLab) / wpd.tuning.fullInkDeltaE);
                    sw += w;
                    sp += w * (q + 0.5);
                    q += s;
                }
                // an outline has paper (or the box) beyond it
                return sw > 0 ? sp / sw : null;
            }
            if (fillIsPaper) {
                continue; // paper inside an unfilled box
            }
            // the fill's edge: coverage of the boundary pixel
            const a = coverage(cc);
            return s > 0 ? cc + a : cc + 1 - a;
        }
        return null;
    }

    // boxAt(imageData, x, y, {dir, paper, extent: [lo, hi] along}) →
    // {dir, edges: [{x, y}, {x, y}] (middles of the box's two value edges,
    // toward smaller then larger coordinates), median: {x, y} or null,
    // whiskers: [{x, y, cap} | null, ...], half (half width), outliers:
    // [{x, y}]} or null
    function boxAt(imageData, x, y, opts) {
        opts = opts || {};
        const dir = opts.dir === 'x' ? 'x' : 'y';
        const ctx = context(imageData, dir, opts.paper);
        const v = ctx.v;
        const along = dir === 'y' ? y : x,
            across = dir === 'y' ? x : y;
        const r0 = Math.floor(along),
            c0 = Math.floor(across);
        if (!ctx.inside(c0, r0)) {
            return null;
        }
        const F = fillAt(ctx, c0, r0);
        const fillIsPaper = wpd.colorAnalyzer.deltaE(F, ctx.paperLab) < wpd.tuning.paperDeltaE;
        const maxW = Math.round(0.4 * v.nAcross);

        // the sides: median over rows near the click
        const lefts = [],
            rights = [];
        for (let k = -4; k <= 4; k++) {
            const l = sideIn(ctx, F, fillIsPaper, c0, r0 + k, -1, maxW),
                rr = sideIn(ctx, F, fillIsPaper, c0, r0 + k, 1, maxW);
            if (l != null && rr != null) {
                lefts.push(l);
                rights.push(rr);
            }
        }
        if (lefts.length < 3) {
            return null;
        }
        const xl = median(lefts),
            xr = median(rights);
        const width = xr - xl;
        if (width < 4) {
            return null;
        }
        const cx = (xl + xr) / 2;

        // rows the box covers: both sides there
        const sideInk = (rr) => {
            const l = Math.floor(xl),
                rgt = Math.floor(xr);
            return (!ctx.isPaper(l, rr) || !ctx.isPaper(l + 1, rr)) && (!ctx.isPaper(rgt, rr) || !ctx.isPaper(rgt - 1, rr));
        };
        const inner = [];
        const n = Math.max(1, Math.min(15, Math.floor(0.7 * width)));
        for (let i = 0; i < n; i++) {
            inner.push(Math.floor(xl + width * (0.15 + 0.7 * (i + 0.5) / n)));
        }
        // share of the inner columns in row rr that are a stroke (not the
        // fill, not paper)
        const strokeShare = (rr) => {
            if (rr < 0 || rr >= v.nAlong) {
                return 0;
            }
            let k = 0;
            for (const c of inner) {
                if (!ctx.isPaper(c, rr) && ctx.dE(c, rr, F) > 20) {
                    k++;
                }
            }
            return k / inner.length;
        };
        // inside a filled box, a line of any other color (paper too: a
        // white median) is a stroke
        const lineShare = (rr) => {
            if (fillIsPaper) {
                return strokeShare(rr);
            }
            let k = 0;
            for (const c of inner) {
                if (ctx.dE(c, rr, F) > 20) {
                    k++;
                }
            }
            return k / inner.length;
        };
        // non-paper share (a filled box's coverage)
        const fillShare = (rr) => {
            if (rr < 0 || rr >= v.nAlong) {
                return 0;
            }
            const full = wpd.colorAnalyzer.deltaE(F, ctx.paperLab);
            let sum = 0;
            for (const c of inner) {
                sum += full > 0 ? Math.max(0, Math.min(1, ctx.dE(c, rr, ctx.paperLab) / full)) : 0;
            }
            return sum / inner.length;
        };
        if (!sideInk(r0)) {
            return null;
        }
        // (over a line across the box that hides its sides, e.g. a white
        // median on a filled box: up to 4 rows when the box goes on)
        const inRange = (q) => q >= 0 && q < v.nAlong;
        const ends = [-1, 1].map(s => {
            let t = r0;
            for (;;) {
                if (inRange(t + s) && sideInk(t + s)) {
                    t += s;
                    continue;
                }
                let g = 1;
                while (g <= 4 && inRange(t + s * g) && !sideInk(t + s * g)) {
                    g++;
                }
                if (g <= 4 && inRange(t + s * (g + 1)) && sideInk(t + s * g) && sideInk(t + s * (g + 1))) {
                    t += s * g;
                    continue;
                }
                return t;
            }
        });
        if (ends[1] - ends[0] < 2) {
            return null;
        }

        // each edge: an outline band's middle, else the fill's edge
        const edgeOf = (t, s) => {
            const band = [];
            for (let q = t; Math.abs(q - t) < 6; q -= s) {
                if (strokeShare(q) >= 0.5) {
                    band.push(q);
                } else if (band.length > 0) {
                    break;
                } else if (Math.abs(q - t) > 1) {
                    break;
                }
            }
            if (band.length > 0) {
                let sw = 0,
                    sp = 0;
                for (const q of band.concat([band[0] + s, band[band.length - 1] - s])) {
                    const w = strokeShare(q);
                    sw += w;
                    sp += w * (q + 0.5);
                }
                return {
                    pos: sp / sw,
                    band: band
                };
            }
            if (fillIsPaper) {
                return null;
            }
            const a = fillShare(t + s);
            return {
                pos: s < 0 ? t - a : t + 1 + a,
                band: []
            };
        };
        const e0 = edgeOf(ends[0], -1),
            e1 = edgeOf(ends[1], 1);
        if (e0 == null || e1 == null) {
            return null;
        }

        // the median: the strongest stroke across the box between the edges
        const from = e0.band.length ? Math.max(...e0.band) + 1 : ends[0] + 1,
            to = e1.band.length ? Math.min(...e1.band) - 1 : ends[1] - 1;
        let med = null;
        let run = [];
        const runs = [];
        for (let q = from; q <= to; q++) {
            if (lineShare(q) >= 0.7) {
                run.push(q);
            } else if (run.length) {
                runs.push(run);
                run = [];
            }
        }
        if (run.length) {
            runs.push(run);
        }
        if (runs.length > 0) {
            let best = null,
                bestW = -1;
            for (const rr of runs) {
                const w = rr.reduce((a, q) => a + lineShare(q), 0);
                if (w > bestW) {
                    bestW = w;
                    best = rr;
                }
            }
            let sw = 0,
                sp = 0;
            for (const q of best.concat([best[0] - 1, best[best.length - 1] + 1])) {
                const w = q >= from && q <= to ? lineShare(q) : 0;
                sw += w;
                sp += w * (q + 0.5);
            }
            med = sp / sw;
        }

        // whiskers from the middle of each edge
        const imgAt = (c, r) => v.toImage(c, r);
        const whiskers = [
            [e0, -1],
            [e1, 1]
        ].map(([e, s]) => {
            const start = imgAt(cx, e.pos);
            return wpd.errorBarFinder.followSide(imageData, start.x, start.y, {
                dir: dir,
                side: s,
                paper: ctx.paper,
                bodyMax: 8
            });
        });

        const box = {
            dir: dir,
            edges: [imgAt(cx, e0.pos), imgAt(cx, e1.pos)],
            median: med != null ? imgAt(cx, med) : null,
            whiskers: whiskers,
            half: width / 2
        };
        box.outliers = outliersOf(ctx, box, cx, width, whiskers, e0.pos, e1.pos, opts.extent);
        return box;
    }

    // compact marks in the box's band beyond each whisker (or edge)
    function outliersOf(ctx, box, cx, width, whiskers, a0, a1, extent) {
        const v = ctx.v;
        const out = [];
        const c0 = Math.max(0, Math.floor(cx - Math.max(width / 2, 6))),
            c1 = Math.min(v.nAcross - 1, Math.ceil(cx + Math.max(width / 2, 6)));
        const lo = extent ? Math.max(0, Math.floor(extent[0])) : 0,
            hi = extent ? Math.min(v.nAlong - 1, Math.ceil(extent[1])) : v.nAlong - 1;
        const ranges = [];
        const w0 = whiskers[0] != null ? (box.dir === 'y' ? whiskers[0].y : whiskers[0].x) : a0;
        const w1 = whiskers[1] != null ? (box.dir === 'y' ? whiskers[1].y : whiskers[1].x) : a1;
        ranges.push([lo, Math.floor(w0) - 3]);
        ranges.push([Math.ceil(w1) + 3, hi]);
        for (const [r0, r1] of ranges) {
            if (r1 - r0 < 2) {
                continue;
            }
            const W = c1 - c0 + 1,
                H = r1 - r0 + 1;
            const mask = new Uint8Array(W * H);
            for (let r = r0; r <= r1; r++) {
                for (let c = c0; c <= c1; c++) {
                    if (ctx.dE(c, r, ctx.paperLab) > 25) {
                        mask[(r - r0) * W + c - c0] = 1;
                    }
                }
            }
            const comps = wpd.vision.connectedComponents(mask, {
                width: W,
                height: H
            }).components;
            for (const k of comps) {
                const bw = k.bbox.x1 - k.bbox.x0 + 1,
                    bh = k.bbox.y1 - k.bbox.y0 + 1;
                // a marker: compact, not cut by the band's sides or ends
                if (k.area < 4 || bw > 30 || bh > 30 || bw > 2.5 * bh || bh > 2.5 * bw ||
                    k.bbox.x0 === 0 || k.bbox.x1 === W - 1 || k.bbox.y0 === 0 || k.bbox.y1 === H - 1) {
                    continue;
                }
                // its middle: the bounding box (hollow and filled alike);
                // longer than wide along the value axis: two overlapping
                // markers, one at each end (the width is the marker's size)
                const mc = c0 + (k.bbox.x0 + k.bbox.x1 + 1) / 2;
                if (bh > 1.3 * bw) {
                    out.push(v.toImage(mc, r0 + k.bbox.y0 + bw / 2));
                    out.push(v.toImage(mc, r0 + k.bbox.y1 + 1 - bw / 2));
                } else {
                    out.push(v.toImage(mc, r0 + (k.bbox.y0 + k.bbox.y1 + 1) / 2));
                }
            }
        }
        return out;
    }

    // findAll(imageData, {dir, area: {x0, y0, x1, y1}, paper}) → boxes (as
    // boxAt) in order along the category axis
    function findAll(imageData, opts) {
        opts = opts || {};
        const dir = opts.dir === 'x' ? 'x' : 'y';
        const ctx = context(imageData, dir, opts.paper);
        const v = ctx.v;
        const area = opts.area || {
            x0: 0,
            y0: 0,
            x1: imageData.width - 1,
            y1: imageData.height - 1
        };
        // the area in view coordinates
        const a = dir === 'y' ? {
            c0: area.x0,
            c1: area.x1,
            r0: area.y0,
            r1: area.y1
        } : {
            c0: area.y0,
            c1: area.y1,
            r0: area.x0,
            r1: area.x1
        };
        const c0 = Math.max(0, Math.ceil(a.c0) + 2),
            c1 = Math.min(v.nAcross - 1, Math.floor(a.c1) - 2),
            r0 = Math.max(0, Math.ceil(a.r0) + 2),
            r1 = Math.min(v.nAlong - 1, Math.floor(a.r1) - 2);
        const W = c1 - c0 + 1,
            H = r1 - r0 + 1;
        if (W < 5 || H < 5) {
            return [];
        }
        const mask = new Uint8Array(W * H);
        for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
                if (ctx.dE(c, r, ctx.paperLab) > 25) {
                    mask[(r - r0) * W + c - c0] = 1;
                }
            }
        }
        // grid lines and frames across the area: long runs across
        for (let r = 0; r < H; r++) {
            let s = -1;
            for (let c = 0; c <= W; c++) {
                const on = c < W && mask[r * W + c];
                if (on && s < 0) {
                    s = c;
                } else if (!on && s >= 0) {
                    if (c - s > 0.6 * W) {
                        mask.fill(0, r * W + s, r * W + c);
                    }
                    s = -1;
                }
            }
        }
        const lab = wpd.vision.connectedComponents(mask, {
            width: W,
            height: H
        });
        const boxes = [];
        // largest pieces first; a piece in the band of a box found already
        // (its outliers, its whisker caps) is part of that box
        const across = (p) => dir === 'y' ? p.x : p.y;
        const pieces = lab.components.slice().sort((p, q) => q.area - p.area);
        for (const k of pieces) {
            const kc = c0 + (k.bbox.x0 + k.bbox.x1 + 1) / 2;
            if (boxes.some(b => Math.abs(across(b.edges[0]) - kc) < b.half + 2)) {
                continue;
            }
            const bw = k.bbox.x1 - k.bbox.x0 + 1,
                bh = k.bbox.y1 - k.bbox.y0 + 1;
            if (bw < 5 || bh < 6 || k.area < 20) {
                continue;
            }
            // the rows where the piece is widest: the box
            let maxW = 0;
            const widths = [];
            for (let y = k.bbox.y0; y <= k.bbox.y1; y++) {
                let mn = Infinity,
                    mx = -Infinity;
                for (let x = k.bbox.x0; x <= k.bbox.x1; x++) {
                    if (lab.labels[y * W + x] === k.label) {
                        mn = Math.min(mn, x);
                        mx = Math.max(mx, x);
                    }
                }
                const w = mx >= mn ? mx - mn + 1 : 0;
                widths.push([y, w, mn, mx]);
                maxW = Math.max(maxW, w);
            }
            const wide = widths.filter(q => q[1] >= 0.85 * maxW);
            if (wide.length < 2 || maxW < 5) {
                continue;
            }
            const mid = wide[wide.length >> 1];
            // a click inside the box, off its median: a quarter of the way
            // through the wide rows
            const pick = wide[Math.floor(wide.length / 4)] || mid;
            const click = v.toImage(c0 + (pick[2] + pick[3] + 1) / 2, r0 + (pick[0] + mid[0]) / 2 + 0.5);
            const box = boxAt(imageData, click.x, click.y, {
                dir: dir,
                paper: ctx.paper,
                extent: [r0, r1]
            });
            if (box != null && box.half >= 3 && !boxes.some(b => Math.abs(across(b.edges[0]) - across(box.edges[0])) < b.half)) {
                boxes.push(box);
            }
        }
        boxes.sort((p, q) => dir === 'y' ? p.edges[0].x - q.edges[0].x : p.edges[0].y - q.edges[0].y);
        return boxes;
    }

    return {
        boxAt: boxAt,
        findAll: findAll
    };
})();
