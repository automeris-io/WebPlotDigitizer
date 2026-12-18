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

// Measurement tools of the Measurements sidebar (wpd.measurement): add a
// distance, angle or area (the tool stays on for the next one), select and
// move points, delete. Keys: A the last kind added, S select, D delete.
wpd.measurementToolUtils = {
    // image px for `px` screen pixels
    tol(px) {
        return wpd.toolUtils.reach(px);
    },

    // nearest point of any kind within `tol`: {mode, ms, connectionIndex, pointIndex} or null
    nearestPoint(x, y, tol) {
        let best = null,
            bestD = tol;
        for (const mode of wpd.measurementModes.all()) {
            const ms = mode.getData();
            if (ms == null) {
                continue;
            }
            for (let ci = 0; ci < ms.connectionCount(); ci++) {
                const c = ms.getConnectionAt(ci);
                for (let pi = 0; pi < c.length; pi += 2) {
                    const d = Math.hypot(c[pi] - x, c[pi + 1] - y);
                    if (d <= bestD) {
                        bestD = d;
                        best = {
                            mode: mode,
                            ms: ms,
                            connectionIndex: ci,
                            pointIndex: pi / 2
                        };
                    }
                }
            }
        }
        return best;
    },

    // nearest item of any kind (its points or lines) within `tol`
    nearestItem(x, y, tol) {
        const seg = (ax, ay, bx, by) => {
            const dx = bx - ax,
                dy = by - ay;
            const L = dx * dx + dy * dy;
            const t = L > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
            return Math.hypot(ax + t * dx - x, ay + t * dy - y);
        };
        let best = null,
            bestD = tol;
        for (const mode of wpd.measurementModes.all()) {
            const ms = mode.getData();
            if (ms == null) {
                continue;
            }
            for (let ci = 0; ci < ms.connectionCount(); ci++) {
                const c = ms.getConnectionAt(ci);
                const n = c.length / 2;
                const closed = mode.connectivity < 0 && n > 2;
                for (let k = 0; k < (closed ? n : n - 1); k++) {
                    const j = (k + 1) % n;
                    const d = seg(c[2 * k], c[2 * k + 1], c[2 * j], c[2 * j + 1]);
                    if (d <= bestD) {
                        bestD = d;
                        best = {
                            mode: mode,
                            ms: ms,
                            connectionIndex: ci
                        };
                    }
                }
            }
        }
        return best;
    }
};

