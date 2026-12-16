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
    let _imageURL = () => null; // the image itself (insets magnify it)
    let _imageHref = null; // what insets <use>: '#id' of the image element
    let _gradientId = 0;
    let _chartSeries = () => []; // chart -> [{name, color, points: [[x, y]]}]

    function init() {
        $svg = document.getElementById('annotationLayer');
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
        const $main = document.getElementById('mainCanvas');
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

    function drawCallout(o, g) {
        const r = o.size / 2;
        el('circle', {
            cx: fmt(o.at[0]),
            cy: fmt(o.at[1]),
            r: fmt(r),
            fill: o.fill || '#ffffff',
            stroke: o.color,
            'stroke-width': fmt(Math.max(1, o.size / 14))
        }, g);
        const t = el('text', {
            x: fmt(o.at[0]),
            y: fmt(o.at[1] + o.size * 0.21),
            fill: o.color,
            'font-family': FONT,
            'font-size': fmt(o.size * 0.6),
            'font-weight': 'bold',
            'text-anchor': 'middle'
        }, g);
        t.textContent = o.text;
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
            case 'callout':
                drawCallout(o, g);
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
            case 'bracket':
                drawBracket(o, g);
                break;
            case 'inset':
                drawInset(o, g);
                break;
            case 'colorbar':
                drawColorbar(o, g);
                break;
            case 'chart':
                drawChart(o, g);
                break;
        }
    }

    function label(text, at, o, attrs, parent) {
        const t = el('text', Object.assign({
            x: fmt(at[0]),
            y: fmt(at[1] + o.size * 0.35),
            fill: o.color,
            'font-family': FONT,
            'font-size': fmt(o.size),
            'text-anchor': 'middle'
        }, attrs || {}), parent);
        t.textContent = text;
        return t;
    }

    // a chart of datasets: frame, ticks, labels, titles, the data (clipped
    // to the frame) and a legend
    function drawChart(o, g) {
        const M = wpd.annotationModel;
        const L = M.chartLayout(o);
        const F = L.frame;
        const axisLine = {
            fill: 'none',
            stroke: o.color,
            'stroke-width': fmt(Math.max(0.5, o.size / 14)),
            'stroke-linecap': 'square'
        };
        el('path', Object.assign({
            d: pathOf(o.p, true)
        }, axisLine), g);
        for (const t of L.xTicks.concat(L.yTicks)) {
            el('path', Object.assign({
                d: pathOf([t.a, t.b], false)
            }, axisLine), g);
        }
        for (const t of L.xTicks) {
            label(t.label, t.center, o, {}, g);
        }
        for (const t of L.yTicks) {
            label(t.label, t.center, o, {}, g);
        }
        if (L.xTitle) {
            label(L.xTitle.text, L.xTitle.center, o, {}, g);
        }
        if (L.yTitle) {
            const c = L.yTitle.center;
            label(L.yTitle.text, c, o, {
                transform: `rotate(-90 ${fmt(c[0])} ${fmt(c[1])})`
            }, g);
        }
        const id = 'wpd-chart-clip-' + (++_gradientId);
        const clip = el('clipPath', {
            id: id
        }, el('defs', {}, g));
        el('path', {
            d: pathOf(o.p, true)
        }, clip);
        const data = el('g', {
            'clip-path': `url(#${id})`
        }, g);
        const series = _chartSeries(o) || [];
        const r = Math.max(1, o.size * 0.18);
        const lines = o.show !== 'markers',
            markers = o.show !== 'lines';
        for (const sr of series) {
            const pts = sr.points.slice().sort((a, b) => a[0] - b[0])
                .map(q => M.chartPoint(o, q[0], q[1])).filter(q => q != null);
            if (lines && pts.length > 1) {
                el('path', {
                    d: pathOf(pts, false),
                    fill: 'none',
                    stroke: sr.color,
                    'stroke-width': fmt(o.width),
                    'stroke-linejoin': 'round'
                }, data);
            }
            if (markers) {
                for (const q of pts) {
                    el('circle', {
                        cx: fmt(q[0]),
                        cy: fmt(q[1]),
                        r: fmt(r),
                        fill: sr.color,
                        'class': 'chart-marker'
                    }, data);
                }
            }
        }
        if (o.legend && series.length > 0) {
            // top right, inside the frame
            const row = o.size * 1.25,
                pad = o.size * 0.5;
            const w = Math.max.apply(null, series.map(sr => String(sr.name).length)) * o.size * 0.55 + o.size * 1.6;
            const corner = F.at(1, 0);
            const x1 = corner[0] - pad,
                y0 = corner[1] + pad;
            el('rect', {
                x: fmt(x1 - w - pad * 0.6),
                y: fmt(y0 - pad * 0.4),
                width: fmt(w + pad * 0.6),
                height: fmt(series.length * row + pad * 0.4),
                fill: '#ffffff',
                'fill-opacity': 0.85,
                stroke: 'none'
            }, g);
            series.forEach((sr, k) => {
                const cy = y0 + row * (k + 0.5);
                el('circle', {
                    cx: fmt(x1 - o.size * 0.4),
                    cy: fmt(cy),
                    r: fmt(r * 1.2),
                    fill: sr.color
                }, g);
                label(String(sr.name), [x1 - o.size * 1.1, cy], o, {
                    'text-anchor': 'end'
                }, g);
            });
        }
    }

    function setChartResolver(fn) {
        _chartSeries = fn;
    }

    function drawBracket(o, g) {
        const geo = wpd.annotationModel.bracketGeometry(o);
        el('path', Object.assign({
            d: pathOf(geo.line, false),
            fill: 'none'
        }, strokeAttrs(o), {
            'stroke-linecap': 'butt',
            'stroke-linejoin': 'miter'
        }), g);
        const t = el('text', {
            x: fmt(geo.center[0]),
            y: fmt(geo.center[1] + o.size * 0.35),
            fill: o.color,
            'font-family': FONT,
            'font-size': fmt(o.size),
            'text-anchor': 'middle'
        }, g);
        t.textContent = o.text == null ? '' : String(o.text);
    }

    // an affine map taking the unit square onto corners p0, p1, (p2), p3
    function unitMatrix(p) {
        const [p0, p1, , p3] = p;
        return `matrix(${fmt(p1[0] - p0[0])} ${fmt(p1[1] - p0[1])} ${fmt(p3[0] - p0[0])} ${fmt(p3[1] - p0[1])} ${fmt(p0[0])} ${fmt(p0[1])})`;
    }

    // magnified copy of the image in the source box, with its frame, the
    // source frame and two connector lines
    function drawInset(o, g) {
        const M = wpd.annotationModel;
        const sb = M.bounds({
            type: 'polygon',
            p: o.s
        });
        const line = Object.assign({
            fill: 'none'
        }, strokeAttrs(o));
        if (_imageHref && sb.width > 0 && sb.height > 0) {
            const holder = el('g', {
                transform: unitMatrix(o.p)
            }, g);
            const inner = el('svg', {
                x: 0,
                y: 0,
                width: 1,
                height: 1,
                viewBox: `${fmt(sb.x)} ${fmt(sb.y)} ${fmt(sb.width)} ${fmt(sb.height)}`,
                preserveAspectRatio: 'none',
                overflow: 'hidden'
            }, holder);
            el('use', {
                href: _imageHref
            }, inner);
        }
        for (const l of M.insetLinks(o)) {
            el('path', Object.assign({
                d: pathOf(l, false)
            }, line, {
                'stroke-dasharray': null
            }), g);
        }
        el('path', Object.assign({
            d: pathOf(o.s, true)
        }, line), g);
        el('path', Object.assign({
            d: pathOf(o.p, true)
        }, line, {
            'stroke-dasharray': null
        }), g);
    }

    function drawColorbar(o, g) {
        const M = wpd.annotationModel;
        const L = M.colorbarLayout(o);
        const stops = M.colormapStops(o.cmap);
        const id = 'wpd-cbar-' + (++_gradientId);
        const defs = el('defs', {}, g);
        // the gradient runs from min to max: up a vertical bar, right along
        // a horizontal one (in the unit square's frame)
        const reversed = (o.max != null ? o.max : 1) < (o.min != null ? o.min : 0);
        const grad = el('linearGradient', Object.assign({
            id: id,
            gradientUnits: 'objectBoundingBox'
        }, L.vertical ? {
            x1: 0,
            y1: reversed ? 0 : 1,
            x2: 0,
            y2: reversed ? 1 : 0
        } : {
            x1: reversed ? 1 : 0,
            y1: 0,
            x2: reversed ? 0 : 1,
            y2: 0
        }), defs);
        stops.forEach((c, k) => el('stop', {
            offset: fmt(k / (stops.length - 1)),
            'stop-color': c
        }, grad));
        el('rect', {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            fill: `url(#${id})`,
            stroke: 'none',
            transform: unitMatrix(o.p)
        }, g);
        const frame = {
            fill: 'none',
            stroke: o.color,
            'stroke-width': fmt(Math.max(0.5, o.size / 16))
        };
        el('path', Object.assign({
            d: pathOf(o.p, true)
        }, frame), g);
        for (const t of L.ticks) {
            el('path', Object.assign({
                d: pathOf([t.a, t.b], false)
            }, frame), g);
            const tx = el('text', {
                x: fmt(t.center[0]),
                y: fmt(t.center[1] + o.size * 0.35),
                fill: o.color,
                'font-family': FONT,
                'font-size': fmt(o.size),
                'text-anchor': 'middle'
            }, g);
            tx.textContent = t.label;
        }
        if (L.title) {
            const tt = el('text', {
                x: fmt(L.title.center[0]),
                y: fmt(L.title.center[1] + o.size * 0.35),
                fill: o.color,
                'font-family': FONT,
                'font-size': fmt(o.size),
                'text-anchor': 'middle'
            }, g);
            tt.textContent = L.title.text;
        }
    }

    function setImageResolver(fn) {
        _imageURL = fn;
    }

    // The image insets show: an <image> in the layer's <defs> (or in the
    // exported SVG), used by reference so its data is there once.
    function updateInsetSource(objects) {
        const needed = objects.some(o => o.type === 'inset' && !o.hidden);
        let $img = $svg.querySelector('#wpd-inset-source');
        if (!needed) {
            if ($img) {
                $img.parentNode.remove();
            }
            _imageHref = null;
            return;
        }
        const url = _imageURL();
        if (!url) {
            _imageHref = null;
            return;
        }
        const size = wpd.graphicsWidget.getImageSize();
        if ($img == null) {
            const defs = el('defs', {}, null);
            $svg.insertBefore(defs, $svg.firstChild);
            $img = el('image', {
                id: 'wpd-inset-source',
                x: 0,
                y: 0,
                preserveAspectRatio: 'none'
            }, defs);
        }
        if ($img.getAttribute('href') !== url) {
            $img.setAttribute('href', url);
        }
        $img.setAttribute('width', size.width);
        $img.setAttribute('height', size.height);
        _imageHref = '#wpd-inset-source';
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

    // `selected`: an index, or a list of indices
    function render(objects, axes, selected) {
        _objects = objects || [];
        _axes = axes || [];
        _selection = Array.isArray(selected) ? selected.filter(i => i >= 0 && i < _objects.length) :
            (selected != null && selected >= 0 && selected < _objects.length ? [selected] : []);
        _selected = _selection.length === 1 ? _selection[0] : -1;
        if (!ready()) {
            return;
        }
        while ($root.firstChild) {
            $root.removeChild($root.firstChild);
        }
        _boxes = {};
        $svg.style.display = _visible ? '' : 'none';
        updateInsetSource(_objects);
        drawAll(_objects, $root, true);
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
        if (o.type === 'bracket') {
            const geo = wpd.annotationModel.bracketGeometry(o);
            return [{
                x: o.p[0][0],
                y: o.p[0][1],
                kind: 'p0'
            }, {
                x: o.p[1][0],
                y: o.p[1][1],
                kind: 'p1'
            }, {
                x: geo.line[0][0],
                y: geo.line[0][1],
                kind: 'drop'
            }];
        }
        if (o.type === 'inset') {
            // the source box's corners, then the copy's
            const sb = wpd.annotationModel.bounds({
                type: 'polygon',
                p: o.s
            });
            return [{
                x: sb.x,
                y: sb.y,
                kind: 'snw'
            }, {
                x: sb.x + sb.width,
                y: sb.y,
                kind: 'sne'
            }, {
                x: sb.x + sb.width,
                y: sb.y + sb.height,
                kind: 'sse'
            }, {
                x: sb.x,
                y: sb.y + sb.height,
                kind: 'ssw'
            }].concat(boxHandles(o));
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
            // a data label's leader follows its point
            return o.target && !o.data ? [{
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
        const insets = (options.objects || []).some(o => o.type === 'inset' && !o.hidden);
        const insetURL = insets ? (options.imageURL || _imageURL()) : null;
        if (insetURL && !options.imageURL) {
            // a canvas: the page itself is not drawn, but insets need it
            const defs = el('defs', {}, svg);
            el('image', {
                id: 'wpd-inset-source',
                x: 0,
                y: 0,
                width: w,
                height: h,
                href: insetURL,
                preserveAspectRatio: 'none'
            }, defs);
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
                saveAxes = _axes,
                saveHref = _imageHref;
            _axes = options.axes || _axes;
            _boxes = {};
            _imageHref = insetURL ? (options.imageURL ? '#wpd-image' : '#wpd-inset-source') : null;
            drawAll(options.objects, ag, true);
            _boxes = saveBoxes;
            _axes = saveAxes;
            _imageHref = saveHref;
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
        setImageResolver: setImageResolver,
        setChartResolver: setChartResolver,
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
