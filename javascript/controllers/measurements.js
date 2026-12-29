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

// The measurements of one kind on the current image/page: each kind keeps
// one measurement object (created with its first item) holding all its
// items. Distances and areas can use Map or Image axes for their units.
wpd.measurementModes = (function() {
    function current(cls) {
        return wpd.appData.getCurrentMeasurements(cls)[0];
    }

    function create(Cls, withAxes) {
        if (current(Cls) != null) {
            return;
        }
        wpd.appData.addMeasurement(new Cls(), withAxes ? wpd.measurementModes.defaultAxes() : null);
    }

    function mode(name, cls, connectivity, withAxes, icon) {
        const m = {
            name: name,
            connectivity: connectivity,
            icon: icon,
            cls: cls,
            init: () => create(cls, withAxes),
            getData: () => current(cls)
        };
        if (withAxes) {
            m.getAxes = () => {
                const ms = current(cls);
                return ms == null ? null : wpd.appData.getPlotData().getAxesForMeasurement(ms);
            };
            m.changeAxes = (axIdx) => {
                const ms = current(cls);
                if (ms == null) {
                    return;
                }
                const plotData = wpd.appData.getPlotData();
                plotData.setAxesForMeasurement(ms, axIdx == -1 ? null : plotData.getAxesColl()[axIdx]);
                wpd.tree.refreshPreservingSelection(true);
            };
        }
        return m;
    }

    return {
        distance: mode('distance', wpd.DistanceMeasurement, 2, true, 'bi-rulers'),
        angle: mode('angle', wpd.AngleMeasurement, 3, false, 'bi-triangle'),
        area: mode('area', wpd.AreaMeasurement, -1, true, 'bi-pentagon')
    };
})();

wpd.measurementModes.all = () => [wpd.measurementModes.distance, wpd.measurementModes.angle,
    wpd.measurementModes.area
];

// New distance and area measurements use the most recent Map axes on the
// current image/page (or Image axes if there's no Map axes), so results come
// out in calibrated units rather than pixels without the user having to pick
// the axes from the dropdown first.
wpd.measurementModes.assignDefaultAxes = function(measurement) {
    const plotData = wpd.appData.getPlotData();
    const axes = wpd.measurementModes.defaultAxes();
    if (axes != null) {
        plotData.setAxesForMeasurement(measurement, axes);
    }
};

wpd.measurementModes.scaleAxesChoices = function() {
    return wpd.appData.getCurrentAxes().filter(a => a instanceof wpd.MapAxes || a instanceof wpd.ImageAxes);
};

wpd.measurementModes.defaultAxes = function() {
    const axesColl = wpd.measurementModes.scaleAxesChoices();
    const pickLast = (cls) => {
        for (let i = axesColl.length - 1; i > -1; i--) {
            if (axesColl[i] instanceof cls) {
                return axesColl[i];
            }
        }
        return null;
    };
    return pickLast(wpd.MapAxes) || pickLast(wpd.ImageAxes);
};

