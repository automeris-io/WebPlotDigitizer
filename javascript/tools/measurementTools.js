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
        return px * (window.devicePixelRatio || 1) / wpd.graphicsWidget.getZoomRatio();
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

wpd.AddMeasurementTool = class {
    constructor(mode) {
        this._mode = mode;
        this._plist = [];
        this._hover = null;
    }

    // measurement points snap to the feature under the click
    snapsClicks() {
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
            ctx.beginPath();
            ctx.fillStyle = 'rgb(200, 0, 0)';
            ctx.arc(p.x, p.y, 3 * this._dpr, 0, 2 * Math.PI);
            ctx.fill();
        }
        ctx.restore();
    }

    // an angle being placed: its arc at the vertex and its value
    _drawDraftAngle(ctx, all) {
        const [a, v, b] = all;
        const t1 = Math.atan2(a.y - v.y, a.x - v.x);
        const t2 = Math.atan2(b.y - v.y, b.x - v.x);
        ctx.setLineDash([]);
        ctx.lineWidth = this._dpr;
        ctx.beginPath();
        ctx.arc(v.x, v.y, 15 * this._dpr, t1, t2, true);
        ctx.stroke();
        // as wpd.AngleMeasurement.getAngle (image px)
        const p = this._plist;
        const ang1 = wpd.taninverse(-(this._hover.y - p[3]), this._hover.x - p[2]);
        const ang2 = wpd.taninverse(-(p[1] - p[3]), p[0] - p[2]);
        let ang = 180 * (ang1 - ang2) / Math.PI;
        ang = ang < 0 ? ang + 360 : ang;
        const lab = ang.toFixed(2) + '°';
        ctx.font = (14 * this._dpr) + 'px sans-serif';
        const w = ctx.measureText(lab).width;
        const lx = v.x + 10 * this._dpr,
            ly = v.y + 15 * this._dpr;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.fillRect(lx - 5 * this._dpr, ly - 15 * this._dpr, w + 10 * this._dpr, 20 * this._dpr);
        ctx.fillStyle = 'rgb(200, 0, 0)';
        ctx.fillText(lab, lx, ly);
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
wpd.DeleteMeasurementTool = class {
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
        const $c = document.getElementById('topCanvas');
        if ($c) {
            $c.style.cursor = '';
        }
    }
};

