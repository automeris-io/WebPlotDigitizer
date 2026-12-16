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

// Tools of the Annotations sidebar. Positions are image pixels; hit
// tolerances are a few screen pixels.

wpd.annotationToolUtils = {
    // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y; true if handled
    undoKeys(ev) {
        if (!(ev.ctrlKey || ev.metaKey)) {
            return false;
        }
        const k = ev.key.toLowerCase();
        if (k === 'z' && !ev.shiftKey) {
            wpd.annotations.undo();
        } else if ((k === 'z' && ev.shiftKey) || k === 'y') {
            wpd.annotations.redo();
        } else {
            return false;
        }
        ev.preventDefault();
        ev.stopPropagation();
        return true;
    },

    tol(px) {
        return (px || 6) / wpd.annotationView.getScale();
    },

    // Shift-constrain: lines to 45° steps, boxes to squares.
    constrain(start, pos, kind, shift) {
        if (!shift) {
            return pos;
        }
        const dx = pos.x - start.x,
            dy = pos.y - start.y;
        if (kind === 'line' || kind === 'arrow') {
            const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4;
            const len = Math.hypot(dx, dy);
            return {
                x: start.x + len * Math.cos(ang),
                y: start.y + len * Math.sin(ang)
            };
        }
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        return {
            x: start.x + Math.sign(dx || 1) * m,
            y: start.y + Math.sign(dy || 1) * m
        };
    },

    // Lines to snap to: the page's edges and center, and the edges and
    // centers of visible objects not in `exclude` (a Set of indices).
    snapTargets(exclude) {
        const size = wpd.graphicsWidget.getImageSize();
        const xs = [0, size.width / 2, size.width],
            ys = [0, size.height / 2, size.height];
        wpd.annotations.getObjects().forEach((o, i) => {
            if (o.hidden || (exclude && exclude.has(i))) {
                return;
            }
            const b = wpd.annotationView.getBounds(o);
            if (!isFinite(b.x)) {
                return;
            }
            xs.push(b.x, b.x + b.width / 2, b.x + b.width);
            ys.push(b.y, b.y + b.height / 2, b.y + b.height);
        });
        return {
            xs: xs,
            ys: ys
        };
    },

    // Nearest target to any of `values` within tol: {d (shift), at (line)}.
    _nearest(values, targets, tol) {
        let best = null;
        for (const v of values) {
            for (const t of targets) {
                const d = t - v;
                if (Math.abs(d) <= tol && (best == null || Math.abs(d) < Math.abs(best.d))) {
                    best = {
                        d: d,
                        at: t
                    };
                }
            }
        }
        return best;
    },

    // Snap a box (its edges or center) to the targets: {dx, dy, guides}.
    snapBox(box, targets) {
        const tol = this.tol(6);
        const sx = this._nearest([box.x, box.x + box.width / 2, box.x + box.width], targets.xs, tol);
        const sy = this._nearest([box.y, box.y + box.height / 2, box.y + box.height], targets.ys, tol);
        const guides = [];
        if (sx) {
            guides.push({
                x: sx.at
            });
        }
        if (sy) {
            guides.push({
                y: sy.at
            });
        }
        return {
            dx: sx ? sx.d : 0,
            dy: sy ? sy.d : 0,
            guides: guides
        };
    },

    // Snap a point; shows the guides. `ev.altKey` turns snapping off.
    snapPoint(pos, ev, exclude) {
        if (ev && ev.altKey) {
            wpd.annotationView.setOverlay(null);
            return pos;
        }
        const s = this.snapBox({
            x: pos.x,
            y: pos.y,
            width: 0,
            height: 0
        }, this.snapTargets(exclude));
        wpd.annotationView.setOverlay({
            guides: s.guides
        });
        return {
            x: pos.x + s.dx,
            y: pos.y + s.dy
        };
    },

    clearGuides() {
        wpd.annotationView.setOverlay(null);
    },

    // The object a drag tool makes from two corners.
    shape(kind, a, b, style) {
        const M = wpd.annotationModel;
        switch (kind) {
            case 'arrow':
            case 'line':
                return M.create('line', {
                    p: [
                        [a.x, a.y],
                        [b.x, b.y]
                    ]
                }, Object.assign({}, style, {
                    head: kind === 'arrow' ? (style.head === 'none' ? 'end' : style.head) : 'none'
                }));
            case 'rect': {
                const x0 = Math.min(a.x, b.x),
                    x1 = Math.max(a.x, b.x),
                    y0 = Math.min(a.y, b.y),
                    y1 = Math.max(a.y, b.y);
                return M.create('rect', {
                    p: [
                        [x0, y0],
                        [x1, y0],
                        [x1, y1],
                        [x0, y1]
                    ]
                }, style);
            }
            case 'ellipse':
                return M.create('ellipse', {
                    c: [(a.x + b.x) / 2, (a.y + b.y) / 2],
                    a: [Math.abs(b.x - a.x) / 2, 0],
                    b: [0, Math.abs(b.y - a.y) / 2]
                }, style);
            case 'bracket': {
                // horizontal (label above) or vertical (label on the right)
                const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
                return M.create('bracket', {
                    p: horizontal ? [
                        [Math.min(a.x, b.x), a.y],
                        [Math.max(a.x, b.x), a.y]
                    ] : [
                        [a.x, Math.min(a.y, b.y)],
                        [a.x, Math.max(a.y, b.y)]
                    ],
                    text: style.bracketText != null ? style.bracketText : '*'
                }, Object.assign({}, style, {
                    fill: null
                }));
            }
            case 'inset': {
                const box = {
                    x: Math.min(a.x, b.x),
                    y: Math.min(a.y, b.y),
                    width: Math.abs(b.x - a.x),
                    height: Math.abs(b.y - a.y)
                };
                const corners = (r) => [
                    [r.x, r.y],
                    [r.x + r.width, r.y],
                    [r.x + r.width, r.y + r.height],
                    [r.x, r.y + r.height]
                ];
                return M.create('inset', {
                    s: corners(box),
                    p: corners(this.placeInset(box, wpd.graphicsWidget.getImageSize(),
                        wpd.annotations.getObjects().filter(o => !o.hidden).map(o => wpd.annotationView.getBounds(o))))
                }, Object.assign({}, style, {
                    fill: null,
                    dash: true
                }));
            }
            case 'chart': {
                const x0 = Math.min(a.x, b.x),
                    x1 = Math.max(a.x, b.x),
                    y0 = Math.min(a.y, b.y),
                    y1 = Math.max(a.y, b.y);
                return wpd.annotations.newChart([
                    [x0, y0],
                    [x1, y0],
                    [x1, y1],
                    [x0, y1]
                ], style);
            }
            case 'colorbar': {
                const x0 = Math.min(a.x, b.x),
                    x1 = Math.max(a.x, b.x),
                    y0 = Math.min(a.y, b.y),
                    y1 = Math.max(a.y, b.y);
                return M.create('colorbar', {
                    p: [
                        [x0, y0],
                        [x1, y0],
                        [x1, y1],
                        [x0, y1]
                    ],
                    cmap: style.cmap || 'viridis',
                    min: 0,
                    max: 1,
                    text: ''
                }, Object.assign({}, style, {
                    color: '#000000',
                    fill: null,
                    size: Math.max(8, style.size * 0.7)
                }));
            }
        }
        return null;
    },

    // Where the magnified copy of `src` goes: beside it (right, left, below,
    // above) on the page, as large as possible (2.5x down to 1.25x), over
    // as few other objects (`avoid`: boxes) as possible.
    placeInset(src, page, avoid) {
        const gap = Math.max(4, 0.03 * Math.min(page.width, page.height));
        const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
        const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
            Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
        let best = null,
            bestScore = Infinity;
        [2.5, 2, 1.5, 1.25].forEach((zoom, zi) => {
            const w = src.width * zoom,
                h = src.height * zoom;
            if (w > page.width || h > page.height) {
                return;
            }
            const cy = clampTo(src.y + src.height / 2 - h / 2, 0, page.height - h),
                cx = clampTo(src.x + src.width / 2 - w / 2, 0, page.width - w);
            [{
                x: src.x + src.width + gap,
                y: cy
            }, {
                x: src.x - gap - w,
                y: cy
            }, {
                x: cx,
                y: src.y + src.height + gap
            }, {
                x: cx,
                y: src.y - gap - h
            }].forEach((c, ci) => {
                if (c.x < 0 || c.y < 0 || c.x + w > page.width || c.y + h > page.height) {
                    return;
                }
                const r = {
                    x: c.x,
                    y: c.y,
                    width: w,
                    height: h
                };
                let covered = 0;
                for (const b of (avoid || [])) {
                    covered += overlap(r, b);
                }
                // covering objects costs most, then a smaller zoom
                const score = covered / (w * h) * 100 + zi + ci * 0.01;
                if (score < bestScore) {
                    bestScore = score;
                    best = r;
                }
            });
        });
        if (best) {
            return best;
        }
        // no room: twice the size, at the top right
        const w = Math.min(src.width * 2, page.width * 0.4),
            h = w * src.height / (src.width || 1);
        return {
            x: page.width - w - gap,
            y: gap,
            width: w,
            height: h
        };
    }
};

