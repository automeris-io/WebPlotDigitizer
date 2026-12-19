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

// Text-like ink in a chart image (DOM-free): connected components of glyph
// size, grouped into lines when they sit side by side with similar heights,
// the same color and small gaps. A group of identical shapes is not text (a
// row of markers); a lone glyph is text outside the plot area when not
// strongly colored (a tick label), or when it is a word whose letters touch. Dots, commas and minus signs join
// the line they sit in.
// Conventions (CLAUDE.md): line boxes are inclusive pixel ranges, opts.box
// half-open. The test whether a lone glyph is outside the plot frame adds
// 0.5 to the component's centroid, which wpd.vision already gives at pixel
// centers, so it looks half a pixel right of and below the glyph's center.
wpd.textDetection = (function() {
    const dist = (a, b) => wpd.colorUtils.rgbDist(a, b);

    // imageData: {data, width, height}; opts: box ([x0, y0, x1, y1)),
    // background ([r, g, b]), frame (wpd.plotFrame.detect result: lone
    // glyphs outside it are labels), loneGlyphs (a lone glyph, or up to 4
    // identical ones, not strongly colored is text anywhere: data labels),
    // inkDistance (60). Returns {background,
    // labels (Int32Array of components), components, lines: [{x0, y0, x1,
    // y1 (inclusive), height, color, members: [component]}]}.
    function find(imageData, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const px = imageData.data;
        const box = opts.box || [0, 0, W, H];
        const bg = opts.background || wpd.lineDetection.backgroundColor(imageData, box);
        const inkDistance = opts.inkDistance || 60;
        const ink = new wpd.Mask(W, H);
        const d = new Float32Array(W * H);
        const bg0 = bg[0],
            bg1 = bg[1],
            bg2 = bg[2];
        for (let y = box[1]; y < box[3]; y++) {
            // a pixel the same as the one before it is as far from the
            // background (no distance computed again)
            let pr = -1,
                pg = -1,
                pb = -1,
                last = 0;
            for (let x = box[0]; x < box[2]; x++) {
                const i = y * W + x;
                const r = px[4 * i],
                    g = px[4 * i + 1],
                    b = px[4 * i + 2];
                if (r !== pr || g !== pg || b !== pb) {
                    pr = r;
                    pg = g;
                    pb = b;
                    // as colorUtils.rgbDist
                    last = Math.hypot(r - bg0, g - bg1, b - bg2);
                }
                d[i] = last;
                if (d[i] >= inkDistance) {
                    ink.add(i);
                }
            }
        }
        const cc = wpd.vision.connectedComponents(ink);
        const comps = cc.components;
        const byLabel = new Array(comps.length + 1);
        for (const c of comps) {
            const b = c.bbox;
            c.w = b.x1 - b.x0 + 1;
            c.h = b.y1 - b.y0 + 1;
            c.fill = c.area / (c.w * c.h);
            c.maxD = 0;
            c.sum = [0, 0, 0, 0];
            byLabel[c.label] = c;
        }
        // a component's color: the mean of its pixels near its strongest
        for (let pass = 0; pass < 2; pass++) {
            for (let y = box[1]; y < box[3]; y++) {
                for (let x = box[0]; x < box[2]; x++) {
                    const i = y * W + x;
                    const l = cc.labels[i];
                    if (l === 0) {
                        continue;
                    }
                    const c = byLabel[l];
                    if (pass === 0) {
                        c.maxD = Math.max(c.maxD, d[i]);
                    } else if (d[i] >= 0.75 * c.maxD) {
                        c.sum[0] += px[4 * i];
                        c.sum[1] += px[4 * i + 1];
                        c.sum[2] += px[4 * i + 2];
                        c.sum[3]++;
                    }
                }
            }
        }
        for (const c of comps) {
            c.color = c.sum[3] ? [c.sum[0] / c.sum[3], c.sum[1] / c.sum[3], c.sum[2] / c.sum[3]] : bg;
            delete c.sum;
        }

        const hMax = Math.max(40, 0.06 * H);
        const glyphLike = (c) => c.h >= 5 && c.h <= hMax && c.w <= 4 * c.h && c.area >= 6 &&
            (c.w <= 0.35 * c.h || c.fill <= 0.85);
        const glyphs = comps.filter(glyphLike).sort((a, b) => a.bbox.x0 - b.bbox.x0);

        // the same ink: close colors, or both gray (a thin glyph between pixel
        // columns is lighter than its neighbors)
        const chroma = (c) => Math.max(...c) - Math.min(...c);
        const sameInk = (a, b) => dist(a, b) <= 60 || (chroma(a) < 40 && chroma(b) < 40 && dist(a, b) <= 110);
        // group side by side glyphs (union-find over a sweep along x)
        const parent = glyphs.map((g, i) => i);
        const root = (i) => {
            while (parent[i] !== i) {
                parent[i] = parent[parent[i]];
                i = parent[i];
            }
            return i;
        };
        for (let i = 0; i < glyphs.length; i++) {
            const a = glyphs[i];
            for (let j = i + 1; j < glyphs.length; j++) {
                const b = glyphs[j];
                const hm = Math.max(a.h, b.h);
                if (b.bbox.x0 - a.bbox.x1 > 1.2 * hMax) {
                    break;
                }
                const gap = b.bbox.x0 - a.bbox.x1 - 1;
                const overlapY = Math.min(a.bbox.y1, b.bbox.y1) - Math.max(a.bbox.y0, b.bbox.y0) + 1;
                if (gap <= 0.9 * hm && gap >= -0.3 * hm && overlapY >= 0.4 * Math.min(a.h, b.h) &&
                    hm <= 2.5 * Math.min(a.h, b.h) && sameInk(a.color, b.color)) {
                    parent[root(j)] = root(i);
                }
            }
        }
        const groups = new Map();
        glyphs.forEach((g, i) => {
            const r = root(i);
            if (!groups.has(r)) {
                groups.set(r, []);
            }
            groups.get(r).push(g);
        });

        // a word whose letters touch: wide, with at least 3 strokes across
        // its middle (a curve's piece has 1 or 2)
        const wordLike = (c) => {
            if (c.w < 1.6 * c.h || c.h < 7 || c.fill < 0.2 || c.fill > 0.75) {
                return false;
            }
            let most = 0;
            for (const f of [0.5, 0.65]) {
                const y = Math.round(c.bbox.y0 + f * (c.h - 1));
                let runs = 0,
                    on = false;
                for (let x = c.bbox.x0; x <= c.bbox.x1; x++) {
                    const here = cc.labels[y * W + x] === c.label;
                    if (here && !on) {
                        runs++;
                    }
                    on = here;
                }
                most = Math.max(most, runs);
            }
            return most >= 3;
        };
        // the same shape: same size and the pixels overlap (IoU 0.75, boxes
        // aligned at the top left); a 4 and a 0 can share size and area
        const same = (a, b) => {
            if (Math.abs(a.w - b.w) > 1 || Math.abs(a.h - b.h) > 1 ||
                Math.abs(a.area - b.area) > 0.12 * Math.max(a.area, b.area)) {
                return false;
            }
            let both = 0;
            for (let dy = 0; dy < Math.min(a.h, b.h); dy++) {
                for (let dx = 0; dx < Math.min(a.w, b.w); dx++) {
                    if (cc.labels[(a.bbox.y0 + dy) * W + a.bbox.x0 + dx] === a.label &&
                        cc.labels[(b.bbox.y0 + dy) * W + b.bbox.x0 + dx] === b.label) {
                        both++;
                    }
                }
            }
            return both >= 0.75 * (a.area + b.area - both);
        };
        const outside = (c) => opts.frame != null && !opts.frame.contains(c.centroid[0] + 0.5, c.centroid[1] + 0.5);
        const lines = [];
        for (const members of groups.values()) {
            let text;
            if (members.length >= 2) {
                // identical shapes in a row are markers, not letters (but
                // outside the plot area, all of it is text: "00")
                // (with loneGlyphs, a few neutral ones are text too: "55")
                const neutral = members.every((m) => Math.max(...m.color) - Math.min(...m.color) < 60);
                text = members.every(outside) || members.some(a => members.some(b => !same(a, b))) ||
                    (opts.loneGlyphs && neutral && members.length <= 4);
            } else {
                // a lone colored mark outside is a legend marker, not a label
                const c = members[0].color;
                const chroma = Math.max(...c) - Math.min(...c);
                text = ((outside(members[0]) || opts.loneGlyphs) && chroma < 60) || wordLike(members[0]);
            }
            if (!text) {
                continue;
            }
            const line = {
                x0: Math.min(...members.map(c => c.bbox.x0)),
                y0: Math.min(...members.map(c => c.bbox.y0)),
                x1: Math.max(...members.map(c => c.bbox.x1)),
                y1: Math.max(...members.map(c => c.bbox.y1)),
                members: members.slice()
            };
            line.height = line.y1 - line.y0 + 1;
            line.color = members[0].color;
            lines.push(line);
        }
        // small marks inside a line (dots, commas, decimal points, minus
        // signs, i dots) join it
        const isGlyph = new Set(glyphs);
        for (const c of comps) {
            if (isGlyph.has(c) || c.h > 5 || c.w > 2 * hMax) {
                continue;
            }
            const cx = c.centroid[0],
                cy = c.centroid[1];
            for (const l of lines) {
                if (cx >= l.x0 - 0.8 * l.height && cx <= l.x1 + 0.8 * l.height && cy >= l.y0 - 0.5 * l.height &&
                    cy <= l.y1 + 0.3 * l.height && c.w <= 1.2 * l.height && dist(c.color, l.color) <= 80) {
                    l.members.push(c);
                    l.x0 = Math.min(l.x0, c.bbox.x0);
                    l.x1 = Math.max(l.x1, c.bbox.x1);
                    l.y0 = Math.min(l.y0, c.bbox.y0);
                    l.y1 = Math.max(l.y1, c.bbox.y1);
                    break;
                }
            }
        }
        lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
        return {
            background: bg,
            labels: cc.labels,
            components: comps,
            lines: lines
        };
    }

    // the text's pixels: each member's box grown by pad (1) px, as a wpd.Mask
    function mask(result, width, height, pad) {
        pad = pad != null ? pad : 1;
        const m = new wpd.Mask(width, height);
        for (const l of result.lines) {
            for (const c of l.members) {
                fillBox(m, c.bbox.x0 - pad, c.bbox.y0 - pad, c.bbox.x1 + pad, c.bbox.y1 + pad, width, height);
            }
        }
        return m;
    }

    // add the pixels of the inclusive box to mask m
    function fillBox(m, x0, y0, x1, y1, width, height) {
        for (let y = Math.max(0, y0); y <= Math.min(height - 1, y1); y++) {
            for (let x = Math.max(0, x0); x <= Math.min(width - 1, x1); x++) {
                m.add(y * width + x);
            }
        }
    }

    return {
        find: find,
        mask: mask,
        fillBox: fillBox
    };
})();
