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

// Area charts (DOM-free): the band of one fill color in each column, its
// upper edge (and lower edge, for stacked areas) to a fraction of a pixel:
// a line drawn along the edge gives its middle, else the edge is where the
// color is half way between the fill and what is beyond it. Translucent
// areas that overlap: one opacity a for all layers is estimated from the
// palette (the color where layer j covers layer i is a_j + (1 - a)(a_i -
// paper), a_i being a layer's color over paper), and a layer's pixels are
// its own color and the overlaps it is part of.
wpd.areaFinder = (function() {

    const lab = (c) => wpd.colorAnalyzer.rgbToLab(c[0], c[1], c[2]);
    const dE = (a, b) => wpd.colorAnalyzer.deltaE(a, b);

    // the overlap colors of a translucent layer of color `color` with the
    // other layers of the palette: {alpha, colors: [[r, g, b], ...], without:
    // the colors the other layers make without it} (opaque layers: alpha 1,
    // no colors, without the palette's other colors)
    function composites(imageData, color, opts) {
        opts = opts || {};
        const paper = opts.paper || wpd.colorUtils.paperColor(imageData);
        const palette = (opts.palette || wpd.colorAnalyzer.getPalette(imageData)).map(p => [p.r, p.g, p.b]);
        const paperLab = lab(paper),
            colorLab = lab(color);
        const others = palette.filter(p => dE(lab(p), colorLab) > 8 && dE(lab(p), paperLab) > 8);
        const blend = (top, below) => [0, 1, 2].map(k => Math.max(0, Math.min(255, top[k] + (1 - opts._alpha) * (below[k] - paper[k]))));
        let best = {
            alpha: 1,
            colors: [],
            without: [],
            score: 0
        };
        // a color seen through opacity alpha over the paper: each channel at
        // least (1 - alpha) of the paper's
        const reachable = (c, alpha) => [0, 1, 2].every(k => c[k] >= (1 - alpha) * paper[k] - 8);
        for (let alpha = 0.15; alpha <= 0.951; alpha += 0.05) {
            if (!reachable(color, alpha)) {
                continue;
            }
            opts._alpha = alpha;
            const matched = [];
            let score = 0;
            for (const p of others.filter(p => reachable(p, alpha))) {
                for (const v of [blend(p, color), blend(color, p)]) {
                    const vl = lab(v);
                    // an overlap color must differ from both layers' own
                    if (dE(vl, colorLab) < 8 || dE(vl, lab(p)) < 8) {
                        continue;
                    }
                    const hit = palette.find(q => dE(lab(q), vl) < 6);
                    if (hit != null) {
                        score += 1 - dE(lab(hit), vl) / 6;
                        matched.push(hit);
                    }
                }
            }
            if (score > best.score + 1e-9) {
                best = {
                    alpha: alpha,
                    colors: matched,
                    score: score
                };
            }
        }
        delete opts._alpha;
        if (best.colors.length === 0) {
            // opaque: the other colors only
            return {
                alpha: 1,
                colors: [],
                without: others.concat([paper]).map(v => v.map(Math.round))
            };
        }
        // the layers it overlaps (a pair matched), and every stacking of the
        // layer with up to three of them: where three overlap too
        const alpha = best.alpha;
        const over = (v, layer) => [0, 1, 2].map(k => Math.max(0, Math.min(255, layer[k] + (1 - alpha) * (v[k] - paper[k]))));
        // the other layers: the palette's colors that are no overlap of
        // this one or of two others
        const stack = (order) => order.reduce((v, layer) => over(v, layer), paper);
        const bestLab = best.colors.map(lab);
        const partners = others.filter(p => {
            const pl = lab(p);
            return bestLab.every(b => dE(b, pl) > 6) &&
                !others.some(u => others.some(w => u !== w && u !== p && w !== p && dE(lab(stack([u, w])), pl) < 6));
        }).slice(0, 5);
        const permute = (list) => list.length <= 1 ? [list] : list.flatMap((x, i) => permute(list.slice(0, i).concat(list.slice(i + 1))).map(r => [x].concat(r)));
        // every stacking of this layer with up to three others, and of the
        // others without it
        const colors = best.colors.slice();
        const without = partners.slice();
        for (let mask = 1; mask < (1 << partners.length); mask++) {
            const set = partners.filter((_, i) => mask & (1 << i));
            if (set.length > 3) {
                continue;
            }
            for (const order of permute(set.concat([color]))) {
                colors.push(stack(order).map(Math.round));
            }
            if (set.length >= 2) {
                for (const order of permute(set)) {
                    without.push(stack(order));
                }
            }
        }
        // a pixel is the layer's when the nearest of these is one with it
        return {
            alpha: alpha,
            colors: colors,
            without: without.concat([paper]).map(v => v.map(Math.round))
        };
    }

    // the layer's pixels: within `distance` (RGB) of its color (or in
    // opts.base, a Set-like mask), or within ΔE 7 of one of its overlap
    // colors (opts.composites), and nearer to these than to any color the
    // others make without it (opts.without); only inside opts.mask (a Set of
    // pixel indices) and opts.box ({x0, y0, x1, y1}) when given. Uint8Array
    // of width × height.
    function layerMask(imageData, color, distance, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const over = opts.composites || [];
        const overLab = over.map(lab);
        const withoutLab = (opts.without || []).map(lab);
        const nearest = (l, list) => list.reduce((m, o) => Math.min(m, dE(l, o)), Infinity);
        const out = new Uint8Array(W * H);
        const ownLab = lab(color);
        // the decision for a color (by RGB); the base mask decides per pixel
        const decided = new Map();
        const decide = (r, g, b, own) => {
            if (!own && overLab.length === 0) {
                return false;
            }
            if (withoutLab.length === 0) {
                return own;
            }
            // anti-aliased pixels and the like: only when nearer to its own
            // colors than to the others'
            const l = wpd.colorAnalyzer.rgbToLab(r, g, b);
            const dOver = Math.min(dE(l, ownLab), nearest(l, overLab));
            return (own || dOver < 7) && dOver < nearest(l, withoutLab);
        };
        const test = (i) => {
            const r = d[i * 4],
                g = d[i * 4 + 1],
                b = d[i * 4 + 2];
            if (opts.base != null) {
                return decide(r, g, b, opts.base.has(i));
            }
            const key = (r << 16) | (g << 8) | b;
            let v = decided.get(key);
            if (v === undefined) {
                v = decide(r, g, b, wpd.dist3d(r, g, b, color[0], color[1], color[2]) <= distance);
                decided.set(key, v);
            }
            return v;
        };
        const box = opts.box;
        const inBox = (i) => {
            if (box == null) {
                return true;
            }
            const x = i % W,
                y = (i - x) / W;
            return x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
        };
        if (opts.mask != null && opts.mask.size > 0) {
            opts.mask.forEach((i) => {
                if (inBox(i) && test(i)) {
                    out[i] = 1;
                }
            });
        } else if (box != null) {
            for (let y = Math.max(0, box.y0); y <= Math.min(H - 1, box.y1); y++) {
                for (let x = Math.max(0, box.x0); x <= Math.min(W - 1, box.x1); x++) {
                    if (test(y * W + x)) {
                        out[y * W + x] = 1;
                    }
                }
            }
        } else {
            for (let i = 0; i < W * H; i++) {
                if (test(i)) {
                    out[i] = 1;
                }
            }
        }
        return out;
    }

    // the band in column x: runs of the mask joined over gaps of up to 6 px
    // (text, grid lines), the one overlapping the previous column's band
    // most (`prev`), else the longest; {r0, r1} (rows, inclusive) or null
    function bandAt(mask, W, H, x, imageData, prev) {
        const runs = [];
        let a = -1;
        for (let y = 0; y <= H; y++) {
            const on = y < H && mask[y * W + x] === 1;
            if (on && a < 0) {
                a = y;
            } else if (!on && a >= 0) {
                runs.push([a, y - 1]);
                a = -1;
            }
        }
        if (runs.length === 0) {
            return null;
        }
        // groups of runs with gaps of up to 6 px
        const groups = [
            [runs[0]]
        ];
        for (let k = 1; k < runs.length; k++) {
            const g = groups[groups.length - 1];
            if (runs[k][0] - g[g.length - 1][1] - 1 <= 6) {
                g.push(runs[k]);
            } else {
                groups.push([runs[k]]);
            }
        }
        const span = (g) => g[g.length - 1][1] - g[0][0];
        const overlap = (g) => prev == null ? -1 : Math.min(g[g.length - 1][1], prev.r1) - Math.max(g[0][0], prev.r0);
        let best = groups[0];
        for (const g of groups) {
            const o = overlap(g),
                ob = overlap(best);
            if (o > ob || (o === ob && span(g) > span(best))) {
                best = g;
            }
        }
        // slivers of 1-2 px at its ends beyond a dark gap: a line's fringe
        // in the fill color
        const d = imageData.data;
        const Lrow = (y) => {
            const i = (y * W + x) * 4;
            return wpd.colorAnalyzer.rgbToLab(d[i], d[i + 1], d[i + 2])[0];
        };
        const darkGap = (a, b) => {
            let m = Infinity;
            for (let y = a[1] + 1; y < b[0]; y++) {
                m = Math.min(m, Lrow(y));
            }
            return m < Math.min(Lrow(a[1]), Lrow(b[0])) - 12;
        };
        let i0 = 0,
            i1 = best.length - 1;
        while (i0 < i1 && best[i0][1] - best[i0][0] < 2 && darkGap(best[i0], best[i0 + 1])) {
            i0++;
        }
        while (i1 > i0 && best[i1][1] - best[i1][0] < 2 && darkGap(best[i1 - 1], best[i1])) {
            i1--;
        }
        return {
            r0: best[i0][0],
            r1: best[i1][1]
        };
    }

    // an edge of the band in column x, from the inside row `inside` toward
    // s (-1 up, +1 down): a line along it (rows darker than both sides, up
    // to 6) gives its middle; else where the color is half way from the
    // fill to what is beyond
    function edgeAt(imageData, x, inside, s, mask, pure) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const at = (y) => {
            y = Math.max(0, Math.min(H - 1, y));
            const i = (y * W + x) * 4;
            return [d[i], d[i + 1], d[i + 2]];
        };
        const L = (y) => lab(at(y))[0];
        // the fill: the row nearest the edge in one of the layer's own colors
        // (a thin overlap may be one row), else two rows inside
        let I = at(inside - s * 2);
        for (let k = 0; k <= 2; k++) {
            const cl = lab(at(inside - s * k));
            const hit = pure.find(p => dE(p.lab, cl) < 3);
            if (hit != null) {
                I = hit.rgb;
                break;
            }
        }
        const IL = lab(I);
        // first row beyond the fill
        let b = inside;
        while (b + s >= 0 && b + s < H && mask[(b + s) * W + x] === 1 && dE(lab(at(b + s)), IL) < 10 && Math.abs(b - inside) < 3) {
            b += s;
        }
        // a line: the darkest row beyond (up to 6), darker than the fill and
        // than what is past it; each row weighted by its share of the line
        // (darkness against the fill inside, against what is past it
        // outside)
        const row = (k) => b + s * k;
        const inImage = (y) => y >= 0 && y < H;
        let kmin = 0,
            Lmin = Infinity;
        for (let k = 1; k <= 6 && inImage(row(k)); k++) {
            const l = L(row(k));
            if (l < Lmin) {
                Lmin = l;
                kmin = k;
            } else if (l > Lmin + 8) {
                // past the dark run next to the fill
                break;
            }
        }
        if (kmin > 0 && Lmin < IL[0] - 12) {
            let Lout = -Infinity;
            for (let k = kmin + 1; k <= kmin + 5 && inImage(row(k)); k++) {
                Lout = Math.max(Lout, L(row(k)));
            }
            if (Lout > Lmin + 10) {
                let sw = 0,
                    sp = 0;
                for (let k = 0; k <= kmin + 5 && inImage(row(k)); k++) {
                    const y = row(k);
                    const ref = k < kmin ? IL[0] : k > kmin ? Lout : Math.max(IL[0], Lout);
                    const w = Math.max(0, Math.min(1, (ref - L(y)) / Math.max(1, ref - Lmin)));
                    if (k > kmin && w < 0.02) {
                        break;
                    }
                    sw += w;
                    sp += w * (y + 0.5);
                }
                if (sw > 0) {
                    return sp / sw;
                }
            }
        }
        // above the fill, a line half covered by what is beyond (the next
        // layer of a stack, drawn later, over this one's outline): the edge
        // is where that color stops. Below it the line is the lower layer's.
        if (s < 0 && kmin > 0 && Lmin < IL[0] - 4) {
            let ko = kmin + 1;
            while (ko < kmin + 5 && inImage(row(ko + 1)) && L(row(ko + 1)) > L(row(ko)) + 2) {
                ko++;
            }
            const Lo = L(row(ko));
            if (inImage(row(ko)) && Lo > Lmin + 8 && Lmin < Lo - 4) {
                const D = at(row(kmin)),
                    O = at(row(ko));
                const c = at(row(ko - 1));
                let num = 0,
                    den = 0;
                for (let k = 0; k < 3; k++) {
                    num += (c[k] - D[k]) * (O[k] - D[k]);
                    den += (O[k] - D[k]) * (O[k] - D[k]);
                }
                const f = ko - 1 === kmin || den === 0 ? 0 : Math.max(0, Math.min(1, num / den));
                const y = row(ko - 1);
                return s < 0 ? y + f : y + 1 - f;
            }
        }
        // half way: coverage of the fill along fill → beyond
        const O = at(b + s * 3);
        const cover = (y) => {
            const c = at(y);
            let num = 0,
                den = 0;
            for (let k = 0; k < 3; k++) {
                num += (c[k] - O[k]) * (I[k] - O[k]);
                den += (I[k] - O[k]) * (I[k] - O[k]);
            }
            return den > 0 ? Math.max(0, Math.min(1, num / den)) : 1;
        };
        // the boundary pixel: the first one beyond the full fill
        let p = b - s;
        for (let k = 0; k < 4 && cover(p + s) >= 0.95; k++) {
            p += s;
        }
        const q = p + s;
        const f = cover(q);
        return s < 0 ? q + 1 - f : q + f;
    }

    // trace(imageData, color, distance, {step, lower, mask, box, base,
    // composites, without}) → [{x, top, bottom}] every `step` px over the
    // columns the layer is in
    function trace(imageData, color, distance, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const m = layerMask(imageData, color, distance, opts);
        const pure = [color].concat(opts.composites || []).map(c => ({
            rgb: c,
            lab: lab(c)
        }));
        let x0 = W,
            x1 = -1;
        for (let x = 0; x < W; x++) {
            for (let y = 0; y < H; y++) {
                if (m[y * W + x]) {
                    x0 = Math.min(x0, x);
                    x1 = Math.max(x1, x);
                    break;
                }
            }
        }
        const step = Math.max(1, opts.step || 5);
        const out = [];
        // the longest band first, then each column's nearest its neighbor's
        let prev = null;
        for (let x = x0; x <= x1; x += step) {
            const band = bandAt(m, W, H, x, imageData, prev);
            if (band == null || band.r1 - band.r0 < 1) {
                continue;
            }
            prev = band;
            const pt = {
                x: x + 0.5,
                top: edgeAt(imageData, x, band.r0, -1, m, pure)
            };
            if (opts.lower) {
                pt.bottom = edgeAt(imageData, x, band.r1, 1, m, pure);
            }
            out.push(pt);
        }
        return out;
    }

    return {
        composites: composites,
        layerMask: layerMask,
        trace: trace
    };
})();
