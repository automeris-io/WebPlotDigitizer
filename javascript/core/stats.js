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

// Small order statistics shared by the extraction algorithms (DOM-free).
// Loaded before the other core files (javascript/scripts.json).
wpd.stats = (function() {

    // The sorted copy of an array or typed array (ascending, numeric).
    function sorted(values) {
        return Array.prototype.slice.call(values).sort((a, b) => a - b);
    }

    // The median of `values` (an array or typed array; not changed).
    // opts.upper: for an even count, the upper of the two middle values
    // (sorted[n >> 1]) instead of their mean; opts.empty: the result for no
    // values (NaN unless given, also when given as undefined).
    function median(values, opts) {
        const s = sorted(values);
        const n = s.length;
        if (n === 0) {
            return opts && 'empty' in opts ? opts.empty : NaN;
        }
        const m = n >> 1;
        if (n % 2 || (opts && opts.upper)) {
            return s[m];
        }
        return (s[m - 1] + s[m]) / 2;
    }

    // The q-quantile (0..1) of `values` by rank: sorted[floor(q * n)]
    // (clamped to the last), so quantile(v, 0.5) is the upper median.
    // opts.empty as for median.
    function quantile(values, q, opts) {
        const s = sorted(values);
        const n = s.length;
        if (n === 0) {
            return opts && 'empty' in opts ? opts.empty : NaN;
        }
        return s[Math.max(0, Math.min(n - 1, Math.floor(q * n)))];
    }

    return {
        median: median,
        quantile: quantile
    };
})();
