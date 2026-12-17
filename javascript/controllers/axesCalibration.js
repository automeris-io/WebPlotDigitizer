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

wpd.alignAxes = (function() {
    let calibration = null;
    let calibrator = null;
    // calibrating a multi-panel figure one panel at a time:
    // {type, panels (wpd.plotFrame.panels), index}
    let panelRun = null;
    // tree path to show after this calibration (e.g. back to Measurements)
    let returnPath = null;

    const ALL_CALIBRATORS = [
        wpd.XYAxesCalibrator, wpd.BarAxesCalibrator, wpd.PolarAxesCalibrator,
        wpd.TernaryAxesCalibrator, wpd.MapAxesCalibrator, wpd.CircularChartRecorderCalibrator,
        wpd.PieAxesCalibrator, wpd.RadarAxesCalibrator, wpd.XYSecondaryYCalibrator, wpd.XYBreakCalibrator
    ];
    const BY_TYPE = Object.fromEntries(ALL_CALIBRATORS.map(C => [C.typeString, C]));
    const BY_AXES_CLASS = ALL_CALIBRATORS.map(C => [C.axesClass, C]);

    function initiatePlotAlignment(axesTypeString, keepPanels) {
        returnPath = null;
        if (keepPanels !== true) {
            endPanels();
        }
        if (axesTypeString === "image") {
            calibration = null;
            calibrator = null;
            const imageAxes = new wpd.ImageAxes();
            imageAxes.name = wpd.alignAxes.makeAxesName(wpd.ImageAxes);
            imageAxes.calibrate();
            wpd.appData.getPlotData().addAxes(imageAxes, wpd.appData.isMultipage());
            postProcessAxesAdd(imageAxes);
            wpd.tree.refresh();
            const dsNameColl = getCurrentDatasetNames();
            if (dsNameColl.length > 0) {
                const dsName = dsNameColl[dsNameColl.length - 1];
                wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + dsName, true);
            }
            wpd.acquireData.load();
            return;
        }

        const CalibratorClass = BY_TYPE[axesTypeString];
        if (!CalibratorClass) {
            console.error("unknown axes type string", axesTypeString);
            return;
        }
        const spec = CalibratorClass.calibrationSpec;
        calibration = new wpd.Calibration(spec.dimensions);
        calibration.labels = spec.labels;
        calibration.labelPositions = spec.labelPositions;
        calibration.maxPointCount = spec.maxPointCount;
        calibrator = new CalibratorClass(calibration);

        wpd.tree.selectPath("/" + wpd.gettext("axes"));
        calibrator.pickCorners();
        fillAxesNameInput();
        if (axesTypeString === "circular-chart-recorder") {
            wpd.graphicsWidget.setRepainter(new wpd.CircularChartRecorderAlignmentRepainter(calibration));
        } else {
            wpd.graphicsWidget.setRepainter(new wpd.AlignmentCornersRepainter(calibration, axesTypeString));
        }
    }

    // One axes per panel: calibrate the panels in reading order, each
    // zoomed into view with the others outlined, named "Panel 1", ... with a
    // dataset of the same name
    function startPanels(axesTypeString, panels) {
        if (!Array.isArray(panels) || panels.length === 0) {
            initiatePlotAlignment(axesTypeString);
            return;
        }
        panelRun = {
            type: axesTypeString,
            panels: panels,
            index: 0
        };
        startPanel();
    }

    function startPanel() {
        const run = panelRun;
        const panel = run.panels[run.index];
        initiatePlotAlignment(run.type, true);
        calibrator._panel = run;
        calibration.panels = {
            list: run.panels,
            index: run.index
        };
        const $name = getAxesNameInput();
        if ($name != null) {
            $name.value = makePanelName(run.index);
        }
        const status = wpd.gettext('panel-status').replace('{k}', run.index + 1).replace('{n}', run.panels.length);
        document.querySelectorAll('.sidebar p.panel-status').forEach(($p) => {
            $p.textContent = status;
            $p.hidden = false;
        });
        // the panel with its tick labels
        const r = wpd.plotFrame.labelRegion(panel.rect);
        wpd.graphicsWidget.zoomToImageRect(r.x0, r.y0, r.x1, r.y1, 0.03);
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    function endPanels() {
        panelRun = null;
        document.querySelectorAll('.sidebar p.panel-status').forEach(($p) => {
            $p.textContent = '';
            $p.hidden = true;
        });
    }

    // "Panel k", or "Panel k (2)" when taken
    function makePanelName(index) {
        const base = wpd.gettext('panel-name') + ' ' + (index + 1);
        const taken = wpd.appData.getPlotData().getAxesNames();
        let name = base,
            k = 2;
        while (taken.indexOf(name) >= 0) {
            name = base + ' (' + k + ')';
            k++;
        }
        return name;
    }

    // the panel's axes gets a dataset of its name (the default dataset made
    // for the first axes is renamed)
    function panelDataset(axes) {
        const plotData = wpd.appData.getPlotData();
        const own = plotData.getDatasets().filter((ds) => plotData.getAxesForDataset(ds) === axes);
        let name = axes.name;
        if (wpd.dataSeriesManagement.getDatasetWithNameCount(name) > 0) {
            name += ' ' + wpd.gettext('panel-data');
        }
        if (own.length === 1 && own[0].getCount() === 0 && own[0].name.indexOf('Default Dataset') === 0) {
            own[0].name = name;
            return;
        }
        if (own.length > 0) {
            return;
        }
        addDatasetForAxes(axes, name);
    }

    // Names of the datasets shown in the tree: those of the current file and,
    // for a PDF, the current page (other pages can have e.g. "Default Dataset").
    function getCurrentDatasetNames() {
        let datasets = wpd.appData.getFileManager().filterToCurrentFileDatasets(
            wpd.appData.getPlotData().getDatasets());
        if (wpd.appData.isMultipage()) {
            datasets = wpd.appData.getPageManager().filterToCurrentPageDatasets(datasets);
        }
        return datasets.map(ds => ds.name);
    }

    function calibrationCompleted() {
        if (calibrator?.calibrateButtonId) {
            document.getElementById(calibrator.calibrateButtonId).disabled = false;
        } else {
            wpd.sidebar.show('axes-calibration-sidebar');
        }
    }

    function zoomCalPoint(i) {
        var point = calibration.getPoint(i);
        wpd.graphicsWidget.updateZoomToImagePosn(point.px, point.py);
    }

    // Called after the "invalid calibration inputs" message is dismissed.
    // The calibrators show their value sidebar from pickCorners() and no
    // longer have a getCornerValues() step, so calling it used to throw.
    function getCornerValues() {
        if (typeof calibrator?.getCornerValues === "function") {
            calibrator.getCornerValues();
        }
        fillAxesNameInput();
    }

    // the "Name" box in the calibration sidebar, e.g. #xy-axes-name
    function getAxesNameInput() {
        if (!calibrator?.calibrateButtonId) {
            return null;
        }
        return document.getElementById(calibrator.calibrateButtonId.replace('-calibrate', '-name'));
    }

    // Pre-fill the name box once per calibration (getCornerValues also runs
    // again after an invalid-input message, which shouldn't undo a typed name)
    function fillAxesNameInput() {
        const $name = getAxesNameInput();
        if ($name == null || calibrator._nameFilled) {
            return;
        }
        $name.value = calibrator._isEditing ? wpd.tree.getActiveAxes().name :
            makeAxesName(calibrator.constructor.axesClass);
        calibrator._nameFilled = true;
    }

    // Name for a new axes: the one typed in the calibration sidebar, unless
    // it's blank or already taken, in which case a default name is generated.
    function chooseAxesName(axType) {
        const $name = getAxesNameInput();
        const name = $name != null ? $name.value.trim() : '';
        if (name !== '' && wpd.appData.getPlotData().getAxesNames().indexOf(name) < 0) {
            return name;
        }
        return makeAxesName(axType);
    }

    // When re-calibrating existing axes, apply a changed name if it's free.
    function applyEditedAxesName() {
        const $name = getAxesNameInput();
        const axes = wpd.tree.getActiveAxes();
        if ($name == null || axes == null) {
            return;
        }
        const name = $name.value.trim();
        if (name !== '' && name !== axes.name &&
            wpd.appData.getPlotData().getAxesNames().indexOf(name) < 0) {
            wpd.annotations.renameAxes(axes.name, name);
            axes.name = name;
        }
    }

    function pickCorners() {
        calibrator.pickCorners();
    }

    // "Detect Pie" in the pie calibration sidebar
    function detectPie() {
        if (calibrator != null && typeof calibrator.detect === "function") {
            return calibrator.detect();
        }
        return false;
    }

    // the radar sidebar: Detect Spokes, and its fields redrawing the spokes
    function detectSpokes() {
        if (calibrator != null && typeof calibrator.detectSpokes === "function") {
            return calibrator.detectSpokes();
        }
        return false;
    }

    function radarOptionsChanged() {
        if (calibrator != null && typeof calibrator.optionsChanged === "function") {
            calibrator.optionsChanged();
        }
    }

    function align() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();
        if (!calibrator.align()) {
            return;
        }
        if (calibrator._isEditing) {
            applyEditedAxesName();
        }
        // the panels are drawn only while calibrating them
        delete calibration.panels;
        if (calibrator._panel != null && calibrator._panel === panelRun) {
            const axesColl = wpd.appData.getPlotData().getAxesColl();
            panelDataset(axesColl[axesColl.length - 1]);
            if (panelRun.index + 1 < panelRun.panels.length) {
                panelRun.index++;
                wpd.tree.refresh();
                startPanel();
                return;
            }
            endPanels();
            wpd.graphicsWidget.zoomFit();
        }
        wpd.sidebar.clear();
        wpd.tree.refresh();
        if (returnPath != null) {
            const path = returnPath;
            returnPath = null;
            wpd.tree.selectPath(path);
            return;
        }
        let dsNameColl = getCurrentDatasetNames();
        if (dsNameColl.length > 0) {
            let dsName = dsNameColl[0];
            wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + dsName);
        }
    }

    function editAlignment() {
        let hasAlignment = wpd.appData.isAligned() && calibrator != null;
        if (hasAlignment) {
            wpd.popup.show('edit-or-reset-calibration-popup');
        } else {
            wpd.calibrateAxesDialog.open();
        }
    }

    function addCalibration() {
        wpd.calibrateAxesDialog.open();
    }

    // a break in the active XY axes' X or Y axis: two ticks of the other
    // part (wpd.XYBreakCalibrator)
    function addAxisBreak() {
        endPanels();
        const axes = wpd.tree.getActiveAxes();
        if (!(axes instanceof wpd.XYAxes) || !axes.isCalibrated()) {
            return;
        }
        const spec = wpd.XYBreakCalibrator.calibrationSpec;
        calibration = new wpd.Calibration(spec.dimensions);
        calibration.labels = spec.labels;
        calibration.labelPositions = spec.labelPositions;
        calibration.maxPointCount = spec.maxPointCount;
        calibration.breakAxes = axes;
        calibrator = new wpd.XYBreakCalibrator(calibration);
        calibrator.setAxes(axes);
        calibrator._nameFilled = true;
        calibrator.pickCorners();
        wpd.graphicsWidget.setRepainter(new wpd.AlignmentCornersRepainter(calibration, 'xy-break'));
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    // the break sidebar's Remove Breaks
    function removeAxisBreaks() {
        if (calibrator instanceof wpd.XYBreakCalibrator) {
            calibrator.removeBreaks();
        }
    }

    // a secondary Y axis for the active XY axes: two clicks on the other Y
    // axis (wpd.XYSecondaryYCalibrator)
    function addSecondaryY() {
        endPanels();
        const primary = wpd.tree.getActiveAxes();
        if (!(primary instanceof wpd.XYAxes) || !primary.isCalibrated()) {
            return;
        }
        const spec = wpd.XYSecondaryYCalibrator.calibrationSpec;
        calibration = new wpd.Calibration(spec.dimensions);
        calibration.labels = spec.labels;
        calibration.labelPositions = spec.labelPositions;
        calibration.maxPointCount = spec.maxPointCount;
        calibrator = new wpd.XYSecondaryYCalibrator(calibration);
        calibrator.setPrimary(primary);
        calibrator._nameFilled = true;
        wpd.tree.selectPath("/" + wpd.gettext("axes"));
        calibrator.pickCorners();
        wpd.graphicsWidget.setRepainter(new wpd.AlignmentCornersRepainter(calibration, 'xy-secondary-y'));
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    function reloadCalibrationForEditing() {
        endPanels();
        wpd.popup.close('edit-or-reset-calibration-popup');
        calibrator = null;
        const axes = wpd.tree.getActiveAxes();
        calibration = axes.calibration;
        const entry = BY_AXES_CLASS.find(([AxesClass]) => axes instanceof AxesClass);
        if (!entry) return;
        const [, CalibratorClass] = entry;
        const axesTypeString = CalibratorClass.typeString;
        calibrator = new CalibratorClass(calibration, true);
        calibrator.pickCorners();
        fillAxesNameInput();
        if (axesTypeString === "circular-chart-recorder") {
            wpd.graphicsWidget.setRepainter(new wpd.CircularChartRecorderAlignmentRepainter(calibration));
        } else {
            wpd.graphicsWidget.setRepainter(new wpd.AlignmentCornersRepainter(calibration, axesTypeString));
        }
        wpd.graphicsWidget.forceHandlerRepaint();
        if (calibrator.calibrateButtonId) {
            document.getElementById(calibrator.calibrateButtonId).disabled = false;
        } else {
            wpd.sidebar.show('axes-calibration-sidebar');
        }
    }

    function deleteCalibration() {
        wpd.okCancelPopup.show(wpd.gettext("delete-axes"), wpd.gettext("delete-axes-text"), deleteAssociatedDatasets);
    }

    function deleteAssociatedDatasets() {
        const deleteAxes = () => {
            const plotData = wpd.appData.getPlotData();
            const axes = wpd.tree.getActiveAxes();
            plotData.deleteAxes(axes);
            wpd.appData.getFileManager().deleteAxesFromCurrentFile([axes]);
            if (wpd.appData.isMultipage()) {
                wpd.appData.getPageManager().deleteAxesFromCurrentPage([axes]);
            }
            wpd.tree.refresh();
            wpd.tree.selectPath("/" + wpd.gettext("axes"));
            // dispatch axes delete event
            wpd.events.dispatch("wpd.axes.delete", {
                axes: axes
            });
        };

        const plotData = wpd.appData.getPlotData();
        const axes = wpd.tree.getActiveAxes();

        // get all datasets and filter to datasets of active axes
        const datasets = plotData.getDatasets();
        const axesDatasets = datasets.filter((ds) => plotData.getAxesForDataset(ds) === axes);

        if (axesDatasets.length > 0) {
            // only display delete associated datasets popup if they exist
            wpd.okCancelPopup.show(
                wpd.gettext("delete-associated-datasets"),
                wpd.gettext("delete-associated-datasets-text"),
                () => {
                    for (const dataset of axesDatasets) {
                        plotData.deleteDataset(dataset);
                        wpd.appData.getFileManager().deleteDatasetsFromCurrentFile([dataset]);
                        if (wpd.appData.isMultipage()) {
                            wpd.appData.getPageManager().deleteDatasetsFromCurrentPage([dataset]);
                        }
                        // dispatch dataset delete event
                        wpd.events.dispatch("wpd.dataset.delete", {
                            dataset: dataset
                        });

                        // no need to refresh the tree here
                    }

                    deleteAxes();
                },
                deleteAxes,
            );
        } else {
            // otherwise, proceed to delete the axes
            deleteAxes();
        }
    }

    function showRenameAxes() {
        const axes = wpd.tree.getActiveAxes();
        const $axName = document.getElementById("rename-axes-name-input");
        $axName.value = axes.name;
        wpd.popup.show('rename-axes-popup');
    }

    function renameAxes() {
        const $axName = document.getElementById("rename-axes-name-input");
        wpd.popup.close('rename-axes-popup');
        // check if this name already exists
        const name = $axName.value.trim();
        const plotData = wpd.appData.getPlotData();
        if (plotData.getAxesNames().indexOf(name) >= 0 || name.length === 0) {
            wpd.messagePopup.show(wpd.gettext("rename-axes-error"),
                wpd.gettext("axes-exists-error"), showRenameAxes);
            return;
        }
        const axes = wpd.tree.getActiveAxes();
        // scale bars refer to their axes by name
        wpd.annotations.renameAxes(axes.name, name);
        axes.name = name;
        wpd.tree.refresh();
        wpd.tree.selectPath("/" + wpd.gettext("axes") + "/" + name, true);
    }

    function renameKeypress(e) {
        if (e.key === "Enter") {
            renameAxes();
        }
    }

    const AXES_NAME_KEYS = new Map([
        [wpd.XYAxes, "axes-name-xy"],
        [wpd.BarAxes, "axes-name-bar"],
        [wpd.PolarAxes, "axes-name-polar"],
        [wpd.TernaryAxes, "axes-name-ternary"],
        [wpd.MapAxes, "axes-name-map"],
        [wpd.ImageAxes, "axes-name-image"],
        [wpd.PieAxes, "axes-name-pie"],
        [wpd.RadarAxes, "axes-name-radar"],
        [wpd.CircularChartRecorderAxes, "axes-name-circular-chart-recorder"],
    ]);

    function makeAxesName(axType) {
        const plotData = wpd.appData.getPlotData();
        const name = wpd.gettext(AXES_NAME_KEYS.get(axType) ?? "");
        const existingAxesNames = plotData.getAxesNames();
        let idx = 2;
        let fullName = name;
        while (existingAxesNames.indexOf(fullName) >= 0) {
            fullName = name + " " + idx;
            idx++;
        }
        return fullName;
    }

    function postProcessAxesAdd(axes, suppressDatasetCreation) {
        // dispatch axes add event
        wpd.events.dispatch("wpd.axes.add", {
            axes: axes
        });

        const plotData = wpd.appData.getPlotData();
        const fileManager = wpd.appData.getFileManager();
        const pageManager = wpd.appData.getPageManager();

        fileManager.addAxesToCurrentFile([axes]);

        let axesColl = fileManager.filterToCurrentFileAxes(plotData.getAxesColl());
        let datasetColl = fileManager.filterToCurrentFileDatasets(plotData.getDatasets());

        if (wpd.appData.isMultipage()) {
            pageManager.addAxesToCurrentPage([axes]);
            axesColl = pageManager.filterToCurrentPageAxes(axesColl);
            datasetColl = pageManager.filterToCurrentPageDatasets(datasetColl);
        }

        // create a default dataset and associate it with the axes if this is the first
        // axes (in the file and/or page) and datasets do not yet exist
        if (axesColl.length === 1 && datasetColl.length === 0 && suppressDatasetCreation != true) {
            let name = 'Default Dataset';
            const count = wpd.dataSeriesManagement.getDatasetWithNameCount(name);
            if (count > 0) name += ' ' + (count + 1);
            addDatasetForAxes(axes, name);
        }
    }

    // a new dataset read against axes, in the current file/page
    function addDatasetForAxes(axes, name) {
        const plotData = wpd.appData.getPlotData();
        const dataset = new wpd.Dataset();
        dataset.name = name;
        plotData.addDataset(dataset);
        plotData.setAxesForDataset(dataset, axes);
        wpd.appData.getFileManager().addDatasetsToCurrentFile([dataset]);
        if (wpd.appData.isMultipage()) {
            wpd.appData.getPageManager().addDatasetsToCurrentPage([dataset]);
        }
        // dispatch dataset add event
        wpd.events.dispatch("wpd.dataset.add", {
            dataset: dataset
        });
        return dataset;
    }

    // after the calibration just started, show `path` in the tree
    function returnAfter(path) {
        returnPath = path;
    }

    return {
        start: initiatePlotAlignment,
        returnAfter: returnAfter,
        startPanels: startPanels,
        calibrationCompleted: calibrationCompleted,
        zoomCalPoint: zoomCalPoint,
        getCornerValues: getCornerValues,
        pickCorners: pickCorners,
        detectPie: detectPie,
        detectSpokes: detectSpokes,
        radarOptionsChanged: radarOptionsChanged,
        align: align,
        editAlignment: editAlignment,
        reloadCalibrationForEditing: reloadCalibrationForEditing,
        addCalibration: addCalibration,
        addSecondaryY: addSecondaryY,
        addAxisBreak: addAxisBreak,
        removeAxisBreaks: removeAxisBreaks,
        deleteCalibration: deleteCalibration,
        showRenameAxes: showRenameAxes,
        makeAxesName: makeAxesName,
        chooseAxesName: chooseAxesName,
        renameAxes: renameAxes,
        renameKeypress: renameKeypress,
        postProcessAxesAdd: postProcessAxesAdd
    };
})();
