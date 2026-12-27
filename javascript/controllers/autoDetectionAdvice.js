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

// Advice in Automatic Extraction: the suggestion under the Algorithm menu
// after a color is picked, and the quality note under Run after a run.
wpd.extractionAdvice = (function() {
    // ---- suggestion: what the picked color draws (wpd.strokeClass) and the
    // algorithm and settings for it, applied only on the user's click
    let pendingSuggestion = null;

    // where the color's ink is looked at: the dataset's mask, else the plot
    // area without the legend and text. The plot area depends only on the
    // image and the calibration points (the panel holding them), so it is
    // found once per image (getImageData gives the same object until the
    // image changes) and calibration, not on every color pick and run.
    const areas = new WeakMap(); // imageData -> Map(calibration key -> area)

    function calibrationKey() {
        const axes = wpd.appData.getPlotData().getAxesForDataset(wpd.tree.getActiveDataset());
        const pts = [];
        if (axes && axes.calibration) {
            for (let i = 0; i < axes.calibration.getCount(); i++) {
                const p = axes.calibration.getPoint(i);
                pts.push(p.px, p.py);
            }
        }
        return pts.join(',');
    }

    function checkArea(imageData, autoDetector) {
        const W = imageData.width,
            H = imageData.height;
        if (autoDetector.mask != null && autoDetector.mask.size > 0) {
            return {
                area: autoDetector.mask,
                exclude: null,
                box: null
            };
        }
        let byKey = areas.get(imageData);
        if (byKey == null) {
            byKey = new Map();
            areas.set(imageData, byKey);
        }
        const key = calibrationKey();
        let where = byKey.get(key);
        if (where == null) {
            const frame = wpd.dataMask.detectFrame(imageData);
            const text = wpd.textDetection.find(imageData, {
                frame: frame
            });
            where = {
                area: frame ? wpd.plotFrame.areaMask(frame, W, H) : null,
                exclude: wpd.legendDetection.exclusionMask(text, wpd.legendDetection.find(imageData, {
                    text: text,
                    frame: frame
                }), W, H),
                box: frame ? frame.box : null
            };
            byKey.set(key, where);
        }
        return where;
    }

    function hideSuggestion() {
        pendingSuggestion = null;
        const $s = document.getElementById('algo-suggestion');
        if ($s) {
            $s.hidden = true;
        }
    }

    // the algorithm (an option of the menu) and parameters for a stroke class
    function suggestionFor(cls) {
        const has = (v) => Array.from(document.getElementById('auto-extract-algo-name').options).some((o) => o.value === v);
        const step = Math.max(3, Math.min(20, Math.round(2.5 * (cls.strokeWidth || 2))));
        if (cls.kind === 'area' && has('areaFill')) {
            return {
                algo: 'areaFill',
                params: {}
            };
        }
        if ((cls.kind === 'line' || cls.kind === 'dashed' || cls.kind === 'area') && has('averagingWindow')) {
            return {
                algo: 'averagingWindow',
                params: {
                    xStep: step,
                    yStep: step
                }
            };
        }
        if (cls.kind === 'dotted' && has('averagingWindow')) {
            return {
                algo: 'averagingWindow',
                params: {
                    xStep: 10,
                    yStep: 10
                }
            };
        }
        // markers, alone or on a line of their color: the marker finder
        // learns their look from the chart
        if ((cls.kind === 'markers' || cls.kind === 'line+markers') && has('markerFinder')) {
            return {
                algo: 'markerFinder',
                params: {}
            };
        }
        if (cls.kind === 'bars') {
            if (has('barExtraction')) {
                return {
                    algo: 'barExtraction',
                    params: {}
                };
            }
            if (has('histogram')) {
                return {
                    algo: 'histogram',
                    params: {}
                };
            }
        }
        return null;
    }

    function updateSuggestion() {
        const $s = document.getElementById('algo-suggestion');
        const autoDetector = wpd.algoManager.getAutoDetectionData();
        if ($s == null || autoDetector.colorDetectionMode !== 'fg' || autoDetector.fgColor == null) {
            hideSuggestion();
            return;
        }
        const imageData = autoDetector.imageFor(wpd.graphicsWidget.getImageData());
        const W = imageData.width,
            H = imageData.height;
        const where = checkArea(imageData, autoDetector);
        const ink = wpd.inkCheck.inkMask(imageData, autoDetector.fgColor, autoDetector.colorDistance, where.area, where.exclude);
        const cls = wpd.strokeClass.classify(ink, W, H, where.box ? {
            box: where.box
        } : {});
        const sug = suggestionFor(cls);
        if (sug == null) {
            hideSuggestion();
            return;
        }
        pendingSuggestion = sug;
        let what = wpd.gettext('stroke-' + cls.kind.replace('+', '-'));
        if (cls.kind === 'markers' && cls.markerSize) {
            what += ' (' + Math.round(cls.markerSize) + ' px)';
        } else if (cls.strokeWidth && cls.kind !== 'bars' && cls.kind !== 'area') {
            what += ' (' + (+cls.strokeWidth.toFixed(1)) + ' px)';
        }
        const params = Object.entries(sug.params).filter(([k]) => k !== 'yStep').map(([k, v]) => {
            const label = {
                xStep: 'ΔX',
                minDia: '⌀',
                maxDia: '–'
            } [k];
            return k === 'maxDia' ? `${label}${v} px` : `${label} ${v}${k === 'minDia' ? '' : ' px'}`;
        }).join('');
        document.getElementById('algo-suggestion-text').textContent =
            wpd.gettext('suggest-looks-like').replace('{what}', what) + ' → ' + wpd.gettext(wpd.extractionAlgorithms.byKey(sug.algo).label) +
            (params ? ', ' + params : '');
        $s.hidden = false;
    }

    function applySuggestion() {
        const sug = pendingSuggestion;
        if (sug == null) {
            return;
        }
        document.getElementById('auto-extract-algo-name').value = sug.algo;
        wpd.algoManager.applyAlgoSelection();
        const algo = wpd.algoManager.getAutoDetectionData().algorithm;
        if (Object.keys(sug.params).length) {
            const params = {};
            for (const [k, v] of Object.entries(algo.getParamList(wpd.algoManager.getAxes()))) {
                params[k] = v[2];
            }
            algo.setParams(Object.assign(params, sug.params));
            wpd.algoManager.renderParameters(algo);
        }
        hideSuggestion();
    }

    // ---- quality note: the points drawn back over the ink of the color
    // (wpd.inkCheck), as a line per kind of problem under Run: what it is,
    // Show (zooms to each place in turn, the ink left out in red) and a fix
    // where there is one (delete points off the curve, separate curves)
    let lastCheck = null;
    let showing = null; // {kind, k}: the place shown

    function qualityCheck(ds, autoDetector, imageData) {
        const algo = autoDetector.algorithm;
        // what the algorithm's points are checked as (none: bars, areas,
        // heatmaps, pies, radar)
        const entry = wpd.extractionAlgorithms.of(algo);
        if (entry == null || entry.check == null || ds.getCount() === 0 || autoDetector.colorDetectionMode !== 'fg') {
            return null;
        }
        const {
            area,
            exclude
        } = checkArea(imageData, autoDetector);
        // the algorithm's points (points placed by hand may sit where the
        // curve is hidden)
        const pts = [],
            index = [];
        for (let i = 0; i < ds.getCount(); i++) {
            if (!ds.isManual(i)) {
                const p = ds.getPixel(i);
                pts.push([p.x, p.y]);
                index.push(i);
            }
        }
        if (pts.length === 0) {
            return null;
        }
        const markers = entry.check === 'markers';
        // the stroke width and marker size of the ink, measured once for the
        // checks below (as inkCheck.check measures them; the ink is the same)
        const W = imageData.width,
            H = imageData.height;
        const ink = wpd.inkCheck.inkMask(imageData, autoDetector.fgColor,
            autoDetector.colorDistance != null ? autoDetector.colorDistance : wpd.tuning.colorDistance, area || null, exclude);
        const cls = wpd.strokeClass.classify(ink, W, H);
        const strokeWidth = cls.strokeWidth || wpd.strokeClass.strokeWidth(ink, W, H) || 2;
        const markerSize = cls.markerSize || 8;
        const checkOf = (points) => wpd.inkCheck.check(imageData, [{
            name: ds.name,
            points: points,
            color: autoDetector.fgColor,
            distance: autoDetector.colorDistance,
            area: area,
            kind: markers ? 'markers' : 'line',
            strokeWidth: strokeWidth,
            markerSize: markerSize
        }], {
            exclude: exclude
        })[0];
        let res = checkOf(pts);
        const first = wpd.inkCheck.issues(res, pts);
        // dataset indices of the points off the ink
        const offInk = first.offInk.map((o) => ({
            index: index[o.index],
            rect: o.rect
        }));
        let issues = first;
        if (offInk.length && offInk.length < pts.length) {
            // the rest judged without the stray points (as after Delete):
            // points on a label between curve points make the curve look
            // missed there
            const stray = new Set(first.offInk.map((o) => o.index));
            const rest = pts.filter((p, i) => !stray.has(i));
            res = checkOf(rest);
            issues = wpd.inkCheck.issues(res, rest);
            // a point taken for a stray one but on the curve through the
            // others (among points that alternate between the curve and a
            // label) is a good one
            const onCurve = (i) => res.redraw.has(Math.floor(pts[i][1]) * W + Math.floor(pts[i][0])) &&
                res.ink.has(Math.floor(pts[i][1]) * W + Math.floor(pts[i][0]));
            const keep = first.offInk.filter((o) => !onCurve(o.index));
            if (keep.length !== first.offInk.length) {
                const strays = new Set(keep.map((o) => o.index));
                const rest2 = pts.filter((p, i) => !strays.has(i));
                res = checkOf(rest2);
                issues = wpd.inkCheck.issues(res, rest2);
            }
            offInk.length = 0;
            keep.forEach((o) => offInk.push({
                index: index[o.index],
                rect: o.rect
            }));
        }
        res.issues = {
            missed: issues.missed,
            other: issues.other,
            jumps: issues.jumps,
            offInk: offInk
        };
        res.dataset = ds;
        res.recheck = () => qualityCheck(ds, autoDetector, imageData);
        res.canSeparate = algo instanceof wpd.AveragingWindowAlgo;
        return res;
    }

    function hideQualityNote() {
        lastCheck = null;
        showing = null;
        const $note = document.getElementById('algo-quality-note');
        if ($note) {
            $note.hidden = true;
        }
    }

    // one line of the note: icon, text (tooltip: what to do), buttons
    function noteRow(level, text, hint, buttons) {
        const $row = document.createElement('p');
        $row.className = 'quality-row quality-' + level;
        const $icon = document.createElement('i');
        $icon.className = level === 'ok' ? 'bi bi-check-circle' : level === 'info' ? 'bi bi-info-circle' :
            'bi bi-exclamation-triangle';
        const $text = document.createElement('span');
        $text.className = 'quality-text';
        $text.textContent = text;
        if (hint) {
            $text.classList.add('has-tooltip');
            $text.dataset.tooltip = hint;
            wpd.tooltip.attach($text);
        }
        $row.append($icon, $text);
        for (const b of buttons || []) {
            // icon buttons, named by their tooltip; Show adds its count
            const $b = document.createElement('button');
            $b.type = 'button';
            $b.className = 'quality-' + b.id + ' has-tooltip';
            $b.dataset.tooltip = b.label;
            $b.setAttribute('aria-label', b.label);
            $b.innerHTML = '<i class="bi ' + b.icon + '"></i>';
            $b.append(document.createTextNode(''));
            $b.onclick = b.onclick;
            wpd.tooltip.attach($b);
            $row.append($b);
        }
        return $row;
    }

    function plural(key, n) {
        return wpd.gettext(key + (n === 1 ? '-1' : '-n')).replace('{n}', n);
    }

    // Radar Vertices: the spokes where the series was not found
    function showRadarResult(algo, axes) {
        const res = algo.lastResult;
        const $note = document.getElementById('algo-quality-note');
        if ($note == null || res == null || res.missing.length === 0) {
            return;
        }
        $note.replaceChildren(noteRow('issue', wpd.gettext('radar-missing')
            .replace('{spokes}', res.missing.map((k) => axes.spokeName(k)).join(', ')), null, []));
        $note.hidden = false;
    }

    function showQualityNote(res) {
        const $note = document.getElementById('algo-quality-note');
        if (!$note) {
            return;
        }
        lastCheck = res;
        showing = null;
        if (res == null) {
            $note.hidden = true;
            return;
        }
        const is = res.issues;
        const markers = res.kind === 'markers';
        const show = (kind) => ({
            id: 'show',
            icon: 'bi-search',
            label: wpd.gettext('quality-show'),
            onclick: (ev) => showNextPlace(kind, ev.currentTarget)
        });
        const rows = [];
        if (is.missed.length) {
            rows.push(markers ?
                noteRow('issue', plural('quality-missed-marks', is.missed.length), wpd.gettext('quality-missed-marks-hint'), [show('missed')]) :
                noteRow('issue', plural('quality-missed-curve', is.missed.length), wpd.gettext('quality-missed-curve-hint'), [show('missed')]));
        }
        if (is.offInk.length) {
            rows.push(noteRow('issue', plural(markers ? 'quality-off-marks' : 'quality-off-curve', is.offInk.length),
                wpd.gettext('quality-off-hint'), [show('offInk'), {
                    id: 'delete',
                    icon: 'bi-trash',
                    label: wpd.gettext('quality-delete'),
                    onclick: deleteOffInk
                }]));
        }
        if (is.jumps.length) {
            const buttons = [show('jumps')];
            if (res.canSeparate && wpd.extractionSeries.canSeparateCurves()) {
                buttons.push({
                    id: 'separate',
                    icon: 'bi-bezier2',
                    label: wpd.gettext('quality-separate'),
                    onclick: () => wpd.extractionSeries.separateCurves()
                });
            }
            rows.push(noteRow('issue', plural('quality-jumps', is.jumps.length), wpd.gettext('quality-jumps-hint'), buttons));
        }
        if (is.other.length) {
            rows.push(noteRow('info', plural('quality-other', is.other.length), wpd.gettext('quality-other-hint'), [show('other')]));
        }
        if (is.missed.length + is.offInk.length + is.jumps.length === 0) {
            rows.unshift(noteRow('ok', wpd.gettext(markers ? 'quality-ok-marks' : res.sparse ? 'quality-ok-sparse' : 'quality-ok-curve'), null, []));
        }
        $note.replaceChildren(...rows);
        $note.hidden = false;
    }

    // Show: the next place of a kind, zoomed to, outlined, with the ink left
    // out in red; after the last one, back to the whole image
    function showNextPlace(kind, $btn) {
        if (lastCheck == null || lastCheck.dataset !== wpd.tree.getActiveDataset()) {
            return;
        }
        const places = lastCheck.issues[kind];
        const k = showing && showing.kind === kind ? showing.k + 1 : 0;
        for (const $b of document.querySelectorAll('#algo-quality-note button.quality-show')) {
            $b.lastChild.textContent = '';
            $b.classList.remove('pressed-button');
        }
        const ds = lastCheck.dataset;
        const dsAxes = wpd.appData.getPlotData().getAxesForDataset(ds);
        if (k >= places.length) {
            showing = null;
            wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(dsAxes, ds));
            wpd.graphicsWidget.zoomFit();
            wpd.graphicsWidget.forceHandlerRepaint();
            return;
        }
        showing = {
            kind: kind,
            k: k
        };
        $btn.lastChild.textContent = ' ' + (k + 1) + '/' + places.length;
        $btn.classList.add('pressed-button');
        const r = places[k].rect;
        // at least 160 px of image around it
        const cx = (r[0] + r[2]) / 2,
            cy = (r[1] + r[3]) / 2;
        const hw = Math.max(80, (r[2] - r[0]) / 2 + 20),
            hh = Math.max(80, (r[3] - r[1]) / 2 + 20);
        wpd.graphicsWidget.setRepainter(new wpd.UnexplainedInkRepainter(dsAxes, ds, lastCheck, r));
        wpd.graphicsWidget.zoomToImageRect(cx - hw, cy - hh, cx + hw, cy + hh, 0.05);
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    // Delete: the algorithm's points that are off the ink
    function deleteOffInk() {
        if (lastCheck == null || lastCheck.dataset !== wpd.tree.getActiveDataset()) {
            return;
        }
        const ds = lastCheck.dataset;
        lastCheck.issues.offInk.map((o) => o.index).sort((a, b) => b - a)
            .forEach((i) => ds.removePixelAtIndex(i));
        const dsAxes = wpd.appData.getPlotData().getAxesForDataset(ds);
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(dsAxes, ds));
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(ds.getCount());
        showQualityNote(lastCheck.recheck());
    }

    // the last check again (after the points changed)
    function recheckQuality() {
        if (lastCheck != null && lastCheck.recheck) {
            showQualityNote(lastCheck.recheck());
        }
    }

    function getLastCheck() {
        return lastCheck;
    }

    return {
        checkArea: checkArea,
        hideSuggestion: hideSuggestion,
        updateSuggestion: updateSuggestion,
        applySuggestion: applySuggestion,
        qualityCheck: qualityCheck,
        hideQualityNote: hideQualityNote,
        showQualityNote: showQualityNote,
        showRadarResult: showRadarResult,
        showNextPlace: showNextPlace,
        deleteOffInk: deleteOffInk,
        recheckQuality: recheckQuality,
        getLastCheck: getLastCheck
    };
})();

