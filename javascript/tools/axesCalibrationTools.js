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

wpd.AxesCornersTool = class extends wpd.Tool {
    constructor(calibration, reloadTool) {
        super();
        this.pointCount = 0,
            this._calibration = calibration,
            this.isCapturingCorners = true;
        this.reloadTool = reloadTool;
        this._isGrabbing = false;
        this._grabPtIndex = -1;
        if (reloadTool) {
            this.pointCount = this._calibration.maxPointCount;
            this.isCapturingCorners = false;
        } else {
            this.pointCount = 0;
            this.isCapturingCorners = true;
            wpd.graphicsWidget.resetData();
        }
    }

    // clicks that add calibration points snap to the feature under them
    get snapsClicks() {
        return this.isCapturingCorners === true;
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._calibration.getCount() != this._calibration.maxPointCount) {
            return;
        }
        const ptIndex = this._calibration.findNearestPoint(imagePos.x, imagePos.y);
        if (ptIndex >= 0) {
            ev.target.style.cursor = this._isGrabbing ? "grabbing" : "grab";
        } else {
            ev.target.style.cursor = "crosshair";
        }

        if (this._isGrabbing) {
            // move this calibration point to the mouse location
            this._calibration.changePointPx(this._grabPtIndex, imagePos.x, imagePos.y);
            wpd.graphicsWidget.forceHandlerRepaint();
        }
    }

    onMouseDown(ev, pos, imagePos) {
        if (this._calibration.getCount() != this._calibration.maxPointCount) {
            return;
        }
        const ptIndex = this._calibration.findNearestPoint(imagePos.x, imagePos.y);
        if (ptIndex >= 0) {
            this._isGrabbing = true;
            this._grabPtIndex = ptIndex;
            this._calibration.unselectAll();
            this._calibration.selectPoint(ptIndex);
        }
    }

    onMouseUp(ev, pos, imagePos) {
        if (this._isGrabbing) {
            wpd.alignAxes.pointPlaced(this._grabPtIndex);
        }
        this._isGrabbing = false;
    }

    onMouseClick(ev, pos, imagePos) {
        if (this.isCapturingCorners) {
            this.pointCount = this.pointCount + 1;

            this._calibration.addPoint(imagePos.x, imagePos.y, 0, 0);
            this._calibration.unselectAll();
            this._calibration.selectPoint(this.pointCount - 1);
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.alignAxes.pointPlaced(this.pointCount - 1);

            if (this.pointCount === this._calibration.maxPointCount) {
                this.isCapturingCorners = false;
                wpd.alignAxes.calibrationCompleted();
            }
            wpd.graphicsWidget.updateZoomOnEvent(ev);
        } else {
            this._calibration.unselectAll();
            // cal.selectNearestPoint(imagePos.x,
            // imagePos.y, 15.0/wpd.graphicsWidget.getZoomRatio());
            this._calibration.selectNearestPoint(imagePos.x, imagePos.y);
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.graphicsWidget.updateZoomOnEvent(ev);
        }
    }

    onKeyDown(ev) {
        if (this._calibration.getSelectedPoints().length === 0) {
            return;
        }

        const selPoint = this._calibration.getPoint(this._calibration.getSelectedPoints()[0]);
        const moved = wpd.toolUtils.nudge(ev, selPoint.px, selPoint.py);
        if (moved == null) {
            return;
        }
        const {
            x,
            y
        } = moved;
        this._calibration.changePointPx(this._calibration.getSelectedPoints()[0], x, y);
        wpd.alignAxes.pointPlaced(this._calibration.getSelectedPoints()[0]);
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.graphicsWidget.updateZoomToImagePosn(x, y);
        ev.preventDefault();
        ev.stopPropagation();
    }
};

