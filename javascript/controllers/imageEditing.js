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

// Image edits of each image (file, and page of a PDF): a list of operations
// replayed on the original pixels (see wpd.imagePipeline), plus grid removal
// and a tone adjustment. The edits are saved in projects, so the original
// image file is kept and the edits are applied again when it is loaded.
wpd.imageEdits = (function() {
    let _edits = {}; // file index -> page -> {ops, grid, adjust}
    let _source = null; // unedited pixels of the current image
    let _cache = {};

    function imageKey() {
        const fileManager = wpd.appData.getFileManager();
        const pageManager = wpd.appData.getPageManager();
        return {
            file: String(fileManager.currentFileIndex()),
            page: String(pageManager ? pageManager.currentPage() : 1)
        };
    }

    function isEmpty(edits) {
        return edits == null || (edits.ops.length === 0 && edits.grid == null &&
            wpd.imagePipeline.isIdentityAdjust(edits.adjust));
    }

    // Edits of the current image; `create` adds an empty entry when missing.
    function getEdits(create) {
        const key = imageKey();
        const byPage = _edits[key.file];
        if (byPage != null && byPage[key.page] != null) {
            return byPage[key.page];
        }
        const edits = {
            ops: [],
            grid: null,
            adjust: null
        };
        if (create) {
            _edits[key.file] = _edits[key.file] || {};
            _edits[key.file][key.page] = edits;
        }
        return edits;
    }

    function hasSource() {
        return _source != null;
    }

    function getSourceSize() {
        return {
            width: _source.width,
            height: _source.height
        };
    }

    // Everything placed on the current image.
    function currentObjects() {
        const plotData = wpd.appData.getPlotData();
        const datasets = wpd.appData.getCurrentDatasets();
        return {
            axes: wpd.appData.getCurrentAxes(),
            datasets: datasets,
            measurements: wpd.appData.getCurrentMeasurements(),
            detectionData: datasets.map(ds => plotData.getAutoDetectionDataForDataset(ds))
                .filter(dd => dd != null),
            gridData: plotData.getGridDetectionData()
        };
    }

    // Called with the unedited pixels whenever an image (or PDF page) is
    // loaded; returns the image to use for extraction.
    function onImageLoaded(imageData) {
        _source = imageData;
        _cache = {};
        const edits = getEdits(false);
        if (isEmpty(edits)) {
            return imageData;
        }
        return show(false);
    }

    // the top colors of an image (the same image after an undo or a
    // re-render: not counted again)
    const _topColors = new WeakMap();

    function topColorsOf(img) {
        let colors = _topColors.get(img);
        if (colors == null) {
            colors = wpd.colorAnalyzer.getTopColors(img);
            _topColors.set(img, colors);
        }
        return colors;
    }

    // Render the current edits and put them on screen.
    function show(keepZoom) {
        if (_source == null) {
            return null;
        }
        const out = wpd.imagePipeline.render(_source, getEdits(false), _cache);
        display(out.extract, out.view, keepZoom);
        wpd.appData.getPlotData().setTopColors(topColorsOf(out.extract));
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.imageEditing.updateUI();
        return out.extract;
    }

    // Show `adjust` without recording it (live preview while editing tones);
    // extraction keeps using the recorded edits until the preview is applied.
    function preview(adjust) {
        if (_source == null) {
            return;
        }
        const edits = getEdits(false);
        const recorded = wpd.imagePipeline.render(_source, edits, _cache);
        const previewed = wpd.imagePipeline.render(_source, Object.assign({}, edits, {
            adjust: adjust
        }), _cache);
        display(recorded.extract, previewed.view, true);
    }

    // Show the edits with `op` added, without recording it (cleaning
    // preview); null shows the recorded edits.
    // Show new pixels. Loading them removes the active tool; the erase
    // tool, which only reads where boxes are dragged, is put back so it
    // stays on through previews and for the next box.
    function display(extract, view, keepZoom) {
        const tool = wpd.graphicsWidget.getActiveTool();
        wpd.graphicsWidget.setImageData(extract, view, keepZoom);
        if (tool instanceof wpd.EraseTool) {
            wpd.graphicsWidget.setTool(tool);
        }
    }

    function previewOp(op) {
        if (_source == null) {
            return;
        }
        const edits = getEdits(false);
        const recorded = wpd.imagePipeline.render(_source, edits, _cache);
        if (op == null) {
            display(recorded.extract, recorded.view, true);
            return;
        }
        // the same cache: the recorded edits' image is kept (the last two
        // results are), so each preview runs only the previewed op, and
        // applying it finds the result cached
        const previewed = wpd.imagePipeline.render(_source, Object.assign({}, edits, {
            ops: edits.ops.concat([op])
        }), _cache);
        display(recorded.extract, previewed.view, true);
    }

    // The geometric result before tone adjustment (for histograms, deskew).
    function getUnadjustedImage() {
        if (_source == null) {
            return null;
        }
        const edits = getEdits(false);
        return wpd.imagePipeline.render(_source, Object.assign({}, edits, {
            adjust: null
        }), _cache).extract;
    }

    // Move grid removal pixels through geometry g.
    function transformGrid(grid, g) {
        if (grid == null) {
            return null;
        }
        const move = (runs) => {
            const pixels = new Set(wpd.rle.decode(runs));
            const moved = wpd.imageTransform.transformMask(pixels, g.inputWidth, g.inputHeight,
                g.inverse, g.forward, g.width, g.height);
            return wpd.rle.encode(Array.from(moved).sort((a, b) => a - b));
        };
        const out = Object.assign({}, grid, {
            pixels: move(grid.pixels)
        });
        if (grid.pixels2 != null) {
            out.pixels2 = move(grid.pixels2);
        }
        return out;
    }

    // A grid removal edit: `pixels` (a Set of pixel indices of the current
    // image) painted with `fill` ([r, g, b]), or with `repair` ({sets: [Set,
    // Set], colors, paper, lines}, from wpd.gridRemoval) the lines repaired
    // (pixels: the first set, pixels2: the second; lines: how many). null
    // when there is nothing to remove.
    function gridEdit(pixels, fill, repair) {
        const encode = (set) => wpd.rle.encode(Array.from(set).sort((a, b) => a - b));
        if (repair != null) {
            const [a, b] = repair.sets;
            if (a.size + b.size === 0) {
                return null;
            }
            const grid = {
                mode: 'repair',
                pixels: encode(a),
                pixels2: encode(b),
                colors: repair.colors.map((c) => [c[0], c[1], c[2]]),
                paper: [repair.paper[0], repair.paper[1], repair.paper[2]],
                fill: [repair.paper[0], repair.paper[1], repair.paper[2], 255]
            };
            if (repair.lines != null) {
                grid.lines = repair.lines;
            }
            return grid;
        }
        if (pixels == null || pixels.size === 0) {
            return null;
        }
        return {
            pixels: encode(pixels),
            fill: [fill[0], fill[1], fill[2], 255]
        };
    }

    // Set the grid removal of the current image (not undoable; the sidebar
    // uses setGridEdit); arguments as gridEdit, null removes it.
    function setGridRemoval(pixels, fill, repair) {
        getEdits(true).grid = gridEdit(pixels, fill, repair);
        return show(true);
    }

    // Change the grid removal from `before` to `after` (gridEdit's form or
    // null) as an undoable action.
    function setGridEdit(before, after) {
        const action = new wpd.GridRemovalAction(before, after);
        wpd.appData.getUndoManager().insertAction(action);
        action.execute();
    }

    // The image of the current edits without the grid removal (and tone
    // adjustment): what grid detection reads.
    function getImageWithoutGrid() {
        if (_source == null) {
            return null;
        }
        return wpd.imagePipeline.render(_source, Object.assign({}, getEdits(false), {
            grid: null,
            adjust: null
        }), _cache).extract;
    }

    // Show the image without its grid removal (while lines are picked);
    // show(true) puts the edits back.
    function showWithoutGrid() {
        if (_source == null) {
            return;
        }
        const out = wpd.imagePipeline.render(_source, Object.assign({}, getEdits(false), {
            grid: null
        }), _cache);
        display(out.extract, out.view, true);
    }

    function clear() {
        _edits = {};
        _source = null;
        _cache = {};
    }

    // For saving: only images that have edits.
    function serialize() {
        const out = {};
        for (const file in _edits) {
            for (const page in _edits[file]) {
                const edits = _edits[file][page];
                if (!isEmpty(edits)) {
                    out[file] = out[file] || {};
                    out[file][page] = JSON.parse(JSON.stringify(edits));
                }
            }
        }
        return Object.keys(out).length ? out : null;
    }

    // From a saved project. Objects in the project are already placed on
    // the edited images, so only the current image is redrawn.
    function load(saved) {
        _edits = {};
        if (saved != null) {
            for (const file in saved) {
                _edits[file] = {};
                for (const page in saved[file]) {
                    const e = saved[file][page] || {};
                    _edits[file][page] = {
                        ops: Array.isArray(e.ops) ? e.ops : [],
                        grid: e.grid || null,
                        adjust: e.adjust || null
                    };
                }
            }
        }
        if (_source != null) {
            show(false);
        }
    }

    // One line per edit, for the edit log.
    function describe() {
        const edits = getEdits(false);
        const lines = edits.ops.map(op => wpd.imagePipeline.describeOp(op));
        if (edits.grid != null) {
            lines.push(wpd.imagePipeline.describeOp({
                type: 'paint',
                reason: 'grid'
            }));
        }
        const adjust = wpd.imagePipeline.describeAdjust(edits.adjust);
        if (adjust != null) {
            lines.push(adjust);
        }
        return lines;
    }

    return {
        getEdits: getEdits,
        hasSource: hasSource,
        getSourceSize: getSourceSize,
        currentObjects: currentObjects,
        onImageLoaded: onImageLoaded,
        show: show,
        preview: preview,
        previewOp: previewOp,
        getUnadjustedImage: getUnadjustedImage,
        transformGrid: transformGrid,
        setGridRemoval: setGridRemoval,
        gridEdit: gridEdit,
        setGridEdit: setGridEdit,
        getImageWithoutGrid: getImageWithoutGrid,
        showWithoutGrid: showWithoutGrid,
        clear: clear,
        serialize: serialize,
        load: load,
        describe: describe
    };
})();

