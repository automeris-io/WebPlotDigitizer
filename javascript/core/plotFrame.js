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
        // left/right lines spanning top/bottom, the sides covering 80%
        const H2 = hs.filter(dark),
            V2 = vs.filter(dark);
        for (let i = 0; i < H2.length; i++) {
            for (let j = 0; j < H2.length; j++) {
                const t = H2[i],
                    b = H2[j];
                if (b.y - t.y < 0.1 * H) {
                    continue;
                }
                for (let k = 0; k < V2.length; k++) {
                    for (let m = 0; m < V2.length; m++) {
                        const l = V2[k],
                            r = V2[m];
                        if (r.x - l.x < 0.1 * W) {
                            continue;
                        }
                        const spans = (h) => h.x0 <= xAt(l, h.y) + tol && h.x1 >= xAt(r, h.y) - tol &&
                            (Math.min(h.x1, r.x) - Math.max(h.x0, l.x)) >= 0.8 * (r.x - l.x);
                        const reaches = (v) => v.y0 <= yAt(t, v.x) + tol && v.y1 >= yAt(b, v.x) - tol &&
                            (Math.min(v.y1, b.y) - Math.max(v.y0, t.y)) >= 0.8 * (b.y - t.y);
                        // the corners: the sides end near the other lines
                        const meets = Math.abs(l.y0 - t.y) <= tol + 25 && Math.abs(r.y0 - t.y) <= tol + 25 &&
                            Math.abs(t.x0 - l.x) <= tol + 25 && Math.abs(t.x1 - r.x) <= tol + 25;
                        if (spans(t) && spans(b) && reaches(l) && reaches(r) && meets) {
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

    return {
        detect: detect,
        areaMask: areaMask
    };
})();