// Draws a shape by dragging from corner to corner (or end to end).
wpd.AnnotationDragTool = class {
    // Ctrl/Cmd shortcuts (undo, select all, duplicate) come to this tool
    get handlesModifierKeys() {
        return true;
    }

    constructor(kind) {
        this._kind = kind;
        this._start = null;
    }

    onAttach() {
        document.getElementById('graphicsContainer').style.cursor = 'crosshair';
    }

    onRemove() {
        document.getElementById('graphicsContainer').style.cursor = '';
        wpd.annotations.refresh();
    }

    onMouseDown(ev, pos, imagePos) {
        this._start = wpd.annotationToolUtils.snapPoint(imagePos, ev);
        this._pressed = imagePos; // unsnapped: tells a click from a drag
    }

    _current(ev, imagePos) {
        const U = wpd.annotationToolUtils;
        const end = U.constrain(this._start, U.snapPoint(imagePos, ev), this._kind, ev.shiftKey);
        return U.shape(this._kind, this._start, end, wpd.annotations.getStyle());
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._start == null) {
            return;
        }
        const draft = this._current(ev, imagePos);
        if (draft != null) {
            wpd.annotations.showDraft(draft);
        }
    }

    onMouseUp(ev, pos, imagePos) {
        if (this._start == null) {
            return;
        }
        const start = this._start;
        this._start = null;
        wpd.annotationToolUtils.clearGuides();
        const from = this._pressed || start;
        const d = Math.hypot(imagePos.x - from.x, imagePos.y - from.y);
        if (d < wpd.annotationToolUtils.tol(4)) {
            wpd.annotationToolUtils.clearGuides();
            wpd.annotations.refresh();
            return;
        }
        this._start = start;
        const obj = this._current(ev, imagePos);
        this._start = null;
        // computing the shape snapped (and showed guides) once more
        wpd.annotationToolUtils.clearGuides();
        if (obj == null) {
            // a chart with no data to plot
            wpd.annotations.refresh();
            wpd.messagePopup.show(wpd.gettext('annotation-type-chart'), wpd.gettext('annotation-chart-no-data'));
            return;
        }
        wpd.annotations.add(obj);
    }

    onKeyDown(ev) {
        if (wpd.annotationToolUtils.undoKeys(ev)) {
            return;
        }
        if (ev.key === 'Escape' && this._start != null) {
            this._start = null;
            wpd.annotations.refresh();
            ev.preventDefault();
        }
    }
};