wpd.AlignmentCornersRepainter = class {
    constructor(calibration, axesTypeString) {
        this._calibration = calibration;
        this.painterName = 'AlignmentCornersReptainer';
        this._axesTypeString = axesTypeString;
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        this.onRedraw();
    }

    onRedraw() {
        if (this._calibration == null) {
            return;
        }

        this.drawAxes();

        for (let i = 0; i < this._calibration.getCount(); i++) {
            const imagePos = this._calibration.getPoint(i);
            const imagePx = {
                x: imagePos.px,
                y: imagePos.py
            };

            let fillStyle = "rgba(200,0,0,1)";
            if (this._calibration.isPointSelected(i)) {
                fillStyle = "rgba(0,200,0,1)";
            }

            wpd.graphicsHelper.drawPoint(imagePx, fillStyle, this._calibration.labels[i],
                this._calibration.labelPositions[i]);
        }
    }

    drawAxes() {
        // one axes per panel: the panels outlined, the one being calibrated
        // in orange, each with its number
        const panels = this._calibration.panels;
        if (panels != null) {
            panels.list.forEach((p, k) => {
                // around the panel and its tick labels, clear of its lines
                const r = wpd.plotFrame.labelRegion(p.rect);
                const current = k === panels.index;
                wpd.graphicsHelper.drawPolyline([{
                    x: r.x0,
                    y: r.y0
                }, {
                    x: r.x1,
                    y: r.y0
                }, {
                    x: r.x1,
                    y: r.y1
                }, {
                    x: r.x0,
                    y: r.y1
                }], current ? 'rgba(255,120,0,0.9)' : 'rgba(0,120,200,0.6)', current ? 2.5 : 1.5, true, current ? null : [6, 4]);
                wpd.graphicsHelper.drawLabel({
                    x: r.x1 - 12,
                    y: r.y0 + 12
                }, String(k + 1), current ? 'rgba(220,90,0,1)' : 'rgba(0,100,180,1)');
            });
        }
        // a broken XY axes being edited: where its parts meet and their ticks
        const brokenAxes = this._calibration.breakAxes;
        if (brokenAxes != null && brokenAxes.hasBreaks()) {
            for (const line of brokenAxes.getBreakLines()) {
                wpd.graphicsHelper.drawPolyline([line.a, line.b], 'rgba(0,120,200,0.7)', 1.5, false, [6, 4]);
            }
            const br = brokenAxes.getBreaks();
            for (const axis of ['x', 'y']) {
                for (const b of br[axis]) {
                    wpd.graphicsHelper.drawPoint(b.p1, 'rgba(0,120,200,1)', String(b.v1), axis === 'x' ? 'N' : 'E');
                    wpd.graphicsHelper.drawPoint(b.p2, 'rgba(0,120,200,1)', String(b.v2), axis === 'x' ? 'N' : 'E');
                }
            }
        }
        if (this._axesTypeString === "xy") {
            if (this._calibration.getCount() === 4) {
                const x1 = this._calibration.getPoint(0);
                const x2 = this._calibration.getPoint(1);
                const y1 = this._calibration.getPoint(2);
                const y2 = this._calibration.getPoint(3);
                wpd.graphicsHelper.drawLine({
                    x: x1.px,
                    y: x1.py
                }, {
                    x: x2.px,
                    y: x2.py
                }, "rgba(200,0,0,0.3)");
                wpd.graphicsHelper.drawLine({
                    x: y1.px,
                    y: y1.py
                }, {
                    x: y2.px,
                    y: y2.py
                }, "rgba(0,200,0,0.3)");
            }
        }

        if (this._axesTypeString === "bar") {
            if (this._calibration.getCount() === 2) {
                const p1 = this._calibration.getPoint(0);
                const p2 = this._calibration.getPoint(1);
                wpd.graphicsHelper.drawLine({
                    x: p1.px,
                    y: p1.py
                }, {
                    x: p2.px,
                    y: p2.py
                }, "rgba(200,0,0,0.3)");
            }
        }

        if (this._axesTypeString === "radar" && this._calibration.getCount() === 2) {
            // the spokes (their number from the sidebar) and the ring through
            // the tips
            const axes = new wpd.RadarAxes();
            if (axes.calibrate(this._calibration, this._calibration.radarOptions || {})) {
                const c = axes.getCenter(),
                    n = axes.getSpokeCount(),
                    tips = [];
                for (let k = 0; k < n; k++) {
                    const t = axes.dataToPixel(k + 1, axes.rangeOf(k)[1]);
                    tips.push(t);
                    wpd.graphicsHelper.drawLine(c, t, k === 0 ? "rgba(200,0,0,0.6)" : "rgba(200,0,0,0.35)");
                }
                wpd.graphicsHelper.drawPolyline(tips, "rgba(200,0,0,0.35)", 1.5, true);
            }
        }

        if (this._axesTypeString === "pie" && this._calibration.getCount() === 2) {
            // the rim through the start, and the start's ray
            const axes = new wpd.PieAxes();
            if (axes.calibrate(this._calibration, true, this._calibration.pieShape)) {
                const pts = [];
                for (let k = 0; k <= 96; k++) {
                    pts.push(axes.dataToPixel(k * 360 / 96, 1));
                }
                wpd.graphicsHelper.drawPolyline(pts, "rgba(200,0,0,0.5)", 2, true);
                const c = this._calibration.getPoint(0),
                    s = this._calibration.getPoint(1);
                wpd.graphicsHelper.drawLine({
                    x: c.px,
                    y: c.py
                }, {
                    x: s.px,
                    y: s.py
                }, "rgba(200,0,0,0.3)");
            }
        }

        if (this._axesTypeString === "map") {
            if (this._calibration.mapPreviewAxes != null && this._calibration.showMapGraticule !== false) {
                this.drawMapGraticule(this._calibration.mapPreviewAxes);
            } else if (this._calibration.getCount() === 2) {
                const p1 = this._calibration.getPoint(0);
                const p2 = this._calibration.getPoint(1);
                wpd.graphicsHelper.drawLine({
                    x: p1.px,
                    y: p1.py
                }, {
                    x: p2.px,
                    y: p2.py
                }, "rgba(200,0,0,0.45)");
            }
        }

        if (this._axesTypeString === "ternary") {
            if (this._calibration.getCount() === 3) {
                const a = this._calibration.getPoint(0);
                const b = this._calibration.getPoint(1);
                const c = this._calibration.getPoint(2);
                wpd.graphicsHelper.drawLine({
                    x: a.px,
                    y: a.py
                }, {
                    x: b.px,
                    y: b.py
                }, "rgba(200,0,0,0.3)");
                wpd.graphicsHelper.drawLine({
                    x: b.px,
                    y: b.py
                }, {
                    x: c.px,
                    y: c.py
                }, "rgba(0,200,0,0.3)");
                wpd.graphicsHelper.drawLine({
                    x: c.px,
                    y: c.py
                }, {
                    x: a.px,
                    y: a.py
                }, "rgba(0,0,200,0.3)");
            }
        }
    }

    drawMapGraticule(axes) {
        let size;
        try {
            size = wpd.graphicsWidget.getImageSize();
        } catch (e) {
            return;
        }
        if (size == null || !(size.width > 0 && size.height > 0)) {
            return;
        }
        const W = size.width,
            H = size.height;
        const maxJump = Math.max(W, H) * 0.35;
        const margin = Math.max(W, H) * 0.15;

        // Sample image grid + GCPs to determine visible geographic bounds
        const lons = [],
            lats = [];
        for (let r = 0; r <= 6; r++) {
            for (let c = 0; c <= 6; c++) {
                const ll = axes.pixelToData(W * c / 6, H * r / 6);
                if (Number.isFinite(ll[0]) && Number.isFinite(ll[1])) {
                    lons.push(ll[0]);
                    lats.push(ll[1]);
                }
            }
        }
        if (lons.length < 2) {
            return;
        }

        // Circular mean for longitude unwrapping
        let sc = 0,
            ss = 0;
        for (const lon of lons) {
            sc += Math.cos(lon * Math.PI / 180);
            ss += Math.sin(lon * Math.PI / 180);
        }
        const refLon = Math.atan2(ss, sc) * 180 / Math.PI;
        let minLon = Infinity,
            maxLon = -Infinity,
            minLat = Infinity,
            maxLat = -Infinity;
        for (let i = 0; i < lons.length; i++) {
            const uLon = refLon + wpd.mapProjections.wrapDeltaLon(lons[i] - refLon);
            if (uLon < minLon) minLon = uLon;
            if (uLon > maxLon) maxLon = uLon;
            if (lats[i] < minLat) minLat = lats[i];
            if (lats[i] > maxLat) maxLat = lats[i];
        }
        if (maxLon - minLon > 320) {
            minLon = -180;
            maxLon = 180;
        }
        minLat = Math.max(-88, minLat);
        maxLat = Math.min(88, maxLat);

        const pickStep = (span) => {
            const steps = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 20, 30, 45];
            for (const s of steps) {
                if (span / s <= 10) {
                    return s;
                }
            }
            return 45;
        };
        const lonStep = pickStep(Math.max(0.05, maxLon - minLon));
        const latStep = pickStep(Math.max(0.05, maxLat - minLat));
        const fmtDeg = (v, pos, neg) => {
            const a = Math.abs(v);
            const s = a < 1 ? a.toFixed(2).replace(/0+$/, '').replace(/\.$/, '') :
                (Math.abs(a - Math.round(a)) < 1e-6 ? String(Math.round(a)) : a.toFixed(1));
            return a < 1e-6 ? '0°' : s + '°' + (v >= 0 ? pos : neg);
        };

        const strokeCurve = (samples, label) => {
            let seg = [];
            let labelPt = null;
            const flush = () => {
                if (seg.length >= 2) {
                    wpd.graphicsHelper.drawPolyline(seg, 'rgba(0, 115, 230, 0.5)', 1.2, false);
                }
                seg = [];
            };
            for (const [lon, lat] of samples) {
                const pt = axes.dataToPixel(lon, lat);
                if (pt == null || !Number.isFinite(pt.x) || !Number.isFinite(pt.y) ||
                    pt.x < -margin || pt.x > W + margin || pt.y < -margin || pt.y > H + margin) {
                    flush();
                    continue;
                }
                if (seg.length > 0) {
                    const prev = seg[seg.length - 1];
                    if (Math.hypot(pt.x - prev.x, pt.y - prev.y) > maxJump) {
                        flush();
                    }
                }
                seg.push(pt);
                if (labelPt == null && pt.x > 16 && pt.x < W - 40 && pt.y > 16 && pt.y < H - 16) {
                    labelPt = pt;
                }
            }
            flush();
            if (label != null && labelPt != null) {
                wpd.graphicsHelper.drawLabel({
                    x: labelPt.x + 4,
                    y: labelPt.y - 4
                }, label, 'rgba(0, 95, 200, 0.85)');
            }
        };

        // Parallels
        const latStart = Math.ceil(minLat / latStep) * latStep;
        for (let lat = latStart; lat <= maxLat + 1e-6; lat += latStep) {
            if (Math.abs(lat) > 89) continue;
            const samples = [];
            const steps = 48;
            for (let k = 0; k <= steps; k++) {
                const lon = wpd.mapProjections.wrapLonDeg(minLon + (maxLon - minLon) * (k / steps));
                samples.push([lon, lat]);
            }
            strokeCurve(samples, fmtDeg(lat, 'N', 'S'));
        }

        // Meridians
        const lonStart = Math.ceil(minLon / lonStep) * lonStep;
        for (let uLon = lonStart; uLon <= maxLon + 1e-6; uLon += lonStep) {
            const lon = wpd.mapProjections.wrapLonDeg(uLon);
            const samples = [];
            const steps = 48;
            for (let k = 0; k <= steps; k++) {
                const lat = minLat + (maxLat - minLat) * (k / steps);
                samples.push([lon, lat]);
            }
            strokeCurve(samples, fmtDeg(lon, 'E', 'W'));
        }
    }
};

