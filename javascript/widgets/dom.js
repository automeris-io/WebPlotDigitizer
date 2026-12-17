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

// Small DOM helpers for the sidebars and popups.
wpd.dom = (function() {
    function byId(id) {
        return document.getElementById(id);
    }

    // a field's value: checked for a checkbox, else its value
    function fieldValue($el) {
        return $el.type === 'checkbox' ? $el.checked : $el.value;
    }

    // the values of the fields prefix + name, as {name: value}
    function readFields(prefix, names) {
        const out = {};
        for (const name of names) {
            out[name] = fieldValue(byId(prefix + name));
        }
        return out;
    }

    // sets the fields prefix + name from {name: value} (checkboxes: checked)
    function writeFields(prefix, values) {
        for (const [name, value] of Object.entries(values)) {
            const $el = byId(prefix + name);
            if ($el.type === 'checkbox') {
                $el.checked = !!value;
            } else {
                $el.value = value;
            }
        }
    }

    // a list typed in a field (comma, semicolon or newline separated), the
    // items trimmed, empty ones left out
    function listOf(text) {
        return String(text).split(/[,;\n]/).map(c => c.trim()).filter(c => c !== '');
    }

    return {
        byId: byId,
        readFields: readFields,
        writeFields: writeFields,
        listOf: listOf
    };
})();
