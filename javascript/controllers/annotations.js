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

// Annotations of each image (file, and page of a PDF), the Annotations
// sidebar, and undo. See wpd.annotationModel for the objects.
wpd.annotations = (function() {
    let _docs = {}; // file index -> page -> [objects]
    let _assets = {}; // image object ref -> data URL
    let _sel = []; // selected indices; the last one is the primary
    let _tool = 'select';
    let _style = null; // for new objects; see style()

    function style() {
        if (_style == null) {
            _style = Object.assign(wpd.annotationModel.defaultStyle(), {
                panelStyle: 'A',
                labelPos: 'above',
                bracketText: '*',
                cmap: 'viridis',
                show: 'xy',
                digits: 3
            });
        }
        return _style;
    }

    function imageKey() {
        const fileManager = wpd.appData.getFileManager();
        const pageManager = wpd.appData.getPageManager();
        return {
            file: String(fileManager.currentFileIndex()),
            page: String(pageManager ? pageManager.currentPage() : 1)
        };
    }

    function getObjects() {
        const key = imageKey();
        const byPage = _docs[key.file];
        return (byPage && byPage[key.page]) || [];
    }

    // `key` (default: the current image) as given by imageKey()
    function setObjects(objects, key) {
        key = key || imageKey();
        _docs[key.file] = _docs[key.file] || {};
        _docs[key.file][key.page] = objects;
        clampSelection();
        refresh();
    }

    function clone(v) {
        return JSON.parse(JSON.stringify(v));
    }

    // Map axes of the current image (scale bars use them).
    function scaleAxes() {
        return wpd.imageEdits.currentObjects().axes.filter(a => a instanceof wpd.MapAxes &&
            a.calibration != null && a.calibration.getCount() >= 2);
    }

    function refresh() {
        if (!wpd.annotationView) {
            return;
        }
        // e.g. another image is now shown
        clampSelection();
        let axes = [];
        try {
            axes = scaleAxes();
        } catch (e) {
            // no image yet
        }
        syncDataLabels(getObjects());
        wpd.annotationView.setAssetResolver(assetURL);
        wpd.annotationView.setImageResolver(currentImageURL);
        wpd.annotationView.setChartResolver(chartSeries);
        wpd.annotationView.render(getObjects(), axes, _sel);
        updateSidebar();
    }

    // The current image as a data URL (insets magnify it), made once per
    // loaded image.
    let _imageCache = {
        data: null,
        url: null
    };

    function currentImageURL() {
        const data = wpd.graphicsWidget.getImageData();
        if (data == null) {
            return null;
        }
        if (_imageCache.data !== data) {
            _imageCache = {
                data: data,
                url: wpd.graphicsWidget.getBase64Image()
            };
        }
        return _imageCache.url;
    }

    // ------------------------------------------------------------ data labels

    // Text and point of a data label, from its dataset; null if the
    // dataset or point is gone.
    function dataLabelInfo(o) {
        const plotData = wpd.appData.getPlotData();
        const ds = plotData.getDatasets().find(d => d.name === o.data.ds);
        if (ds == null || !(o.data.i >= 0) || o.data.i >= ds.getCount()) {
            return null;
        }
        const px = ds.getPixel(o.data.i);
        const axes = plotData.getAxesForDataset(ds);
        let values = [px.x, px.y];
        const dates = [];
        if (axes != null && axes.pixelToData) {
            values = axes.pixelToData(px.x, px.y);
            if (axes.isDate) {
                values.forEach((v, k) => {
                    if (axes.isDate(k)) {
                        const f = axes.getInitialDateFormat(k);
                        dates[k] = (x) => wpd.dateConverter.formatDateNumber(x, f);
                    }
                });
            }
        }
        return {
            point: [px.x, px.y],
            text: wpd.annotationModel.dataLabelText(values, o.data.show, o.data.digits, dates)
        };
    }

    // Data labels follow their points (no undo step: the data changed).
    function syncDataLabels(objects) {
        for (const o of objects) {
            if (o.type !== 'text' || o.data == null) {
                continue;
            }
            let info = null;
            try {
                info = dataLabelInfo(o);
            } catch (e) {
                info = null;
            }
            if (info == null) {
                continue;
            }
            o.text = info.text;
            o.target = info.point;
        }
    }

    // Points were drawn (added, moved, deleted...): update data labels,
    // once per frame.
    let _dataSyncPending = false;

    function dataChanged() {
        if (_dataSyncPending) {
            return;
        }
        _dataSyncPending = true;
        requestAnimationFrame(() => {
            _dataSyncPending = false;
            let objects = [];
            try {
                objects = getObjects();
            } catch (e) {
                return; // no image
            }
            if (objects.some(o => o.type === 'chart')) {
                // charts draw the data as it is now
                refresh();
                return;
            }
            if (!objects.some(o => o.type === 'text' && o.data)) {
                return;
            }
            const before = JSON.stringify(objects);
            syncDataLabels(objects);
            if (JSON.stringify(objects) !== before) {
                refresh();
            }
        });
    }

    // ------------------------------------------------------------ charts

    function chartAxes(name) {
        return wpd.appData.getPlotData().getAxesColl().find(a => a.name === name && a instanceof wpd.XYAxes) || null;
    }

    // datasets of XY axes `axes`
    function axesDatasets(axes) {
        const plotData = wpd.appData.getPlotData();
        return plotData.getDatasets().filter(ds => plotData.getAxesForDataset(ds) === axes);
    }

    // What a chart plots: [{name, color, points: [[x, y], ...]}].
    function chartSeries(o) {
        const axes = chartAxes(o.axes);
        if (axes == null) {
            return [];
        }
        return axesDatasets(axes).filter(ds => o.datasets == null || o.datasets.indexOf(ds.name) >= 0).map(ds => {
            const points = [];
            for (let i = 0; i < ds.getCount(); i++) {
                const px = ds.getPixel(i);
                const v = axes.pixelToData(px.x, px.y);
                points.push([v[0], v[1]]);
            }
            return {
                name: ds.name,
                color: ds.colorRGB.toRGBString(),
                points: points
            };
        });
    }

    // Round ranges holding all the data of a chart.
    function chartAutoRange(o) {
        const M = wpd.annotationModel;
        const xs = [],
            ys = [];
        for (const sr of chartSeries(o)) {
            for (const q of sr.points) {
                if (isFinite(q[0]) && (!o.x.log || q[0] > 0)) {
                    xs.push(q[0]);
                }
                if (isFinite(q[1]) && (!o.y.log || q[1] > 0)) {
                    ys.push(q[1]);
                }
            }
        }
        const r = (vals, log) => vals.length ? M.niceRange(Math.min.apply(null, vals), Math.max.apply(null, vals), log) :
            (log ? [1, 10] : [0, 1]);
        const x = r(xs, o.x.log),
            y = r(ys, o.y.log);
        return Object.assign({}, o, {
            x: Object.assign({}, o.x, {
                min: x[0],
                max: x[1]
            }),
            y: Object.assign({}, o.y, {
                min: y[0],
                max: y[1]
            })
        });
    }

    // XY axes with data: those of the current image first.
    function chartableAxes() {
        const plotData = wpd.appData.getPlotData();
        let here = [];
        try {
            here = wpd.imageEdits.currentObjects().axes;
        } catch (e) {
            here = [];
        }
        const all = plotData.getAxesColl().filter(a => a instanceof wpd.XYAxes && axesDatasets(a).length > 0);
        return all.filter(a => here.indexOf(a) >= 0).concat(all.filter(a => here.indexOf(a) < 0));
    }

    // A new chart in frame `p`, of the first chartable axes; null if none.
    function newChart(p, style) {
        const axes = chartableAxes()[0];
        if (axes == null) {
            return null;
        }
        const o = wpd.annotationModel.create('chart', {
            p: p,
            axes: axes.name,
            datasets: null,
            x: {
                min: 0,
                max: 1,
                log: axes.isLogX(),
                title: 'X'
            },
            y: {
                min: 0,
                max: 1,
                log: axes.isLogY(),
                title: 'Y'
            },
            show: 'markers',
            legend: true
        }, Object.assign({}, style, {
            color: '#000000',
            fill: null,
            width: 1.5,
            size: Math.max(8, style.size * 0.6)
        }));
        return chartAutoRange(o);
    }

    // Lay the chart's frame on its axes' calibration, so the re-plot sits on
    // the original data (same image only). Its scales follow the axes.
    function fitChartToPlot() {
        const i = getSelected();
        const o = i >= 0 ? getObjects()[i] : null;
        const axes = o && o.type === 'chart' ? chartAxes(o.axes) : null;
        if (axes == null || !chartOnItsImage(o)) {
            return;
        }
        let c = clone(o);
        c.x.log = axes.isLogX();
        c.y.log = axes.isLogY();
        if ((c.x.log && !(c.x.min > 0)) || (c.y.log && !(c.y.min > 0))) {
            c = chartAutoRange(c);
        }
        const px = (x, y) => {
            const q = axes.dataToPixel(x, y);
            return [q.x, q.y];
        };
        c.p = [px(c.x.min, c.y.max), px(c.x.max, c.y.max), px(c.x.max, c.y.min), px(c.x.min, c.y.min)];
        update(i, c);
    }

    function chartOnItsImage(o) {
        const axes = chartAxes(o.axes);
        try {
            return axes != null && wpd.imageEdits.currentObjects().axes.indexOf(axes) >= 0;
        } catch (e) {
            return false;
        }
    }

    // A chart input of the sidebar changed.
    function changeChart(field) {
        const i = getSelected();
        const o = i >= 0 ? getObjects()[i] : null;
        if (o == null || o.type !== 'chart') {
            return;
        }
        let c = clone(o);
        const num = (id) => parseFloat($(id).value);
        switch (field) {
            case 'axes':
                c.axes = $('annotation-chart-axes').value;
                c.datasets = null;
                c.x.log = chartAxes(c.axes).isLogX();
                c.y.log = chartAxes(c.axes).isLogY();
                c = chartAutoRange(c);
                break;
            case 'datasets':
                c.datasets = Array.from(document.querySelectorAll('#annotation-chart-datasets input:checked'))
                    .map(e => e.value);
                if (c.datasets.length === axesDatasets(chartAxes(c.axes)).length) {
                    c.datasets = null;
                }
                break;
            case 'xmin':
            case 'xmax':
            case 'ymin':
            case 'ymax': {
                const v = num('annotation-chart-' + field);
                const axis = c[field[0]];
                if (!isFinite(v) || (axis.log && !(v > 0))) {
                    updateSidebar();
                    return;
                }
                axis[field.slice(1)] = v;
                break;
            }
            case 'xlog':
            case 'ylog':
                c[field[0]].log = $('annotation-chart-' + field).checked;
                c = chartAutoRange(c);
                break;
            case 'xtitle':
            case 'ytitle':
                c[field[0]].title = $('annotation-chart-' + field).value;
                break;
            case 'show':
                c.show = $('annotation-chart-show').value;
                break;
            case 'legend':
                c.legend = $('annotation-chart-legend').checked;
                break;
            case 'auto':
                c = chartAutoRange(c);
                break;
        }
        update(i, c);
    }

    function updateChartPanel(o) {
        const $row = $('annotation-row-chart');
        if ($row == null) {
            return;
        }
        const show = o != null && o.type === 'chart';
        $row.style.display = show ? '' : 'none';
        if (!show) {
            return;
        }
        const $axes = $('annotation-chart-axes');
        const names = chartableAxes().map(a => a.name);
        if (names.indexOf(o.axes) < 0) {
            names.unshift(o.axes);
        }
        $axes.innerHTML = '';
        for (const n of names) {
            const $o = document.createElement('option');
            $o.value = n;
            $o.textContent = n;
            $axes.appendChild($o);
        }
        $axes.value = o.axes;
        const $ds = $('annotation-chart-datasets');
        $ds.innerHTML = '';
        const axes = chartAxes(o.axes);
        for (const ds of axes ? axesDatasets(axes) : []) {
            const $l = document.createElement('label');
            const $c = document.createElement('input');
            $c.type = 'checkbox';
            $c.value = ds.name;
            $c.checked = o.datasets == null || o.datasets.indexOf(ds.name) >= 0;
            $c.onchange = () => changeChart('datasets');
            const $sw = document.createElement('span');
            $sw.className = 'image-clean-swatch';
            $sw.style.background = ds.colorRGB.toRGBString();
            $l.append($c, $sw, document.createTextNode(ds.name));
            $ds.appendChild($l);
        }
        for (const a of ['x', 'y']) {
            $('annotation-chart-' + a + 'min').value = o[a].min;
            $('annotation-chart-' + a + 'max').value = o[a].max;
            $('annotation-chart-' + a + 'log').checked = !!o[a].log;
            if (document.activeElement !== $('annotation-chart-' + a + 'title')) {
                $('annotation-chart-' + a + 'title').value = o[a].title || '';
            }
        }
        $('annotation-chart-show').value = o.show || 'markers';
        $('annotation-chart-legend').checked = !!o.legend;
        $('annotation-chart-fit').disabled = !chartOnItsImage(o);
    }

    // Nearest digitized point of the current image within `tol` image px:
    // {ds (name), i, x, y} or null.
    function nearestDataPoint(x, y, tol) {
        let best = null,
            bestD = tol;
        for (const ds of wpd.imageEdits.currentObjects().datasets) {
            for (let i = 0; i < ds.getCount(); i++) {
                const px = ds.getPixel(i);
                const d = Math.hypot(px.x - x, px.y - y);
                if (d <= bestD) {
                    bestD = d;
                    best = {
                        ds: ds.name,
                        i: i,
                        x: px.x,
                        y: px.y
                    };
                }
            }
        }
        return best;
    }

    // ------------------------------------------------------------ resolution

    let _assetSizes = {}; // ref -> {width, height}, or 'loading'

    function assetSize(ref) {
        const v = _assetSizes[ref];
        if (v && v !== 'loading') {
            return v;
        }
        if (v == null && _assets[ref]) {
            _assetSizes[ref] = 'loading';
            const img = new Image();
            img.onload = () => {
                _assetSizes[ref] = {
                    width: img.naturalWidth,
                    height: img.naturalHeight
                };
                updateSidebar();
            };
            img.src = _assets[ref];
        }
        return null;
    }

    // Print resolution (dots per inch) of a picture placed on a canvas, or
    // null (not a canvas, or size unknown yet).
    function imageDPI(o) {
        if (o.type !== 'image' || !wpd.canvasDocs.current()) {
            return null;
        }
        const size = assetSize(o.ref);
        if (size == null) {
            return null;
        }
        const w = Math.hypot(o.p[1][0] - o.p[0][0], o.p[1][1] - o.p[0][1]);
        const h = Math.hypot(o.p[3][0] - o.p[0][0], o.p[3][1] - o.p[0][1]);
        if (!(w > 0) || !(h > 0)) {
            return null;
        }
        // canvases are drawn at 96 px per inch
        return Math.min(size.width / (w / 96), size.height / (h / 96));
    }

    const PRINT_DPI = 300;

    // Show the objects plus `draft` (a shape being drawn), no selection.
    function showDraft(draft) {
        let axes = [];
        try {
            axes = scaleAxes();
        } catch (e) {
            axes = [];
        }
        const objects = getObjects();
        _sel = [];
        wpd.annotationView.render(draft ? objects.concat([draft]) : objects, axes, -1);
    }

    // ------------------------------------------------------------ changes

    // Record a change made to the current image's objects (already applied).
    function commit(before) {
        const after = clone(getObjects());
        if (JSON.stringify(before) === JSON.stringify(after)) {
            return;
        }
        wpd.appData.getUndoManager().insertAction(new wpd.AnnotationAction(before, after, imageKey()));
    }

    // Replace object i (no undo step: used while dragging).
    function preview(i, obj) {
        const objects = getObjects().slice();
        objects[i] = obj;
        setObjects(objects);
    }

    function add(obj) {
        const before = clone(getObjects());
        const objects = getObjects().slice();
        objects.push(obj);
        _sel = [objects.length - 1];
        setObjects(objects);
        commit(before);
    }

    // Add several objects in one undo step; they become the selection.
    function addMany(list) {
        if (list.length === 0) {
            return;
        }
        const before = clone(getObjects());
        const objects = getObjects().concat(list);
        _sel = list.map((o, k) => objects.length - list.length + k);
        setObjects(objects);
        commit(before);
    }

    // Replace several objects ({index: object}) in one undo step.
    function updateMany(changes) {
        const before = clone(getObjects());
        const objects = getObjects().slice();
        for (const i in changes) {
            objects[i] = changes[i];
        }
        setObjects(objects);
        commit(before);
    }

    function update(i, obj) {
        const before = clone(getObjects());
        preview(i, obj);
        commit(before);
    }

    function clampSelection() {
        const n = getObjects().length;
        _sel = _sel.filter(i => i >= 0 && i < n);
    }

    // Select object i only (-1: nothing).
    function select(i) {
        _sel = i >= 0 ? [i] : [];
        refresh();
    }

    // Add object i to the selection, or take it out.
    function toggleSelect(i) {
        const k = _sel.indexOf(i);
        if (k >= 0) {
            _sel.splice(k, 1);
        } else if (i >= 0) {
            _sel.push(i);
        }
        refresh();
    }

    function setSelection(list) {
        _sel = Array.from(new Set(list)).filter(i => i >= 0 && i < getObjects().length);
        refresh();
    }

    // The primary selected object (the last selected), or -1.
    function getSelected() {
        return _sel.length ? _sel[_sel.length - 1] : -1;
    }

    function getSelection() {
        return _sel.slice();
    }

    function deleteSelected() {
        if (_sel.length === 0) {
            return;
        }
        const before = clone(getObjects());
        const gone = new Set(_sel);
        _sel = [];
        setObjects(getObjects().filter((o, i) => !gone.has(i)));
        commit(before);
    }

    function duplicateSelected() {
        if (_sel.length === 0) {
            return;
        }
        const shift = 10 / wpd.annotationView.getScale();
        const objects = getObjects();
        const copies = [];
        for (const i of _sel.slice().sort((a, b) => a - b)) {
            const copy = wpd.annotationModel.translate(objects[i], shift, shift);
            if (copy.type === 'callout') {
                copy.text = wpd.annotationModel.nextCalloutNumber(objects.concat(copies));
            }
            copies.push(copy);
        }
        addMany(copies);
    }

    // Bring the selection to the front or send it to the back, keeping its order.
    function reorder(toFront) {
        if (_sel.length === 0) {
            return;
        }
        const before = clone(getObjects());
        const objects = getObjects();
        const chosen = new Set(_sel);
        const picked = objects.filter((o, i) => chosen.has(i));
        const rest = objects.filter((o, i) => !chosen.has(i));
        const out = toFront ? rest.concat(picked) : picked.concat(rest);
        _sel = picked.map((o, k) => toFront ? rest.length + k : k);
        setObjects(out);
        commit(before);
    }

    // ------------------------------------------------------------ image edits

    // Move the current image's annotations through a geometric image edit.
    function transformForEdit(map) {
        const before = clone(getObjects());
        const after = before.map(o => wpd.annotationModel.transform(o, map));
        setObjects(clone(after));
        return {
            before: before,
            after: after
        };
    }

    // Reverse transformForEdit(): exact when nothing changed since.
    function undoTransformForEdit(record, inverseMap) {
        if (record == null) {
            return;
        }
        const current = getObjects();
        if (JSON.stringify(current) === JSON.stringify(record.after)) {
            setObjects(clone(record.before));
        } else {
            setObjects(current.map(o => wpd.annotationModel.transform(o, inverseMap)));
        }
    }

    // ------------------------------------------------------------ project

    function clear() {
        _docs = {};
        _assets = {};
        _sel = [];
        _assetSizes = {};
        wpd.annotationView.setVisible(true);
    }

    // ------------------------------------------------------------ images

    function assetURL(ref) {
        return _assets[ref] || null;
    }

    function addAsset(dataURL) {
        let ref;
        do {
            ref = 'img' + Math.random().toString(36).slice(2, 10);
        } while (_assets[ref] != null);
        _assets[ref] = dataURL;
        return ref;
    }

    // Place a picture (data URL, natural size w x h) in the middle of the
    // image, at most 60% of its size.
    function insertImage(dataURL, w, h, name) {
        const size = wpd.graphicsWidget.getImageSize();
        const s = Math.min(1, 0.6 * size.width / w, 0.6 * size.height / h);
        const iw = w * s,
            ih = h * s;
        const x0 = (size.width - iw) / 2,
            y0 = (size.height - ih) / 2;
        add({
            type: 'image',
            ref: addAsset(dataURL),
            name: name || '',
            p: [
                [x0, y0],
                [x0 + iw, y0],
                [x0 + iw, y0 + ih],
                [x0, y0 + ih]
            ]
        });
        setTool('select');
        _sel = [getObjects().length - 1];
        refresh();
    }

    // Insert an image file; very large pictures are scaled down to keep
    // projects small. Resolves once it is placed.
    function insertImageFile(file) {
        const MAX = 4096;
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(reader.error);
            reader.onload = () => {
                const img = new Image();
                img.onerror = reject;
                img.onload = () => {
                    let url = reader.result;
                    let w = img.naturalWidth,
                        h = img.naturalHeight;
                    if (Math.max(w, h) > MAX) {
                        const s = MAX / Math.max(w, h);
                        const c = document.createElement('canvas');
                        c.width = Math.round(w * s);
                        c.height = Math.round(h * s);
                        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                        url = c.toDataURL('image/png');
                    }
                    insertImage(url, w, h, file.name);
                    resolve();
                };
                img.src = reader.result;
            };
            reader.readAsDataURL(file);
        });
    }

    // the "Insert image" file input
    function onImageFileChosen($input) {
        if ($input.files.length > 0) {
            insertImageFile($input.files[0]);
        }
        $input.value = '';
    }

    // Is the Annotations sidebar open (paste then inserts an image)?
    function isActive() {
        const $sb = $('annotations-sidebar');
        return $sb != null && $sb.style.display !== 'none' && $sb.style.display !== '';
    }

    // Axes `from` was renamed `to`: keep its scale bars (on every image).
    function renameAxes(from, to) {
        for (const file in _docs) {
            for (const page in _docs[file]) {
                for (const o of _docs[file][page]) {
                    if ((o.type === 'scalebar' || o.type === 'chart') && o.axes === from) {
                        o.axes = to;
                    }
                }
            }
        }
        refresh();
    }

    // Dataset `from` was renamed `to`: keep its data labels and charts.
    function renameDataset(from, to) {
        for (const file in _docs) {
            for (const page in _docs[file]) {
                for (const o of _docs[file][page]) {
                    if (o.type === 'text' && o.data && o.data.ds === from) {
                        o.data.ds = to;
                    }
                    if (o.type === 'chart' && Array.isArray(o.datasets)) {
                        o.datasets = o.datasets.map(n => n === from ? to : n);
                    }
                }
            }
        }
        refresh();
    }

    // Data URLs of the images placed by the saved objects.
    function serializeAssets() {
        const out = {};
        for (const file in _docs) {
            for (const page in _docs[file]) {
                for (const o of _docs[file][page]) {
                    if (o.type === 'image' && _assets[o.ref] != null) {
                        out[o.ref] = _assets[o.ref];
                    }
                }
            }
        }
        return Object.keys(out).length ? out : null;
    }

    function serialize() {
        const out = {};
        for (const file in _docs) {
            for (const page in _docs[file]) {
                if (_docs[file][page].length) {
                    out[file] = out[file] || {};
                    out[file][page] = clone(_docs[file][page]);
                }
            }
        }
        return Object.keys(out).length ? out : null;
    }

    function load(saved, assets) {
        clear();
        _assets = Object.assign({}, assets || {});
        if (saved != null) {
            for (const file in saved) {
                _docs[file] = {};
                for (const page in saved[file]) {
                    const list = saved[file][page];
                    _docs[file][page] = Array.isArray(list) ? list.filter(o =>
                        o != null && wpd.annotationModel.TYPES.indexOf(o.type) >= 0) : [];
                }
            }
        }
        refresh();
    }

    // ------------------------------------------------------------ sidebar

    const TOOLS = {
        select: () => new wpd.AnnotationSelectTool(),
        text: () => new wpd.AnnotationTextTool(),
        arrow: () => new wpd.AnnotationDragTool('arrow'),
        line: () => new wpd.AnnotationDragTool('line'),
        rect: () => new wpd.AnnotationDragTool('rect'),
        ellipse: () => new wpd.AnnotationDragTool('ellipse'),
        polygon: () => new wpd.AnnotationPolygonTool(),
        callout: () => new wpd.AnnotationClickTool('callout'),
        panel: () => new wpd.AnnotationClickTool('panel'),
        scalebar: () => new wpd.AnnotationClickTool('scalebar'),
        pen: () => new wpd.AnnotationPenTool(),
        pencil: () => new wpd.AnnotationPencilTool(),
        datalabel: () => new wpd.AnnotationClickTool('datalabel'),
        bracket: () => new wpd.AnnotationDragTool('bracket'),
        inset: () => new wpd.AnnotationDragTool('inset'),
        colorbar: () => new wpd.AnnotationDragTool('colorbar'),
        chart: () => new wpd.AnnotationDragTool('chart')
    };

    function start() {
        wpd.sidebar.show('annotations-sidebar');
        setTool(_tool);
        wpd.appData.getUndoManager().updateUI();
    }

    function setTool(name) {
        if (TOOLS[name] == null) {
            return;
        }
        _tool = name;
        if (name !== 'select') {
            _sel = [];
        }
        wpd.graphicsWidget.setTool(TOOLS[name]());
        for (const t in TOOLS) {
            const $b = document.getElementById('annotation-tool-' + t);
            if ($b) {
                $b.classList.toggle('pressed-button', t === name);
            }
        }
        refresh();
    }

    // called when leaving the sidebar
    function stop() {
        if (_sel.length) {
            _sel = [];
            refresh();
        }
    }

    function getStyle() {
        return Object.assign({}, style());
    }

    function $(id) {
        return document.getElementById(id);
    }

    // which inputs apply to an object type
    const FIELDS = {
        line: ['color', 'width', 'dash', 'head'],
        rect: ['color', 'width', 'dash', 'fill'],
        ellipse: ['color', 'width', 'dash', 'fill'],
        polygon: ['color', 'width', 'dash', 'fill'],
        text: ['color', 'size', 'text', 'bg'],
        callout: ['color', 'size', 'text'],
        scalebar: ['color', 'size', 'length', 'labelPos'],
        image: ['dpi'],
        path: ['color', 'width', 'dash', 'fill', 'head'],
        bracket: ['color', 'width', 'size', 'text', 'mark'],
        inset: ['color', 'width', 'dash'],
        colorbar: ['color', 'size', 'text', 'cmap', 'range'],
        chart: ['color', 'width', 'size'],
        datalabel: ['color', 'size', 'bg', 'show', 'digits']
    };

    function fieldsOf(o) {
        return FIELDS[o.type === 'text' && o.data ? 'datalabel' : o.type] || [];
    }

    // the sidebar row of a field
    const ROW_OF = {
        min: 'range',
        max: 'range'
    };

    function updateSidebar() {
        const $panel = $('annotation-properties');
        if ($panel == null) {
            return;
        }
        const objects = getObjects();
        const primary = getSelected();
        const o = primary >= 0 ? objects[primary] : null;
        const type = o ? (o.type === 'text' && o.data ? 'datalabel' : o.type) : ({
            arrow: 'line',
            line: 'line',
            panel: 'text',
            pen: 'path',
            pencil: 'path'
        } [_tool] || _tool);
        const fields = FIELDS[type] || ['color', 'width', 'dash', 'fill', 'size'];
        const src = o || style();
        for (const f of ['color', 'width', 'dash', 'fill', 'size', 'text', 'head', 'bg', 'length', 'labelPos', 'mark',
                'cmap', 'range', 'show', 'digits', 'dpi'
            ]) {
            const $row = $('annotation-row-' + f);
            if ($row) {
                $row.style.display = fields.indexOf(f) >= 0 ? '' : 'none';
            }
        }
        $('annotation-color').value = src.color || '#000000';
        $('annotation-width').value = round2(src.width);
        $('annotation-dash').checked = !!src.dash;
        $('annotation-fill-on').checked = !!src.fill;
        $('annotation-fill').value = src.fill || style().fillColor || '#ffff00';
        $('annotation-size').value = round2(src.size);
        $('annotation-head').value = o ? (o.head || 'none') : style().head;
        $('annotation-bg-on').checked = !!(o && o.bg);
        if (document.activeElement !== $('annotation-text')) {
            $('annotation-text').value = o && o.text != null ? o.text : '';
        }
        $('annotation-length').value = o && o.length != null ? o.length : '';
        $('annotation-labelpos').value = o && o.labelPos ? o.labelPos : style().labelPos;
        if (!o && _tool === 'bracket' && document.activeElement !== $('annotation-text')) {
            $('annotation-text').value = style().bracketText;
        }
        $('annotation-mark').value = '';
        $('annotation-cmap').value = (o && o.cmap) || style().cmap;
        $('annotation-min').value = o && o.min != null ? o.min : 0;
        $('annotation-max').value = o && o.max != null ? o.max : 1;
        $('annotation-show').value = (o && o.data ? o.data.show : style().show) || 'xy';
        $('annotation-digits').value = (o && o.data ? o.data.digits : style().digits) || 3;
        updateDPI(o);
        updateChartPanel(o);
        const none = _sel.length === 0;
        $('annotation-delete').disabled = none;
        $('annotation-duplicate').disabled = none;
        $('annotation-front').disabled = none;
        $('annotation-back').disabled = none;
        for (const m of ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom']) {
            $('annotation-align-' + m).disabled = none;
        }
        $('annotation-distribute-h').disabled = _sel.length < 3;
        $('annotation-distribute-v').disabled = _sel.length < 3;
        $('annotation-visible').classList.toggle('pressed-button', !wpd.annotationView.isVisible());
        $('annotation-visible').innerHTML = wpd.annotationView.isVisible() ?
            '<i class="bi bi-eye"></i>' : '<i class="bi bi-eye-slash"></i>';
        $('annotation-panel-style').style.display = _tool === 'panel' ? '' : 'none';
        updateScaleInfo();
        $('annotation-hint').textContent = wpd.gettext('annotation-hint-' + _tool);
        renderObjectList();
        if (wpd.analysis) {
            wpd.analysis.updateButtons();
        }
    }

    function updateDPI(o) {
        const $info = $('annotation-dpi');
        const dpi = o ? imageDPI(o) : null;
        $('annotation-row-dpi').style.display = dpi == null ? 'none' : '';
        if (dpi == null) {
            return;
        }
        $info.textContent = Math.round(dpi) + ' dpi';
        const low = dpi < PRINT_DPI;
        $info.classList.toggle('annotation-dpi-low', low);
        $info.title = low ? wpd.gettext('annotation-dpi-low') : '';
    }

    function round2(v) {
        return v == null ? '' : Math.round(v * 100) / 100;
    }

    function updateScaleInfo() {
        const $info = $('annotation-scale-info');
        if ($info == null) {
            return;
        }
        const show = _tool === 'scalebar' || (getSelected() >= 0 && getObjects()[getSelected()].type === 'scalebar');
        $('annotation-scale-row').style.display = show ? '' : 'none';
        if (!show) {
            return;
        }
        let axes = [];
        try {
            axes = scaleAxes();
        } catch (e) {
            axes = [];
        }
        if (axes.length === 0) {
            $info.textContent = wpd.gettext('annotation-no-scale');
        } else {
            const a = axes[axes.length - 1];
            const cal = a.calibration;
            const px = Math.hypot(cal.getPoint(1).px - cal.getPoint(0).px, cal.getPoint(1).py - cal.getPoint(0).py);
            $info.textContent = round2(px / a.getScaleLength()) + ' px/' + (a.getUnits() || '?') +
                ' (' + a.name + ')';
        }
    }

    // A sidebar input changed: restyle the selected object, or set the
    // style for new objects. `live` previews without an undo step.
    function changeProperty(field, live) {
        let value;
        if (field === 'mark') {
            // a preset label for a bracket
            if (!$('annotation-mark').value) {
                return;
            }
            $('annotation-text').value = $('annotation-mark').value;
            field = 'text';
        }
        if (field === 'text' && getSelected() < 0 && _tool === 'bracket') {
            style().bracketText = $('annotation-text').value;
            return;
        }
        switch (field) {
            case 'cmap':
            case 'show':
                value = $('annotation-' + field).value;
                break;
            case 'min':
            case 'max':
                value = parseFloat($('annotation-' + field).value);
                if (!isFinite(value)) {
                    return;
                }
                break;
            case 'digits':
                value = parseInt($('annotation-digits').value, 10);
                if (!(value >= 1 && value <= 15)) {
                    return;
                }
                break;
            case 'color':
                value = $('annotation-color').value;
                break;
            case 'width':
            case 'size':
            case 'length':
                value = parseFloat($('annotation-' + field).value);
                if (!(value > 0)) {
                    return;
                }
                break;
            case 'dash':
                value = $('annotation-dash').checked;
                break;
            case 'fill':
                value = $('annotation-fill-on').checked ? $('annotation-fill').value : null;
                break;
            case 'bg':
                value = $('annotation-bg-on').checked ? '#ffffff' : null;
                break;
            case 'head':
                value = $('annotation-head').value;
                break;
            case 'labelPos':
                value = $('annotation-labelpos').value;
                break;
            case 'text':
                value = $('annotation-text').value;
                break;
            case 'panelStyle':
                style().panelStyle = $('annotation-panel-style-select').value;
                return;
        }
        if (field !== 'text' && field !== 'length' && field !== 'min' && field !== 'max') {
            style()[field] = value;
            if (field === 'fill' && value) {
                style().fillColor = value;
            }
        }
        if (field === 'labelPos') {
            style().labelPos = value;
        }
        // every selected object that has the field (text: the primary only)
        const targets = field === 'text' || field === 'length' ? [getSelected()].filter(i => i >= 0) : _sel;
        const objects = getObjects().slice();
        let changed = false;
        for (const i of targets) {
            if (fieldsOf(objects[i]).indexOf(ROW_OF[field] || field) < 0) {
                continue;
            }
            const o = clone(objects[i]);
            if (field === 'show' || field === 'digits') {
                o.data[field] = value;
            } else {
                o[field] = value;
            }
            objects[i] = o;
            changed = true;
        }
        if (!changed) {
            return;
        }
        if (live) {
            if (_textEditBefore == null) {
                _textEditBefore = clone(getObjects());
            }
            setObjects(objects);
        } else {
            const before = _textEditBefore || clone(getObjects());
            _textEditBefore = null;
            setObjects(objects);
            commit(before);
        }
    }
    let _textEditBefore = null;

    function toggleVisible() {
        wpd.annotationView.setVisible(!wpd.annotationView.isVisible());
        updateSidebar();
    }

    function setScale() {
        wpd.alignAxes.start('map');
    }

    // Standalone SVG of the current image with its annotations; the
    // annotations are also kept as JSON in <metadata>.
    // On a canvas the SVG has the canvas's physical size and a vector
    // background instead of the image.
    function buildSVG(scale, withData) {
        const size = wpd.graphicsWidget.getImageSize();
        let axes = [];
        try {
            axes = scaleAxes();
        } catch (e) {
            axes = [];
        }
        const canvas = wpd.canvasDocs.current();
        return wpd.annotationView.toSVG({
            width: size.width,
            height: size.height,
            scale: scale || 1,
            size: canvas ? wpd.canvasDocs.physicalSize() : null,
            background: canvas ? canvas.background : null,
            imageURL: canvas ? null : wpd.graphicsWidget.getBase64Image(),
            dataURL: withData ? wpd.graphicsWidget.getBase64DataLayer() : null,
            objects: getObjects(),
            axes: axes,
            metadata: {
                generator: 'WebPlotDigitizer',
                annotations: getObjects()
            }
        });
    }

    // PNG of the SVG at `scale` (1-4x); resolves to a Blob.
    function renderPNG(scale, withData) {
        const svg = buildSVG(scale, withData);
        const size = wpd.graphicsWidget.getImageSize();
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = Math.round(size.width * scale);
                canvas.height = Math.round(size.height * scale);
                const ctx = canvas.getContext('2d');
                // a transparent canvas stays transparent
                if (!wpd.canvasDocs.current()) {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                }
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                canvas.toBlob(resolve, 'image/png');
            };
            img.onerror = reject;
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        });
    }

    function exportOptions() {
        return {
            scale: parseFloat($('annotation-export-scale').value) || 1,
            withData: $('annotation-export-data').checked
        };
    }

    function exportPNG() {
        const o = exportOptions();
        return renderPNG(o.scale, o.withData).then(blob => {
            wpd.download.file(blob, 'wpd_annotated_image.png', 'image/png');
        });
    }

    function exportSVG() {
        const o = exportOptions();
        wpd.download.file(buildSVG(1, o.withData), 'wpd_annotated_image.svg', 'image/svg+xml');
    }

    // A vector PDF of the image or canvas with its annotations, at its size
    // (96 px per inch; a canvas at its physical size).
    function buildPDF() {
        const o = exportOptions();
        return wpd.pdfWriter.fromSVG(buildSVG(1, o.withData), {
            title: 'WebPlotDigitizer'
        });
    }

    function exportPDF() {
        return buildPDF().then(bytes => {
            wpd.download.file(bytes, 'wpd_annotated_image.pdf', 'application/pdf');
        });
    }

    // Copy the PNG to the clipboard (where the browser allows it).
    function copyPNG() {
        const o = exportOptions();
        if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
            return Promise.resolve(false);
        }
        return navigator.clipboard.write([new ClipboardItem({
            'image/png': renderPNG(o.scale, o.withData)
        })]).then(() => true, () => false);
    }

    // Print the image or canvas with its annotations at its size (96 px per
    // inch; a canvas at its physical size): the browser's print dialog
    // saves it as a vector PDF.
    function buildPrintHTML() {
        const o = exportOptions();
        const size = wpd.graphicsWidget.getImageSize();
        const page = wpd.canvasDocs.current() ? wpd.canvasDocs.physicalSize() : {
            width: (size.width / 96).toFixed(3) + 'in',
            height: (size.height / 96).toFixed(3) + 'in'
        };
        let svg = buildSVG(1, o.withData);
        svg = svg.replace(/^<svg([^>]*?) width="[^"]*" height="[^"]*"/,
            `<svg$1 width="${page.width}" height="${page.height}"`);
        return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>WebPlotDigitizer</title><style>' +
            `@page { size: ${page.width} ${page.height}; margin: 0; } ` +
            'html, body { margin: 0; padding: 0; } svg { display: block; }' +
            '</style></head><body>' + svg + '</body></html>';
    }

    function printPDF() {
        const old = document.getElementById('wpd-print-frame');
        if (old) {
            old.remove();
        }
        const $frame = document.createElement('iframe');
        $frame.id = 'wpd-print-frame';
        $frame.style.cssText = 'position: fixed; right: 0; bottom: 0; width: 0; height: 0; border: 0;';
        $frame.onload = () => {
            wpd.annotations.openPrintDialog($frame.contentWindow);
        };
        $frame.srcdoc = buildPrintHTML();
        document.body.appendChild($frame);
    }

    // separate so tests can replace it
    function openPrintDialog(win) {
        win.focus();
        win.print();
    }

    // ------------------------------------------------------------ objects list

    const TYPE_ICONS = {
        line: 'bi-slash-lg',
        rect: 'bi-square',
        ellipse: 'bi-circle',
        polygon: 'bi-pentagon',
        text: 'bi-fonts',
        callout: 'bi-1-circle',
        scalebar: 'bi-rulers',
        image: 'bi-image',
        path: 'bi-bezier2',
        bracket: 'bi-asterisk',
        inset: 'bi-zoom-in',
        colorbar: 'bi-rainbow',
        chart: 'bi-graph-up'
    };

    function objectLabel(o) {
        if ((o.type === 'text' || o.type === 'callout' || o.type === 'bracket' || o.type === 'colorbar') && o.text) {
            return String(o.text).split('\n')[0];
        }
        if (o.type === 'scalebar') {
            return wpd.annotationModel.formatLength(o.length, o.unit);
        }
        if (o.type === 'image' && o.name) {
            return o.name;
        }
        if (o.type === 'chart') {
            return wpd.gettext('annotation-type-chart') + ': ' + o.axes;
        }
        return objectType(o);
    }

    // translated type name of an object
    function objectType(o) {
        const id = o.type === 'line' && o.head !== 'none' ? 'arrow' : o.type === 'text' && o.data ? 'datalabel' :
            o.type;
        return wpd.gettext('annotation-type-' + id);
    }

    function renderObjectList() {
        const $list = $('annotation-objects');
        if ($list == null) {
            return;
        }
        const objects = getObjects();
        $list.innerHTML = '';
        // topmost first, as in a layers panel
        for (let i = objects.length - 1; i >= 0; i--) {
            const o = objects[i];
            const $row = document.createElement('div');
            $row.className = 'annotation-object' + (_sel.indexOf(i) >= 0 ? ' selected' : '') +
                (o.hidden ? ' hidden-object' : '');
            $row.dataset.index = i;
            const $icon = document.createElement('i');
            $icon.className = 'bi ' + (o.type === 'text' && o.data ? 'bi-tag' : TYPE_ICONS[o.type]);
            const $label = document.createElement('span');
            $label.className = 'annotation-object-label';
            $label.textContent = objectLabel(o);
            $label.onclick = (ev) => {
                if (_tool !== 'select') {
                    setTool('select');
                }
                if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
                    toggleSelect(i);
                } else {
                    select(i);
                }
            };
            const $eye = document.createElement('i');
            $eye.className = 'bi annotation-object-toggle ' + (o.hidden ? 'bi-eye-slash' : 'bi-eye');
            $eye.title = wpd.gettext('annotation-toggle-hidden');
            $eye.onclick = () => toggleFlag(i, 'hidden');
            const $lock = document.createElement('i');
            $lock.className = 'bi annotation-object-toggle ' + (o.locked ? 'bi-lock' : 'bi-unlock');
            $lock.title = wpd.gettext('annotation-toggle-locked');
            $lock.onclick = () => toggleFlag(i, 'locked');
            $row.append($icon, $label);
            const dpi = imageDPI(o);
            if (dpi != null && dpi < PRINT_DPI) {
                const $warn = document.createElement('i');
                $warn.className = 'bi bi-exclamation-triangle annotation-dpi-warning';
                $warn.title = Math.round(dpi) + ' dpi: ' + wpd.gettext('annotation-dpi-low');
                $row.append($warn);
            }
            $row.append($eye, $lock);
            $list.appendChild($row);
        }
        $('annotation-objects-empty').style.display = objects.length ? 'none' : '';
    }

    // ------------------------------------------------------------ arrange

    function boundsOf(i) {
        return wpd.annotationView.getBounds(getObjects()[i]);
    }

    // Align the selection's boxes: 'left', 'hcenter', 'right', 'top',
    // 'vcenter', 'bottom'. One object aligns to the page.
    function align(mode) {
        if (_sel.length === 0) {
            return;
        }
        const boxes = _sel.map(boundsOf);
        let ref;
        if (_sel.length === 1) {
            const size = wpd.graphicsWidget.getImageSize();
            ref = {
                x: 0,
                y: 0,
                width: size.width,
                height: size.height
            };
        } else {
            const x0 = Math.min.apply(null, boxes.map(b => b.x)),
                y0 = Math.min.apply(null, boxes.map(b => b.y));
            const x1 = Math.max.apply(null, boxes.map(b => b.x + b.width)),
                y1 = Math.max.apply(null, boxes.map(b => b.y + b.height));
            ref = {
                x: x0,
                y: y0,
                width: x1 - x0,
                height: y1 - y0
            };
        }
        const changes = {};
        _sel.forEach((i, k) => {
            const b = boxes[k];
            let dx = 0,
                dy = 0;
            switch (mode) {
                case 'left':
                    dx = ref.x - b.x;
                    break;
                case 'hcenter':
                    dx = ref.x + ref.width / 2 - (b.x + b.width / 2);
                    break;
                case 'right':
                    dx = ref.x + ref.width - (b.x + b.width);
                    break;
                case 'top':
                    dy = ref.y - b.y;
                    break;
                case 'vcenter':
                    dy = ref.y + ref.height / 2 - (b.y + b.height / 2);
                    break;
                case 'bottom':
                    dy = ref.y + ref.height - (b.y + b.height);
                    break;
            }
            if (dx || dy) {
                changes[i] = wpd.annotationModel.translate(getObjects()[i], dx, dy);
            }
        });
        updateMany(changes);
    }

    // Equal gaps between the selected boxes along 'h' or 'v' (3 or more);
    // the outermost stay put.
    function distribute(axis) {
        if (_sel.length < 3) {
            return;
        }
        const h = axis === 'h';
        const items = _sel.map(i => ({
            i: i,
            b: boundsOf(i)
        })).sort((p, q) => h ? p.b.x - q.b.x : p.b.y - q.b.y);
        const start = h ? items[0].b.x : items[0].b.y;
        const last = items[items.length - 1].b;
        const end = h ? last.x + last.width : last.y + last.height;
        const total = items.reduce((sum, it) => sum + (h ? it.b.width : it.b.height), 0);
        const gap = (end - start - total) / (items.length - 1);
        let pos = start;
        const changes = {};
        for (const it of items) {
            const d = pos - (h ? it.b.x : it.b.y);
            if (Math.abs(d) > 1e-9) {
                changes[it.i] = wpd.annotationModel.translate(getObjects()[it.i], h ? d : 0, h ? 0 : d);
            }
            pos += (h ? it.b.width : it.b.height) + gap;
        }
        updateMany(changes);
    }

    // ------------------------------------------------------------ clipboard

    const CLIP_PREFIX = 'wpd-annotations:';
    let _clipboard = null; // the last copied text

    // The selection as clipboard text (with the data of placed images).
    function copyText() {
        if (_sel.length === 0) {
            return null;
        }
        const objects = _sel.slice().sort((a, b) => a - b).map(i => clone(getObjects()[i]));
        const assets = {};
        for (const o of objects) {
            if (o.ref && _assets[o.ref]) {
                assets[o.ref] = _assets[o.ref];
            }
        }
        _clipboard = CLIP_PREFIX + JSON.stringify({
            objects: objects,
            assets: assets
        });
        return _clipboard;
    }

    function cutText() {
        const text = copyText();
        deleteSelected();
        return text;
    }

    // Paste objects copied from WPD (this or another tab); false if `text`
    // is not such a copy. Pasted objects are offset if the originals are
    // still where they were.
    function pasteText(text) {
        if (typeof text !== 'string' || text.indexOf(CLIP_PREFIX) !== 0) {
            return false;
        }
        let data;
        try {
            data = JSON.parse(text.substr(CLIP_PREFIX.length));
        } catch (e) {
            return false;
        }
        const present = new Set(getObjects().map(o => JSON.stringify(o)));
        const overlap = data.objects.some(o => present.has(JSON.stringify(o)));
        const shift = overlap ? 10 / wpd.annotationView.getScale() : 0;
        const copies = data.objects.map(o => {
            if (o.ref && data.assets && data.assets[o.ref]) {
                o = Object.assign({}, o, {
                    ref: addAsset(data.assets[o.ref])
                });
            }
            return shift ? wpd.annotationModel.translate(o, shift, shift) : o;
        });
        if (_tool !== 'select') {
            setTool('select');
        }
        addMany(copies);
        return true;
    }

    function lastCopied() {
        return _clipboard;
    }

    function typingInField() {
        const a = document.activeElement;
        return a != null && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
    }

    // Ctrl+C / Ctrl+X / Ctrl+V while annotating (not while typing in a field)
    function onClipboard(ev) {
        if (!isActive() || typingInField() || ev.clipboardData == null) {
            return;
        }
        if (ev.type === 'paste') {
            const text = ev.clipboardData.getData('text/plain');
            if (pasteText(text)) {
                ev.preventDefault();
                ev.stopImmediatePropagation();
                return;
            }
            const svg = ev.clipboardData.getData('image/svg+xml') || (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text) ? text : '');
            if (svg && wpd.svgImport) {
                ev.preventDefault();
                ev.stopImmediatePropagation();
                wpd.svgImport.importText(svg);
            }
            return;
        }
        const text = ev.type === 'cut' ? cutText() : copyText();
        if (text) {
            ev.clipboardData.setData('text/plain', text);
            ev.preventDefault();
        }
    }
    if (typeof window !== 'undefined') {
        // capture, so a pasted copy is not also taken as an image to load
        window.addEventListener('copy', onClipboard, true);
        window.addEventListener('cut', onClipboard, true);
        window.addEventListener('paste', onClipboard, true);
    }

    // hide/show or lock/unlock object i (undoable)
    function toggleFlag(i, flag) {
        const o = JSON.parse(JSON.stringify(getObjects()[i]));
        if (o[flag]) {
            delete o[flag];
        } else {
            o[flag] = true;
        }
        update(i, o);
    }

    // focus the text box after placing a label
    function editText() {
        const $t = $('annotation-text');
        if ($t) {
            $t.focus();
            $t.select();
        }
    }

    function undo() {
        wpd.appData.getUndoManager().undo();
    }

    function redo() {
        wpd.appData.getUndoManager().redo();
    }

    return {
        objectLabel: objectLabel,
        objectType: objectType,
        buildPDF: buildPDF,
        exportPDF: exportPDF,
        renameDataset: renameDataset,
        newChart: newChart,
        chartSeries: chartSeries,
        chartAutoRange: chartAutoRange,
        changeChart: changeChart,
        fitChartToPlot: fitChartToPlot,
        dataChanged: dataChanged,
        nearestDataPoint: nearestDataPoint,
        imageDPI: imageDPI,
        currentImageURL: currentImageURL,
        addAsset: addAsset,
        addMany: addMany,
        updateMany: updateMany,
        toggleSelect: toggleSelect,
        setSelection: setSelection,
        getSelection: getSelection,
        align: align,
        distribute: distribute,
        copyText: copyText,
        cutText: cutText,
        pasteText: pasteText,
        lastCopied: lastCopied,
        imageKey: imageKey,
        undo: undo,
        redo: redo,
        getObjects: getObjects,
        setObjects: setObjects,
        scaleAxes: scaleAxes,
        refresh: refresh,
        showDraft: showDraft,
        commit: commit,
        preview: preview,
        add: add,
        update: update,
        select: select,
        getSelected: getSelected,
        deleteSelected: deleteSelected,
        duplicateSelected: duplicateSelected,
        reorder: reorder,
        transformForEdit: transformForEdit,
        undoTransformForEdit: undoTransformForEdit,
        clear: clear,
        renameAxes: renameAxes,
        serialize: serialize,
        load: load,
        start: start,
        stop: stop,
        setTool: setTool,
        getStyle: getStyle,
        changeProperty: changeProperty,
        toggleVisible: toggleVisible,
        setScale: setScale,
        assetURL: assetURL,
        insertImage: insertImage,
        insertImageFile: insertImageFile,
        onImageFileChosen: onImageFileChosen,
        isActive: isActive,
        serializeAssets: serializeAssets,
        buildPrintHTML: buildPrintHTML,
        printPDF: printPDF,
        openPrintDialog: openPrintDialog,
        toggleFlag: toggleFlag,
        buildSVG: buildSVG,
        renderPNG: renderPNG,
        exportPNG: exportPNG,
        exportSVG: exportSVG,
        copyPNG: copyPNG,
        editText: editText
    };
})();

wpd.AnnotationAction = class extends wpd.ReversibleAction {
    // `key`: the image (file, page) the change was made on
    constructor(before, after, key) {
        super();
        this._before = before;
        this._after = after;
        this._key = key;
    }

    execute() {
        wpd.annotations.setObjects(JSON.parse(JSON.stringify(this._after)), this._key);
    }

    undo() {
        wpd.annotations.setObjects(JSON.parse(JSON.stringify(this._before)), this._key);
    }
};
