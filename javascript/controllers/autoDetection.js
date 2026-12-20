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

// Automatic Extraction: the algorithm menu and its parameters, Run (points
// placed by hand kept). The heatmap controls, the suggestion and quality
// note, All Colors / Separate Curves / Separate by Shape and the data mask are in
// autoDetectionHeatmap.js, autoDetectionAdvice.js, autoDetectionSeries.js
// and dataMask.js.
wpd.algoManager = (function() {
    var axes, dataset;

    function updateAlgoList() {
        dataset = wpd.tree.getActiveDataset();
        wpd.extractionAdvice.hideQualityNote();
        wpd.extractionAdvice.hideSuggestion();
        axes = wpd.appData.getPlotData().getAxesForDataset(dataset);

        // the algorithms for these axes (wpd.extractionAlgorithms); pie and
        // radar axes have one of their own
        const $algoOptions = document.getElementById('auto-extract-algo-name');
        $algoOptions.innerHTML = wpd.extractionAlgorithms.forAxes(axes)
            .map(a => '<option value="' + a.key + '">' + wpd.gettext(a.label) + '</option>').join('');

        const algo = getAutoDetectionData().algorithm;
        const current = wpd.extractionAlgorithms.of(algo, axes);
        if (current != null && Array.from($algoOptions.options).some(o => o.value === current.key)) {
            $algoOptions.value = current.key;
            renderParameters(algo);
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

        autoDetector.algorithm = wpd.extractionAlgorithms.create(selectedValue) || new wpd.AveragingWindowAlgo();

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
                // (wide enough for a word such as a marker shape)
                '</td><td><input type="text" size=' + Math.min(14, Math.max(3, String(algoParam[2]).length)) +
                ' id="algo-param-' + algoParamKeys[pi] +
                '" class="algo-params" value="' + wpd.utils.escapeHTML(algoParam[2]) + '"/></td><td>' +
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
        } else if (algo instanceof wpd.AveragingWindowAlgo && wpd.extractionSeries.canSeparateCurves()) {
            document.getElementById('averaging-window-controls').style.display = "inline-block";
        } else if (algo instanceof wpd.MarkerFinderAlgo && wpd.extractionSeries.canSeparateShapes()) {
            document.getElementById('marker-finder-controls').style.display = "inline-block";
        } else if (algo instanceof wpd.HeatmapAlgo) {
            document.getElementById('heatmap-controls').style.display = "inline-block";
            wpd.heatmapControls.showColorBar(algo);
        }
    }

    function selectTemplate(mode) {
        const autoDetector = getAutoDetectionData();
        const algo = autoDetector.algorithm;
        if (algo instanceof wpd.TemplateMatcherAlgo) {
            const ctx = wpd.graphicsWidget.getAllContexts();
            const imageSize = wpd.graphicsWidget.getImageSize();
            const imageData = autoDetector.imageFor(wpd.graphicsWidget.getImageData());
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
        algo.setParams(algoParams, axes);

        wpd.graphicsWidget.removeTool();

        let imageData = autoDetector.imageFor(wpd.graphicsWidget.getImageData());
        autoDetector.imageWidth = imageSize.width;
        autoDetector.imageHeight = imageSize.height;
        autoDetector.generateBinaryData(imageData);
        wpd.graphicsWidget.setRepainter(repainter);

        // points placed or moved by hand stay (the algorithm replaces the
        // rest)
        const manual = keepManualPoints(dataset);
        const isTemplateMatching = algo instanceof wpd.TemplateMatcherAlgo;
        // the run is one undo step
        wpd.pointUndo.begin();
        if (isTemplateMatching) {
            algo.setOnCompleteCallback(() => {
                restoreManualPoints(dataset, manual);
                wpd.pointUndo.end();
                wpd.graphicsWidget.forceHandlerRepaint();
                wpd.dataPointCounter.setCount(dataset.getCount());
                document.getElementById('algo-run-btn').disabled = false;
                wpd.busyNote.close();
                wpd.extractionAdvice.showQualityNote(wpd.extractionAdvice.qualityCheck(dataset, autoDetector, imageData));
            });
            algo.run(autoDetector, dataset, axes, imageData);
        } else {
            algo.run(autoDetector, dataset, axes, imageData);
            if (algo instanceof wpd.HeatmapAlgo) {
                wpd.heatmapControls.showResult(algo);
            }
            restoreManualPoints(dataset, manual, axes instanceof wpd.RadarAxes ?
                (p, q) => axes.spokeAt(p.x, p.y) === axes.spokeAt(q.x, q.y) : null);
            wpd.pointUndo.end();
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.dataPointCounter.setCount(dataset.getCount());
            document.getElementById('algo-run-btn').disabled = false;
            wpd.busyNote.close();
            wpd.extractionAdvice.showQualityNote(wpd.extractionAdvice.qualityCheck(dataset, autoDetector, imageData));
            if (algo instanceof wpd.RadarAlgo) {
                wpd.extractionAdvice.showRadarResult(algo, axes);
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

    function getCustomXValues() {
        let autoDetector = getAutoDetectionData();
        let algo = autoDetector.algorithm;
        if (!(algo instanceof wpd.CustomIndependents)) {
            console.error("incorrect algo type!");
            return;
        }
        wpd.popup.show('custom-indeps-dialog');
        const $x = document.getElementById('custom-indeps-x-input');
        $x.value = algo.getXVals();
    }

    function setCustomXValues() {
        const $x = document.getElementById('custom-indeps-x-input');
        let autoDetector = getAutoDetectionData();
        let algo = autoDetector.algorithm;
        if (!(algo instanceof wpd.CustomIndependents)) {
            console.error("incorrect algo type!");
            return;
        }
        algo.setXVals($x.value);
        wpd.popup.close('custom-indeps-dialog');
        // save it to the algo values
    }

    return {
        updateAlgoList: updateAlgoList,
        applyAlgoSelection: applyAlgoSelection,
        renderParameters: renderParameters,
        run: run,
        selectTemplate: selectTemplate,
        getCustomXValues: getCustomXValues,
        setCustomXValues: setCustomXValues,
        getAutoDetectionData: getAutoDetectionData,
        keepManualPoints: keepManualPoints,
        restoreManualPoints: restoreManualPoints,
        // the axes and dataset the menu was built for
        reset: () => {
            axes = null;
            dataset = null;
        },
        getAxes: () => axes,
        getDataset: () => dataset
    };
})();

wpd.appData.onProjectChange(() => {
    wpd.algoManager.reset();
    wpd.extractionAdvice.hideQualityNote();
    wpd.extractionAdvice.hideSuggestion();
});
