/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This file is part of WebPlotDigitizer.

    WebPlotDigitizer is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    WebPlotDigitizer is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with WebPlotDigitizer.  If not, see <http://www.gnu.org/licenses/>.
*/

var wpd = wpd || {};

// Snap on click: clicks of tools that place points (calibration, Add Point,
// Add Measurement) land on the marker center, line, crossing, edge or corner
// under the cursor (wpd.featureSnap), within a few screen pixels. A ring
// previews where the click will land; Alt clicks exactly. On by default, the
// choice is kept between sessions (magnet button in the top toolbar).
wpd.clickSnap = (function() {
    const storageKey = 'wpd.snapClicks';
    const radiusScreenPx = 8;
    let on = null;
    let $ring = null;
    let pending = null;

    function isOn() {
        if (on == null) {
            on = true;
            try {
                on = window.localStorage.getItem(storageKey) !== 'off';
            } catch (e) {}
        }
        return on;
    }

    function setOn(value) {
        on = !!value;
        try {
            window.localStorage.setItem(storageKey, on ? 'on' : 'off');
        } catch (e) {}
        if (!on) {
            hidePreview();
        }
        syncButton();
    }

    function toggle() {
        setOn(!isOn());
    }

    // the toolbar button shows pressed while snapping is on
    function syncButton() {
        const $btn = document.getElementById('snap-clicks-btn');
        if ($btn != null) {
            $btn.classList.toggle('pressed-button', isOn());
        }
    }

    // does the active tool want its clicks snapped
    function wants(tool) {
        if (tool == null || tool.snapsClicks == null) {
            return false;
        }
        return typeof tool.snapsClicks === 'function' ? tool.snapsClicks() : !!tool.snapsClicks;
    }

    // the snapped image position for a click (or move) at imagePos, or null
    function find(ev, imagePos) {
        if (!isOn() || (ev && ev.altKey)) {
            return null;
        }
        const gw = wpd.graphicsWidget;
        const imageData = gw.getImageData();
        if (imageData == null || imagePos == null) {
            return null;
        }
        // the radius in image pixels
        const a = gw.screenToImagePx(0, 0),
            b = gw.screenToImagePx(radiusScreenPx, 0);
        const radius = Math.min(24, Math.max(3, Math.hypot(b.x - a.x, b.y - a.y)));
        return wpd.featureSnap.snap(imageData, imagePos.x, imagePos.y, {
            radius: radius
        });
    }

    function ring() {
        if ($ring == null) {
            const $canvasDiv = document.getElementById('canvasDiv');
            if ($canvasDiv == null) {
                return null;
            }
            $ring = document.createElement('div');
            $ring.id = 'click-snap-ring';
            $ring.hidden = true;
            $canvasDiv.appendChild($ring);
        }
        return $ring;
    }

    // show the ring where a click at imagePos would land (once per frame)
    function preview(ev, imagePos) {
        const alt = ev && ev.altKey;
        if (pending == null) {
            window.requestAnimationFrame(() => {
                const p = pending;
                pending = null;
                if (p == null) {
                    return; // the pointer left meanwhile
                }
                const tool = wpd.graphicsWidget.getActiveTool();
                const s = wants(tool) ? find({
                    altKey: p.alt
                }, p.imagePos) : null;
                showAt(s);
            });
        }
        pending = {
            imagePos: imagePos,
            alt: alt
        };
    }

    function showAt(s) {
        const $r = ring();
        if ($r == null) {
            return;
        }
        if (s == null) {
            $r.hidden = true;
            return;
        }
        const sp = wpd.graphicsWidget.imageToScreenPx(s.x, s.y);
        $r.style.left = sp.x + 'px';
        $r.style.top = sp.y + 'px';
        $r.dataset.kind = s.kind;
        $r.hidden = false;
    }

    function hidePreview() {
        pending = null;
        if ($ring != null) {
            $ring.hidden = true;
        }
    }

    return {
        isOn: isOn,
        setOn: setOn,
        toggle: toggle,
        syncButton: syncButton,
        wants: wants,
        find: find,
        preview: preview,
        hidePreview: hidePreview
    };
})();
