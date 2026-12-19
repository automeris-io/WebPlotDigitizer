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

// Calibration values read from the tick labels (wpd.labelReader.near): when a
// calibration point is placed or moved, the label next to it fills the
// point's value field, only when read with high confidence (0.9) and only a
// field not typed in during this calibration. A filled field is tinted and
// marked with an icon until it is edited. On/off with the "Read values from
// tick labels" checkbox (kept in localStorage).
wpd.tickLabelFill = (function() {
    const storageKey = 'wpd.readTickLabels';
    const MIN_CONFIDENCE = 0.9;
    // the calibration under way: {prefix, initial: {field: value}, typed: Set, filled: Set}
    let state = null;

    function isOn() {
        try {
            return window.localStorage.getItem(storageKey) !== 'off';
        } catch (e) {
            return true;
        }
    }

    // the checkbox (id) changed
    function toggled(id) {
        const on = document.getElementById(id).checked;
        try {
            window.localStorage.setItem(storageKey, on ? 'on' : 'off');
        } catch (e) {
            // private mode: on for this page only
        }
        syncToggles();
    }

    function syncToggles() {
        document.querySelectorAll('.read-tick-labels').forEach((el) => {
            el.checked = isOn();
        });
    }

    // A new calibration with value fields prefix + name (fields: names);
    // editing: nothing is filled
    function start(prefix, fields, editing) {
        syncToggles();
        clearMarks(prefix, fields);
        if (editing) {
            state = null;
            return;
        }
        state = {
            prefix: prefix,
            initial: {},
            typed: new Set(),
            filled: new Set()
        };
        for (const f of fields) {
            const el = document.getElementById(prefix + f);
            if (el == null) {
                continue;
            }
            state.initial[f] = el.value;
            if (!el.dataset.tickLabelWatch) {
                el.dataset.tickLabelWatch = '1';
                el.addEventListener('input', () => typedIn(prefix, el.id.slice(prefix.length)));
            }
        }
    }

    function typedIn(prefix, field) {
        if (state != null && state.prefix === prefix) {
            state.typed.add(field);
            state.filled.delete(field);
        }
        mark(prefix + field, false);
    }

    // A calibration point at image (x, y) whose label is side ('below' or
    // 'left') of it gives field its value. Returns the value filled, or null.
    function fill(prefix, field, x, y, side) {
        if (state == null || state.prefix !== prefix || !isOn() || state.typed.has(field)) {
            return null;
        }
        const el = document.getElementById(prefix + field);
        const imageData = wpd.graphicsWidget.getImageData();
        if (el == null || imageData == null) {
            return null;
        }
        let r = null;
        try {
            r = wpd.labelReader.near(imageData, x, y, side);
        } catch (e) {
            console.error(e);
        }
        if (r != null && r.value != null && r.confidence >= MIN_CONFIDENCE) {
            el.value = String(+r.value.toPrecision(12));
            state.filled.add(field);
            mark(el.id, true);
            return r.value;
        }
        // a value filled from where the point was before goes
        if (state.filled.has(field)) {
            el.value = state.initial[field];
            state.filled.delete(field);
            mark(el.id, false);
        }
        return null;
    }

    function mark(id, on) {
        const el = document.getElementById(id);
        if (el == null) {
            return;
        }
        el.classList.toggle('label-read', on);
        const icon = document.getElementById(id + '-read');
        if (icon != null) {
            icon.hidden = !on;
        }
    }

    function clearMarks(prefix, fields) {
        fields.forEach((f) => mark(prefix + f, false));
    }

    return {
        start: start,
        fill: fill,
        toggled: toggled,
        isOn: isOn
    };
})();
