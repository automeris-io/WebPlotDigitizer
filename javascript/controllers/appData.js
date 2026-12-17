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

// maintain and manage current state of the application
wpd.appData = (function() {
    let _plotData = null;
    let _undoManager = null;
    let _pageManager = null;
    let _fileManager = null;

    // What controllers keep about the project's objects (the axes chosen
    // for measurement units, undo histories, a calibration under way...)
    // is dropped when the project is replaced: they register with
    // onProjectChange(fn), run when the project is reset (new image) or
    // another one is loaded.
    const projectHooks = [];

    function onProjectChange(fn) {
        projectHooks.push(fn);
    }

    function projectChanged() {
        for (const fn of projectHooks) {
            try {
                fn();
            } catch (e) {
                console.error(e);
            }
        }
    }

    function reset() {
        _plotData = null;
        _undoManager = null;
        projectChanged();
    }

    function getPlotData() {
        if (_plotData == null) {
            _plotData = new wpd.PlotData();
        }
        return _plotData;
    }

    function getUndoManager() {
        if (isMultipage()) {
            let currentPage = _pageManager.currentPage();
            if (_undoManager === null) {
                _undoManager = {};
            }
            if (!_undoManager.hasOwnProperty(currentPage)) {
                _undoManager[currentPage] = new wpd.UndoManager();
            }
            return _undoManager[currentPage];
        } else {
            if (_undoManager == null) {
                _undoManager = new wpd.UndoManager();
            }
            return _undoManager;
        }
    }

    // Forget all undo steps, e.g. when a project is loaded: they refer to the
    // objects that were open before.
    function clearUndoHistory() {
        _undoManager = null;
        getUndoManager().updateUI();
    }

    function getMultipageUndoManager() {
        if (isMultipage()) {
            return _undoManager;
        }
        return null;
    }

    function setUndoManager(undoManager) {
        _undoManager = undoManager;
    }

    function getFileManager() {
        if (_fileManager == null) {
            _fileManager = new wpd.FileManager();
        }
        return _fileManager;
    }

    function getPageManager() {
        return _pageManager;
    }

    function setPageManager(pageManager) {
        _pageManager = pageManager;
        getFileManager().refreshPageInfo();
    }

    function isAligned() {
        return getPlotData().getAxesCount() > 0;
    }

    function isMultipage() {
        const pageManager = getPageManager();
        if (!pageManager) return false;
        return pageManager.pageCount() > 1;
    }

    // ------------------------------------------------------------------
    // The project's axes, datasets and measurements belong to an image (and
    // a page of a PDF): PlotData holds them all, the file and page managers
    // which image and page each is on. These keep the three in step (and
    // go through wpd.appData's getters, so tests can stand in their own).

    const KINDS = {
        axes: {
            file: (fm, list) => fm.filterToCurrentFileAxes(list),
            page: (pm, list) => pm.filterToCurrentPageAxes(list)
        },
        datasets: {
            file: (fm, list) => fm.filterToCurrentFileDatasets(list),
            page: (pm, list) => pm.filterToCurrentPageDatasets(list)
        },
        measurements: {
            file: (fm, list) => fm.filterToCurrentFileMeasurements(list),
            page: (pm, list) => pm.filterToCurrentPageMeasurements(list)
        }
    };

    // the objects of `list` on the current image (and page)
    function filterToCurrent(kind, list) {
        let out = KINDS[kind].file(wpd.appData.getFileManager(), list);
        if (wpd.appData.isMultipage()) {
            out = KINDS[kind].page(wpd.appData.getPageManager(), out);
        }
        return out;
    }

    // the axes, datasets and measurements of the current image (and page)
    function getCurrentAxes() {
        return filterToCurrent('axes', wpd.appData.getPlotData().getAxesColl());
    }

    function getCurrentDatasets() {
        return filterToCurrent('datasets', wpd.appData.getPlotData().getDatasets());
    }

    // `type` (e.g. wpd.DistanceMeasurement): only those
    function getCurrentMeasurements(type) {
        const plotData = wpd.appData.getPlotData();
        return filterToCurrent('measurements', type ? plotData.getMeasurementsByType(type) :
            plotData.getMeasurementColl());
    }

    // Add axes to the project, on the current image (and page).
    function addAxes(axes) {
        wpd.appData.getPlotData().addAxes(axes);
        wpd.appData.getFileManager().addAxesToCurrentFile([axes]);
        if (wpd.appData.isMultipage()) {
            wpd.appData.getPageManager().addAxesToCurrentPage([axes]);
        }
        wpd.events.dispatch("wpd.axes.add", {
            axes: axes
        });
    }

    // Add a dataset to the project, on the current image (and page), read
    // against `axes` when given.
    function addDataset(dataset, axes) {
        const plotData = wpd.appData.getPlotData();
        plotData.addDataset(dataset);
        if (axes != null) {
            plotData.setAxesForDataset(dataset, axes);
        }
        wpd.appData.getFileManager().addDatasetsToCurrentFile([dataset]);
        if (wpd.appData.isMultipage()) {
            wpd.appData.getPageManager().addDatasetsToCurrentPage([dataset]);
        }
        wpd.events.dispatch("wpd.dataset.add", {
            dataset: dataset
        });
    }

    // Add a measurement to the project, on the current image (and page);
    // `axes`: the axes for its units (distances and areas).
    function addMeasurement(measurement, axes) {
        const plotData = wpd.appData.getPlotData();
        plotData.addMeasurement(measurement, true);
        if (axes != null) {
            plotData.setAxesForMeasurement(measurement, axes);
        }
        wpd.appData.getFileManager().addMeasurementsToCurrentFile([measurement]);
        if (wpd.appData.isMultipage()) {
            wpd.appData.getPageManager().addMeasurementsToCurrentPage([measurement]);
        }
    }

    // Remove axes (of the current image) from the project; datasets read
    // against them keep no axes.
    function removeAxes(axes) {
        wpd.appData.getPlotData().deleteAxes(axes);
        wpd.appData.getFileManager().deleteAxesFromCurrentFile([axes]);
        if (wpd.appData.isMultipage()) {
            wpd.appData.getPageManager().deleteAxesFromCurrentPage([axes]);
        }
        wpd.events.dispatch("wpd.axes.delete", {
            axes: axes
        });
    }

    // Remove datasets (of the current image) from the project.
    function removeDatasets(datasets) {
        const plotData = wpd.appData.getPlotData();
        datasets.forEach(ds => plotData.deleteDataset(ds));
        wpd.appData.getFileManager().deleteDatasetsFromCurrentFile(datasets);
        if (wpd.appData.isMultipage()) {
            wpd.appData.getPageManager().deleteDatasetsFromCurrentPage(datasets);
        }
        datasets.forEach(ds => wpd.events.dispatch("wpd.dataset.delete", {
            dataset: ds
        }));
    }

    function plotLoaded(imageData) {
        getPlotData().setTopColors(wpd.colorAnalyzer.getTopColors(imageData));
        getUndoManager().updateUI();
    }

    return {
        onProjectChange: onProjectChange,
        projectChanged: projectChanged,
        isAligned: isAligned,
        isMultipage: isMultipage,
        getPlotData: getPlotData,
        clearUndoHistory: clearUndoHistory,
        getUndoManager: getUndoManager,
        getPageManager: getPageManager,
        getFileManager: getFileManager,
        getMultipageUndoManager: getMultipageUndoManager,
        setPageManager: setPageManager,
        setUndoManager: setUndoManager,
        reset: reset,
        plotLoaded: plotLoaded,
        getCurrentAxes: getCurrentAxes,
        getCurrentDatasets: getCurrentDatasets,
        getCurrentMeasurements: getCurrentMeasurements,
        addAxes: addAxes,
        addDataset: addDataset,
        addMeasurement: addMeasurement,
        removeAxes: removeAxes,
        removeDatasets: removeDatasets
    };
})();
