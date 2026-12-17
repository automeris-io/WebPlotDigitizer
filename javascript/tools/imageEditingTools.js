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

wpd.CropTool = class extends wpd.BoundingBoxTool {

    constructor() {
        super();
    }

    onKeyDown(e) {
        let isEsc = wpd.keyCodes.isEsc(e.keyCode);
        let isEnter = wpd.keyCodes.isEnter(e.keyCode);
        if (isEsc || isEnter) {
            this._isDrawing = false;
            wpd.graphicsWidget.resetHover();
        }

        if (isEsc) {
            this._hasCropBox = false;
        }

        if (isEnter && this._hasCropBox) {
            this.apply();
        }

        e.preventDefault();
    }

    apply() {
        if (!this._hasCropBox) {
            return;
        }
        this._hasCropBox = false;
        wpd.imageEditing.crop(this._topImageCorner.x, this._topImageCorner.y,
            this._imagePos.x, this._imagePos.y);
    }
};

// Draw boxes to erase (Clean up > Erase a region): each box is erased when
// the mouse is released.
wpd.EraseTool = class extends wpd.BoundingBoxTool {
    onMouseUp(e, pos, imagePos) {
        if (!this._isDrawing) {
            return;
        }
        this._isDrawing = false;
        this._hasCropBox = false;
        wpd.graphicsWidget.resetHover();
        wpd.imageEditing.eraseBox(this._topImageCorner.x, this._topImageCorner.y, imagePos.x, imagePos.y);
    }

    onKeyDown(e) {
        if (wpd.keyCodes.isEsc(e.keyCode)) {
            this._isDrawing = false;
            wpd.graphicsWidget.resetHover();
            e.preventDefault();
        }
    }
};

// Four draggable corners; Enter straightens the quadrilateral they mark
// into a rectangle (perspective correction).
wpd.PerspectiveTool = class extends wpd.Tool {
    constructor(corners) {
        super();
        const size = wpd.graphicsWidget.getImageSize();
        const mx = size.width * 0.15,
            my = size.height * 0.15;
        this._corners = corners || [
            [mx, my],
            [size.width - mx, my],
            [size.width - mx, size.height - my],
            [mx, size.height - my]
        ];
        this._dragIndex = -1;
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._dpr = window.devicePixelRatio || 1;
    }

    getCorners() {
        return this._corners.map(c => c.slice());
    }

    onAttach() {
        this.onRedraw();
    }

    onRemove() {
        wpd.graphicsWidget.resetHover();
    }

    _hit(pos) {
        let best = -1,
            bestDist = 12;
        this._corners.forEach((c, i) => {
            const s = wpd.graphicsWidget.imageToScreenPx(c[0], c[1]);
            const d = Math.hypot(s.x - pos.x, s.y - pos.y);
            if (d < bestDist) {
                bestDist = d;
                best = i;
            }
        });
        return best;
    }

    onMouseDown(e, pos, imagePos) {
        this._dragIndex = this._hit(pos);
    }

    onMouseMove(e, pos, imagePos) {
        if (this._dragIndex >= 0) {
            const size = wpd.graphicsWidget.getImageSize();
            this._corners[this._dragIndex] = [
                Math.min(size.width, Math.max(0, imagePos.x)),
                Math.min(size.height, Math.max(0, imagePos.y))
            ];
            this.onRedraw();
        }
        e.target.style.cursor = (this._dragIndex >= 0 || this._hit(pos) >= 0) ? 'move' : 'crosshair';
    }

    onMouseUp(e, pos, imagePos) {
        this._dragIndex = -1;
    }

    onDocumentMouseUp(e, pos, imagePos) {
        this._dragIndex = -1;
    }

    onKeyDown(e) {
        if (wpd.keyCodes.isEnter(e.keyCode)) {
            wpd.imageEditing.applyPerspective(this.getCorners());
            e.preventDefault();
        } else if (wpd.keyCodes.isEsc(e.keyCode)) {
            wpd.imageEditing.closePanel();
            wpd.graphicsWidget.removeTool();
            e.preventDefault();
        }
    }

    onRedraw() {
        wpd.graphicsWidget.resetHover();
        const ctx = this._ctx.hoverCtx;
        const pts = this._corners.map(c => wpd.graphicsWidget.imageToCanvasPx(c[0], c[1]));
        ctx.save();
        ctx.lineWidth = this._dpr;
        // outline: white under a dashed dark line, visible on any background
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 3 * this._dpr;
        ctx.beginPath();
        pts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
        ctx.closePath();
        ctx.stroke();
        ctx.strokeStyle = 'rgb(200, 0, 0)';
        ctx.lineWidth = this._dpr;
        ctx.setLineDash([6 * this._dpr, 4 * this._dpr]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgb(255, 0, 0)';
        ctx.strokeStyle = 'rgb(255, 255, 255)';
        for (const p of pts) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 5 * this._dpr, 0, 2 * Math.PI, true);
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
    }
};
