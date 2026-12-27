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

// The plot frame of a chart image (DOM-free), from its long straight lines
// (wpd.lineDetection):
//  - box: the largest closed box of dark lines (four sides meeting at the
//    corners); one hugging the image border loses to a large box inside it
//  - axes: else the longest bottom-left L of dark lines (x and y axes)
//  - grid: else the outermost of at least 3 parallel lines each way that
//    span half the image (grid lines without axes)
// With hint points (e.g. calibration points), frames holding more of them
// win. The plot area is inside the lines, clear of their thickness.
wpd.plotFrame = (function() {
    // y on a horizontal line at x, x on a vertical line at y
    const yAt = (h, x) => h.yAtX0 + (x - h.x0) * (h.yAtX1 - h.yAtX0) / Math.max(1, h.x1 - h.x0);
    const xAt = (v, y) => v.xAtY0 + (y - v.y0) * (v.xAtY1 - v.xAtY0) / Math.max(1, v.y1 - v.y0);

    // imageData: {data, width, height}; opts: hints ([[x, y], ...]),
    // minLength (share of the image side, 0.25). Returns null or
    // {kind, left, right, top, bottom (lines or null), box: {x0, y0, x1, y1}
    // (the plot area, axis-aligned, inside the lines), corners [[x, y] TL, TR,
    // BR, BL] (the area's corners on tilted lines), angle (degrees, clockwise
    // on screen), contains(x, y)}.
    function detect(imageData, opts) {
        opts = opts || {};
        const W = imageData.width,
            H = imageData.height;
        const found = wpd.lineDetection.detect(imageData, {
            minLength: opts.minLength != null ? opts.minLength : 0.25
        });
        const hs = found.horizontal,
            vs = found.vertical;
        const tol = Math.max(6, 0.02 * Math.max(W, H));
        const hints = opts.hints || [];
        const dark = (l) => l.style === 'dark';

        let frames = [];
        // closed boxes: top/bottom spanning the left/right lines, and the
        // left/right lines spanning top/bottom, the sides covering 80%.
        // Pre-filter left and right sides per (top, bottom) pair so this
        // stays O(|H|^2 * |V|) instead of quartic O(|H|^2 * |V|^2).
        const H2 = hs.filter(dark),
            V2 = vs.filter(dark);
        for (let i = 0; i < H2.length; i++) {
            for (let j = 0; j < H2.length; j++) {
                const t = H2[i],
                    b = H2[j];
                if (b.y - t.y < 0.1 * H) {
                    continue;
                }
                const reaches = (v) => v.y0 <= yAt(t, v.x) + tol && v.y1 >= yAt(b, v.x) - tol &&
                    (Math.min(v.y1, b.y) - Math.max(v.y0, t.y)) >= 0.8 * (b.y - t.y);
                const ls = [],
                    rs = [];
                for (let k = 0; k < V2.length; k++) {
                    const v = V2[k];
                    if (Math.abs(v.y0 - t.y) > tol + 25 || !reaches(v)) {
                        continue;
                    }
                    if (Math.abs(t.x0 - v.x) <= tol + 25) {
                        ls.push(v);
                    }
                    if (Math.abs(t.x1 - v.x) <= tol + 25) {
                        rs.push(v);
                    }
                }
                for (let k = 0; k < ls.length; k++) {
                    const l = ls[k];
                    for (let m = 0; m < rs.length; m++) {
                        const r = rs[m];
                        if (r.x - l.x < 0.1 * W) {
                            continue;
                        }
                        const spans = (h) => h.x0 <= xAt(l, h.y) + tol && h.x1 >= xAt(r, h.y) - tol &&
                            (Math.min(h.x1, r.x) - Math.max(h.x0, l.x)) >= 0.8 * (r.x - l.x);
                        if (spans(t) && spans(b)) {
                            frames.push({
                                kind: 'box',
                                top: t,
                                bottom: b,
                                left: l,
                                right: r,
                                area: (b.y - t.y) * (r.x - l.x)
                            });
                        }
                    }
                }
            }
        }
        // an image border around the figure: a large box inside it wins
        const m = Math.max(8, 0.015 * Math.min(W, H));
        const hugs = (f) => f.left.x < m && f.top.y < m && f.right.x > W - m && f.bottom.y > H - m;
        if (frames.some(f => !hugs(f) && f.area >= 0.15 * W * H)) {
            for (const f of frames) {
                if (hugs(f)) {
                    f.area = 0;
                }
            }
        }
        // the x and y axes: a bottom line and a left line meeting at the
        // bottom-left corner (also inside an image border)
        const border = frames.length > 0 && frames.every(hugs);
        if (frames.length === 0 || border) {
            for (const b of H2) {
                for (const l of V2) {
                    const cornerX = xAt(l, b.y),
                        cornerY = yAt(b, l.x);
                    if (border && (b.y > H - m || l.x < m)) {
                        continue;
                    }
                    if (b.x0 <= cornerX + tol && b.x0 >= cornerX - 3 * tol && Math.abs(l.y1 - cornerY) <= 3 * tol &&
                        l.y1 >= cornerY - tol && b.x1 - cornerX >= 0.2 * W && cornerY - l.y0 >= 0.2 * H) {
                        frames.push({
                            kind: 'axes',
                            top: null,
                            bottom: b,
                            left: l,
                            right: null,
                            area: (b.x1 - cornerX) * (cornerY - l.y0)
                        });
                    }
                }
            }
        }
        if (border && frames.some(f => f.kind === 'axes')) {
            frames = frames.filter(f => f.kind === 'axes');
        }
        // grid lines only
        if (frames.length === 0) {
            const gh = hs.filter(h => h.length >= 0.5 * W),
                gv = vs.filter(v => v.length >= 0.5 * H);
            if (gh.length >= 3 && gv.length >= 3) {
                const byY = gh.slice().sort((a, c) => a.y - c.y),
                    byX = gv.slice().sort((a, c) => a.x - c.x);
                const t = byY[0],
                    b = byY[byY.length - 1],
                    l = byX[0],
                    r = byX[byX.length - 1];
                frames.push({
                    kind: 'grid',
                    top: t,
                    bottom: b,
                    left: l,
                    right: r,
                    area: (b.y - t.y) * (r.x - l.x)
                });
            }
        }
        if (frames.length === 0) {
            return null;
        }
        for (const f of frames) {
            const area = areaOf(f, W, H);
            f.box = area.box;
            f.corners = area.corners;
            f.inside = (x, y) => area.contains(x, y);
            f.hintCount = hints.filter(([x, y]) => x >= f.box.x0 - tol && x <= f.box.x1 + tol &&
                y >= f.box.y0 - tol && y <= f.box.y1 + tol).length;
        }
        frames.sort((a, c) => c.hintCount - a.hintCount || c.area - a.area);
        const f = frames[0];
        // the frame's rotation (clockwise on screen): horizontal lines' dy/dx
        // and vertical lines' -dx/dy angles
        const angles = [f.top, f.bottom].filter(Boolean).map(l => l.angle)
            .concat([f.left, f.right].filter(Boolean).map(l => -l.angle));
        return {
            kind: f.kind,
            left: f.left,
            right: f.right,
            top: f.top,
            bottom: f.bottom,
            box: f.box,
            corners: f.corners,
            angle: angles.reduce((sum, a) => sum + a, 0) / angles.length,
            contains: f.inside
        };
    }

    // the plot area inside a frame's lines: per side, the line's center plus
    // half its thickness and 1 px (anti-aliasing); open sides (axes only)
    // end where the other line ends
    function areaOf(f, W, H) {
        const inset = (l) => l.thickness / 2 + 1;
        const leftAt = (y) => xAt(f.left, y) + inset(f.left);
        const bottomAt = (x) => yAt(f.bottom, x) - inset(f.bottom);
        const rightAt = f.right ? (y) => xAt(f.right, y) - inset(f.right) : () => f.bottom.x1;
        const topAt = f.top ? (x) => yAt(f.top, x) + inset(f.top) : () => f.left.y0;
        // corners: intersect, twice is enough for small angles
        const corner = (xf, yf, x, y) => {
            for (let k = 0; k < 3; k++) {
                x = xf(y);
                y = yf(x);
            }
            return [x, y];
        };
        const TL = corner(leftAt, topAt, 0, 0),
            TR = corner(rightAt, topAt, W, 0),
            BR = corner(rightAt, bottomAt, W, H),
            BL = corner(leftAt, bottomAt, 0, H);
        const contains = (x, y) => x >= leftAt(y) && x <= rightAt(y) && y >= topAt(x) && y <= bottomAt(x);
        return {
            box: {
                // the largest axis-aligned box inside the (possibly tilted)
                // lines
                x0: Math.max(TL[0], BL[0]),
                y0: Math.max(TL[1], TR[1]),
                x1: Math.min(TR[0], BR[0]),
                y1: Math.min(BL[1], BR[1])
            },
            corners: [TL, TR, BR, BL],
            contains: contains
        };
    }

    // the pixels of the plot area (pixel centers inside it) as a wpd.Mask
    function areaMask(frame, width, height) {
        const m = new wpd.Mask(width, height);
        const ys = frame.corners.map(c => c[1]),
            xs = frame.corners.map(c => c[0]);
        const y0 = Math.max(0, Math.floor(Math.min(...ys))),
            y1 = Math.min(height, Math.ceil(Math.max(...ys)));
        const x0 = Math.max(0, Math.floor(Math.min(...xs))),
            x1 = Math.min(width, Math.ceil(Math.max(...xs)));
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                if (frame.contains(x + 0.5, y + 0.5)) {
                    m.add(y * width + x);
                }
            }
        }
        return m;
    }

    // Every plot of a multi-panel figure, in reading order (rows top to
    // bottom, left to right in a row): closed boxes and bottom-left axes of
    // dark lines down to minSize (0.08) of the image side. A box around
    // several panels (a figure border) is left out, and so is a small box
    // inside a plot (an inset) or a box made of a plot's own lines (grid).
    // opts: minLength (share of the image side for lines, 0.1), minSize,
    // maxSide (1400: larger images are searched at a reduced size, an
    // integer factor, and the results scaled back).
    // Returns [{kind, rect: {x0, y0, x1, y1} (on the lines), box, corners,
    // contains}] like detect's.
    function panels(imageData, opts) {
        opts = opts || {};
        const maxSide = opts.maxSide || 1400;
        const f = Math.ceil(Math.max(imageData.width, imageData.height) / maxSide);
        if (f > 1) {
            const small = panelsAt(reduce(imageData, f), opts);
            const up = (r) => ({
                x0: r.x0 * f,
                y0: r.y0 * f,
                x1: r.x1 * f,
                y1: r.y1 * f
            });
            return small.map((p) => ({
                kind: p.kind,
                rect: up(p.rect),
                box: up(p.box),
                corners: p.corners.map(c => [c[0] * f, c[1] * f]),
                contains: (x, y) => p.contains(x / f, y / f)
            }));
        }
        return panelsAt(imageData, opts);
    }

    // the image reduced by an integer factor (block averages)
    function reduce(imageData, f) {
        const W = imageData.width,
            H = imageData.height,
            src = imageData.data;
        const w = Math.floor(W / f),
            h = Math.floor(H / f);
        const out = new Uint8ClampedArray(w * h * 4);
        const n = f * f;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let r = 0,
                    g = 0,
                    b = 0,
                    a = 0;
                for (let dy = 0; dy < f; dy++) {
                    let i = ((y * f + dy) * W + x * f) * 4;
                    for (let dx = 0; dx < f; dx++, i += 4) {
                        r += src[i];
                        g += src[i + 1];
                        b += src[i + 2];
                        a += src[i + 3];
                    }
                }
                const o = (y * w + x) * 4;
                out[o] = r / n;
                out[o + 1] = g / n;
                out[o + 2] = b / n;
                out[o + 3] = a / n;
            }
        }
        return {
            data: out,
            width: w,
            height: h
        };
    }

    function panelsAt(imageData, opts) {
        const W = imageData.width,
            H = imageData.height;
        const found = wpd.lineDetection.detect(imageData, {
            minLength: opts.minLength != null ? opts.minLength : 0.1
        });
        const minSize = opts.minSize != null ? opts.minSize : 0.08;
        const dark = (l) => l.style === 'dark';
        const hs = found.horizontal.filter(dark),
            vs = found.vertical.filter(dark);
        const tol = Math.max(4, 0.01 * Math.max(W, H));
        let cands = [];
        for (const t of hs) {
            for (const b of hs) {
                if (b.y - t.y < minSize * H) {
                    continue;
                }
                const maxNear = Math.min(25, tol + 0.05 * (b.y - t.y));
                const ls = [],
                    rs = [];
                for (const v of vs) {
                    const yt = yAt(t, v.x),
                        yb = yAt(b, v.x);
                    if (v.y0 > yt + tol || v.y1 < yb - tol ||
                        v.y0 < yt - maxNear - tol || v.y1 > yb + maxNear + tol) {
                        continue;
                    }
                    const xt = xAt(v, t.y);
                    if (t.x0 <= xt + tol && t.x0 >= xt - maxNear - tol) {
                        ls.push(v);
                    }
                    if (t.x1 >= xt - tol && t.x1 <= xt + maxNear + tol) {
                        rs.push(v);
                    }
                }
                for (const l of ls) {
                    for (const r of rs) {
                        if (r.x - l.x < minSize * W) {
                            continue;
                        }
                        const near = Math.min(25, tol + 0.05 * Math.min(r.x - l.x, b.y - t.y));
                        const spans = (h) => h.x0 <= xAt(l, h.y) + tol && h.x1 >= xAt(r, h.y) - tol &&
                            h.x0 >= xAt(l, h.y) - near - tol && h.x1 <= xAt(r, h.y) + near + tol;
                        const reaches = (v) => v.y0 <= yAt(t, v.x) + tol && v.y1 >= yAt(b, v.x) - tol &&
                            v.y0 >= yAt(t, v.x) - near - tol && v.y1 <= yAt(b, v.x) + near + tol;
                        if (spans(t) && spans(b) && reaches(l) && reaches(r)) {
                            cands.push({
                                kind: 'box',
                                top: t,
                                bottom: b,
                                left: l,
                                right: r
                            });
                        }
                    }
                }
            }
        }
        for (const b of hs) {
            for (const l of vs) {
                const cornerX = xAt(l, b.y),
                    cornerY = yAt(b, l.x);
                if (Math.abs(b.x0 - cornerX) <= 2 * tol + 6 && Math.abs(l.y1 - cornerY) <= 2 * tol + 6 &&
                    b.x1 - cornerX >= minSize * W && cornerY - l.y0 >= minSize * H) {
                    cands.push({
                        kind: 'axes',
                        top: null,
                        bottom: b,
                        left: l,
                        right: null
                    });
                }
            }
        }
        for (const c of cands) {
            c.rect = {
                x0: c.left.x,
                y0: c.top ? c.top.y : c.left.y0,
                x1: c.right ? c.right.x : c.bottom.x1,
                y1: c.bottom.y
            };
            c.area = (c.rect.x1 - c.rect.x0) * (c.rect.y1 - c.rect.y0);
        }
        // bound candidates on dense grids/tables before pairwise nesting checks
        if (cands.length > 400) {
            cands.sort((a, b) => (b.kind === 'box') - (a.kind === 'box') || b.area - a.area);
            cands.length = 400;
        }
        const inter = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
            Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
        const inside = (a, b) => a.x0 >= b.x0 - tol && a.x1 <= b.x1 + tol && a.y0 >= b.y0 - tol && a.y1 <= b.y1 + tol;
        const lines = (c) => [c.top, c.bottom, c.left, c.right].filter(Boolean);
        const shares = (a, b) => lines(a).some(l => lines(b).indexOf(l) >= 0);
        // the axes of a box (its own bottom and left lines) go with the box
        const boxes = cands.filter(c => c.kind === 'box');
        cands = cands.filter(c => c.kind === 'box' || !boxes.some(o =>
            inter(o.rect, c.rect) > 0.5 * c.area && (shares(o, c) || inside(c.rect, o.rect))));
        // an image border hugging the image
        const m = Math.max(8, 0.015 * Math.min(W, H));
        cands = cands.filter(c => !(c.rect.x0 < m && c.rect.y0 < m && c.rect.x1 > W - m && c.rect.y1 > H - m));
        // nesting: a frame holding two or more separate frames is a border;
        // one holding a single frame: a border if that frame is most of it,
        // else the inner one is an inset
        const drop = new Set();
        for (const c of cands) {
            const kids = cands.filter(o => o !== c && o.area < c.area && inside(o.rect, c.rect) && !shares(o, c));
            if (kids.length === 0) {
                continue;
            }
            const hasBig = kids.some(o => o.area >= 0.5 * c.area);
            let sepCount = 0;
            if (!hasBig && kids.length >= 2) {
                for (let i = 0; i < kids.length && sepCount < 2; i++) {
                    const o = kids[i];
                    let isolated = true;
                    for (let j = 0; j < kids.length; j++) {
                        if (i !== j && inter(o.rect, kids[j].rect) >= 0.2 * Math.min(o.area, kids[j].area)) {
                            isolated = false;
                            break;
                        }
                    }
                    if (isolated) {
                        sepCount++;
                    }
                }
            }
            if (sepCount >= 2 || hasBig) {
                drop.add(c);
            } else {
                kids.forEach(o => drop.add(o));
            }
        }
        cands = cands.filter(c => !drop.has(c));
        // the largest first, none overlapping another
        cands.sort((a, b) => (b.kind === 'box') - (a.kind === 'box') || b.area - a.area);
        const chosen = [];
        for (const c of cands) {
            if (chosen.every(o => inter(o.rect, c.rect) < 0.1 * Math.min(o.area, c.area))) {
                chosen.push(c);
            }
        }
        // reading order: rows by vertical overlap, then left to right
        chosen.sort((a, b) => a.rect.y0 - b.rect.y0);
        const rows = [];
        for (const c of chosen) {
            const cy = (c.rect.y0 + c.rect.y1) / 2;
            const row = rows.find(r => cy >= r.y0 && cy <= r.y1);
            if (row) {
                row.items.push(c);
            } else {
                rows.push({
                    y0: c.rect.y0,
                    y1: c.rect.y1,
                    items: [c]
                });
            }
        }
        const out = [];
        for (const r of rows) {
            r.items.sort((a, b) => a.rect.x0 - b.rect.x0);
            for (const c of r.items) {
                const area = areaOf(c, W, H);
                out.push({
                    kind: c.kind,
                    rect: c.rect,
                    box: area.box,
                    corners: area.corners,
                    contains: area.contains
                });
            }
        }
        return out;
    }

    // a panel with room for its tick labels and title (left, below, above):
    // what to zoom to, outline or crop
    function labelRegion(rect) {
        const w = rect.x1 - rect.x0,
            h = rect.y1 - rect.y0;
        return {
            x0: rect.x0 - 0.16 * w,
            y0: rect.y0 - 0.13 * h,
            x1: rect.x1 + 0.06 * w,
            y1: rect.y1 + 0.16 * h
        };
    }

    return {
        detect: detect,
        panels: panels,
        reduce: reduce,
        labelRegion: labelRegion,
        areaMask: areaMask
    };
})();
