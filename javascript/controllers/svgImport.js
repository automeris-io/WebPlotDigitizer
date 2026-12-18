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

// Import SVG drawings (from a file or the clipboard) as editable
// annotation objects: rect, circle, ellipse, line, polyline, polygon, path
// (all commands, arcs as Béziers), text and embedded images, with their
// transforms and styles. An SVG exported by WPD re-imports its own objects
// exactly (from its metadata). The drawing is scaled down to fit the page
// if needed, and the imported objects are selected.
wpd.svgImport = (function() {

    // ------------------------------------------------------------ path data

    // Arc from the current point (x1, y1) as cubic Béziers
    // [[c1x, c1y, c2x, c2y, x, y], ...] (SVG implementation notes, F.6).
    function arcToCubics(x1, y1, rx, ry, phiDeg, largeArc, sweep, x2, y2) {
        if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) {
            return [
                [x1, y1, x2, y2, x2, y2]
            ];
        }
        rx = Math.abs(rx);
        ry = Math.abs(ry);
        const phi = phiDeg * Math.PI / 180,
            cos = Math.cos(phi),
            sin = Math.sin(phi);
        const dx = (x1 - x2) / 2,
            dy = (y1 - y2) / 2;
        const xp = cos * dx + sin * dy,
            yp = -sin * dx + cos * dy;
        const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
        if (lambda > 1) {
            rx *= Math.sqrt(lambda);
            ry *= Math.sqrt(lambda);
        }
        const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
        const den = rx * rx * yp * yp + ry * ry * xp * xp;
        let k = Math.sqrt(Math.max(0, num / den));
        if (largeArc === sweep) {
            k = -k;
        }
        const cxp = k * rx * yp / ry,
            cyp = -k * ry * xp / rx;
        const cx = cos * cxp - sin * cyp + (x1 + x2) / 2,
            cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
        const angle = (ux, uy, vx, vy) => {
            const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
            return a;
        };
        const t1 = angle(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
        let dt = angle((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
        if (!sweep && dt > 0) {
            dt -= 2 * Math.PI;
        } else if (sweep && dt < 0) {
            dt += 2 * Math.PI;
        }
        const parts = Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9);
        const out = [];
        const step = dt / parts;
        const alpha = 4 / 3 * Math.tan(step / 4);
        const point = (t) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
            cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos
        ];
        const deriv = (t) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin,
            -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos
        ];
        for (let i = 0; i < parts; i++) {
            const a = t1 + i * step,
                b = a + step;
            const p0 = point(a),
                p1 = point(b),
                d0 = deriv(a),
                d1 = deriv(b);
            out.push([p0[0] + alpha * d0[0], p0[1] + alpha * d0[1], p1[0] - alpha * d1[0], p1[1] - alpha * d1[1],
                p1[0], p1[1]
            ]);
        }
        // land exactly on the end point
        out[out.length - 1][4] = x2;
        out[out.length - 1][5] = y2;
        return out;
    }

    // SVG path data -> subpaths [{n: nodes, closed}] (wpd path nodes).
    function parsePathData(d) {
        const tokens = String(d).match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
        const subpaths = [];
        let i = 0,
            cmd = null;
        let x = 0,
            y = 0,
            sx = 0,
            sy = 0;
        let lastCtl = null,
            lastQ = null; // reflections for S and T
        let cur = null;
        const num = () => parseFloat(tokens[i++]);
        const flag = () => {
            // arc flags may be written without separators ("a1 1 0 011 1")
            const t = tokens[i];
            if (t.length > 1 && (t[0] === '0' || t[0] === '1') && !/[.eE]/.test(t)) {
                tokens[i] = t.slice(1);
                return t[0] === '1';
            }
            i++;
            return parseFloat(t) !== 0;
        };
        const start = (px, py) => {
            cur = {
                n: [{
                    p: [px, py]
                }],
                closed: false
            };
            subpaths.push(cur);
        };
        const last = () => cur.n[cur.n.length - 1];
        const cubic = (c1x, c1y, c2x, c2y, px, py) => {
            last().o = [c1x, c1y];
            cur.n.push({
                p: [px, py],
                i: [c2x, c2y]
            });
        };
        const lineTo = (px, py) => cur.n.push({
            p: [px, py]
        });
        while (i < tokens.length) {
            if (/[a-zA-Z]/.test(tokens[i])) {
                cmd = tokens[i++];
            } else if (cmd == null) {
                break;
            }
            const rel = cmd === cmd.toLowerCase();
            const C = cmd.toUpperCase();
            const ox = rel ? x : 0,
                oy = rel ? y : 0;
            if (C === 'Z') {
                if (cur) {
                    // a final node on the start is the closing segment
                    const f = cur.n[0],
                        l = last();
                    if (cur.n.length > 1 && Math.abs(l.p[0] - f.p[0]) < 1e-9 && Math.abs(l.p[1] - f.p[1]) < 1e-9) {
                        if (l.i) {
                            f.i = l.i;
                        }
                        cur.n.pop();
                    }
                    cur.closed = true;
                }
                x = sx;
                y = sy;
                cur = null;
                lastCtl = lastQ = null;
                continue;
            }
            if (cur == null && C !== 'M') {
                start(x, y);
            }
            let ctl = null,
                q = null;
            switch (C) {
                case 'M': {
                    x = ox + num();
                    y = oy + num();
                    sx = x;
                    sy = y;
                    start(x, y);
                    cmd = rel ? 'l' : 'L'; // further pairs are lines
                    break;
                }
                case 'L':
                    x = ox + num();
                    y = oy + num();
                    lineTo(x, y);
                    break;
                case 'H':
                    x = (rel ? x : 0) + num();
                    lineTo(x, y);
                    break;
                case 'V':
                    y = (rel ? y : 0) + num();
                    lineTo(x, y);
                    break;
                case 'C': {
                    const c1x = ox + num(),
                        c1y = oy + num(),
                        c2x = ox + num(),
                        c2y = oy + num();
                    x = ox + num();
                    y = oy + num();
                    cubic(c1x, c1y, c2x, c2y, x, y);
                    ctl = [c2x, c2y];
                    break;
                }
                case 'S': {
                    const c1 = lastCtl ? [2 * x - lastCtl[0], 2 * y - lastCtl[1]] : [x, y];
                    const c2x = ox + num(),
                        c2y = oy + num();
                    x = ox + num();
                    y = oy + num();
                    cubic(c1[0], c1[1], c2x, c2y, x, y);
                    ctl = [c2x, c2y];
                    break;
                }
                case 'Q':
                case 'T': {
                    const qc = C === 'Q' ? [ox + num(), oy + num()] :
                        (lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y]);
                    const px = ox + num(),
                        py = oy + num();
                    // quadratic -> cubic
                    cubic(x + 2 / 3 * (qc[0] - x), y + 2 / 3 * (qc[1] - y),
                        px + 2 / 3 * (qc[0] - px), py + 2 / 3 * (qc[1] - py), px, py);
                    x = px;
                    y = py;
                    q = qc;
                    break;
                }
                case 'A': {
                    const rx = num(),
                        ry = num(),
                        rot = num();
                    const large = flag(),
                        sweep = flag();
                    const px = ox + num(),
                        py = oy + num();
                    for (const c of arcToCubics(x, y, rx, ry, rot, large, sweep, px, py)) {
                        cubic(c[0], c[1], c[2], c[3], c[4], c[5]);
                    }
                    x = px;
                    y = py;
                    break;
                }
                default:
                    i++;
            }
            lastCtl = ctl;
            lastQ = q;
        }
        // smooth where the control points line up
        for (const sp of subpaths) {
            for (const nd of sp.n) {
                if (nd.i && nd.o) {
                    const a = [nd.p[0] - nd.i[0], nd.p[1] - nd.i[1]],
                        b = [nd.o[0] - nd.p[0], nd.o[1] - nd.p[1]];
                    const cross = a[0] * b[1] - a[1] * b[0];
                    if (Math.abs(cross) <= 1e-6 * Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]) &&
                        a[0] * b[0] + a[1] * b[1] > 0) {
                        nd.s = true;
                    }
                }
            }
        }
        return subpaths.filter(sp => sp.n.length > 1 || sp.closed);
    }

    // ------------------------------------------------------------ elements

    function parseColor(c) {
        if (c == null || c === 'none' || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c)) {
            return null;
        }
        const m = String(c).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (m) {
            return '#' + [m[1], m[2], m[3]].map(v => parseInt(v, 10).toString(16).padStart(2, '0')).join('');
        }
        return /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
    }

    // affine map of an element's matrix
    function mapper(m) {
        return (p) => [m.a * p[0] + m.c * p[1] + m.e, m.b * p[0] + m.d * p[1] + m.f];
    }

    function styleOf(el, m) {
        const cs = el.ownerDocument.defaultView.getComputedStyle(el);
        const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
        const stroke = parseColor(cs.stroke);
        const fill = parseColor(cs.fill);
        const width = parseFloat(cs.strokeWidth);
        return {
            color: stroke || fill || '#000000',
            width: stroke ? Math.max(0.25, (isFinite(width) ? width : 1) * scale) : 0.5,
            fill: fill,
            dash: cs.strokeDasharray != null && cs.strokeDasharray !== 'none' && cs.strokeDasharray !== '',
            stroked: stroke != null,
            fontSize: (parseFloat(cs.fontSize) || 16) * scale,
            bold: parseInt(cs.fontWeight, 10) >= 600 || cs.fontWeight === 'bold'
        };
    }

    function shapeObject(type, geometry, st) {
        const o = wpd.annotationModel.create(type, geometry, {
            color: st.color,
            width: st.stroked ? st.width : (type === 'line' || type === 'path' ? st.width : 0.5),
            fill: st.fill,
            dash: st.dash,
            head: 'none'
        });
        if (st.fill && !st.stroked) {
            // a filled shape without an outline: outline in its own color
            o.color = st.fill;
        }
        if (o.fill) {
            o.fillOpacity = 1;
        }
        return o;
    }

    // Objects of one element (already in the document, for its CTM and style).
    function convert(el, rootInverse, assets) {
        const tag = el.tagName.toLowerCase();
        const ctm = el.getCTM();
        if (ctm == null) {
            return [];
        }
        const m = rootInverse ? rootInverse.multiply(ctm) : ctm;
        const map = mapper(m);
        const num = (name) => parseFloat(el.getAttribute(name)) || 0;
        const st = styleOf(el, m);
        switch (tag) {
            case 'rect': {
                const x = num('x'),
                    y = num('y'),
                    w = num('width'),
                    h = num('height');
                if (!(w > 0 && h > 0)) {
                    return [];
                }
                if (num('rx') > 0 || num('ry') > 0) {
                    // rounded: as a path
                    const r = Math.min(num('rx') || num('ry'), w / 2),
                        ry = Math.min(num('ry') || num('rx'), h / 2);
                    const d = `M${x + r} ${y} H${x + w - r} A${r} ${ry} 0 0 1 ${x + w} ${y + ry} V${y + h - ry} ` +
                        `A${r} ${ry} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${ry} 0 0 1 ${x} ${y + h - ry} ` +
                        `V${y + ry} A${r} ${ry} 0 0 1 ${x + r} ${y} Z`;
                    return pathObjects(d, map, st);
                }
                return [shapeObject('rect', {
                    p: [
                        [x, y],
                        [x + w, y],
                        [x + w, y + h],
                        [x, y + h]
                    ].map(map)
                }, st)];
            }
            case 'circle':
            case 'ellipse': {
                const cx = num('cx'),
                    cy = num('cy');
                const rx = tag === 'circle' ? num('r') : num('rx'),
                    ry = tag === 'circle' ? num('r') : num('ry');
                if (!(rx > 0 && ry > 0)) {
                    return [];
                }
                const c = map([cx, cy]),
                    ea = map([cx + rx, cy]),
                    eb = map([cx, cy + ry]);
                return [shapeObject('ellipse', {
                    c: c,
                    a: [ea[0] - c[0], ea[1] - c[1]],
                    b: [eb[0] - c[0], eb[1] - c[1]]
                }, st)];
            }
            case 'line':
                return [shapeObject('line', {
                    p: [map([num('x1'), num('y1')]), map([num('x2'), num('y2')])]
                }, Object.assign({}, st, {
                    fill: null
                }))];
            case 'polyline':
            case 'polygon': {
                const v = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(parseFloat);
                const pts = [];
                for (let k = 0; k + 1 < v.length; k += 2) {
                    pts.push(map([v[k], v[k + 1]]));
                }
                if (pts.length < 2) {
                    return [];
                }
                if (tag === 'polygon' && pts.length > 2) {
                    return [shapeObject('polygon', {
                        p: pts
                    }, st)];
                }
                return [shapeObject('path', {
                    n: pts.map(p => ({
                        p: p
                    })),
                    closed: false
                }, Object.assign({}, st, {
                    fill: null
                }))];
            }
            case 'path':
                return pathObjects(el.getAttribute('d') || '', map, st);
            case 'text': {
                const text = el.textContent.replace(/\s+/g, ' ').trim();
                if (!text) {
                    return [];
                }
                let bb = null;
                try {
                    bb = el.getBBox();
                } catch (e) {
                    bb = null;
                }
                const top = bb ? [bb.x, bb.y] : [num('x'), num('y') - st.fontSize * 0.8];
                return [wpd.annotationModel.create('text', {
                    at: map(top),
                    text: text,
                    bold: st.bold
                }, {
                    color: st.fill || st.color,
                    size: st.fontSize,
                    width: 1
                })];
            }
            case 'image': {
                const href = el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '';
                const w = num('width'),
                    h = num('height');
                if (!/^data:image\//.test(href) || !(w > 0 && h > 0)) {
                    return [];
                }
                const x = num('x'),
                    y = num('y');
                return [{
                    type: 'image',
                    color: '#000000',
                    width: 0,
                    fill: null,
                    dash: false,
                    ref: assets(href),
                    name: '',
                    p: [
                        [x, y],
                        [x + w, y],
                        [x + w, y + h],
                        [x, y + h]
                    ].map(map)
                }];
            }
        }
        return [];
    }

    function pathObjects(d, map, st) {
        return parsePathData(d).map(sp => {
            const n = sp.n.map(nd => {
                const out = Object.assign({}, nd, {
                    p: map(nd.p)
                });
                if (nd.i) {
                    out.i = map(nd.i);
                }
                if (nd.o) {
                    out.o = map(nd.o);
                }
                return out;
            });
            return shapeObject('path', {
                n: n,
                closed: sp.closed
            }, sp.closed ? st : Object.assign({}, st, {
                fill: st.fill && !st.stroked ? st.fill : null
            }));
        });
    }

    const SKIP = new Set(['defs', 'metadata', 'title', 'desc', 'style', 'script', 'clippath', 'mask', 'pattern',
        'marker', 'symbol', 'lineargradient', 'radialgradient', 'filter'
    ]);

    function walk(el, out, rootInverse, assets) {
        const tag = el.tagName.toLowerCase();
        if (SKIP.has(tag)) {
            return;
        }
        if (el.getAttribute('display') === 'none' || el.id === 'wpd-image' || el.id === 'wpd-background') {
            return;
        }
        if (tag === 'text') {
            out.push.apply(out, convert(el, rootInverse, assets));
            return;
        }
        if (tag === 'g' || tag === 'svg' || tag === 'a' || tag === 'switch') {
            for (const child of el.children) {
                walk(child, out, rootInverse, assets);
            }
            return;
        }
        out.push.apply(out, convert(el, rootInverse, assets));
    }

    // Objects (in the SVG's user units, viewBox applied) of SVG markup.
    // `addAsset(dataURL)` stores an embedded picture and returns its ref.
    function toObjects(text, addAsset) {
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        const svg = doc.documentElement;
        if (svg == null || svg.tagName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
            return null;
        }
        // an SVG written by WPD: its own objects, exactly
        const md = svg.querySelector('metadata#wpd-metadata');
        if (md) {
            try {
                const data = JSON.parse(md.textContent);
                if (data.generator === 'WebPlotDigitizer' && Array.isArray(data.annotations)) {
                    return data.annotations.map((o, i) => {
                        if (o.type !== 'image') {
                            return o;
                        }
                        const img = svg.querySelector(`g[data-index="${i}"] image`);
                        const href = img && (img.getAttribute('href') || img.getAttributeNS(
                            'http://www.w3.org/1999/xlink', 'href'));
                        return isImageData(href) ? Object.assign({}, o, {
                            ref: addAsset(href)
                        }) : null;
                    }).filter(o => o != null);
                }
            } catch (e) {
                // fall through to the drawing itself
            }
        }
        // render it (hidden) so transforms and styles resolve: in a sandboxed
        // frame where nothing of it can run, with what could run taken out
        removeActive(svg);
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-same-origin');
        frame.setAttribute('aria-hidden', 'true');
        frame.tabIndex = -1;
        frame.style.cssText = 'position:absolute;left:-10000px;top:0;width:10px;height:10px;border:0;visibility:hidden;';
        document.body.appendChild(frame);
        const fdoc = frame.contentDocument;
        const host = fdoc.createElement('div');
        host.style.cssText = 'position:absolute;left:-10000px;top:0;width:0;height:0;overflow:hidden;visibility:hidden;';
        const live = fdoc.importNode(svg, true);
        host.appendChild(live);
        fdoc.body.appendChild(host);
        try {
            const out = [];
            // an empty group at the root has the root's user units (the
            // viewBox); its CTM's inverse brings every element's CTM there
            const probe = fdoc.createElementNS('http://www.w3.org/2000/svg', 'g');
            live.appendChild(probe);
            const pm = probe.getCTM();
            const rootInverse = pm ? pm.inverse() : null;
            probe.remove();
            for (const child of Array.from(live.children)) {
                walk(child, out, rootInverse, addAsset);
            }
            return out;
        } finally {
            frame.remove();
        }
    }

    // a picture's data URL (not a link to elsewhere)
    function isImageData(href) {
        return typeof href === 'string' && /^data:image\//i.test(href);
    }

    // Take out of an SVG what could run or load something: scripts, HTML
    // inside it, event handler attributes, links other than to its own
    // elements or to picture data.
    const ACTIVE = 'script, foreignObject, iframe, object, embed, handler, listener';
    const XLINK = 'http://www.w3.org/1999/xlink';

    function removeActive(svg) {
        for (const el of Array.from(svg.querySelectorAll(ACTIVE))) {
            el.remove();
        }
        for (const el of [svg].concat(Array.from(svg.querySelectorAll('*')))) {
            for (const attr of Array.from(el.attributes)) {
                const name = attr.localName.toLowerCase();
                if (name.startsWith('on')) {
                    el.removeAttributeNode(attr);
                } else if (name === 'href' && !(attr.value.trim().startsWith('#') || isImageData(attr.value.trim()))) {
                    el.removeAttributeNode(attr);
                }
            }
        }
    }

    // ------------------------------------------------------------ placing

    // Scale down (if larger than 90% of the page) and move onto the page.
    function place(objects, pageW, pageH, opts) {
        const M = wpd.annotationModel;
        if (objects.length === 0) {
            return objects;
        }
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
        for (const o of objects) {
            const b = M.bounds(o, opts);
            x0 = Math.min(x0, b.x);
            y0 = Math.min(y0, b.y);
            x1 = Math.max(x1, b.x + b.width);
            y1 = Math.max(y1, b.y + b.height);
        }
        const w = x1 - x0,
            h = y1 - y0;
        const s = Math.min(1, 0.9 * pageW / (w || 1), 0.9 * pageH / (h || 1));
        const fits = s === 1 && x0 >= 0 && y0 >= 0 && x1 <= pageW && y1 <= pageH;
        if (fits) {
            return objects;
        }
        const tx = (pageW - w * s) / 2,
            ty = (pageH - h * s) / 2;
        return objects.map(o => M.transform(o, (x, y) => ({
            x: tx + (x - x0) * s,
            y: ty + (y - y0) * s
        })));
    }

    // Import SVG markup into the current image; false if it is not SVG.
    function importText(text) {
        const objects = toObjects(text, (url) => wpd.annotations.addAsset(url));
        if (objects == null) {
            wpd.messagePopup.show(wpd.gettext('annotation-import-svg'), wpd.gettext('annotation-svg-invalid'));
            return false;
        }
        const size = wpd.graphicsWidget.getImageSize();
        const placed = place(objects, size.width, size.height, wpd.annotationView.opts());
        if (placed.length === 0) {
            wpd.messagePopup.show(wpd.gettext('annotation-import-svg'), wpd.gettext('annotation-svg-empty'));
            return false;
        }
        wpd.annotations.setTool('select');
        wpd.annotations.addMany(placed);
        return true;
    }

    function importFile(file) {
        return file.text().then(importText);
    }

    function onFileChosen($input) {
        const file = $input.files && $input.files[0];
        $input.value = '';
        if (file) {
            return importFile(file);
        }
    }

    return {
        arcToCubics: arcToCubics,
        parsePathData: parsePathData,
        toObjects: toObjects,
        place: place,
        importText: importText,
        importFile: importFile,
        onFileChosen: onFileChosen
    };
})();
