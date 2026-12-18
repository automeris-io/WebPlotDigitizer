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

// Draws annotations as SVG over the image canvases, in image pixel
// coordinates; one transform follows the widget's zoom and rotation. The
// same SVG, serialized, is the SVG export, and rasterized, the PNG export.
wpd.annotationView = (function() {
    const NS = 'http://www.w3.org/2000/svg';
    const FONT = 'Arial, Helvetica, sans-serif';
    let $svg = null;
    let $root = null; // <g> in image coordinates
    let _objects = [];
    let _axes = [];
    let _selected = -1; // the selected object with handles (one selected)
    let _selection = []; // all selected indices
    let _overlay = {}; // {guides: [{x} | {y}], band: {x, y, width, height}}
    let _visible = true;
    let _boxes = {}; // index -> measured text box (image px)
    let _scale = 1; // screen px per image px
    let _assetURL = () => null; // image object ref -> data URL

    function init() {
        $svg = document.getElementById('annotation-layer');
        if ($svg == null) {
            return false;
        }
        $root = document.createElementNS(NS, 'g');
        $svg.appendChild($root);
        return true;
    }

    function ready() {
        return ($svg != null && $svg.isConnected) || init();
    }

    // Follow the graphics widget (called after every zoom, fit or rotation).
    function updateTransform() {
        if (!ready()) {
            return;
        }
        const gw = wpd.graphicsWidget;
        const o = gw.imageToScreenPx(0, 0),
            ex = gw.imageToScreenPx(1, 0),
            ey = gw.imageToScreenPx(0, 1);
        const $main = document.getElementById('main-canvas');
        $svg.style.width = $main.style.width;
        $svg.style.height = $main.style.height;
        $svg.setAttribute('width', parseFloat($main.style.width) || 0);
        $svg.setAttribute('height', parseFloat($main.style.height) || 0);
        $root.setAttribute('transform', `matrix(${ex.x - o.x} ${ex.y - o.y} ${ey.x - o.x} ${ey.y - o.y} ${o.x} ${o.y})`);
        const s = Math.hypot(ex.x - o.x, ex.y - o.y);
        if (Math.abs(s - _scale) > 1e-9) {
            _scale = s;
            render(_objects, _axes, _selection);
        }
    }

    function el(name, attrs, parent) {
        const e = document.createElementNS(NS, name);
        for (const k in attrs) {
            if (attrs[k] != null) {
                e.setAttribute(k, attrs[k]);
            }
        }
        if (parent) {
            parent.appendChild(e);
        }
        return e;
    }

    function fmt(v) {
        return Math.round(v * 1000) / 1000;
    }

    function pathOf(pts, closed) {
        return pts.map((p, i) => (i ? 'L' : 'M') + fmt(p[0]) + ' ' + fmt(p[1])).join(' ') + (closed ? ' Z' : '');
    }

    function strokeAttrs(o) {
        return {
            stroke: o.color,
            'stroke-width': fmt(o.width),
            'stroke-dasharray': o.dash ? fmt(o.width * 4) + ' ' + fmt(o.width * 3) : null,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round'
        };
    }

    // arrowhead as a filled triangle at `tip`, pointing from `from`
    function arrowHead(from, tip, width, color, parent) {
        const len = Math.max(8, width * 4.5),
            half = len * 0.45;
        const dx = tip[0] - from[0],
            dy = tip[1] - from[1];
        const d = Math.hypot(dx, dy) || 1;
        const ux = dx / d,
            uy = dy / d;
        const bx = tip[0] - ux * len,
            by = tip[1] - uy * len;
        el('path', {
            d: pathOf([tip, [bx - uy * half, by + ux * half],
                [bx + uy * half, by - ux * half]
            ], true),
            fill: color,
            stroke: 'none'
        }, parent);
        return [tip[0] - ux * len * 0.8, tip[1] - uy * len * 0.8];
    }

    function drawLine(o, g) {
        let a = o.p[0],
            b = o.p[1];
        const hg = el('g', {}, g);
        if (o.head === 'end' || o.head === 'both') {
            b = arrowHead(a, b, o.width, o.color, hg);
        }
        if (o.head === 'both') {
            a = arrowHead(o.p[1], o.p[0], o.width, o.color, hg);
        }
        el('path', Object.assign({
            d: pathOf([a, b], false),
            fill: 'none'
        }, strokeAttrs(o)), g);
    }

    function drawText(o, g, index, measure) {
        const lines = String(o.text || '').split('\n');
        const grp = el('g', {}, g);
        const bg = o.bg ? el('rect', {
            fill: o.bg,
            stroke: 'none'
        }, grp) : null;
        const t = el('text', {
            x: fmt(o.at[0]),
            y: fmt(o.at[1] + o.size * 0.85),
            fill: o.color,
            'font-family': FONT,
            'font-size': fmt(o.size),
            'font-weight': o.bold ? 'bold' : null
        }, grp);
        lines.forEach((line, i) => {
            const ts = el('tspan', {
                x: fmt(o.at[0]),
                dy: i === 0 ? 0 : fmt(o.size * 1.2)
            }, t);
            ts.textContent = line;
        });
        let box = wpd.annotationModel.textBox(o);
        if (measure && t.getBBox) {
            try {
                const bb = t.getBBox();
                if (bb.width > 0) {
                    const pad = o.bg ? o.size * 0.25 : 0;
                    box = {
                        x: bb.x - pad,
                        y: bb.y - pad,
                        width: bb.width + 2 * pad,
                        height: bb.height + 2 * pad
                    };
                }
            } catch (e) {
                // not rendered (hidden): keep the estimate
            }
        }
        _boxes[index] = box;
        if (bg) {
            bg.setAttribute('x', fmt(box.x));
            bg.setAttribute('y', fmt(box.y));
            bg.setAttribute('width', fmt(box.width));
            bg.setAttribute('height', fmt(box.height));
        }
        if (o.target) {
            // leader from the nearest edge of the box to the target
            const cx = Math.max(box.x, Math.min(o.target[0], box.x + box.width));
            const cy = Math.max(box.y, Math.min(o.target[1], box.y + box.height));
            const from = [cx, cy];
            const lw = Math.max(1, o.size / 12);
            const end = arrowHead(from, o.target, lw, o.color, grp);
            el('path', Object.assign({
                d: pathOf([from, end], false),
                fill: 'none'
            }, strokeAttrs({
                color: o.color,
                width: lw,
                dash: false
            })), grp);
        }
    }

    function drawScaleBar(o, g) {
        const px = wpd.annotationModel.scaleBarPixels(o, _axes);
        const thick = Math.max(2, o.size * 0.3);
        const len = px != null ? px : o.size * 4;
        el('rect', {
            x: fmt(o.at[0]),
            y: fmt(o.at[1] - thick / 2),
            width: fmt(len),
            height: fmt(thick),
            fill: o.color,
            stroke: 'none',
            opacity: px == null ? 0.35 : null
        }, g);
        const below = o.labelPos === 'below';
        const t = el('text', {
            x: fmt(o.at[0] + len / 2),
            y: fmt(below ? o.at[1] + thick / 2 + o.size * 0.95 : o.at[1] - thick / 2 - o.size * 0.25),
            fill: o.color,
            'font-family': FONT,
            'font-size': fmt(o.size),
            'text-anchor': 'middle'
        }, g);
        t.textContent = px == null ? '?' : wpd.annotationModel.formatLength(o.length, o.unit);
    }

    function drawObject(o, g, index, measure) {
        const fill = o.fill ? {
            fill: o.fill,
            'fill-opacity': o.fillOpacity != null ? o.fillOpacity : 0.25
        } : {
            fill: 'none'
        };
        switch (o.type) {
            case 'line':
                drawLine(o, g);
                break;
            case 'rect':
            case 'polygon':
                el('path', Object.assign({
                    d: pathOf(o.p, true)
                }, fill, strokeAttrs(o)), g);
                break;
            case 'ellipse': {
                const rx = Math.hypot(o.a[0], o.a[1]),
                    ry = Math.hypot(o.b[0], o.b[1]);
                const ang = Math.atan2(o.a[1], o.a[0]) * 180 / Math.PI;
                el('ellipse', Object.assign({
                    cx: 0,
                    cy: 0,
                    rx: fmt(rx),
                    ry: fmt(ry),
                    transform: `translate(${fmt(o.c[0])} ${fmt(o.c[1])}) rotate(${fmt(ang)})`
                }, fill, strokeAttrs(o)), g);
                break;
            }
            case 'text':
                drawText(o, g, index, measure);
                break;
            case 'scalebar':
                drawScaleBar(o, g);
                break;
            case 'image':
                drawImage(o, g);
                break;
            case 'path':
                drawPath(o, g, fill);
                break;
        }
    }

    // a Bézier path; open paths can have arrowheads
    function drawPath(o, g, fill) {
        const M = wpd.annotationModel;
        el('path', Object.assign({
            d: M.pathData(o, fmt)
        }, o.closed ? fill : {
            fill: 'none'
        }, strokeAttrs(o)), g);
        const n = o.n || [];
        if (o.closed || n.length < 2) {
            return;
        }
        // direction at an end: from its control point, or the next node
        const end = (k, nb, ctl) => {
            const tip = n[k].p;
            const from = ctl && Math.hypot(ctl[0] - tip[0], ctl[1] - tip[1]) > 1e-6 ? ctl : n[nb].p;
            arrowHead(from, tip, o.width, o.color, g);
        };
        if (o.head === 'end' || o.head === 'both') {
            end(n.length - 1, n.length - 2, n[n.length - 1].i);
        }
        if (o.head === 'both') {
            end(0, 1, n[0].o);
        }
    }

    // a unit square mapped onto the corners (an affine map from three)
    function drawImage(o, g) {
        const [p0, p1, , p3] = o.p;
        el('image', {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            preserveAspectRatio: 'none',
            href: _assetURL(o.ref) || '',
            transform: `matrix(${fmt(p1[0] - p0[0])} ${fmt(p1[1] - p0[1])} ${fmt(p3[0] - p0[0])} ${fmt(p3[1] - p0[1])} ${fmt(p0[0])} ${fmt(p0[1])})`
        }, g);
    }

    function setAssetResolver(fn) {
        _assetURL = fn;
    }

    // Draw the objects into `g` (also used for export); hidden ones are skipped.
    function drawAll(objects, g, measure) {
        objects.forEach((o, i) => {
            if (!o.hidden) {
                drawObject(o, el('g', {
                    'data-index': i,
                    'data-type': o.type
                }, g), i, measure);
            }
        });
    }

    // What an object's drawing depends on: the object and its place (and
    // for a scale bar the axes, for a picture its data). The same key: the
    // drawing kept from the last render is reused.
    function drawingKey(o, i) {
        let key = i + '|' + JSON.stringify(o);
        if (o.type === 'scalebar') {
            const px = wpd.annotationModel.scaleBarPixels(o, _axes);
            key += '|' + px;
        } else if (o.type === 'image') {
            const url = _assetURL(o.ref) || '';
            key += '|' + url.length + url.slice(-32);
        }
        return key;
    }

    let _drawn = []; // index -> {key, g, box}: the objects' drawings

    // `selected`: an index, or a list of indices. Only objects that changed
    // are drawn again (e.g. the shape being drawn or dragged), not all.
    function render(objects, axes, selected) {
        _objects = objects || [];
        _axes = axes || [];
        _selection = Array.isArray(selected) ? selected.filter(i => i >= 0 && i < _objects.length) :
            (selected != null && selected >= 0 && selected < _objects.length ? [selected] : []);
        _selected = _selection.length === 1 ? _selection[0] : -1;
        if (!ready()) {
            return;
        }
        // the selection and overlay go: drawn again over the objects
        for (const c of Array.from($root.childNodes)) {
            if (!(c.getAttribute && c.hasAttribute('data-index'))) {
                $root.removeChild(c);
            }
        }
        // drawings no longer in the document (e.g. the SVG was rebuilt)
        _drawn = _drawn.filter(d => d.g.parentNode === $root);
        _boxes = {};
        $svg.style.display = _visible ? '' : 'none';
        const drawn = [];
        let k = 0; // the old drawings, in order
        _objects.forEach((o, i) => {
            if (o.hidden) {
                return;
            }
            const key = drawingKey(o, i);
            // drawings of objects gone or changed before this one go
            let reuse = null;
            for (let j = k; j < _drawn.length; j++) {
                if (_drawn[j].key === key) {
                    reuse = j;
                    break;
                }
            }
            let d;
            if (reuse != null) {
                // (the ones skipped are removed below)
                d = _drawn[reuse];
                k = reuse + 1;
            } else {
                const g = el('g', {
                    'data-index': i,
                    'data-type': o.type
                });
                $root.insertBefore(g, k < _drawn.length ? _drawn[k].g : null);
                drawObject(o, g, i, true);
                d = {
                    key: key,
                    g: g,
                    box: _boxes[i]
                };
            }
            if (d.box != null) {
                _boxes[i] = d.box;
            }
            drawn.push(d);
        });
        // what is left of the old drawings
        const kept = new Set(drawn);
        for (const d of _drawn) {
            if (!kept.has(d)) {
                d.g.remove();
            }
        }
        _drawn = drawn;
        for (const i of _selection) {
            drawSelection(_objects[i], _selection.length === 1);
        }
        drawOverlay();
    }

    // Snapping guides and the selection band, over everything.
    function setOverlay(overlay) {
        _overlay = overlay || {};
        if (ready()) {
            drawOverlay();
        }
    }

    function drawOverlay() {
        const old = $root.querySelector('.annotation-overlay');
        if (old) {
            old.remove();
        }
        const s = 1 / (_scale || 1);
        const g = el('g', {
            'class': 'annotation-overlay'
        }, $root);
        const size = wpd.graphicsWidget.getImageSize ? wpd.graphicsWidget.getImageSize() : {
            width: 1e5,
            height: 1e5
        };
        for (const guide of (_overlay.guides || [])) {
            const vertical = guide.x != null;
            el('line', {
                x1: fmt(vertical ? guide.x : -size.width),
                x2: fmt(vertical ? guide.x : 2 * size.width),
                y1: fmt(vertical ? -size.height : guide.y),
                y2: fmt(vertical ? 2 * size.height : guide.y),
                stroke: '#ff00cc',
                'stroke-width': fmt(s),
                'class': 'annotation-guide'
            }, g);
        }
        const b = _overlay.band;
        if (b) {
            el('rect', {
                x: fmt(b.x),
                y: fmt(b.y),
                width: fmt(b.width),
                height: fmt(b.height),
                fill: 'rgba(0, 102, 255, 0.08)',
                stroke: '#0066ff',
                'stroke-width': fmt(s),
                'stroke-dasharray': fmt(3 * s) + ' ' + fmt(3 * s),
                'class': 'annotation-band'
            }, g);
        }
    }

    // dashed box and square handles (one object selected), a constant size
    // on screen; path nodes are circles with their control points
    function drawSelection(o, withHandles) {
        const b = getBounds(o);
        const s = 1 / (_scale || 1);
        const g = el('g', {
            'class': 'annotation-selection'
        }, $root);
        el('rect', {
            x: fmt(b.x),
            y: fmt(b.y),
            width: fmt(b.width),
            height: fmt(b.height),
            fill: 'none',
            stroke: '#0066ff',
            'stroke-width': fmt(s),
            'stroke-dasharray': fmt(4 * s) + ' ' + fmt(3 * s)
        }, g);
        if (!withHandles) {
            return;
        }
        for (const h of handles(o)) {
            if (h.kind === 'in' || h.kind === 'out') {
                const node = o.n[h.k].p;
                el('line', {
                    x1: fmt(node[0]),
                    y1: fmt(node[1]),
                    x2: fmt(h.x),
                    y2: fmt(h.y),
                    stroke: '#0066ff',
                    'stroke-width': fmt(s)
                }, g);
                el('circle', {
                    cx: fmt(h.x),
                    cy: fmt(h.y),
                    r: fmt(3 * s),
                    fill: '#0066ff',
                    'data-handle': h.kind + h.k
                }, g);
                continue;
            }
            if (h.kind === 'node') {
                el('circle', {
                    cx: fmt(h.x),
                    cy: fmt(h.y),
                    r: fmt(4 * s),
                    fill: '#ffffff',
                    stroke: '#0066ff',
                    'stroke-width': fmt(1.5 * s),
                    'data-handle': 'node' + h.k
                }, g);
                continue;
            }
            el('rect', {
                x: fmt(h.x - 4 * s),
                y: fmt(h.y - 4 * s),
                width: fmt(8 * s),
                height: fmt(8 * s),
                fill: '#ffffff',
                stroke: '#0066ff',
                'stroke-width': fmt(s)
            }, g);
        }
    }

    function textBoxOf(obj) {
        const i = _objects.indexOf(obj);
        return (i >= 0 && _boxes[i]) || wpd.annotationModel.textBox(obj);
    }

    function opts() {
        return {
            textBox: textBoxOf,
            axes: _axes
        };
    }

    function getBounds(o) {
        return wpd.annotationModel.bounds(o, opts());
    }

    // Handles of an object: {x, y, kind}. Lines get their end points, text
    // with a leader its target, other objects the corners of their box.
    function handles(o) {
        if (o.type === 'line') {
            return o.p.map((p, i) => ({
                x: p[0],
                y: p[1],
                kind: 'p' + i
            }));
        }
        if (o.type === 'scalebar') {
            return [];
        }
        if (o.type === 'path') {
            // nodes and control points first (they win over the corners)
            const out = [];
            (o.n || []).forEach((nd, k) => {
                for (const [key, kind] of [
                        ['i', 'in'],
                        ['o', 'out']
                    ]) {
                    if (nd[key]) {
                        out.push({
                            x: nd[key][0],
                            y: nd[key][1],
                            kind: kind,
                            k: k
                        });
                    }
                }
            });
            (o.n || []).forEach((nd, k) => out.push({
                x: nd.p[0],
                y: nd.p[1],
                kind: 'node',
                k: k
            }));
            return out.concat(boxHandles(o));
        }
        if (o.type === 'text') {
            return o.target ? [{
                x: o.target[0],
                y: o.target[1],
                kind: 'target'
            }] : [];
        }
        return boxHandles(o);
    }

    function boxHandles(o) {
        const b = getBounds(o);
        return [{
            x: b.x,
            y: b.y,
            kind: 'nw'
        }, {
            x: b.x + b.width,
            y: b.y,
            kind: 'ne'
        }, {
            x: b.x + b.width,
            y: b.y + b.height,
            kind: 'se'
        }, {
            x: b.x,
            y: b.y + b.height,
            kind: 'sw'
        }];
    }

    function setVisible(v) {
        _visible = v;
        if (ready()) {
            $svg.style.display = v ? '' : 'none';
        }
    }

    function isVisible() {
        return _visible;
    }

    function getScale() {
        return _scale || 1;
    }

    // Standalone SVG of the annotations over a background color
    // (`background`), the image (`imageURL`) and the data layer (`dataURL`),
    // all optional, in image pixels. `scale` sets the output size, or `size`
    // ({width, height} with units) the physical size.
    function toSVG(options) {
        const w = options.width,
            h = options.height,
            scale = options.scale || 1;
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('xmlns', NS);
        svg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
        // a canvas gives its physical size, e.g. 210mm x 297mm
        svg.setAttribute('width', options.size ? options.size.width : fmt(w * scale));
        svg.setAttribute('height', options.size ? options.size.height : fmt(h * scale));
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        if (options.metadata) {
            const md = el('metadata', {
                id: 'wpd-metadata'
            }, svg);
            md.textContent = JSON.stringify(options.metadata);
        }
        if (options.background) {
            el('rect', {
                id: 'wpd-background',
                x: 0,
                y: 0,
                width: w,
                height: h,
                fill: options.background,
                stroke: 'none'
            }, svg);
        }
        if (options.imageURL) {
            el('image', {
                id: 'wpd-image',
                x: 0,
                y: 0,
                width: w,
                height: h,
                href: options.imageURL,
                preserveAspectRatio: 'none'
            }, svg);
        }
        if (options.dataURL) {
            // digitized points as drawn on the data layer
            el('image', {
                id: 'wpd-data-layer',
                x: 0,
                y: 0,
                width: w,
                height: h,
                href: options.dataURL,
                preserveAspectRatio: 'none'
            }, svg);
        }
        if (options.objects && options.objects.length) {
            const ag = el('g', {
                id: 'wpd-annotations'
            }, svg);
            // measure text in the live document
            const host = document.createElementNS(NS, 'svg');
            host.setAttribute('style', 'position:absolute; left:-10000px; top:0; visibility:hidden;');
            document.body.appendChild(host);
            host.appendChild(ag);
            const saveBoxes = _boxes,
                saveAxes = _axes;
            _axes = options.axes || _axes;
            _boxes = {};
            drawAll(options.objects, ag, true);
            _boxes = saveBoxes;
            _axes = saveAxes;
            svg.appendChild(ag);
            host.remove();
        }
        return new XMLSerializer().serializeToString(svg);
    }

    return {
        init: init,
        updateTransform: updateTransform,
        render: render,
        setOverlay: setOverlay,
        setAssetResolver: setAssetResolver,
        handles: handles,
        getBounds: getBounds,
        textBoxOf: textBoxOf,
        opts: opts,
        setVisible: setVisible,
        isVisible: isVisible,
        getScale: getScale,
        toSVG: toSVG
    };
})();