wpd.AddMeasurementTool = class extends wpd.Tool {
    constructor(mode) {
        super();
        this._mode = mode;
        this._plist = [];
        this._hover = null;
    }

    // measurement points snap to the feature under the click
    get snapsClicks() {
        return true;
    }

    _count() {
        return this._plist.length / 2;
    }

    onAttach() {
        this._dpr = window.devicePixelRatio || 1;
    }

    onRemove() {
        wpd.graphicsWidget.resetHover();
    }

    _finish() {
        if (this._mode.connectivity < 0 && this._count() < 3) {
            return false;
        }
        const plist = this._plist;
        this._plist = [];
        this._hover = null;
        wpd.graphicsWidget.resetHover();
        wpd.measurement.addConnection(this._mode, plist);
        return true;
    }

    _cancel() {
        this._plist = [];
        this._hover = null;
        wpd.graphicsWidget.resetHover();
    }

    // the item being drawn, on the hover layer
    _drawDraft() {
        wpd.graphicsWidget.resetHover();
        const ctx = wpd.graphicsWidget.getAllContexts().hoverCtx;
        const pts = [];
        for (let k = 0; k < this._plist.length; k += 2) {
            pts.push(wpd.graphicsWidget.imageToCanvasPx(this._plist[k], this._plist[k + 1]));
        }
        if (pts.length === 0) {
            return;
        }
        // the cursor (image px), the next point
        const all = this._hover ? pts.concat([wpd.graphicsWidget.imageToCanvasPx(this._hover.x, this._hover.y)]) : pts;
        ctx.save();
        ctx.setLineDash([]);
        ctx.lineWidth = 1.5 * this._dpr;
        ctx.strokeStyle = 'rgba(0, 0, 10, 0.9)';
        ctx.beginPath();
        all.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
        if (this._mode.connectivity < 0 && all.length > 2) {
            ctx.setLineDash([4 * this._dpr, 3 * this._dpr]);
            ctx.lineTo(all[0].x, all[0].y);
        }
        ctx.stroke();
        if (this._mode.connectivity === 3 && all.length === 3 && this._hover) {
            this._drawDraftAngle(ctx, all);
        }
        for (const p of pts) {
            wpd.graphicsHelper.shapes.dot(ctx, p, this._dpr, 'rgb(200, 0, 0)', 3);
        }
        ctx.restore();
    }

    // an angle being placed: its arc at the vertex and its value
    _drawDraftAngle(ctx, all) {
        const [a, v, b] = all;
        const t1 = Math.atan2(a.y - v.y, a.x - v.x);
        const t2 = Math.atan2(b.y - v.y, b.x - v.x);
        wpd.graphicsHelper.shapes.arc(ctx, v, this._dpr, 'rgba(0, 0, 10, 0.9)', 15, t1, t2);
        // as wpd.AngleMeasurement.getAngle (image px)
        const p = this._plist;
        const ang1 = wpd.taninverse(-(this._hover.y - p[3]), this._hover.x - p[2]);
        const ang2 = wpd.taninverse(-(p[1] - p[3]), p[0] - p[2]);
        let ang = 180 * (ang1 - ang2) / Math.PI;
        ang = ang < 0 ? ang + 360 : ang;
        const lab = ang.toFixed(2) + '°';
        wpd.graphicsHelper.shapes.tag(ctx, {
            x: v.x + 10 * this._dpr,
            y: v.y + 15 * this._dpr
        }, this._dpr, lab, 'rgb(200, 0, 0)');
    }

    onMouseClick(ev, pos, imagePos) {
        const U = wpd.measurementToolUtils;
        const area = this._mode.connectivity < 0;
        if (area && ev.detail === 2) {
            // double-click ends a polygon (its first click added the point)
            if (!this._finish()) {
                this._drawDraft();
            }
            return;
        }
        if (area && this._count() >= 3 &&
            Math.hypot(imagePos.x - this._plist[0], imagePos.y - this._plist[1]) <= U.tol(8)) {
            // back on the first point: closed
            this._finish();
            return;
        }
        this._plist.push(imagePos.x, imagePos.y);
        this._hover = {
            x: imagePos.x,
            y: imagePos.y
        };
        if (this._count() === this._mode.connectivity) {
            this._finish();
        } else {
            this._drawDraft();
        }
        wpd.graphicsWidget.updateZoomOnEvent(ev);
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._count() >= 1) {
            this._hover = {
                x: imagePos.x,
                y: imagePos.y
            };
            this._drawDraft();
        }
    }

    onKeyDown(ev) {
        if (wpd.keyCodes.isEnter(ev.keyCode) && this._mode.connectivity < 0) {
            this._finish();
        } else if (wpd.keyCodes.isEsc(ev.keyCode)) {
            // a polygon with three corners or more is kept (as Enter)
            if (this._count() === 0) {
                wpd.measurement.setTool('select');
            } else if (!(this._mode.connectivity < 0 && this._finish())) {
                this._cancel();
            }
        } else if (wpd.keyCodes.isBackspace(ev.keyCode) && this._count() > 0) {
            this._plist.splice(this._plist.length - 2, 2);
            this._drawDraft();
        } else if (this._count() === 0 && wpd.measurement.onToolKey(ev)) {
            // switched tools
        } else {
            return;
        }
        ev.preventDefault();
    }
};

