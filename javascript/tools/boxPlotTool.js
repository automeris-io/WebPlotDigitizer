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

// Box Plot (O) in Manual Extraction: click inside a box to find it
// (wpd.boxFinder: edges, median, whiskers, outliers), Find All for every box
// in the plot area. Each box is a point at the middle of its median with
// the box on it (Dataset.setBox); outliers go to the dataset "<name>
// Outliers" on the same axes. Drag an edge, a whisker end or the median to
// move it along the value axis; Delete removes the selected box and its
// outliers.
wpd.BoxPlotTool = class {
    constructor(axes, dataset) {
        this._axes = axes;
        this._dataset = dataset;
        this._drag = null;
        this._dragged = false;
    }

    onAttach() {
        document.getElementById('box-plot-button').classList.add('pressed-button');
        document.getElementById('box-plot-controls').hidden = false;
        const $dir = document.getElementById('box-plot-direction');
        const first = this._dataset.getAllPixels().find(p => p.box != null);
        $dir.value = first != null ? first.box.dir : wpd.ErrorBarTool.defaultDirection(this._axes);
        this.status('');
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(this._axes, this._dataset));
    }

    onRemove() {
        document.getElementById('box-plot-button').classList.remove('pressed-button');
        document.getElementById('box-plot-controls').hidden = true;
        this._dataset.unselectAll();
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    direction() {
        return document.getElementById('box-plot-direction').value === 'x' ? 'x' : 'y';
    }

    status(text) {
        document.getElementById('box-plot-status').textContent = text;
    }

    _reach(px) {
        return px / wpd.graphicsWidget.getZoomRatio();
    }

    // the plot area (from the frame), else the whole image
    _area(imageData) {
        if (this._areaOf !== imageData) {
            const frame = wpd.plotFrame.detect(imageData);
            this._areaOf = imageData;
            this._areaBox = frame != null ? frame.box : null;
        }
        return this._areaBox;
    }

    _along(p) {
        return this.direction() === 'y' ? p.y : p.x;
    }

    _across(p) {
        return this.direction() === 'y' ? p.x : p.y;
    }

    // the outliers dataset of this dataset: "<name> Outliers" on its axes
    _outliersDataset(create) {
        const plotData = wpd.appData.getPlotData();
        const name = this._dataset.name + ' ' + wpd.gettext('box-outliers');
        let ds = plotData.getDatasets().find(d => d.name === name);
        if (ds == null && create) {
            ds = new wpd.Dataset();
            ds.name = name;
            ds.colorRGB = new wpd.Color(80, 80, 80);
            if (this._axes.dataPointsHaveLabels) {
                ds.setMetadataKeys(['label']);
            }
            plotData.addDataset(ds);
            plotData.setAxesForDataset(ds, this._axes);
            wpd.appData.getFileManager().addDatasetsToCurrentFile([ds]);
            if (wpd.appData.isMultipage()) {
                wpd.appData.getPageManager().addDatasetsToCurrentPage([ds]);
            }
            wpd.tree.refresh();
            wpd.events.dispatch("wpd.dataset.add", {
                dataset: ds
            });
            wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + this._dataset.name, true);
        }
        return ds;
    }

    // the dataset's point whose box contains the across position c
    _boxIndexAt(c) {
        for (let i = 0; i < this._dataset.getCount(); i++) {
            const b = this._dataset.getBox(i);
            if (b != null && Math.abs(this._across(b.edges[0]) - c) <= b.half + 1) {
                return i;
            }
        }
        return -1;
    }

    _label(k) {
        const categories = wpd.BarExtractionAlgo.categoriesOf(this._axes);
        return k < categories.length ? categories[k] : (this._axes.dataPointsLabelPrefix || 'Bar') + k;
    }

    // put a found box on the dataset (replacing the box there) and its
    // outliers on the outliers dataset; returns the point's index
    _place(box, label) {
        const mid = box.median || {
            x: (box.edges[0].x + box.edges[1].x) / 2,
            y: (box.edges[0].y + box.edges[1].y) / 2
        };
        const c = this._across(box.edges[0]);
        let i = this._boxIndexAt(c);
        if (i >= 0) {
            this._dataset.setPixelAt(i, mid.x, mid.y);
        } else {
            if (this._axes.dataPointsHaveLabels) {
                if (this._dataset.getMetadataKeys().indexOf('label') < 0) {
                    this._dataset.setMetadataKeys(['label'].concat(this._dataset.getMetadataKeys()));
                }
                i = this._dataset.addPixel(mid.x, mid.y, {
                    label: label
                });
            } else {
                i = this._dataset.addPixel(mid.x, mid.y);
            }
        }
        this._dataset.setBox(i, box);
        const p = this._dataset.getPixel(i);
        const pointLabel = p.metadata != null ? p.metadata.label : null;
        // outliers in the box's band: replaced
        const outDs = this._outliersDataset(box.outliers.length > 0);
        if (outDs != null) {
            for (let k = outDs.getCount() - 1; k >= 0; k--) {
                if (Math.abs(this._across(outDs.getPixel(k)) - c) <= box.half + 1) {
                    outDs.removePixelAtIndex(k);
                }
            }
            for (const o of box.outliers) {
                if (this._axes.dataPointsHaveLabels) {
                    outDs.addPixel(o.x, o.y, {
                        label: pointLabel
                    });
                } else {
                    outDs.addPixel(o.x, o.y);
                }
            }
        }
        return i;
    }

    findAll() {
        const imageData = wpd.graphicsWidget.getImageData();
        const boxes = wpd.boxFinder.findAll(imageData, {
            dir: this.direction(),
            area: this._area(imageData)
        });
        // boxes found before are replaced
        for (let i = this._dataset.getCount() - 1; i >= 0; i--) {
            if (this._dataset.getBox(i) != null) {
                this._dataset.removePixelAtIndex(i);
            }
        }
        const outDs = this._outliersDataset(false);
        if (outDs != null) {
            outDs.clearAll();
            if (this._axes.dataPointsHaveLabels) {
                outDs.setMetadataKeys(['label']);
            }
        }
        boxes.forEach((box, k) => this._place(box, this._label(k)));
        this.status(wpd.gettext('boxes-found').replace('{found}', boxes.length));
        this._changed();
    }

    _changed() {
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(this._dataset.getCount());
        if (wpd.annotations && wpd.annotations.dataChanged) {
            wpd.annotations.dataChanged();
        }
    }

    // the handle under the cursor: an edge, a whisker end or the median
    _handleAt(x, y) {
        const reach = this._reach(7);
        let best = null,
            bestD = reach;
        const consider = (index, kind, k, p) => {
            if (p == null) {
                return;
            }
            const d = Math.hypot(p.x - x, p.y - y);
            if (d < bestD) {
                bestD = d;
                best = {
                    index: index,
                    kind: kind,
                    k: k
                };
            }
        };
        for (let i = 0; i < this._dataset.getCount(); i++) {
            const b = this._dataset.getBox(i);
            if (b == null) {
                continue;
            }
            b.edges.forEach((e, k) => consider(i, 'edge', k, e));
            b.whiskers.forEach((e, k) => consider(i, 'whisker', k, e));
            consider(i, 'median', 0, this._dataset.getPixel(i));
        }
        return best;
    }

    onMouseDown(ev, pos, imagePos) {
        this._dragged = false;
        this._drag = this._handleAt(imagePos.x, imagePos.y);
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._drag == null) {
            return;
        }
        const d = this._drag;
        const b = JSON.parse(JSON.stringify(this._dataset.getBox(d.index)));
        const key = b.dir === 'x' ? 'x' : 'y';
        const v = imagePos[key];
        if (d.kind === 'median') {
            const p = this._dataset.getPixel(d.index);
            const q = {
                x: p.x,
                y: p.y
            };
            q[key] = v;
            this._dataset.setPixelAt(d.index, q.x, q.y);
        } else {
            const list = d.kind === 'edge' ? b.edges : b.whiskers;
            list[d.k][key] = v;
            this._dataset.setBox(d.index, b);
        }
        this._dataset.unselectAll();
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
        const imageData = wpd.graphicsWidget.getImageData();
        const area = this._area(imageData);
        const dir = this.direction();
        const box = wpd.boxFinder.boxAt(imageData, imagePos.x, imagePos.y, {
            dir: dir,
            extent: area == null ? null : (dir === 'y' ? [area.y0 + 2, area.y1 - 2] : [area.x0 + 2, area.x1 - 2])
        });
        if (box == null) {
            this.status(wpd.gettext('box-none'));
            return;
        }
        // a new box's label: its place among the boxes by position
        const c = this._across(box.edges[0]);
        let k = 0;
        for (let i = 0; i < this._dataset.getCount(); i++) {
            const b = this._dataset.getBox(i);
            if (b != null && this._across(b.edges[0]) < c - b.half) {
                k++;
            }
        }
        const i = this._place(box, this._label(k));
        this._dataset.unselectAll();
        this._dataset.selectPixel(i);
        this.status('');
        this._changed();
    }

    onKeyDown(ev) {
        const sel = this._dataset.getSelectedPixels().slice().sort((a, b) => b - a);
        if ((wpd.keyCodes.isDel(ev.keyCode) || wpd.keyCodes.isBackspace(ev.keyCode)) && sel.length > 0) {
            const outDs = this._outliersDataset(false);
            for (const i of sel) {
                const b = this._dataset.getBox(i);
                if (b != null && outDs != null) {
                    const c = this._across(b.edges[0]);
                    for (let k = outDs.getCount() - 1; k >= 0; k--) {
                        if (Math.abs(this._across(outDs.getPixel(k)) - c) <= b.half + 1) {
                            outDs.removePixelAtIndex(k);
                        }
                    }
                }
                this._dataset.removePixelAtIndex(i);
            }
            this._dataset.unselectAll();
            this._changed();
            ev.preventDefault();
        } else if (wpd.acquireData.isToolSwitchKey(ev.keyCode)) {
            wpd.acquireData.switchToolOnKeyPress(String.fromCharCode(ev.keyCode).toLowerCase());
        }
    }
};
