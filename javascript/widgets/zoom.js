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
    const pix = [];
    let zoomRatio = 5;
    let crosshairColorText = 'black';
    let showTicks = true;
    let dpRatio = 1.0;

    pix[0] = [];

    function init() {
        dpRatio = window.devicePixelRatio;
        zCanvas = document.getElementById('zoom-canvas');
        zCrossHair = document.getElementById('zoom-cross-hair');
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
        $mPosn = document.getElementById('mouse-position');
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
        /* eslint-disable-next-line no-self-assign -- reset canvas backing store */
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
        /* eslint-disable-next-line no-self-assign -- reset canvas backing store */
        zCanvas.width = zCanvas.width;
        // rotate zoom canvas after reset (setting width resets)
        zctx.setTransform(matrix);
        // whole pixels, not smoothed: the exact ink to place points on
        zctx.imageSmoothingEnabled = false;
        zctx.drawImage(tempCanvas, x0, y0, zwidth, zheight);
    }

    function setCoords(imageX, imageY) {
        const axes = wpd.tree.getActiveAxes();
        if (axes != null) {
            $mPosn.textContent = axes.pixelToLiveString(imageX, imageY);
        } else {
            $mPosn.textContent = imageX.toFixed(2) + ', ' + imageY.toFixed(2);
        }
    }

    function showSettingsWindow() {
        document.getElementById('zoom-magnification-value').value = zoomRatio;
        document.getElementById('zoom-crosshair-color-value').value = crosshairColorText;
        document.getElementById('zoom-crosshair-ticks-value').checked = showTicks;
        wpd.popup.show('zoom-settings-popup');
    }

    function applySettings() {
        zoomRatio = document.getElementById('zoom-magnification-value').value;
        crosshairColorText = document.getElementById('zoom-crosshair-color-value').value;
        showTicks = document.getElementById('zoom-crosshair-ticks-value').checked;
        drawCrosshair();
        wpd.popup.close('zoom-settings-popup');
    }

    // the magnified view can be hidden (toolbar button) to give the sidebar
    // more room; the choice is kept between sessions
    const shownKey = 'wpd.magnifiedView';
    let shown = null;

    function isShown() {
        if (shown == null) {
            shown = true;
            try {
                shown = window.localStorage.getItem(shownKey) !== 'hidden';
            } catch (e) {}
        }
        return shown;
    }

    function setShown(value) {
        shown = !!value;
        try {
            window.localStorage.setItem(shownKey, shown ? 'shown' : 'hidden');
        } catch (e) {}
        applyShown();
        // not drawn while hidden
        if (shown && wpd.graphicsWidget.refreshZoom) {
            wpd.graphicsWidget.refreshZoom();
        }
    }

    function toggleShown() {
        setShown(!isShown());
    }

    function applyShown() {
        const on = isShown();
        const $zoomDiv = document.getElementById('zoom-div');
        if ($zoomDiv == null) {
            return;
        }
        $zoomDiv.style.display = on ? '' : 'none';
        document.getElementById('zoom-settings-container').style.display = on ? '' : 'none';
        const $btn = document.getElementById('magnified-view-btn');
        if ($btn != null) {
            $btn.classList.toggle('pressed-button', on);
        }
        if (wpd.layoutManager.adjustLayout != null) {
            wpd.layoutManager.adjustLayout();
        }
    }

    // height of the sidebar column taken by the magnified view
    function reservedHeight() {
        return isShown() ? 280 : 5;
    }

    return {
        initZoom: init,
        isShown: isShown,
        setShown: setShown,
        toggleShown: toggleShown,
        applyShown: applyShown,
        reservedHeight: reservedHeight,
        setZoomImage: setZoomImage,
        setCoords: setCoords,
        setZoomRatio: setZoomRatio,
        getZoomRatio: getZoomRatio,
        getSize: getSize,
        showSettingsWindow: showSettingsWindow,
        applySettings: applySettings
    };
})();