wpd.CircularChartRecorderAlignmentRepainter = class {
    _calibration = null;
    painterName = 'CircularChartRecorderAlignmentRepainter';

    constructor(calibration) {
        this._calibration = calibration;
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        this.onRedraw();
    }

    onRedraw() {
        if (this._calibration == null) {
            return;
        }
        for (let i = 0; i < this._calibration.getCount(); i++) {
            const imagePos = this._calibration.getPoint(i);
            const imagePx = {
                x: imagePos.px,
                y: imagePos.py
            };

            let fillStyle = "rgba(200,0,0,1)";
            if (this._calibration.isPointSelected(i)) {
                fillStyle = "rgba(0,200,0,1)";
            }
            wpd.graphicsHelper.drawPoint(imagePx, fillStyle, this._calibration.labels[i], this._calibration.labelPositions[i]);
        }

        // draw chart and pen circles
        if (this._calibration.getCount() == 5) {
            const cp = [];
            for (let i = 0; i < 5; i++) {
                cp.push(this._calibration.getPoint(i));
            }
            const penArcPts = [
                [cp[0].px, cp[0].py],
                [cp[1].px, cp[1].py],
                [cp[2].px, cp[2].py]
            ];
            const chartPts = [
                [cp[2].px, cp[2].py],
                [cp[3].px, cp[3].py],
                [cp[4].px, cp[4].py]
            ];
            const penCircle = wpd.getCircleFrom3Pts(penArcPts);
            const chartCircle = wpd.getCircleFrom3Pts(chartPts);
            wpd.graphicsHelper.drawCircle(penCircle, "rgba(0,200,0,0.5)");
            wpd.graphicsHelper.drawCircle(chartCircle, "rgba(200,0,0,1)");
        }
    }
};