// The Measurements sidebar: a tool per kind (each stays on to add many),
// select/move, delete, the axes for units, and the results.
wpd.measurement = (function() {
    let _tool = 'distance';
    let _lastAdd = 'distance';
    // about the project's objects (dropped with the project)
    const fresh = () => ({
        activeMode: null, // the kind of the selected tree item (its Clear All, axes)
        scaleAxes: undefined, // chosen in the sidebar before a distance/area exists (null: pixels)
        axesBeforeScale: null // axes names when Set Scale was clicked
    });
    let state = fresh();

    function resetState() {
        state = fresh();
    }

    const M = () => wpd.measurementModes;

    function $(id) {
        return document.getElementById(id);
    }

    function makeTool(name) {
        if (name === 'select') {
            return new wpd.AdjustMeasurementTool();
        }
        if (name === 'delete') {
            return new wpd.DeleteMeasurementTool();
        }
        return new wpd.AddMeasurementTool(M()[name]);
    }

    // Open the sidebar; `mode`: the kind whose tree item was chosen.
    function start(mode) {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.resetData();
        state.activeMode = mode || null;
        assignNewScale();
        wpd.sidebar.show('measure-sidebar');
        let tool = _tool;
        if (mode != null) {
            const ms = mode.getData();
            tool = ms != null && ms.connectionCount() > 0 ? 'select' : mode.name;
        }
        wpd.graphicsWidget.setRepainter(new wpd.MeasurementRepainter());
        setTool(tool);
    }

    function setTool(name) {
        _tool = name;
        if (M()[name] != null) {
            _lastAdd = name;
        }
        wpd.graphicsWidget.setTool(makeTool(name));
        for (const t of ['select', 'distance', 'angle', 'area', 'delete']) {
            const $b = $('measure-tool-' + t);
            if ($b) {
                $b.classList.toggle('pressed-button', t === name);
            }
        }
        const $hint = $('measure-hint');
        if ($hint) {
            $hint.textContent = wpd.gettext('measure-hint-' + name);
        }
        refresh();
    }

    function getTool() {
        return _tool;
    }

    // A: the last kind added, D: delete, S: select
    function onToolKey(ev) {
        if (wpd.keyCodes.isAlphabet(ev.keyCode, 'a')) {
            setTool(_lastAdd);
        } else if (wpd.keyCodes.isAlphabet(ev.keyCode, 'd')) {
            setTool('delete');
        } else if (wpd.keyCodes.isAlphabet(ev.keyCode, 's')) {
            setTool('select');
        } else {
            return false;
        }
        return true;
    }

    // An item was added: create the kind's measurement first if needed.
    function addConnection(mode, plist) {
        let ms = mode.getData();
        const created = ms == null;
        if (created) {
            mode.init();
            ms = mode.getData();
            if (mode.changeAxes && state.scaleAxes !== undefined) {
                wpd.appData.getPlotData().setAxesForMeasurement(ms, state.scaleAxes);
            } else if (mode.changeAxes) {
                // the same units as the other kind
                const other = mode === M().distance ? M().area : M().distance;
                const ms2 = other.getData();
                if (ms2 != null) {
                    wpd.appData.getPlotData().setAxesForMeasurement(ms,
                        wpd.appData.getPlotData().getAxesForMeasurement(ms2));
                }
            }
        }
        ms.addConnection(plist);
        changed(created);
        return ms;
    }

    // Measurements changed: redraw, update the sidebar (and the tree when a
    // kind appeared).
    function changed(treeChanged) {
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.forceHandlerRepaint();
        if (treeChanged) {
            wpd.tree.refreshPreservingSelection();
        }
        refresh();
    }

    // The items of every kind on the current image: [{mode, ms, index}]
    function items() {
        const out = [];
        for (const mode of M().all()) {
            const ms = mode.getData();
            if (ms == null) {
                continue;
            }
            for (let i = 0; i < ms.connectionCount(); i++) {
                out.push({
                    mode: mode,
                    ms: ms,
                    index: i
                });
            }
        }
        return out;
    }

    function unitAxes(mode) {
        if (mode.getAxes == null || !wpd.appData.isAligned()) {
            return null;
        }
        const axes = mode.getAxes();
        return axes instanceof wpd.MapAxes ? axes : null;
    }

    // name and value of an item, as on the image and in the data table
    function describe(mode, ms, i) {
        const axes = unitAxes(mode);
        const f = (v) => Number.isFinite(v) ? v.toFixed(2) : '--';
        if (mode === M().distance) {
            const d = axes && axes.isProjected() ?
                axes.measureDistance(ms.getConnectionAt(i)) :
                (axes ? axes.pixelToDataDistance(ms.getDistance(i)) : ms.getDistance(i));
            return {
                name: 'Dist' + i,
                value: axes ? f(d) + ' ' + axes.getUnits() : f(d) + ' px'
            };
        }
        if (mode === M().angle) {
            return {
                name: 'Theta' + i,
                value: f(ms.getAngle(i)) + '°'
            };
        }
        if (axes && axes.isProjected()) {
            const conn = ms.getConnectionAt(i);
            const a = axes.measureArea(conn),
                p = axes.measurePerimeter(conn);
            return {
                name: 'Poly' + i,
                value: f(a) + ' ' + axes.getUnits() + '², ' + f(p) + ' ' + axes.getUnits()
            };
        }
        const a = ms.getArea(i),
            p = ms.getPerimeter(i);
        return {
            name: 'Poly' + i,
            value: axes ? f(axes.pixelToDataArea(a)) + ' ' + axes.getUnits() + '², ' +
                f(axes.pixelToDataDistance(p)) + ' ' + axes.getUnits() : f(a) + ' px², ' + f(p) + ' px'
        };
    }

    function refresh() {
        if ($('measure-sidebar') == null) {
            return;
        }
        renderScale();
        renderList();
    }

    // ---------------------------------------------------------------- scale

    function scaleAxesNow() {
        for (const mode of [M().distance, M().area]) {
            if (mode.getData() != null) {
                return mode.getAxes() || null;
            }
        }
        return state.scaleAxes !== undefined ? state.scaleAxes : M().defaultAxes();
    }

    function renderScale() {
        const $sel = $('measure-axes-select');
        if ($sel == null) {
            return;
        }
        let choices;
        try {
            choices = M().scaleAxesChoices();
        } catch (e) {
            choices = [];
        }
        const all = wpd.appData.getPlotData().getAxesColl();
        const now = scaleAxesNow();
        $sel.innerHTML = '';
        const none = document.createElement('option');
        none.value = '-1';
        none.textContent = wpd.gettext('measure-pixels');
        $sel.appendChild(none);
        const hints = wpd.utils.axesDisambiguationHints(choices);
        choices.forEach((a, i) => {
            const o = document.createElement('option');
            o.value = String(all.indexOf(a));
            o.textContent = hints[i] != null ? `${a.name} (${hints[i]})` : a.name;
            $sel.appendChild(o);
        });
        $sel.value = now != null && choices.indexOf(now) >= 0 ? String(all.indexOf(now)) : '-1';
    }

    // the sidebar's axes: distances and areas of the current image
    function setScaleAxes(axIdx) {
        axIdx = parseInt(axIdx, 10);
        const plotData = wpd.appData.getPlotData();
        const axes = axIdx >= 0 ? plotData.getAxesColl()[axIdx] : null;
        state.scaleAxes = axes;
        for (const mode of [M().distance, M().area]) {
            const ms = mode.getData();
            if (ms != null) {
                plotData.setAxesForMeasurement(ms, axes);
            }
        }
        changed(false);
        wpd.tree.refreshPreservingSelection();
    }

    // Set Scale: calibrate map axes; back here, the new axes give the units
    function setScale() {
        state.axesBeforeScale = wpd.appData.getPlotData().getAxesColl().slice();
        wpd.alignAxes.start('map');
        wpd.alignAxes.returnAfter(wpd.tree.paths.measurements());
    }

    function assignNewScale() {
        if (state.axesBeforeScale == null) {
            return;
        }
        const before = state.axesBeforeScale;
        state.axesBeforeScale = null;
        const added = M().scaleAxesChoices().filter(a => a instanceof wpd.MapAxes && before.indexOf(a) < 0);
        if (added.length) {
            const axes = added[added.length - 1];
            state.scaleAxes = axes;
            for (const mode of [M().distance, M().area]) {
                const ms = mode.getData();
                if (ms != null) {
                    wpd.appData.getPlotData().setAxesForMeasurement(ms, axes);
                }
            }
        }
    }

    // ---------------------------------------------------------------- list

    function renderList() {
        const $list = $('measure-list');
        if ($list == null) {
            return;
        }
        $list.innerHTML = '';
        let any = false;
        for (const mode of M().all()) {
            const ms = mode.getData();
            if (ms == null || ms.connectionCount() === 0) {
                continue;
            }
            any = true;
            const $head = document.createElement('div');
            $head.className = 'measure-group';
            const $title = document.createElement('span');
            $title.innerHTML = '<i class="bi ' + mode.icon + '"></i> ';
            $title.appendChild(document.createTextNode(wpd.gettext('measure-kind-' + mode.name)));
            $head.appendChild($title);
            const $view = document.createElement('button');
            $view.type = 'button';
            $view.className = 'toolbar-button measure-view-data';
            $view.title = wpd.gettext('measure-view-data');
            $view.setAttribute('aria-label', $view.title);
            $view.innerHTML = '<i class="bi bi-table"></i>';
            $view.onclick = () => viewData(mode);
            $head.appendChild($view);
            $list.appendChild($head);
            for (let i = 0; i < ms.connectionCount(); i++) {
                const d = describe(mode, ms, i);
                const $row = document.createElement('div');
                $row.className = 'measure-row';
                $row.dataset.kind = mode.name;
                $row.dataset.index = String(i);
                const sel = ms.getSelectedConnectionAndPoint().connectionIndex === i;
                $row.classList.toggle('measure-row-selected', sel);
                const $name = document.createElement('span');
                $name.className = 'measure-name';
                $name.textContent = d.name;
                const $value = document.createElement('span');
                $value.className = 'measure-value';
                $value.textContent = d.value;
                const $del = document.createElement('button');
                $del.type = 'button';
                $del.className = 'toolbar-button measure-delete';
                $del.title = wpd.gettext('measure-delete-one');
                $del.setAttribute('aria-label', $del.title);
                $del.innerHTML = '<i class="bi bi-x-lg"></i>';
                $del.onclick = (ev) => {
                    ev.stopPropagation();
                    deleteConnection(mode, i);
                };
                $row.onclick = () => selectItem(mode, i);
                $row.appendChild($name);
                $row.appendChild($value);
                $row.appendChild($del);
                $list.appendChild($row);
            }
        }
        $('measure-list-empty').style.display = any ? 'none' : '';
    }

    function viewData(mode) {
        if (mode === M().distance) {
            wpd.dataTable.showDistanceData();
        } else if (mode === M().angle) {
            wpd.dataTable.showAngleData();
        } else {
            wpd.dataTable.showAreaData();
        }
    }

    // select an item's first point (arrow keys move it)
    function selectItem(mode, i) {
        unselectAll();
        const ms = mode.getData();
        const p = ms.getPointAt(i, 0);
        ms.selectNearestPoint(p.x, p.y);
        if (_tool !== 'select') {
            setTool('select');
        }
        changed(false);
    }

    function unselectAll() {
        for (const mode of M().all()) {
            const ms = mode.getData();
            if (ms != null) {
                ms.unselectConnectionAndPoint();
            }
        }
    }

    function deleteConnection(mode, i) {
        const ms = mode.getData();
        ms.unselectConnectionAndPoint();
        ms.deleteConnectionAt(i);
        changed(false);
    }

    // ---------------------------------------------------------------- tree item buttons

    function addItem() {
        setTool(state.activeMode ? state.activeMode.name : _lastAdd);
    }

    function deleteItem() {
        setTool('delete');
    }

    // Clear All of a kind's tree item: remove its items but keep the
    // measurement (and the axes it uses) so measuring carries on.
    function clearAll() {
        const mode = state.activeMode || M()[_lastAdd];
        const ms = mode.getData();
        if (ms != null) {
            ms.clearAll();
            ms.unselectConnectionAndPoint();
        }
        changed(false);
        setTool(mode.name);
    }

    function changeAxes(axIdx) {
        if (state.activeMode && state.activeMode.changeAxes) {
            state.activeMode.changeAxes(parseInt(axIdx, 10));
            changed(false);
        }
    }

    return {
        start: start,
        resetState: resetState,
        setTool: setTool,
        getTool: getTool,
        onToolKey: onToolKey,
        addConnection: addConnection,
        changed: changed,
        items: items,
        describe: describe,
        refresh: refresh,
        setScaleAxes: setScaleAxes,
        // the axes of distances and areas (null: pixels)
        getScaleAxes: scaleAxesNow,
        setScale: setScale,
        selectItem: selectItem,
        unselectAll: unselectAll,
        deleteConnection: deleteConnection,
        addItem: addItem,
        deleteItem: deleteItem,
        clearAll: clearAll,
        changeAxes: changeAxes
    };
})();

wpd.appData.onProjectChange(() => wpd.measurement.resetState());
