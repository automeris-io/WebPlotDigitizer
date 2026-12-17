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

var wpd = wpd || {};

// Trace (T) in Manual Extraction: click along a curve; between clicks the
// path follows the ink of the curve's color (wpd.guidedTrace), previewed
// from the last click to the cursor. Enter (or leaving the tool) adds points
// every Step px along the path; Backspace takes back the last click, Esc
// drops the trace.
wpd.GuidedTraceTool = class {
    constructor(axes, dataset) {
        this._axes = axes;
        this._dataset = dataset;
        this._clicks = [];
        this._segments = [];
        this._preview = null;
        this._cm = null;
        this._wire = null;
        this._frame = null;
        this._dpr = window.devicePixelRatio || 1;
    }

    onAttach() {
        document.getElementById('trace-button').classList.add('pressed-button');
        document.getElementById('trace-controls').hidden = false;
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(this._axes, this._dataset));
    }

    onRemove() {
        this.finish();
        document.getElementById('trace-button').classList.remove('pressed-button');
        document.getElementById('trace-controls').hidden = true;
        if (this._frame != null) {
            cancelAnimationFrame(this._frame);
        }
        wpd.graphicsWidget.resetHover();
    }

    // the curve's color from the first click: the palette color of the
    // pixels around it, nearest ones counting most
    _coverageAt(x, y) {
        const imageData = wpd.graphicsWidget.getImageData();
        const palette = wpd.appData.getPlotData().getTopColors() || wpd.colorAnalyzer.getPalette(imageData);
        let pick = wpd.guidedTrace.colorAt(imageData, palette, x, y);
        if (pick == null) {
            pick = {
                color: wpd.colorAnalyzer.sampleColor(imageData, Math.floor(x), Math.floor(y)),
                distance: 60
            };
        }
        this._color = pick;
        const paper = palette.find((c) => c.kind === 'background');
        return wpd.guidedTrace.coverage(imageData, pick.color, pick.distance, paper ? [paper.r, paper.g, paper.b] : null);
    }

    onMouseClick(ev, pos, imagePos) {
        if (this._cm == null) {
            this._cm = this._coverageAt(imagePos.x, imagePos.y);
        }
        const p = wpd.guidedTrace.snap(this._cm, imagePos.x, imagePos.y);
        if (this._clicks.length > 0) {
            const last = this._clicks[this._clicks.length - 1];
            const seg = (this._wire && this._wire.pathTo(p[0], p[1])) || wpd.guidedTrace.shortestPath(this._cm, last, p);
            this._segments.push(seg || [last, p]);
        }
        this._clicks.push(p);
        this._wire = wpd.guidedTrace.wireAround(this._cm, p, 200);
        this._preview = null;
        this.onRedraw();
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._wire == null) {
            return;
        }
        this._preview = this._wire.pathTo(imagePos.x, imagePos.y) || [this._clicks[this._clicks.length - 1],
            [Math.floor(imagePos.x), Math.floor(imagePos.y)]
        ];
        if (this._frame == null) {
            this._frame = requestAnimationFrame(() => {
                this._frame = null;
                this.onRedraw();
            });
        }
    }

    onKeyDown(ev) {
        if (wpd.keyCodes.isEnter(ev.keyCode)) {
            this.finish();
            ev.preventDefault();
        } else if (wpd.keyCodes.isEsc(ev.keyCode)) {
            this._reset();
            ev.preventDefault();
        } else if (wpd.keyCodes.isBackspace(ev.keyCode)) {
            this._clicks.pop();
            this._segments.pop();
            const last = this._clicks[this._clicks.length - 1];
            if (last == null) {
                this._reset();
                ev.preventDefault();
                return;
            }
            this._wire = wpd.guidedTrace.wireAround(this._cm, last, 200);
            this._preview = null;
            this.onRedraw();
            ev.preventDefault();
        } else if (wpd.acquireData.isToolSwitchKey(ev.keyCode)) {
            wpd.acquireData.switchToolOnKeyPress(String.fromCharCode(ev.keyCode).toLowerCase());
        }
    }

    // a new trace picks its curve's color again from its first click
    _reset() {
        this._clicks = [];
        this._segments = [];
        this._preview = null;
        this._wire = null;
        this._cm = null;
        this._color = null;
        this.onRedraw();
    }

    // the points along the trace go into the dataset (placed by hand: a run
    // of an algorithm keeps them)
    finish() {
        if (this._segments.length === 0) {
            this._reset();
            return;
        }
        let path = [];
        this._segments.forEach((seg, i) => {
            path = path.concat(i > 0 ? seg.slice(1) : seg);
        });
        const $step = document.getElementById('trace-step');
        const step = Math.max(1, parseFloat($step && $step.value) || 10);
        const pts = wpd.guidedTrace.resample(wpd.guidedTrace.centerline(this._cm, path), step);
        for (const [x, y] of pts) {
            this._dataset.setManual(this._dataset.addPixel(x, y), true);
        }
        this._reset();
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(this._dataset.getCount());
        wpd.events.dispatch("wpd.dataset.point.add", {
            axes: this._axes,
            dataset: this._dataset,
            index: this._dataset.getCount() - 1
        });
    }

    onRedraw() {
        wpd.graphicsWidget.resetHover();
        const ctx = wpd.graphicsWidget.getAllContexts().hoverCtx;
        const dpr = this._dpr;
        const line = (pix, dash) => {
            if (pix == null || pix.length < 2) {
                return;
            }
            ctx.beginPath();
            pix.forEach((p, i) => {
                const c = wpd.graphicsWidget.imageToCanvasPx(p[0] + 0.5, p[1] + 0.5);
                i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y);
            });
            // white under the color, visible on any background
            ctx.setLineDash([]);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
            ctx.lineWidth = 4 * dpr;
            ctx.stroke();
            ctx.setLineDash(dash ? [5 * dpr, 4 * dpr] : []);
            ctx.strokeStyle = 'rgb(0, 160, 80)';
            ctx.lineWidth = 2 * dpr;
            ctx.stroke();
            ctx.setLineDash([]);
        };
        ctx.save();
        this._segments.forEach(seg => line(seg, false));
        line(this._preview, true);
        for (const p of this._clicks) {
            const c = wpd.graphicsWidget.imageToCanvasPx(p[0] + 0.5, p[1] + 0.5);
            ctx.fillStyle = 'rgb(255, 255, 255)';
            ctx.strokeStyle = 'rgb(0, 160, 80)';
            ctx.lineWidth = 1.5 * dpr;
            ctx.beginPath();
            ctx.rect(c.x - 4 * dpr, c.y - 4 * dpr, 8 * dpr, 8 * dpr);
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
    }

    // for tests: the clicks and pending segments
    getState() {
        return {
            clicks: this._clicks.slice(),
            segments: this._segments.length,
            color: this._color
        };
    }
};
