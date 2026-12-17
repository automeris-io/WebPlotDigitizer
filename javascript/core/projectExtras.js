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

// The parts of a project saved beside its axes, datasets and measurements,
// in the "misc" object of wpd.json (image edits, annotations, canvases...).
// Each part registers how it is saved and loaded:
//
//   wpd.projectExtras.register({
//       name: 'annotations',          // for messages
//       label: () => wpd.gettext(...), // the same, for people
//       order: 20,                    // load order (lower first)
//       save: () => ({annotations: ..., annotationAssets: ...}),  // misc keys
//       load: (misc) => {...},        // may return a Promise
//       clear: () => {...}            // new files opened: nothing kept
//   });
//
// save() gives the misc keys it writes (null values are left out); load()
// reads them from misc ({} when the project has none) and runs for every
// project, so a part resets itself when its keys are missing. DOM-free.
wpd.projectExtras = (function() {
    const parts = [];

    function register(part) {
        const i = parts.findIndex(p => p.name === part.name);
        if (i >= 0) {
            parts.splice(i, 1);
        }
        parts.push(part);
        parts.sort((a, b) => (a.order || 0) - (b.order || 0));
    }

    function list() {
        return parts.slice();
    }

    // the misc keys of every part, added to misc (a new object if null);
    // returns misc, or null when nothing is saved
    function saveInto(misc) {
        let out = misc;
        for (const part of parts) {
            const saved = part.save();
            for (const key in saved || {}) {
                if (saved[key] != null) {
                    out = out || {};
                    out[key] = saved[key];
                }
            }
        }
        return out;
    }

    // Load every part, in order, from misc. A part that fails doesn't stop
    // the others: resolves to the failures, [{part, error}].
    async function loadFrom(misc) {
        const failures = [];
        for (const part of parts) {
            try {
                await part.load(misc || {});
            } catch (error) {
                failures.push({
                    part: part,
                    error: error
                });
            }
        }
        return failures;
    }

    // new files are opened (a new project): every part forgets its state
    function clearAll() {
        for (const part of parts) {
            if (part.clear) {
                part.clear();
            }
        }
    }

    return {
        register: register,
        list: list,
        saveInto: saveInto,
        loadFrom: loadFrom,
        clearAll: clearAll
    };
})();
