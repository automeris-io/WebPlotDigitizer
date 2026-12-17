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

wpd.TreeWidget = class {
    constructor($elem) {
        this.$mainElem = $elem;
        this.treeData = null;
        this.itemColors = {};
        this.$mainElem.addEventListener("click", e => this._onclick(e));
        this.$mainElem.addEventListener("keydown", e => this._onkeydown(e));
        this.$mainElem.addEventListener("dblclick", e => this._ondblclick(e));
        this.idmap = [];
        this.itemCount = 0;
        this.selectedPath = null;
    }

    _renderFolder(data, basePath, isInnerFolder) {
        if (data == null)
            return;

        let htmlStr = "";

        if (isInnerFolder) {
            htmlStr = "<ul class=\"tree-list\">";
        } else {
            htmlStr = "<ul class=\"tree-list-root\">";
        }

        for (let i = 0; i < data.length; i++) {
            let item = data[i];
            this.itemCount++;
            if (typeof(item) === "string") {
                let itemPath = basePath + "/" + item;
                htmlStr += "<li title=\"" + wpd.utils.escapeHTML(item) + "\">";
                htmlStr += "<span class=\"tree-item\" id=\"tree-item-id-" + this.itemCount + "\">";
                let itemColor = this.itemColors[itemPath];
                if (typeof(itemColor) !== 'undefined') {
                    htmlStr += "<div class=\"tree-item-icon\" style=\"background-color: " + itemColor.toRGBString() + ";\"></div>";
                }
                htmlStr += wpd.utils.escapeHTML(item) + "</span>";
                this.idmap[this.itemCount] = itemPath;
            } else if (typeof(item) === "object") {
                htmlStr += "<li>";
                let labelKey = Object.keys(item)[0];
                htmlStr += "<span class=\"tree-folder\" id=\"tree-item-id-" + this.itemCount +
                    "\">" + wpd.utils.escapeHTML(labelKey) + "</span>";
                this.idmap[this.itemCount] = basePath + "/" + labelKey;
                htmlStr += this._renderFolder(item[labelKey], basePath + "/" + labelKey, true);
            }
            htmlStr += "</li>";
        }
        htmlStr += "</ul>";
        return (htmlStr);
    }

    // Expected format:
    // treeData = ["item0", {"folder0": ["sub-item0", "sub-item1"]}, "item1"]
    // itemColors = {"path0" : wpd.Color, "path1" : wpd.Color}
    render(treeData, itemColors) {
        this.idmap = [];
        this.itemCount = 0;
        this.treeData = treeData;
        this.itemColors = itemColors;
        this.$mainElem.innerHTML = this._renderFolder(this.treeData, "", false);
        this.selectedPath = null;
    }

    _unselectAll() {
        const $folders = this.$mainElem.querySelectorAll(".tree-folder");
        const $items = this.$mainElem.querySelectorAll(".tree-item");
        $folders.forEach(function($e) {
            $e.classList.remove("tree-selected");
        });
        $items.forEach(function($e) {
            $e.classList.remove("tree-selected");
        });
        this.selectedPath = null;
    }

    selectPath(itemPath, suppressSecondaryActions) {
        const itemId = this.idmap.indexOf(itemPath);
        if (itemId >= 0) {
            this._unselectAll();
            this.selectedPath = itemPath;
            const $item = document.getElementById("tree-item-id-" + itemId);
            $item.classList.add("tree-selected");
            if (this.itemSelectionCallback != null) {
                this.itemSelectionCallback($item, itemPath, suppressSecondaryActions);
            }
        }
    }

    _onclick(e) {
        const isItem = e.target.classList.contains("tree-item");
        const isFolder = e.target.classList.contains("tree-folder");
        if (isItem || isFolder) {
            this._unselectAll();
            e.target.classList.add("tree-selected");
            if (this.itemSelectionCallback != null) {
                let itemId = parseInt(e.target.id.replace("tree-item-id-", ""), 10);
                if (!isNaN(itemId)) {
                    this.selectedPath = this.idmap[itemId];
                    this.itemSelectionCallback(e.target, this.idmap[itemId], false);
                }
            }
        }
    }

    _onkeydown(e) {
        // allow either F2 or Meta+R to trigger rename
        if (e.key === "F2" || (e.key.toLowerCase() === "r" && e.metaKey)) {
            if (this.itemRenameCallback) {
                this.itemRenameCallback(e.target, this.selectedPath, false);
                e.preventDefault();
            }
        }
    }

    _ondblclick(e) {
        if (this.itemRenameCallback) {
            this.itemRenameCallback(e.target, this.selectedPath, false);
            e.preventDefault();
            e.stopPropagation();
        }
    }

    onItemSelection(callback) {
        this.itemSelectionCallback = callback;
    }

    onItemRename(callback) {
        this.itemRenameCallback = callback;
    }

    getSelectedPath() {
        return this.selectedPath;
    }
};