// Polygon (ROI): click the corners; double-click, Enter or a click on the
// first corner closes it. Backspace removes the last corner, Esc cancels.
wpd.AnnotationPolygonTool = class extends wpd.AnnotationDragTool {
    constructor() {
        super('polygon');
        this._points = [];
        this._hover = null;
    }

    onMouseDown() {}

    onMouseUp() {}

    _draft() {
        const pts = this._points.map(p => [p.x, p.y]);
        if (this._hover) {
            pts.push([this._hover.x, this._hover.y]);
        }
        return wpd.annotationModel.create(pts.length > 2 ? 'polygon' : 'line', {
            p: pts.length > 1 ? pts : pts.concat(pts),
            head: 'none'
        }, Object.assign(wpd.annotations.getStyle(), {
            head: 'none'
        }));
    }

    onMouseClick(ev, pos, imagePos) {
        const first = this._points[0];
        if (first && this._points.length > 2 &&
            Math.hypot(imagePos.x - first.x, imagePos.y - first.y) < wpd.annotationToolUtils.tol(8)) {
            this._finish();
            return;
        }
        if (ev.detail === 2) {
            // the double-click's first click already added this corner
            this._finish();
            return;
        }
        this._points.push(imagePos);
        wpd.annotations.showDraft(this._draft());
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._points.length === 0) {
            return;
        }
        this._hover = imagePos;
        wpd.annotations.showDraft(this._draft());
    }

    _finish() {
        const pts = this._points;
        this._points = [];
        this._hover = null;
        if (pts.length < 3) {
            wpd.annotations.refresh();
            return;
        }
        wpd.annotations.add(wpd.annotationModel.create('polygon', {
            p: pts.map(p => [p.x, p.y])
        }, wpd.annotations.getStyle()));
    }

    onKeyDown(ev) {
        if (this._points.length === 0) {
            wpd.annotationToolUtils.undoKeys(ev);
            return;
        }
        if (ev.key === 'Enter') {
            this._finish();
        } else if (ev.key === 'Escape') {
            this._points = [];
            this._hover = null;
            wpd.annotations.refresh();
        } else if (ev.key === 'Backspace') {
            this._points.pop();
            wpd.annotations.showDraft(this._points.length ? this._draft() : null);
        } else {
            return;
        }
        ev.preventDefault();
    }
};

// Text label: click to place it, or drag from the point of interest to where
// the label goes to add a leader arrow.
wpd.AnnotationTextTool = class extends wpd.AnnotationDragTool {
    constructor() {
        super('text');
    }

    _label(at, target) {
        const style = wpd.annotations.getStyle();
        const obj = wpd.annotationModel.create('text', {
            at: [at.x, at.y],
            text: wpd.gettext('annotation-default-text')
        }, style);
        if (target) {
            obj.target = [target.x, target.y];
        }
        return obj;
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._start == null) {
            return;
        }
        wpd.annotations.showDraft(this._label(imagePos, this._start));
    }

    onMouseUp(ev, pos, imagePos) {
        if (this._start == null) {
            return;
        }
        const start = this._start;
        this._start = null;
        const dragged = Math.hypot(imagePos.x - start.x, imagePos.y - start.y) >= wpd.annotationToolUtils.tol(10);
        wpd.annotations.add(dragged ? this._label(imagePos, start) : this._label(start, null));
        wpd.annotations.editText();
    }
};