// Select a point of any measurement and drag it (or nudge it with the arrow
// keys); Delete removes its measurement.
wpd.AdjustMeasurementTool = class {
    constructor() {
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
            wpd.graphicsWidget.resetData();
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.graphicsWidget.updateZoomToImagePosn(imagePos.x, imagePos.y);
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
        const stepSize = ev.shiftKey === true ? 5 / wpd.graphicsWidget.getZoomRatio() :
            0.5 / wpd.graphicsWidget.getZoomRatio();
        const pointPx = sel.ms.getPointAt(sel.connectionIndex, sel.pointIndex);

        // rotate to current rotation
        const currentRotation = wpd.graphicsWidget.getRotation();
        let {
            x,
            y
        } = wpd.graphicsWidget.getRotatedCoordinates(0, currentRotation, pointPx.x, pointPx.y);

        if (wpd.keyCodes.isUp(ev.keyCode)) {
            y = y - stepSize;
        } else if (wpd.keyCodes.isDown(ev.keyCode)) {
            y = y + stepSize;
        } else if (wpd.keyCodes.isLeft(ev.keyCode)) {
            x = x - stepSize;
        } else if (wpd.keyCodes.isRight(ev.keyCode)) {
            x = x + stepSize;
        } else {
            return;
        }

        // rotate back to original rotation
        ({
            x,
            y
        } = wpd.graphicsWidget.getRotatedCoordinates(currentRotation, 0, x, y));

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

    _drawLine(sx0, sy0, sx1, sy1, ix0, iy0, ix1, iy1) {
        const c = this._ctx;
        c.dataCtx.beginPath();
        c.dataCtx.strokeStyle = "rgba(255, 255, 255, 0.8)";
        c.dataCtx.lineWidth = 3.5 * this._dpr;
        c.dataCtx.moveTo(sx0, sy0);
        c.dataCtx.lineTo(sx1, sy1);
        c.dataCtx.stroke();
        c.dataCtx.beginPath();
        c.dataCtx.strokeStyle = "rgb(0,0,10)";
        c.dataCtx.lineWidth = 1.5 * this._dpr;
        c.dataCtx.moveTo(sx0, sy0);
        c.dataCtx.lineTo(sx1, sy1);
        c.dataCtx.stroke();
        c.dataCtx.lineWidth = 1;

        c.oriDataCtx.beginPath();
        c.oriDataCtx.strokeStyle = "rgb(0,0,10)";
        c.oriDataCtx.moveTo(ix0, iy0);
        c.oriDataCtx.lineTo(ix1, iy1);
        c.oriDataCtx.stroke();
    }

    _drawPoint(sx, sy, ix, iy, isSelected) {
        const fill = isSelected ? "rgb(0, 200, 0)" : "rgb(200, 0, 0)";
        const c = this._ctx;
        c.dataCtx.beginPath();
        c.dataCtx.fillStyle = "rgba(255, 255, 255, 0.9)";
        c.dataCtx.arc(sx, sy, 5 * this._dpr, 0, 2.0 * Math.PI, true);
        c.dataCtx.fill();
        c.dataCtx.beginPath();
        c.dataCtx.fillStyle = fill;
        c.dataCtx.arc(sx, sy, 3.5 * this._dpr, 0, 2.0 * Math.PI, true);
        c.dataCtx.fill();

        c.oriDataCtx.beginPath();
        c.oriDataCtx.fillStyle = fill;
        c.oriDataCtx.arc(ix, iy, 3, 0, 2.0 * Math.PI, true);
        c.oriDataCtx.fill();
    }

    _drawArc(sx, sy, ix, iy, theta1, theta2) {
        this._ctx.dataCtx.beginPath();
        this._ctx.dataCtx.strokeStyle = "rgb(0,0,10)";
        this._ctx.dataCtx.lineWidth = this._dpr;
        this._ctx.dataCtx.arc(sx, sy, 15 * this._dpr, theta1, theta2, true);
        this._ctx.dataCtx.stroke();
        this._ctx.dataCtx.lineWidth = 1;

        this._ctx.oriDataCtx.beginPath();
        this._ctx.oriDataCtx.strokeStyle = "rgb(0,0,10)";
        this._ctx.oriDataCtx.arc(ix, iy, 15, theta1, theta2, true);
        this._ctx.oriDataCtx.stroke();
    }

    _drawLabel(sx, sy, ix, iy, lab) {
        sx = parseInt(sx, 10);
        sy = parseInt(sy, 10);
        ix = parseInt(ix, 10);
        iy = parseInt(iy, 10);

        this._ctx.dataCtx.font = (14 * this._dpr) + "px sans-serif";
        let labelWidth = this._ctx.dataCtx.measureText(lab).width;
        this._ctx.dataCtx.fillStyle = "rgba(255, 255, 255, 0.8)";
        this._ctx.dataCtx.fillRect(sx - 5 * this._dpr, sy - 15 * this._dpr,
            labelWidth + 10 * this._dpr, 20 * this._dpr);
        this._ctx.dataCtx.fillStyle = "rgb(200, 0, 0)";
        this._ctx.dataCtx.fillText(lab, sx, sy);

        this._ctx.oriDataCtx.font = "14px sans-serif";
        labelWidth = this._ctx.oriDataCtx.measureText(lab).width;
        this._ctx.oriDataCtx.fillStyle = "rgba(255, 255, 255, 0.7)";
        this._ctx.oriDataCtx.fillRect(ix - 5, iy - 15, labelWidth + 10, 20);
        this._ctx.oriDataCtx.fillStyle = "rgb(200, 0, 0)";
        this._ctx.oriDataCtx.fillText(lab, ix, iy);
    }

    _label(mode, ms, i) {
        const d = wpd.measurement.describe(mode, ms, i);
        return d.name + ': ' + d.value;
    }

    _drawDistances(mode) {
        const distData = mode.getData();
        for (let conni = 0; conni < distData.connectionCount(); conni++) {
            const [x0, y0, x1, y1] = distData.getConnectionAt(conni);
            const spx0 = wpd.graphicsWidget.imageToCanvasPx(x0, y0);
            const spx1 = wpd.graphicsWidget.imageToCanvasPx(x1, y1);
            this._drawLine(spx0.x, spx0.y, spx1.x, spx1.y, x0, y0, x1, y1);
            this._drawPoint(spx0.x, spx0.y, x0, y0, distData.isPointSelected(conni, 0));
            this._drawPoint(spx1.x, spx1.y, x1, y1, distData.isPointSelected(conni, 1));
            this._drawLabel(0.5 * (spx0.x + spx1.x), 0.5 * (spx0.y + spx1.y),
                0.5 * (x0 + x1), 0.5 * (y0 + y1), this._label(mode, distData, conni));
        }
    }

    _drawAngles(mode) {
        const angleData = mode.getData();
        for (let conni = 0; conni < angleData.connectionCount(); conni++) {
            const [x0, y0, x1, y1, x2, y2] = angleData.getConnectionAt(conni);
            const theta1 = Math.atan2((y0 - y1), x0 - x1);
            const theta2 = Math.atan2((y2 - y1), x2 - x1);
            const spx0 = wpd.graphicsWidget.imageToCanvasPx(x0, y0);
            const spx1 = wpd.graphicsWidget.imageToCanvasPx(x1, y1);
            const spx2 = wpd.graphicsWidget.imageToCanvasPx(x2, y2);
            this._drawLine(spx0.x, spx0.y, spx1.x, spx1.y, x0, y0, x1, y1);
            this._drawLine(spx1.x, spx1.y, spx2.x, spx2.y, x1, y1, x2, y2);
            this._drawPoint(spx0.x, spx0.y, x0, y0, angleData.isPointSelected(conni, 0));
            this._drawPoint(spx1.x, spx1.y, x1, y1, angleData.isPointSelected(conni, 1));
            this._drawPoint(spx2.x, spx2.y, x2, y2, angleData.isPointSelected(conni, 2));
            this._drawArc(spx1.x, spx1.y, x1, y1, theta1, theta2);
            this._drawLabel(spx1.x + 10 * this._dpr, spx1.y + 15 * this._dpr, x1 + 10, y1 + 15,
                this._label(mode, angleData, conni));
        }
    }

    _drawPolygons(mode) {
        const connData = mode.getData();
        for (let connIdx = 0; connIdx < connData.connectionCount(); connIdx++) {
            const conn = connData.getConnectionAt(connIdx);
            const n = conn.length / 2;
            let labelx = 0.0,
                labely = 0.0;
            for (let k = 0; k < n; k++) {
                const j = (k + 1) % n;
                if (n < 2 || (n === 2 && j === 0)) {
                    continue;
                }
                const a = wpd.graphicsWidget.imageToCanvasPx(conn[2 * k], conn[2 * k + 1]);
                const b = wpd.graphicsWidget.imageToCanvasPx(conn[2 * j], conn[2 * j + 1]);
                this._drawLine(a.x, a.y, b.x, b.y, conn[2 * k], conn[2 * k + 1], conn[2 * j], conn[2 * j + 1]);
            }
            for (let k = 0; k < n; k++) {
                const px = conn[2 * k],
                    py = conn[2 * k + 1];
                const spx = wpd.graphicsWidget.imageToCanvasPx(px, py);
                this._drawPoint(spx.x, spx.y, px, py, connData.isPointSelected(connIdx, k));
                labelx += px;
                labely += py;
            }
            labelx /= n;
            labely /= n;
            const labelspx = wpd.graphicsWidget.imageToCanvasPx(labelx, labely);
            this._drawLabel(labelspx.x, labelspx.y, labelx, labely, this._label(mode, connData, connIdx));
        }
    }
};