wpd.tree = (function() {
    let treeWidget = null;
    let activeDataset = null;
    let activeAxes = null;

    // The tree's item paths (in the user's language): folders, and items by
    // name. Use these rather than building "/" + wpd.gettext(...) strings.
    const paths = {
        image: () => '/' + wpd.gettext('image'),
        annotations: () => '/' + wpd.gettext('annotations'),
        axes: () => '/' + wpd.gettext('axes'),
        datasets: () => '/' + wpd.gettext('datasets'),
        measurements: () => '/' + wpd.gettext('measurements'),
        axesItem: (name) => paths.axes() + '/' + name,
        dataset: (name) => paths.datasets() + '/' + name,
        // kind: 'distance', 'angle' or 'area'
        measurement: (kind) => paths.measurements() + '/' + wpd.gettext(kind)
    };

    // polyfill for IE11/Microsoft Edge
    if (window.NodeList && !NodeList.prototype.forEach) {
        NodeList.prototype.forEach = function(callback, thisArg) {
            thisArg = thisArg || window;
            for (let i = 0; i < this.length; i++) {
                callback.call(thisArg, this[i], i, this);
            }
        };
    }

    function buildTree() {
        if (treeWidget == null) {
            return;
        }
        let treeData = [];
        let itemColors = {};

        const plotData = wpd.appData.getPlotData();

        // Image item
        treeData.push(wpd.gettext('image'));

        // Axes and datasets of the current image (and page)
        let axesFolder = {};
        axesFolder[wpd.gettext("axes")] = wpd.appData.getCurrentAxes().map(ax => ax.name);
        treeData.push(axesFolder);

        let datasetsFolder = {};
        datasetsFolder[wpd.gettext("datasets")] = wpd.appData.getCurrentDatasets().map(ds => ds.name);
        treeData.push(datasetsFolder);

        // Dataset colors
        for (let ds of plotData.getDatasets()) {
            if (ds.colorRGB != null) {
                itemColors[paths.dataset(ds.name)] = ds.colorRGB;
            }
        }

        // Measurements folder
        const distMeasures = wpd.appData.getCurrentMeasurements(wpd.DistanceMeasurement);
        const angleMeasures = wpd.appData.getCurrentMeasurements(wpd.AngleMeasurement);
        const areaMeasures = wpd.appData.getCurrentMeasurements(wpd.AreaMeasurement);

        let measurementItems = [];
        if (areaMeasures.length > 0) {
            measurementItems.push(wpd.gettext("area"));
        }
        if (angleMeasures.length > 0) {
            measurementItems.push(wpd.gettext("angle"));
        }
        if (distMeasures.length > 0) {
            measurementItems.push(wpd.gettext("distance"));
        }
        let measurementFolder = {};
        measurementFolder[wpd.gettext("measurements")] = measurementItems;
        treeData.push(measurementFolder);

        // Annotations item
        treeData.push(wpd.gettext('annotations'));

        treeWidget.render(treeData, itemColors);

        showTreeItemWidget(null);

        // scale bars follow changes of their axes
        wpd.annotations.refresh();
    }

    function showTreeItemWidget(id) {
        const $treeWidgets = document.querySelectorAll(".tree-widget");
        $treeWidgets.forEach(function($e) {
            if ($e.id === id) {
                $e.style.display = "inline";
            } else {
                $e.style.display = "none";
            }
        });
    }

    // What to undo when the selection moves on (e.g. a preview of an image
    // edit, the annotation layer's tools): registered by the controllers
    // with wpd.tree.onLeave(fn), run before every new selection.
    const leaveHooks = [];

    function onLeave(fn) {
        leaveHooks.push(fn);
    }

    function resetGraphics() {
        leaveHooks.forEach(fn => fn());
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();
        wpd.sidebar.clear();
    }

    // the dataset or axes of this name: the current image's (names can
    // repeat on other images and pages)
    function byName(current, all, name) {
        return current.find(o => o.name === name) || all.find(o => o.name === name) || null;
    }

    function onDatasetSelection(path, name, suppressSecondaryActions) {
        const plotData = wpd.appData.getPlotData();
        const ds = byName(wpd.appData.getCurrentDatasets(), plotData.getDatasets(), name);
        if (ds != null) {
            if (!suppressSecondaryActions) {
                // clean up existing UI
                resetGraphics();
            }

            activeDataset = ds;

            if (!suppressSecondaryActions) {
                // set up UI for the new dataset
                wpd.acquireData.load();
            }
        }
        showTreeItemWidget('dataset-item-tree-widget');
        renderDatasetAxesSelection();
        setDatasetDisplayColor();
        // dispatch dataset select event
        wpd.events.dispatch("wpd.dataset.select", {
            dataset: activeDataset
        });
    }

    function onDatasetGroupSelection() {
        resetGraphics();

        const plotData = wpd.appData.getPlotData();
        const datasetList = wpd.appData.getCurrentDatasets();
        const axesList = datasetList.map(ds => plotData.getAxesForDataset(ds));
        wpd.graphicsWidget.setRepainter(new wpd.MultipleDatasetRepainter(axesList, datasetList));
    }

    function renderDatasetAxesSelection() {
        if (activeDataset == null)
            return;
        const plotData = wpd.appData.getPlotData();
        const axesColl = plotData.getAxesColl();
        const dsaxes = plotData.getAxesForDataset(activeDataset);
        const $selection = document.getElementById("dataset-item-axes-select");

        // the axes of the current image (and page)
        let innerHTML = "<option value='-1'>None</option>";
        for (const ax of wpd.appData.getCurrentAxes()) {
            innerHTML += "<option value='" + axesColl.indexOf(ax) + "'>" + wpd.utils.escapeHTML(ax.name) + "</option>";
        }
        $selection.innerHTML = innerHTML;

        if (dsaxes == null) {
            $selection.value = "-1";
        } else {
            $selection.value = axesColl.indexOf(dsaxes);
        }
        activeAxes = dsaxes;
    }

    function setDatasetDisplayColor() {
        if (activeDataset == null) {
            return;
        }
        let $btn = document.getElementById("dataset-display-color-picker-button");
        $btn.style.backgroundColor = activeDataset.colorRGB.toRGBString();
    }

    function renderAreaAxesSelection() {
        renderAxesSelectionForMeasurement(wpd.measurementModes.area);
    }

    function renderDistanceAxesSelection() {
        renderAxesSelectionForMeasurement(wpd.measurementModes.distance);
    }

    function renderAxesSelectionForMeasurement(mode) {
        const plotData = wpd.appData.getPlotData();
        const axesColl = plotData.getAxesColl();
        const isDist = mode == wpd.measurementModes.distance;
        const ms = mode.getData();

        // the Image and Map axes of the current image (and page)
        let innerHTML = "<option value='-1'>None</option>";
        for (const ax of wpd.measurementModes.scaleAxesChoices()) {
            innerHTML += "<option value='" + axesColl.indexOf(ax) + "'>" + wpd.utils.escapeHTML(ax.name) + "</option>";
        }

        const $selection = isDist ? document.getElementById("distance-item-axes-select") :
            document.getElementById("area-item-axes-select");
        $selection.innerHTML = innerHTML;

        const axes = plotData.getAxesForMeasurement(ms);
        if (axes == null) {
            $selection.value = "-1";
        } else {
            $selection.value = axesColl.indexOf(axes);
        }
        activeAxes = axes;
    }

    function onAxesSelection(path, name) {
        resetGraphics();
        showTreeItemWidget("axes-item-tree-widget");
        activeAxes = byName(wpd.appData.getCurrentAxes(), wpd.appData.getPlotData().getAxesColl(), name);
        // a secondary Y axis and axis breaks: XY axes only
        for (const id of ['axes-secondary-y-row', 'axes-break-row']) {
            const $row = document.getElementById(id);
            if ($row) {
                $row.hidden = !(activeAxes instanceof wpd.XYAxes);
            }
        }
        const allowEdit = !(activeAxes instanceof wpd.ImageAxes);
        if (allowEdit) {
            wpd.alignAxes.reloadCalibrationForEditing();
        }
        // dispatch axes select event
        wpd.events.dispatch("wpd.axes.select", {
            axes: activeAxes
        });
    }

    function onImageSelection() {
        resetGraphics();
        activeAxes = null;
        showTreeItemWidget('image-item-tree-widget');
        wpd.sidebar.show('image-editing-sidebar');
        wpd.imageEditing.init();
        wpd.appData.getUndoManager().updateUI();
    }

    // the measurement kinds' items, under Measurements
    function onMeasurementSelection(kind, widget, suppressSecondaryActions) {
        if (!suppressSecondaryActions) {
            wpd.measurement.start(wpd.measurementModes[kind]);
        }
        showTreeItemWidget(widget);
        if (kind === 'distance') {
            renderDistanceAxesSelection();
        } else if (kind === 'area') {
            renderAreaAxesSelection();
        } else {
            activeAxes = null;
        }
    }

    // What selecting each item does, by its path (wpd.tree.paths): `path`
    // an item's path, or `under` a folder for its items (name: the item's).
    const ROUTES = [{
        path: () => paths.image(),
        select: () => onImageSelection()
    }, {
        // image pages (PDFs) are shown by the image item
        under: () => paths.image(),
        select: () => selectPath(paths.image())
    }, {
        path: () => paths.annotations(),
        select: () => {
            resetGraphics();
            activeAxes = null;
            showTreeItemWidget(null);
            wpd.annotations.start();
        }
    }, {
        path: () => paths.datasets(),
        select: () => {
            onDatasetGroupSelection();
            showTreeItemWidget('dataset-group-tree-widget');
            activeAxes = null;
        }
    }, {
        path: () => paths.axes(),
        select: () => {
            resetGraphics();
            showTreeItemWidget('axes-group-tree-widget');
            activeAxes = null;
        }
    }, {
        path: () => paths.measurements(),
        select: (path, name, suppress) => {
            showTreeItemWidget('measurement-group-tree-widget');
            activeAxes = null;
            if (!suppress) {
                resetGraphics();
                wpd.measurement.start();
            }
        }
    }, {
        path: () => paths.measurement('distance'),
        select: (path, name, suppress) => onMeasurementSelection('distance', 'distance-item-tree-widget', suppress)
    }, {
        path: () => paths.measurement('angle'),
        select: (path, name, suppress) => onMeasurementSelection('angle', 'angle-item-tree-widget', suppress)
    }, {
        path: () => paths.measurement('area'),
        select: (path, name, suppress) => onMeasurementSelection('area', 'area-item-tree-widget', suppress)
    }, {
        under: () => paths.datasets(),
        select: onDatasetSelection,
        rename: () => wpd.dataSeriesManagement.showRenameDataset()
    }, {
        under: () => paths.axes(),
        select: onAxesSelection,
        rename: () => wpd.alignAxes.showRenameAxes()
    }];

    // the route of a path and the item's name under its folder
    function route(path) {
        for (const r of ROUTES) {
            if (r.path != null && path === r.path()) {
                return {
                    route: r,
                    name: null
                };
            }
            if (r.under != null && path.startsWith(r.under() + '/')) {
                return {
                    route: r,
                    name: path.slice(r.under().length + 1)
                };
            }
        }
        return null;
    }

    function onSelection(elem, path, suppressSecondaryActions) {
        const found = route(path);
        if (found != null) {
            found.route.select(path, found.name, suppressSecondaryActions);
        } else {
            resetGraphics();
            showTreeItemWidget(null);
            activeAxes = null;
        }
    }

    function onRename(elem, path) {
        const found = route(path);
        if (found != null && found.route.rename != null) {
            found.route.rename();
        }
    }

    function init() {
        const $treeElem = document.getElementById("tree-container");
        treeWidget = new wpd.TreeWidget($treeElem);
        treeWidget.onItemSelection(onSelection)
        treeWidget.onItemRename(onRename);
        buildTree();
    }

    function refresh() {
        buildTree();
    }

    function refreshPreservingSelection(forceRefresh) {
        if (treeWidget != null) {
            const selectedPath = treeWidget.getSelectedPath();
            refresh();
            treeWidget.selectPath(selectedPath, !forceRefresh);
        } else {
            refresh();
        }
    }

    function selectPath(path, suppressSecondaryActions) {
        treeWidget.selectPath(path, suppressSecondaryActions);
    }

    // select an item; `quiet`: only show it selected (suppress the
    // secondary actions, e.g. reopening the sidebar)
    function selectDataset(name, quiet) {
        wpd.tree.selectPath(paths.dataset(name), quiet);
    }

    function selectAxes(name, quiet) {
        wpd.tree.selectPath(paths.axesItem(name), quiet);
    }

    function getActiveDataset() {
        return activeDataset;
    }

    function getActiveAxes() {
        return activeAxes;
    }

    return {
        init: init,
        refresh: refresh,
        refreshPreservingSelection: refreshPreservingSelection,
        paths: paths,
        onLeave: onLeave,
        selectPath: selectPath,
        selectDataset: selectDataset,
        selectAxes: selectAxes,
        getActiveDataset: getActiveDataset,
        getActiveAxes: getActiveAxes
    };
})();
