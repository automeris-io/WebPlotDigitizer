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

// Remove Grid sidebar: wpd.gridRemoval finds the grid lines of the current
// image (without any grid removal already applied), they are outlined over
// the image, a click on one keeps it, Apply removes the others as an image
// edit (wpd.GridRemovalAction: undoable, saved with the project).
wpd.gridDetection = (function() {
    let found = null; // the last detection: wpd.gridRemoval.detect's result
    let kept = new Set(); // lines (of found.lines) the user keeps
    let previewing = false; // the image without its grid removal is shown

    function $(id) {
        return document.getElementById(id);
    }

    function gridData() {
        return wpd.appData.getPlotData().getGridDetectionData();
    }

    function start() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();
        wpd.sidebar.show('grid-detection-sidebar');
        found = null;
        kept = new Set();
        showColor();
        const applied = wpd.imageEdits.getEdits(false).grid;
        if (applied != null) {
            // already removed: say so, Detect starts over
            setStatus(wpd.gettext('grid-applied'));
            updateButtons();
        } else {
            detect();
        }
    }

    // the lines the options show (all directions and kinds being found)
    function shownLines() {
        if (found == null) {
            return [];
        }
        const horizontal = $('grid-horiz-enable').checked,
            vertical = $('grid-vert-enable').checked,
            minor = $('grid-minor-enable').checked;
        return found.lines.filter((l) => (l.horizontal ? horizontal : vertical) &&
            (minor || l.kind !== 'minor'));
    }

    function removedLines() {
        return shownLines().filter((l) => !kept.has(l));
    }

    function detect() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        // the image as it is without the grid removal, also on screen while
        // the lines are outlined
        if (wpd.imageEdits.getEdits(false).grid != null) {
            wpd.imageEdits.showWithoutGrid();
            previewing = true;
        }
        const imageData = wpd.imageEdits.getImageWithoutGrid() || wpd.graphicsWidget.getImageData();
        const gd = gridData();
        const mask = gd.gridMask;
        const opts = {
            keepFrame: $('grid-keep-frame').checked
        };
        if (mask.pixels != null && mask.pixels.size > 0) {
            opts.box = {
                x0: mask.xmin,
                y0: mask.ymin,
                x1: mask.xmax + 1,
                y1: mask.ymax + 1
            };
        }
        if (gd.lineColor != null) {
            opts.color = gd.lineColor;
        }
        found = wpd.gridRemoval.detect(imageData, opts);
        kept = new Set();
        wpd.graphicsWidget.setRepainter(new wpd.GridLinesRepainter());
        wpd.graphicsWidget.setTool(new wpd.GridLinesTool());
        wpd.graphicsWidget.forceHandlerRepaint();
        showCounts();
    }

    // the checkboxes changed: show the lines they pick
    function changeOptions() {
        if (found == null) {
            return;
        }
        wpd.graphicsWidget.forceHandlerRepaint();
        showCounts();
    }

    // the shown line within reach (image px) of (x, y), or null
    function lineAt(x, y, reach) {
        let best = null,
            bestD = Infinity;
        for (const l of shownLines()) {
            const d = distanceTo(l, x, y);
            if (d != null && d - l.half < bestD) {
                bestD = d - l.half;
                best = l;
            }
        }
        return best != null && bestD <= reach ? best : null;
    }

    // a click: keep (or remove again) the shown line at (x, y)
    function toggleLineAt(x, y, reach) {
        const l = lineAt(x, y, reach);
        if (l == null) {
            return false;
        }
        if (kept.has(l)) {
            kept.delete(l);
        } else {
            kept.add(l);
        }
        wpd.graphicsWidget.forceHandlerRepaint();
        showCounts();
        return true;
    }

    // distance (image px) from (x, y) to line l inside the found box, or null
    function distanceTo(l, x, y) {
        const b = found.box;
        const u = l.horizontal ? x : y,
            v = l.horizontal ? y : x;
        const u0 = l.horizontal ? b.x0 : b.y0,
            u1 = l.horizontal ? b.x1 : b.y1;
        if (u < u0 - 2 || u > u1 + 2) {
            return null;
        }
        return Math.abs(v - (l.c + (u - (u0 + u1) / 2) * l.slope));
    }

    // a line's ends in image px, for drawing
    function endsOf(l) {
        const b = found.box;
        const u0 = l.horizontal ? b.x0 : b.y0,
            u1 = l.horizontal ? b.x1 : b.y1;
        const uc = (u0 + u1) / 2;
        return [u0, u1].map((u) => {
            const v = l.c + (u - uc) * l.slope;
            return l.horizontal ? {
                x: u,
                y: v
            } : {
                x: v,
                y: u
            };
        });
    }

    function apply() {
        if (found == null) {
            return;
        }
        const lines = removedLines();
        const size = wpd.graphicsWidget.getImageSize();
        const sets = wpd.gridRemoval.masks(size.width, size.height, found, lines);
        const before = wpd.imageEdits.getEdits(false).grid;
        const after = wpd.imageEdits.gridEdit(null, null, {
            sets: sets,
            colors: found.colors,
            paper: found.paper,
            lines: lines.length
        });
        previewing = false;
        found = null;
        kept = new Set();
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.imageEdits.setGridEdit(before, after);
        setStatus(after == null ? wpd.gettext('grid-none') :
            wpd.gettext('grid-removed').replace('{n}', lines.length));
        updateButtons();
    }

    // put the grid back (undoable)
    function reset() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        found = null;
        kept = new Set();
        previewing = false;
        const before = wpd.imageEdits.getEdits(false).grid;
        if (before != null) {
            wpd.imageEdits.setGridEdit(before, null);
        } else {
            wpd.imageEdits.show(true);
        }
        setStatus('');
        updateButtons();
    }

    // leaving the sidebar: a detection not applied is dropped and the image
    // shows its edits again
    function leave() {
        if (found != null || previewing) {
            found = null;
            kept = new Set();
            if (previewing) {
                previewing = false;
                wpd.imageEdits.show(true);
            }
        }
    }

    function showCounts() {
        const lines = shownLines();
        const removed = lines.length - [...kept].filter((l) => lines.includes(l)).length;
        if (found.lines.length === 0) {
            setStatus(wpd.gettext('grid-none-found'));
        } else {
            const major = lines.filter((l) => l.kind !== 'minor').length;
            const minor = lines.length - major;
            const parts = ['<span class="grid-swatch"></span>' + wpd.gettext('grid-major') + ' ' + major];
            if (minor > 0) {
                parts.push('<span class="grid-swatch grid-swatch-minor"></span>' + wpd.gettext('grid-minor') + ' ' + minor);
            }
            if (kept.size > 0) {
                parts.push('<span class="grid-swatch grid-swatch-kept"></span>' + wpd.gettext('grid-kept') + ' ' + kept.size);
            }
            setStatus(wpd.gettext('grid-found').replace('{n}', removed) + '<br>' + parts.join(' '), true);
        }
        updateButtons();
    }

    function setStatus(text, html) {
        const $status = $('grid-status');
        if (html) {
            $status.innerHTML = text;
        } else {
            $status.textContent = text;
        }
    }

    function updateButtons() {
        $('grid-apply').disabled = found == null || removedLines().length === 0;
        $('grid-reset').disabled = found == null && wpd.imageEdits.getEdits(false).grid == null;
    }

    // ------------------------------------------------------------ area

    function markBox() {
        wpd.graphicsWidget.setTool(new wpd.GridBoxTool());
    }

    function viewMask() {
        wpd.graphicsWidget.setTool(new wpd.GridViewMaskTool());
    }

    function clearMask() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        gridData().gridMask = {
            xmin: null,
            xmax: null,
            ymin: null,
            ymax: null,
            pixels: new Set()
        };
        wpd.graphicsWidget.resetData();
    }

    function grabMask() {
        // Mask is just a list of pixels with the yellow color in the data layer
        const ctx = wpd.graphicsWidget.getAllContexts();
        const imageSize = wpd.graphicsWidget.getImageSize();
        const maskDataPx = ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);
        const maskData = new Set();
        let mi = 0;
        const gd = gridData();

        for (let i = 0; i < maskDataPx.data.length; i += 4) {
            if (maskDataPx.data[i] === 255 && maskDataPx.data[i + 1] === 255 &&
                maskDataPx.data[i + 2] === 0) {

                maskData.add(i / 4);
                mi++;

                const x = parseInt((i / 4) % imageSize.width, 10);
                const y = parseInt((i / 4) / imageSize.width, 10);

                if (mi === 1) {
                    gd.gridMask.xmin = x;
                    gd.gridMask.xmax = x;
                    gd.gridMask.ymin = y;
                    gd.gridMask.ymax = y;
                } else {
                    gd.gridMask.xmin = Math.min(gd.gridMask.xmin, x);
                    gd.gridMask.xmax = Math.max(gd.gridMask.xmax, x);
                    gd.gridMask.ymin = Math.min(gd.gridMask.ymin, y);
                    gd.gridMask.ymax = Math.max(gd.gridMask.ymax, y);
                }
            }
        }
        gd.gridMask.pixels = maskData;
    }

    // ------------------------------------------------------------ color

    function showColor() {
        const color = gridData().lineColor;
        const $pick = $('grid-color-picker-button');
        $('grid-color-auto').classList.toggle('pressed-button', color == null);
        if (color != null) {
            $pick.style.backgroundColor = 'rgb(' + color[0] + ',' + color[1] + ',' + color[2] + ')';
            $pick.style.color = color[0] + color[1] + color[2] < 3 * 120 ? 'rgb(255,255,255)' : 'rgb(0,0,0)';
        } else {
            $pick.style.backgroundColor = '';
            $pick.style.color = '';
        }
    }

    function startColorPicker() {
        const gd = gridData();
        const start = gd.lineColor || (found && found.colors[0]) || [190, 190, 190];
        wpd.colorSelectionWidget.setParams({
            color: start,
            triggerElementId: 'grid-color-picker-button',
            parentElementId: 'grid-color-picker-container',
            setColorDelegate: function(col) {
                gd.lineColor = col;
                showColor();
            }
        });
        wpd.colorSelectionWidget.startPicker();
    }

    function autoColor() {
        gridData().lineColor = null;
        showColor();
        detect();
    }

    return {
        start: start,
        detect: detect,
        apply: apply,
        reset: reset,
        changeOptions: changeOptions,
        toggleLineAt: toggleLineAt,
        lineAt: lineAt,
        shownLines: shownLines,
        isKept: (l) => kept.has(l),
        endsOf: endsOf,
        getFound: () => found,
        markBox: markBox,
        clearMask: clearMask,
        viewMask: viewMask,
        grabMask: grabMask,
        startColorPicker: startColorPicker,
        autoColor: autoColor,
        leave: leave
    };
})();

wpd.tree.onLeave(() => wpd.gridDetection.leave());
