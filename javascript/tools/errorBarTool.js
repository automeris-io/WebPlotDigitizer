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

// Error Bars (B) in Manual Extraction: click a point to find its error bar
// (wpd.errorBarFinder: the stem to its cap or end), Find All for every point
// of the dataset, drag an end to move it, Delete removes the selected
// point's error bar. Ends are kept on the points (Dataset.setErrorBar).
wpd.ErrorBarTool = class {
    constructor(axes, dataset) {
        this._axes = axes;
        this._dataset = dataset;
        this._drag = null;
        this._dragged = false;
    }

    // the value axis' direction: 'y' (vertical error bars) or 'x'
    static defaultDirection(axes) {
        if (axes instanceof wpd.BarAxes) {
            return axes.calculateOrientation().axes === 'Y' ? 'y' : 'x';
        }
        return 'y';
    }

    static isSupported(axes) {
        return axes instanceof wpd.XYAxes || axes instanceof wpd.BarAxes || axes instanceof wpd.ImageAxes ||
            axes instanceof wpd.MapAxes;
    }

    onAttach() {
        document.getElementById('error-bar-button').classList.add('pressed-button');
        document.getElementById('error-bar-controls').hidden = false;
        const $dir = document.getElementById('error-bar-direction');
        const dirs = this._dataset.errorBarDirections();
        $dir.value = dirs.length > 0 ? dirs[0] : wpd.ErrorBarTool.defaultDirection(this._axes);
        this.status('');
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(this._axes, this._dataset));
    }

    onRemove() {
        document.getElementById('error-bar-button').classList.remove('pressed-button');
        document.getElementById('error-bar-controls').hidden = true;
        this._dataset.unselectAll();
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    direction() {
        return document.getElementById('error-bar-direction').value === 'x' ? 'x' : 'y';
    }

    status(text) {
        document.getElementById('error-bar-status').textContent = text;
    }

    // image pixels per 8 screen pixels
    _reach(px) {
        return px / wpd.graphicsWidget.getZoomRatio();
    }

    // find the error bar at point i; true if found
    findAt(i, imageData, paper) {
        const p = this._dataset.getPixel(i);
        const dir = this.direction();
        const res = wpd.errorBarFinder.find(imageData, p.x, p.y, {
            dir: dir,
            paper: paper
        });
        if (res == null) {
            return false;
        }
        this._dataset.setErrorBar(i, dir, res.ends);
        return true;
    }

    findAll() {
        const n = this._dataset.getCount();
        if (n === 0) {
            return;
        }
        const imageData = wpd.graphicsWidget.getImageData();
        const paper = wpd.pieFinder.paperColor(imageData);
        let found = 0;
        for (let i = 0; i < n; i++) {
            if (this.findAt(i, imageData, paper)) {
                found++;
            }
        }
        this.status(wpd.gettext('error-bars-found').replace('{found}', found).replace('{total}', n));
        this._changed();
    }

    _changed() {
        wpd.graphicsWidget.forceHandlerRepaint();
        if (wpd.annotations && wpd.annotations.dataChanged) {
            wpd.annotations.dataChanged();
        }
    }

    // the error bar end under the cursor: {index, dir, end}
    _endAt(x, y) {
        const reach = this._reach(8);
        let best = null,
            bestD = reach;
        for (let i = 0; i < this._dataset.getCount(); i++) {
            for (const dir of ['y', 'x']) {
                const ends = this._dataset.getErrorBar(i, dir);
                if (ends == null) {
                    continue;
                }
                ends.forEach((e, k) => {
                    const d = Math.hypot(e.x - x, e.y - y);
                    if (d < bestD) {
                        bestD = d;
                        best = {
                            index: i,
                            dir: dir,
                            end: k
                        };
                    }
                });
            }
        }
        return best;
    }

    onMouseDown(ev, pos, imagePos) {
        this._dragged = false;
        this._drag = this._endAt(imagePos.x, imagePos.y);
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._drag == null) {
            return;
        }
        const d = this._drag;
        const ends = this._dataset.getErrorBar(d.index, d.dir).map(e => Object.assign({}, e));
        // along the stem only
        if (d.dir === 'y') {
            ends[d.end].y = imagePos.y;
        } else {
            ends[d.end].x = imagePos.x;
        }
        delete ends[d.end].mirrored;
        this._dataset.setErrorBar(d.index, d.dir, ends);
        this._dataset.selectPixel(d.index);
        this._dragged = true;
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    onMouseUp() {
        if (this._drag != null && this._dragged) {
            this._changed();
        }
        this._drag = null;
    }

    onMouseClick(ev, pos, imagePos) {
        if (this._dragged) {
            this._dragged = false;
            return;
        }
        const i = this._dataset.findNearestPixel(imagePos.x, imagePos.y, this._reach(15));
        if (i < 0) {
            return;
        }
        this._dataset.unselectAll();
        this._dataset.selectPixel(i);
        if (this.findAt(i, wpd.graphicsWidget.getImageData())) {
            this.status('');
        } else {
            this.status(wpd.gettext('error-bar-none'));
        }
        this._changed();
    }

    onKeyDown(ev) {
        const sel = this._dataset.getSelectedPixels();
        if ((wpd.keyCodes.isDel(ev.keyCode) || wpd.keyCodes.isBackspace(ev.keyCode)) && sel.length > 0) {
            for (const i of sel) {
                this._dataset.setErrorBar(i, this.direction(), null);
            }
            this._changed();
            ev.preventDefault();
        } else if (wpd.acquireData.isToolSwitchKey(ev.keyCode)) {
            wpd.acquireData.switchToolOnKeyPress(String.fromCharCode(ev.keyCode).toLowerCase());
        }
    }
};