// One click places a numbered callout, a panel letter or a scale bar.
wpd.AnnotationClickTool = class extends wpd.AnnotationDragTool {
    constructor(kind) {
        super(kind);
    }

    onMouseDown() {}

    onMouseUp() {}

    onMouseClick(ev, pos, imagePos) {
        const M = wpd.annotationModel;
        const style = wpd.annotations.getStyle();
        const objects = wpd.annotations.getObjects();
        if (this._kind === 'callout') {
            wpd.annotations.add(M.create('callout', {
                at: [imagePos.x, imagePos.y],
                text: M.nextCalloutNumber(objects)
            }, style));
        } else if (this._kind === 'panel') {
            const obj = M.create('text', {
                at: [imagePos.x, imagePos.y],
                text: M.nextPanelLabel(objects, style.panelStyle),
                bold: true,
                panel: true
            }, Object.assign({}, style, {
                size: style.size * 1.5
            }));
            wpd.annotations.add(obj);
        } else if (this._kind === 'datalabel') {
            const U = wpd.annotationToolUtils;
            const pt = wpd.annotations.nearestDataPoint(imagePos.x, imagePos.y, U.tol(12));
            if (pt == null) {
                wpd.messagePopup.show(wpd.gettext('annotation-type-datalabel'), wpd.gettext('annotation-datalabel-none'));
                return;
            }
            const size = Math.max(8, style.size * 0.7);
            wpd.annotations.add(M.create('text', {
                at: [pt.x + U.tol(14), pt.y - U.tol(14) - size],
                text: '',
                target: [pt.x, pt.y],
                data: {
                    ds: pt.ds,
                    i: pt.i,
                    show: style.show || 'xy',
                    digits: style.digits || 3
                }
            }, Object.assign({}, style, {
                size: size
            })));
        } else if (this._kind === 'scalebar') {
            const axes = wpd.annotations.scaleAxes();
            if (axes.length === 0) {
                wpd.messagePopup.show(wpd.gettext('annotation-scale-bar'), wpd.gettext('annotation-no-scale'));
                return;
            }
            const a = axes[axes.length - 1];
            const cal = a.calibration;
            const pxPerUnit = Math.hypot(cal.getPoint(1).px - cal.getPoint(0).px,
                cal.getPoint(1).py - cal.getPoint(0).py) / a.getScaleLength();
            const width = wpd.graphicsWidget.getImageSize().width;
            const length = M.niceLength(pxPerUnit, width, 0.2);
            // keep the bar on the image
            const x = Math.max(0, Math.min(imagePos.x, width - length * pxPerUnit - style.size * 0.5));
            wpd.annotations.add(M.create('scalebar', {
                at: [x, imagePos.y],
                length: length,
                unit: a.getUnits(),
                axes: a.name,
                labelPos: style.labelPos
            }, style));
        }
    }
};

// Pen: click for corner nodes, press and drag for smooth (curved) nodes.
// A click on the first node closes the path; double-click or Enter ends an
// open one. Backspace removes the last node, Esc cancels, Shift keeps
// 45° steps from the previous node.
wpd.AnnotationPenTool = class extends wpd.AnnotationDragTool {
    constructor() {
        super('pen');
        this._nodes = [];
        this._dragging = false;
        this._hover = null;
    }

    onMouseDown(ev, pos, imagePos) {
        const U = wpd.annotationToolUtils;
        if (ev.detail >= 2) {
            // the double-click's first click already placed the last node
            this._finish(false);
            return;
        }
        let p = U.snapPoint(imagePos, ev);
        const first = this._nodes[0];
        if (first && this._nodes.length > 1 &&
            Math.hypot(p.x - first.p[0], p.y - first.p[1]) < U.tol(8)) {
            this._finish(true);
            return;
        }
        const last = this._nodes[this._nodes.length - 1];
        if (last && ev.shiftKey) {
            p = U.constrain({
                x: last.p[0],
                y: last.p[1]
            }, p, 'line', true);
        }
        this._nodes.push({
            p: [p.x, p.y]
        });
        this._dragging = true;
        this._draw();
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._nodes.length === 0) {
            return;
        }
        const node = this._nodes[this._nodes.length - 1];
        if (this._dragging) {
            const dx = imagePos.x - node.p[0],
                dy = imagePos.y - node.p[1];
            if (Math.hypot(dx, dy) >= wpd.annotationToolUtils.tol(3)) {
                node.o = [imagePos.x, imagePos.y];
                node.i = [node.p[0] - dx, node.p[1] - dy];
                node.s = true;
            }
        } else {
            this._hover = wpd.annotationToolUtils.snapPoint(imagePos, ev);
        }
        this._draw();
    }

    onMouseUp() {
        this._dragging = false;
    }

    _path(withHover) {
        const nodes = JSON.parse(JSON.stringify(this._nodes));
        if (withHover && this._hover && !this._dragging) {
            nodes.push({
                p: [this._hover.x, this._hover.y]
            });
        }
        const style = wpd.annotations.getStyle();
        return wpd.annotationModel.create('path', {
            n: nodes,
            closed: false,
            head: 'none'
        }, Object.assign({}, style, {
            fill: null
        }));
    }

    _draw() {
        wpd.annotations.showDraft(this._path(true));
    }

    _finish(closed) {
        const nodes = this._nodes;
        this._nodes = [];
        this._hover = null;
        this._dragging = false;
        wpd.annotationToolUtils.clearGuides();
        if (nodes.length < 2) {
            wpd.annotations.refresh();
            return;
        }
        const style = wpd.annotations.getStyle();
        wpd.annotations.add(wpd.annotationModel.create('path', {
            n: nodes,
            closed: closed,
            head: 'none'
        }, Object.assign({}, style, {
            fill: closed ? style.fill : null
        })));
    }

    onKeyDown(ev) {
        if (this._nodes.length === 0) {
            wpd.annotationToolUtils.undoKeys(ev);
            return;
        }
        if (ev.key === 'Enter') {
            this._finish(false);
        } else if (ev.key === 'Escape') {
            this._nodes = [];
            this._hover = null;
            wpd.annotationToolUtils.clearGuides();
            wpd.annotations.refresh();
        } else if (ev.key === 'Backspace') {
            this._nodes.pop();
            if (this._nodes.length) {
                this._draw();
            } else {
                wpd.annotations.refresh();
            }
        } else {
            return;
        }
        ev.preventDefault();
    }
};

