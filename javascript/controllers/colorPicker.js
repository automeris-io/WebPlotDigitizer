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

wpd.colorSelectionWidget = (function() {
    let color = null;
    let parentElementId = null;
    let triggerElementId = null;
    let setColorDelegate = null;
    let setDistanceDelegate = null;
    let isOpen = false;
    let $colorPickerWidget = null;

    function isPickerOpen(parentId) {
        return isOpen && (parentElementId === parentId);
    }

    function setParams(params) {
        color = params.color;
        parentElementId = params.parentElementId;
        triggerElementId = params.triggerElementId;
        setColorDelegate = params.setColorDelegate;
        // optional: pickers whose color comes with a distance (extraction)
        setDistanceDelegate = params.setDistanceDelegate || null;
    }

    function apply() {
        document.getElementById('color-picker-red').value = color[0];
        document.getElementById('color-picker-green').value = color[1];
        document.getElementById('color-picker-blue').value = color[2];

        let $triggerBtn = document.getElementById(triggerElementId);
        $triggerBtn.style.backgroundColor =
            'rgb(' + color[0] + ',' + color[1] + ',' + color[2] + ')';
        if (color[0] + color[1] + color[2] < 3 * 120) {
            $triggerBtn.style.color = 'rgb(255,255,255)';
        } else {
            $triggerBtn.style.color = 'rgb(0,0,0)';
        }
        markSelectedChip();
    }

    function palette() {
        return wpd.appData.getPlotData().getTopColors() || [];
    }

    // outline the chip of the current color
    function markSelectedChip() {
        const $container = document.getElementById('color-picker-dominant-colors');
        if ($container == null || color == null) {
            return;
        }
        const colors = palette();
        $container.querySelectorAll('.color-option-box').forEach(($chip) => {
            const c = colors[parseInt($chip.dataset.index, 10)];
            const on = c != null && c.r === color[0] && c.g === color[1] && c.b === color[2];
            $chip.classList.toggle('selected', on);
        });
    }

    // set the color (and, where the picker has one, the color distance)
    function choose(col, distance) {
        color = col;
        setColorDelegate(col);
        if (setDistanceDelegate != null && distance != null) {
            setDistanceDelegate(distance);
        }
        apply();
    }

    function closePicker() {
        if (isOpen) {
            wpd.graphicsWidget.removeTool();
            isOpen = false;
        }
    }

    function startPicker() {
        if (isOpen) {
            return;
        }
        const $parent = document.getElementById(parentElementId);
        if ($colorPickerWidget == null) {
            $colorPickerWidget = document.getElementById('color-picker-widget');
        }
        $parent.appendChild($colorPickerWidget);
        $colorPickerWidget.style.display = "block";
        document.getElementById('color-picker-red').value = color[0];
        document.getElementById('color-picker-green').value = color[1];
        document.getElementById('color-picker-blue').value = color[2];
        renderColorOptions();
        pickColor();
        isOpen = true;
    }

    // the image's palette as chips: background first, then the series
    // colors, then gray/black; a click sets the color and its distance
    function renderColorOptions() {
        const $container = document.getElementById('color-picker-dominant-colors');
        const colors = palette().slice(0, 10);
        $container.innerHTML = '';
        colors.forEach((c, k) => {
            const $chip = document.createElement('div');
            $chip.className = 'color-option-box color-option-' + (c.kind || 'chromatic');
            $chip.dataset.index = k;
            $chip.style.backgroundColor = 'rgb(' + c.r + ',' + c.g + ',' + c.b + ')';
            let title = 'RGB ' + c.r + ', ' + c.g + ', ' + c.b + ' · ' + c.percentage.toFixed(2) + '%';
            if (c.aaPercentage > 0.005) {
                title += ' (+' + c.aaPercentage.toFixed(2) + '% ' + wpd.gettext('color-edges') + ')';
            }
            if (setDistanceDelegate != null && c.distance != null) {
                title += ' · ' + wpd.gettext('color-distance') + ' ' + c.distance;
            }
            $chip.title = title;
            $chip.addEventListener('click', () => selectTopColor(k));
            $container.appendChild($chip);
        });
        markSelectedChip();
    }

    function pickColor() {
        let tool = new wpd.ColorPickerTool();
        tool.onComplete = function(col) {
            // snap to the palette color it belongs to, with that color's
            // distance; a color not in the palette gets distance 60
            const snap = wpd.colorAnalyzer.snapToPalette(col, palette());
            if (snap != null) {
                choose([snap.r, snap.g, snap.b], snap.distance);
            } else {
                choose(col, 60);
            }
        };
        tool.onRemove = () => {
            const $parent = document.getElementById(parentElementId);
            $colorPickerWidget.style.display = 'none';
            isOpen = false;
        };
        wpd.graphicsWidget.setTool(tool);
    }

    function setColor() {
        let guiColor = [];
        guiColor[0] = parseInt(document.getElementById('color-picker-red').value, 10);
        guiColor[1] = parseInt(document.getElementById('color-picker-green').value, 10);
        guiColor[2] = parseInt(document.getElementById('color-picker-blue').value, 10);
        color = guiColor;
        setColorDelegate(guiColor);
        apply();
    }

    function selectTopColor(colorIndex) {
        const c = palette()[colorIndex];
        if (c != null) {
            choose([c.r, c.g, c.b], c.distance);
        }
    }

    function paintFilteredColor(binaryData, maskPixels) {
        let ctx = wpd.graphicsWidget.getAllContexts();
        const imageSize = wpd.graphicsWidget.getImageSize();
        let dataLayer = ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);

        if (maskPixels == null || maskPixels.size === 0) {
            return;
        }

        for (let imgIndex of maskPixels) {

            if (binaryData.has(imgIndex)) {
                dataLayer.data[imgIndex * 4] = 255;
                dataLayer.data[imgIndex * 4 + 1] = 255;
                dataLayer.data[imgIndex * 4 + 2] = 0;
                dataLayer.data[imgIndex * 4 + 3] = 255;
            } else {
                dataLayer.data[imgIndex * 4] = 0;
                dataLayer.data[imgIndex * 4 + 1] = 0;
                dataLayer.data[imgIndex * 4 + 2] = 0;
                dataLayer.data[imgIndex * 4 + 3] = 120;
            }
        }

        ctx.oriDataCtx.putImageData(dataLayer, 0, 0);
        wpd.graphicsWidget.copyImageDataLayerToScreen();
    }

    return {
        setParams: setParams,
        startPicker: startPicker,
        closePicker: closePicker,
        isOpen: isPickerOpen,
        pickColor: pickColor,
        setColor: setColor,
        selectTopColor: selectTopColor,
        paintFilteredColor: paintFilteredColor
    };
})();

