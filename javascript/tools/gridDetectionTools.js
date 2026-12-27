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

// The grid lines found (wpd.gridDetection): those to remove in blue (minor
// ones dotted), those the user keeps dashed in orange.
wpd.GridLinesRepainter = class {
    constructor() {
        this.painterName = 'gridLinesRepainter';
    }

    _draw() {
        const gd = wpd.gridDetection;
        if (gd.getFound() == null) {
            return;
        }
        // kept lines last, over the ones they cross
        const lines = gd.shownLines();
        for (const l of lines.filter((l) => !gd.isKept(l))) {
            if (l.kind === 'minor') {
                wpd.graphicsHelper.drawPolyline(gd.endsOf(l), 'rgba(0, 150, 255, 0.8)', 1.5, false, [2, 3]);
            } else {
                wpd.graphicsHelper.drawPolyline(gd.endsOf(l), 'rgba(0, 150, 255, 0.6)', 2);
            }
        }
        for (const l of lines.filter((l) => gd.isKept(l))) {
            wpd.graphicsHelper.drawPolyline(gd.endsOf(l), 'rgba(255, 140, 0, 0.95)', 3, false, [6, 4]);
        }
    }

    onAttach() {
        wpd.graphicsWidget.resetData();
        this._draw();
    }

    onRedraw() {
        this._draw();
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        this._draw();
    }
};

// Clicks on the outlined grid lines keep them (or remove them again); the
// line under the cursor is highlighted.
wpd.GridLinesTool = class extends wpd.Tool {
    onMouseMove(ev, pos, imagePos) {
        const l = wpd.gridDetection.lineAt(imagePos.x, imagePos.y, wpd.toolUtils.reach(6));
        if (l === this._hover) {
            return;
        }
        this._hover = l;
        wpd.graphicsWidget.resetHover();
        if (l != null) {
            const ctx = wpd.graphicsWidget.getAllContexts().hoverCtx;
            const [a, b] = wpd.gridDetection.endsOf(l).map((p) => wpd.graphicsWidget.imageToCanvasPx(p.x, p.y));
            wpd.graphicsHelper.shapes.line(ctx, a, b, window.devicePixelRatio || 1, 'rgba(255, 140, 0, 0.9)', 5, false);
        }
    }

    onMouseOut() {
        this._hover = null;
        wpd.graphicsWidget.resetHover();
    }

    onMouseClick(ev, pos, imagePos) {
        if (wpd.gridDetection.toggleLineAt(imagePos.x, imagePos.y, wpd.toolUtils.reach(6))) {
            this._hover = undefined;
            this.onMouseMove(ev, pos, imagePos);
        }
    }

    onRemove() {
        wpd.graphicsWidget.resetHover();
    }
};

