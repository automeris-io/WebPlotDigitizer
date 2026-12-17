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

// The base class of the tools that handle the canvas
// (wpd.graphicsWidget.setTool). Every hook is optional; the graphics
// widget calls them on the active tool:
//
//   onAttach()                   set as the active tool (press its button)
//   onRemove()                   replaced or removed (unpress, clean up)
//   onMouseClick(ev, pos, imagePos)
//   onMouseDown(ev, pos, imagePos)
//   onMouseUp(ev, pos, imagePos)
//   onMouseMove(ev, pos, imagePos)
//   onMouseOut(ev, pos, imagePos)
//   onDocumentMouseUp(ev, pos, imagePos)   released anywhere (drags)
//   onKeyDown(ev)                keys, wherever the focus is except fields,
//                                popups and Enter/Space on buttons
//   onRedraw()                   the canvas was redrawn (zoom, scroll)
//
// pos is in screen pixels of the canvas, imagePos in image pixels (for
// clicks and moves of a tool that snapsClicks, on the feature under the
// cursor unless Alt is held). Two properties, read when needed:
//
//   handlesModifierKeys  true: Ctrl/Cmd keys reach onKeyDown (else they are
//                        left to the browser)
//   snapsClicks          true: clicks snap to features (wpd.clickSnap)
//
// Tolerances and nudges in screen pixels: wpd.toolUtils.
wpd.Tool = class {
    get handlesModifierKeys() {
        return false;
    }

    get snapsClicks() {
        return false;
    }

    onAttach() {}
    onRemove() {}
    onMouseClick(ev, pos, imagePos) {}
    onMouseDown(ev, pos, imagePos) {}
    onMouseUp(ev, pos, imagePos) {}
    onMouseMove(ev, pos, imagePos) {}
    onMouseOut(ev, pos, imagePos) {}
    onDocumentMouseUp(ev, pos, imagePos) {}
    onKeyDown(ev) {}
    onRedraw() {}
};

wpd.toolUtils = {
    // image pixels for `px` screen (CSS) pixels at the current zoom
    reach(px) {
        return px * (window.devicePixelRatio || 1) / wpd.graphicsWidget.getZoomRatio();
    },

    // An image position (x, y) moved by an arrow key in the direction it
    // shows on screen (the view may be rotated): half a screen pixel, 5 with
    // Shift. {x, y}, or null if ev is no arrow key.
    nudge(ev, x, y) {
        const step = (ev.shiftKey === true ? 5 : 0.5) / wpd.graphicsWidget.getZoomRatio();
        const rotation = wpd.graphicsWidget.getRotation();
        const p = wpd.graphicsWidget.getRotatedCoordinates(0, rotation, x, y);
        if (wpd.keyCodes.isUp(ev.keyCode)) {
            p.y -= step;
        } else if (wpd.keyCodes.isDown(ev.keyCode)) {
            p.y += step;
        } else if (wpd.keyCodes.isLeft(ev.keyCode)) {
            p.x -= step;
        } else if (wpd.keyCodes.isRight(ev.keyCode)) {
            p.x += step;
        } else {
            return null;
        }
        return wpd.graphicsWidget.getRotatedCoordinates(rotation, 0, p.x, p.y);
    }
};
