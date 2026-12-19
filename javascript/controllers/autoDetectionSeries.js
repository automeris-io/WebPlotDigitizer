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

// Several series from one color or one run in Automatic Extraction: All
// Colors (bar charts: a dataset per color), Separate Curves (curves of one
// color that cross: a dataset per curve) and Separate by Shape (markers of
// one color: a dataset per shape).
wpd.extractionSeries = (function() {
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
        const autoDetector = wpd.algoManager.getAutoDetectionData();
        const algo = autoDetector.algorithm instanceof wpd.BarExtractionAlgo ? autoDetector.algorithm :
            new wpd.BarExtractionAlgo();
        const params = {};
        for (const $field of document.getElementsByClassName('algo-params')) {
            params[$field.id.replace('algo-param-', '')] = $field.value;
        }
        algo.setParams(params);
        wpd.graphicsWidget.removeTool();
        const imageData = autoDetector.imageFor(wpd.graphicsWidget.getImageData());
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
        series.forEach((s, k) => {
            let ds = active;
            if (k > 0) {
                ds = new wpd.Dataset();
                ds.name = newDatasetName(plotData);
                wpd.appData.addDataset(ds, barAxes);
            }
            // points drawn in a darker shade of the series' color
            ds.colorRGB = new wpd.Color(...s.color.map(v => Math.round(v * 0.6)));
            // each dataset keeps its color and settings, to run again alone
            const ad = plotData.getAutoDetectionDataForDataset(ds);
            ad.fgColor = s.color.slice();
            ad.colorDistance = s.distance;
            ad.ignoreGrid = autoDetector.ignoreGrid;
            ad.colorDetectionMode = 'fg';
            if (autoDetector.mask != null && ad !== autoDetector) {
                ad.setMask(wpd.AutoDetectionData.copyMask(autoDetector.mask));
            }
            const own = new wpd.BarExtractionAlgo();
            own.setParams(algo.getParams());
            own._wasRun = true;
            ad.algorithm = own;
            wpd.BarExtractionAlgo.writeBars(ds, barAxes, s.bars, vertical, s.baseline);
        });
        wpd.tree.refresh();
        wpd.tree.selectDataset(active.name, true);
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
        const autoDetector = wpd.algoManager.getAutoDetectionData();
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
        const imageData = autoDetector.imageFor(wpd.graphicsWidget.getImageData());
        const W = imageData.width,
            H = imageData.height;
        const where = wpd.extractionAdvice.checkArea(imageData, autoDetector);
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
        const manual = wpd.algoManager.keepManualPoints(active);
        tracks.forEach((t, k) => {
            let ds = active;
            if (k > 0) {
                ds = seriesDataset(plotData, curveAxes, autoDetector, newDatasetName(plotData));
                ds.colorRGB = new wpd.Color(...wpd.curveTracker.trackColor(k));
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
            wpd.algoManager.restoreManualPoints(active, manual);
        }
        algo._wasRun = true;
        autoDetector.algorithm = algo;
        wpd.extractionAdvice.hideQualityNote();
        wpd.extractionAdvice.hideSuggestion();
        wpd.tree.refresh();
        wpd.tree.selectDataset(active.name, true);
        wpd.colorPicker.init();
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(curveAxes, active));
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(active.getCount());
    }

    // a dataset of the series' axes with the color settings of the active
    // one (the mask, the grid), to run again alone
    function seriesDataset(plotData, axes, autoDetector, name) {
        const ds = new wpd.Dataset();
        ds.name = name;
        wpd.appData.addDataset(ds, axes);
        const ad = plotData.getAutoDetectionDataForDataset(ds);
        ad.fgColor = autoDetector.fgColor.slice();
        ad.colorDistance = autoDetector.colorDistance;
        ad.ignoreGrid = autoDetector.ignoreGrid;
        ad.colorDetectionMode = 'fg';
        if (autoDetector.mask != null) {
            ad.setMask(wpd.AutoDetectionData.copyMask(autoDetector.mask));
        }
        return ds;
    }

    // a name not taken yet: name, else "name 2", ...
    function freeName(plotData, name, except) {
        const names = new Set(plotData.getDatasets().filter(d => d !== except).map(d => d.name));
        let out = name,
            k = 2;
        while (names.has(out)) {
            out = name + ' ' + k++;
        }
        return out;
    }

    // a shape group's name in the user's language ("hollow squares")
    function shapeLabel(g) {
        const name = wpd.gettext('shape-' + g.shape);
        return g.hollow ? wpd.gettext('shape-hollow').replace('%s', name) : name;
    }

    // markers can be anywhere: not on bar, pie or radar axes
    function canSeparateShapes() {
        const a = wpd.appData.getPlotData().getAxesForDataset(wpd.tree.getActiveDataset());
        return a != null && !(a instanceof wpd.BarAxes || a instanceof wpd.PieAxes || a instanceof wpd.RadarAxes);
    }

    // Markers of one color with different shapes (a black and white
    // figure, wpd.markerShapes): one dataset per shape, named after it, in
    // the legend's order when the legend's swatches are the markers; the
    // active dataset takes the first. Each dataset keeps the Marker Finder
    // with its shape, to run again alone.
    function separateShapes() {
        const plotData = wpd.appData.getPlotData();
        const active = wpd.tree.getActiveDataset();
        const axes = plotData.getAxesForDataset(active);
        const autoDetector = wpd.algoManager.getAutoDetectionData();
        if (!canSeparateShapes() || autoDetector.fgColor == null) {
            return;
        }
        const params = {};
        for (const $field of document.getElementsByClassName('algo-params')) {
            params[$field.id.replace('algo-param-', '')] = $field.value;
        }
        wpd.graphicsWidget.removeTool();
        const imageData = autoDetector.imageFor(wpd.graphicsWidget.getImageData());
        const W = imageData.width,
            H = imageData.height;
        const where = wpd.extractionAdvice.checkArea(imageData, autoDetector);
        const ink = wpd.inkCheck.inkMask(imageData, autoDetector.fgColor, autoDetector.colorDistance, where.area, where.exclude);
        const res = wpd.markerShapes.find(ink, W, H);
        if (res.groups.length === 0) {
            wpd.messagePopup.show(wpd.gettext('separate-shapes'), wpd.gettext('separate-shapes-none'));
            return;
        }
        wpd.markerShapes.matchLegend(res, imageData, wpd.legendDetection.find(imageData).entries,
            autoDetector.fgColor, autoDetector.colorDistance);
        // legend order first, then the most markers
        const groups = res.groups.slice().sort((a, b) => (a.legend != null ? a.legend : 1e9) - (b.legend != null ? b.legend : 1e9));
        const base = active.name;
        const manual = wpd.algoManager.keepManualPoints(active);
        wpd.pointUndo.begin();
        groups.forEach((g, k) => {
            const name = freeName(plotData, base + ' ' + shapeLabel(g), active);
            let ds = active;
            if (k > 0) {
                ds = seriesDataset(plotData, axes, autoDetector, name);
                ds.colorRGB = new wpd.Color(...wpd.curveTracker.trackColor(k));
            } else {
                ds.clearAll();
                ds.name = name;
            }
            for (const m of g.markers) {
                ds.addPixel(m.x, m.y);
            }
            const algo = new wpd.MarkerFinderAlgo();
            algo.setParams(Object.assign({}, params, {
                shape: g.name
            }));
            algo._wasRun = true;
            plotData.getAutoDetectionDataForDataset(ds).algorithm = algo;
        });
        if (manual) {
            wpd.algoManager.restoreManualPoints(active, manual);
        }
        wpd.pointUndo.end();
        // the active dataset's Marker Finder now has its shape
        wpd.algoManager.renderParameters(autoDetector.algorithm);
        wpd.extractionAdvice.hideQualityNote();
        wpd.extractionAdvice.hideSuggestion();
        wpd.tree.refresh();
        wpd.tree.selectDataset(active.name, true);
        wpd.colorPicker.init();
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(axes, active));
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(active.getCount());
    }

    // Lines of one color drawn with different dash patterns (a black and
    // white figure, wpd.lineStyles): one dataset per line, named after its
    // pattern ("dashed", "dotted", ... with a number when several lines
    // share one), in the legend's order when the legend shows the patterns;
    // the active dataset takes the first. Points where a line is followed
    // through a crossing are flagged interpolated, as Separate Curves does.
    function separateStyles() {
        const plotData = wpd.appData.getPlotData();
        const active = wpd.tree.getActiveDataset();
        const axes = plotData.getAxesForDataset(active);
        const autoDetector = wpd.algoManager.getAutoDetectionData();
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
        const imageData = autoDetector.imageFor(wpd.graphicsWidget.getImageData());
        const W = imageData.width,
            H = imageData.height;
        const where = wpd.extractionAdvice.checkArea(imageData, autoDetector);
        const ink = wpd.inkCheck.inkMask(imageData, autoDetector.fgColor, autoDetector.colorDistance, where.area, where.exclude);
        const res = wpd.lineStyles.find(ink, W, H, {
            xStep: algo.getParams().xStep,
            imageData: imageData,
            color: autoDetector.fgColor,
            distance: autoDetector.colorDistance
        });
        if (res.groups.length === 0) {
            wpd.messagePopup.show(wpd.gettext('separate-styles'), wpd.gettext('separate-styles-none'));
            return;
        }
        wpd.lineStyles.matchLegend(res, imageData, autoDetector.fgColor, autoDetector.colorDistance);
        const groups = res.groups.slice().sort((a, b) => (a.legend ? a.legend.index : 1e9) - (b.legend ? b.legend.index : 1e9));
        const lines = [];
        for (const g of groups) {
            g.curves.forEach((c, j) => lines.push({
                name: wpd.gettext('style-' + g.style) + (g.curves.length > 1 ? ' ' + (j + 1) : ''),
                points: c.points
            }));
        }
        const base = active.name;
        const manual = wpd.algoManager.keepManualPoints(active);
        wpd.pointUndo.begin();
        lines.forEach((line, k) => {
            const name = freeName(plotData, base + ' ' + line.name, active);
            let ds = active;
            if (k > 0) {
                ds = seriesDataset(plotData, axes, autoDetector, name);
                ds.colorRGB = new wpd.Color(...wpd.curveTracker.trackColor(k));
                const own = new wpd.AveragingWindowAlgo();
                own.setParams(params);
                own._wasRun = true;
                plotData.getAutoDetectionDataForDataset(ds).algorithm = own;
            } else {
                ds.clearAll();
                ds.name = name;
            }
            for (const [x, y, interp] of line.points) {
                const idx = ds.addPixel(x, y);
                if (interp) {
                    ds.setInterpolated(idx, true);
                }
            }
        });
        if (manual) {
            wpd.algoManager.restoreManualPoints(active, manual);
        }
        wpd.pointUndo.end();
        algo._wasRun = true;
        autoDetector.algorithm = algo;
        wpd.extractionAdvice.hideQualityNote();
        wpd.extractionAdvice.hideSuggestion();
        wpd.tree.refresh();
        wpd.tree.selectDataset(active.name, true);
        wpd.colorPicker.init();
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(axes, active));
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(active.getCount());
    }

    return {
        runAllColors: runAllColors,
        separateStyles: separateStyles,
        canSeparateShapes: canSeparateShapes,
        separateShapes: separateShapes,
        canSeparateCurves: canSeparateCurves,
        separateCurves: separateCurves
    };
})();