// Click a measurement (a point or a line of it) to delete it.
wpd.DeleteMeasurementTool = class extends wpd.Tool {
    onKeyDown(ev) {
        if (wpd.measurement.onToolKey(ev)) {
            ev.preventDefault();
        } else if (wpd.keyCodes.isEsc(ev.keyCode)) {
            wpd.measurement.setTool('select');
        }
    }

    onMouseMove(ev, pos, imagePos) {
        const hit = wpd.measurementToolUtils.nearestItem(imagePos.x, imagePos.y, wpd.measurementToolUtils.tol(8));
        const $c = ev.target;
        if ($c && $c.style) {
            $c.style.cursor = hit ? 'pointer' : '';
        }
    }

    onMouseClick(ev, pos, imagePos) {
        const hit = wpd.measurementToolUtils.nearestItem(imagePos.x, imagePos.y, wpd.measurementToolUtils.tol(8));
        if (hit) {
            wpd.measurement.deleteConnection(hit.mode, hit.connectionIndex);
        }
        wpd.graphicsWidget.updateZoomOnEvent(ev);
    }

    onRemove() {
        const $c = document.getElementById('top-canvas');
        if ($c) {
            $c.style.cursor = '';
        }
    }
};

// Select a point of any measurement and drag it (or nudge it with the arrow
// keys); Delete removes its measurement.
wpd.AdjustMeasurementTool = class extends wpd.Tool {
    constructor() {
        super();
        this._drag = null;
    }

    _selected() {
        for (const mode of wpd.measurementModes.all()) {
            const ms = mode.getData();
            if (ms == null) {
                continue;
            }
            const sel = ms.getSelectedConnectionAndPoint();
            if (sel.connectionIndex >= 0 && sel.pointIndex >= 0 && sel.connectionIndex < ms.connectionCount()) {
                return {
                    mode: mode,
                    ms: ms,
                    connectionIndex: sel.connectionIndex,
                    pointIndex: sel.pointIndex
                };
            }
        }
        return null;
    }

    onMouseDown(ev, pos, imagePos) {
        const hit = wpd.measurementToolUtils.nearestPoint(imagePos.x, imagePos.y, wpd.measurementToolUtils.tol(10));
        wpd.measurement.unselectAll();
        this._drag = null;
        if (hit) {
            const p = hit.ms.getPointAt(hit.connectionIndex, hit.pointIndex);
            hit.ms.selectNearestPoint(p.x, p.y);
            this._drag = hit;
        }
        wpd.measurement.changed(false);
        wpd.graphicsWidget.updateZoomOnEvent(ev);
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._drag) {
            this._drag.ms.setPointAt(this._drag.connectionIndex, this._drag.pointIndex, imagePos.x, imagePos.y);
            // once per frame
            wpd.graphicsWidget.requestHandlerRepaint(true,
                () => wpd.graphicsWidget.updateZoomToImagePosn(imagePos.x, imagePos.y));
        }
    }

    onMouseUp() {
        if (this._drag) {
            this._drag = null;
            wpd.measurement.refresh();
        }
    }

    onMouseOut() {
        this.onMouseUp();
    }

    onKeyDown(ev) {
        if (wpd.measurement.onToolKey(ev)) {
            ev.preventDefault();
            return;
        }
        const sel = this._selected();
        if (sel == null) {
            return;
        }
        if (wpd.keyCodes.isDel(ev.keyCode) || wpd.keyCodes.isBackspace(ev.keyCode)) {
            wpd.measurement.deleteConnection(sel.mode, sel.connectionIndex);
            ev.preventDefault();
            return;
        }
        const pointPx = sel.ms.getPointAt(sel.connectionIndex, sel.pointIndex);
        const moved = wpd.toolUtils.nudge(ev, pointPx.x, pointPx.y);
        if (moved == null) {
            return;
        }
        const {
            x,
            y
        } = moved;
        sel.ms.setPointAt(sel.connectionIndex, sel.pointIndex, x, y);
        wpd.measurement.changed(false);
        wpd.graphicsWidget.updateZoomToImagePosn(x, y);
        ev.preventDefault();
        ev.stopPropagation();
    }
};

