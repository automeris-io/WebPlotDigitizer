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

// Legend entries of a chart image (DOM-free): a swatch just left of a text
// line (wpd.textDetection), level with it: a block (filled patch), a stroke
// (a short line, with or without a marker on it) or a marker (also one in
// the text's color, taken into its line). The entries
// that line up (a column or a row) make the legend; a frame drawn around
// them is part of it. Each entry gives the series color and its label's box.
// Boxes (swatch, label, box) are inclusive pixel ranges, as the components'
// and text lines' they come from.
wpd.legendDetection = (function() {
    const dist = (a, b) => wpd.colorUtils.rgbDist(a, b);

    // the swatch kind of component c next to a text line of height th, or
    // null
    function swatchKind(c, th, W, H, labels) {
        if (c.w < 4 || c.area < 12 || c.w > 0.15 * W || c.h > 0.08 * H) {
            return null;
        }
        const aspect = c.w / c.h;
        if (aspect >= 2.5 && c.h <= Math.max(6, 0.6 * th) && c.w <= 8 * th) {
            return 'stroke';
        }
        if (aspect >= 1.8 && c.w >= 12 && c.w <= 8 * th && c.h <= 1.6 * th) {
            // a line with a marker on it
            return 'stroke';
        }
        // a filled rectangle (a circle fills 79%, a diamond 50%; a small
        // anti-aliased circle fills more, but misses its corners)
        const b = c.bbox;
        const corners = labels ? [
            [b.x0, b.y0],
            [b.x1, b.y0],
            [b.x0, b.y1],
            [b.x1, b.y1]
        ].filter(([x, y]) => labels[y * W + x] === c.label).length : 4;
        if (c.fill >= 0.88 && corners >= 3 && Math.max(aspect, 1 / aspect) <= 3 && c.h <= 2.5 * th) {
            return 'block';
        }
        if (Math.abs(c.w - c.h) <= 0.35 * Math.max(c.w, c.h) && c.w <= 2 * th) {
            return 'marker';
        }
        return null;
    }

    // imageData; opts: text (wpd.textDetection.find result, found when
    // missing), frame. Returns {entries: [{color, kind, swatch: {x0, y0, x1,
    // y1}, label: {x0, y0, x1, y1}, line}], box (around the entries, or
    // null), frameComponent (a box drawn around them, or null)}.
    function find(imageData, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const text = opts.text || wpd.textDetection.find(imageData, {
            frame: opts.frame
        });
        const inText = new Set();
        for (const l of text.lines) {
            for (const c of l.members) {
                inText.add(c);
            }
        }
        const others = text.components.filter(c => !inText.has(c));
        const found = [];
        for (const l of text.lines) {
            const cy = (l.y0 + l.y1) / 2,
                th = l.height;
            let best = null;
            for (const c of others) {
                const gap = l.x0 - c.bbox.x1 - 1;
                const ccy = (c.bbox.y0 + c.bbox.y1) / 2;
                if (gap < 1 || gap > Math.max(3 * th, 25) || Math.abs(ccy - cy) > 0.5 * th + 2) {
                    continue;
                }
                const kind = swatchKind(c, th, W, H, text.labels);
                if (kind && (best == null || gap < best.gap)) {
                    best = {
                        c: c,
                        kind: kind,
                        gap: gap
                    };
                }
            }
            // a marker of the text's color taken into its line (black and
            // white figures): the first member, set apart by a wide gap
            let label = l;
            if (!best && l.members.length >= 2) {
                const ms = l.members.slice().sort((a, b) => a.bbox.x0 - b.bbox.x0);
                const gaps = [];
                for (let k = 1; k < ms.length; k++) {
                    gaps.push(ms[k].bbox.x0 - ms[k - 1].bbox.x1 - 1);
                }
                const rest = wpd.stats.median(gaps.slice(1), {
                    empty: 0
                });
                const kind = swatchKind(ms[0], th, W, H, text.labels);
                if (kind === 'marker' && gaps[0] >= Math.max(4, 0.4 * th) && gaps[0] > 2 * Math.max(1, rest)) {
                    best = {
                        c: ms[0],
                        kind: kind,
                        gap: gaps[0]
                    };
                    const others = ms.slice(1);
                    label = {
                        x0: Math.min(...others.map(c => c.bbox.x0)),
                        y0: Math.min(...others.map(c => c.bbox.y0)),
                        x1: Math.max(...others.map(c => c.bbox.x1)),
                        y1: Math.max(...others.map(c => c.bbox.y1))
                    };
                }
            }
            if (best) {
                const b = best.c.bbox;
                found.push({
                    color: best.c.color.map(Math.round),
                    kind: best.kind,
                    swatch: {
                        x0: b.x0,
                        y0: b.y0,
                        x1: b.x1,
                        y1: b.y1
                    },
                    label: {
                        x0: label.x0,
                        y0: label.y0,
                        x1: label.x1,
                        y1: label.y1
                    },
                    line: l,
                    component: best.c
                });
            }
        }
        // entries that line up: a column (labels starting together, or
        // swatches sharing a center) or a row (same middle); the largest such
        // group
        const midX = (e) => (e.swatch.x0 + e.swatch.x1) / 2;
        let entries = [];
        for (const e of found) {
            const column = found.filter(f => Math.abs(f.label.x0 - e.label.x0) <= 3 || Math.abs(midX(f) - midX(e)) <= 4);
            const row = found.filter(f => Math.abs((f.swatch.y0 + f.swatch.y1) / 2 - (e.swatch.y0 + e.swatch.y1) / 2) <=
                4);
            for (const g of [column, row]) {
                if (g.length > entries.length) {
                    entries = g;
                }
            }
        }
        // a lone entry: only with a series color (not text-colored)
        if (entries.length === 1 && dist(entries[0].color, entries[0].line.color) < 60) {
            entries = [];
        }
        entries.sort((a, b) => a.swatch.y0 - b.swatch.y0 || a.swatch.x0 - b.swatch.x0);
        let box = null,
            frameComponent = null;
        if (entries.length) {
            box = {
                x0: Math.min(...entries.map(e => Math.min(e.swatch.x0, e.label.x0))),
                y0: Math.min(...entries.map(e => Math.min(e.swatch.y0, e.label.y0))),
                x1: Math.max(...entries.map(e => Math.max(e.swatch.x1, e.label.x1))),
                y1: Math.max(...entries.map(e => Math.max(e.swatch.y1, e.label.y1)))
            };
            // a thin frame around the entries, not much larger than them
            const area = (box.x1 - box.x0 + 1) * (box.y1 - box.y0 + 1);
            for (const c of others) {
                const b = c.bbox;
                const around = b.x0 < box.x0 && b.y0 < box.y0 && b.x1 > box.x1 && b.y1 > box.y1;
                if (around && c.w * c.h <= 4 * area && c.fill < 0.3) {
                    if (frameComponent == null || c.w * c.h < frameComponent.w * frameComponent.h) {
                        frameComponent = c;
                    }
                }
            }
        }
        return {
            entries: entries.map(e => ({
                color: e.color,
                kind: e.kind,
                swatch: e.swatch,
                label: e.label,
                line: e.line
            })),
            box: box,
            frameComponent: frameComponent
        };
    }

    // pixels to leave out of extraction: the text (boxes of its glyphs), the
    // legend's entries and the frame around them, grown by pad (1) px
    function exclusionMask(text, legend, width, height, pad) {
        pad = pad != null ? pad : 1;
        const m = wpd.textDetection.mask(text, width, height, pad);
        const fill = wpd.textDetection.fillBox;
        if (legend && legend.box) {
            const b = legend.box;
            fill(m, b.x0 - pad - 2, b.y0 - pad - 2, b.x1 + pad + 2, b.y1 + pad + 2, width, height);
        }
        if (legend && legend.frameComponent) {
            const c = legend.frameComponent;
            const labels = text.labels;
            for (let y = Math.max(0, c.bbox.y0 - pad); y <= Math.min(height - 1, c.bbox.y1 + pad); y++) {
                for (let x = Math.max(0, c.bbox.x0 - pad); x <= Math.min(width - 1, c.bbox.x1 + pad); x++) {
                    // the frame's pixels and their neighbors
                    let near = false;
                    for (let dy = -pad; dy <= pad && !near; dy++) {
                        for (let dx = -pad; dx <= pad && !near; dx++) {
                            const xx = x + dx,
                                yy = y + dy;
                            near = xx >= 0 && yy >= 0 && xx < width && yy < height && labels[yy * width + xx] === c.label;
                        }
                    }
                    if (near) {
                        m.add(y * width + x);
                    }
                }
            }
        }
        return m;
    }

    return {
        find: find,
        exclusionMask: exclusionMask
    };
})();
