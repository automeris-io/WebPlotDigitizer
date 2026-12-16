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
    let _selected = -1;
    let _tool = 'select';
    let _style = null; // for new objects; see style()

    function style() {
        if (_style == null) {
            _style = Object.assign(wpd.annotationModel.defaultStyle(), {
                panelStyle: 'A',
                labelPos: 'above'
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
        if (_selected >= getObjects().length) {
            _selected = -1;
        }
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
        if (_selected >= getObjects().length) {
            _selected = -1;
        }
        let axes = [];
        try {
            axes = scaleAxes();
        } catch (e) {
            // no image yet
        }
        wpd.annotationView.setAssetResolver(assetURL);
        wpd.annotationView.render(getObjects(), axes, _selected);
        updateSidebar();
    }

    // Show the objects plus `draft` (a shape being drawn), no selection.
    function showDraft(draft) {
        let axes = [];
        try {
            axes = scaleAxes();
        } catch (e) {
            axes = [];
        }
        const objects = getObjects();
        _selected = -1;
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
        _selected = objects.length - 1;
        setObjects(objects);
        commit(before);
    }

    function update(i, obj) {
        const before = clone(getObjects());
        preview(i, obj);
        commit(before);
    }

    function select(i) {
        _selected = i;
        refresh();
    }

    function getSelected() {
        return _selected;
    }

    function deleteSelected() {
        if (_selected < 0) {
            return;
        }
        const before = clone(getObjects());
        const objects = getObjects().slice();
        objects.splice(_selected, 1);
        _selected = -1;
        setObjects(objects);
        commit(before);
    }

    function duplicateSelected() {
        if (_selected < 0) {
            return;
        }
        const o = getObjects()[_selected];
        const shift = 10 / wpd.annotationView.getScale();
        const copy = wpd.annotationModel.translate(o, shift, shift);
        if (copy.type === 'callout') {
            copy.text = wpd.annotationModel.nextCalloutNumber(getObjects());
        }
        add(copy);
    }

    function reorder(toFront) {
        if (_selected < 0) {
            return;
        }
        const before = clone(getObjects());
        const objects = getObjects().slice();
        const [o] = objects.splice(_selected, 1);
        if (toFront) {
            objects.push(o);
            _selected = objects.length - 1;
        } else {
            objects.unshift(o);
            _selected = 0;
        }
        setObjects(objects);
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
        _selected = -1;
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
        _selected = getObjects().length - 1;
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
                    if (o.type === 'scalebar' && o.axes === from) {
                        o.axes = to;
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
        scalebar: () => new wpd.AnnotationClickTool('scalebar')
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
            _selected = -1;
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
        if (_selected >= 0) {
            _selected = -1;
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
        image: []
    };

    function updateSidebar() {
        const $panel = $('annotation-properties');
        if ($panel == null) {
            return;
        }
        const objects = getObjects();
        const o = _selected >= 0 ? objects[_selected] : null;
        const type = o ? o.type : ({
            arrow: 'line',
            line: 'line',
            panel: 'text'
        } [_tool] || _tool);
        const fields = FIELDS[type] || ['color', 'width', 'dash', 'fill', 'size'];
        const src = o || style();
        for (const f of ['color', 'width', 'dash', 'fill', 'size', 'text', 'head', 'bg', 'length', 'labelPos']) {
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
        $('annotation-delete').disabled = o == null;
        $('annotation-duplicate').disabled = o == null;
        $('annotation-front').disabled = o == null;
        $('annotation-back').disabled = o == null;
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

    function round2(v) {
        return v == null ? '' : Math.round(v * 100) / 100;
    }

    function updateScaleInfo() {
        const $info = $('annotation-scale-info');
        if ($info == null) {
            return;
        }
        const show = _tool === 'scalebar' || (_selected >= 0 && getObjects()[_selected].type === 'scalebar');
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
        switch (field) {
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
        if (field !== 'text' && field !== 'length') {
            style()[field] = value;
            if (field === 'fill' && value) {
                style().fillColor = value;
            }
        }
        if (field === 'labelPos') {
            style().labelPos = value;
        }
        if (_selected < 0) {
            return;
        }
        const o = clone(getObjects()[_selected]);
        if (FIELDS[o.type].indexOf(field) < 0) {
            return;
        }
        o[field] = value;
        if (live) {
            if (_textEditBefore == null) {
                _textEditBefore = clone(getObjects());
            }
            preview(_selected, o);
        } else {
            const before = _textEditBefore || clone(getObjects());
            _textEditBefore = null;
            preview(_selected, o);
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
        image: 'bi-image'
    };

    function objectLabel(o) {
        if ((o.type === 'text' || o.type === 'callout') && o.text) {
            return String(o.text).split('\n')[0];
        }
        if (o.type === 'scalebar') {
            return wpd.annotationModel.formatLength(o.length, o.unit);
        }
        if (o.type === 'image' && o.name) {
            return o.name;
        }
        const id = o.type === 'line' && o.head !== 'none' ? 'arrow' : o.type;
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
            $row.className = 'annotation-object' + (i === _selected ? ' selected' : '') +
                (o.hidden ? ' hidden-object' : '');
            $row.dataset.index = i;
            const $icon = document.createElement('i');
            $icon.className = 'bi ' + TYPE_ICONS[o.type];
            const $label = document.createElement('span');
            $label.className = 'annotation-object-label';
            $label.textContent = objectLabel(o);
            $label.onclick = () => {
                if (_tool !== 'select') {
                    setTool('select');
                }
                select(i);
            };
            const $eye = document.createElement('i');
            $eye.className = 'bi annotation-object-toggle ' + (o.hidden ? 'bi-eye-slash' : 'bi-eye');
            $eye.title = wpd.gettext('annotation-toggle-hidden');
            $eye.onclick = () => toggleFlag(i, 'hidden');
            const $lock = document.createElement('i');
            $lock.className = 'bi annotation-object-toggle ' + (o.locked ? 'bi-lock' : 'bi-unlock');
            $lock.title = wpd.gettext('annotation-toggle-locked');
            $lock.onclick = () => toggleFlag(i, 'locked');
            $row.append($icon, $label, $eye, $lock);
            $list.appendChild($row);
        }
        $('annotation-objects-empty').style.display = objects.length ? 'none' : '';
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