wpd.colorPicker = (function() {
    function getAutoDetectionData() {
        let ds = wpd.tree.getActiveDataset();
        return wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
    }

    function getFGPickerParams() {
        let ad = getAutoDetectionData();
        return {
            color: ad.fgColor,
            triggerElementId: 'color-button',
            parentElementId: 'dataset-color-picker-container',
            setColorDelegate: function(col) {
                ad.fgColor = col;
                // what the color draws, once its distance is set too
                setTimeout(() => wpd.extractionAdvice.updateSuggestion(), 0);
            },
            setDistanceDelegate: setDistance
        };
    }

    function getBGPickerParams() {
        let ad = getAutoDetectionData();
        return {
            color: ad.bgColor,
            triggerElementId: 'color-button',
            parentElementId: 'dataset-color-picker-container',
            setColorDelegate: function(col) {
                ad.bgColor = col;
            },
            setDistanceDelegate: setDistance
        };
    }

    function init() {
        let $colorBtn = document.getElementById('color-button');
        let $colorDistance = document.getElementById('color-distance-value');
        let autoDetector = getAutoDetectionData();
        let $modeSelector = document.getElementById('color-detection-mode-select');
        let color = null;

        if (autoDetector.colorDetectionMode === 'fg') {
            color = autoDetector.fgColor;
        } else {
            color = autoDetector.bgColor;
        }
        let colorDist = autoDetector.colorDistance;

        $colorBtn.style.backgroundColor = 'rgb(' + color[0] + ',' + color[1] + ',' + color[2] + ')';
        $colorBtn.style.color = (color[0] + color[1] + color[2] < 3 * 120) ? "rgb(255,255,255)" : "rgb(0,0,0)";

        $colorDistance.value = colorDist;
        $modeSelector.value = autoDetector.colorDetectionMode;
        document.getElementById('ignore-grid').checked = autoDetector.ignoreGrid === true;
    }

    // Ignore grid lines: extraction reads the image with the grid removed
    function changeIgnoreGrid() {
        getAutoDetectionData().ignoreGrid = document.getElementById('ignore-grid').checked;
        wpd.extractionAdvice.updateSuggestion();
    }

    function setDistance(distance) {
        getAutoDetectionData().colorDistance = distance;
        const $colorDistance = document.getElementById('color-distance-value');
        if ($colorDistance) {
            $colorDistance.value = distance;
        }
    }

    function changeColorDistance() {
        let colorDist = parseFloat(document.getElementById('color-distance-value').value);
        getAutoDetectionData().colorDistance = colorDist;
    }

    function testColorDetection() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();

        let ctx = wpd.graphicsWidget.getAllContexts();
        let autoDetector = getAutoDetectionData();
        let imageSize = wpd.graphicsWidget.getImageSize();

        let imageData = autoDetector.imageFor(wpd.graphicsWidget.getImageData());
        autoDetector.generateBinaryData(imageData);
        wpd.graphicsWidget.setRepainter(new wpd.ColorFilterRepainter());
    }

    function startPicker() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();
        if (getAutoDetectionData().colorDetectionMode === 'fg') {
            wpd.colorSelectionWidget.setParams(getFGPickerParams());
        } else {
            wpd.colorSelectionWidget.setParams(getBGPickerParams());
        }
        wpd.colorSelectionWidget.startPicker();
    }

    function changeDetectionMode() {
        let $modeSelector = document.getElementById('color-detection-mode-select');
        getAutoDetectionData().colorDetectionMode = $modeSelector.value;
        init();
        startPicker();
    }

    return {
        startPicker: startPicker,
        changeDetectionMode: changeDetectionMode,
        changeColorDistance: changeColorDistance,
        changeIgnoreGrid: changeIgnoreGrid,
        init: init,
        testColorDetection: testColorDetection
    };
})();