// Freehand: the stroke is simplified and smoothed into a Bézier path;
// ending near the start closes it.
wpd.AnnotationPencilTool = class extends wpd.AnnotationDragTool {
    constructor() {
        super('pencil');
        this._pts = null;
    }

    onMouseDown(ev, pos, imagePos) {
        this._pts = [
            [imagePos.x, imagePos.y]
        ];
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._pts == null) {
            return;
        }
        const last = this._pts[this._pts.length - 1];
        if (Math.hypot(imagePos.x - last[0], imagePos.y - last[1]) >= wpd.annotationToolUtils.tol(1)) {
            this._pts.push([imagePos.x, imagePos.y]);
            const style = wpd.annotations.getStyle();
            wpd.annotations.showDraft(wpd.annotationModel.create('line', {
                p: this._pts.length > 1 ? this._pts : this._pts.concat(this._pts),
                head: 'none'
            }, Object.assign({}, style, {
                head: 'none'
            })));
        }
    }

    onMouseUp(ev, pos, imagePos) {
        const pts = this._pts;
        this._pts = null;
        if (pts == null) {
            return;
        }
        const obj = wpd.AnnotationPencilTool.toPath(pts, wpd.annotationToolUtils.tol(2.5),
            wpd.annotationToolUtils.tol(8), wpd.annotations.getStyle());
        if (obj == null) {
            wpd.annotations.refresh();
            return;
        }
        wpd.annotations.add(obj);
    }

    // stroke points -> smooth path (null if too short)
    static toPath(pts, tol, closeTol, style) {
        const M = wpd.annotationModel;
        let simple = M.simplify(pts, tol);
        if (simple.length < 2 || M.bounds({
                type: 'polygon',
                p: simple
            }).width + M.bounds({
                type: 'polygon',
                p: simple
            }).height < 2 * tol) {
            return null;
        }
        const first = simple[0],
            last = simple[simple.length - 1];
        const closed = simple.length > 3 && Math.hypot(last[0] - first[0], last[1] - first[1]) < closeTol;
        if (closed) {
            simple = simple.slice(0, -1);
        }
        return M.create('path', {
            n: M.smoothPath(simple, closed),
            closed: closed,
            head: 'none'
        }, Object.assign({}, style, {
            fill: closed ? style.fill : null
        }));
    }
};

// Split segment k of a path at t (de Casteljau): a node is inserted.
wpd.annotationToolUtils.splitPath = function(obj, k, t) {
    const o = JSON.parse(JSON.stringify(obj));
    const n = o.n;
    const a = n[k],
        b = n[(k + 1) % n.length];
    const p0 = a.p,
        c0 = a.o || a.p,
        c1 = b.i || b.p,
        p1 = b.p;
    const lerp = (u, v) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
    const q0 = lerp(p0, c0),
        q1 = lerp(c0, c1),
        q2 = lerp(c1, p1);
    const r0 = lerp(q0, q1),
        r1 = lerp(q1, q2);
    const m = lerp(r0, r1);
    const curved = a.o || b.i;
    const node = {
        p: m
    };
    if (curved) {
        a.o = q0;
        b.i = q2;
        node.i = r0;
        node.o = r1;
        node.s = true;
    }
    n.splice(k + 1, 0, node);
    return o;
};

// Nearest point on a path's outline: {k (segment), t, d (distance)}.
wpd.annotationToolUtils.nearestOnPath = function(obj, x, y) {
    const segs = wpd.annotationModel.pathSegments(obj);
    let best = {
        k: -1,
        t: 0,
        d: Infinity
    };
    segs.forEach((s, k) => {
        for (let j = 0; j <= 40; j++) {
            const t = j / 40,
                u = 1 - t;
            const px = u * u * u * s[0][0] + 3 * u * u * t * s[1][0] + 3 * u * t * t * s[2][0] + t * t * t * s[3][0];
            const py = u * u * u * s[0][1] + 3 * u * u * t * s[1][1] + 3 * u * t * t * s[2][1] + t * t * t * s[3][1];
            const d = Math.hypot(px - x, py - y);
            if (d < best.d) {
                best = {
                    k: k,
                    t: t,
                    d: d
                };
            }
        }
    });
    return best;
};

