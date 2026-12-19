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

// Numbers printed in a chart (tick labels, data labels), read from the image
// (DOM-free). A label's box is cut out with a margin, its ink measured
// against the paper (coverage 0..1 of the label's own ink color, so any
// color on any paper), split into glyphs (connected pieces; pieces over one
// another join: %), and each glyph scaled to a 12 x 12 grid and matched to
// glyph templates of common chart fonts (wpd.labelGlyphs, made by
// scripts/labelGlyphs.js): shape (normalized cross-correlation), aspect,
// height and height above the baseline. Small marks are told by their place:
// . , - (and U+2212) and the multiplication dot. Glyphs raised off the
// baseline are a superscript (10³, 1.5×10⁻²). The text is then parsed as a
// number: sign, decimal point or comma, thousands separators, exponents (1e3,
// 1E-3, 10^n, m×10^n), percent and k/M suffixes.
// readAxis: the labels of an axis must fit the tick positions on a linear or
// log scale; a label off the fit is replaced by the value the others give
// (fixed, when it reads like it) or flagged.
// Conventions (CLAUDE.md): boxes are half-open [x0, y0, x1, y1) in image px.
wpd.labelReader = (function() {
    const G = 12; // feature grid side
    const INK = 0.35; // coverage of an ink pixel

    // the templates of wpd.labelGlyphs, decoded once: [{ch, grid
    // (zero-mean unit vector), aspect, relH, relY}]
    let decoded = null;

    function templates() {
        if (decoded) {
            return decoded;
        }
        decoded = [];
        const set = wpd.labelGlyphs;
        if (!set) {
            return decoded;
        }
        const bin = (typeof atob === 'function') ? atob(set.data) : Buffer.from(set.data, 'base64').toString('binary');
        const cells = set.grid * set.grid;
        const per = 4 + cells / 2;
        for (let k = 0; k * per < bin.length; k++) {
            const o = k * per;
            const grid = new Float32Array(cells);
            for (let i = 0; i < cells / 2; i++) {
                const b = bin.charCodeAt(o + 4 + i);
                grid[2 * i] = (b >> 4) / 15;
                grid[2 * i + 1] = (b & 15) / 15;
            }
            decoded.push({
                ch: set.classes[bin.charCodeAt(o)],
                aspect: bin.charCodeAt(o + 1) / 64,
                relH: bin.charCodeAt(o + 2) / 128,
                relY: bin.charCodeAt(o + 3) / 128 - 0.5,
                grid: normalize(grid)
            });
        }
        return decoded;
    }

    function normalize(v) {
        let m = 0;
        for (let i = 0; i < v.length; i++) {
            m += v[i];
        }
        m /= v.length;
        let s = 0;
        const out = new Float32Array(v.length);
        for (let i = 0; i < v.length; i++) {
            out[i] = v[i] - m;
            s += out[i] * out[i];
        }
        s = Math.sqrt(s) || 1;
        for (let i = 0; i < v.length; i++) {
            out[i] /= s;
        }
        return out;
    }

    // Coverage of the ink in rect ([x0, y0, x1, y1), clipped to the image):
    // the distance of each pixel's color from the paper (the median of the
    // rect's border) over that of the ink (a high quantile of the far
    // pixels), 0..1. {cov (Float32Array, w * h), w, h, x0, y0, ink}
    function coverage(imageData, rect, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const x0 = Math.max(0, Math.floor(rect[0])),
            y0 = Math.max(0, Math.floor(rect[1])),
            x1 = Math.min(W, Math.ceil(rect[2])),
            y1 = Math.min(H, Math.ceil(rect[3]));
        const w = Math.max(0, x1 - x0),
            h = Math.max(0, y1 - y0);
        const cov = new Float32Array(w * h);
        if (!w || !h) {
            return {
                cov: cov,
                w: w,
                h: h,
                x0: x0,
                y0: y0,
                ink: null
            };
        }
        const bg = opts.background || wpd.colorUtils.paperColor(imageData, {
            rect: [x0, y0, x1, y1]
        });
        const px = imageData.data;
        const far = [];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = 4 * ((y0 + y) * W + x0 + x);
                const d = Math.hypot(px[i] - bg[0], px[i + 1] - bg[1], px[i + 2] - bg[2]);
                cov[y * w + x] = d;
                if (d >= 40) {
                    far.push(d);
                }
            }
        }
        const ref = far.length ? Math.max(60, wpd.stats.quantile(far, 0.9)) : Infinity;
        for (let i = 0; i < cov.length; i++) {
            cov[i] = Math.min(1, cov[i] / ref);
        }
        return {
            cov: cov,
            w: w,
            h: h,
            x0: x0,
            y0: y0,
            ink: far.length ? ref : null
        };
    }

    // The glyphs of a coverage map: connected ink pieces not touching its
    // border (axis lines, ticks, neighbors), pieces over one another joined.
    // [{x0, y0, x1, y1 (inclusive, map px), labels: Set, area}], left to right
    function glyphsOf(c) {
        const {
            cov,
            w,
            h
        } = c;
        const m = new Uint8Array(w * h);
        for (let i = 0; i < m.length; i++) {
            m[i] = cov[i] >= INK ? 1 : 0;
        }
        const cc = wpd.vision.connectedComponents(m, {
            width: w,
            height: h
        });
        // a thin minus sign between pixel rows can be fainter: an isolated
        // flat piece of coverage 0.2 or more, darkest 0.28 or more
        const faint = new Uint8Array(w * h);
        for (let i = 0; i < m.length; i++) {
            faint[i] = !m[i] && cov[i] >= 0.2 ? 1 : 0;
        }
        const fc = wpd.vision.connectedComponents(faint, {
            width: w,
            height: h
        });
        for (const k of fc.components) {
            const b = k.bbox;
            const bw = b.x1 - b.x0 + 1,
                bh = b.y1 - b.y0 + 1;
            if (bw < 2 || bw < 2 * bh) {
                continue;
            }
            let near = false,
                darkest = 0;
            for (let y = Math.max(0, b.y0 - 1); y <= Math.min(h - 1, b.y1 + 1) && !near; y++) {
                for (let x = Math.max(0, b.x0 - 1); x <= Math.min(w - 1, b.x1 + 1); x++) {
                    const i = y * w + x;
                    near = near || m[i] === 1;
                    if (fc.labels[i] === k.label) {
                        darkest = Math.max(darkest, cov[i]);
                    }
                }
            }
            if (near || darkest < 0.28) {
                continue;
            }
            const label = cc.components.length + 1;
            for (let y = b.y0; y <= b.y1; y++) {
                for (let x = b.x0; x <= b.x1; x++) {
                    if (fc.labels[y * w + x] === k.label) {
                        cc.labels[y * w + x] = label;
                    }
                }
            }
            cc.components.push(Object.assign({}, k, {
                label: label
            }));
        }
        let gs = cc.components.filter((k) => k.bbox.x0 > 0 && k.bbox.y0 > 0 && k.bbox.x1 < w - 1 && k.bbox.y1 < h - 1)
            .map((k) => ({
                x0: k.bbox.x0,
                y0: k.bbox.y0,
                x1: k.bbox.x1,
                y1: k.bbox.y1,
                labels: new Set([k.label]),
                area: k.area
            })).sort((a, b) => a.x0 - b.x0);
        // a small piece over a larger one joins it: 0.6 of it within its
        // columns, at most 0.6 of its height; the rings of % at the ends of
        // the slash
        let merged = true;
        while (merged) {
            merged = false;
            for (let i = 0; i < gs.length && !merged; i++) {
                for (let j = 0; j < gs.length; j++) {
                    const a = gs[i],
                        b = gs[j];
                    if (i === j) {
                        continue;
                    }
                    const aw = a.x1 - a.x0 + 1,
                        bw = b.x1 - b.x0 + 1;
                    const ov = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1;
                    const ah = a.y1 - a.y0 + 1,
                        bh = b.y1 - b.y0 + 1;
                    // a ring at the top or the bottom of the slash
                    const ring = ov >= 1 && bh >= 0.25 * ah && bh <= 0.65 * ah && bw >= 0.5 * bh &&
                        (b.y0 - a.y0 <= 0.15 * ah || a.y1 - b.y1 <= 0.15 * ah);
                    if ((ov >= 0.6 * bw && aw >= bw && bh <= 0.6 * ah) || ring) {
                        a.x0 = Math.min(a.x0, b.x0);
                        a.y0 = Math.min(a.y0, b.y0);
                        a.x1 = Math.max(a.x1, b.x1);
                        a.y1 = Math.max(a.y1, b.y1);
                        b.labels.forEach((l) => a.labels.add(l));
                        a.area += b.area;
                        gs.splice(j, 1);
                        merged = true;
                        break;
                    }
                }
            }
        }
        gs.forEach((g) => {
            g.w = g.x1 - g.x0 + 1;
            g.h = g.y1 - g.y0 + 1;
        });
        return {
            glyphs: gs,
            labels: cc.labels
        };
    }

    // A glyph's shape: its box scaled to G x G cells (bilinear samples of the
    // coverage, 3 x 3 per cell; pixels of other pieces count as paper), as a
    // zero-mean unit vector
    function shapeOf(c, labels, g) {
        const {
            cov,
            w
        } = c;
        const at = (x, y) => {
            const f = g.cut ? 0 : 1; // a piece cut off a glyph: no fringe
            if (x < g.x0 - f || x > g.x1 + f || y < g.y0 - 1 || y > g.y1 + 1) {
                return 0;
            }
            const i = y * w + x;
            const l = labels[i];
            return l === 0 || g.labels.has(l) ? cov[i] : 0;
        };
        const sample = (x, y) => {
            // pixel centers at +0.5
            const fx = x - 0.5,
                fy = y - 0.5;
            const ix = Math.floor(fx),
                iy = Math.floor(fy);
            const tx = fx - ix,
                ty = fy - iy;
            return (1 - ty) * ((1 - tx) * at(ix, iy) + tx * at(ix + 1, iy)) +
                ty * ((1 - tx) * at(ix, iy + 1) + tx * at(ix + 1, iy + 1));
        };
        const grid = new Float32Array(G * G);
        const S = 3;
        for (let j = 0; j < G; j++) {
            for (let i = 0; i < G; i++) {
                let s = 0;
                for (let b = 0; b < S; b++) {
                    for (let a = 0; a < S; a++) {
                        s += sample(g.x0 + (i + (a + 0.5) / S) / G * g.w, g.y0 + (j + (b + 0.5) / S) / G * g.h);
                    }
                }
                grid[j * G + i] = s / (S * S);
            }
        }
        return grid;
    }

    // The reference height (median of the glyphs at least 0.8 of the
    // tallest) and the baseline (the bottom edge most glyphs share; with
    // old-style figures some reach below it; a tie: the upper) of glyphs:
    // {H, base}
    function lineOf(gs) {
        if (!gs.length) {
            return null;
        }
        const hMax = Math.max(...gs.map((g) => g.h));
        const tall = gs.filter((g) => g.h >= 0.8 * hMax);
        let base = null,
            most = 0;
        for (const g of gs) {
            const b = g.y1 + 1;
            const on = gs.filter((o) => Math.abs(o.y1 + 1 - b) <= 1);
            const n = on.length;
            if (n > most || (n === most && b < base)) {
                most = n;
                base = wpd.stats.median(on.map((o) => o.y1 + 1));
            }
        }
        return {
            H: wpd.stats.median(tall.map((g) => g.h)),
            base: base
        };
    }

    // A small mark by its place: - (flat, raised), . or , (low; a comma
    // reaches below the baseline or is tall), · (small, in the middle)
    function smallMark(g, line) {
        const H = line.H;
        const topUp = (line.base - g.y0) / H,
            bottomUp = (line.base - (g.y1 + 1)) / H,
            midUp = (topUp + bottomUp) / 2;
        if (g.w > 0.9 * H || g.h > 0.5 * H) {
            return null;
        }
        if ((g.w >= 1.5 * g.h || (g.w > g.h && g.h <= 0.2 * H + 1)) && g.h <= 0.25 * H + 1 && bottomUp > 0.1) {
            return '-';
        }
        if (topUp <= 0.45 && g.w <= 0.4 * H) {
            const below = g.y1 + 1 - line.base;
            return below >= Math.max(1, 0.12 * H) || g.h >= 1.6 * g.w + 1 ? ',' : '.';
        }
        if (g.h <= 0.35 * H && g.w <= 0.35 * H + 1 && midUp > 0.3 && midUp < 0.75 && Math.abs(g.w - g.h) <= 1) {
            return '·';
        }
        return null;
    }

    // The best template class of a glyph: {ch, d, conf, alt}
    function classify(shape, g, line, allowed) {
        const ts = templates();
        const v = normalize(shape);
        const aspect = g.w / g.h;
        const relH = g.h / line.H;
        const relY = (line.base - (g.y0 + g.y1 + 1) / 2) / line.H;
        // the aspect of a few pixels is uncertain by a pixel
        const aTol = Math.log((g.w + 1) / g.w);
        const hTol = Math.log((g.h + 1) / g.h);
        const best = new Map();
        for (const t of ts) {
            if (allowed && !allowed.includes(t.ch)) {
                continue;
            }
            let dot = 0;
            for (let i = 0; i < v.length; i++) {
                dot += v[i] * t.grid[i];
            }
            const dA = Math.max(0, Math.abs(Math.log(aspect / t.aspect)) - aTol);
            const dH = Math.max(0, Math.abs(Math.log(relH / t.relH)) - hTol);
            const dY = Math.max(0, Math.abs(relY - t.relY) - 0.5 / line.H);
            const d = (1 - dot) + 0.6 * dA + 0.8 * dH + 0.8 * dY;
            if (!best.has(t.ch) || best.get(t.ch) > d) {
                best.set(t.ch, d);
            }
        }
        const ranked = [...best.entries()].sort((a, b) => a[1] - b[1]);
        if (!ranked.length) {
            return {
                ch: '?',
                d: Infinity,
                conf: 0
            };
        }
        const [ch, d1] = ranked[0];
        const d2 = ranked.length > 1 ? ranked[1][1] : Infinity;
        const conf = Math.max(0, Math.min(1, (d2 - d1) / 0.12)) * Math.max(0, Math.min(1, (0.75 - d1) / 0.35));
        return {
            ch: ch,
            d: d1,
            conf: conf,
            alt: ranked.length > 1 ? ranked[1][0] : null
        };
    }

    // A glyph's reading: a small mark, a template class, or (a wide glyph
    // matching poorly: touching glyphs) the best cut into two pieces, each
    // read again. [{ch, conf, d, alt, g}]
    function readGlyph(c, labels, g, line, allowed, depth) {
        const mark = smallMark(g, line);
        if (mark) {
            return [{
                ch: mark,
                conf: 1,
                d: depth ? (mark === '-' ? 0.2 : 0.35) : 0,
                g: g
            }];
        }
        const whole = classify(shapeOf(c, labels, g), g, line, allowed);
        whole.g = g;
        if (depth >= 2 || g.w < Math.max(4, 0.7 * line.H) || (whole.d < 0.12 && g.w < 0.85 * line.H)) {
            return [whole];
        }
        // ink per column; cuts at its lowest local minima
        const col = new Float32Array(g.w);
        for (let y = g.y0; y <= g.y1; y++) {
            for (let x = g.x0; x <= g.x1; x++) {
                if (g.labels.has(labels[y * c.w + x])) {
                    col[x - g.x0] += c.cov[y * c.w + x];
                }
            }
        }
        // where glyphs touch: one run of ink down the column (not the two
        // strokes across the middle of an 0)
        const touching = (x) => {
            let runs = 0,
                on = false;
            for (let y = g.y0; y <= g.y1; y++) {
                const here = g.labels.has(labels[y * c.w + x]);
                if (here && !on) {
                    runs++;
                }
                on = here;
            }
            return runs <= 1;
        };
        const minW = Math.max(1, Math.round(0.12 * line.H));
        const cuts = [];
        for (let k = minW; k <= g.w - minW; k++) {
            if (touching(g.x0 + k - 1) || touching(g.x0 + k)) {
                cuts.push([k, col[k - 1] + col[k]]);
            }
        }
        cuts.sort((a, b) => a[1] - b[1]);
        let best = {
            parts: [whole],
            score: whole.d
        };
        for (const [k] of cuts.slice(0, 3)) {
            const left = piece(c, labels, g, g.x0, g.x0 + k - 1),
                right = piece(c, labels, g, g.x0 + k, g.x1);
            if (!left || !right) {
                continue;
            }
            const parts = readGlyph(c, labels, left, line, allowed, depth + 1)
                .concat(readGlyph(c, labels, right, line, allowed, depth + 1));
            const score = parts.reduce((s, r) => s + r.d, 0) / parts.length + 0.06 * (parts.length - 1);
            if (score < best.score - 0.04) {
                parts.forEach((r) => {
                    r.conf *= 0.7;
                });
                best = {
                    parts: parts,
                    score: score
                };
            }
        }
        return best.parts;
    }

    // the ink of glyph g in columns xa..xb, as a glyph (null: none)
    function piece(c, labels, g, xa, xb) {
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity,
            area = 0;
        for (let y = g.y0; y <= g.y1; y++) {
            for (let x = xa; x <= xb; x++) {
                if (g.labels.has(labels[y * c.w + x])) {
                    x0 = Math.min(x0, x);
                    x1 = Math.max(x1, x);
                    y0 = Math.min(y0, y);
                    y1 = Math.max(y1, y);
                    area++;
                }
            }
        }
        return area ? {
            x0: x0,
            y0: y0,
            x1: x1,
            y1: y1,
            w: x1 - x0 + 1,
            h: y1 - y0 + 1,
            labels: g.labels,
            area: area,
            cut: true
        } : null;
    }

    // Read the label in box ([x0, y0, x1, y1) image px) of imageData.
    // opts: margin (px around the box; 2), background ([r, g, b]), up/right
    // (more room above and to the right for a superscript, in label
    // heights; 0.7, 1.2), left (room for a minus sign left out of the box,
    // faint or set apart; 1.5). Returns {text (e.g. "1.5×10^-3"), value (number or
    // null), confidence (0..1), decimals, glyphs: [{ch, conf, box}]}.
    function read(imageData, box, opts) {
        opts = opts || {};
        const margin = opts.margin != null ? opts.margin : 2;
        const bh = box[3] - box[1];
        const up = opts.up != null ? opts.up : 0.7,
            right = opts.right != null ? opts.right : 1.2,
            left = opts.left != null ? opts.left : 1.5;
        const rect = [box[0] - margin - Math.round(left * bh), box[1] - margin - Math.round(up * bh), box[2] + margin + Math.round(right * bh), box[3] + margin];
        const c = coverage(imageData, rect, opts);
        const empty = {
            text: '',
            value: null,
            confidence: 0,
            glyphs: []
        };
        if (!c.ink) {
            return empty;
        }
        const seg = glyphsOf(c);
        // the glyphs in the box, and those beside it up and right (a
        // superscript) when they follow on from the box's last glyph
        const inBox = (g) => g.x1 + c.x0 >= box[0] && g.x0 + c.x0 < box[2] && g.y1 + c.y0 >= box[1] && g.y0 + c.y0 < box[3];
        let gs = seg.glyphs.filter(inBox);
        if (!gs.length) {
            return empty;
        }
        const main0 = lineOf(gs.filter((g) => !smallMarkLike(g, gs)));
        if (!main0) {
            return empty;
        }
        for (const g of seg.glyphs.filter((g) => !inBox(g)).sort((a, b) => a.x0 - b.x0)) {
            const raised = g.y1 + 1 <= main0.base - 0.25 * main0.H && g.y0 >= main0.base - 2 * main0.H;
            const left = gs.filter((o) => o.x0 < g.x0);
            const leftX = left.length ? Math.max(...left.map((o) => o.x1)) : null;
            if (raised && leftX != null && g.x0 - leftX - 1 <= 0.6 * main0.H && g.h <= main0.H) {
                gs.push(g);
            }
        }
        gs.sort((a, b) => a.x0 - b.x0);
        // a minus sign just left of the box (thin and faint, it can be left
        // out of a text line's box): a flat mark at the middle of the line
        const before = seg.glyphs.filter((g) => !inBox(g) && g.x1 < gs[0].x0 && gs[0].x0 - g.x1 - 1 <= 0.6 * main0.H &&
            g.w >= 1.5 * g.h && g.h <= 0.35 * main0.H && g.w <= 1.2 * main0.H &&
            Math.abs((main0.base - (g.y0 + g.y1 + 1) / 2) / main0.H - 0.4) <= 0.25);
        if (before.length) {
            gs.unshift(before.reduce((a, b) => b.x1 > a.x1 ? b : a));
        }
        // superscript: from the first glyph raised off the baseline (its
        // bottom a quarter of the height up, or a small mark high up) after
        // a digit
        const main = lineOf(gs.filter((g) => !smallMarkLike(g, gs)));
        let supFrom = -1;
        for (let k = 1; k < gs.length; k++) {
            const g = gs[k];
            const bottomUp = (main.base - (g.y1 + 1)) / main.H;
            const midUp = (main.base - (g.y0 + g.y1 + 1) / 2) / main.H;
            const small = g.h <= 0.35 * main.H;
            // reaching above the line's top
            const above = (main.base - g.y0) / main.H >= 1.12;
            if ((!small && bottomUp >= 0.25 && g.h <= 0.9 * main.H && above) || (small && g.w >= 1.5 * g.h && midUp >= 0.6)) {
                supFrom = k;
                break;
            }
        }
        const parts = supFrom > 0 ? [gs.slice(0, supFrom), gs.slice(supFrom)] : [gs];
        const out = [];
        let conf = 1;
        parts.forEach((part, p) => {
            const line = p === 0 ? main : lineOf(part.filter((g) => !smallMarkLike(g, part))) || {
                H: 0.7 * main.H,
                base: main.base - 0.4 * main.H
            };
            if (p === 1) {
                out.push({
                    ch: '^',
                    conf: 1
                });
            }
            for (const g of part) {
                for (const r of readGlyph(c, seg.labels, g, line, opts.allowed, 0)) {
                    // a digit reaching below the baseline is a letter (Q)
                    // or an old-style figure
                    if (/\d/.test(r.ch) && r.g.y1 + 1 > line.base + Math.max(1, 0.12 * line.H)) {
                        r.conf *= 0.5;
                    }
                    out.push({
                        ch: r.ch,
                        conf: r.conf,
                        alt: r.alt,
                        box: [r.g.x0 + c.x0, r.g.y0 + c.y0, r.g.x1 + c.x0 + 1, r.g.y1 + c.y0 + 1]
                    });
                    conf = Math.min(conf, r.conf);
                }
            }
        });
        // a minus sign broken in two
        for (let k = out.length - 1; k > 0; k--) {
            const a = out[k - 1],
                b = out[k];
            if (a.ch === '-' && b.ch === '-' && b.box[0] - a.box[2] <= 1 && Math.abs(b.box[1] - a.box[1]) <= 1) {
                a.box = [a.box[0], Math.min(a.box[1], b.box[1]), b.box[2], Math.max(a.box[3], b.box[3])];
                out.splice(k, 1);
            }
        }
        // digits of the line are as tall as each other (letters read as
        // digits are not: "Jan" as 3811; old-style figures lose too)
        const sup = out.findIndex((g) => g.ch === '^');
        const digitHeights = out.slice(0, sup < 0 ? out.length : sup).filter((g) => /\d/.test(g.ch)).map((g) => g.box[3] - g.box[1]);
        if (digitHeights.length >= 2 && Math.max(...digitHeights) > 1.15 * Math.min(...digitHeights) + 1) {
            conf *= 0.4;
        }
        const text = out.map((g) => g.ch).join('');
        const parsed = parse(text);
        return {
            text: text,
            value: parsed ? parsed.value : null,
            decimals: parsed ? parsed.decimals : null,
            ambiguous: parsed ? parsed.ambiguous : undefined,
            confidence: parsed ? conf : Math.min(conf, 0.2),
            glyphs: out
        };
    }

    // a glyph small enough to be a mark (left out of the line's height)
    function smallMarkLike(g, gs) {
        const hMax = Math.max(...gs.map((o) => o.h));
        return g.h <= 0.35 * hMax;
    }

    // The label of a tick at (x, y): the word just below it (side 'below',
    // an x axis) or the words just left of it in its row ('left', a y
    // axis), read. Pieces crossing the search window (the axis line and
    // ticks on it, grid lines) are left out. opts: reach (px; 120), any
    // read() option. Returns read()'s result with box, or null.
    function near(imageData, x, y, side, opts) {
        opts = opts || {};
        const reach = opts.reach || 120;
        const below = side !== 'left';
        const rect = below ? [x - reach / 2, y - 3, x + reach / 2, y + reach / 2] : [x - reach * 1.5, y - reach / 3, x + 4, y + reach / 3];
        const c = coverage(imageData, rect);
        if (!c.ink) {
            return null;
        }
        const gs = glyphsOf(c).glyphs.filter((g) => g.h >= 4 && g.h <= 60 || g.h < 4 && g.w <= 8);
        // words: pieces side by side in a row
        const words = [];
        for (const g of gs) {
            const w = words.find((o) => g.x0 - o.x1 - 1 <= Math.max(2, 0.6 * Math.max(o.h, g.h)) && g.x0 >= o.x0 &&
                Math.min(o.y1, g.y1) - Math.max(o.y0, g.y0) + 1 >= -0.2 * Math.max(o.h, g.h));
            if (w) {
                w.x1 = Math.max(w.x1, g.x1);
                w.y0 = Math.min(w.y0, g.y0);
                w.y1 = Math.max(w.y1, g.y1);
                w.h = Math.max(w.h, g.h);
            } else {
                words.push({
                    x0: g.x0,
                    y0: g.y0,
                    x1: g.x1,
                    y1: g.y1,
                    h: g.h
                });
            }
        }
        const px = x - c.x0,
            py = y - c.y0;
        let best = null;
        for (const w of words.filter((o) => o.h >= 4)) {
            const cx = (w.x0 + w.x1 + 1) / 2,
                cy = (w.y0 + w.y1 + 1) / 2;
            let d;
            if (below) {
                // under the tick, centered on it (within half its width and a
                // little)
                if (w.y0 < py || Math.abs(cx - px) > (w.x1 - w.x0 + 1) / 2 + 0.5 * w.h) {
                    continue;
                }
                d = w.y0 - py;
            } else {
                // left of the tick, in its row
                if (w.x1 > px || Math.abs(cy - py) > (w.y1 - w.y0 + 1) / 2 + 0.3 * w.h) {
                    continue;
                }
                d = px - w.x1;
            }
            if (d <= 4 * w.h + 12 && (!best || d < best.d)) {
                best = {
                    w: w,
                    d: d
                };
            }
        }
        if (!best) {
            return null;
        }
        const w = best.w;
        const box = [w.x0 + c.x0, w.y0 + c.y0, w.x1 + c.x0 + 1, w.y1 + c.y0 + 1];
        const r = read(imageData, box, opts);
        r.box = box;
        return r;
    }

    // Numbers printed beside data (bar values, point labels), each matched to
    // the point it labels. points: [{x, y}] image px (all the series on the
    // image, so a label goes to its own series' point); opts: box (the plot
    // area, [x0, y0, x1, y1): text outside it, tick labels, is left out),
    // minConfidence (0.6). Text lines of wpd.textDetection (lone glyphs too)
    // that read as numbers, each to the nearest point (distance from the
    // point to the label's box) within 2.5 label heights + 4 px, not over the
    // point itself (a hollow marker read as 0), one label per point (the nearest).
    // Returns [{point (index), value, text, decimals, confidence, box}].
    function dataLabels(imageData, points, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const box = opts.box || [0, 0, W, H];
        const minConf = opts.minConfidence != null ? opts.minConfidence : 0.6;
        if (!points.length) {
            return [];
        }
        const text = wpd.textDetection.find(imageData, {
            box: [Math.max(0, Math.floor(box[0])), Math.max(0, Math.floor(box[1])), Math.min(W, Math.ceil(box[2])), Math.min(H, Math.ceil(box[3]))],
            loneGlyphs: true
        });
        const found = [];
        for (const l of text.lines) {
            const lb = [l.x0, l.y0, l.x1 + 1, l.y1 + 1];
            if (lb[0] <= box[0] + 1 || lb[1] <= box[1] + 1 || lb[2] >= box[2] - 1 || lb[3] >= box[3] - 1) {
                continue;
            }
            const r = read(imageData, lb, {
                up: 0.3,
                right: 0.3
            });
            if (r.value == null || r.confidence < minConf) {
                continue;
            }
            const h = lb[3] - lb[1];
            let best = -1,
                bestD = Infinity;
            points.forEach((p, k) => {
                const dx = Math.max(lb[0] - p.x, 0, p.x - lb[2]),
                    dy = Math.max(lb[1] - p.y, 0, p.y - lb[3]);
                const d = Math.hypot(dx, dy);
                if (d < bestD) {
                    bestD = d;
                    best = k;
                }
            });
            // not the marker itself, not far
            if (best < 0 || bestD <= 0 || bestD > 2.5 * h + 4) {
                continue;
            }
            found.push({
                point: best,
                d: bestD,
                value: r.value,
                text: r.text,
                decimals: r.decimals,
                confidence: r.confidence,
                box: lb
            });
        }
        // one label per point: the nearest
        found.sort((a, b) => a.d - b.d);
        const taken = new Set();
        return found.filter((f) => !taken.has(f.point) && taken.add(f.point)).map((f) => {
            delete f.d;
            return f;
        });
    }

    // A label's text as a number: {value, decimals (digits after the
    // decimal separator), ambiguous (a comma that may be a thousands
    // separator or a decimal comma)}, or null. Text as read() gives it
    // (^ before a superscript, × or x or · for times, - for minus); also
    // plain text such as "1.5e-3", "−2", "10^4", "2×10^3", "50%", "1.2k".
    // opts.decimalComma: true (a comma is the decimal separator), false (a
    // thousands separator) or undefined (by the digits after it).
    function parse(text, opts) {
        opts = opts || {};
        let t = String(text).replace(/\s+/g, '').replace(/[−‒–—]/g, '-').replace(/[x·*×⋅]/g, '×');
        t = t.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, (s) => '^' + [...s].map((ch) => '⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺'.indexOf(ch)).map((k) => '0123456789-+' [k]).join(''));
        const m = /^([+-]?)(\d+(?:[.,]\d+)*|\d*[.,]\d+)(?:([eE])([+-]?\d+)|×10\^([+-]?\d+)|\^([+-]?\d+))?([kKM%])?$/.exec(t);
        if (!m) {
            return null;
        }
        let digits = m[2];
        let ambiguous = false;
        const seps = digits.match(/[.,]/g) || [];
        let decimals = 0;
        if (seps.length) {
            const groups = digits.split(/[.,]/);
            const last = groups[groups.length - 1];
            const kinds = new Set(seps);
            let dec = null; // the decimal separator
            if (kinds.size === 2) {
                dec = seps[seps.length - 1];
            } else if (seps.length >= 2) {
                dec = null; // 1,000,000 or 1.000.000: thousands
            } else if (seps[0] === '.') {
                dec = '.';
                if (opts.decimalComma === true && last.length === 3 && groups[0].length <= 3 && groups[0] !== '0') {
                    dec = null;
                }
            } else {
                // one comma
                if (opts.decimalComma === true) {
                    dec = ',';
                } else if (opts.decimalComma === false) {
                    dec = null;
                } else if (last.length === 3 && groups[0].length <= 3 && groups[0] !== '0') {
                    dec = null;
                    ambiguous = true;
                } else {
                    dec = ',';
                }
            }
            if (dec == null && groups.slice(1).some((gr) => gr.length !== 3)) {
                return null;
            }
            if (dec != null) {
                const k = digits.lastIndexOf(dec);
                const intPart = digits.slice(0, k).replace(/[.,]/g, '');
                decimals = digits.length - k - 1;
                digits = intPart + '.' + digits.slice(k + 1);
            } else {
                digits = digits.replace(/[.,]/g, '');
            }
        }
        let value = parseFloat(digits);
        let exp = 0;
        if (m[3]) {
            exp = parseInt(m[4], 10);
        } else if (m[5] != null) {
            exp = parseInt(m[5], 10);
        } else if (m[6] != null) {
            // a power: 10^n (or 2^n, e^n is not a number here)
            if (digits !== '10' && digits !== '2') {
                return null;
            }
            value = Math.pow(+digits, parseInt(m[6], 10));
            decimals = 0;
        }
        if (exp) {
            value *= Math.pow(10, exp);
        }
        const suffix = m[7];
        if (suffix === 'k' || suffix === 'K') {
            value *= 1e3;
        } else if (suffix === 'M') {
            value *= 1e6;
        }
        if (m[1] === '-') {
            value = -value;
        }
        if (!Number.isFinite(value)) {
            return null;
        }
        // decimals of the value itself (for rounding checks)
        const scale = (m[3] ? exp : m[5] != null ? exp : 0) + (suffix === 'k' || suffix === 'K' ? 3 : suffix === 'M' ? 6 : 0);
        return {
            value: +value.toPrecision(12),
            decimals: m[6] != null ? null : decimals - scale,
            percent: suffix === '%',
            power: m[6] != null,
            ambiguous: ambiguous || undefined
        };
    }

    // The labels of one axis, checked against each other: items [{pos (px
    // along the axis), box (or null)}] in order along it. opts: log (a hint:
    // minor ticks say log), any read() option. Each label is read (with the
    // decimal comma decided for the whole axis), then the values must fit
    // the positions on a linear or a log scale (robust fit over pairs of
    // labels; tolerance 2 px or 4% of the spacing). A label off the fit gets
    // the value the fit gives, rounded as the others are written, when the
    // read value is unsure or the fixed text has as many glyphs (fixed), else
    // it is flagged; so is a label read as no number. Returns {values, texts,
    // confidences, fixed: [index], flagged: [index], scale:
    // 'linear'|'log'|null, consistent (every label on the fit, at least two),
    // sure (consistent and confident enough to calibrate with), confidence
    // (the least of the labels
    // read), residual (px)}.
    function readAxis(imageData, items, opts) {
        opts = opts || {};
        const reads = items.map((it) => it.box ? read(imageData, it.box, opts) : null);
        // a decimal comma when any label has one for sure (a comma with
        // other than three digits after it)
        const anyDecimalComma = reads.some((r) => r && r.value != null && !r.ambiguous && /\d,\d/.test(r.text) && !/\d,\d{3}(\D|$)/.test(r.text));
        if (anyDecimalComma) {
            reads.forEach((r) => {
                if (r && /,/.test(r.text)) {
                    const p = parse(r.text, {
                        decimalComma: true
                    });
                    r.value = p ? p.value : null;
                    r.decimals = p ? p.decimals : null;
                }
            });
        }
        return checkAxis(items.map((it) => it.pos), reads, opts);
    }

    // The fit of read labels to their positions (see readAxis).
    function checkAxis(positions, reads, opts) {
        opts = opts || {};
        const n = positions.length;
        const values = reads.map((r) => r && r.value != null ? r.value : null);
        const confs = reads.map((r) => r && r.value != null ? r.confidence : 0);
        const gaps = positions.slice(1).map((p, k) => Math.abs(p - positions[k]));
        const spacing = gaps.length ? wpd.stats.median(gaps) : 0;
        const tol = Math.max(2, 0.04 * spacing);
        const fitOf = (log) => {
            const tr = (v) => v == null ? null : log ? (v > 0 ? Math.log10(v) : null) : v;
            const t = values.map(tr);
            const idx = t.map((v, k) => v != null ? k : -1).filter((k) => k >= 0);
            let best = null;
            for (let a = 0; a < idx.length; a++) {
                for (let b = a + 1; b < idx.length; b++) {
                    const i = idx[a],
                        j = idx[b];
                    if (t[i] === t[j] || positions[i] === positions[j]) {
                        continue;
                    }
                    const slope = (t[j] - t[i]) / (positions[j] - positions[i]);
                    const inl = idx.filter((k) => Math.abs(positions[k] - (positions[i] + (t[k] - t[i]) / slope)) <= tol);
                    const score = inl.reduce((s, k) => s + 0.5 + confs[k], 0);
                    if (!best || score > best.score + 1e-9) {
                        best = {
                            score: score,
                            inliers: inl
                        };
                    }
                }
            }
            if (!best) {
                return null;
            }
            // least squares on the inliers: t = a + b p
            const inl = best.inliers;
            const mp = inl.reduce((s, k) => s + positions[k], 0) / inl.length,
                mt = inl.reduce((s, k) => s + t[k], 0) / inl.length;
            let spt = 0,
                spp = 0;
            inl.forEach((k) => {
                spt += (positions[k] - mp) * (t[k] - mt);
                spp += (positions[k] - mp) * (positions[k] - mp);
            });
            const b = spt / spp,
                a = mt - b * mp;
            const residual = inl.length > 2 ? Math.max(...inl.map((k) => Math.abs(positions[k] - (t[k] - a) / b))) : 0;
            return {
                log: log,
                a: a,
                b: b,
                inliers: inl,
                score: best.score,
                residual: residual,
                read: idx.length
            };
        };
        const lin = fitOf(false),
            lg = fitOf(true);
        let fit = lin;
        if (lg && (!lin || lg.score > lin.score + 1e-9 || (Math.abs(lg.score - lin.score) <= 1e-9 && opts.log))) {
            fit = lg;
        }
        const out = {
            values: values.slice(),
            texts: reads.map((r) => r ? r.text : null),
            confidences: confs.slice(),
            fixed: [],
            flagged: [],
            scale: fit ? (fit.log ? 'log' : 'linear') : null,
            consistent: false,
            confidence: 0,
            residual: fit ? +fit.residual.toFixed(2) : null
        };
        if (!fit) {
            out.flagged = reads.map((r, k) => r && r.text ? k : -1).filter((k) => k >= 0);
            out.sure = false;
            return out;
        }
        // enough agreement to correct the others: 3 labels on the fit and
        // most of the labels there
        const present = reads.filter((r) => r && r.text).length;
        const strong = fit.inliers.length >= 3 && fit.inliers.length >= 0.6 * present;
        const inlierSet = new Set(fit.inliers);
        // how the inliers are written: decimals (linear) or powers of ten
        const decs = fit.inliers.map((k) => reads[k].decimals).filter((d) => d != null);
        const decimals = decs.length ? Math.max(...decs) : 0;
        const powers = fit.log && fit.inliers.every((k) => Math.abs(Math.log10(values[k]) - Math.round(Math.log10(values[k]))) < 1e-9);
        // the labels off the fit, and those that read as no number
        values.forEach((v, k) => {
            if (!reads[k] || !reads[k].text || inlierSet.has(k)) {
                return;
            }
            if (!strong) {
                out.flagged.push(k);
                return;
            }
            const t = fit.a + fit.b * positions[k];
            let pred;
            if (fit.log) {
                pred = powers ? Math.pow(10, Math.round(t)) : +Math.pow(10, t).toPrecision(2);
            } else {
                // to a tenth of the order of the step between ticks, at most
                // the decimals written
                const unit = Math.max(Math.pow(10, -decimals), Math.pow(10, Math.floor(Math.log10(Math.abs(fit.b) * spacing)) - 1));
                pred = Math.round(t / unit) * unit;
            }
            const tp = fit.log ? Math.log10(pred) : pred;
            const onFit = Math.abs(positions[k] - (tp - fit.a) / fit.b) <= tol;
            // the fixed value written as the others are, glyph for glyph
            const r = reads[k];
            const written = fit.log && powers ? '10' + Math.round(tp) : fit.log ? String(pred) : pred.toFixed(Math.max(0, decimals));
            const glyphs = r.glyphs ? r.glyphs.filter((g) => g.ch !== '^').length : 0;
            const sameLength = written.length === glyphs;
            // a minus sign lost (thin and faint, the easiest glyph to miss)
            const signLost = v != null && pred < 0 && Math.abs(v + pred) <= 1e-9 * Math.abs(pred);
            if (onFit && (v == null || r.confidence < 0.8 || sameLength || powers || signLost)) {
                out.values[k] = +pred.toPrecision(12);
                out.confidences[k] = Math.min(0.8, 0.5 + 0.1 * fit.inliers.length);
                out.fixed.push(k);
            } else {
                out.flagged.push(k);
            }
        });
        out.consistent = fit.inliers.length >= 2 && out.flagged.length === 0;
        const readConfs = out.values.map((v, k) => v != null ? out.confidences[k] : null).filter((c) => c != null);
        out.confidence = readConfs.length ? Math.min(...readConfs) : 0;
        // sure enough to calibrate with: every label a value on the fit, the
        // more labels on it the less confidence each needs (4: 0.25, 3: 0.5,
        // 2: 0.8)
        const on = fit.inliers.length;
        out.sure = out.consistent && on >= 2 && out.confidence >= (on >= 4 ? 0.25 : on === 3 ? 0.5 : 0.8);
        return out;
    }

    return {
        read: read,
        near: near,
        dataLabels: dataLabels,
        readAxis: readAxis,
        checkAxis: checkAxis,
        parse: parse,
        // for scripts/labelGlyphs.js (the templates) and tests
        coverage: coverage,
        glyphsOf: glyphsOf,
        shapeOf: shapeOf,
        lineOf: lineOf,
        templates: templates,
        GRID: G
    };
})();
