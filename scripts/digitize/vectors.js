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

// Vector figures in PDFs (the digitize tool's `vectors` command and the spec's
// "vector" datasets): a page's drawing operators (pdf.js getOperatorList) and
// text (getTextContent) as primitives in the rendered page's pixels, grouped
// into series. Exact data with no pixel work. DOM-free: pdf.js is called by
// page.js, which passes the lists in.
//
//   paths(opList, OPS, transform)  painted paths: stroke {color, width, dash},
//       fill color, subpaths (vertices, flattened outline, closed), clip box
//   texts(textContent, transform)  unrotated text runs: str, box, value (numbers)
//   analyze(paths, texts, {frames, box})  series (line, markers, bars, area)
//       with their points, the rules (axes, ticks, grid lines) and per frame
//       the ticks matched to numeric labels: an XY axes spec fragment
//
// Coordinates are WPD image px: the canvas pixels of the page rendered with
// the same transform (pixel x covers x..x+1).
wpd.pdfVectors = (function() {
    const DRAW = {
        moveTo: 0,
        lineTo: 1,
        curveTo: 2,
        quadraticCurveTo: 3,
        closePath: 4
    };

    function mul(m1, m2) {
        return [
            m1[0] * m2[0] + m1[2] * m2[1],
            m1[1] * m2[0] + m1[3] * m2[1],
            m1[0] * m2[2] + m1[2] * m2[3],
            m1[1] * m2[2] + m1[3] * m2[3],
            m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
            m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
        ];
    }

    function apply(m, x, y) {
        return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    }

    function bboxOf(points) {
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
        for (const [x, y] of points) {
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
        return [x0, y0, x1, y1];
    }

    function intersect(a, b) {
        if (a == null) {
            return b;
        }
        if (b == null) {
            return a;
        }
        return [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
    }

    // One path's subpaths in px: `points` the vertices (segment ends: a
    // curve's end, not its control points; these are the data), `flat` the
    // outline with curves sampled (sizes, shapes), `closed`, `curved`.
    function subpathsOf(data, m) {
        const out = [];
        let cur = null;
        let last = null;
        const start = (x, y) => {
            cur = {
                points: [apply(m, x, y)],
                flat: [apply(m, x, y)],
                closed: false,
                curved: false,
                start: [x, y]
            };
            out.push(cur);
        };
        for (let i = 0; i < data.length;) {
            const op = data[i];
            if (op === DRAW.moveTo) {
                start(data[i + 1], data[i + 2]);
                last = [data[i + 1], data[i + 2]];
                i += 3;
            } else if (op === DRAW.lineTo) {
                if (cur == null) {
                    start(last ? last[0] : 0, last ? last[1] : 0);
                }
                const p = apply(m, data[i + 1], data[i + 2]);
                cur.points.push(p);
                cur.flat.push(p);
                last = [data[i + 1], data[i + 2]];
                i += 3;
            } else if (op === DRAW.curveTo || op === DRAW.quadraticCurveTo) {
                if (cur == null) {
                    start(last ? last[0] : 0, last ? last[1] : 0);
                }
                const n = op === DRAW.curveTo ? 6 : 4;
                const c = Array.from(data.slice(i + 1, i + 1 + n));
                const [x0, y0] = last || [0, 0];
                for (let k = 1; k <= 8; k++) {
                    const t = k / 8,
                        u = 1 - t;
                    let x, y;
                    if (n === 6) {
                        x = u * u * u * x0 + 3 * u * u * t * c[0] + 3 * u * t * t * c[2] + t * t * t * c[4];
                        y = u * u * u * y0 + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5];
                    } else {
                        x = u * u * x0 + 2 * u * t * c[0] + t * t * c[2];
                        y = u * u * y0 + 2 * u * t * c[1] + t * t * c[3];
                    }
                    cur.flat.push(apply(m, x, y));
                }
                const end = [c[n - 2], c[n - 1]];
                cur.points.push(apply(m, end[0], end[1]));
                cur.curved = true;
                last = end;
                i += 1 + n;
            } else if (op === DRAW.closePath) {
                if (cur) {
                    cur.closed = true;
                    last = cur.start;
                    cur = null;
                }
                i += 1;
            } else {
                break;
            }
        }
        out.forEach((s) => {
            delete s.start;
            // a closing vertex repeating the first
            const p = s.points;
            if (p.length > 2 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-3) {
                p.pop();
                s.closed = true;
            }
        });
        return out.filter((s) => s.points.length > 0);
    }

    // The painted paths of an operator list. `transform`: the viewport's
    // (PDF user space -> px).
    function paths(opList, OPS, transform) {
        const fill = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
        const stroke = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
        let st = {
            ctm: transform.slice(),
            stroke: '#000000',
            fill: '#000000',
            width: 1,
            dash: [],
            strokeAlpha: 1,
            fillAlpha: 1,
            clip: null
        };
        const stack = [];
        let pendingClip = false;
        const out = [];
        const scaleOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
        const save = () => stack.push(Object.assign({}, st));
        const restore = () => {
            if (stack.length) {
                st = stack.pop();
            }
        };
        const {
            fnArray,
            argsArray
        } = opList;
        for (let i = 0; i < fnArray.length; i++) {
            const fn = fnArray[i],
                args = argsArray[i];
            if (fn === OPS.save) {
                save();
            } else if (fn === OPS.restore) {
                restore();
            } else if (fn === OPS.transform) {
                st.ctm = mul(st.ctm, args);
            } else if (fn === OPS.paintFormXObjectBegin) {
                save();
                if (Array.isArray(args[0]) || ArrayBuffer.isView(args[0])) {
                    st.ctm = mul(st.ctm, Array.from(args[0]));
                }
                if (args[1]) {
                    const b = Array.from(args[1]);
                    st.clip = intersect(st.clip, bboxOf([apply(st.ctm, b[0], b[1]), apply(st.ctm, b[2], b[3])]));
                }
            } else if (fn === OPS.paintFormXObjectEnd) {
                restore();
            } else if (fn === OPS.beginGroup) {
                save();
                const g = args[0] || {};
                if (g.matrix) {
                    st.ctm = mul(st.ctm, Array.from(g.matrix));
                }
            } else if (fn === OPS.endGroup) {
                restore();
            } else if (fn === OPS.setStrokeRGBColor) {
                st.stroke = String(args[0]).toLowerCase();
            } else if (fn === OPS.setFillRGBColor) {
                st.fill = String(args[0]).toLowerCase();
            } else if (fn === OPS.setStrokeColorN) {
                st.stroke = 'pattern';
            } else if (fn === OPS.setFillColorN) {
                st.fill = 'pattern';
            } else if (fn === OPS.setStrokeTransparent) {
                st.stroke = 'none';
            } else if (fn === OPS.setFillTransparent) {
                st.fill = 'none';
            } else if (fn === OPS.setLineWidth) {
                st.width = args[0];
            } else if (fn === OPS.setDash) {
                st.dash = Array.from(args[0] || []);
            } else if (fn === OPS.setGState) {
                for (const [key, value] of args[0] || []) {
                    if (key === 'LW') {
                        st.width = value;
                    } else if (key === 'D' && Array.isArray(value)) {
                        st.dash = Array.from(value[0] || []);
                    } else if (key === 'CA') {
                        st.strokeAlpha = value;
                    } else if (key === 'ca') {
                        st.fillAlpha = value;
                    }
                }
            } else if (fn === OPS.clip || fn === OPS.eoClip) {
                pendingClip = true;
            } else if (fn === OPS.constructPath) {
                const [op, dataList] = args;
                const data = dataList && dataList[0];
                const subs = data ? subpathsOf(data, st.ctm) : [];
                if (pendingClip) {
                    pendingClip = false;
                    const pts = [].concat(...subs.map((s) => s.flat));
                    if (pts.length) {
                        st.clip = intersect(st.clip, bboxOf(pts));
                    }
                }
                const isFill = fill.has(op) && st.fill !== 'none' && st.fillAlpha > 0;
                const isStroke = stroke.has(op) && st.stroke !== 'none' && st.strokeAlpha > 0;
                if (subs.length === 0 || (!isFill && !isStroke)) {
                    continue;
                }
                const k = scaleOf(st.ctm);
                out.push({
                    stroke: isStroke ? {
                        color: st.stroke,
                        width: +(st.width * k).toFixed(2),
                        dash: st.dash.map((d) => +(d * k).toFixed(1))
                    } : null,
                    fill: isFill ? st.fill : null,
                    subpaths: subs,
                    clip: st.clip ? st.clip.slice() : null,
                    order: out.length
                });
            }
        }
        return out;
    }

    // a tick label as a number: "1.5", "−2", "1e3", "50%", "1,000"
    function numberOf(str) {
        const s = String(str).replace(/[−‒–]/g, '-').replace(/\s+/g, '');
        if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
            return +s.replace(/,/g, '');
        }
        const m = /^([-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?)%?$/.exec(s);
        return m ? +m[1] : null;
    }

    // Unrotated text runs in px; a run "10" followed by a raised smaller
    // number is 10^k (log axes drawn with superscripts).
    function texts(textContent, transform) {
        const out = [];
        for (const item of textContent.items || []) {
            if (!item.str || !item.str.trim() || !item.transform) {
                continue;
            }
            const m = mul(transform, item.transform);
            if (Math.abs(m[1]) > 1e-3 * Math.abs(m[0]) || Math.abs(m[2]) > 1e-3 * Math.abs(m[3]) || m[0] <= 0) {
                continue;
            }
            const size = Math.abs(m[3]);
            const k = Math.abs(transform[0]) || 1;
            const x0 = m[4],
                x1 = m[4] + (item.width || 0) * k,
                base = m[5];
            const h = (item.height || 0) * k || size;
            out.push({
                str: item.str.trim(),
                box: [x0, base - h, x1, base],
                size: size,
                value: numberOf(item.str)
            });
        }
        // 10 with a superscript
        for (const a of out) {
            if (a.value !== 10 && !/^[x×]10$/.test(a.str)) {
                continue;
            }
            const b = out.find((t) => t !== a && t.value != null && Number.isInteger(t.value) && t.size < 0.9 * a.size &&
                t.box[0] >= a.box[2] - 0.3 * a.size && t.box[0] <= a.box[2] + 0.5 * a.size &&
                t.box[3] < a.box[3] - 0.2 * a.size && t.box[3] > a.box[1] - 0.3 * a.size);
            if (b) {
                a.value = Math.pow(10, b.value);
                a.str = '10^' + b.str;
                a.box = [a.box[0], Math.min(a.box[1], b.box[1]), b.box[2], a.box[3]];
                b.used = true;
            }
        }
        return out.filter((t) => !t.used);
    }

    const near = (a, b, tol) => Math.abs(a - b) <= tol;

    function isRect(s) {
        const p = s.points;
        if (!s.closed || s.curved || p.length !== 4) {
            return false;
        }
        const t = 0.05;
        const h0 = near(p[0][1], p[1][1], t) && near(p[1][0], p[2][0], t) && near(p[2][1], p[3][1], t) && near(p[3][0], p[0][0], t);
        const v0 = near(p[0][0], p[1][0], t) && near(p[1][1], p[2][1], t) && near(p[2][0], p[3][0], t) && near(p[3][1], p[0][1], t);
        return h0 || v0;
    }

    function axisAligned(p, q) {
        return near(p[0], q[0], 0.05) || near(p[1], q[1], 0.05);
    }

    // a marker's shape from its outline
    function shapeOf(subs) {
        if (subs.length > 1 && subs.every((s) => !s.closed && s.points.length === 2)) {
            return subs.every((s) => axisAligned(s.points[0], s.points[1])) ? 'plus' : 'cross';
        }
        const s = subs[0];
        if (s.curved) {
            return 'circle';
        }
        const n = s.points.length;
        if (n === 3) {
            return 'triangle';
        }
        if (n === 4) {
            return isRect(s) ? 'square' : 'diamond';
        }
        return `polygon${n}`;
    }

    const styleKey = (p) => (p.fill ? 'f' + p.fill : '') + (p.stroke ? `s${p.stroke.color}/${p.stroke.width}/${p.stroke.dash.join(',')}` : '');

    function nearWhite(hex) {
        if (!/^#[0-9a-f]{6}$/.test(hex || '')) {
            return false;
        }
        const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
        return v.every((c) => c >= 240);
    }

    // positions to 0.001 px (pdf.js gives paths as 32-bit floats)
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const r2 = (v) => Math.round(v * 100) / 100;

    // vertices of a polyline left after Ramer-Douglas-Peucker at `tol` px
    function simplify(points, tol) {
        if (!(tol > 0) || points.length < 3) {
            return points;
        }
        const keep = new Uint8Array(points.length);
        keep[0] = keep[points.length - 1] = 1;
        const stack = [
            [0, points.length - 1]
        ];
        while (stack.length) {
            const [a, b] = stack.pop();
            const [ax, ay] = points[a],
                [bx, by] = points[b];
            const len = Math.hypot(bx - ax, by - ay) || 1e-9;
            let worst = -1,
                at = -1;
            for (let i = a + 1; i < b; i++) {
                const d = Math.abs((bx - ax) * (ay - points[i][1]) - (ax - points[i][0]) * (by - ay)) / len;
                if (d > worst) {
                    worst = d;
                    at = i;
                }
            }
            if (worst > tol) {
                keep[at] = 1;
                stack.push([a, at], [at, b]);
            }
        }
        return points.filter((p, i) => keep[i]);
    }

    // polylines of one style: pieces drawn end to end joined into one
    function chain(pieces) {
        const out = [];
        for (const piece of pieces) {
            const prev = out[out.length - 1];
            if (prev && !prev.closed && !piece.closed) {
                const a = prev.points[prev.points.length - 1],
                    b = piece.points[0];
                if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) {
                    prev.points = prev.points.concat(piece.points.slice(1));
                    continue;
                }
            }
            out.push({
                points: piece.points.slice(),
                closed: piece.closed
            });
        }
        return out;
    }

    // rules: axes, frames, ticks and grid lines (a straight horizontal or
    // vertical segment, an L or a rectangle)
    function isRule(line) {
        const p = line.points;
        if (p.length > 5) {
            return false;
        }
        for (let i = 1; i < p.length; i++) {
            if (!axisAligned(p[i - 1], p[i])) {
                return false;
            }
        }
        return !line.closed || p.length === 4;
    }

    function inside(b, x, y, pad = 0) {
        return x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;
    }

    // a path without what its clip hides: vertices of open subpaths outside
    // the clip box, closed subpaths with their middle outside
    function clipped(p) {
        const c = p.clip;
        if (c == null) {
            return p;
        }
        if (c[2] < c[0] || c[3] < c[1]) {
            return null;
        }
        const subs = [];
        for (const s of p.subpaths) {
            if (s.closed || s.curved) {
                const b = bboxOf(s.flat);
                if (inside(c, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, 0.5)) {
                    subs.push(s);
                }
            } else {
                const points = s.points.filter((q) => inside(c, q[0], q[1], 0.5));
                if (points.length === s.points.length) {
                    subs.push(s);
                } else if (points.length) {
                    subs.push(Object.assign({}, s, {
                        points: points,
                        flat: s.flat.filter((q) => inside(c, q[0], q[1], 0.5))
                    }));
                }
            }
        }
        return subs.length ? Object.assign({}, p, {
            subpaths: subs
        }) : null;
    }

    // Series and rules of a page. opts.frames: plot frames [x0, y0, x1, y1]
    // (wpd.plotFrame on the rendered page); opts.box: only what lies in it.
    function analyze(pathList, textList, opts = {}) {
        const box = opts.box || null;
        const frames = opts.frames || [];
        const scale = opts.scale || 1;
        const inBox = (pts) => {
            if (!box) {
                return true;
            }
            const b = bboxOf(pts);
            return inside(box, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
        };
        const textIn = box ? textList.filter((t) => inside(box, (t.box[0] + t.box[2]) / 2, (t.box[1] + t.box[3]) / 2)) : textList;
        const markerMax = 15 * scale;
        // the frame holding (nearly) all of some points, else -1
        const frameOf = (points) => {
            let best = -1,
                count = 0;
            frames.forEach((f, k) => {
                const n = points.filter((q) => inside(f, q[0], q[1], 2)).length;
                if (n > count) {
                    best = k;
                    count = n;
                }
            });
            return best >= 0 && count >= 0.9 * points.length ? best : -1;
        };
        // a closed outline around text (a legend's or a note's box)
        const aroundText = (points) => {
            const b = bboxOf(points);
            return textIn.some((t) => inside(b, t.box[0], t.box[1]) && inside(b, t.box[2], t.box[3]));
        };

        // 1. markers: small closed (or curved, or several stroke) paths
        const markerCands = [];
        const rects = [];
        const fills = [];
        const strokes = [];
        for (const p0 of pathList) {
            const p = clipped(p0);
            if (p == null) {
                continue;
            }
            const flat = [].concat(...p.subpaths.map((s) => s.flat));
            if (!inBox(flat)) {
                continue;
            }
            const bb = bboxOf(flat);
            const w = bb[2] - bb[0],
                h = bb[3] - bb[1];
            const subs = p.subpaths;
            const one = subs.length === 1 ? subs[0] : null;
            const small = Math.max(w, h) <= markerMax && Math.min(w, h) > 0.3 * scale;
            const markerLike = small && (subs.every((s) => s.closed || s.curved) ||
                (subs.length > 1 && subs.every((s) => s.points.length === 2)));
            if (markerLike && !(one && isRect(one) && Math.abs(w - h) > 0.1)) {
                markerCands.push({
                    path: p,
                    bbox: bb,
                    center: [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2],
                    shape: shapeOf(subs),
                    size: [w, h]
                });
                continue;
            }
            // markers drawn as the subpaths of one path
            if (subs.length > 2 && subs.every((s) => {
                    const b = bboxOf(s.flat);
                    return (s.closed || s.curved) && Math.max(b[2] - b[0], b[3] - b[1]) <= markerMax;
                }) && !subs.every(isRect)) {
                for (const s of subs) {
                    const b = bboxOf(s.flat);
                    markerCands.push({
                        path: p,
                        bbox: b,
                        center: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2],
                        shape: shapeOf([s]),
                        size: [b[2] - b[0], b[3] - b[1]]
                    });
                }
                continue;
            }
            for (const s of subs) {
                if (p.fill && isRect(s)) {
                    const b = bboxOf(s.points);
                    rects.push({
                        path: p,
                        rect: b
                    });
                } else if (p.fill && (s.closed || !p.stroke) && s.points.length >= 3) {
                    fills.push({
                        path: p,
                        points: s.points
                    });
                }
                const outline = p.fill && (isRect(s) && !nearWhite(p.fill) || s.closed && p.stroke && p.stroke.color === p.fill);
                if (p.stroke && !outline && !(s.closed && aroundText(s.points))) {
                    strokes.push({
                        path: p,
                        points: s.points,
                        closed: s.closed
                    });
                }
            }
        }

        // square markers of a size that occurs once or twice are rects
        const groups = new Map();
        // one group per style (and frame: the panels of a figure share styles)
        const addTo = (key, points, path, make) => {
            const frame = frameOf(points);
            if (!groups.has(key + '@' + frame)) {
                groups.set(key + '@' + frame, Object.assign(make(), {
                    frame: frame,
                    order: path.order,
                    base: key
                }));
            }
            return groups.get(key + '@' + frame);
        };
        const squareCount = new Map();
        markerCands.filter((c) => c.shape === 'square').forEach((c) => {
            const k = styleKey(c.path) + c.size.map((v) => v.toFixed(1)).join('x');
            squareCount.set(k, (squareCount.get(k) || 0) + 1);
        });
        for (const c of markerCands) {
            if (c.shape === 'square' && squareCount.get(styleKey(c.path) + c.size.map((v) => v.toFixed(1)).join('x')) < 3 && c.path.fill) {
                rects.push({
                    path: c.path,
                    rect: c.bbox
                });
                continue;
            }
            const g = addTo('m' + styleKey(c.path) + c.shape, [c.center], c.path, () => ({
                kind: 'markers',
                shape: c.shape,
                fill: c.path.fill,
                stroke: c.path.stroke,
                items: []
            }));
            g.items.push(c);
        }

        // 2. lines by stroke style
        for (const s of strokes) {
            const g = addTo('l' + styleKey({
                stroke: s.path.stroke
            }), s.points, s.path, () => ({
                kind: 'line',
                stroke: s.path.stroke,
                pieces: []
            }));
            g.pieces.push(s);
        }
        // 3. filled rectangles by fill color; backgrounds left out
        const frameArea = frames.length ? Math.max(...frames.map((f) => (f[2] - f[0]) * (f[3] - f[1]))) : Infinity;
        for (const r of rects) {
            const b = r.rect;
            const area = (b[2] - b[0]) * (b[3] - b[1]);
            if (nearWhite(r.path.fill) || area >= 0.5 * frameArea) {
                continue;
            }
            addTo('r' + r.path.fill, [
                [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]
            ], r.path, () => ({
                kind: 'bars',
                fill: r.path.fill,
                rects: []
            })).rects.push(b);
        }
        // 4. other filled shapes (areas)
        for (const f of fills) {
            if (nearWhite(f.path.fill)) {
                continue;
            }
            addTo('a' + f.path.fill, f.points, f.path, () => ({
                kind: 'area',
                fill: f.path.fill,
                polygons: []
            })).polygons.push(f.points);
        }

        // legend handles: a short piece or a marker with a text run just
        // right of it, inside a frame; they name the series
        const legendText = (b) => {
            const cy = (b[1] + b[3]) / 2;
            const hit = textIn.find((t) => {
                const h = t.box[3] - t.box[1];
                return t.box[0] >= b[2] - 0.5 && t.box[0] <= b[2] + 3 * h && cy >= t.box[1] - 0.3 * h && cy <= t.box[3] + 0.3 * h;
            });
            return hit || null;
        };
        // of a group's items, those that are legend handles (at most two:
        // points labeled one by one are data), with the label; only a group
        // outside the frames may be handles only
        const handles = (g, items, boxOf, may = () => true) => {
            const hits = [];
            items.forEach((it, k) => {
                const t = may(it) ? legendText(boxOf(it)) : null;
                if (t) {
                    hits.push([k, t.str]);
                }
            });
            const ok = hits.length > 0 && hits.length <= 2 && (hits.length < items.length || g.frame < 0);
            return ok ? {
                drop: new Set(hits.map((h) => h[0])),
                label: hits[0][1]
            } : {
                drop: new Set(),
                label: null
            };
        };
        // labels of groups that are legend handles only, by style
        const legendOnly = new Map();

        const series = [];
        const rules = [];
        for (const g of groups.values()) {
            let points = [],
                pieces = null,
                label = null;
            if (g.kind === 'markers') {
                const h = handles(g, g.items, (c) => c.bbox);
                label = h.label;
                const kept = g.items.filter((c, k) => !h.drop.has(k));
                if (kept.length === 0) {
                    legendOnly.set(g.base, label);
                    continue;
                }
                g.items = kept;
                points = kept.map((c) => c.center);
                const ws = kept.map((c) => c.size[0]),
                    hs = kept.map((c) => c.size[1]);
                g.size = [Math.min(...ws), Math.max(...ws), Math.min(...hs), Math.max(...hs)];
            } else if (g.kind === 'line') {
                const lines = chain(g.pieces);
                const ruleLines = lines.filter(isRule);
                const data = lines.filter((l) => !isRule(l));
                if (data.length === 0) {
                    rules.push(...ruleLines.map((l) => ({
                        points: l.points,
                        closed: l.closed,
                        stroke: g.stroke
                    })));
                    continue;
                }
                // a short straight piece with text right of it: a legend handle
                pieces = [];
                const h = handles(g, lines, (l) => bboxOf(l.points), (l) => {
                    // a short horizontal line (a step plot's handle has steps on it)
                    const b = bboxOf(l.points);
                    return b[3] - b[1] < 1 && b[2] - b[0] <= 40 * scale;
                });
                label = h.label;
                lines.forEach((l, k) => {
                    if (h.drop.has(k)) {
                        return;
                    }
                    if (!isRule(l) || l.points.length > 2) {
                        pieces.push(l.points);
                    } else {
                        rules.push({
                            points: l.points,
                            closed: l.closed,
                            stroke: g.stroke
                        });
                    }
                });
                if (pieces.length === 0) {
                    legendOnly.set(g.base, label);
                    continue;
                }
                points = [].concat(...pieces);
            } else if (g.kind === 'bars') {
                // swatches: small squares
                const h = handles(g, g.rects, (b) => b, (b) => Math.abs((b[2] - b[0]) - (b[3] - b[1])) < 0.5 * Math.max(b[2] - b[0], b[3] - b[1]));
                label = h.label;
                const kept = g.rects.filter((b, k) => !h.drop.has(k));
                if (kept.length === 0) {
                    legendOnly.set(g.base, label);
                    continue;
                }
                const bars = barPoints(kept);
                if (g.frame >= 0) {
                    bars.labels = categoriesOf(bars.rects, frames[g.frame], textIn, bars.horizontal);
                }
                g.labels = bars.labels || null;
                g.rects = bars.rects;
                g.baseline = bars.baseline;
                g.horizontal = bars.horizontal;
                points = bars.points;
            } else {
                // area: the vertices off the polygon's lowest row, once each, by x
                for (const poly of g.polygons) {
                    const yMax = Math.max(...poly.map((q) => q[1]));
                    for (const q of poly) {
                        const prev = points[points.length - 1];
                        if (q[1] < yMax - 0.01 && !(prev && Math.hypot(prev[0] - q[0], prev[1] - q[1]) < 0.01)) {
                            points.push(q);
                        }
                    }
                }
                if (points.length === 0) {
                    continue;
                }
                points.sort((p, q) => p[0] - q[0]);
            }
            series.push(Object.assign(g, {
                points: points.map((q) => [r3(q[0]), r3(q[1])]),
                pieces: pieces ? pieces.map((pc) => pc.map((q) => [r3(q[0]), r3(q[1])])) : null,
                bbox: bboxOf(points).map(r2),
                label: label
            }));
            delete g.items;
            delete g.polygons;
        }
        // a legend outside the frames names the series of its style
        for (const [base, label] of legendOnly) {
            const same = series.filter((q) => q.base === base && q.label == null);
            if (same.length === 1) {
                same[0].label = label;
            }
        }
        // series in a frame first, then in drawing order
        series.sort((a, b) => ((a.frame < 0) - (b.frame < 0)) || (a.order - b.order));
        series.forEach((s, k) => {
            s.index = k + 1;
            delete s.order;
            delete s.base;
        });
        return {
            series: series,
            rules: rules,
            texts: textIn,
            axes: frames.map((f) => calibrate(f, rules, textIn, scale))
        };
    }

    // bars: the rectangles' common edge is the baseline; each bar's point is
    // the middle of its other edge
    function barPoints(rects) {
        const mode = (vals) => {
            let best = null,
                n = 0;
            for (const v of vals) {
                const c = vals.filter((u) => Math.abs(u - v) <= 0.5).length;
                if (c > n) {
                    best = v;
                    n = c;
                }
            }
            return {
                value: best,
                count: n
            };
        };
        const ys = mode([].concat(...rects.map((b) => [b[1], b[3]])));
        const xs = mode([].concat(...rects.map((b) => [b[0], b[2]])));
        const horizontal = xs.count > ys.count;
        const base = horizontal ? xs : ys;
        rects = rects.slice().sort((p, q) => horizontal ? p[1] - q[1] : p[0] - q[0]);
        const points = rects.map((b) => {
            if (horizontal) {
                const end = Math.abs(b[0] - base.value) <= 0.5 ? b[2] : b[0];
                return [end, (b[1] + b[3]) / 2];
            }
            const end = Math.abs(b[3] - base.value) <= 0.5 ? b[1] : b[3];
            return [(b[0] + b[2]) / 2, end];
        });
        return {
            rects: rects,
            points: points,
            horizontal: horizontal,
            baseline: base.count >= 2 || rects.length === 1 ? r3(base.value) : null
        };
    }

    // category names of bars: the text under each vertical bar (left of each
    // horizontal one) outside the frame; null unless every bar has one
    function categoriesOf(rects, f, textList, horizontal) {
        // tick labels: next to the axis (within 1.5 text heights)
        const names = rects.map((b) => {
            const hits = textList.filter((t) => {
                const h = t.box[3] - t.box[1];
                const cx = (t.box[0] + t.box[2]) / 2,
                    cy = (t.box[1] + t.box[3]) / 2;
                return horizontal ? t.box[2] <= f[0] + 0.5 * h && t.box[2] >= f[0] - 1.5 * h && cy >= b[1] && cy <= b[3] :
                    t.box[1] >= f[3] - 0.5 * h && t.box[1] <= f[3] + 1.5 * h && cx >= b[0] && cx <= b[2];
            });
            return hits.length ? hits.map((t) => t.str).join(' ') : null;
        });
        return names.every((n) => n != null) ? names : null;
    }

    // Ticks on a frame's bottom and left sides (short rules touching them;
    // else grid lines across the frame) matched to the numeric labels below
    // and left of them: an XY axes spec fragment.
    function calibrate(f, rules, textList, scale) {
        const W = f[2] - f[0],
            H = f[3] - f[1];
        const tol = 1.5 * scale;
        const xTicks = [],
            yTicks = [],
            xGrid = [],
            yGrid = [];
        for (const r of rules) {
            if (r.points.length !== 2) {
                continue;
            }
            const [a, b] = r.points;
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (near(a[0], b[0], 0.05)) {
                const x = a[0],
                    y0 = Math.min(a[1], b[1]),
                    y1 = Math.max(a[1], b[1]);
                if (x < f[0] - tol || x > f[2] + tol) {
                    continue;
                }
                if (len <= 0.1 * H && (near(y0, f[3], tol) || near(y1, f[3], tol))) {
                    xTicks.push({
                        at: x,
                        len: len
                    });
                } else if (len >= 0.9 * H && y0 <= f[1] + tol && y1 >= f[3] - tol) {
                    xGrid.push({
                        at: x,
                        len: len
                    });
                }
            } else if (near(a[1], b[1], 0.05)) {
                const y = a[1],
                    x0 = Math.min(a[0], b[0]),
                    x1 = Math.max(a[0], b[0]);
                if (y < f[1] - tol || y > f[3] + tol) {
                    continue;
                }
                if (len <= 0.1 * W && (near(x0, f[0], tol) || near(x1, f[0], tol))) {
                    yTicks.push({
                        at: y,
                        len: len
                    });
                } else if (len >= 0.9 * W && x0 <= f[0] + tol && x1 >= f[2] - tol) {
                    yGrid.push({
                        at: y,
                        len: len
                    });
                }
            }
        }
        const dedupe = (list) => {
            const out = [];
            list.sort((p, q) => p.at - q.at).forEach((t) => {
                const prev = out[out.length - 1];
                if (prev && Math.abs(prev.at - t.at) < 0.5) {
                    prev.len = Math.max(prev.len, t.len);
                } else {
                    out.push(Object.assign({}, t));
                }
            });
            return out;
        };
        const xt = dedupe(xTicks.length ? xTicks : xGrid),
            yt = dedupe(yTicks.length ? yTicks : yGrid);
        const nums = textList.filter((t) => t.value != null);
        // x labels: below the frame, centered on a tick
        const xPairs = [],
            yPairs = [];
        for (const t of nums) {
            const h = t.box[3] - t.box[1];
            const cx = (t.box[0] + t.box[2]) / 2,
                cy = (t.box[1] + t.box[3]) / 2;
            if (t.box[1] >= f[3] - 0.5 * h && t.box[1] <= f[3] + 6 * h && cx >= f[0] - 3 * h && cx <= f[2] + 3 * h) {
                xPairs.push({
                    text: t,
                    pos: cx,
                    tol: Math.max(0.6 * (t.box[2] - t.box[0]), 0.5 * h)
                });
            } else if (t.box[2] <= f[0] + 0.5 * h && t.box[2] >= f[0] - 12 * h && cy >= f[1] - 2 * h && cy <= f[3] + 2 * h) {
                yPairs.push({
                    text: t,
                    pos: cy,
                    tol: 0.7 * h
                });
            }
        }
        const match = (pairs, ticks) => {
            const out = [];
            for (const p of pairs) {
                let best = null;
                for (const t of ticks) {
                    const d = Math.abs(t.at - p.pos);
                    if (d <= p.tol && (best == null || d < best.d)) {
                        best = {
                            t: t,
                            d: d
                        };
                    }
                }
                if (best && !out.some((o) => o.at === best.t.at)) {
                    out.push({
                        at: best.t.at,
                        value: p.text.value,
                        label: p.text.str,
                        fromTick: true
                    });
                } else if (!best && ticks.length === 0) {
                    out.push({
                        at: p.pos,
                        value: p.text.value,
                        label: p.text.str,
                        fromTick: false
                    });
                }
            }
            return out.sort((a, b) => a.at - b.at);
        };
        const xs = match(xPairs, xt),
            ys = match(yPairs, yt);
        const result = {
            frame: f.map(r2),
            xTicks: xt.length,
            yTicks: yt.length,
            tickSource: {
                x: xTicks.length ? 'ticks' : xGrid.length ? 'grid' : 'labels',
                y: yTicks.length ? 'ticks' : yGrid.length ? 'grid' : 'labels'
            },
            x: xs.map((p) => [r3(p.at), p.value]),
            y: ys.map((p) => [r3(p.at), p.value])
        };
        const fx = fit(xs, xt),
            fy = fit(ys, yt);
        if (fx && fy) {
            const xAt = (p) => [r3(p.at), r3(f[3]), p.value];
            const yAt = (p) => [r3(f[0]), r3(p.at), p.value];
            // y from the bottom up
            const yUp = ys.slice().reverse();
            const checks = [];
            xs.slice(1, -1).forEach((p) => checks.push({
                px: [r3(p.at), r3(f[3])],
                x: p.value
            }));
            yUp.slice(1, -1).forEach((p) => checks.push({
                px: [r3(f[0]), r3(p.at)],
                y: p.value
            }));
            result.residual = {
                x: fx.residual,
                y: fy.residual
            };
            result.spec = {
                type: 'xy',
                xLog: fx.log,
                yLog: fy.log,
                calibration: {
                    x1: xAt(xs[0]),
                    x2: xAt(xs[xs.length - 1]),
                    y1: yAt(yUp[0]),
                    y2: yAt(yUp[yUp.length - 1])
                },
                checks: checks
            };
        } else if (fx || fy) {
            // one numeric axis (categories on the other): bar axes on it
            const pts = fy ? ys.slice().reverse() : xs;
            const at = (p) => fy ? [r3(f[0]), r3(p.at)] : [r3(p.at), r3(f[3])];
            const one = fy || fx;
            result.residual = fy ? {
                y: one.residual
            } : {
                x: one.residual
            };
            result.spec = {
                type: 'bar',
                log: one.log,
                calibration: {
                    p1: at(pts[0]).concat([pts[0].value]),
                    p2: at(pts[pts.length - 1]).concat([pts[pts.length - 1].value])
                },
                checks: pts.slice(1, -1).map((p) => ({
                    px: at(p),
                    value: p.value
                }))
            };
        }
        return result;
    }

    // linear or log (by the smaller residual; log needs positive values and
    // three labels), the largest distance of a label from the fit in px
    function fit(pairs, ticks) {
        if (pairs.length < 2 || new Set(pairs.map((p) => p.value)).size < 2) {
            return null;
        }
        const one = (log) => {
            const u = pairs.map((p) => p.at),
                v = pairs.map((p) => log ? Math.log10(p.value) : p.value);
            const n = u.length,
                mu = u.reduce((s, q) => s + q, 0) / n,
                mv = v.reduce((s, q) => s + q, 0) / n;
            let suv = 0,
                svv = 0;
            for (let k = 0; k < n; k++) {
                suv += (u[k] - mu) * (v[k] - mv);
                svv += (v[k] - mv) * (v[k] - mv);
            }
            const slope = suv / svv;
            return Math.max(...u.map((q, k) => Math.abs(q - (mu + (v[k] - mv) * slope))));
        };
        const lin = one(false);
        const positive = pairs.every((p) => p.value > 0);
        const lg = positive && pairs.length >= 3 ? one(true) : Infinity;
        // two labels: log when written as powers of ten, or when the minor
        // ticks of a decade sit at log10(2..9)
        let log = lg < lin;
        if (pairs.length === 2 && positive) {
            const [a, b] = pairs[0].value < pairs[1].value ? pairs : [pairs[1], pairs[0]];
            const inner = ticks.map((t) => (t.at - a.at) / (b.at - a.at)).filter((q) => q > 0.01 && q < 0.99);
            const minor = [2, 3, 4, 5, 6, 7, 8, 9].filter((k) => inner.some((q) => Math.abs(q - Math.log10(k)) < 0.01)).length;
            log = pairs.every((p) => /^10\^/.test(p.label)) || Math.abs(b.value / a.value - 10) < 1e-9 && minor >= 6;
        }
        return {
            log: log,
            residual: r2(!log ? lin : pairs.length >= 3 ? lg : 0)
        };
    }

    return {
        paths: paths,
        texts: texts,
        analyze: analyze,
        simplify: simplify,
        numberOf: numberOf
    };
})();
