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

wpd.utils = (function() {
    function toggleElementsDisplay(elements, hide) {
        for (const $el of elements) $el.hidden = hide;
    }

    function addToCollection(collection, key, objects) {
        if (!collection[key]) {
            collection[key] = [];
        }
        Array.prototype.push.apply(collection[key], objects);
    }

    function deleteFromCollection(collection, key, objects) {
        if (!collection[key]) return;
        objects.forEach(object => {
            const index = collection[key].indexOf(object);
            if (index > -1) {
                collection[key].splice(index, 1);
            }
        });
    }

    function invertObject(object) {
        const map = {};
        Object.entries(object).forEach(([index, collection]) => {
            collection.forEach(item => map[item.name] = parseInt(index, 10));
        });
        return map;
    }

    function filterCollection(collection, key, objects) {
        let filtered = [];
        if (collection[key]) {
            filtered = objects.filter(object => {
                return collection[key].indexOf(object) > -1;
            });
        }
        return filtered;
    }

    function findKey(collection, object) {
        for (const key in collection) {
            if (collection[key].indexOf(object) > -1) {
                return parseInt(key, 10);
            }
        }
    }

    function createOptionsHTML(labels, values, selectedValue) {
        if (labels.length !== values.length) {
            console.error('labels and values length mismatch');
        }

        let optionsHTML = '';
        for (let i = 0; i < labels.length; i++) {
            optionsHTML += '<option value="' + escapeHTML(values[i]) + '"';
            if (values[i] === selectedValue) optionsHTML += ' selected';
            optionsHTML += '>' + escapeHTML(labels[i]) + '</option>';
        }
        return optionsHTML;
    }

    // Escape text (e.g. a user-chosen dataset or axes name) before putting it
    // into HTML, so characters like < " & display as typed instead of
    // breaking the markup.
    function escapeHTML(value) {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function integerRange(count, start = 0) {
        return Array.apply(null, Array(count)).map((_, i) => i + start);
    }

    function isInteger(value) {
        return /^-?[1-9]\d*$|^0$/.test(value);
    }

    function toSentenceCase(string) {
        return string.charAt(0).toUpperCase() + string.substr(1).toLowerCase();
    }

    // For a list of items that may share names (e.g. datasets or axes),
    // return an array of short disambiguating hints (null for unique names).
    // When duplicates have distinct details (such as their axes name or type),
    // the detail alone is used; otherwise colliding entries are numbered.
    function disambiguateHints(items, getName, getDetail) {
        const nameCounts = new Map();
        for (const item of items) {
            const name = getName(item);
            nameCounts.set(name, (nameCounts.get(name) || 0) + 1);
        }

        const detailsByName = new Map();
        for (const item of items) {
            const name = getName(item);
            if (nameCounts.get(name) <= 1) {
                continue;
            }
            const detail = getDetail ? (getDetail(item) || '') : '';
            if (!detailsByName.has(name)) {
                detailsByName.set(name, new Map());
            }
            const detailCounts = detailsByName.get(name);
            detailCounts.set(detail, (detailCounts.get(detail) || 0) + 1);
        }

        const seen = new Map();
        return items.map((item) => {
            const name = getName(item);
            if (nameCounts.get(name) <= 1) {
                return null;
            }
            const detail = getDetail ? (getDetail(item) || '') : '';
            const detailCounts = detailsByName.get(name);
            if (detail && detailCounts.get(detail) === 1) {
                return detail;
            }
            const key = name + '\0' + detail;
            const k = (seen.get(key) || 0) + 1;
            seen.set(key, k);
            return detail ? `${detail} #${k}` : `#${k}`;
        });
    }

    // Disambiguating hints for a list of axes (null for unique names, type
    // name when duplicates have different types, otherwise #1, #2, ...).
    function axesDisambiguationHints(axesList) {
        const typesByName = new Map();
        for (const ax of axesList) {
            if (!typesByName.has(ax.name)) {
                typesByName.set(ax.name, new Set());
            }
            typesByName.get(ax.name).add(ax.constructor.typeName || '');
        }
        return disambiguateHints(axesList, ax => ax.name, ax =>
            typesByName.get(ax.name).size > 1 ? ax.constructor.typeName : '');
    }

    return {
        addToCollection: addToCollection,
        axesDisambiguationHints: axesDisambiguationHints,
        createOptionsHTML: createOptionsHTML,
        disambiguateHints: disambiguateHints,
        escapeHTML: escapeHTML,
        deleteFromCollection: deleteFromCollection,
        filterCollection: filterCollection,
        findKey: findKey,
        integerRange: integerRange,
        invertObject: invertObject,
        isInteger: isInteger,
        toggleElementsDisplay: toggleElementsDisplay,
        toSentenceCase: toSentenceCase
    };
})();
