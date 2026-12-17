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

// The automatic extraction algorithms, each registered in its own file:
//   key: its value in the Algorithm menu
//   type: its saved name (algoType in the project)
//   label: the i18n key of its name in the menu
//   cls: the class (constructed with no arguments)
//   order: its place in the menu
//   applies(axes): offered for these axes
//   only: the one algorithm for the axes it applies to (pie, radar)
//   check: what the quality check after a run checks its points as
//     ('line', 'markers'; null: no check)
// Two keys can share a class (Bar Extraction on bar axes, Histogram on XY
// axes); the one that applies to the axes names a run of it.
wpd.extractionAlgorithms = (function() {
    const list = [];

    function register(spec) {
        list.push(Object.assign({
            applies: () => true,
            only: false,
            check: 'line'
        }, spec));
        list.sort((a, b) => a.order - b.order);
    }

    // the algorithms offered for an axes, in menu order
    function forAxes(axes) {
        const offered = list.filter(a => a.applies(axes));
        const only = offered.filter(a => a.only);
        return only.length ? only.slice(0, 1) : offered.filter(a => !a.only);
    }

    function byKey(key) {
        return list.find(a => a.key === key) || null;
    }

    // the saved name in a project (the first registered for it)
    function byType(type) {
        return list.find(a => a.type === type) || null;
    }

    // the entry of an algorithm object (on these axes, when two keys share
    // its class)
    function of(algo, axes) {
        if (algo == null) {
            return null;
        }
        const same = list.filter(a => a.cls() === algo.constructor);
        return same.find(a => axes == null || a.applies(axes)) || same[0] || null;
    }

    function create(key) {
        const a = byKey(key);
        return a ? new(a.cls())() : null;
    }

    return {
        register: register,
        list: () => list.slice(),
        forAxes: forAxes,
        byKey: byKey,
        byType: byType,
        of: of,
        create: create
    };
})();
