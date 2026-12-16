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

// Annotations drawn on an image: labels, arrows, shapes (ROIs), numbered
// callouts, panel letters and scale bars. Plain JSON objects in image pixel
// coordinates, so they are saved with the project and move with geometric
// image edits. Nothing here touches the DOM.
//
// Common fields: {id, type, color, width, fill (null or color), dash}
//   line     {p: [[x, y], [x, y]], head: 'none' | 'end' | 'both'}
//   rect     {p: four corners}        (stays a quadrilateral through edits)
//   ellipse  {c: [x, y], a: [dx, dy], b: [dx, dy]}   (center, semi-axes)
//   path     {n: nodes, closed}  (pen and freehand): a node is {p: [x, y],
//            i: [x, y] (incoming control point, optional), o: [x, y]
//            (outgoing, optional), s: true for a smooth node}; segments
//            are cubic Béziers
//   polygon  {p: [[x, y], ...]}
//   text     {at: [x, y] (top-left), text, size, bold, bg, target}
//            `target` [x, y] draws a leader arrow to that point
//   callout  {at: [x, y] (center), text, size}
//   scalebar {at: [x, y] (left end), length, unit, axes, size, labelPos}
//            the bar is `length` units long using the map axes `axes`
//   image    {p: corners top-left, top-right, bottom-right, bottom-left
//            of the picture, ref (key of its data URL in the project's
//            assets, so undo steps don't copy it), name}
//   bracket  {p: [[x, y], [x, y]] (the ends), drop (tick length, away
//            from the label), text ('*', 'ns', a p-value...), size}
//            significance bracket; the label is on the left of p0 -> p1
//            (above a left-to-right bracket)
//   inset    {s: source corners, p: corners of the magnified copy}
//            zoom callout: the image in the source box, shown in the
//            destination box, joined by two connector lines
//   colorbar {p: corners of the bar, cmap, min, max, ticks (count), text
//            (title), size} vertical when taller than wide (min at the
//            bottom), else horizontal (min on the left)
// A text object with `data: {ds (dataset name), i (point index), show
// ('xy' | 'x' | 'y'), digits}` is a data label: its text and leader target
// follow the data point (see dataLabelText).
// Optional on any object: hidden (not drawn or exported), locked (not
// picked on the image; still editable from the objects list).
wpd.annotationModel = (function() {

    const TYPES = ['line', 'rect', 'ellipse', 'polygon', 'text', 'callout', 'scalebar', 'image', 'path', 'bracket',
        'inset', 'colorbar'
    ];

    function defaultStyle() {
        return {
            color: '#e00000',
            width: 2,
            fill: null,
            dash: false,
            size: 20,
            head: 'end'
        };
    }

    function create(type, geometry, style) {
        const s = Object.assign(defaultStyle(), style || {});
        const obj = {
            type: type,
            color: s.color,
            width: s.width,
            fill: s.fill,
            dash: s.dash
        };
        if (type === 'line') {
            obj.head = s.head;
        }
        if (type === 'bracket') {
            obj.drop = s.size * 0.5;
        }
        if (type === 'text' || type === 'callout' || type === 'scalebar' || type === 'bracket' || type === 'colorbar') {
            obj.size = s.size;
        }
        return Object.assign(obj, geometry);
    }

    // ------------------------------------------------------------ geometry

    function textBox(obj) {
        // estimate used when no measured box is available
        const lines = String(obj.text || '').split('\n');
        const longest = lines.reduce((m, l) => Math.max(m, l.length), 1);
        const pad = obj.bg ? obj.size * 0.25 : 0;
        return {
            x: obj.at[0] - pad,
            y: obj.at[1] - pad,
            width: longest * obj.size * 0.6 + 2 * pad,
            height: lines.length * obj.size * 1.2 + 2 * pad
        };
    }

    // Pixel length of a scale bar, or null when its axes are missing.
    function scaleBarPixels(obj, axesList) {
        const axes = (axesList || []).find(a => a.name === obj.axes);
        if (axes == null || axes.calibration == null || axes.calibration.getCount() < 2) {
            return null;
        }
        const p1 = axes.calibration.getPoint(0),
            p2 = axes.calibration.getPoint(1);
        const units = axes.getScaleLength();
        const px = Math.hypot(p2.px - p1.px, p2.py - p1.py);
        if (!(units > 0) || !(px > 0)) {
            return null;
        }
        return obj.length * px / units;
    }

    // ------------------------------------------------------------ paths

    // Segments of a path as [p0, c0, c1, p1] cubic Béziers (a missing
    // control point sits on its node, which makes a straight side).
    function pathSegments(obj) {
        const n = obj.n || [];
        const segs = [];
        const count = obj.closed ? n.length : n.length - 1;
        for (let k = 0; k < count; k++) {
            const a = n[k],
                b = n[(k + 1) % n.length];
            segs.push([a.p, a.o || a.p, b.i || b.p, b.p]);
        }
        return segs;
    }

    function bezierPoint(s, t) {
        const u = 1 - t;
        const w0 = u * u * u,
            w1 = 3 * u * u * t,
            w2 = 3 * u * t * t,
            w3 = t * t * t;
        return [w0 * s[0][0] + w1 * s[1][0] + w2 * s[2][0] + w3 * s[3][0],
            w0 * s[0][1] + w1 * s[1][1] + w2 * s[2][1] + w3 * s[3][1]
        ];
    }

    // The path as a polyline (`steps` per curved segment).
    function samplePath(obj, steps) {
        const segs = pathSegments(obj);
        const n = obj.n || [];
        if (segs.length === 0) {
            return n.length ? [n[0].p.slice()] : [];
        }
        const out = [segs[0][0].slice()];
        for (const s of segs) {
            const straight = s[1] === s[0] && s[2] === s[3];
            const k = straight ? 1 : (steps || 16);
            for (let j = 1; j <= k; j++) {
                out.push(bezierPoint(s, j / k));
            }
        }
        if (obj.closed) {
            out.pop(); // back at the start
        }
        return out;
    }

    // SVG path data.
    function pathData(obj, fmt) {
        const f = fmt || ((v) => String(Math.round(v * 100) / 100));
        const n = obj.n || [];
        if (n.length === 0) {
            return '';
        }
        const pt = (p) => f(p[0]) + ' ' + f(p[1]);
        let d = 'M' + pt(n[0].p);
        const segs = pathSegments(obj);
        segs.forEach((s, k) => {
            const straight = s[1] === s[0] && s[2] === s[3];
            if (straight && obj.closed && k === segs.length - 1) {
                return; // Z draws the closing side
            }
            d += straight ? ' L' + pt(s[3]) : ' C' + pt(s[1]) + ' ' + pt(s[2]) + ' ' + pt(s[3]);
        });
        return obj.closed ? d + ' Z' : d;
    }

    // Ramer-Douglas-Peucker: keep the points needed to stay within `tol`.
    function simplify(pts, tol) {
        if (pts.length < 3) {
            return pts.slice();
        }
        const keep = new Uint8Array(pts.length);
        keep[0] = keep[pts.length - 1] = 1;
        const stack = [
            [0, pts.length - 1]
        ];
        while (stack.length) {
            const [a, b] = stack.pop();
            let far = -1,
                farD = tol;
            for (let k = a + 1; k < b; k++) {
                const d = distToSegment(pts[k][0], pts[k][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]);
                if (d > farD) {
                    farD = d;
                    far = k;
                }
            }
            if (far >= 0) {
                keep[far] = 1;
                stack.push([a, far], [far, b]);
            }
        }
        return pts.filter((p, k) => keep[k]);
    }

    // A smooth path through the points (Catmull-Rom tangents), for
    // freehand strokes; ends are corners.
    function smoothPath(pts, closed) {
        const m = pts.length;
        const at = (k) => pts[closed ? (k + m) % m : Math.max(0, Math.min(m - 1, k))];
        return pts.map((p, k) => {
            const node = {
                p: p.slice()
            };
            if (m < 3 || (!closed && (k === 0 || k === m - 1))) {
                if (!closed && m >= 2 && k === 0) {
                    node.o = [p[0] + (at(1)[0] - p[0]) / 3, p[1] + (at(1)[1] - p[1]) / 3];
                }
                if (!closed && m >= 2 && k === m - 1) {
                    node.i = [p[0] + (at(m - 2)[0] - p[0]) / 3, p[1] + (at(m - 2)[1] - p[1]) / 3];
                }
                return node;
            }
            const tx = (at(k + 1)[0] - at(k - 1)[0]) / 6,
                ty = (at(k + 1)[1] - at(k - 1)[1]) / 6;
            node.i = [p[0] - tx, p[1] - ty];
            node.o = [p[0] + tx, p[1] + ty];
            node.s = true;
            return node;
        });
    }

    function points(obj, opts) {
        switch (obj.type) {
            case 'path':
                return samplePath(obj, 12);
            case 'line':
            case 'rect':
            case 'polygon':
            case 'image':
                return obj.p;
            case 'ellipse': {
                // sample the outline
                const out = [];
                for (let k = 0; k < 32; k++) {
                    const t = k / 32 * 2 * Math.PI;
                    out.push([obj.c[0] + obj.a[0] * Math.cos(t) + obj.b[0] * Math.sin(t),
                        obj.c[1] + obj.a[1] * Math.cos(t) + obj.b[1] * Math.sin(t)
                    ]);
                }
                return out;
            }
            case 'text': {
                const box = (opts && opts.textBox && opts.textBox(obj)) || textBox(obj);
                const pts = [
                    [box.x, box.y],
                    [box.x + box.width, box.y + box.height]
                ];
                if (obj.target) {
                    pts.push(obj.target);
                }
                return pts;
            }
            case 'callout':
                return [
                    [obj.at[0] - obj.size / 2, obj.at[1] - obj.size / 2],
                    [obj.at[0] + obj.size / 2, obj.at[1] + obj.size / 2]
                ];
            case 'scalebar': {
                const len = scaleBarPixels(obj, opts && opts.axes) || obj.size * 4;
                const h = obj.size * 1.4;
                const top = obj.labelPos === 'below' ? obj.at[1] - obj.size * 0.3 : obj.at[1] - h;
                return [
                    [obj.at[0], top],
                    [obj.at[0] + len, top + h + obj.size * 0.3]
                ];
            }
            case 'bracket': {
                const g = bracketGeometry(obj);
                const b = g.textBox;
                return g.line.concat([
                    [b.x, b.y],
                    [b.x + b.width, b.y + b.height]
                ]);
            }
            case 'inset':
                return obj.p;
            case 'colorbar': {
                const L = colorbarLayout(obj);
                const pts = obj.p.slice();
                for (const b of L.boxes) {
                    pts.push([b.x, b.y], [b.x + b.width, b.y + b.height]);
                }
                return pts;
            }
        }
        return [];
    }

    // ------------------------------------------------------------ smart objects

    // Bracket: the line (tick, p0, p1, tick), the label's center and box.
    function bracketGeometry(obj) {
        const [p0, p1] = obj.p;
        const dx = p1[0] - p0[0],
            dy = p1[1] - p0[1];
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len,
            uy = dy / len;
        // normal on the label's side (up for a left-to-right bracket)
        const nx = uy,
            ny = -ux;
        const drop = obj.drop != null ? obj.drop : obj.size * 0.5;
        const line = [
            [p0[0] - nx * drop, p0[1] - ny * drop], p0, p1, [p1[0] - nx * drop, p1[1] - ny * drop]
        ];
        const text = String(obj.text == null ? '' : obj.text);
        const w = Math.max(1, text.length) * obj.size * 0.6,
            h = obj.size * 1.1;
        const gap = obj.size * 0.15 + obj.width / 2;
        const off = gap + Math.abs(nx) * w / 2 + Math.abs(ny) * h / 2;
        const c = [(p0[0] + p1[0]) / 2 + nx * off, (p0[1] + p1[1]) / 2 + ny * off];
        return {
            line: line,
            normal: [nx, ny],
            center: c,
            textBox: {
                x: c[0] - w / 2,
                y: c[1] - h / 2,
                width: w,
                height: h
            }
        };
    }

    // The lines joining an inset's source box to its copy: the edges of the
    // convex hull of both boxes that go from one box to the other (none
    // when one box holds the other).
    function insetLinks(obj) {
        const pts = obj.s.map(p => ({
            p: p,
            src: true
        })).concat(obj.p.map(p => ({
            p: p,
            src: false
        })));
        pts.sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1]);
        const cross = (o, a, b) => (a.p[0] - o.p[0]) * (b.p[1] - o.p[1]) - (a.p[1] - o.p[1]) * (b.p[0] - o.p[0]);
        const half = (list) => {
            const out = [];
            for (const q of list) {
                while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 1e-9) {
                    out.pop();
                }
                out.push(q);
            }
            out.pop();
            return out;
        };
        const hull = half(pts).concat(half(pts.slice().reverse()));
        const links = [];
        for (let k = 0; k < hull.length; k++) {
            const a = hull[k],
                b = hull[(k + 1) % hull.length];
            if (a.src !== b.src) {
                links.push(a.src ? [a.p, b.p] : [b.p, a.p]);
            }
        }
        return links;
    }

    // "Nice" tick values (1, 2, 2.5 or 5 x 10^n apart) from min to max.
    function niceTicks(min, max, count) {
        const lo = Math.min(min, max),
            hi = Math.max(min, max);
        if (!(hi > lo) || !isFinite(lo) || !isFinite(hi)) {
            return isFinite(lo) ? [lo] : [];
        }
        const raw = (hi - lo) / Math.max(1, (count || 5) - 1);
        const exp = Math.floor(Math.log10(raw));
        const base = Math.pow(10, exp);
        let step = 10 * base;
        for (const m of [1, 2, 2.5, 5, 10]) {
            if (m * base >= raw * 0.999) {
                step = m * base;
                break;
            }
        }
        const out = [];
        for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) {
            out.push(parseFloat((k * step).toPrecision(12)));
        }
        return out;
    }

    function formatNumber(v) {
        return parseFloat(v.toPrecision(6)).toString();
    }

    const COLORMAPS = {
        viridis: ['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30', '#fde725'],
        magma: ['#000004', '#1c1044', '#4f127b', '#812581', '#b5367a', '#e55964', '#fb8761', '#fec287', '#fcfdbf'],
        plasma: ['#0d0887', '#46039f', '#7201a8', '#9c179e', '#bd3786', '#d8576b', '#ed7953', '#fb9f3a', '#fdca26',
            '#f0f921'
        ],
        gray: ['#000000', '#ffffff'],
        coolwarm: ['#3b4cc0', '#6f92f3', '#aac7fd', '#dddddd', '#f7b89c', '#e7745b', '#b40426'],
        jet: ['#00007f', '#0000ff', '#007fff', '#00ffff', '#7fff7f', '#ffff00', '#ff7f00', '#ff0000', '#7f0000']
    };

    // Color bar: frame vectors, tick marks and labels, title, and the boxes
    // its text takes (for bounds). Text stays upright.
    function colorbarLayout(obj) {
        const [p0, p1, , p3] = obj.p;
        const ex = [p1[0] - p0[0], p1[1] - p0[1]],
            ey = [p3[0] - p0[0], p3[1] - p0[1]];
        const lx = Math.hypot(ex[0], ex[1]) || 1,
            ly = Math.hypot(ey[0], ey[1]) || 1;
        const vertical = ly > lx;
        const at = (u, v) => [p0[0] + u * ex[0] + v * ey[0], p0[1] + u * ex[1] + v * ey[1]];
        const size = obj.size;
        const tickLen = size * 0.3,
            gap = size * 0.2;
        // outward: right of a vertical bar, below a horizontal one
        const out = vertical ? [ex[0] / lx, ex[1] / lx] : [ey[0] / ly, ey[1] / ly];
        const min = obj.min != null ? obj.min : 0,
            max = obj.max != null ? obj.max : 1;
        const ticks = [];
        const boxes = [];
        const range = max - min;
        for (const v of niceTicks(min, max, obj.ticks || 5)) {
            const t = range !== 0 ? (v - min) / range : 0;
            const a = vertical ? at(1, 1 - t) : at(t, 1);
            const b = [a[0] + out[0] * tickLen, a[1] + out[1] * tickLen];
            const label = formatNumber(v);
            const w = label.length * size * 0.55,
                h = size;
            let c;
            if (vertical) {
                c = [b[0] + out[0] * gap + w / 2, b[1] + out[1] * gap];
            } else {
                c = [b[0] + out[0] * (gap + h / 2), b[1] + out[1] * (gap + h / 2)];
            }
            const box = {
                x: c[0] - w / 2,
                y: c[1] - h / 2,
                width: w,
                height: h
            };
            boxes.push(box);
            ticks.push({
                value: v,
                a: a,
                b: b,
                label: label,
                center: c
            });
        }
        let title = null;
        if (obj.text) {
            const top = at(0.5, 0);
            const up = vertical ? [-ey[0] / ly, -ey[1] / ly] : [-ey[0] / ly, -ey[1] / ly];
            const h = size * 1.1,
                w = String(obj.text).length * size * 0.6;
            // clear of the end tick's label on a vertical bar
            const off = gap + h / 2 + (vertical ? size * 0.6 : 0);
            const c = [top[0] + up[0] * off, top[1] + up[1] * off];
            title = {
                text: String(obj.text),
                center: c
            };
            boxes.push({
                x: c[0] - w / 2,
                y: c[1] - h / 2,
                width: w,
                height: h
            });
        }
        return {
            vertical: vertical,
            ticks: ticks,
            title: title,
            boxes: boxes
        };
    }

    function colormapStops(name) {
        return COLORMAPS[name] || COLORMAPS.viridis;
    }

    // Text of a data label from the point's values (`values`, as the axes
    // give them; `dates[k]` formats value k as a date) for `show`:
    // 'xy' all values, 'x' the first, 'y' the last.
    function dataLabelText(values, show, digits, dates) {
        const fmt = (v, k) => {
            if (typeof v !== 'number' || !isFinite(v)) {
                return String(v);
            }
            if (dates && dates[k]) {
                return dates[k](v);
            }
            return parseFloat(v.toPrecision(Math.max(1, Math.min(15, digits || 3)))).toString();
        };
        if (values == null || values.length === 0) {
            return '?';
        }
        if (show === 'x' || values.length === 1) {
            return fmt(values[0], 0);
        }
        if (show === 'y') {
            return fmt(values[values.length - 1], values.length - 1);
        }
        return '(' + values.map(fmt).join(', ') + ')';
    }

    function bounds(obj, opts) {
        const pts = points(obj, opts);
        let xmin = Infinity,
            ymin = Infinity,
            xmax = -Infinity,
            ymax = -Infinity;
        for (const [x, y] of pts) {
            xmin = Math.min(xmin, x);
            ymin = Math.min(ymin, y);
            xmax = Math.max(xmax, x);
            ymax = Math.max(ymax, y);
        }
        return {
            x: xmin,
            y: ymin,
            width: xmax - xmin,
            height: ymax - ymin
        };
    }

    function distToSegment(px, py, ax, ay, bx, by) {
        const dx = bx - ax,
            dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - ax - t * dx, py - ay - t * dy);
    }

    function insidePolygon(x, y, pts) {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const [xi, yi] = pts[i], [xj, yj] = pts[j];
            if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) {
                inside = !inside;
            }
        }
        return inside;
    }

    function distToOutline(x, y, pts, closed) {
        let d = Infinity;
        const n = pts.length;
        for (let i = 0; i + 1 < n + (closed ? 1 : 0); i++) {
            const a = pts[i],
                b = pts[(i + 1) % n];
            d = Math.min(d, distToSegment(x, y, a[0], a[1], b[0], b[1]));
        }
        return d;
    }

    // Does (x, y) hit the object? `tol` in image pixels. Filled shapes are
    // hit inside; unfilled ones near their outline.
    function hitTest(obj, x, y, tol, opts) {
        switch (obj.type) {
            case 'line':
                return distToOutline(x, y, obj.p, false) <= tol + obj.width / 2;
            case 'path': {
                const pts = points(obj);
                if (obj.closed && obj.fill && insidePolygon(x, y, pts)) {
                    return true;
                }
                return pts.length === 1 ? Math.hypot(x - pts[0][0], y - pts[0][1]) <= tol + obj.width / 2 :
                    distToOutline(x, y, pts, !!obj.closed) <= tol + obj.width / 2;
            }
            case 'rect':
            case 'polygon':
            case 'ellipse':
            case 'image': {
                const pts = points(obj);
                if ((obj.fill || obj.type === 'image') && insidePolygon(x, y, pts)) {
                    return true;
                }
                return distToOutline(x, y, pts, true) <= tol + obj.width / 2;
            }
            case 'text': {
                const box = (opts && opts.textBox && opts.textBox(obj)) || textBox(obj);
                if (x >= box.x - tol && x <= box.x + box.width + tol &&
                    y >= box.y - tol && y <= box.y + box.height + tol) {
                    return true;
                }
                if (obj.target) {
                    const c = [box.x + box.width / 2, box.y + box.height / 2];
                    return distToSegment(x, y, c[0], c[1], obj.target[0], obj.target[1]) <= tol;
                }
                return false;
            }
            case 'bracket': {
                const g = bracketGeometry(obj);
                const b = g.textBox;
                return distToOutline(x, y, g.line, false) <= tol + obj.width / 2 ||
                    (x >= b.x - tol && x <= b.x + b.width + tol && y >= b.y - tol && y <= b.y + b.height + tol);
            }
            case 'inset':
                return insidePolygon(x, y, obj.p) || distToOutline(x, y, obj.p, true) <= tol + obj.width / 2 ||
                    insetSourceHit(obj, x, y, tol);
            default: {
                const b = bounds(obj, opts);
                return x >= b.x - tol && x <= b.x + b.width + tol &&
                    y >= b.y - tol && y <= b.y + b.height + tol;
            }
        }
    }

    // On (or inside) an inset's source box?
    function insetSourceHit(obj, x, y, tol) {
        return insidePolygon(x, y, obj.s) || distToOutline(x, y, obj.s, true) <= tol + obj.width / 2;
    }

    // Topmost object at (x, y), or -1. Hidden and locked objects are skipped.
    function findAt(objects, x, y, tol, opts) {
        for (let i = objects.length - 1; i >= 0; i--) {
            if (objects[i].hidden || objects[i].locked) {
                continue;
            }
            if (hitTest(objects[i], x, y, tol, opts)) {
                return i;
            }
        }
        return -1;
    }

    // ------------------------------------------------------------ editing

    function mapPoint(map, p) {
        const q = map(p[0], p[1]);
        return [q.x, q.y];
    }

    // Move an object through a point map (x, y) -> {x, y}. Sizes (line
    // width, text size) scale with the local scale of the map, and text
    // stays upright.
    function transform(obj, map) {
        const o = JSON.parse(JSON.stringify(obj));
        const anchor = o.at || o.c || (o.p && o.p[0]) || (o.n && o.n.length && o.n[0].p) || [0, 0];
        const q0 = map(anchor[0], anchor[1]),
            qx = map(anchor[0] + 1, anchor[1]),
            qy = map(anchor[0], anchor[1] + 1);
        const det = (qx.x - q0.x) * (qy.y - q0.y) - (qx.y - q0.y) * (qy.x - q0.x);
        const scale = Math.sqrt(Math.abs(det)) || 1;
        if (o.p) {
            o.p = o.p.map(p => mapPoint(map, p));
        }
        if (o.c) {
            const c = o.c;
            o.c = mapPoint(map, c);
            const ea = mapPoint(map, [c[0] + o.a[0], c[1] + o.a[1]]);
            const eb = mapPoint(map, [c[0] + o.b[0], c[1] + o.b[1]]);
            o.a = [ea[0] - o.c[0], ea[1] - o.c[1]];
            o.b = [eb[0] - o.c[0], eb[1] - o.c[1]];
        }
        if (o.at) {
            o.at = mapPoint(map, o.at);
        }
        if (o.target) {
            o.target = mapPoint(map, o.target);
        }
        if (o.n) {
            o.n = o.n.map(nd => mapNode(nd, (p) => mapPoint(map, p)));
        }
        if (o.s) {
            o.s = o.s.map(p => mapPoint(map, p));
        }
        if (o.drop != null) {
            o.drop = o.drop * scale;
        }
        o.width = o.width * scale;
        if (o.size != null) {
            o.size = o.size * scale;
        }
        return o;
    }

    function mapNode(nd, m) {
        const out = Object.assign({}, nd, {
            p: m(nd.p)
        });
        if (nd.i) {
            out.i = m(nd.i);
        }
        if (nd.o) {
            out.o = m(nd.o);
        }
        return out;
    }

    // Move an object (by hand: an inset's source box stays where it is).
    function translate(obj, dx, dy) {
        const o = transform(obj, (x, y) => ({
            x: x + dx,
            y: y + dy
        }));
        if (obj.type === 'inset') {
            o.s = JSON.parse(JSON.stringify(obj.s));
        }
        return o;
    }

    // Scale the object's geometry from box `from` to box `to` (resize handles).
    function fitTo(obj, from, to) {
        const sx = from.width > 0 ? to.width / from.width : 1,
            sy = from.height > 0 ? to.height / from.height : 1;
        const o = JSON.parse(JSON.stringify(obj));
        const m = (p) => [to.x + (p[0] - from.x) * sx, to.y + (p[1] - from.y) * sy];
        if (o.p) {
            o.p = o.p.map(m);
        }
        if (o.n) {
            o.n = o.n.map(nd => mapNode(nd, m));
        }
        if (o.c) {
            o.c = m(o.c);
            o.a = [o.a[0] * sx, o.a[1] * sy];
            o.b = [o.b[0] * sx, o.b[1] * sy];
        }
        if (o.type === 'bracket') {
            // ends move with the box; tick and text keep their size
            const g = bracketGeometry(obj);
            const horizontal = Math.abs(g.normal[1]) >= Math.abs(g.normal[0]);
            o.drop = (obj.drop != null ? obj.drop : obj.size * 0.5) * (horizontal ? sy : sx);
        }
        if (o.type === 'text' || o.type === 'callout') {
            // keep text proportions: scale size by the height change
            o.size = o.size * (sy > 0 ? sy : 1);
            o.at = m(o.at);
            if (o.type === 'callout') {
                o.at = [to.x + to.width / 2, to.y + to.height / 2];
                o.size = Math.min(to.width, to.height);
            }
        }
        return o;
    }

    // ------------------------------------------------------------ labels

    function toLetters(n, upper) {
        let s = '';
        n += 1;
        while (n > 0) {
            const r = (n - 1) % 26;
            s = String.fromCharCode((upper ? 65 : 97) + r) + s;
            n = Math.floor((n - 1) / 26);
        }
        return s;
    }

    function fromLetters(s) {
        let n = 0;
        for (const ch of s.toUpperCase()) {
            n = n * 26 + (ch.charCodeAt(0) - 64);
        }
        return n - 1;
    }

    // Next panel label after those already used: style 'A', 'a' or '1'.
    function nextPanelLabel(objects, style) {
        let max = -1;
        for (const o of objects) {
            if (o.type !== 'text' || !o.panel) {
                continue;
            }
            const t = String(o.text).trim();
            if (/^[A-Za-z]{1,2}$/.test(t)) {
                max = Math.max(max, fromLetters(t));
            } else if (/^\d+$/.test(t)) {
                max = Math.max(max, parseInt(t, 10) - 1);
            }
        }
        if (style === '1') {
            return String(max + 2);
        }
        return toLetters(max + 1, style !== 'a');
    }

    function nextCalloutNumber(objects) {
        let max = 0;
        for (const o of objects) {
            if (o.type === 'callout' && /^\d+$/.test(String(o.text))) {
                max = Math.max(max, parseInt(o.text, 10));
            }
        }
        return String(max + 1);
    }

    // A "nice" scale bar length (1, 2 or 5 x 10^n units) close to
    // `fraction` of the image width.
    function niceLength(pxPerUnit, imageWidth, fraction) {
        const target = imageWidth * (fraction || 0.2) / pxPerUnit;
        if (!(target > 0) || !isFinite(target)) {
            return 1;
        }
        const exp = Math.floor(Math.log10(target));
        const base = Math.pow(10, exp);
        let best = base;
        for (const m of [1, 2, 5, 10]) {
            if (m * base <= target * 1.25) {
                best = m * base;
            }
        }
        return parseFloat(best.toPrecision(6));
    }

    function formatLength(length, unit) {
        const text = parseFloat(length.toPrecision(6)).toString();
        return unit ? text + ' ' + unit : text;
    }

    return {
        pathSegments: pathSegments,
        samplePath: samplePath,
        pathData: pathData,
        simplify: simplify,
        smoothPath: smoothPath,
        TYPES: TYPES,
        defaultStyle: defaultStyle,
        create: create,
        textBox: textBox,
        scaleBarPixels: scaleBarPixels,
        points: points,
        bounds: bounds,
        hitTest: hitTest,
        findAt: findAt,
        insidePolygon: insidePolygon,
        transform: transform,
        translate: translate,
        fitTo: fitTo,
        nextPanelLabel: nextPanelLabel,
        nextCalloutNumber: nextCalloutNumber,
        niceLength: niceLength,
        formatLength: formatLength,
        bracketGeometry: bracketGeometry,
        insetLinks: insetLinks,
        insetSourceHit: insetSourceHit,
        niceTicks: niceTicks,
        formatNumber: formatNumber,
        COLORMAPS: COLORMAPS,
        colormapStops: colormapStops,
        colorbarLayout: colorbarLayout,
        dataLabelText: dataLabelText
    };
})();
