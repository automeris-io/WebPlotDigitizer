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

// Canvases: blank pages to draw on (File > New Canvas). A canvas is a
// generated image in the project, so zoom, the file selector, the
// Annotations tools, image edits (crop, rotate, resize the page), undo and
// saving all work as for images. It is drawn at 96 px per inch, the SVG
// pixel, so its physical size is its pixel size / 96 in; its size in
// `unit` and its background are saved in the project's misc.canvases.
wpd.canvasDocs = (function() {
    const PX_PER_UNIT = {
        mm: 96 / 25.4,
        in: 96,
        px: 1
    };

    const PRESETS = {
        'a4': [210, 297, 'mm'],
        'a4-landscape': [297, 210, 'mm'],
        'letter': [8.5, 11, 'in'],
        'journal-1': [85, 65, 'mm'],
        'journal-2': [180, 120, 'mm'],
        'poster-a0': [841, 1189, 'mm'],
        'poster-48x36': [48, 36, 'in'],
        'slide': [13.333, 7.5, 'in']
    };

    const MAX_PX = 10000;

    // file index -> {unit, background, width, height (in unit), px: [w, h]}
    let _canvases = {};

    function pixelSize(width, height, unit) {
        const k = PX_PER_UNIT[unit] || 1;
        const clamp = (v) => Math.max(16, Math.min(MAX_PX, Math.round(v * k)));
        return {
            width: clamp(width),
            height: clamp(height)
        };
    }

    // A PNG file of the blank page; background null is transparent.
    function makeFile(name, width, height, background) {
        return new Promise((resolve) => {
            const c = document.createElement('canvas');
            c.width = width;
            c.height = height;
            if (background) {
                const ctx = c.getContext('2d');
                ctx.fillStyle = background;
                ctx.fillRect(0, 0, width, height);
            }
            c.toBlob((blob) => resolve(new File([blob], name + '.png', {
                type: 'image/png'
            })), 'image/png');
        });
    }

    // "Canvas 1", "Canvas 2", ... not used by an open file
    function nextName() {
        const names = wpd.appData.getFileManager().getFiles().map(f => f.name);
        const base = wpd.gettext('canvas-default-name');
        let n = 1;
        while (names.indexOf(base + ' ' + n + '.png') >= 0) {
            n++;
        }
        return base + ' ' + n;
    }

    function uniqueName(name) {
        const names = wpd.appData.getFileManager().getFiles().map(f => f.name);
        let out = name,
            n = 2;
        while (names.indexOf(out + '.png') >= 0) {
            out = name + ' (' + n++ + ')';
        }
        return out;
    }

    // Only the start image is open, with nothing done to it: a new canvas
    // replaces it instead of joining it.
    function onlyStartImage() {
        const files = wpd.appData.getFileManager().getFiles();
        const plotData = wpd.appData.getPlotData();
        return files.length === 1 && files[0].wpdStartImage === true &&
            plotData.getAxesColl().length === 0 && wpd.annotations.serialize() == null &&
            wpd.imageEdits.serialize() == null;
    }

    // Make a canvas {name, width, height, unit, background} and show it.
    async function create(spec) {
        const unit = PX_PER_UNIT[spec.unit] ? spec.unit : 'mm';
        const px = pixelSize(spec.width, spec.height, unit);
        const background = spec.background || null;
        const name = uniqueName((spec.name || '').trim() || nextName());
        const file = await makeFile(name, px.width, px.height, background);
        const record = {
            unit: unit,
            background: background,
            width: spec.width,
            height: spec.height,
            px: [px.width, px.height]
        };
        if (onlyStartImage()) {
            wpd.imageManager.initializeFileManager([file]);
            _canvases = {
                '0': record
            };
            await wpd.imageManager.loadNewFile(file);
        } else {
            const fileManager = wpd.appData.getFileManager();
            const index = fileManager.append(file);
            _canvases[String(index)] = record;
            await fileManager.switch(index);
        }
        onImageShown();
        return file;
    }

    function current() {
        const index = wpd.appData.getFileManager().currentFileIndex();
        return _canvases[String(index)] || null;
    }

    function isCanvas(index) {
        return _canvases[String(index)] != null;
    }

    // Size of the current canvas in its unit, e.g. {width: '210mm', height:
    // '297mm'}: as created, unless the page was since resized or rotated.
    function physicalSize() {
        const c = current();
        const size = wpd.graphicsWidget.getImageSize();
        const unit = c ? c.unit : 'px';
        if (c && c.px && c.px[0] === size.width && c.px[1] === size.height) {
            return {
                width: c.width + unit,
                height: c.height + unit
            };
        }
        const k = PX_PER_UNIT[unit];
        const fmt = (v) => parseFloat((v / k).toFixed(3)) + unit;
        return {
            width: fmt(size.width),
            height: fmt(size.height)
        };
    }

    // A canvas opens in the drawing tools, and shows the edge of its page.
    function onImageShown() {
        const $div = document.getElementById('canvas-div');
        if ($div) {
            $div.classList.toggle('wpd-canvas-page', current() != null);
        }
        if (current() && wpd.tree) {
            wpd.tree.selectPath(wpd.tree.paths.annotations());
        }
    }

    function clear() {
        _canvases = {};
    }

    function serialize() {
        return Object.keys(_canvases).length ? JSON.parse(JSON.stringify(_canvases)) : null;
    }

    function load(saved) {
        _canvases = {};
        for (const index in saved || {}) {
            const c = saved[index] || {};
            _canvases[index] = {
                unit: PX_PER_UNIT[c.unit] ? c.unit : 'px',
                background: c.background || null,
                width: c.width,
                height: c.height,
                px: Array.isArray(c.px) ? c.px : null
            };
        }
        onImageShown();
    }

    // ------------------------------------------------------------ popup

    function $(id) {
        return document.getElementById(id);
    }

    function showNewCanvas() {
        $('new-canvas-name').value = nextName();
        $('new-canvas-preset').value = 'a4';
        applyPreset();
        wpd.popup.show('new-canvas-popup');
    }

    function applyPreset() {
        const preset = PRESETS[$('new-canvas-preset').value];
        if (preset != null) {
            $('new-canvas-width').value = preset[0];
            $('new-canvas-height').value = preset[1];
            $('new-canvas-unit').value = preset[2];
        }
        updateInfo();
    }

    // a size typed by hand is a custom size
    function onSizeEdited() {
        $('new-canvas-preset').value = 'custom';
        updateInfo();
    }

    function popupSpec() {
        return {
            name: $('new-canvas-name').value,
            width: parseFloat($('new-canvas-width').value),
            height: parseFloat($('new-canvas-height').value),
            unit: $('new-canvas-unit').value,
            background: $('new-canvas-background').value === 'transparent' ? null : '#ffffff'
        };
    }

    function updateInfo() {
        const s = popupSpec();
        const ok = s.width > 0 && s.height > 0;
        $('new-canvas-create').disabled = !ok;
        $('new-canvas-info').textContent = ok ? (() => {
            const px = pixelSize(s.width, s.height, s.unit);
            return px.width + ' × ' + px.height + ' px';
        })() : '';
    }

    function createFromPopup() {
        const spec = popupSpec();
        if (!(spec.width > 0 && spec.height > 0)) {
            return null;
        }
        wpd.popup.close('new-canvas-popup');
        return create(spec);
    }

    return {
        PRESETS: PRESETS,
        pixelSize: pixelSize,
        create: create,
        current: current,
        isCanvas: isCanvas,
        physicalSize: physicalSize,
        onImageShown: onImageShown,
        clear: clear,
        serialize: serialize,
        load: load,
        showNewCanvas: showNewCanvas,
        applyPreset: applyPreset,
        onSizeEdited: onSizeEdited,
        updateInfo: updateInfo,
        createFromPopup: createFromPopup
    };
})();

// saved in the project's misc.canvases
wpd.projectExtras.register({
    name: 'canvases',
    label: () => wpd.gettext('canvases'),
    order: 30,
    save: () => ({
        canvases: wpd.canvasDocs.serialize()
    }),
    load: (misc) => wpd.canvasDocs.load(misc.canvases),
    clear: () => wpd.canvasDocs.clear()
});