// the points of a dataset, and the ink of its color that they leave
// unexplained in red (from wpd.inkCheck)
wpd.UnexplainedInkRepainter = class extends wpd.DataPointsRepainter {
    // rect: a place to outline [x0, y0, x1, y1] (image pixels), or null
    constructor(axes, dataset, check, rect) {
        super(axes, dataset);
        this._check = check;
        this._rect = rect || null;
        this.painterName = 'unexplainedInkRepainter';
    }

    drawPoints() {
        const ctx = wpd.graphicsWidget.getAllContexts();
        const size = wpd.graphicsWidget.getImageSize();
        const img = ctx.oriDataCtx.getImageData(0, 0, size.width, size.height);
        for (const i of this._check.ink) {
            if (!this._check.redraw.has(i)) {
                img.data[4 * i] = 230;
                img.data[4 * i + 1] = 0;
                img.data[4 * i + 2] = 0;
                img.data[4 * i + 3] = 255;
            }
        }
        ctx.oriDataCtx.putImageData(img, 0, 0);
        if (this._rect) {
            const r = this._rect,
                pad = 4;
            const c = ctx.oriDataCtx;
            c.save();
            c.strokeStyle = 'rgb(255,140,0)';
            c.lineWidth = Math.max(2, size.width / 600);
            c.setLineDash([6, 4]);
            c.strokeRect(r[0] - pad, r[1] - pad, r[2] - r[0] + 2 * pad, r[3] - r[1] + 2 * pad);
            c.restore();
        }
        wpd.graphicsWidget.copyImageDataLayerToScreen();
        super.drawPoints();
    }
};
