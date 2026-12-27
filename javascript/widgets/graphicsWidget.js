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

/*
    Multi-layered canvas widget to display plot, data, graphics etc.

    coordinate frames:
        - screen:
            - x,y pixels on the screen (relative to top-left origin of the canvas)
            - mouse events are in this frame
        - canvas: x,y pixels on the canvas before rotation, but after scaling
        - image: x,y pixels on the image

        flow: image -> scale -> canvas px -> rotate -> screen px
*/
var wpd = wpd || {};

wpd.graphicsWidget = (function() {
    let $mainCanvas = null; // original picture is displayed here
    let $dataCanvas = null; // data points
    let $drawCanvas = null; // selection region graphics etc
    let $hoverCanvas = null; // temp graphics while drawing
    let $topCanvas = null; // top level, handles mouse events
    let $oriImageCanvas = null;
    let $oriDataCanvas = null;
    let $tempImageCanvas = null;

    let $canvasDiv = null;
    let $graphicsContainer = null;

    let mainCtx = null;
    let dataCtx = null;
    let drawCtx = null;
    let hoverCtx = null;
    let topCtx = null;

    let oriImageCtx = null;
    let oriDataCtx = null;
    let tempImageCtx = null;

    let width = 0.0;
    let height = 0.0;
    let originalWidth = 0.0;
    let originalHeight = 0.0;

    // conservative canvas size limits shared by major browsers (e.g. Chrome
    // caps width*height at 268435456, others cap a single side at ~16384/32767)
    const MAX_CANVAS_DIMENSION = 16384;
    const MAX_CANVAS_AREA = 268435456;

    // The overlay layers (data, draw, hover, top) cover the part of the
    // canvas in view plus this margin (CSS px) on each side, not the whole
    // zoomed image (at high zoom up to MAX_CANVAS_AREA pixels per layer);
    // scrolling past the margin places them again. `overlay` is their place
    // in canvas px, `overlayMatrix` their transform (the rotation, shifted
    // by their place).
    const OVERLAY_MARGIN = 256;
    let overlay = {
        x: 0,
        y: 0,
        w: 0,
        h: 0
    };
    let overlayMatrix = new DOMMatrix();

    // never let the shorter image dimension shrink below this many px when
    // zooming out - much smaller and the image is too small to see or use
    const MIN_CANVAS_DIMENSION = 200;

    let aspectRatio = 1.0;
    let originalImageData = null;
    let zoomRatio = 1.0;
    let extendedCrosshair = false;
    let hoverTimer = null;
    let activeTool = null;
    let repaintHandler = null;
    let rotation = 0;
    let dpRatio = 1;

    // tracks the raster (backing store) size the main image canvas was last
    // actually rendered at, see resizeMainCanvas()
    let mainRasterWidth = null;
    let mainRasterHeight = null;

    // extra visual scale applied via CSS during an in-progress wheel-zoom
    // preview (see onMouseWheel/resetWheelZoomPreview below); 1 when idle
    let livePreviewScale = 1;

    function posn(ev) { // get screen pixel from event
        const mainCanvasPosition = $mainCanvas.getBoundingClientRect();
        return {
            x: parseInt(ev.pageX - (mainCanvasPosition.left + window.scrollX), 10),
            y: parseInt(ev.pageY - (mainCanvasPosition.top + window.scrollY), 10)
        };
    }

    // screen px -> image px
    function screenToImagePx(screenX, screenY) {
        // during an in-progress wheel-zoom preview, $canvasDiv is visually
        // scaled by livePreviewScale via CSS but the canvases themselves
        // (and zoomRatio) haven't been re-rendered yet - screenX/screenY
        // already reflect that visual scaling (getBoundingClientRect() is
        // transform-aware), so divide it back out to land on the right pixel
        const effectiveZoomRatio = zoomRatio * livePreviewScale;
        const imageX = dpRatio * screenX / effectiveZoomRatio;
        const imageY = dpRatio * screenY / effectiveZoomRatio;

        if (rotation === 0) {
            // this function is often called frequently
            // do not do extra work if canvases have not been rotated
            return {
                x: imageX,
                y: imageY
            };
        } else {
            // rotate given x and y after dividing by zoom ratio
            return getRotatedCoordinates(rotation, 0, imageX, imageY);
        }
    }

    function imageToScreenPx(imageX, imageY) {
        if (rotation === 0) {
            return {
                x: imageX * zoomRatio / dpRatio,
                y: imageY * zoomRatio / dpRatio
            };
        } else {
            const coords = getRotatedCoordinates(0, rotation, imageX, imageY);
            return {
                x: coords.x * zoomRatio / dpRatio,
                y: coords.y * zoomRatio / dpRatio
            };
        }
    }

    // screen px -> canvas px
    function screenToCanvasPx(screenX, screenY) {
        // see screenToImagePx() - screenX/screenY may reflect an in-progress
        // wheel-zoom preview's CSS scaling, which needs to be divided back
        // out since the canvas raster itself hasn't changed yet
        if (rotation === 0) {
            return {
                x: screenX * dpRatio / livePreviewScale,
                y: screenY * dpRatio / livePreviewScale
            };
        } else {
            // divide by zoomRatio to end up into image scale. Then rotate to get into canvas orientation
            const coords = getRotatedCoordinates(rotation, 0, dpRatio * screenX / (zoomRatio * livePreviewScale), dpRatio * screenY / (zoomRatio * livePreviewScale));

            // scale with zoom ratio to get to canvas scale
            return {
                x: coords.x * zoomRatio,
                y: coords.y * zoomRatio,
            };
        }
    }

    // image px -> canvas px
    function imageToCanvasPx(imageX, imageY) {
        return {
            x: imageX * zoomRatio,
            y: imageY * zoomRatio
        };
    }

    function imageToCanvasLength(imageLength) {
        return imageLength * zoomRatio;
    }

    function screenLength(imageLength) {
        return imageLength * zoomRatio / dpRatio;
    }

    function getDisplaySize() {
        return {
            width: width,
            height: height
        };
    }

    function getImageSize() {
        return {
            width: originalWidth,
            height: originalHeight
        };
    }

    function getAllContexts() {
        return {
            mainCtx: mainCtx,
            dataCtx: dataCtx,
            drawCtx: drawCtx,
            hoverCtx: hoverCtx,
            topCtx: topCtx,
            oriImageCtx: oriImageCtx,
            oriDataCtx: oriDataCtx
        };
    }

    function resize(cwidth, cheight) {
        cwidth = parseInt(cwidth, 10);
        cheight = parseInt(cheight, 10);

        // exactly one raster pixel per device pixel: a rounded CSS size
        // would squeeze the layers by a fraction of a pixel and blur them
        const cssWidth = cwidth / dpRatio;
        const cssHeight = cheight / dpRatio;

        // $canvasDiv.style.width = cwidth + 'px';
        // $canvasDiv.style.height = cheight + 'px';

        $canvasDiv.style.width = cssWidth + 'px';
        $canvasDiv.style.height = cssHeight + 'px';

        $mainCanvas.style.width = cssWidth + 'px';
        $mainCanvas.style.height = cssHeight + 'px';

        width = cwidth;
        height = cheight;
        snapToDevicePixels();

        // note: $mainCanvas's raster is sized independently, see resizeMainCanvas()
        placeOverlays();
    }

    // the canvas px in view (null: not known, e.g. not laid out, or a
    // wheel-zoom preview scaling the canvas)
    function visibleCanvasRect() {
        if ($graphicsContainer == null || $canvasDiv == null || $canvasDiv.style.transform) {
            return null;
        }
        const c = $graphicsContainer.getBoundingClientRect(),
            d = $canvasDiv.getBoundingClientRect();
        const cw = $graphicsContainer.clientWidth,
            ch = $graphicsContainer.clientHeight;
        if (!(cw > 0 && ch > 0)) {
            return null;
        }
        // the container's border is outside its client area
        const left = c.left + $graphicsContainer.clientLeft,
            top = c.top + $graphicsContainer.clientTop;
        return {
            x0: (left - d.left) * dpRatio,
            y0: (top - d.top) * dpRatio,
            x1: (left + cw - d.left) * dpRatio,
            y1: (top + ch - d.top) * dpRatio
        };
    }

    // where the overlay layers go for the view: along each side, the whole
    // canvas when it is not much larger than the view, else the view and
    // the margin around it
    function overlayPlace() {
        const v = visibleCanvasRect();
        const m = OVERLAY_MARGIN * dpRatio;
        const along = (size, a0, a1) => {
            if (v == null || size <= (a1 - a0) + 2 * m) {
                return [0, size];
            }
            const start = Math.max(0, Math.floor(a0 - m)),
                end = Math.min(size, Math.ceil(a1 + m));
            return end > start ? [start, end - start] : [0, size];
        };
        const [x, w] = along(width, v && v.x0, v && v.x1);
        const [y, h] = along(height, v && v.y0, v && v.y1);
        return {
            x: x,
            y: y,
            w: w,
            h: h
        };
    }

    // size and place the overlay layers for the view (cleared; a layer of
    // the same size is not allocated again)
    function placeOverlays() {
        overlay = overlayPlace();
        for (const $c of [$dataCanvas, $drawCanvas, $hoverCanvas, $topCanvas]) {
            if ($c.width === overlay.w && $c.height === overlay.h) {
                clearLayer($c);
            } else {
                $c.width = overlay.w;
                $c.height = overlay.h;
            }
            $c.style.width = (overlay.w / dpRatio) + 'px';
            $c.style.height = (overlay.h / dpRatio) + 'px';
            $c.style.left = (overlay.x / dpRatio) + 'px';
            $c.style.top = (overlay.y / dpRatio) + 'px';
        }
    }

    // after a scroll or a change of the view's size: the overlay layers are
    // placed again (and repainted) when the view has left them
    function followView() {
        if (originalImageData == null || $dataCanvas == null) {
            return;
        }
        const v = visibleCanvasRect();
        if (v == null) {
            return;
        }
        const want = overlayPlace();
        if (want.x === overlay.x && want.y === overlay.y && want.w === overlay.w && want.h === overlay.h) {
            return;
        }
        // still in view: kept (small scrolls repaint nothing), unless the
        // whole canvas now fits
        const covers = Math.max(0, v.x0) >= overlay.x && Math.min(width, v.x1) <= overlay.x + overlay.w &&
            Math.max(0, v.y0) >= overlay.y && Math.min(height, v.y1) <= overlay.y + overlay.h;
        if (covers && !(want.w === width && want.h === height)) {
            return;
        }
        rotateAndResize();
    }

    // Put the layers on whole device pixels: the page above them can leave
    // them at a fraction of a pixel (e.g. 49.31 px from the top), and the
    // browser then resamples every layer, which blurs points and lines.
    function snapToDevicePixels() {
        if ($canvasDiv == null || $canvasDiv.style.transform) {
            return; // a wheel-zoom preview is scaling it
        }
        const dpr = window.devicePixelRatio || 1;
        const r = $canvasDiv.getBoundingClientRect();
        const x = r.left - (parseFloat($canvasDiv.style.left) || 0),
            y = r.top - (parseFloat($canvasDiv.style.top) || 0);
        const dx = Math.round(x * dpr) / dpr - x,
            dy = Math.round(y * dpr) / dpr - y;
        $canvasDiv.style.left = Math.abs(dx) < 1e-3 ? '' : dx + 'px';
        $canvasDiv.style.top = Math.abs(dy) < 1e-3 ? '' : dy + 'px';
    }

    function resetAllLayers() {
        /* eslint-disable-next-line no-self-assign -- reset canvas backing store */
        $mainCanvas.width = $mainCanvas.width;
        // canvas content was just wiped - forget the cached raster size so
        // the next resizeMainCanvas() call always redraws, even if the new
        // image happens to land on the same pinned raster dimensions
        mainRasterWidth = null;
        mainRasterHeight = null;
        resetDrawingLayers();
    }

    // Clear a layer and reset its drawing state (as setting its width does,
    // without allocating its pixels again).
    // An overlay layer keeps its transform (rotation and place).
    function clearLayer($c) {
        const ctx = $c.getContext('2d');
        if (typeof ctx.reset === 'function') {
            ctx.reset();
        } else {
            /* eslint-disable-next-line no-self-assign -- reset canvas backing store */
            $c.width = $c.width;
        }
        if ($c === $dataCanvas || $c === $drawCanvas || $c === $hoverCanvas || $c === $topCanvas) {
            ctx.setTransform(overlayMatrix);
        }
    }

    function resetDrawingLayers() {
        clearLayer($dataCanvas);
        clearLayer($drawCanvas);
        clearLayer($hoverCanvas);
        clearLayer($topCanvas);
        clearLayer($oriDataCanvas);
    }

    // resizes the main image canvas's raster (backing store) to mwidth x
    // mheight, but only if it isn't already that size - this is the
    // canvas that holds the (potentially large) photographic image, so
    // skipping needless reallocation/clearing here matters for zoom
    // performance. Returns true if the raster was actually (re)sized.
    function resizeMainCanvas(mwidth, mheight) {
        mwidth = parseInt(mwidth, 10);
        mheight = parseInt(mheight, 10);
        if (mwidth === mainRasterWidth && mheight === mainRasterHeight) {
            return false;
        }
        $mainCanvas.width = mwidth;
        $mainCanvas.height = mheight;
        mainRasterWidth = mwidth;
        mainRasterHeight = mheight;
        return true;
    }

    function drawImage(dx, dy) {
        if (originalImageData == null)
            return;

        mainCtx.fillStyle = "rgb(255, 255, 255)";
        mainCtx.fillRect(0, 0, dx, dy);
        mainCtx.drawImage($oriImageCanvas, 0, 0, dx, dy);

        repaintOverlays();
    }

    function repaintOverlays() {
        if (repaintHandler != null && repaintHandler.onRedraw != undefined) {
            repaintHandler.onRedraw();
        }

        if (activeTool != null && activeTool.onRedraw != undefined) {
            activeTool.onRedraw();
        }
    }

    function forceHandlerRepaint() {
        if (repaintHandler != null && repaintHandler.onForcedRedraw != undefined) {
            repaintHandler.onForcedRedraw();
        }
    }

    // forceHandlerRepaint (after resetData when `withReset`) at the next
    // frame, once however often it is asked for before: drags repaint once
    // per frame, not per mouse event. `after` runs after it (e.g. reading
    // the data layer for the zoom window).
    let repaintFrame = null,
        repaintWithReset = false,
        repaintAfter = null;

    function requestHandlerRepaint(withReset, after) {
        repaintWithReset = repaintWithReset || !!withReset;
        repaintAfter = after || repaintAfter;
        if (repaintFrame != null) {
            return;
        }
        repaintFrame = requestAnimationFrame(() => {
            repaintFrame = null;
            const reset = repaintWithReset,
                then = repaintAfter;
            repaintWithReset = false;
            repaintAfter = null;
            if (reset) {
                resetData();
            }
            forceHandlerRepaint();
            if (then) {
                then();
            }
        });
    }

    function setRepainter(fhandle) {
        if (repaintHandler != null && repaintHandler.onRemove != undefined) {
            repaintHandler.onRemove();
        }
        resetDrawingLayers();
        repaintHandler = fhandle;
        if (repaintHandler != null && repaintHandler.onAttach != undefined) {
            repaintHandler.onAttach();
        }
    }

    function getRepainter() {
        return repaintHandler;
    }

    function removeRepainter() {
        if (repaintHandler != null && repaintHandler.onRemove != undefined) {
            repaintHandler.onRemove();
        }
        repaintHandler = null;
    }

    function copyImageDataLayerToScreen() {
        if (rotation % 180 === 0) {
            dataCtx.drawImage($oriDataCanvas, 0, 0, width, height);
        } else {
            dataCtx.drawImage($oriDataCanvas, 0, 0, height, width);
        }
    }

    function getRotationMatrix(degrees, dx, dy) {
        // determine translation (moves origin)
        let xTranslation, yTranslation;
        switch (degrees) {
            case 90:
                xTranslation = dy ?? 0;
                yTranslation = 0;
                break;
            case 180:
                xTranslation = dx ?? 0;
                yTranslation = dy ?? 0;
                break;
            case 270:
                xTranslation = 0;
                yTranslation = dx ?? 0;
                break;
            default:
                xTranslation = 0;
                yTranslation = 0;
                break;
        }

        // convert degrees to radians
        const radians = degrees * Math.PI / 180;

        // define transformation matrix [a, b, c, d, e, f]
        // matrix format:
        //   a c e 0
        //   b d f 0
        //   0 0 1 0
        //   0 0 0 1
        return new DOMMatrix([
            Math.cos(radians),
            Math.sin(radians),
            -Math.sin(radians),
            Math.cos(radians),
            xTranslation,
            yTranslation,
        ]);
    }

    function rotateClockwise() {
        rotateAndResize(90);
    }

    function rotateCounterClockwise() {
        rotateAndResize(-90);
    }

    function rotateAndResize(deltaDegrees = 0, newWidth = null, newHeight = null) {
        // do nothing if delta degrees value is not a multiple of 90
        if (Math.abs(deltaDegrees) % 90 !== 0) {
            return;
        }

        // any real resize/redraw (whether via setZoomRatio, zoomFit, a
        // rotation, or a plain data reset) invalidates an in-progress wheel
        // preview's CSS transform - drop it so it isn't left stacked on top
        // of freshly rendered content
        resetWheelZoomPreview();

        // use provided width and height, if available
        // otherwise, use current zoomed width and height values
        const displayWidth = newWidth ?? (originalWidth * zoomRatio);
        const displayHeight = newHeight ?? (originalHeight * zoomRatio);

        // add delta degrees to rotation
        // if rotation is 0 start at 360
        // modulo to make sure it is 0 <= d < 360
        rotation = ((rotation || 360) + deltaDegrees) % 360;

        // determine if it is necessary to swap canvas width and height
        const dimensions = rotation % 180 === 0 ? [displayWidth, displayHeight] : [displayHeight, displayWidth];

        // setting size clears canvases, update the size of the canvases before transforming
        resize(...dimensions);

        // get transformation matrix and set transform on canvas context
        const matrix = getRotationMatrix(rotation, displayWidth, displayHeight);
        overlayMatrix = new DOMMatrix([1, 0, 0, 1, -overlay.x, -overlay.y]).multiply(matrix);
        dataCtx.setTransform(overlayMatrix);
        drawCtx.setTransform(overlayMatrix);
        hoverCtx.setTransform(overlayMatrix);
        topCtx.setTransform(overlayMatrix);

        // the main image canvas holds a (potentially huge) photographic
        // image, which is by far the most expensive layer to redraw. Once
        // zoomed in past 100%, magnifying further shows no new detail - the
        // source image only has originalWidth x originalHeight pixels of
        // information - so cap its raster at native resolution and let the
        // browser scale the already-rendered bitmap up via CSS (handled by
        // resize() above) instead of re-rendering a huge canvas on every
        // zoom step
        const mainRatio = Math.min(zoomRatio, 1.0);
        const mainWidth = originalWidth * mainRatio;
        const mainHeight = originalHeight * mainRatio;
        const mainDimensions = rotation % 180 === 0 ? [mainWidth, mainHeight] : [mainHeight, mainWidth];

        const mainRasterResized = resizeMainCanvas(...mainDimensions);
        mainCtx.setTransform(getRotationMatrix(rotation, mainWidth, mainHeight));

        if (originalImageData != null) {
            if (mainRasterResized || deltaDegrees !== 0) {
                // raster size changed (zoom crossed the 100% boundary, image
                // rotated, or a new image was loaded) or the rotation changed -
                // previously rendered pixels are no longer valid, so redraw
                drawImage(mainWidth, mainHeight);
            } else {
                // pure zoom change while already above 100%: the existing
                // raster is still valid and just needs to be stretched via CSS
                // (already done by resize()); the other layers were still
                // cleared by resize() above though, so their overlays need a
                // repaint
                repaintOverlays();
            }
        }

        // the annotation layer follows the zoom and rotation
        if (wpd.annotationView) {
            wpd.annotationView.updateTransform();
        }

        // fire rotation event if image has been rotated
        if (deltaDegrees !== 0) {
            wpd.events.dispatch("wpd.image.rotate", {
                rotation: rotation
            });
        }
    }

    function getRotation() {
        return rotation;
    }

    function setRotation(degrees) {
        rotation = degrees;
    }

    function zoomIn() {
        setZoomRatio(zoomRatio * 1.2);
    }

    function zoomOut() {
        setZoomRatio(zoomRatio / 1.2);
    }

    // wheel-zoom preview: trackpad gestures can fire wheel events far faster
    // than the display refreshes, and a full zoom (resize + redraw + repaint
    // of potentially several large canvases) is too expensive to run on
    // every single one without dropping frames or freezing the tab. So an
    // active gesture is rendered as a cheap CSS transform on $canvasDiv (all
    // 5 stacked canvas layers move/scale together as one image, no canvas
    // work involved), and only actually committed - resized, redrawn, and
    // scrolled into the correct position - once the gesture pauses.
    const WHEEL_ZOOM_COMMIT_DELAY_MS = 150;
    let livePreviewBaseZoomRatio = 1;
    let livePreviewAnchor = null; // {x, y} in posn()'s coordinate space, fixed for the gesture
    let wheelPreviewRafId = null;
    let wheelCommitTimer = null;

    function isWheelZoomPreviewActive() {
        return livePreviewAnchor != null;
    }

    // cancels any in-progress preview and restores $canvasDiv to its
    // untransformed state, without committing a zoom change. Safe to call
    // even when no preview is active - setZoomRatio() always calls this
    // first so a "real" zoom from any source leaves consistent state.
    function resetWheelZoomPreview() {
        livePreviewAnchor = null;
        livePreviewScale = 1;
        if (wheelPreviewRafId != null) {
            cancelAnimationFrame(wheelPreviewRafId);
            wheelPreviewRafId = null;
        }
        if (wheelCommitTimer != null) {
            clearTimeout(wheelCommitTimer);
            wheelCommitTimer = null;
        }
        if ($canvasDiv != null) {
            $canvasDiv.style.transform = '';
            $canvasDiv.style.transformOrigin = '';
        }
    }

    function applyWheelZoomPreviewTransform() {
        wheelPreviewRafId = null;
        if (!isWheelZoomPreviewActive()) {
            return;
        }
        $canvasDiv.style.transform = 'scale(' + livePreviewScale + ')';
    }

    function commitWheelZoomPreview() {
        wheelCommitTimer = null;
        if (!isWheelZoomPreviewActive()) {
            return;
        }
        const finalZoomRatio = livePreviewBaseZoomRatio * livePreviewScale;
        const anchor = livePreviewAnchor;
        setZoomRatio(finalZoomRatio, anchor);
    }

    function onMouseWheel(ev) {
        // require a modifier so plain scrolling still pans the viewport as
        // usual; browsers also report trackpad pinch-to-zoom gestures as
        // wheel events with ctrlKey set, so this covers both cases
        if (!ev.ctrlKey && !ev.metaKey) {
            return;
        }

        if (originalImageData == null) {
            return;
        }

        // prevent the page itself from zooming/scrolling
        ev.preventDefault();

        if (!isWheelZoomPreviewActive()) {
            livePreviewBaseZoomRatio = zoomRatio;
            livePreviewAnchor = posn(ev);
            livePreviewScale = 1;
            $canvasDiv.style.transformOrigin = livePreviewAnchor.x + 'px ' + livePreviewAnchor.y + 'px';
        }

        // scale zoom smoothly and proportionally to how far the wheel/trackpad
        // moved, independent of how large a single deltaY "tick" is on this
        // device, clamped so the eventual commit never exceeds the usual
        // zoom ceiling/floor (avoids a jarring snap once it's committed)
        const zoomFactor = Math.pow(1.05, -ev.deltaY / 100);
        const targetZoomRatio = Math.min(
            Math.max(livePreviewBaseZoomRatio * livePreviewScale * zoomFactor, getMinZoomRatio()),
            getMaxZoomRatio()
        );
        livePreviewScale = targetZoomRatio / livePreviewBaseZoomRatio;

        if (wheelPreviewRafId == null) {
            wheelPreviewRafId = requestAnimationFrame(applyWheelZoomPreviewTransform);
        }

        clearTimeout(wheelCommitTimer);
        wheelCommitTimer = setTimeout(commitWheelZoomPreview, WHEEL_ZOOM_COMMIT_DELAY_MS);
    }

    function zoomFit() {
        const viewportSize = wpd.layoutManager.getGraphicsViewportSize();
        viewportSize.width *= dpRatio;
        viewportSize.height *= dpRatio;
        const newAspectRatio = viewportSize.width / (viewportSize.height * 1.0);

        if (newAspectRatio > aspectRatio) {
            zoomRatio = viewportSize.height / (originalHeight * 1.0);
            rotateAndResize(0, viewportSize.height * aspectRatio, viewportSize.height);
        } else {
            zoomRatio = viewportSize.width / (originalWidth * 1.0);
            rotateAndResize(0, viewportSize.width, viewportSize.width / aspectRatio);
        }
    }

    function zoom100perc() {
        setZoomRatio(1.0);
    }

    function getMaxZoomRatio() {
        const maxRatioByDimension = Math.min(MAX_CANVAS_DIMENSION / originalWidth, MAX_CANVAS_DIMENSION / originalHeight);
        const maxRatioByArea = Math.sqrt(MAX_CANVAS_AREA / (originalWidth * originalHeight));
        return Math.min(maxRatioByDimension, maxRatioByArea);
    }

    function getMinZoomRatio() {
        // for images already smaller than MIN_CANVAS_DIMENSION, cap the
        // floor at true size (1.0) rather than forcing extra magnification -
        // this floor exists to stop runaway zoom-out, not to guarantee a
        // minimum zoom-in, and forcing more than 100% would make true size
        // (the zoom100perc()/Ctrl+0 target) unreachable
        return Math.min(MIN_CANVAS_DIMENSION / Math.min(originalWidth, originalHeight), 1.0);
    }

    // anchorPos, if given, is a {x, y} point in the same coordinate space as
    // posn() (i.e. screen px relative to the canvas's current on-screen
    // top-left, unaffected by scroll) that should stay under the same spot
    // in the viewport after the zoom change - e.g. the mouse cursor during a
    // scroll-wheel zoom. Defaults to the viewport's center.
    function setZoomRatio(zratio, anchorPos) {
        // a "real" zoom commit from any source (buttons, a settled wheel
        // gesture, zoomFit, etc.) always starts from a clean, untransformed
        // state - this must happen before anchorPos is interpreted below,
        // since anchorPos is expressed relative to the untransformed canvas
        resetWheelZoomPreview();

        zratio = Math.min(Math.max(zratio, getMinZoomRatio()), getMaxZoomRatio());

        // remember where the anchor point is, both in image space (so it can
        // be relocated after zooming) and relative to the viewport's visible
        // top-left (so it stays under the same spot on screen, not just
        // "somewhere in the viewport")
        let imageAnchor = null;
        let anchorOffsetX = 0;
        let anchorOffsetY = 0;
        if ($graphicsContainer != null) {
            const pos = anchorPos ?? {
                x: $graphicsContainer.scrollLeft + $graphicsContainer.clientWidth / 2,
                y: $graphicsContainer.scrollTop + $graphicsContainer.clientHeight / 2
            };
            anchorOffsetX = pos.x - $graphicsContainer.scrollLeft;
            anchorOffsetY = pos.y - $graphicsContainer.scrollTop;
            imageAnchor = screenToImagePx(pos.x, pos.y);
        }

        zoomRatio = zratio;
        rotateAndResize(0, originalWidth * zoomRatio, originalHeight * zoomRatio);

        if (imageAnchor != null) {
            const newScreenAnchor = imageToScreenPx(imageAnchor.x, imageAnchor.y);
            $graphicsContainer.scrollLeft = newScreenAnchor.x - anchorOffsetX;
            $graphicsContainer.scrollTop = newScreenAnchor.y - anchorOffsetY;
            followView();
        }
    }

    function getZoomRatio() {
        return zoomRatio;
    }

    // zoom and scroll so that an image rectangle (plus a margin) fills the
    // view, e.g. one panel of a multi-panel figure
    function zoomToImageRect(x0, y0, x1, y1, margin) {
        const m = margin == null ? 0.08 : margin;
        const w = Math.max(1, x1 - x0),
            h = Math.max(1, y1 - y0);
        const viewportSize = wpd.layoutManager.getGraphicsViewportSize();
        const quarter = Math.abs(Math.round(rotation / 90)) % 2 === 1;
        const rw = quarter ? h : w,
            rh = quarter ? w : h;
        const ratio = Math.min(viewportSize.width * dpRatio / (rw * (1 + 2 * m)),
            viewportSize.height * dpRatio / (rh * (1 + 2 * m)));
        setZoomRatio(ratio);
        if ($graphicsContainer != null) {
            const c = imageToScreenPx((x0 + x1) / 2, (y0 + y1) / 2);
            $graphicsContainer.scrollLeft = c.x - $graphicsContainer.clientWidth / 2;
            $graphicsContainer.scrollTop = c.y - $graphicsContainer.clientHeight / 2;
            followView();
        }
    }

    function resetData() {
        clearLayer($oriDataCanvas);
        clearLayer($dataCanvas);

        // re-rotate canvases
        rotateAndResize();
    }

    function clearData() {
        clearLayer($oriDataCanvas);
        clearLayer($dataCanvas);
    }

    function resetHover() {
        // canvas could be rotated, so get max screenX and screenY
        const canvasDims = imageToCanvasPx(originalWidth, originalHeight);
        hoverCtx.clearRect(0, 0, canvasDims.x, canvasDims.y);
    }

    function toggleExtendedCrosshair(ev) { // called when backslash is hit
        if (ev.keyCode === 220) {
            ev.preventDefault();
            toggleExtendedCrosshairBtn();
        }
    }

    function toggleExtendedCrosshairBtn() { // called directly when toolbar button is hit
        extendedCrosshair = !(extendedCrosshair);
        const $crosshairBtn = document.getElementById('extended-crosshair-btn');
        if (extendedCrosshair) {
            $crosshairBtn.classList.add('pressed-button');
        } else {
            $crosshairBtn.classList.remove('pressed-button');
        }
        clearTop();
    }

    // clear the top layer, keeping its rotation
    function clearTop() {
        topCtx.save();
        topCtx.setTransform(1, 0, 0, 1, 0, 0);
        topCtx.clearRect(0, 0, $topCanvas.width, $topCanvas.height);
        topCtx.restore();
    }

    function hoverOverCanvas(ev) {
        const pos = posn(ev);
        const xpos = pos.x * dpRatio;
        const ypos = pos.y * dpRatio;
        const imagePos = screenToImagePx(pos.x, pos.y);

        if (extendedCrosshair) {
            // in the layer's pixels (no rotation); the layer keeps its size
            // and transform
            clearTop();
            topCtx.save();
            topCtx.setTransform(1, 0, 0, 1, -overlay.x, -overlay.y);
            topCtx.strokeStyle = "rgba(0,0,0, 0.5)";
            topCtx.lineWidth = 1;
            topCtx.beginPath();
            topCtx.moveTo(xpos, 0);
            topCtx.lineTo(xpos, height);
            topCtx.moveTo(0, ypos);
            topCtx.lineTo(width, ypos);
            topCtx.stroke();
            topCtx.restore();
        }

        setZoomImage(imagePos.x, imagePos.y);
        wpd.zoomView.setCoords(imagePos.x, imagePos.y);
    }

    function getRotatedCoordinates(sourceDegrees, targetDegrees, x, y) {
        // get the delta degrees
        const deltaDegrees = targetDegrees - sourceDegrees;

        // short-circuit
        // return original x and y if delta degrees is not a multiple of 90
        if (Math.abs(deltaDegrees) % 90 !== 0) {
            return {
                x: x,
                y: y
            };
        }

        // determine source rotation image dimensions
        const dimensions = sourceDegrees % 180 === 0 ? {
            x: originalWidth,
            y: originalHeight
        } : {
            x: originalHeight,
            y: originalWidth
        };

        let rotatedX, rotatedY;
        switch (deltaDegrees) {
            case 90:
            case -270:
                rotatedX = dimensions.y - y;
                rotatedY = x;
                break;
            case 180:
            case -180:
                rotatedX = dimensions.x - x;
                rotatedY = dimensions.y - y;
                break;
            case 270:
            case -90:
                rotatedX = y;
                rotatedY = dimensions.x - x;
                break;
            case 360:
            case 0:
            default:
                rotatedX = x;
                rotatedY = y;
                break;
        }

        return {
            x: rotatedX,
            y: rotatedY
        };
    }

    let lastZoomPos = null;

    function setZoomImage(ix, iy) {
        lastZoomPos = [ix, iy];
        // the zoom window hidden: nothing to read back (shown again, it
        // starts from here: refreshZoom)
        if (wpd.zoomView.isShown && !wpd.zoomView.isShown()) {
            return;
        }
        const zsize = wpd.zoomView.getSize();
        const zratio = wpd.zoomView.getZoomRatio();
        let zxmin = 0;
        let zymin = 0;
        let zxmax = zsize.width;
        let zymax = zsize.height;

        const iw = zsize.width / zratio;
        const ih = zsize.height / zratio;

        const ix0 = ix - iw / 2.0;
        const iy0 = iy - ih / 2.0;

        let ixmin = ix0;
        let iymin = iy0;
        let ixmax = ix0 + iw;
        let iymax = iy0 + ih;

        if (ix0 < 0) {
            ixmin = 0;
            zxmin = -ix0 * zratio;
        }
        if (iy0 < 0) {
            iymin = 0;
            zymin = -iy0 * zratio;
        }
        if (ix0 + iw >= originalWidth) {
            ixmax = originalWidth;
            zxmax = zxmax - zratio * (originalWidth - (ix0 + iw));
        }
        if (iy0 + ih >= originalHeight) {
            iymax = originalHeight;
            zymax = zymax - zratio * (originalHeight - (iy0 + ih));
        }
        const idata = oriImageCtx.getImageData(parseInt(ixmin, 10), parseInt(iymin, 10),
            parseInt(ixmax - ixmin, 10), parseInt(iymax - iymin, 10));

        const ddata = oriDataCtx.getImageData(parseInt(ixmin, 10), parseInt(iymin, 10),
            parseInt(ixmax - ixmin, 10), parseInt(iymax - iymin, 10));

        for (let index = 0; index < ddata.data.length; index += 4) {
            if (ddata.data[index] != 0 || ddata.data[index + 1] != 0 ||
                ddata.data[index + 2] != 0) {
                const alpha = ddata.data[index + 3] / 255;
                idata.data[index] = (1 - alpha) * idata.data[index] + alpha * ddata.data[index];
                idata.data[index + 1] =
                    (1 - alpha) * idata.data[index + 1] + alpha * ddata.data[index + 1];
                idata.data[index + 2] =
                    (1 - alpha) * idata.data[index + 2] + alpha * ddata.data[index + 2];
            }
        }

        // Make this accurate to subpixel level
        const xcorr = zratio * (parseInt(ixmin, 10) - ixmin);
        const ycorr = zratio * (parseInt(iymin, 10) - iymin);

        wpd.zoomView.setZoomImage(idata, parseInt(zxmin + xcorr, 10), parseInt(zymin + ycorr, 10),
            parseInt(zxmax - zxmin, 10), parseInt(zymax - zymin, 10), getRotationMatrix(rotation, zxmax, zymax));
    }

    function updateZoomOnEvent(ev) {
        const pos = posn(ev);
        const imagePos = screenToImagePx(pos.x, pos.y);
        setZoomImage(imagePos.x, imagePos.y);
        wpd.zoomView.setCoords(imagePos.x, imagePos.y);
    }

    // the zoom window just shown: its view of the last place
    function refreshZoom() {
        if (lastZoomPos != null && originalImageData != null) {
            setZoomImage(lastZoomPos[0], lastZoomPos[1]);
        }
    }

    function updateZoomToImagePosn(x, y) {
        setZoomImage(x, y);
        wpd.zoomView.setCoords(x, y);
    }

    function hoverOverCanvasHandler(ev) {
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => hoverOverCanvas(ev), 10);
    }

    function dropHandler(ev) {
        wpd.busyNote.show();
        wpd.sidebar.clear();
        const allDrop = ev.dataTransfer.files;
        if (allDrop.length === 1) {
            wpd.imageManager.initializeFileManager(allDrop);
            wpd.appData.reset();
            wpd.imageManager.loadFromFile(allDrop[0]);
        } else {
            wpd.messagePopup.show("Drag & Drop", "Only one image can be dragged and dropped into the UI at a time");
            wpd.busyNote.close();
        }
    }

    // a pasted image: opened, added to the project or placed on the page
    // (wpd.pasteImage)
    function pasteHandler(ev) {
        if (ev.clipboardData != null) {
            wpd.pasteImage.onPaste(ev);
        }
    }

    function init() {
        dpRatio = window.devicePixelRatio;
        $mainCanvas = document.getElementById('main-canvas');
        $dataCanvas = document.getElementById('data-canvas');
        $drawCanvas = document.getElementById('draw-canvas');
        $hoverCanvas = document.getElementById('hover-canvas');
        $topCanvas = document.getElementById('top-canvas');

        $oriImageCanvas = document.createElement('canvas');
        $oriDataCanvas = document.createElement('canvas');
        $tempImageCanvas = document.createElement('canvas');

        mainCtx = $mainCanvas.getContext('2d');
        dataCtx = $dataCanvas.getContext('2d');
        hoverCtx = $hoverCanvas.getContext('2d');
        topCtx = $topCanvas.getContext('2d');
        drawCtx = $drawCanvas.getContext('2d');

        // read back for the zoom window on every mouse move (the data layer
        // is drawn on far more: it stays on the GPU)
        oriImageCtx = $oriImageCanvas.getContext('2d', {
            willReadFrequently: true
        });
        oriDataCtx = $oriDataCanvas.getContext('2d');
        tempImageCtx = $tempImageCanvas.getContext('2d');

        $canvasDiv = document.getElementById('canvas-div');
        $graphicsContainer = document.getElementById('graphics-container');

        // Ctrl/Cmd + scroll (or trackpad pinch) to zoom, centered on the cursor
        if ($graphicsContainer != null) {
            $graphicsContainer.addEventListener('wheel', onMouseWheel, {
                passive: false
            });
            $graphicsContainer.addEventListener('scroll', () => {
                snapToDevicePixels();
                followView();
            }, {
                passive: true
            });
            // the view grows or shrinks (window, sidebars)
            if (typeof ResizeObserver !== 'undefined') {
                new ResizeObserver(() => followView()).observe($graphicsContainer);
            }
        }
        window.addEventListener('resize', () => {
            snapToDevicePixels();
            followView();
        });

        // Extended crosshair
        document.addEventListener('keydown', (ev) => {
            if (keysGoToCanvas(ev)) {
                toggleExtendedCrosshair(ev);
            }
        }, false);

        // hovering over canvas
        $topCanvas.addEventListener('mousemove', hoverOverCanvasHandler, false);

        // drag over canvas
        $topCanvas.addEventListener('dragover', (evt) => {
            evt.preventDefault();
        }, true);
        $topCanvas.addEventListener("drop", (evt) => {
            evt.preventDefault();
            dropHandler(evt);
        }, true);

        $topCanvas.addEventListener("mousemove", onMouseMove, false);
        $topCanvas.addEventListener("click", onMouseClick, false);
        $topCanvas.addEventListener("mouseup", onMouseUp, false);
        $topCanvas.addEventListener("mousedown", onMouseDown, false);
        $topCanvas.addEventListener("mouseout", onMouseOut, true);
        document.addEventListener("mouseup", onDocumentMouseUp, false);

        document.addEventListener("keydown", (ev) => {
            if (keysGoToCanvas(ev)) {
                onKeyDown(ev);
            }
        }, true);

        wpd.zoomView.initZoom();

        // Paste image from clipboard
        window.addEventListener('paste', (event) => {
            pasteHandler(event);
        }, false);
    }

    function loadImage(originalImage, savedRotation) {
        // re-init if the canvas elements aren't the ones currently in the
        // document (e.g. the page's canvas markup was rebuilt) - a no-op in
        // normal app usage, where the canvases are static and never detached
        if ($mainCanvas == null || !$mainCanvas.isConnected) {
            init();
        }
        removeTool();
        removeRepainter();
        originalWidth = originalImage.width;
        originalHeight = originalImage.height;
        aspectRatio = originalWidth / (originalHeight * 1.0);
        $oriImageCanvas.width = originalWidth;
        $oriImageCanvas.height = originalHeight;
        $oriDataCanvas.width = originalWidth;
        $oriDataCanvas.height = originalHeight;
        oriImageCtx.drawImage(originalImage, 0, 0, originalWidth, originalHeight);
        originalImageData = oriImageCtx.getImageData(0, 0, originalWidth, originalHeight);
        setRotation(savedRotation);
        resetAllLayers();
        zoomFit();
        return originalImageData;
    }

    function loadImageFromData(idata, iwidth, iheight, keepZoom) {
        removeTool();
        removeRepainter();
        originalWidth = iwidth;
        originalHeight = iheight;
        aspectRatio = originalWidth / (originalHeight * 1.0);
        $oriImageCanvas.width = originalWidth;
        $oriImageCanvas.height = originalHeight;
        $oriDataCanvas.width = originalWidth;
        $oriDataCanvas.height = originalHeight;
        oriImageCtx.putImageData(idata, 0, 0);
        originalImageData = idata;
        resetAllLayers();

        if (!keepZoom) {
            zoomFit();
        } else {
            setZoomRatio(zoomRatio);
        }
    }

    function saveImage() {
        const exportCanvas = document.createElement('canvas');
        const exportCtx = exportCanvas.getContext('2d');
        exportCanvas.width = originalWidth;
        exportCanvas.height = originalHeight;
        exportCtx.drawImage($oriImageCanvas, 0, 0, originalWidth, originalHeight);
        const exportData = exportCtx.getImageData(0, 0, originalWidth, originalHeight);
        const dLayer = oriDataCtx.getImageData(0, 0, originalWidth, originalHeight);
        for (let di = 0; di < exportData.data.length; di += 4) {
            if (dLayer.data[di] != 0 || dLayer.data[di + 1] != 0 || dLayer.data[di + 2] != 0) {
                const alpha = dLayer.data[di + 3] / 255;
                exportData.data[di] = (1 - alpha) * exportData.data[di] + alpha * dLayer.data[di];
                exportData.data[di + 1] =
                    (1 - alpha) * exportData.data[di + 1] + alpha * dLayer.data[di + 1];
                exportData.data[di + 2] =
                    (1 - alpha) * exportData.data[di + 2] + alpha * dLayer.data[di + 2];
            }
        }
        exportCtx.putImageData(exportData, 0, 0);
        // browsers (and the desktop app) block opening data: URLs in a new tab, so download a PNG
        exportCanvas.toBlob(function(blob) {
            wpd.download.file(blob, 'wpd_image.png', 'image/png');
        }, 'image/png');
    }

    // Show `view` and use `extract` for extraction (they differ when a tone
    // adjustment is display-only). Both must have the same size.
    function setImageData(extract, view, keepZoom) {
        loadImageFromData(view, view.width, view.height, keepZoom);
        originalImageData = extract;
    }

    // run an external operation on the image data. this would normally mean a reset.
    function runImageOp(operFn) {
        const opResult = operFn(originalImageData, originalWidth, originalHeight);
        loadImageFromData(opResult.imageData, opResult.width, opResult.height, opResult.keepZoom);
    }

    function getImageData() {
        return originalImageData;
    }

    function getBase64Image() {
        return $oriImageCanvas.toDataURL();
    }

    // the data layer (digitized points, masks) at image resolution
    function getBase64DataLayer() {
        return $oriDataCanvas.toDataURL();
    }

    function setTool(tool) {
        if (activeTool != null && activeTool.onRemove != undefined) {
            activeTool.onRemove();
        }
        wpd.clickSnap.hidePreview();
        activeTool = tool;
        if (activeTool != null && activeTool.onAttach != undefined) {
            activeTool.onAttach();
        }
    }

    function getActiveTool() {
        return activeTool;
    }

    function removeTool() {
        if (activeTool != null && activeTool.onRemove != undefined) {
            activeTool.onRemove();
        }
        wpd.clickSnap.hidePreview();
        activeTool = null;
    }

    // the image position of a mouse event; for tools that place points, on
    // the feature under the cursor (snap on click, Alt for the exact spot)
    function eventImagePx(ev, pos) {
        const imagePos = screenToImagePx(pos.x, pos.y);
        if (wpd.clickSnap.wants(activeTool)) {
            const s = wpd.clickSnap.find(ev, imagePos);
            if (s != null) {
                return {
                    x: s.x,
                    y: s.y
                };
            }
        }
        return imagePos;
    }

    function onMouseMove(ev) {
        if (activeTool == null) {
            return;
        }
        const pos = posn(ev);
        if (wpd.clickSnap.wants(activeTool)) {
            wpd.clickSnap.preview(ev, screenToImagePx(pos.x, pos.y));
        }
        if (activeTool.onMouseMove != undefined) {
            activeTool.onMouseMove(ev, pos, eventImagePx(ev, pos));
        }
    }

    function onMouseClick(ev) {
        if (activeTool != null && activeTool.onMouseClick != undefined) {
            const pos = posn(ev);
            activeTool.onMouseClick(ev, pos, eventImagePx(ev, pos));
        }
    }

    function onDocumentMouseUp(ev) {
        if (activeTool != null && activeTool.onDocumentMouseUp != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onDocumentMouseUp(ev, pos, imagePos);
        }
    }

    function onMouseUp(ev) {
        if (activeTool != null && activeTool.onMouseUp != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onMouseUp(ev, pos, imagePos);
        }
    }

    function onMouseDown(ev) {
        if (activeTool != null && activeTool.onMouseDown != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onMouseDown(ev, pos, imagePos);
        }
    }

    function onMouseOut(ev) {
        wpd.clickSnap.hidePreview();
        if (activeTool != null && activeTool.onMouseOut != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onMouseOut(ev, pos, imagePos);
        }
    }

    // Keys go to the canvas (the active tool's shortcuts, nudging) wherever
    // the focus is, except while typing in a field, with a popup open, or
    // Enter/Space on a focused button (which press it). Ctrl/Cmd shortcuts
    // are left to the browser unless the tool handles them.
    function keysGoToCanvas(ev) {
        const $shadow = document.getElementById('shadow');
        if ($shadow != null && $shadow.style.visibility === 'visible') {
            return false;
        }
        const t = ev.target;
        if (t != null && t.closest != null) {
            if (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .popup')) {
                return false;
            }
            if ((ev.key === 'Enter' || ev.key === ' ') && t.closest('button, a, [role="button"]')) {
                return false;
            }
        }
        return true;
    }

    function onKeyDown(ev) {
        if ((ev.ctrlKey || ev.metaKey) && !(activeTool != null && activeTool.handlesModifierKeys)) {
            return;
        }
        if (activeTool != null && activeTool.onKeyDown != undefined) {
            activeTool.onKeyDown(ev);
        }
    }

    // for use when downloading wpd project file
    // converts all images (except pdfs) to png
    // The project's image files for saving: PDFs and images every browser
    // decodes (PNG, JPEG, GIF, WebP) as they are, others converted to PNG.
    function getImageFiles() {
        return Promise.all(wpd.appData.getFileManager().getFiles().map((file) =>
            file.type === 'application/pdf' ? file : keepOrConvert(file)));
    }

    // PNG, JPEG, GIF or WebP, from the first bytes (a project's images are
    // all typed image/png when loaded, whatever they are)
    function isPortableImage(b) {
        const at = (i, s) => s.split('').every((c, k) => b[i + k] === c.charCodeAt(0));
        return (b[0] === 0x89 && at(1, 'PNG')) ||
            (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
            at(0, 'GIF8') ||
            (at(0, 'RIFF') && at(8, 'WEBP'));
    }

    async function keepOrConvert(file) {
        const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        if (isPortableImage(head)) {
            // the original bytes: no re-encoding (a JPEG photo is several
            // times smaller than its PNG)
            return file;
        }
        return _convertToPNG(file);
    }

    function _convertToPNG(imageFile) {
        return new Promise((resolve, reject) => {
            // reject any non-image files
            if (!imageFile.type.match("image.*")) {
                reject();
                return;
            }
            const url = URL.createObjectURL(imageFile);
            const image = new Image();
            image.onload = function() {
                URL.revokeObjectURL(url);
                $tempImageCanvas.width = image.width;
                $tempImageCanvas.height = image.height;
                tempImageCtx.drawImage(image, 0, 0, image.width, image.height);
                $tempImageCanvas.toBlob((blob) => {
                    // the canvas holds no copy of the image afterwards
                    $tempImageCanvas.width = 0;
                    $tempImageCanvas.height = 0;
                    if (blob == null) {
                        reject(new Error("could not encode image"));
                        return;
                    }
                    resolve(new File([blob], imageFile.name, {
                        type: 'image/png'
                    }));
                }, 'image/png');
            };
            image.onerror = function() {
                URL.revokeObjectURL(url);
                reject(new Error("could not decode image"));
            };
            image.src = url;
        });
    }

    return {
        zoomIn: zoomIn,
        zoomOut: zoomOut,
        zoomFit: zoomFit,
        zoom100perc: zoom100perc,
        toggleExtendedCrosshairBtn: toggleExtendedCrosshairBtn,
        setZoomRatio: setZoomRatio,
        zoomToImageRect: zoomToImageRect,
        getZoomRatio: getZoomRatio,
        getMaxZoomRatio: getMaxZoomRatio,
        getMinZoomRatio: getMinZoomRatio,

        rotateClockwise: rotateClockwise,
        rotateCounterClockwise: rotateCounterClockwise,
        rotateAndResize: rotateAndResize,
        getRotation: getRotation,
        setRotation: setRotation,
        getRotationMatrix: getRotationMatrix,
        getRotatedCoordinates: getRotatedCoordinates,

        runImageOp: runImageOp,
        setImageData: setImageData,
        getImageData: getImageData,

        setTool: setTool,
        removeTool: removeTool,
        getActiveTool: getActiveTool,

        getAllContexts: getAllContexts,
        resetData: resetData,
        clearData: clearData,
        resetHover: resetHover,
        screenToImagePx: screenToImagePx,
        imageToCanvasPx: imageToCanvasPx,
        imageToScreenPx: imageToScreenPx,
        screenToCanvasPx: screenToCanvasPx,
        screenLength: screenLength,
        imageToCanvasLength: imageToCanvasLength,

        updateZoomOnEvent: updateZoomOnEvent,
        updateZoomToImagePosn: updateZoomToImagePosn,
        refreshZoom: refreshZoom,
        getOverlayRect: () => Object.assign({}, overlay),

        getDisplaySize: getDisplaySize,
        getImageSize: getImageSize,

        copyImageDataLayerToScreen: copyImageDataLayerToScreen,
        setRepainter: setRepainter,
        removeRepainter: removeRepainter,
        forceHandlerRepaint: forceHandlerRepaint,
        requestHandlerRepaint: requestHandlerRepaint,
        getRepainter: getRepainter,

        saveImage: saveImage,
        loadImage: loadImage,

        getBase64Image: getBase64Image,
        getBase64DataLayer: getBase64DataLayer,
        getImageFiles: getImageFiles
    };
})();