// saved in the project's misc.imageEdits; loaded first, as the objects just
// loaded are placed on the edited images
wpd.projectExtras.register({
    name: 'imageEdits',
    label: () => wpd.gettext('image-edits'),
    order: 10,
    save: () => ({
        imageEdits: wpd.imageEdits.serialize()
    }),
    load: (misc) => wpd.imageEdits.load(misc.imageEdits),
    clear: () => wpd.imageEdits.clear()
});

// Add one image op (crop, rotate, flip, perspective, resample) to the
// current image and move everything on the image with it.
wpd.ImageOpAction = class extends wpd.ReversibleAction {
    constructor(op) {
        super();
        this._op = op;
    }

    execute() {
        const edits = wpd.imageEdits.getEdits(true);
        const size = wpd.graphicsWidget.getImageSize();
        const g = Object.assign({
            inputWidth: size.width,
            inputHeight: size.height
        }, wpd.imagePipeline.opGeometry(this._op, size.width, size.height));
        const objects = wpd.imageEdits.currentObjects();
        this._masksBefore = wpd.imageTransform.snapshotMasks(objects);
        wpd.imageTransform.apply(objects, g);
        this._masksAfter = wpd.imageTransform.snapshotMasks(objects);
        this._annotations = wpd.annotations.transformForEdit(g.forward);
        this._gridBefore = edits.grid;
        edits.grid = wpd.imageEdits.transformGrid(edits.grid, g);
        this._gridAfter = edits.grid;
        edits.ops.push(this._op);
        this._geometry = g;
        wpd.imageEdits.show(this._op.type === 'crop');
    }

    undo() {
        const edits = wpd.imageEdits.getEdits(false);
        const index = edits.ops.lastIndexOf(this._op);
        if (index < 0) {
            return;
        }
        edits.ops.splice(index, 1);
        const g = this._geometry;
        wpd.imageTransform.unapply(wpd.imageEdits.currentObjects(), g, this._masksBefore,
            this._masksAfter);
        wpd.annotations.undoTransformForEdit(this._annotations, g.inverse);
        if (edits.grid === this._gridAfter) {
            edits.grid = this._gridBefore;
        } else {
            edits.grid = wpd.imageEdits.transformGrid(edits.grid,
                wpd.imageTransform.invertGeometry(g));
        }
        wpd.imageEdits.show(this._op.type === 'crop');
    }
};

