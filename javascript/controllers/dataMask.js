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

// The data mask of Automatic Extraction: the area the algorithms look in
// (box, pen, erase, Plot Area, Legend/Text).
wpd.dataMask = (function() {
    function getAutoDetectionData() {
        const ds = wpd.tree.getActiveDataset();
        return wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
    }

    function grabMask() {
        // Mask is just a list of pixels with the yellow color in the data layer
        const ctx = wpd.graphicsWidget.getAllContexts();
        const imageSize = wpd.graphicsWidget.getImageSize();
        const maskDataPx = ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);
        const px = maskDataPx.data;
        const marked = new Uint8Array(imageSize.width * imageSize.height);
        const autoDetector = getAutoDetectionData();

        for (let i = 0, j = 0; i < px.length; i += 4, j++) {
            if (px[i] === 255 && px[i + 1] === 255 && px[i + 2] === 0) {
                marked[j] = 1;
            }
        }

        autoDetector.setMask(new wpd.Mask(imageSize.width, imageSize.height, marked));
    }

    function markBox() {
        const tool = new wpd.BoxMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function markPen() {
        const tool = new wpd.PenMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function eraseMarks() {
        const tool = new wpd.EraseMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function viewMask() {
        const tool = new wpd.ViewMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function clearMask() {
        wpd.graphicsWidget.resetData();
        grabMask();
    }

    // the plot frame of the image, the one holding the calibration points of
    // the active dataset's axes first
    function detectFrame(imageData) {
        const plotData = wpd.appData.getPlotData();
        const axes = plotData.getAxesForDataset(wpd.tree.getActiveDataset());
        const hints = [];
        if (axes && axes.calibration) {
            for (let i = 0; i < axes.calibration.getCount(); i++) {
                const p = axes.calibration.getPoint(i);
                hints.push([p.px, p.py]);
            }
        }
        // a multi-panel figure: the panel holding the calibration points
        if (hints.length > 0) {
            const panels = wpd.plotFrame.panels(imageData);
            if (panels.length >= 2) {
                const pad = 0.15;
                const count = (p) => hints.filter(([x, y]) => {
                    const r = p.rect,
                        w = r.x1 - r.x0,
                        h = r.y1 - r.y0;
                    return x >= r.x0 - pad * w && x <= r.x1 + pad * w && y >= r.y0 - pad * h && y <= r.y1 + pad * h;
                }).length;
                const best = panels.map((p) => ({
                    p: p,
                    n: count(p)
                })).sort((a, b) => b.n - a.n);
                if (best[0].n === hints.length && (best.length < 2 || best[1].n < best[0].n)) {
                    return best[0].p;
                }
            }
        }
        return wpd.plotFrame.detect(imageData, {
            hints: hints
        });
    }

    // Limit the mask to the plot area (inside the detected frame: box,
    // axes or outer grid lines; the one holding the calibration points
    // first): the mask drawn so far is cut to it, or it becomes the mask.
    function limitToPlotArea() {
        const imageData = wpd.graphicsWidget.getImageData();
        const frame = detectFrame(imageData);
        if (frame == null) {
            wpd.messagePopup.show(wpd.gettext('plot-area-mask'), wpd.gettext('plot-area-none'));
            return;
        }
        const area = wpd.plotFrame.areaMask(frame, imageData.width, imageData.height);
        // the tool in use keeps the mask drawn so far
        wpd.graphicsWidget.removeTool();
        const autoDetector = getAutoDetectionData();
        const W = imageData.width,
            H = imageData.height;
        const mask = new Uint8Array(W * H);
        const has = autoDetector.mask != null && autoDetector.mask.size > 0;
        for (let i = 0; i < mask.length; i++) {
            if (area.data[i] && (!has || autoDetector.mask.has(i))) {
                mask[i] = 1;
            }
        }
        autoDetector.setMask(new wpd.Mask(W, H, mask));
        viewMask();
    }

    // Leave the legend (entries and the frame around them) and text (titles,
    // labels, annotations) out of the mask. Without a mask, start from the
    // plot area (or the whole image).
    function excludeLegendText() {
        const imageData = wpd.graphicsWidget.getImageData();
        const W = imageData.width,
            H = imageData.height;
        const frame = detectFrame(imageData);
        const text = wpd.textDetection.find(imageData, {
            frame: frame
        });
        const legend = wpd.legendDetection.find(imageData, {
            text: text,
            frame: frame
        });
        const excluded = wpd.legendDetection.exclusionMask(text, legend, W, H);
        if (excluded.size === 0) {
            wpd.messagePopup.show(wpd.gettext('legend-text-mask'), wpd.gettext('legend-text-none'));
            return;
        }
        wpd.graphicsWidget.removeTool();
        const autoDetector = getAutoDetectionData();
        let base = null; // null: the whole image
        if (autoDetector.mask != null && autoDetector.mask.size > 0) {
            base = autoDetector.mask;
        } else if (frame != null) {
            base = wpd.plotFrame.areaMask(frame, W, H);
        }
        const mask = new Uint8Array(W * H);
        for (let i = 0; i < mask.length; i++) {
            if ((base == null || base.has(i)) && !excluded.has(i)) {
                mask[i] = 1;
            }
        }
        autoDetector.setMask(new wpd.Mask(W, H, mask));
        viewMask();
    }

    // "Erase All" sits next to the other mask buttons, so ask first (#289)
    function confirmClearMask() {
        wpd.okCancelPopup.show(wpd.gettext('erase-mask-confirm-title'),
            wpd.gettext('erase-mask-confirm-text'), clearMask);
    }

    // set a pen/eraser width slider from its number box (#153)
    function setStrokeWidth(sliderId, value) {
        const width = parseInt(value, 10);
        if (width >= 1) {
            document.getElementById(sliderId).value = Math.min(width, 150);
        }
    }

    return {
        detectFrame: detectFrame,
        grabMask: grabMask,
        markBox: markBox,
        markPen: markPen,
        eraseMarks: eraseMarks,
        viewMask: viewMask,
        clearMask: clearMask,
        limitToPlotArea: limitToPlotArea,
        excludeLegendText: excludeLegendText,
        confirmClearMask: confirmClearMask,
        setStrokeWidth: setStrokeWidth
    };
})();