// TODO: Think of reusing mask.js code here
wpd.GridBoxTool = class extends wpd.Tool {
    constructor() {
        super();
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._isDrawing = false;
        this._topImageCorner = null;
        this._topScreenCorner = null;
        this._moveTimer = null;
        this._screenPos = null;
        this._mouseOutPos = null;
        this._mouseOutImagePos = null;
    }

    _mouseMoveHandler() {
        wpd.graphicsWidget.resetHover();
        const topCanvasCorner = wpd.graphicsWidget.screenToCanvasPx(
            this._topScreenCorner.x, this._topScreenCorner.y);
        const canvasPos = wpd.graphicsWidget.screenToCanvasPx(
            this._screenPos.x, this._screenPos.y);
        this._ctx.hoverCtx.strokeStyle = "rgb(0,0,0)";
        this._ctx.hoverCtx.strokeRect(topCanvasCorner.x, topCanvasCorner.y,
            canvasPos.x - topCanvasCorner.x,
            canvasPos.y - topCanvasCorner.y);
    }

    _mouseUpHandler(ev, pos, imagePos) {
        if (this._isDrawing === false) {
            return;
        }
        clearTimeout(this._moveTimer);
        this._isDrawing = false;
        wpd.graphicsWidget.resetHover();
        const topCanvasCorner = wpd.graphicsWidget.screenToCanvasPx(
            this._topScreenCorner.x, this._topScreenCorner.y);
        const canvasPos = wpd.graphicsWidget.screenToCanvasPx(pos.x, pos.y);
        this._ctx.dataCtx.fillStyle = "rgba(255,255,0,0.8)";
        this._ctx.dataCtx.fillRect(topCanvasCorner.x, topCanvasCorner.y,
            canvasPos.x - topCanvasCorner.x, canvasPos.y - topCanvasCorner.y);
        this._ctx.oriDataCtx.fillStyle = "rgba(255,255,0,0.8)";
        this._ctx.oriDataCtx.fillRect(this._topImageCorner.x, this._topImageCorner.y,
            imagePos.x - this._topImageCorner.x,
            imagePos.y - this._topImageCorner.y);
    }

    onAttach() {
        wpd.graphicsWidget.setRepainter(new wpd.GridMaskPainter());
        document.getElementById('grid-mask-box').classList.add('pressed-button');
        document.getElementById('grid-mask-view').classList.add('pressed-button');
    }

    onMouseDown(ev, pos, imagePos) {
        if (this._isDrawing === true)
            return;
        this._isDrawing = true;
        this._topImageCorner = imagePos;
        this._topScreenCorner = pos;
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._isDrawing === false)
            return;
        this._screenPos = pos;
        clearTimeout(this._moveTimer);
        this._moveTimer = setTimeout(() => this._mouseMoveHandler(), 2);
    }

    onMouseOut(ev, pos, imagePos) {
        if (this._isDrawing === true) {
            clearTimeout(this._moveTimer);
            this._mouseOutPos = pos;
            this._mouseOutImagePos = imagePos;
        }
    }

    onDocumentMouseUp(ev, pos, imagePos) {
        if (this._mouseOutPos != null && this._mouseOutImagePos != null) {
            this._mouseUpHandler(ev, this._mouseOutPos, this._mouseOutImagePos);
        } else {
            this._mouseUpHandler(ev, pos, imagePos);
        }
        this._mouseOutPos = null;
        this._mouseOutImagePos = null;
    }

    onMouseUp(ev, pos, imagePos) {
        this._mouseUpHandler(ev, pos, imagePos);
    }

    onRemove() {
        document.getElementById('grid-mask-box').classList.remove('pressed-button');
        document.getElementById('grid-mask-view').classList.remove('pressed-button');
        wpd.gridDetection.grabMask();
    }
};

wpd.GridViewMaskTool = class extends wpd.Tool {
    onAttach() {
        wpd.graphicsWidget.setRepainter(new wpd.GridMaskPainter());
        document.getElementById('grid-mask-view').classList.add('pressed-button');
    }

    onRemove() {
        document.getElementById('grid-mask-view').classList.remove('pressed-button');
        wpd.gridDetection.grabMask();
    }
};

wpd.GridMaskPainter = class {
    constructor() {
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._autoDetector = wpd.appData.getPlotData().getGridDetectionData();
        this.painterName = 'gridMaskPainter';
        this.preventGrab = false;
    }

    _painter() {
        if (this._autoDetector.gridMask.pixels == null ||
            this._autoDetector.gridMask.pixels.size === 0) {
            return;
        }

        const imageSize = wpd.graphicsWidget.getImageSize();
        const imgData = this._ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);

        for (const imgIndex of this._autoDetector.gridMask.pixels) {
            imgData.data[imgIndex * 4] = 255;
            imgData.data[imgIndex * 4 + 1] = 255;
            imgData.data[imgIndex * 4 + 2] = 0;
            imgData.data[imgIndex * 4 + 3] = 200;
        }

        this._ctx.oriDataCtx.putImageData(imgData, 0, 0);
        wpd.graphicsWidget.copyImageDataLayerToScreen();
    }

    onRedraw() {
        // the mask as drawn so far, except while the layers are being cleared
        // to show it (it would read back as empty, as in MaskPainter)
        if (!this.preventGrab) {
            wpd.gridDetection.grabMask();
        }
        this._painter();
    }

    onAttach() {
        this.preventGrab = true;
        wpd.graphicsWidget.resetData();
        this.preventGrab = false;
        this._painter();
    }
};
