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
wpd.zoomView = (function() {
    let zCanvas = null;
    let zCrossHair = null;
    let zctx = null;
    let zchCtx = null;
    let tempCanvas = null;
    let tctx = null;
    let zWindowWidth = 250;
    let zWindowHeight = 250;
    let $mPosn = null;
    let pix = [];
    let zoomRatio = 5;
    let crosshairColorText = 'black';
    let showTicks = true;
    let dpRatio = 1.0;

    pix[0] = [];

    function init() {
        dpRatio = window.devicePixelRatio;
        zCanvas = document.getElementById('zoomCanvas');
        zCrossHair = document.getElementById('zoomCrossHair');
        if (dpRatio != 1) {
            zCanvas.width = zWindowWidth * dpRatio;
            zCanvas.height = zWindowHeight * dpRatio;
            zCanvas.style.width = zWindowWidth + 'px';
            zCanvas.style.height = zWindowHeight + 'px';

            zCrossHair.width = zWindowWidth * dpRatio;
            zCrossHair.height = zWindowHeight * dpRatio;
            zCrossHair.style.width = zWindowWidth + 'px';
            zCrossHair.style.height = zWindowHeight + 'px';

            zWindowWidth = zWindowWidth * dpRatio;
            zWindowHeight = zWindowHeight * dpRatio;
        }
        tempCanvas = document.createElement('canvas');
        $mPosn = document.getElementById('mousePosition');
        zctx = zCanvas.getContext('2d');
        zchCtx = zCrossHair.getContext("2d");
        tctx = tempCanvas.getContext('2d');
        zoomRatio = 5;
        drawCrosshair();
    }

    function drawCrosshair() {
        if (zCrossHair == null) {
            return;
        }
        zCrossHair.width = zCrossHair.width;
        if (crosshairColorText === 'black') {
            zchCtx.strokeStyle = "rgba(0,0,0,1)";
        } else if (crosshairColorText === 'red') {
            zchCtx.strokeStyle = "rgba(255,0,0,1)";
        } else if (crosshairColorText === 'yellow') {
            zchCtx.strokeStyle = "rgba(255,255,0,1)";
        } else {
            zchCtx.strokeStyle = "rgba(0,0,0,1)";
        }

        zchCtx.beginPath();
        zchCtx.lineWidth = dpRatio;
        zchCtx.moveTo(zWindowWidth / 2, 0);
        zchCtx.lineTo(zWindowWidth / 2, zWindowHeight);
        zchCtx.moveTo(0, zWindowHeight / 2);
        zchCtx.lineTo(zWindowWidth, zWindowHeight / 2);
        if (showTicks) {
            drawTicks();
        }
        zchCtx.stroke();
    }

    // Tick marks along the crosshair, one per image pixel (or every 2, 5,
    // 10... pixels when magnification is low), with a longer tick every 5,
    // to help find the center of a marker (#296).
    function drawTicks() {
        const pixelSpacing = parseFloat(zoomRatio) * dpRatio; // canvas px per image px
        if (!(pixelSpacing > 0)) {
            return;
        }
        const minSpacing = 6 * dpRatio;
        let step = 1;
        for (const s of [1, 2, 5, 10, 20, 50, 100]) {
            step = s;
            if (s * pixelSpacing >= minSpacing) {
                break;
            }
        }
        const spacing = step * pixelSpacing;
        const cx = zWindowWidth / 2;
        const cy = zWindowHeight / 2;
        const count = Math.floor(Math.max(cx, cy) / spacing);
        for (let i = 1; i <= count; i++) {
            const len = (i % 5 === 0 ? 6 : 3) * dpRatio;
            for (const sign of [-1, 1]) {
                const d = sign * i * spacing;
                // ticks on the horizontal line
                zchCtx.moveTo(cx + d, cy - len);
                zchCtx.lineTo(cx + d, cy + len);
                // ticks on the vertical line
                zchCtx.moveTo(cx - len, cy + d);
                zchCtx.lineTo(cx + len, cy + d);
            }
        }
    }

    function setZoomRatio(zratio) {
        zoomRatio = zratio;
        drawCrosshair();
    }

    function getZoomRatio() {
        return zoomRatio;
    }

    function getSize() {
        return {
            width: zWindowWidth,
            height: zWindowHeight
        };
    }

    function setZoomImage(imgData, x0, y0, zwidth, zheight, matrix) {
        tempCanvas.width = zwidth / zoomRatio;
        tempCanvas.height = zheight / zoomRatio;
        tctx.putImageData(imgData, 0, 0);
        zCanvas.width = zCanvas.width;
        // rotate zoom canvas after reset (setting width resets)
        zctx.setTransform(matrix);
        zctx.drawImage(tempCanvas, x0, y0, zwidth, zheight);
    }

    function setCoords(imageX, imageY) {
        const axes = wpd.tree.getActiveAxes();
        if (axes != null) {
            $mPosn.innerHTML = axes.pixelToLiveString(imageX, imageY);
        } else {
            $mPosn.innerHTML = imageX.toFixed(2) + ', ' + imageY.toFixed(2);
        }
    }

    function showSettingsWindow() {
        document.getElementById('zoom-magnification-value').value = zoomRatio;
        document.getElementById('zoom-crosshair-color-value').value = crosshairColorText;
        document.getElementById('zoom-crosshair-ticks-value').checked = showTicks;
        document.getElementById('snap-clicks-value').checked = wpd.clickSnap.isOn();
        wpd.popup.show('zoom-settings-popup');
    }

    function applySettings() {
        zoomRatio = document.getElementById('zoom-magnification-value').value;
        crosshairColorText = document.getElementById('zoom-crosshair-color-value').value;
        showTicks = document.getElementById('zoom-crosshair-ticks-value').checked;
        wpd.clickSnap.setOn(document.getElementById('snap-clicks-value').checked);
        drawCrosshair();
        wpd.popup.close('zoom-settings-popup');
    }

    return {
        initZoom: init,
        setZoomImage: setZoomImage,
        setCoords: setCoords,
        setZoomRatio: setZoomRatio,
        getZoomRatio: getZoomRatio,
        getSize: getSize,
        showSettingsWindow: showSettingsWindow,
        applySettings: applySettings
    };
})();
