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
        }
        return null;
    }
};

// Draws a shape by dragging from corner to corner (or end to end).
wpd.AnnotationDragTool = class {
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
        this._start = imagePos;
    }

    _current(ev, imagePos) {
        const U = wpd.annotationToolUtils;
        const end = U.constrain(this._start, imagePos, this._kind, ev.shiftKey);
        return U.shape(this._kind, this._start, end, wpd.annotations.getStyle());
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._start == null) {
            return;
        }
        wpd.annotations.showDraft(this._current(ev, imagePos));
    }

    onMouseUp(ev, pos, imagePos) {
        if (this._start == null) {
            return;
        }
        const start = this._start;
        this._start = null;
        const d = Math.hypot(imagePos.x - start.x, imagePos.y - start.y);
        if (d < wpd.annotationToolUtils.tol(4)) {
            wpd.annotations.refresh();
            return;
        }
        this._start = start;
        const obj = this._current(ev, imagePos);
        this._start = null;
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

// Select, move (drag or arrow keys), resize (handles) and delete.
wpd.AnnotationSelectTool = class {
    constructor() {
        this._drag = null;
    }

    onAttach() {}

    onRemove() {
        document.getElementById('graphicsContainer').style.cursor = '';
    }

    _handleAt(imagePos) {
        const i = wpd.annotations.getSelected();
        if (i < 0) {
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
        const objects = wpd.annotations.getObjects();
        let handle = this._handleAt(imagePos);
        let index = wpd.annotations.getSelected();
        if (handle == null) {
            index = wpd.annotationModel.findAt(objects, imagePos.x, imagePos.y,
                wpd.annotationToolUtils.tol(5), wpd.annotationView.opts());
            if (index !== wpd.annotations.getSelected()) {
                wpd.annotations.select(index);
            }
        }
        if (index < 0) {
            this._drag = null;
            return;
        }
        const o = objects[index];
        this._drag = {
            index: index,
            handle: handle,
            start: imagePos,
            original: JSON.parse(JSON.stringify(o)),
            box: wpd.annotationView.getBounds(o),
            before: JSON.parse(JSON.stringify(objects)),
            moved: false
        };
    }

    _dragged(ev, imagePos) {
        const d = this._drag;
        const M = wpd.annotationModel;
        const dx = imagePos.x - d.start.x,
            dy = imagePos.y - d.start.y;
        const o = d.original;
        if (d.handle == null) {
            return M.translate(o, dx, dy);
        }
        const kind = d.handle.kind;
        const copy = JSON.parse(JSON.stringify(o));
        if (kind === 'p0' || kind === 'p1') {
            const k = kind === 'p0' ? 0 : 1;
            const other = o.p[1 - k];
            const q = wpd.annotationToolUtils.constrain({
                x: other[0],
                y: other[1]
            }, imagePos, 'line', ev.shiftKey);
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

    onMouseMove(ev, pos, imagePos) {
        if (this._drag == null) {
            const $c = ev.target;
            const handle = this._handleAt(imagePos);
            const over = handle != null ? true : wpd.annotationModel.findAt(wpd.annotations.getObjects(),
                imagePos.x, imagePos.y, wpd.annotationToolUtils.tol(5), wpd.annotationView.opts()) >= 0;
            $c.style.cursor = handle ? 'crosshair' : (over ? 'move' : 'default');
            return;
        }
        if (!this._drag.moved && Math.hypot(imagePos.x - this._drag.start.x,
                imagePos.y - this._drag.start.y) < wpd.annotationToolUtils.tol(2)) {
            return;
        }
        this._drag.moved = true;
        wpd.annotations.preview(this._drag.index, this._dragged(ev, imagePos));
    }

    onMouseUp(ev, pos, imagePos) {
        this._finishDrag();
    }

    onDocumentMouseUp() {
        this._finishDrag();
    }

    _finishDrag() {
        const d = this._drag;
        this._drag = null;
        if (d != null && d.moved) {
            wpd.annotations.commit(d.before);
        }
    }

    onMouseClick(ev) {
        if (ev.detail === 2) {
            const i = wpd.annotations.getSelected();
            const o = i >= 0 ? wpd.annotations.getObjects()[i] : null;
            if (o && (o.type === 'text' || o.type === 'callout')) {
                wpd.annotations.editText();
            }
        }
    }

    onKeyDown(ev) {
        if (wpd.annotationToolUtils.undoKeys(ev)) {
            return;
        }
        const i = wpd.annotations.getSelected();
        if (i < 0) {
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
            wpd.annotations.deleteSelected();
        } else if (ev.key === 'Escape') {
            wpd.annotations.select(-1);
        } else if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'd' || ev.key === 'D')) {
            wpd.annotations.duplicateSelected();
        } else if (moves[ev.key]) {
            const o = wpd.annotations.getObjects()[i];
            wpd.annotations.update(i, wpd.annotationModel.translate(o, moves[ev.key][0], moves[ev.key][1]));
        } else {
            return;
        }
        ev.preventDefault();
        ev.stopPropagation();
    }
};
