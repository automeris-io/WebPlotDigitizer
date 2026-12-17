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

// Tuning constants the extraction algorithms share (DOM-free). Only numbers
// used in more than one module with the same meaning are named here; a
// module's own thresholds stay next to the code that uses them.
// Loaded before the other core files (javascript/scripts.json).
wpd.tuning = Object.freeze({
    // RGB distance of a series' pixels from its color when none is given
    // (ink check, feature snap, bar finder, radar vertices)
    colorDistance: 60,
    // ΔE (CIELAB) from the paper under which a color is the paper (box and
    // pie finders)
    paperDeltaE: 12,
    // ΔE from the paper at which ink counts with full strength; weaker ink
    // (anti-aliased edges) in proportion (error bar and box finders)
    fullInkDeltaE: 60,
    // the median absolute deviation times this estimates a normal
    // distribution's standard deviation (robust scales: Huber fit, pie rim)
    madToSigma: 1.4826
});