// Draws the measurements of every kind on the current image (or of `mode`
// only), each with its name and value.
wpd.MeasurementRepainter = class {
    constructor(mode) {
        this._mode = mode || null;
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._dpr = 1;
        this.painterName = 'measurementRepainter' + (mode ? '-' + mode.name : '');
    }

    onAttach() {
        this._dpr = window.devicePixelRatio;
    }

    onRedraw() {
        const modes = wpd.measurementModes;
        const want = (m) => this._mode == null || this._mode.name === m.name;
        if (want(modes.distance) && modes.distance.getData()) {
            this._drawDistances(modes.distance);
        }
        if (want(modes.angle) && modes.angle.getData()) {
            this._drawAngles(modes.angle);
        }
        if (want(modes.area) && modes.area.getData()) {
            this._drawPolygons(modes.area);
        }
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        this.onRedraw();
    }

    // a measurement's lines, points, angle arcs and label on both data
    // layers (wpd.graphicsHelper.onLayers); pts: image points
    _draw(ms, conni, pts, closed, label, labelAt, arcAt) {
        const shapes = wpd.graphicsHelper.shapes;
        wpd.graphicsHelper.onLayers((ctx, at, s) => {
            const q = pts.map(p => at(p.x, p.y));
            const n = q.length;
            for (let k = 0; k < n - 1 + (closed && n > 2 ? 1 : 0); k++) {
                shapes.line(ctx, q[k], q[(k + 1) % n], s, "rgb(0, 0, 10)", 1.5, true);
            }
            q.forEach((p, k) => {
                shapes.dot(ctx, p, s, ms.isPointSelected(conni, k) ? "rgb(0, 200, 0)" : "rgb(200, 0, 0)", 3.5, true);
            });
            if (arcAt != null) {
                const v = q[arcAt];
                shapes.arc(ctx, v, s, "rgb(0, 0, 10)", 15,
                    Math.atan2(q[0].y - v.y, q[0].x - v.x), Math.atan2(q[2].y - v.y, q[2].x - v.x));
            }
            const l = at(labelAt.x, labelAt.y);
            // angles: the label beside the vertex
            const off = arcAt != null ? 1 : 0;
            shapes.tag(ctx, {
                x: Math.trunc(l.x + off * 10 * s),
                y: Math.trunc(l.y + off * 15 * s)
            }, s, label, "rgb(200, 0, 0)");
        });
    }

    _label(mode, ms, i) {
        const d = wpd.measurement.describe(mode, ms, i);
        return d.name + ': ' + d.value;
    }

    _drawDistances(mode) {
        const ms = mode.getData();
        for (let i = 0; i < ms.connectionCount(); i++) {
            const [x0, y0, x1, y1] = ms.getConnectionAt(i);
            this._draw(ms, i, [{
                x: x0,
                y: y0
            }, {
                x: x1,
                y: y1
            }], false, this._label(mode, ms, i), {
                x: 0.5 * (x0 + x1),
                y: 0.5 * (y0 + y1)
            });
        }
    }

    _drawAngles(mode) {
        const ms = mode.getData();
        for (let i = 0; i < ms.connectionCount(); i++) {
            const c = ms.getConnectionAt(i);
            const pts = [0, 1, 2].map(k => ({
                x: c[2 * k],
                y: c[2 * k + 1]
            }));
            this._draw(ms, i, pts, false, this._label(mode, ms, i), pts[1], 1);
        }
    }

    _drawPolygons(mode) {
        const ms = mode.getData();
        for (let i = 0; i < ms.connectionCount(); i++) {
            const c = ms.getConnectionAt(i);
            const pts = [];
            for (let k = 0; k < c.length / 2; k++) {
                pts.push({
                    x: c[2 * k],
                    y: c[2 * k + 1]
                });
            }
            if (pts.length === 0) {
                continue;
            }
            // the label at the corners' mean
            const mid = {
                x: pts.reduce((t, p) => t + p.x, 0) / pts.length,
                y: pts.reduce((t, p) => t + p.y, 0) / pts.length
            };
            this._draw(ms, i, pts, true, this._label(mode, ms, i), mid);
        }
    }
};
