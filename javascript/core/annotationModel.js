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
//   polygon  {p: [[x, y], ...]}
//   text     {at: [x, y] (top-left), text, size, bold, bg, target}
//            `target` [x, y] draws a leader arrow to that point
//   callout  {at: [x, y] (center), text, size}
//   scalebar {at: [x, y] (left end), length, unit, axes, size, labelPos}
//            the bar is `length` units long using the map axes `axes`
//   image    {p: corners top-left, top-right, bottom-right, bottom-left
//            of the picture, ref (key of its data URL in the project's
//            assets, so undo steps don't copy it), name}
// Optional on any object: hidden (not drawn or exported), locked (not
// picked on the image; still editable from the objects list).
wpd.annotationModel = (function() {

    const TYPES = ['line', 'rect', 'ellipse', 'polygon', 'text', 'callout', 'scalebar', 'image'];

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
        if (type === 'text' || type === 'callout' || type === 'scalebar') {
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

    function points(obj, opts) {
        switch (obj.type) {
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
        }
        return [];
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
            default: {
                const b = bounds(obj, opts);
                return x >= b.x - tol && x <= b.x + b.width + tol &&
                    y >= b.y - tol && y <= b.y + b.height + tol;
            }
        }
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
        const anchor = o.at || o.c || (o.p && o.p[0]) || [0, 0];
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
        o.width = o.width * scale;
        if (o.size != null) {
            o.size = o.size * scale;
        }
        return o;
    }

    function translate(obj, dx, dy) {
        return transform(obj, (x, y) => ({
            x: x + dx,
            y: y + dy
        }));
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
        if (o.c) {
            o.c = m(o.c);
            o.a = [o.a[0] * sx, o.a[1] * sy];
            o.b = [o.b[0] * sx, o.b[1] * sy];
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
        formatLength: formatLength
    };
})();
