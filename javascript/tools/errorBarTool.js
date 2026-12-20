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
// of the dataset, Delete removes the selected point's error bar. By hand:
// drag an end, or click it and nudge it with the arrow keys; drag from a
// point to set the end on that side (also where no error bar was found: the
// other side mirrors it until it is moved). Error bars with an end placed by
// hand are kept by Find All and by a click on their point. Ends are kept on
// the points (Dataset.setErrorBar).
wpd.ErrorBarTool = class extends wpd.Tool {
    constructor(axes, dataset) {
        super();
        this._axes = axes;
        this._dataset = dataset;
        this._drag = null; // {index, dir, end (null until known), x, y (pressed at)}
        this._dragged = false;
        this._selected = null; // the end the arrow keys move: {index, dir, end}
        this._repainter = null;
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
        this._repainter = new wpd.DataPointsRepainter(this._axes, this._dataset);
        wpd.graphicsWidget.setRepainter(this._repainter);
    }

    onRemove() {
        document.getElementById('error-bar-button').classList.remove('pressed-button');
        document.getElementById('error-bar-controls').hidden = true;
        this._select(null);
        this._dataset.unselectAll();
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    // the end the arrow keys move (drawn in the selection's color), or null
    _select(end) {
        this._selected = end;
        if (this._repainter != null) {
            this._repainter.selectedEnd = end;
        }
        if (end != null) {
            this._dataset.unselectAll();
            this._dataset.selectPixel(end.index);
        }
    }

    direction() {
        return document.getElementById('error-bar-direction').value === 'x' ? 'x' : 'y';
    }

    status(text) {
        document.getElementById('error-bar-status').textContent = text;
    }

    // image pixels per 8 screen pixels
    _reach(px) {
        // the zoom ratio is in device pixels per image pixel
        return wpd.toolUtils.reach(px);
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
        this._select(null);
        let found = 0;
        for (let i = 0; i < n; i++) {
            if (this._isManual(i, this.direction()) || this.findAt(i, imageData, paper)) {
                found++;
            }
        }
        this.status(wpd.gettext('error-bars-found').replace('{found}', found).replace('{total}', n));
        this._changed();
    }

    // an error bar with an end placed by hand
    _isManual(i, dir) {
        const ends = this._dataset.getErrorBar(i, dir);
        return ends != null && ends.some(e => e.manual);
    }

    _changed() {
        wpd.graphicsWidget.forceHandlerRepaint();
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

    // move end k of point i's error bar to v (image px) along the stem, no
    // further than the point; an end copied from it follows. With no error
    // bar yet, one with the other side mirrored.
    _moveEnd(i, dir, k, v) {
        const key = dir === 'y' ? 'y' : 'x';
        const p = this._dataset.getPixel(i);
        const had = this._dataset.getErrorBar(i, dir);
        const ends = had != null ? had.map(e => Object.assign({}, e)) : [0, 1].map(() => ({
            x: p.x,
            y: p.y,
            mirrored: true
        }));
        v = k === 0 ? Math.min(v, p[key]) : Math.max(v, p[key]);
        ends[k][key] = v;
        ends[k].manual = true;
        delete ends[k].mirrored;
        if (ends[1 - k].mirrored) {
            ends[1 - k][key] = 2 * p[key] - v;
        }
        this._dataset.setErrorBar(i, dir, ends, 'move');
        this._select({
            index: i,
            dir: dir,
            end: k
        });
        this.status('');
    }

    // what is pressed or clicked: an error bar's end, or a point (the nearer)
    _at(imagePos, reach) {
        const end = this._endAt(imagePos.x, imagePos.y);
        const i = this._dataset.findNearestPixel(imagePos.x, imagePos.y, this._reach(reach));
        if (end != null && i >= 0) {
            const e = this._dataset.getErrorBar(end.index, end.dir)[end.end],
                p = this._dataset.getPixel(i);
            if (Math.hypot(p.x - imagePos.x, p.y - imagePos.y) < Math.hypot(e.x - imagePos.x, e.y - imagePos.y)) {
                return {
                    index: i
                };
            }
        }
        return end != null ? end : i >= 0 ? {
            index: i
        } : null;
    }

    onMouseDown(ev, pos, imagePos) {
        this._dragged = false;
        const at = this._at(imagePos, 8);
        this._drag = at == null ? null : {
            index: at.index,
            dir: at.dir || this.direction(),
            end: at.end != null ? at.end : null,
            x: imagePos.x,
            y: imagePos.y
        };
    }

    onMouseMove(ev, pos, imagePos) {
        const d = this._drag;
        if (d == null || this._dataset.getPixel(d.index) == null) {
            return;
        }
        const key = d.dir === 'y' ? 'y' : 'x';
        // (a click with an unsteady hand is not a drag)
        if (!this._dragged && Math.abs(imagePos[key] - d[key]) < this._reach(3)) {
            return;
        }
        if (d.end == null) {
            // from the point: the end on the side dragged to
            d.end = imagePos[key] < d[key] ? 0 : 1;
        }
        this._moveEnd(d.index, d.dir, d.end, imagePos[key]);
        this._dragged = true;
        wpd.graphicsWidget.requestHandlerRepaint();
    }

    onMouseUp() {
        if (this._drag != null && this._dragged) {
            this._changed();
        }
        this._drag = null;
    }

    // released outside the image
    onDocumentMouseUp() {
        this.onMouseUp();
    }

    onMouseClick(ev, pos, imagePos) {
        if (this._dragged) {
            this._dragged = false;
            return;
        }
        const at = this._at(imagePos, 15);
        if (at == null) {
            return;
        }
        if (at.end != null) {
            this._select(at);
            this.status('');
            this._changed();
            return;
        }
        const i = at.index;
        this._select(null);
        this._dataset.unselectAll();
        this._dataset.selectPixel(i);
        if (this._isManual(i, this.direction()) || this.findAt(i, wpd.graphicsWidget.getImageData())) {
            this.status('');
        } else {
            this.status(wpd.gettext('error-bar-none'));
        }
        this._changed();
    }

    // arrow keys move the selected end along its stem; with only a point
    // selected, the first press selects the end on that side. True if used.
    _nudge(ev) {
        let s = this._selected;
        if (s != null && this._dataset.getErrorBar(s.index, s.dir) == null) {
            this._select(null); // gone (undo)
            s = null;
        }
        const sel = this._dataset.getSelectedPixels();
        const index = s != null ? s.index : sel.length === 1 ? sel[0] : -1;
        const dir = s != null ? s.dir : this.direction();
        const ends = index >= 0 ? this._dataset.getErrorBar(index, dir) : null;
        if (ends == null) {
            return false;
        }
        const from = s != null ? ends[s.end] : this._dataset.getPixel(index);
        const to = wpd.toolUtils.nudge(ev, from.x, from.y);
        if (to == null) {
            return false;
        }
        const key = dir === 'y' ? 'y' : 'x';
        const by = to[key] - from[key];
        if (Math.abs(by) > 1e-6) {
            if (s != null) {
                this._moveEnd(index, dir, s.end, to[key]);
            } else {
                this._select({
                    index: index,
                    dir: dir,
                    end: by < 0 ? 0 : 1
                });
            }
            // (drawn first: the magnified view shows what is drawn)
            this._changed();
            const e = this._dataset.getErrorBar(index, dir)[this._selected.end];
            wpd.graphicsWidget.updateZoomToImagePosn(e.x, e.y);
        }
        return true;
    }

    onKeyDown(ev) {
        const sel = this._dataset.getSelectedPixels();
        if ((wpd.keyCodes.isDel(ev.keyCode) || wpd.keyCodes.isBackspace(ev.keyCode)) && sel.length > 0) {
            const dir = this._selected != null ? this._selected.dir : this.direction();
            for (const i of sel) {
                this._dataset.setErrorBar(i, dir, null);
            }
            if (this._selected != null) {
                const i = this._selected.index;
                this._select(null);
                this._dataset.selectPixel(i);
            }
            this._changed();
            ev.preventDefault();
        } else if (this._nudge(ev)) {
            ev.preventDefault();
        } else if (wpd.acquireData.isToolSwitchKey(ev.keyCode)) {
            wpd.acquireData.switchToolOnKeyPress(String.fromCharCode(ev.keyCode).toLowerCase());
        }
    }
};