// Select (click; Shift or Ctrl adds or removes), select with a band (drag
// on empty space), move the selection (drag or arrow keys, snapping to the
// page and other objects; Alt: no snapping), resize from the corners,
// edit path nodes (drag nodes and control points; double-click a node to
// make it a corner or smooth, double-click the outline to add a node; Del
// with a node picked removes it) and delete.
wpd.AnnotationSelectTool = class {
    // Ctrl/Cmd shortcuts (undo, select all, duplicate) come to this tool
    get handlesModifierKeys() {
        return true;
    }

    constructor() {
        this._drag = null;
        this._node = null; // {index, k}: the path node last picked
    }

    onAttach() {}

    onRemove() {
        document.getElementById('graphicsContainer').style.cursor = '';
        wpd.annotationToolUtils.clearGuides();
    }

    _handleAt(imagePos) {
        const i = wpd.annotations.getSelected();
        if (i < 0 || wpd.annotations.getSelection().length !== 1) {
            return null;
        }
        const tol = wpd.annotationToolUtils.tol(7);
        const o = wpd.annotations.getObjects()[i];
        for (const h of wpd.annotationView.handles(o)) {
            if (Math.abs(h.x - imagePos.x) <= tol && Math.abs(h.y - imagePos.y) <= tol) {
                return h;
            }
        }
        return null;
    }

    onMouseDown(ev, pos, imagePos) {
        const A = wpd.annotations;
        const objects = A.getObjects();
        const handle = this._handleAt(imagePos);
        const before = JSON.parse(JSON.stringify(objects));
        if (handle != null) {
            const index = A.getSelected();
            this._node = handle.kind === 'node' ? {
                index: index,
                k: handle.k
            } : this._node;
            this._drag = {
                mode: 'handle',
                index: index,
                handle: handle,
                start: imagePos,
                original: JSON.parse(JSON.stringify(objects[index])),
                box: wpd.annotationView.getBounds(objects[index]),
                before: before,
                moved: false
            };
            return;
        }
        this._node = null;
        const index = wpd.annotationModel.findAt(objects, imagePos.x, imagePos.y,
            wpd.annotationToolUtils.tol(5), wpd.annotationView.opts());
        const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
        if (index < 0) {
            if (!additive) {
                A.select(-1);
            }
            this._drag = {
                mode: 'band',
                start: imagePos,
                base: additive ? A.getSelection() : [],
                moved: false
            };
            return;
        }
        const hit = objects[index];
        if (!additive && hit.type === 'inset' && !wpd.annotationModel.insidePolygon(imagePos.x, imagePos.y, hit.p) &&
            wpd.annotationModel.insetSourceHit(hit, imagePos.x, imagePos.y, wpd.annotationToolUtils.tol(5))) {
            // dragging the source box moves only it
            A.select(index);
            this._drag = {
                mode: 'handle',
                index: index,
                handle: {
                    kind: 'smove'
                },
                start: imagePos,
                original: JSON.parse(JSON.stringify(hit)),
                before: before,
                moved: false
            };
            return;
        }
        if (additive) {
            A.toggleSelect(index);
            if (A.getSelection().indexOf(index) < 0) {
                this._drag = null;
                return;
            }
        } else if (A.getSelection().indexOf(index) < 0) {
            A.select(index);
        }
        const sel = A.getSelection();
        const boxes = sel.map(i => wpd.annotationView.getBounds(objects[i]));
        const x0 = Math.min.apply(null, boxes.map(b => b.x)),
            y0 = Math.min.apply(null, boxes.map(b => b.y));
        this._drag = {
            mode: 'move',
            sel: sel,
            originals: sel.map(i => JSON.parse(JSON.stringify(objects[i]))),
            box: {
                x: x0,
                y: y0,
                width: Math.max.apply(null, boxes.map(b => b.x + b.width)) - x0,
                height: Math.max.apply(null, boxes.map(b => b.y + b.height)) - y0
            },
            targets: wpd.annotationToolUtils.snapTargets(new Set(sel)),
            start: imagePos,
            before: before,
            moved: false
        };
    }

    // a path node, or one of its control points, moved to `q`
    _dragNode(ev, imagePos) {
        const d = this._drag;
        const U = wpd.annotationToolUtils;
        const o = JSON.parse(JSON.stringify(d.original));
        const node = o.n[d.handle.k];
        const orig = d.original.n[d.handle.k];
        if (d.handle.kind === 'node') {
            const q = U.snapPoint(imagePos, ev, new Set([d.index]));
            const dx = q.x - orig.p[0],
                dy = q.y - orig.p[1];
            node.p = [q.x, q.y];
            if (orig.i) {
                node.i = [orig.i[0] + dx, orig.i[1] + dy];
            }
            if (orig.o) {
                node.o = [orig.o[0] + dx, orig.o[1] + dy];
            }
            return o;
        }
        const key = d.handle.kind === 'in' ? 'i' : 'o',
            other = key === 'i' ? 'o' : 'i';
        node[key] = [imagePos.x, imagePos.y];
        if (ev.altKey) {
            // Alt breaks the curve at this node
            delete node.s;
        } else if (orig.s && orig[other]) {
            // smooth: the other control point stays opposite, at its length
            const vx = imagePos.x - orig.p[0],
                vy = imagePos.y - orig.p[1];
            const len = Math.hypot(vx, vy),
                olen = Math.hypot(orig[other][0] - orig.p[0], orig[other][1] - orig.p[1]);
            if (len > 1e-9) {
                node[other] = [orig.p[0] - vx / len * olen, orig.p[1] - vy / len * olen];
            }
        }
        return o;
    }

    _dragged(ev, imagePos) {
        const d = this._drag;
        const M = wpd.annotationModel;
        const o = d.original;
        const kind = d.handle.kind;
        if (kind === 'node' || kind === 'in' || kind === 'out') {
            return this._dragNode(ev, imagePos);
        }
        const copy = JSON.parse(JSON.stringify(o));
        if (o.type === 'bracket') {
            return this._dragBracket(ev, imagePos, copy);
        }
        if (o.type === 'inset' && kind[0] === 's') {
            return this._dragInsetSource(ev, imagePos, copy);
        }
        if (kind === 'p0' || kind === 'p1') {
            const k = kind === 'p0' ? 0 : 1;
            const other = o.p[1 - k];
            const snapped = wpd.annotationToolUtils.snapPoint(imagePos, ev, new Set([d.index]));
            const q = wpd.annotationToolUtils.constrain({
                x: other[0],
                y: other[1]
            }, snapped, 'line', ev.shiftKey);
            copy.p[k] = [q.x, q.y];
            return copy;
        }
        if (kind === 'target') {
            copy.target = [imagePos.x, imagePos.y];
            return copy;
        }
        // corner: the opposite corner stays put
        const b = d.box;
        const fixed = {
            nw: [b.x + b.width, b.y + b.height],
            ne: [b.x, b.y + b.height],
            se: [b.x, b.y],
            sw: [b.x + b.width, b.y]
        } [kind];
        imagePos = wpd.annotationToolUtils.snapPoint(imagePos, ev, new Set([d.index]));
        let q = wpd.annotationToolUtils.constrain({
            x: fixed[0],
            y: fixed[1]
        }, imagePos, 'box', ev.shiftKey && o.type !== 'image');
        if (o.type === 'image' && !ev.shiftKey) {
            // pictures keep their aspect ratio (Shift frees it): the pointer
            // is projected onto the diagonal from the fixed corner
            const dx = d.handle.x - fixed[0],
                dy = d.handle.y - fixed[1];
            const s = Math.max(0.01, ((imagePos.x - fixed[0]) * dx + (imagePos.y - fixed[1]) * dy) /
                (dx * dx + dy * dy));
            q = {
                x: fixed[0] + dx * s,
                y: fixed[1] + dy * s
            };
        }
        const to = {
            x: Math.min(fixed[0], q.x),
            y: Math.min(fixed[1], q.y),
            width: Math.max(1, Math.abs(q.x - fixed[0])),
            height: Math.max(1, Math.abs(q.y - fixed[1]))
        };
        return M.fitTo(o, b, to);
    }

    // bracket ends slide along the bracket; the 'drop' handle sets the
    // tick length
    _dragBracket(ev, imagePos, copy) {
        const d = this._drag;
        const o = d.original;
        const geo = wpd.annotationModel.bracketGeometry(o);
        const [p0, p1] = o.p;
        const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
        const u = [(p1[0] - p0[0]) / len, (p1[1] - p0[1]) / len];
        if (d.handle.kind === 'drop') {
            const n = geo.normal;
            copy.drop = Math.max(0, (p0[0] - imagePos.x) * n[0] + (p0[1] - imagePos.y) * n[1]);
            return copy;
        }
        const k = d.handle.kind === 'p0' ? 0 : 1;
        const other = o.p[1 - k];
        const q = wpd.annotationToolUtils.snapPoint(imagePos, ev, new Set([d.index]));
        const t = (q.x - other[0]) * u[0] + (q.y - other[1]) * u[1];
        // keep p0 before p1 (the label's side stays the same)
        const lim = wpd.annotationToolUtils.tol(4);
        const tt = k === 1 ? Math.max(lim, t) : Math.min(-lim, t);
        copy.p[k] = [other[0] + u[0] * tt, other[1] + u[1] * tt];
        return copy;
    }

    // an inset's source box: moved ('smove') or resized from a corner
    _dragInsetSource(ev, imagePos, copy) {
        const d = this._drag;
        const o = d.original;
        if (d.handle.kind === 'smove') {
            const dx = imagePos.x - d.start.x,
                dy = imagePos.y - d.start.y;
            copy.s = o.s.map(p => [p[0] + dx, p[1] + dy]);
            return copy;
        }
        const sb = wpd.annotationModel.bounds({
            type: 'polygon',
            p: o.s
        });
        const fixed = {
            snw: [sb.x + sb.width, sb.y + sb.height],
            sne: [sb.x, sb.y + sb.height],
            sse: [sb.x, sb.y],
            ssw: [sb.x + sb.width, sb.y]
        } [d.handle.kind];
        const minSize = wpd.annotationToolUtils.tol(4);
        const x0 = Math.min(fixed[0], imagePos.x),
            y0 = Math.min(fixed[1], imagePos.y);
        const w = Math.max(minSize, Math.abs(imagePos.x - fixed[0])),
            h = Math.max(minSize, Math.abs(imagePos.y - fixed[1]));
        copy.s = [
            [x0, y0],
            [x0 + w, y0],
            [x0 + w, y0 + h],
            [x0, y0 + h]
        ];
        return copy;
    }

    onMouseMove(ev, pos, imagePos) {
        const d = this._drag;
        if (d == null) {
            const $c = ev.target;
            const handle = this._handleAt(imagePos);
            const over = handle != null ? true : wpd.annotationModel.findAt(wpd.annotations.getObjects(),
                imagePos.x, imagePos.y, wpd.annotationToolUtils.tol(5), wpd.annotationView.opts()) >= 0;
            $c.style.cursor = handle ? 'crosshair' : (over ? 'move' : 'default');
            return;
        }
        if (!d.moved && Math.hypot(imagePos.x - d.start.x, imagePos.y - d.start.y) <
            wpd.annotationToolUtils.tol(2)) {
            return;
        }
        d.moved = true;
        if (d.mode === 'band') {
            wpd.annotationView.setOverlay({
                band: this._band(imagePos)
            });
        } else if (d.mode === 'move') {
            let dx = imagePos.x - d.start.x,
                dy = imagePos.y - d.start.y;
            let guides = [];
            if (!ev.altKey) {
                const s = wpd.annotationToolUtils.snapBox({
                    x: d.box.x + dx,
                    y: d.box.y + dy,
                    width: d.box.width,
                    height: d.box.height
                }, d.targets);
                dx += s.dx;
                dy += s.dy;
                guides = s.guides;
            }
            const objects = wpd.annotations.getObjects().slice();
            d.sel.forEach((i, k) => {
                objects[i] = wpd.annotationModel.translate(d.originals[k], dx, dy);
            });
            wpd.annotations.setObjects(objects);
            wpd.annotationView.setOverlay({
                guides: guides
            });
        } else {
            wpd.annotations.preview(d.index, this._dragged(ev, imagePos));
        }
    }

    _band(imagePos) {
        const s = this._drag.start;
        return {
            x: Math.min(s.x, imagePos.x),
            y: Math.min(s.y, imagePos.y),
            width: Math.abs(imagePos.x - s.x),
            height: Math.abs(imagePos.y - s.y)
        };
    }

    onMouseUp(ev, pos, imagePos) {
        const d = this._drag;
        if (d != null && d.mode === 'band' && d.moved) {
            // objects entirely inside the band
            const b = this._band(imagePos);
            const inside = [];
            wpd.annotations.getObjects().forEach((o, i) => {
                if (o.hidden || o.locked) {
                    return;
                }
                const ob = wpd.annotationView.getBounds(o);
                if (ob.x >= b.x && ob.y >= b.y && ob.x + ob.width <= b.x + b.width &&
                    ob.y + ob.height <= b.y + b.height) {
                    inside.push(i);
                }
            });
            this._drag = null;
            wpd.annotationView.setOverlay(null);
            wpd.annotations.setSelection(d.base.concat(inside));
            return;
        }
        this._finishDrag();
    }

    onDocumentMouseUp() {
        this._finishDrag();
    }

    _finishDrag() {
        const d = this._drag;
        this._drag = null;
        wpd.annotationToolUtils.clearGuides();
        if (d != null && d.moved && d.mode !== 'band') {
            wpd.annotations.commit(d.before);
        }
    }

    onMouseClick(ev, pos, imagePos) {
        if (ev.detail !== 2) {
            return;
        }
        const A = wpd.annotations;
        const i = A.getSelected();
        const o = i >= 0 ? A.getObjects()[i] : null;
        if (o && (o.type === 'text' || o.type === 'callout')) {
            A.editText();
            return;
        }
        if (o && o.type === 'path' && imagePos) {
            const U = wpd.annotationToolUtils;
            const handle = this._handleAt(imagePos);
            if (handle && handle.kind === 'node') {
                // corner <-> smooth
                const copy = JSON.parse(JSON.stringify(o));
                const nd = copy.n[handle.k];
                if (nd.i || nd.o) {
                    delete nd.i;
                    delete nd.o;
                    delete nd.s;
                } else {
                    const n = copy.n;
                    const prev = n[(handle.k - 1 + n.length) % n.length].p,
                        next = n[(handle.k + 1) % n.length].p;
                    const tx = (next[0] - prev[0]) / 6,
                        ty = (next[1] - prev[1]) / 6;
                    nd.i = [nd.p[0] - tx, nd.p[1] - ty];
                    nd.o = [nd.p[0] + tx, nd.p[1] + ty];
                    nd.s = true;
                }
                A.update(i, copy);
                return;
            }
            const near = U.nearestOnPath(o, imagePos.x, imagePos.y);
            if (near.k >= 0 && near.d <= U.tol(6) && near.t > 0.02 && near.t < 0.98) {
                A.update(i, U.splitPath(o, near.k, near.t));
            }
        }
    }

    onKeyDown(ev) {
        if (wpd.annotationToolUtils.undoKeys(ev)) {
            return;
        }
        const A = wpd.annotations;
        if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'a' || ev.key === 'A')) {
            const objects = A.getObjects();
            A.setSelection(objects.map((o, i) => i).filter(i => !objects[i].locked && !objects[i].hidden));
            ev.preventDefault();
            ev.stopPropagation();
            return;
        }
        const sel = A.getSelection();
        if (sel.length === 0) {
            return;
        }
        const step = wpd.annotationToolUtils.tol(ev.shiftKey ? 10 : 1);
        const moves = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step]
        };
        if (ev.key === 'Delete' || ev.key === 'Backspace') {
            const nd = this._node;
            const o = nd && sel.length === 1 && sel[0] === nd.index ? A.getObjects()[nd.index] : null;
            if (o && o.type === 'path' && o.n.length > 2 && nd.k < o.n.length) {
                const copy = JSON.parse(JSON.stringify(o));
                copy.n.splice(nd.k, 1);
                this._node = null;
                A.update(nd.index, copy);
            } else {
                A.deleteSelected();
            }
        } else if (ev.key === 'Escape') {
            A.select(-1);
        } else if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'd' || ev.key === 'D')) {
            A.duplicateSelected();
        } else if (moves[ev.key]) {
            const changes = {};
            for (const i of sel) {
                changes[i] = wpd.annotationModel.translate(A.getObjects()[i], moves[ev.key][0], moves[ev.key][1]);
            }
            A.updateMany(changes);
        } else {
            return;
        }
        ev.preventDefault();
        ev.stopPropagation();
    }
};