// Change the grid removal of the current image (wpd.imageEdits.gridEdit's
// form, or null).
wpd.GridRemovalAction = class extends wpd.ReversibleAction {
    constructor(before, after) {
        super();
        this._before = before;
        this._after = after;
    }

    execute() {
        wpd.imageEdits.getEdits(true).grid = this._after;
        wpd.imageEdits.show(true);
    }

    undo() {
        wpd.imageEdits.getEdits(true).grid = this._before;
        wpd.imageEdits.show(true);
    }
};

// Change the tone adjustment of the current image.
wpd.ImageAdjustAction = class extends wpd.ReversibleAction {
    constructor(before, after) {
        super();
        this._before = before;
        this._after = after;
    }

    execute() {
        wpd.imageEdits.getEdits(true).adjust = this._after;
        wpd.imageEdits.show(true);
    }

    undo() {
        wpd.imageEdits.getEdits(true).adjust = this._before;
        wpd.imageEdits.show(true);
    }
};

// Remove all edits of the current image (back to the original pixels).
wpd.ImageRevertAction = class extends wpd.ReversibleAction {
    execute() {
        const edits = wpd.imageEdits.getEdits(true);
        const src = wpd.imageEdits.getSourceSize();
        this._saved = {
            ops: edits.ops.slice(),
            grid: edits.grid,
            adjust: edits.adjust
        };
        this._geometry = Object.assign({
            inputWidth: src.width,
            inputHeight: src.height
        }, wpd.imagePipeline.composeGeometry(edits.ops, src.width, src.height));
        const objects = wpd.imageEdits.currentObjects();
        const inverse = wpd.imageTransform.invertGeometry(this._geometry);
        this._masksBefore = wpd.imageTransform.snapshotMasks(objects);
        wpd.imageTransform.apply(objects, inverse);
        this._masksAfter = wpd.imageTransform.snapshotMasks(objects);
        this._annotations = wpd.annotations.transformForEdit(inverse.forward);
        edits.ops = [];
        edits.grid = null;
        edits.adjust = null;
        wpd.imageEdits.show(false);
    }

    undo() {
        const edits = wpd.imageEdits.getEdits(true);
        const inverse = wpd.imageTransform.invertGeometry(this._geometry);
        wpd.imageTransform.unapply(wpd.imageEdits.currentObjects(), inverse, this._masksBefore,
            this._masksAfter);
        wpd.annotations.undoTransformForEdit(this._annotations, inverse.inverse);
        edits.ops = this._saved.ops.slice();
        edits.grid = this._saved.grid;
        edits.adjust = this._saved.adjust;
        wpd.imageEdits.show(false);
    }
};

