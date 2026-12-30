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

wpd.calibrateAxesDialog = (function() {
    let isInitialized = false;
    const dialogId = "calibrate-axes-options";
    const selectedClass = "selectable-item-selected";
    let $selectionItems = [];
    let $selectedItem = null;

    function _init() {
        // grab elements, attach event handlers
        if (isInitialized) {
            return;
        }
        $selectionItems = document.querySelectorAll("#calibrate-axes-options .calibrate-axes-item");
        for (const $item of $selectionItems) {
            $item.addEventListener("click", _onSelect);
        }
        isInitialized = true;
    }

    function _unselectAll() {
        for (const $item of $selectionItems) {
            $item.classList.remove(selectedClass);
            const $infoItem = _getInfoElement($item.id);
            $infoItem.style.display = "none";
        }
        $selectedItem = null;
    }

    function _getChartType(itemId) {
        return itemId.replace("calibrate-axes-option-", "");
    }

    function _getInfoElement(selectionId) {
        const chartType = _getChartType(selectionId);
        const infoId = "calibrate-axes-info-" + chartType;
        return document.getElementById(infoId);
    }

    function _onSelect(ev) {
        _unselectAll();
        const $item = ev.target;
        $item.classList.add(selectedClass);
        const $infoItem = _getInfoElement($item.id);
        $infoItem.style.display = "inline";
        $selectedItem = $item;
        _showPanels();
    }

    // multi-panel figures: the panels of the image (found when the dialog
    // opens) and "One axes per panel" for the axes types with a frame
    let panels = [];
    const PANEL_TYPES = ['xy', 'bar'];

    // after the popup is shown (a large image takes a moment); the same
    // image is not searched again
    let panelsOf = null;

    function _findPanels() {
        document.getElementById('calibrate-axes-panels').checked = false;
        let imageData = null;
        try {
            imageData = wpd.graphicsWidget.getImageData();
        } catch (e) {
            imageData = null;
        }
        if (imageData == null) {
            panels = [];
            return;
        }
        const key = imageData.width + 'x' + imageData.height + ':' + sample(imageData);
        if (key === panelsOf) {
            return;
        }
        panels = [];
        setTimeout(() => {
            try {
                panels = wpd.plotFrame.panels(imageData);
            } catch (e) {
                panels = [];
            }
            panelsOf = key;
            const $text = document.getElementById('calibrate-axes-panels-text');
            $text.textContent = wpd.gettext('panels-found').replace('{n}', panels.length);
            _showPanels();
        }, 0);
    }

    // a cheap fingerprint of the image: a few hundred pixels
    function sample(imageData) {
        const d = imageData.data;
        let h = 0;
        const step = Math.max(4, Math.floor(d.length / 997 / 4) * 4);
        for (let i = 0; i < d.length; i += step) {
            h = (h * 31 + d[i] + 7 * d[i + 1] + 13 * d[i + 2]) % 1000000007;
        }
        return h;
    }

    function _showPanels() {
        const $row = document.getElementById('calibrate-axes-panels-row');
        const type = $selectedItem ? _getChartType($selectedItem.id) : null;
        $row.hidden = !(panels.length >= 2 && PANEL_TYPES.indexOf(type) >= 0);
    }

    function open() {
        _init();
        // select default item
        if ($selectedItem == null) {
            const $item = $selectionItems[0];
            const $infoItem = _getInfoElement($item.id);
            $item.classList.add(selectedClass);
            $infoItem.style.display = "inline";
            $selectedItem = $item;
        }
        _findPanels();
        _showPanels();
        wpd.aiService.syncUI();
        wpd.popup.show(dialogId);
    }

    function cancel() {
        wpd.popup.close(dialogId);
    }

    function calibrate() {
        // do something
        wpd.popup.close(dialogId);
        const chartType = _getChartType($selectedItem.id);
        const perPanel = !document.getElementById('calibrate-axes-panels-row').hidden &&
            document.getElementById('calibrate-axes-panels').checked;
        if (perPanel) {
            wpd.alignAxes.startPanels(chartType, panels);
        } else {
            wpd.alignAxes.start(chartType);
        }
    }

    return {
        open: open,
        cancel: cancel,
        calibrate: calibrate
    };
})();
