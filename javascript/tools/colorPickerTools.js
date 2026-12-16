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

wpd.ColorPickerTool = class {
    constructor() {
        this._ctx = wpd.graphicsWidget.getAllContexts();
    }

    onMouseClick(ev, pos, imagePos) {
        // read the image used for extraction (not a display-only adjustment)
        const imageData = wpd.graphicsWidget.getImageData();
        const px = Math.floor(imagePos.x),
            py = Math.floor(imagePos.y);
        if (px < 0 || py < 0 || px >= imageData.width || py >= imageData.height) {
            return;
        }
        const idx = (py * imageData.width + px) * 4;
        let ir = imageData.data[idx];
        let ig = imageData.data[idx + 1];
        let ib = imageData.data[idx + 2];
        const ia = imageData.data[idx + 3];
        if (ia === 0) { // for transparent color, assume white RGB
            ir = 255;
            ig = 255;
            ib = 255;
        }
        this.onComplete([ir, ig, ib]);
    }

    onComplete(col) {}
};

wpd.ColorFilterRepainter = class {
    constructor() {
        this.painterName = 'colorFilterRepainter';
    }

    onRedraw() {
        const ds = wpd.tree.getActiveDataset();
        const autoDetector = wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
        wpd.colorSelectionWidget.paintFilteredColor(autoDetector.binaryData, autoDetector.mask);
    }

    onAttach() {
        wpd.graphicsWidget.resetData();
    }
};