// Image Editing sidebar
wpd.imageEditing = (function() {
    let _panel = null; // open tool panel: rotate | resize | adjust | perspective | crop
    let _adjust = null; // tone adjustment being edited
    let _previewTimer = null;
    let _clean = null; // cleaning op being previewed

    function showImageInfo() {
        const $imageDimensions = document.getElementById('image-info-dimensions');
        const imageInfo = wpd.imageManager.getImageInfo();
        $imageDimensions.innerHTML = '(' + imageInfo.width + 'x' + imageInfo.height + ')';

        if (wpd.appData.isMultipage()) {
            const $imagePages = document.getElementById('image-info-pages');
            $imagePages.innerHTML = wpd.appData.getPageManager().pageCount();
        }
        wpd.popup.show('image-info-popup');
    }

    function insert(action) {
        wpd.appData.getUndoManager().insertAction(action);
        action.execute();
    }

    function applyOp(op) {
        insert(new wpd.ImageOpAction(op));
    }

    // ------------------------------------------------------------ panels

    function showPanel(name) {
        const wasAdjusting = _panel === 'adjust',
            wasCleaning = _panel === 'clean';
        if (_panel === name) {
            name = null; // clicking the active tool closes it
        }
        _panel = name;
        if (wasCleaning && name !== 'clean') {
            discardClean();
        }
        if (wasAdjusting && name !== 'adjust') {
            // discard an unapplied preview
            _adjust = null;
            wpd.imageEdits.show(true);
        }
        const tool = wpd.graphicsWidget.getActiveTool ? wpd.graphicsWidget.getActiveTool() : null;
        if ((tool instanceof wpd.CropTool && name !== 'crop' && name !== 'clean') ||
            (tool instanceof wpd.PerspectiveTool && name !== 'perspective')) {
            wpd.graphicsWidget.removeTool();
        }
        updatePanels();
    }

    function updatePanels() {
        const panels = ['crop', 'rotate', 'perspective', 'resize', 'adjust', 'clean'];
        for (const p of panels) {
            const $panel = document.getElementById('image-editing-panel-' + p);
            const $button = document.getElementById('image-editing-' + p);
            if ($panel) {
                $panel.style.display = _panel === p ? 'block' : 'none';
            }
            if ($button) {
                $button.classList.toggle('pressed-button', _panel === p);
            }
        }
    }

    function closePanel() {
        if (_panel === 'clean') {
            discardClean();
        }
        _panel = null;
        updatePanels();
    }

    function startImageCrop() {
        showPanel('crop');
        if (_panel === 'crop') {
            wpd.graphicsWidget.setTool(new wpd.CropTool());
        }
    }

    // crop box from two corners (image pixels, rounded to the nearest pixel
    // edge), clamped to the image
    function crop(x0, y0, x1, y1) {
        const size = wpd.graphicsWidget.getImageSize();
        const xmin = Math.max(0, Math.round(Math.min(x0, x1))),
            ymin = Math.max(0, Math.round(Math.min(y0, y1)));
        const xmax = Math.min(size.width, Math.round(Math.max(x0, x1))),
            ymax = Math.min(size.height, Math.round(Math.max(y0, y1)));
        if (xmax - xmin < 2 || ymax - ymin < 2) {
            return;
        }
        closePanel();
        applyOp({
            type: 'crop',
            x: xmin,
            y: ymin,
            width: xmax - xmin,
            height: ymax - ymin
        });
    }

    function startRotate() {
        showPanel('rotate');
        if (_panel === 'rotate') {
            document.getElementById('image-editing-tilt-info').textContent = '';
        }
    }

    function rotate(degrees) {
        if (!isFinite(degrees) || degrees === 0) {
            return;
        }
        applyOp({
            type: 'rotate',
            degrees: degrees
        });
    }

    function applyRotate() {
        const $angle = document.getElementById('image-editing-angle');
        const degrees = parseFloat($angle.value);
        if (!isFinite(degrees) || degrees === 0) {
            return;
        }
        rotate(degrees);
        $angle.value = 0;
        document.getElementById('image-editing-tilt-info').textContent = '';
    }

    // Measure the tilt of the image and put the correcting angle in the box.
    function detectTilt() {
        const img = wpd.imageEdits.getUnadjustedImage();
        if (img == null) {
            return;
        }
        const est = wpd.imagePipeline.estimateSkew(img);
        const $info = document.getElementById('image-editing-tilt-info');
        if (est.confidence < 1.5 || est.degrees === 0) {
            document.getElementById('image-editing-angle').value = 0;
            $info.textContent = wpd.gettext('image-editing-no-tilt');
        } else {
            document.getElementById('image-editing-angle').value = (-est.degrees).toFixed(2);
            $info.textContent = wpd.gettext('image-editing-tilt-found').replace('%s',
                Math.abs(est.degrees).toFixed(2));
        }
    }

    function flip(axis) {
        applyOp({
            type: 'flip',
            axis: axis
        });
    }

    function startPerspective() {
        showPanel('perspective');
        if (_panel === 'perspective') {
            wpd.graphicsWidget.setTool(new wpd.PerspectiveTool());
        }
    }

    function applyPerspective(corners) {
        if (corners == null) {
            const tool = wpd.graphicsWidget.getActiveTool();
            if (!(tool instanceof wpd.PerspectiveTool)) {
                return;
            }
            corners = tool.getCorners();
        }
        const ordered = orderCorners(corners);
        const size = wpd.imagePipeline.perspectiveOutputSize(ordered);
        closePanel();
        wpd.graphicsWidget.removeTool();
        applyOp({
            type: 'perspective',
            corners: ordered,
            width: size.width,
            height: size.height
        });
    }

    // Order four points as top-left, top-right, bottom-right, bottom-left.
    function orderCorners(points) {
        const cx = points.reduce((s, p) => s + p[0], 0) / 4,
            cy = points.reduce((s, p) => s + p[1], 0) / 4;
        const sorted = points.slice().sort((a, b) =>
            Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
        // sorted clockwise on screen (y down) starting near -180°; start at top-left
        let start = 0;
        for (let i = 1; i < 4; i++) {
            if (sorted[i][0] + sorted[i][1] < sorted[start][0] + sorted[start][1]) {
                start = i;
            }
        }
        return [0, 1, 2, 3].map(k => sorted[(start + k) % 4].map(v => Math.round(v * 100) / 100));
    }

    function startResize() {
        showPanel('resize');
        if (_panel === 'resize') {
            updateResizeInfo();
        }
    }

    function updateResizeInfo() {
        const scale = parseFloat(document.getElementById('image-editing-scale').value);
        const size = wpd.graphicsWidget.getImageSize();
        const $info = document.getElementById('image-editing-resize-info');
        if (isFinite(scale) && scale > 0) {
            $info.textContent = size.width + '×' + size.height + ' → ' +
                Math.max(1, Math.round(size.width * scale)) + '×' +
                Math.max(1, Math.round(size.height * scale)) + ' px';
        } else {
            $info.textContent = '';
        }
    }

    function applyResize() {
        const scale = parseFloat(document.getElementById('image-editing-scale').value);
        const method = document.getElementById('image-editing-resample-method').value;
        const size = wpd.graphicsWidget.getImageSize();
        if (!isFinite(scale) || scale <= 0 || scale === 1 ||
            size.width * size.height * scale * scale > 64e6) {
            return;
        }
        closePanel();
        applyOp({
            type: 'resample',
            scale: scale,
            method: method
        });
    }

    // ------------------------------------------------------------ tones

    const ADJUST_FIELDS = ['brightness', 'contrast', 'gamma', 'black', 'white'];

    function startAdjust() {
        showPanel('adjust');
        if (_panel !== 'adjust') {
            return;
        }
        const current = wpd.imageEdits.getEdits(false).adjust;
        _adjust = Object.assign(wpd.imagePipeline.defaultAdjust(), current || {});
        syncAdjustInputs();
        drawHistogram();
    }

    function syncAdjustInputs() {
        for (const f of ADJUST_FIELDS) {
            document.getElementById('image-adjust-' + f).value = _adjust[f];
            document.getElementById('image-adjust-' + f + '-value').textContent = _adjust[f];
        }
        document.getElementById('image-adjust-channel').value = _adjust.channel;
        document.getElementById('image-adjust-invert').checked = _adjust.invert;
        document.getElementById('image-adjust-polarity').checked = _adjust.polarity;
        document.getElementById('image-adjust-extract').checked = _adjust.use === 'extract';
    }

    function changeAdjust() {
        if (_adjust == null) {
            return;
        }
        for (const f of ADJUST_FIELDS) {
            const v = parseFloat(document.getElementById('image-adjust-' + f).value);
            _adjust[f] = v;
            document.getElementById('image-adjust-' + f + '-value').textContent = v;
        }
        _adjust.channel = document.getElementById('image-adjust-channel').value;
        _adjust.invert = document.getElementById('image-adjust-invert').checked;
        _adjust.polarity = document.getElementById('image-adjust-polarity').checked;
        _adjust.use = document.getElementById('image-adjust-extract').checked ? 'extract' : 'view';
        // coalesce slider drags into one redraw per frame
        if (_previewTimer == null) {
            _previewTimer = setTimeout(() => {
                _previewTimer = null;
                if (_adjust != null) {
                    wpd.imageEdits.preview(Object.assign({}, _adjust));
                    drawHistogram();
                }
            }, 30);
        }
    }

    function resetAdjust() {
        _adjust = wpd.imagePipeline.defaultAdjust();
        syncAdjustInputs();
        wpd.imageEdits.preview(null);
        drawHistogram();
    }

    function applyAdjust() {
        if (_adjust == null) {
            return;
        }
        const before = wpd.imageEdits.getEdits(false).adjust;
        const after = wpd.imagePipeline.isIdentityAdjust(_adjust) ? null : Object.assign({}, _adjust);
        _adjust = null;
        _panel = null;
        updatePanels();
        if (JSON.stringify(before) === JSON.stringify(after)) {
            wpd.imageEdits.show(true);
            return;
        }
        insert(new wpd.ImageAdjustAction(before, after));
    }

    // Luminance histogram of the unadjusted image, with the levels marked.
    function drawHistogram() {
        const $canvas = document.getElementById('image-adjust-histogram');
        const img = wpd.imageEdits.getUnadjustedImage();
        if ($canvas == null || img == null) {
            return;
        }
        const hist = new Float64Array(256);
        const d = img.data,
            step = Math.max(1, Math.floor(d.length / 4 / 200000)) * 4;
        for (let i = 0; i < d.length; i += step) {
            hist[Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])]++;
        }
        // log scale so paper white does not flatten everything else
        let max = 0;
        for (let v = 0; v < 256; v++) {
            hist[v] = Math.log1p(hist[v]);
            max = Math.max(max, hist[v]);
        }
        const ctx = $canvas.getContext('2d'),
            w = $canvas.width,
            h = $canvas.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#f4f4f4';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#888';
        for (let v = 0; v < 256; v++) {
            const bh = max > 0 ? hist[v] / max * (h - 2) : 0;
            const x = v / 256 * w;
            ctx.fillRect(x, h - bh, Math.max(1, w / 256), bh);
        }
        if (_adjust != null) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
            ctx.fillRect(0, 0, _adjust.black / 256 * w, h);
            ctx.fillRect(_adjust.white / 256 * w, 0, w - _adjust.white / 256 * w, h);
        }
    }

    // ------------------------------------------------------------ cleaning

    // which inputs each cleaning op uses
    const CLEAN_ROWS = {
        flatten: ['radius', 'background'],
        median: ['strength'],
        sharpen: ['amount', 'sigma'],
        threshold: ['method', 'window'],
        posterize: ['colors', 'swatches'],
        removeColor: ['swatches', 'color', 'tolerance'],
        erase: ['erase']
    };
    const CLEAN_INPUTS = ['radius', 'background', 'strength', 'amount', 'sigma', 'method', 'window',
        'colors', 'swatches', 'color', 'tolerance', 'erase'
    ];
    let _swatches = null;

    function $(id) {
        return document.getElementById(id);
    }

    function startClean() {
        showPanel('clean');
        if (_panel !== 'clean') {
            return;
        }
        _swatches = null;
        changeCleanOp();
    }

    function changeCleanOp() {
        const op = $('image-clean-op').value;
        for (const r of CLEAN_INPUTS) {
            $('image-clean-row-' + r).style.display = CLEAN_ROWS[op].indexOf(r) >= 0 ? '' : 'none';
        }
        if (CLEAN_ROWS[op].indexOf('swatches') >= 0) {
            renderSwatches();
        }
        const tool = wpd.graphicsWidget.getActiveTool ? wpd.graphicsWidget.getActiveTool() : null;
        if (op === 'erase') {
            if (!(tool instanceof wpd.EraseTool)) {
                wpd.graphicsWidget.setTool(new wpd.EraseTool());
            }
        } else if (tool instanceof wpd.EraseTool) {
            wpd.graphicsWidget.removeTool();
        }
        $('image-clean-apply').style.display = op === 'erase' ? 'none' : '';
        changeClean();
    }

    // Main colors of the current image, as swatches to pick from.
    function renderSwatches() {
        const img = wpd.imageEdits.getUnadjustedImage();
        if (img == null) {
            return;
        }
        if (_swatches == null) {
            _swatches = wpd.imageCleaning.palette(img, 8);
        }
        const $box = $('image-clean-swatches');
        $box.innerHTML = '';
        _swatches.forEach((c) => {
            const $s = document.createElement('span');
            $s.className = 'image-clean-swatch';
            $s.style.background = wpd.imageCleaning.hex(c);
            $s.title = wpd.imageCleaning.hex(c);
            $s.onclick = () => {
                $('image-clean-color').value = wpd.imageCleaning.hex(c);
                changeClean();
            };
            $box.appendChild($s);
        });
    }

    function hexToRGB(h) {
        return [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16));
    }

    // the op described by the panel's inputs (null for erase)
    function cleanOp() {
        const type = $('image-clean-op').value;
        const num = (id) => parseFloat($(id).value);
        for (const id of ['radius', 'amount', 'sigma', 'window', 'colors', 'tolerance']) {
            $('image-clean-' + id + '-value').textContent = $('image-clean-' + id).value;
        }
        switch (type) {
            case 'flatten':
                return {
                    type: type,
                        radius: num('image-clean-radius'),
                        background: $('image-clean-background').value
                };
            case 'median':
                return {
                    type: type,
                        radius: parseInt($('image-clean-strength').value, 10)
                };
            case 'sharpen':
                return {
                    type: type,
                        amount: num('image-clean-amount'),
                        radius: num('image-clean-sigma')
                };
            case 'threshold':
                return $('image-clean-method').value === 'adaptive' ? {
                    type: type,
                    method: 'adaptive',
                    window: num('image-clean-window')
                } : {
                    type: type,
                    method: 'otsu'
                };
            case 'posterize': {
                const img = wpd.imageEdits.getUnadjustedImage();
                return {
                    type: type,
                    palette: img ? wpd.imageCleaning.palette(img, num('image-clean-colors')) : []
                };
            }
            case 'removeColor': {
                const img = wpd.imageEdits.getUnadjustedImage();
                const pal = _swatches || (img ? wpd.imageCleaning.palette(img, 8) : [
                    [255, 255, 255]
                ]);
                const color = hexToRGB($('image-clean-color').value);
                // fill with the main (paper) color, unless that is the color removed
                const paper = pal.find(c => Math.hypot(c[0] - color[0], c[1] - color[1], c[2] - color[2]) >
                    num('image-clean-tolerance')) || [255, 255, 255];
                return {
                    type: type,
                    color: color,
                    tolerance: num('image-clean-tolerance'),
                    fill: paper
                };
            }
        }
        return null;
    }

    // inputs changed: preview (coalesced)
    function changeClean() {
        _clean = cleanOp();
        if ($('image-clean-op').value === 'posterize') {
            // show the palette that will be used
            const $box = $('image-clean-swatches');
            $box.innerHTML = '';
            for (const c of (_clean.palette || [])) {
                const $s = document.createElement('span');
                $s.className = 'image-clean-swatch';
                $s.style.background = wpd.imageCleaning.hex(c);
                $s.title = wpd.imageCleaning.hex(c);
                $box.appendChild($s);
            }
        }
        clearTimeout(_previewTimer);
        _previewTimer = setTimeout(() => {
            _previewTimer = null;
            if (_panel === 'clean') {
                wpd.imageEdits.previewOp(_clean);
            }
        }, 120);
    }

    function applyClean() {
        const op = _clean || cleanOp();
        if (op == null) {
            return;
        }
        _clean = null;
        closePanel();
        applyOp(op);
    }

    function discardClean() {
        clearTimeout(_previewTimer);
        _previewTimer = null;
        _clean = null;
        const tool = wpd.graphicsWidget.getActiveTool ? wpd.graphicsWidget.getActiveTool() : null;
        if (tool instanceof wpd.EraseTool) {
            wpd.graphicsWidget.removeTool();
        }
        wpd.imageEdits.previewOp(null);
    }

    // Erase a box (two corners in image pixels): fill it with the color
    // around it. The erase tool stays on for the next box.
    function eraseBox(x0, y0, x1, y1) {
        const size = wpd.graphicsWidget.getImageSize();
        const xmin = Math.max(0, Math.round(Math.min(x0, x1))),
            ymin = Math.max(0, Math.round(Math.min(y0, y1)));
        const xmax = Math.min(size.width, Math.round(Math.max(x0, x1))),
            ymax = Math.min(size.height, Math.round(Math.max(y0, y1)));
        if (xmax - xmin < 1 || ymax - ymin < 1) {
            return;
        }
        const img = wpd.imageEdits.getUnadjustedImage();
        applyOp({
            type: 'erase',
            x: xmin,
            y: ymin,
            width: xmax - xmin,
            height: ymax - ymin,
            fill: wpd.imageCleaning.surroundingColor(img, xmin, ymin, xmax - xmin, ymax - ymin)
        });
    }

    // ------------------------------------------------------------ edit log

    function revert() {
        const edits = wpd.imageEdits.getEdits(false);
        if (edits.ops.length === 0 && edits.grid == null && edits.adjust == null) {
            return;
        }
        closePanel();
        insert(new wpd.ImageRevertAction());
    }

    function copyLog() {
        const text = wpd.imageEdits.describe().map((line, i) => (i + 1) + '. ' + line).join('\n');
        if (navigator.clipboard && text) {
            navigator.clipboard.writeText(text).catch(() => {});
        }
    }

    function updateUI() {
        const $log = document.getElementById('image-editing-log');
        if ($log == null) {
            return;
        }
        const lines = wpd.imageEdits.describe();
        $log.innerHTML = '';
        for (const line of lines) {
            const $li = document.createElement('li');
            $li.textContent = line;
            $log.appendChild($li);
        }
        document.getElementById('image-editing-log-empty').style.display = lines.length ? 'none' : 'block';
        document.getElementById('image-editing-revert').disabled = lines.length === 0;
        document.getElementById('image-editing-copy-log').disabled = lines.length === 0;
        if (_panel === 'resize') {
            updateResizeInfo();
        }
    }

    // drop an unapplied tone or cleaning preview (when leaving the sidebar)
    function discardPreview() {
        if (_panel === 'clean') {
            _panel = null;
            discardClean();
        }
        if (_adjust != null) {
            _adjust = null;
            _panel = null;
            wpd.imageEdits.show(true);
        }
    }

    // called when the sidebar is shown
    function init() {
        _panel = null;
        _adjust = null;
        updatePanels();
        updateUI();
    }

    function undo() {
        closePanel();
        wpd.appData.getUndoManager().undo();
    }

    function redo() {
        closePanel();
        wpd.appData.getUndoManager().redo();
    }

    return {
        startClean: startClean,
        changeCleanOp: changeCleanOp,
        changeClean: changeClean,
        applyClean: applyClean,
        eraseBox: eraseBox,
        showImageInfo: showImageInfo,
        init: init,
        discardPreview: discardPreview,
        showPanel: showPanel,
        closePanel: closePanel,
        startImageCrop: startImageCrop,
        crop: crop,
        startRotate: startRotate,
        rotate: rotate,
        applyRotate: applyRotate,
        detectTilt: detectTilt,
        flip: flip,
        startPerspective: startPerspective,
        applyPerspective: applyPerspective,
        orderCorners: orderCorners,
        startResize: startResize,
        updateResizeInfo: updateResizeInfo,
        applyResize: applyResize,
        startAdjust: startAdjust,
        changeAdjust: changeAdjust,
        resetAdjust: resetAdjust,
        applyAdjust: applyAdjust,
        revert: revert,
        copyLog: copyLog,
        updateUI: updateUI,
        undo: undo,
        redo: redo
    };
})();

// leaving the image item (another tree item selected): drop a preview
wpd.tree.onLeave(() => wpd.imageEditing.discardPreview());
