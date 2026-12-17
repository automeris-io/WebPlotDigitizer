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
wpd.autoExtraction = (function() {
    function start() {
        wpd.colorPicker.init();
        wpd.algoManager.updateAlgoList();
    }

    return {
        start: start
    };
})();

// Manage auto extract algorithms
wpd.algoManager = (function() {
    var axes, dataset;

    function updateAlgoList() {

        dataset = wpd.tree.getActiveDataset();
        hideQualityNote();
        hideSuggestion();
        axes = wpd.appData.getPlotData().getAxesForDataset(dataset);

        let innerHTML = '';
        let $algoOptions = document.getElementById('auto-extract-algo-name');

        // Pie Wedges: the only algorithm for pie axes
        if (axes instanceof wpd.PieAxes) {
            $algoOptions.innerHTML = '<option value="pieWedges">' + wpd.gettext('pie-wedges') + '</option>';
            if (!(getAutoDetectionData().algorithm instanceof wpd.PieWedgesAlgo)) {
                applyAlgoSelection();
            } else {
                renderParameters(getAutoDetectionData().algorithm);
            }
            return;
        }

        // Radar Vertices: the only algorithm for radar axes
        if (axes instanceof wpd.RadarAxes) {
            $algoOptions.innerHTML = '<option value="radar">' + wpd.gettext('radar-vertices') + '</option>';
            if (!(getAutoDetectionData().algorithm instanceof wpd.RadarAlgo)) {
                applyAlgoSelection();
            } else {
                renderParameters(getAutoDetectionData().algorithm);
            }
            return;
        }

        // Averaging Window
        if (!(axes instanceof wpd.BarAxes)) {
            innerHTML +=
                '<option value="averagingWindow">' + wpd.gettext('averaging-window') + '</option>';
        }

        // Bar Extraction
        if (axes instanceof wpd.BarAxes) {
            innerHTML +=
                '<option value="barExtraction">' + wpd.gettext('bar-extraction') + '</option>';
        }

        innerHTML += '<option value="templateMatcher">' + wpd.gettext('template-matcher') + '</option>';

        // X Step w/ Interpolation and X Step
        if (axes instanceof wpd.XYAxes) {
            innerHTML += '<option value="XStepWithInterpolation">' +
                wpd.gettext('x-step-with-interpolation') + '</option>';
            innerHTML += '<option value="XStep">' + wpd.gettext('x-step') + '</option>';
        }

        // CustomIndependents
        if (axes instanceof wpd.XYAxes) {
            innerHTML += '<option value="CustomIndependents">' + wpd.gettext('custom-independents') + '</option>';
        }

        // Blob Detector
        if (!(axes instanceof wpd.BarAxes)) {
            innerHTML +=
                '<option value="blobDetector">' + wpd.gettext('blob-detector') + '</option>';
            innerHTML +=
                '<option value="markerFinder">' + wpd.gettext('marker-finder') + '</option>';
        }


        // Histogram, Area Fill
        if (axes instanceof wpd.XYAxes) {
            innerHTML += '<option value="histogram">' + wpd.gettext('histogram') + '</option>';
            innerHTML += '<option value="areaFill">' + wpd.gettext('area-fill') + '</option>';
        }

        // Heatmap
        if (axes instanceof wpd.XYAxes || axes instanceof wpd.ImageAxes || axes instanceof wpd.MapAxes) {
            innerHTML += '<option value="heatmap">' + wpd.gettext('heatmap') + '</option>';
        }

        $algoOptions.innerHTML = innerHTML;

        let autoDetector = getAutoDetectionData();
        if (autoDetector.algorithm != null) {
            if (autoDetector.algorithm instanceof wpd.AveragingWindowAlgo) {
                $algoOptions.value = "averagingWindow";
            } else if (autoDetector.algorithm instanceof wpd.XStepWithInterpolationAlgo) {
                $algoOptions.value = "XStepWithInterpolation";
            } else if (autoDetector.algorithm instanceof wpd.CustomIndependents) {
                $algoOptions.value = "CustomIndependents";
            } else if (autoDetector.algorithm instanceof wpd.AveragingWindowWithStepSizeAlgo) {
                $algoOptions.value = "XStep";
            } else if (autoDetector.algorithm instanceof wpd.BlobDetectorAlgo) {
                $algoOptions.value = "blobDetector";
            } else if (autoDetector.algorithm instanceof wpd.MarkerFinderAlgo) {
                $algoOptions.value = "markerFinder";
            } else if (autoDetector.algorithm instanceof wpd.AreaFillAlgo) {
                $algoOptions.value = "areaFill";
            } else if (autoDetector.algorithm instanceof wpd.HeatmapAlgo) {
                $algoOptions.value = "heatmap";
            } else if (autoDetector.algorithm instanceof wpd.BarExtractionAlgo) {
                if (axes instanceof wpd.XYAxes) {
                    $algoOptions.value = "histogram";
                } else {
                    $algoOptions.value = "barExtraction";
                }
            } else if (autoDetector.algorithm instanceof wpd.TemplateMatcherAlgo) {
                $algoOptions.value = "templateMatcher";
            }
            renderParameters(autoDetector.algorithm);
        } else {
            applyAlgoSelection();
        }
    }

    function getAutoDetectionData() {
        let ds = wpd.tree.getActiveDataset();
        return wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
    }

    function applyAlgoSelection() {
        let $algoOptions = document.getElementById('auto-extract-algo-name');
        let selectedValue = $algoOptions.value;
        let autoDetector = getAutoDetectionData();

        if (selectedValue === 'averagingWindow') {
            autoDetector.algorithm = new wpd.AveragingWindowAlgo();
        } else if (selectedValue === 'XStepWithInterpolation') {
            autoDetector.algorithm = new wpd.XStepWithInterpolationAlgo();
        } else if (selectedValue === 'CustomIndependents') {
            autoDetector.algorithm = new wpd.CustomIndependents();
        } else if (selectedValue === 'XStep') {
            autoDetector.algorithm = new wpd.AveragingWindowWithStepSizeAlgo();
        } else if (selectedValue === 'blobDetector') {
            autoDetector.algorithm = new wpd.BlobDetectorAlgo();
        } else if (selectedValue === 'markerFinder') {
            autoDetector.algorithm = new wpd.MarkerFinderAlgo();
        } else if (selectedValue === 'heatmap') {
            autoDetector.algorithm = new wpd.HeatmapAlgo();
        } else if (selectedValue === 'areaFill') {
            autoDetector.algorithm = new wpd.AreaFillAlgo();
        } else if (selectedValue === 'radar') {
            autoDetector.algorithm = new wpd.RadarAlgo();
        } else if (selectedValue === 'pieWedges') {
            autoDetector.algorithm = new wpd.PieWedgesAlgo();
        } else if (selectedValue === 'barExtraction' || selectedValue === 'histogram') {
            autoDetector.algorithm = new wpd.BarExtractionAlgo();
        } else if (selectedValue == 'templateMatcher') {
            autoDetector.algorithm = new wpd.TemplateMatcherAlgo();
        } else {
            autoDetector.algorithm = new wpd.AveragingWindowAlgo();
        }

        renderParameters(autoDetector.algorithm);
    }

    function renderParameters(algo) {
        let $paramContainer = document.getElementById('algo-parameter-container');
        let algoParams = algo.getParamList(axes);
        let algoParamKeys = Object.keys(algoParams);
        let tableString = "<table>";

        for (let pi = 0; pi < algoParamKeys.length; pi++) {
            let algoParam = algoParams[algoParamKeys[pi]];
            tableString += '<tr><td>' + algoParam[0] +
                '</td><td><input type="text" size=3 id="algo-param-' + algoParamKeys[pi] +
                '" class="algo-params" value="' + algoParam[2] + '"/></td><td>' +
                algoParam[1] + '</td></tr>';
        }

        tableString += "</table>";
        $paramContainer.innerHTML = tableString;
        let autoDetector = getAutoDetectionData();
        renderSpecialControls(autoDetector.algorithm);
    }

    function renderSpecialControls(algo) {
        // hide all custom controls first
        const $algoControls = document.querySelectorAll('.algo-controls');
        for (let $ctrl of $algoControls) {
            $ctrl.style.display = 'none';
        }

        // now enable the ones we need
        if (algo instanceof wpd.TemplateMatcherAlgo) {
            const $ctrls = document.getElementById('template-matcher-controls');
            $ctrls.style.display = "inline-block";
        } else if (algo instanceof wpd.CustomIndependents) {
            const $ctrls = document.getElementById('custom-indeps-controls');
            $ctrls.style.display = "inline-block";
        } else if (algo instanceof wpd.BarExtractionAlgo) {
            const $ctrls = document.getElementById('bar-extraction-controls');
            $ctrls.style.display = "inline-block";
        } else if (algo instanceof wpd.AveragingWindowAlgo && canSeparateCurves()) {
            document.getElementById('averaging-window-controls').style.display = "inline-block";
        } else if (algo instanceof wpd.HeatmapAlgo) {
            document.getElementById('heatmap-controls').style.display = "inline-block";
            showColorBar(algo);
        }
    }

    // ---- heatmaps: the color bar from two clicked ticks and their values

    function heatmapStatus(text, warn) {
        const $s = document.getElementById('heatmap-status');
        $s.textContent = text || '';
        $s.classList.toggle('heatmap-warning', !!warn);
        $s.hidden = !text;
    }

    // the bar's values row, its preview (the bar's colors from end to end)
    // and the status
    function showColorBar(algo) {
        const bar = algo.getColorBar();
        const $values = document.getElementById('heatmap-colorbar-values');
        const $preview = document.getElementById('heatmap-colorbar-preview');
        $values.hidden = bar == null;
        if (bar == null) {
            $preview.hidden = true;
            heatmapStatus('');
            return;
        }
        document.getElementById('heatmap-v1').value = bar.v1 == null || isNaN(bar.v1) ? '' : String(bar.v1);
        document.getElementById('heatmap-v2').value = bar.v2 == null || isNaN(bar.v2) ? '' : String(bar.v2);
        document.getElementById('heatmap-log').checked = bar.log;
        if (!Number.isFinite(bar.v1) || !Number.isFinite(bar.v2)) {
            $preview.hidden = true;
            heatmapStatus(wpd.gettext('heatmap-values'));
            return;
        }
        const imageData = wpd.graphicsWidget.getImageData();
        const geom = algo.readColorBar(imageData);
        if (geom == null) {
            $preview.hidden = true;
            heatmapStatus(wpd.gettext('heatmap-bar-not-found'), true);
            wpd.graphicsWidget.forceHandlerRepaint();
            return;
        }
        // the bar from its low end to its high end
        const [a, b] = geom.lut[0].value <= geom.lut[geom.lut.length - 1].value ? geom.ends : geom.ends.slice().reverse();
        const ctx = $preview.getContext('2d');
        const w = $preview.width,
            h = $preview.height;
        for (let i = 0; i < w; i++) {
            const f = (i + 0.5) / w;
            const x = Math.max(0, Math.min(imageData.width - 1, Math.floor(a.x + (b.x - a.x) * f))),
                y = Math.max(0, Math.min(imageData.height - 1, Math.floor(a.y + (b.y - a.y) * f)));
            const k = (y * imageData.width + x) * 4;
            ctx.fillStyle = `rgb(${imageData.data[k]},${imageData.data[k + 1]},${imageData.data[k + 2]})`;
            ctx.fillRect(i, 0, 1, h);
        }
        $preview.hidden = false;
        const lo = Math.min(geom.lut[0].value, geom.lut[geom.lut.length - 1].value),
            hi = Math.max(geom.lut[0].value, geom.lut[geom.lut.length - 1].value);
        const fmt = (v) => String(+v.toPrecision(3));
        $preview.title = fmt(lo) + ' – ' + fmt(hi);
        if (geom.ambiguous) {
            heatmapStatus(wpd.gettext('heatmap-ambiguous').replace('{lo}', fmt(geom.ambiguous[0])).replace('{hi}', fmt(geom.ambiguous[1])), true);
        } else {
            heatmapStatus(wpd.gettext('heatmap-bar-range').replace('{lo}', fmt(lo)).replace('{hi}', fmt(hi)));
        }
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    function pickColorBar() {
        const algo = getAutoDetectionData().algorithm;
        if (!(algo instanceof wpd.HeatmapAlgo)) {
            return;
        }
        heatmapStatus(wpd.gettext('heatmap-pick-1'));
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(axes, dataset));
        wpd.graphicsWidget.setTool(new wpd.ColorBarTool(algo, (n) => {
            if (n === 1) {
                heatmapStatus(wpd.gettext('heatmap-pick-2'));
                return;
            }
            showColorBar(algo);
            const $v1 = document.getElementById('heatmap-v1');
            if ($v1.value === '') {
                $v1.focus();
            }
        }));
    }

    function colorBarValuesChanged() {
        const algo = getAutoDetectionData().algorithm;
        const bar = algo instanceof wpd.HeatmapAlgo ? algo.getColorBar() : null;
        if (bar == null) {
            return;
        }
        const num = (id) => {
            const v = document.getElementById(id).value.trim();
            return v === '' ? null : parseFloat(v);
        };
        algo.setColorBar(Object.assign({}, bar, {
            v1: num('heatmap-v1'),
            v2: num('heatmap-v2'),
            log: document.getElementById('heatmap-log').checked
        }));
        showColorBar(algo);
    }

    function showHeatmapResult(algo) {
        const r = algo.lastResult;
        if (r == null) {
            return;
        }
        if (r.error) {
            heatmapStatus(wpd.gettext(r.error === 'no-bar' ? 'heatmap-need-bar' :
                r.error === 'bar-not-found' ? 'heatmap-bar-not-found' : 'heatmap-no-cells'), true);
            return;
        }
        const fmt = (v) => String(+v.toPrecision(3));
        let text = wpd.gettext('heatmap-cells').replace('{cells}', r.cells).replace('{rows}', r.rows).replace('{cols}', r.cols);
        if (r.ambiguous) {
            text += ' · ' + wpd.gettext('heatmap-ambiguous').replace('{lo}', fmt(r.ambiguous[0])).replace('{hi}', fmt(r.ambiguous[1]));
        }
        heatmapStatus(text, !!r.ambiguous);
    }

    function selectTemplate(mode) {
        const autoDetector = getAutoDetectionData();
        const algo = autoDetector.algorithm;
        if (algo instanceof wpd.TemplateMatcherAlgo) {
            const ctx = wpd.graphicsWidget.getAllContexts();
            const imageSize = wpd.graphicsWidget.getImageSize();
            const imageData = wpd.graphicsWidget.getImageData();
            autoDetector.imageWidth = imageSize.width;
            autoDetector.imageHeight = imageSize.height;
            autoDetector.generateBinaryData(imageData);
            if (mode === "point") {
                wpd.graphicsWidget.setTool(new wpd.TemplateMatcherPointTool(algo, autoDetector));
            } else {
                wpd.graphicsWidget.setTool(new wpd.TemplateMatcherBoxTool(algo, autoDetector));
            }
        }
    }

    function run() {
        wpd.busyNote.show();
        document.getElementById('algo-run-btn').disabled = true;
        let autoDetector = getAutoDetectionData();
        let algo = autoDetector.algorithm;
        let repainter = new wpd.DataPointsRepainter(axes, dataset);
        let $paramFields = document.getElementsByClassName('algo-params');
        let ctx = wpd.graphicsWidget.getAllContexts();
        let imageSize = wpd.graphicsWidget.getImageSize();

        let algoParams = {};
        for (let pi = 0; pi < $paramFields.length; pi++) {
            let paramId = $paramFields[pi].id;
            let paramVar = paramId.replace('algo-param-', '');
            algoParams[paramVar] = $paramFields[pi].value;
        }
        algo.setParams(algoParams);

        wpd.graphicsWidget.removeTool();

        let imageData = wpd.graphicsWidget.getImageData();
        autoDetector.imageWidth = imageSize.width;
        autoDetector.imageHeight = imageSize.height;
        autoDetector.generateBinaryData(imageData);
        wpd.graphicsWidget.setRepainter(repainter);

        // points placed or moved by hand stay (the algorithm replaces the
        // rest)
        const manual = keepManualPoints(dataset);
        const isTemplateMatching = algo instanceof wpd.TemplateMatcherAlgo;
        if (isTemplateMatching) {
            algo.setOnCompleteCallback(() => {
                restoreManualPoints(dataset, manual);
                wpd.graphicsWidget.forceHandlerRepaint();
                wpd.dataPointCounter.setCount(dataset.getCount());
                document.getElementById('algo-run-btn').disabled = false;
                wpd.busyNote.close();
                showQualityNote(qualityCheck(dataset, autoDetector, imageData));
            });
            algo.run(autoDetector, dataset, axes, imageData);
        } else {
            algo.run(autoDetector, dataset, axes, imageData);
            if (algo instanceof wpd.HeatmapAlgo) {
                showHeatmapResult(algo);
            }
            restoreManualPoints(dataset, manual, axes instanceof wpd.RadarAxes ?
                (p, q) => axes.spokeAt(p.x, p.y) === axes.spokeAt(q.x, q.y) : null);
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.dataPointCounter.setCount(dataset.getCount());
            document.getElementById('algo-run-btn').disabled = false;
            wpd.busyNote.close();
            showQualityNote(qualityCheck(dataset, autoDetector, imageData));
            if (algo instanceof wpd.RadarAlgo) {
                showRadarResult(algo, axes);
            }
        }
        return true;
    }

    // the manual points of a dataset (not with point groups, whose tuples an
    // algorithm run rebuilds)
    function keepManualPoints(ds) {
        if (ds.hasPointGroups()) {
            return null;
        }
        const points = [];
        for (let i = 0; i < ds.getCount(); i++) {
            if (ds.isManual(i)) {
                const p = ds.getPixel(i);
                points.push({
                    x: p.x,
                    y: p.y,
                    metadata: p.metadata
                });
            }
        }
        return points.length ? {
            points: points,
            keys: ds.getMetadataKeys().slice()
        } : null;
    }

    // puts them back after a run; automatic points on top of one (within 3
    // px) go
    // (sameSlot(p, q): an automatic point p that a manual q stands for,
    // e.g. on the same radar spoke; else within 3 px)
    function restoreManualPoints(ds, kept, sameSlot) {
        if (kept == null) {
            return;
        }
        for (let i = ds.getCount() - 1; i >= 0; i--) {
            const p = ds.getPixel(i);
            if (kept.points.some((q) => Math.hypot(q.x - p.x, q.y - p.y) <= 3 || (sameSlot != null && sameSlot(p, q)))) {
                ds.removePixelAtIndex(i);
            }
        }
        const keys = ds.getMetadataKeys().slice();
        kept.keys.forEach((k) => {
            if (!keys.includes(k)) {
                keys.push(k);
            }
        });
        ds.setMetadataKeys(keys);
        kept.points.forEach((q) => ds.setManual(ds.addPixel(q.x, q.y, q.metadata), true));
    }

    // ---- suggestion: what the picked color draws (wpd.strokeClass) and the
    // algorithm and settings for it, applied only on the user's click
    let pendingSuggestion = null;

    // where the color's ink is looked at: the dataset's mask, else the plot
    // area without the legend and text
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
        const frame = wpd.dataMask.detectFrame(imageData);
        const text = wpd.textDetection.find(imageData, {
            frame: frame
        });
        return {
            area: frame ? wpd.plotFrame.areaMask(frame, W, H) : null,
            exclude: wpd.legendDetection.exclusionMask(text, wpd.legendDetection.find(imageData, {
                text: text,
                frame: frame
            }), W, H),
            box: frame ? frame.box : null
        };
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

    const ALGO_NAMES = {
        averagingWindow: 'averaging-window',
        blobDetector: 'blob-detector',
        markerFinder: 'marker-finder',
        templateMatcher: 'template-matcher',
        barExtraction: 'bar-extraction',
        histogram: 'histogram',
        areaFill: 'area-fill'
    };

    function updateSuggestion() {
        const $s = document.getElementById('algo-suggestion');
        const autoDetector = getAutoDetectionData();
        if ($s == null || autoDetector.colorDetectionMode !== 'fg' || autoDetector.fgColor == null) {
            hideSuggestion();
            return;
        }
        const imageData = wpd.graphicsWidget.getImageData();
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
            wpd.gettext('suggest-looks-like').replace('{what}', what) + ' → ' + wpd.gettext(ALGO_NAMES[sug.algo]) +
            (params ? ', ' + params : '');
        $s.hidden = false;
    }

    function applySuggestion() {
        const sug = pendingSuggestion;
        if (sug == null) {
            return;
        }
        document.getElementById('auto-extract-algo-name').value = sug.algo;
        applyAlgoSelection();
        const algo = getAutoDetectionData().algorithm;
        if (Object.keys(sug.params).length) {
            const params = {};
            for (const [k, v] of Object.entries(algo.getParamList(axes))) {
                params[k] = v[2];
            }
            algo.setParams(Object.assign(params, sug.params));
            renderParameters(algo);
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
        if (algo instanceof wpd.BarExtractionAlgo || algo instanceof wpd.PieWedgesAlgo || algo instanceof wpd.RadarAlgo || algo instanceof wpd.AreaFillAlgo || algo instanceof wpd.HeatmapAlgo || ds.getCount() === 0 || autoDetector.colorDetectionMode !== 'fg') {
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
        const markers = algo instanceof wpd.BlobDetectorAlgo || algo instanceof wpd.TemplateMatcherAlgo ||
            algo instanceof wpd.MarkerFinderAlgo;
        const checkOf = (points) => wpd.inkCheck.check(imageData, [{
            name: ds.name,
            points: points,
            color: autoDetector.fgColor,
            distance: autoDetector.colorDistance,
            area: area,
            kind: markers ? 'markers' : 'line'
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
            const W = imageData.width;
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
            if (res.canSeparate && canSeparateCurves()) {
                buttons.push({
                    id: 'separate',
                    icon: 'bi-bezier2',
                    label: wpd.gettext('quality-separate'),
                    onclick: () => separateCurves()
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

    function getCustomXValues() {
        wpd.popup.show('custom-indeps-dialog');
        const $x = document.getElementById('custom-indeps-x-input');
        // todo populate this with the algo values
        let autoDetector = getAutoDetectionData();
        let algo = autoDetector.algorithm;
        if (!algo instanceof wpd.CustomIndependents) {
            console.error("incorrect algo type!");
            return
        }
        $x.value = algo.getXVals();
    }

    function setCustomXValues() {
        const $x = document.getElementById('custom-indeps-x-input');
        let autoDetector = getAutoDetectionData();
        let algo = autoDetector.algorithm;
        if (!algo instanceof wpd.CustomIndependents) {
            console.error("incorrect algo type!");
            return
        }
        algo.setXVals($x.value);
        wpd.popup.close('custom-indeps-dialog');
        // save it to the algo values
    }

    // a dataset name not taken yet ("Dataset 2", ...)
    function newDatasetName(plotData) {
        const names = new Set(plotData.getDatasets().map(d => d.name));
        const prefix = wpd.gettext("dataset") + " ";
        let idx = plotData.getDatasets().length;
        while (names.has(prefix + idx)) {
            idx++;
        }
        return prefix + idx;
    }

    // Bar charts with several colors (grouped or stacked bars): every color
    // of the palette whose bars stand on the baseline, or on another
    // series' bars, becomes a dataset (the active one first), with the bars
    // of all series labelled by category.
    function runAllColors() {
        const plotData = wpd.appData.getPlotData();
        const active = wpd.tree.getActiveDataset();
        const barAxes = plotData.getAxesForDataset(active);
        if (!(barAxes instanceof wpd.BarAxes)) {
            return;
        }
        const autoDetector = getAutoDetectionData();
        const algo = autoDetector.algorithm instanceof wpd.BarExtractionAlgo ? autoDetector.algorithm :
            new wpd.BarExtractionAlgo();
        const params = {};
        for (const $field of document.getElementsByClassName('algo-params')) {
            params[$field.id.replace('algo-param-', '')] = $field.value;
        }
        algo.setParams(params);
        wpd.graphicsWidget.removeTool();
        const imageData = wpd.graphicsWidget.getImageData();
        const width = imageData.width,
            height = imageData.height;
        const orientation = barAxes.getOrientation();
        const vertical = orientation.axes === 'Y';
        const lowAtLargeV = vertical ? orientation.direction === 'increasing' : orientation.direction === 'decreasing';
        const series = wpd.barFinder.findAll({
            width: width,
            height: height,
            vertical: vertical,
            baseline: wpd.BarExtractionAlgo.baselineOf(barAxes, vertical, width, height),
            baseSide: lowAtLargeV ? 1 : -1,
            imageData: imageData,
            palette: plotData.getTopColors() || wpd.colorAnalyzer.getPalette(imageData),
            userMask: autoDetector.mask,
            tolerance: algo.getParams().delVal,
            minWidth: algo.getParams().minWidth
        });
        if (series.length === 0) {
            wpd.messagePopup.show(wpd.gettext('bar-all-colors'), wpd.gettext('bar-all-colors-none'));
            return;
        }
        const fileManager = wpd.appData.getFileManager();
        const added = [];
        series.forEach((s, k) => {
            let ds = active;
            if (k > 0) {
                ds = new wpd.Dataset();
                ds.name = newDatasetName(plotData);
                plotData.addDataset(ds);
                plotData.setAxesForDataset(ds, barAxes);
                fileManager.addDatasetsToCurrentFile([ds]);
                if (wpd.appData.isMultipage()) {
                    wpd.appData.getPageManager().addDatasetsToCurrentPage([ds]);
                }
                added.push(ds);
            }
            // points drawn in a darker shade of the series' color
            ds.colorRGB = new wpd.Color(...s.color.map(v => Math.round(v * 0.6)));
            // each dataset keeps its color and settings, to run again alone
            const ad = plotData.getAutoDetectionDataForDataset(ds);
            ad.fgColor = s.color.slice();
            ad.colorDistance = s.distance;
            ad.colorDetectionMode = 'fg';
            if (autoDetector.mask != null && ad !== autoDetector) {
                ad.setMask(new Set(autoDetector.mask));
            }
            const own = new wpd.BarExtractionAlgo();
            own.setParams(algo.getParams());
            own._wasRun = true;
            ad.algorithm = own;
            wpd.BarExtractionAlgo.writeBars(ds, barAxes, s.bars, vertical, s.baseline);
        });
        wpd.tree.refresh();
        for (const ds of added) {
            wpd.events.dispatch("wpd.dataset.add", {
                dataset: ds
            });
        }
        wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + active.name, true);
        wpd.colorPicker.init();
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(barAxes, active));
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(active.getCount());
    }

    // curves along x (the tracker scans columns): XY, image and map axes
    function canSeparateCurves() {
        const a = wpd.appData.getPlotData().getAxesForDataset(wpd.tree.getActiveDataset());
        return a instanceof wpd.XYAxes || a instanceof wpd.ImageAxes || a instanceof wpd.MapAxes;
    }

    // Curves of one color that cross or touch (wpd.curveTracker): one
    // dataset per curve, the active one first (top curve at its start).
    // Points where curves cross are estimated and flagged interpolated.
    function separateCurves() {
        const plotData = wpd.appData.getPlotData();
        const active = wpd.tree.getActiveDataset();
        const curveAxes = plotData.getAxesForDataset(active);
        const autoDetector = getAutoDetectionData();
        if (!canSeparateCurves() || autoDetector.fgColor == null) {
            return;
        }
        const params = {};
        for (const $field of document.getElementsByClassName('algo-params')) {
            params[$field.id.replace('algo-param-', '')] = $field.value;
        }
        const algo = autoDetector.algorithm instanceof wpd.AveragingWindowAlgo ? autoDetector.algorithm :
            new wpd.AveragingWindowAlgo();
        algo.setParams(params);
        wpd.graphicsWidget.removeTool();
        const imageData = wpd.graphicsWidget.getImageData();
        const W = imageData.width,
            H = imageData.height;
        const where = checkArea(imageData, autoDetector);
        const ink = wpd.inkCheck.inkMask(imageData, autoDetector.fgColor, autoDetector.colorDistance, where.area, where.exclude);
        const tracks = wpd.curveTracker.track(ink, W, H, {
            xStep: algo.getParams().xStep,
            box: where.box ? {
                x0: where.box.x0,
                x1: where.box.x1
            } : null
        });
        if (tracks.length === 0) {
            wpd.messagePopup.show(wpd.gettext('separate-curves'), wpd.gettext('separate-curves-none'));
            return;
        }
        // top curve first, where it starts
        tracks.sort((a, b) => a.points[0][1] - b.points[0][1]);
        const fileManager = wpd.appData.getFileManager();
        const manual = keepManualPoints(active);
        const added = [];
        tracks.forEach((t, k) => {
            let ds = active;
            if (k > 0) {
                ds = new wpd.Dataset();
                ds.name = newDatasetName(plotData);
                ds.colorRGB = new wpd.Color(...wpd.curveTracker.trackColor(k));
                plotData.addDataset(ds);
                plotData.setAxesForDataset(ds, curveAxes);
                fileManager.addDatasetsToCurrentFile([ds]);
                if (wpd.appData.isMultipage()) {
                    wpd.appData.getPageManager().addDatasetsToCurrentPage([ds]);
                }
                added.push(ds);
                const ad = plotData.getAutoDetectionDataForDataset(ds);
                ad.fgColor = autoDetector.fgColor.slice();
                ad.colorDistance = autoDetector.colorDistance;
                ad.colorDetectionMode = 'fg';
                if (autoDetector.mask != null) {
                    ad.setMask(new Set(autoDetector.mask));
                }
            } else {
                ds.clearAll();
            }
            for (const [x, y, interp] of t.points) {
                const idx = ds.addPixel(x, y);
                if (interp) {
                    ds.setInterpolated(idx, true);
                }
            }
        });
        if (manual) {
            restoreManualPoints(active, manual);
        }
        algo._wasRun = true;
        autoDetector.algorithm = algo;
        hideQualityNote();
        hideSuggestion();
        wpd.tree.refresh();
        for (const ds of added) {
            wpd.events.dispatch("wpd.dataset.add", {
                dataset: ds
            });
        }
        wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + active.name, true);
        wpd.colorPicker.init();
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(curveAxes, active));
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(active.getCount());
    }

    return {
        updateAlgoList: updateAlgoList,
        applyAlgoSelection: applyAlgoSelection,
        run: run,
        runAllColors: runAllColors,
        separateCurves: separateCurves,
        showNextPlace: showNextPlace,
        deleteOffInk: deleteOffInk,
        updateSuggestion: updateSuggestion,
        applySuggestion: applySuggestion,
        getLastCheck: getLastCheck,
        recheckQuality: recheckQuality,
        selectTemplate: selectTemplate,
        pickColorBar: pickColorBar,
        colorBarValuesChanged: colorBarValuesChanged,
        getCustomXValues: getCustomXValues,
        setCustomXValues: setCustomXValues,
    };
})();

wpd.dataMask = (function() {
    function getAutoDetectionData() {
        let ds = wpd.tree.getActiveDataset();
        return wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
    }

    function grabMask() {
        // Mask is just a list of pixels with the yellow color in the data layer
        let ctx = wpd.graphicsWidget.getAllContexts();
        let imageSize = wpd.graphicsWidget.getImageSize();
        let maskDataPx = ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);
        let maskData = new Set();
        let autoDetector = getAutoDetectionData();

        for (let i = 0; i < maskDataPx.data.length; i += 4) {
            if (maskDataPx.data[i] === 255 && maskDataPx.data[i + 1] === 255 &&
                maskDataPx.data[i + 2] === 0) {
                maskData.add(i / 4);
            }
        }

        autoDetector.setMask(maskData);
    }

    function markBox() {
        let tool = new wpd.BoxMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function markPen() {
        let tool = new wpd.PenMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function eraseMarks() {
        let tool = new wpd.EraseMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function viewMask() {
        let tool = new wpd.ViewMaskTool();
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
        let mask;
        if (autoDetector.mask != null && autoDetector.mask.size > 0) {
            mask = new Set();
            for (const i of autoDetector.mask) {
                if (area.has(i)) {
                    mask.add(i);
                }
            }
        } else {
            mask = new Set(area);
        }
        autoDetector.setMask(mask);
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
        let base;
        if (autoDetector.mask != null && autoDetector.mask.size > 0) {
            base = autoDetector.mask;
        } else if (frame != null) {
            base = wpd.plotFrame.areaMask(frame, W, H);
        } else {
            base = {
                [Symbol.iterator]: function*() {
                    for (let i = 0; i < W * H; i++) {
                        yield i;
                    }
                }
            };
        }
        const mask = new Set();
        for (const i of base) {
            if (!excluded.has(i)) {
                mask.add(i);
            }
        }
        autoDetector.setMask(mask);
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
