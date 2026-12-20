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

// Error bars at a point (a marker's center or a bar's end): the thin stem
// leaving the point along the value axis, followed to its end: a cap (a
// short stroke across it, whose middle is the end) or the stem's own end.
// The stem's color comes from a side where it runs over paper, so a stem
// drawn over a bar is followed inside the bar too; a side with no stem
// mirrors the other. DOM-free.
wpd.errorBarFinder = (function() {

    const INK = 20; // ΔE from paper: ink
    const STEM_COLOR = 28; // ΔE from the stem's color: stem

    // pixel access along the stem: `along` is the coordinate the stem runs
    // in (y for vertical error bars), `across` the other one
    function view(imageData, dir) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const vertical = dir !== 'x';
        return {
            nAlong: vertical ? H : W,
            nAcross: vertical ? W : H,
            index: vertical ? (c, r) => (r * W + c) * 4 : (c, r) => (c * W + r) * 4,
            rgb(c, r) {
                const i = this.index(c, r);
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

    // Lab of every pixel and its ink strength (0..1) against the paper
    function labCache(v, paperLab) {
        const cache = new Map();
        return (c, r) => {
            const key = r * v.nAcross + c;
            let e = cache.get(key);
            if (e === undefined) {
                const rgb = v.rgb(c, r);
                const lab = wpd.colorAnalyzer.rgbToLab(rgb[0], rgb[1], rgb[2]);
                e = {
                    rgb: rgb,
                    lab: lab,
                    ink: wpd.colorAnalyzer.deltaE(lab, paperLab)
                };
                cache.set(key, e);
            }
            return e;
        };
    }

    // the run of `isInk` pixels in row r nearest to `center` (within
    // `search`): {lo, hi, width, center}, null if none
    function runAt(v, isInk, r, center, search) {
        if (r < 0 || r >= v.nAlong) {
            return null;
        }
        const c0 = Math.floor(center);
        let start = -1;
        for (let k = 0; k <= search && start < 0; k++) {
            for (const c of k === 0 ? [c0] : [c0 - k, c0 + k]) {
                if (c >= 0 && c < v.nAcross && isInk(c, r)) {
                    start = c;
                    break;
                }
            }
        }
        if (start < 0) {
            return null;
        }
        let lo = start,
            hi = start;
        while (lo - 1 >= 0 && isInk(lo - 1, r)) {
            lo--;
        }
        while (hi + 1 < v.nAcross && isInk(hi + 1, r)) {
            hi++;
        }
        return {
            lo: lo,
            hi: hi,
            width: hi - lo + 1,
            center: (lo + hi + 1) / 2
        };
    }

    // Follow one side (s = -1 toward smaller `along`, +1 toward larger)
    // from row r0. `withBody`: the first rows may be the marker or bar
    // (wider than a stem) before the stem starts. Returns {end (along
    // coordinate), cap, center, width, rows (stem rows)} or null.
    function follow(v, isInk, strength, r0, c0, s, opt) {
        let center = opt.center != null ? opt.center : c0;
        // the body: rows wider than a stem
        let k = 0;
        const first = runAt(v, isInk, r0, center, 2);
        let bodyWidth = first != null ? first.width : 0;
        // the stem leaves the marker's middle, not the click (a click a few
        // pixels off a large marker's center): the middle of the narrowest
        // row near the click (a line through the marker widens some rows)
        if (opt.center == null && opt.withBody && first != null && first.width > 7) {
            let best = first;
            const reach = Math.min(12, Math.floor(first.width / 4));
            for (let d = -reach; d <= reach; d++) {
                const run = runAt(v, isInk, r0 + d, center, 2);
                if (run != null && run.width > 7 && run.width < best.width) {
                    best = run;
                }
            }
            center = best.center;
            bodyWidth = best.width;
        }
        // sizes grow with the marker (a chart exported at high resolution:
        // 70 px markers, 10 px stems and caps): the body up to the
        // marker's width (a click off its middle), the stem's width up to a
        // third of the marker's
        const bodyMax = Math.max(opt.bodyMax, bodyWidth);
        const stemMax = opt.stemMax != null ? opt.stemMax : bodyWidth > 7 ?
            Math.min(Math.max(7, Math.floor(bodyWidth / 3)), Math.max(3, Math.floor(0.6 * bodyWidth))) : Math.max(3, bodyWidth + 1);
        if (opt.withBody && first != null) {
            while (k <= bodyMax) {
                const run = runAt(v, isInk, r0 + s * k, center, 2);
                if (run == null || run.width <= stemMax) {
                    break;
                }
                k++;
            }
            if (k > bodyMax) {
                return null; // inside something larger than a marker
            }
        } else {
            // skip up to bodyMax rows to reach the stem (a marker of another
            // color or filled with paper, a bar's edge)
            // (two narrow rows in line: not a thin spot of a ring)
            const narrow = (q) => {
                const run = runAt(v, isInk, r0 + s * q, center, 1);
                return run != null && run.width <= stemMax && Math.abs(run.center - center) <= 1.6;
            };
            while (k <= bodyMax) {
                if (narrow(k) && narrow(k + 1)) {
                    break;
                }
                k++;
            }
            if (k > bodyMax) {
                return null;
            }
        }
        // the stem
        const stem = [];
        let lastStem = -1,
            gap = 0,
            cap = null,
            blocked = false;
        // once the stem is measured, rows 2 px wider are something else
        let limit = stemMax;
        for (; k < opt.maxLength; k++) {
            const r = r0 + s * k;
            const run = runAt(v, isInk, r, center, 1);
            if (run != null && run.width <= limit && Math.abs(run.center - center) <= 1.6) {
                stem.push({
                    r: r,
                    lo: run.lo,
                    hi: run.hi,
                    width: run.width,
                    center: run.center
                });
                if (stem.length >= 3) {
                    center = stem.slice(-3).reduce((a, q) => a + q.center, 0) / 3;
                    limit = Math.min(stemMax, wpd.stats.median(stem.slice(0, 9).map(q => q.width), {
                        upper: true
                    }) + 1);
                } else {
                    center = run.center;
                }
                lastStem = k;
                gap = 0;
                continue;
            }
            if (run != null && run.width > limit && stem.length > 0) {
                // wider rows: a cap (nothing follows) or a line crossing
                // the stem (the stem goes on)
                // (a cap as thick as the stem's line, or a few px)
                const capMax = Math.max(opt.capMax, 2 * limit);
                let w = 0;
                while (w <= capMax) {
                    const q = runAt(v, isInk, r + s * w, center, 1);
                    if (q == null || q.width <= limit) {
                        break;
                    }
                    w++;
                }
                if (w > capMax) {
                    // into something large (a bar it is drawn over): not
                    // its end
                    blocked = true;
                    break;
                }
                const after = runAt(v, isInk, r + s * w, center, 1);
                const after2 = runAt(v, isInk, r + s * (w + 1), center, 1);
                if (after != null && after2 != null && after.width <= limit && after2.width <= limit) {
                    k += w - 1; // a crossing: go on
                    continue;
                }
                cap = {
                    k0: k,
                    k1: k + w - 1
                };
                break;
            }
            // nothing at the stem: a one-row gap is tolerated
            if (stem.length > 0 && gap === 0) {
                gap++;
                continue;
            }
            break;
        }
        if (stem.length < 2 || blocked) {
            return null;
        }
        const width = wpd.stats.median(stem.map(q => q.width), {
            upper: true
        });
        let end, hasCap = false;
        if (cap != null) {
            // the cap's middle: rows weighted by their ink beside the stem
            let sw = 0,
                sr = 0;
            const half = Math.ceil(width / 2) + 1;
            for (let q = cap.k0 - 1; q <= cap.k1 + 1; q++) {
                const r = r0 + s * q;
                if (r < 0 || r >= v.nAlong) {
                    continue;
                }
                let ink = 0;
                for (const c of [Math.floor(center) - half - 1, Math.floor(center) + half + 1]) {
                    if (c >= 0 && c < v.nAcross) {
                        ink += strength(c, r);
                    }
                }
                sw += ink;
                sr += ink * (r + 0.5);
            }
            if (sw > 0) {
                end = sr / sw;
                hasCap = true;
            }
        }
        if (!hasCap) {
            // the stem's end at half coverage: the last full row's edge plus
            // the coverage of the next row
            const r = r0 + s * lastStem;
            const next = r + s;
            let f = 0;
            if (next >= 0 && next < v.nAlong) {
                f = Math.min(1, strength(Math.floor(center), next));
            }
            end = s < 0 ? r - f : r + 1 + f;
        }
        return {
            end: end,
            cap: hasCap,
            center: center,
            width: width,
            rows: stem
        };
    }

    // find(imageData, x, y, {dir: 'y' | 'x', paper, maxLength}) →
    // {ends: [{x, y, cap, mirrored}, {x, y, cap, mirrored}], color, width}
    // (ends toward smaller, then larger image coordinates) or null
    function find(imageData, x, y, opts) {
        opts = opts || {};
        const dir = opts.dir === 'x' ? 'x' : 'y';
        const v = view(imageData, dir);
        const paper = opts.paper || wpd.colorUtils.paperColor(imageData);
        const paperLab = wpd.colorAnalyzer.rgbToLab(paper[0], paper[1], paper[2]);
        const px = cacheFor(v, paperLab);
        const along = dir === 'y' ? y : x,
            across = dir === 'y' ? x : y;
        const r0 = Math.floor(along),
            c0 = across;
        const opt = {
            bodyMax: opts.bodyMax || 30,
            capMax: 5,
            maxLength: opts.maxLength || Math.round(0.6 * v.nAlong),
            withBody: true
        };
        const isInk = (c, r) => px(c, r).ink > INK;
        const strengthInk = (c, r) => Math.min(1, px(c, r).ink / wpd.tuning.fullInkDeltaE);
        const sides = [-1, 1].map(s => follow(v, isInk, strengthInk, r0, c0, s, opt));

        // the stem's color, from a side with a stem over paper
        const found = sides.filter(q => q != null);
        let color = null;
        if (found.length > 0) {
            const labs = [];
            for (const q of found) {
                for (const row of q.rows) {
                    // the row's most inked pixel (not an edge blend)
                    let e = null;
                    for (let c = row.lo; c <= row.hi; c++) {
                        const p = px(c, row.r);
                        if (e == null || p.ink > e.ink) {
                            e = p;
                        }
                    }
                    if (e.ink > 40) {
                        labs.push(e);
                    }
                }
            }
            if (labs.length > 0) {
                const med = (f) => wpd.stats.median(labs.map(f), {
                    upper: true
                });
                color = {
                    lab: [med(e => e.lab[0]), med(e => e.lab[1]), med(e => e.lab[2])],
                    rgb: [med(e => e.rgb[0]), med(e => e.rgb[1]), med(e => e.rgb[2])]
                };
            }
        }
        // a side with no stem over paper: look for the stem's color (a stem
        // drawn over a bar)
        if (color != null) {
            const ref = found[0];
            // what the stem is drawn on in row r: the colors beside it
            const bgCache = new Map();
            const besideAt = (r) => {
                let e = bgCache.get(r);
                if (e === undefined) {
                    e = [];
                    // on each side the pixel least like the stem a few
                    // pixels off (past a cap)
                    const off = Math.ceil(ref.width / 2) + 3;
                    for (const sign of [-1, 1]) {
                        let best = null;
                        for (const d of [off, off + 6, off + 12]) {
                            const c = Math.floor(ref.center) + sign * d;
                            if (c < 0 || c >= v.nAcross || r < 0 || r >= v.nAlong) {
                                break;
                            }
                            const lab = px(c, r).lab;
                            const contrast = wpd.colorAnalyzer.deltaE(lab, color.lab);
                            if (best == null || contrast > best.contrast) {
                                best = {
                                    lab: lab,
                                    contrast: contrast
                                };
                            }
                        }
                        if (best != null) {
                            e.push(best);
                        }
                    }
                    bgCache.set(r, e);
                }
                return e;
            };
            // how much a pixel stands out from what is beside it, against
            // how much the stem's color would (0..1)
            const strengthStem = (c, r) => {
                const bg = besideAt(r);
                if (bg.length === 0) {
                    return 0;
                }
                let f = 1;
                for (const b of bg) {
                    f = Math.min(f, b.contrast > 15 ? wpd.colorAnalyzer.deltaE(px(c, r).lab, b.lab) / b.contrast : 0);
                }
                return Math.min(1, f);
            };
            const isStem = (c, r) => strengthStem(c, r) > 0.4;
            for (let i = 0; i < 2; i++) {
                if (sides[i] != null) {
                    continue;
                }
                sides[i] = follow(v, isStem, strengthStem, r0, c0, i === 0 ? -1 : 1, Object.assign({}, opt, {
                    withBody: false,
                    center: ref.center,
                    stemMax: ref.width + 1
                }));
                if (sides[i] != null && Math.abs(sides[i].width - ref.width) > 2) {
                    sides[i] = null;
                }
            }
        }
        if (sides[0] == null && sides[1] == null) {
            return null;
        }
        // a side with no stem mirrors the other
        const ends = sides.map((q, i) => {
            if (q != null) {
                return {
                    along: q.end,
                    across: q.center,
                    cap: q.cap,
                    mirrored: false
                };
            }
            const o = sides[1 - i];
            return {
                along: 2 * along - o.end,
                across: o.center,
                cap: o.cap,
                mirrored: true
            };
        });
        const width = (sides[0] || sides[1]).width;
        return {
            ends: ends.map(e => Object.assign(v.toImage(e.across, e.along), {
                cap: e.cap,
                mirrored: e.mirrored
            })),
            color: color != null ? color.rgb : null,
            width: width
        };
    }

    function cacheFor(v, paperLab) {
        return labCache(v, paperLab);
    }

    // one side only: the stem leaving (x, y) toward smaller (side -1) or
    // larger (+1) image coordinates along dir, past what it starts on (a box
    // edge): {x, y, cap} at its end, or null (a box plot's whisker)
    function followSide(imageData, x, y, opts) {
        opts = opts || {};
        const dir = opts.dir === 'x' ? 'x' : 'y';
        const v = view(imageData, dir);
        const paper = opts.paper || wpd.colorUtils.paperColor(imageData);
        const paperLab = wpd.colorAnalyzer.rgbToLab(paper[0], paper[1], paper[2]);
        const px = cacheFor(v, paperLab);
        const along = dir === 'y' ? y : x,
            across = dir === 'y' ? x : y;
        const isInk = (c, r) => px(c, r).ink > INK;
        const strength = (c, r) => Math.min(1, px(c, r).ink / wpd.tuning.fullInkDeltaE);
        const q = follow(v, isInk, strength, Math.floor(along), across, opts.side < 0 ? -1 : 1, {
            bodyMax: opts.bodyMax || 12,
            capMax: 5,
            maxLength: opts.maxLength || Math.round(0.6 * v.nAlong),
            withBody: true
        });
        if (q == null) {
            return null;
        }
        return Object.assign(v.toImage(q.center, q.end), {
            cap: q.cap
        });
    }

    return {
        find: find,
        followSide: followSide
    };
})();
