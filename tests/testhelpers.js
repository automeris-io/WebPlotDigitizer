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

var wpdtest = {};

// Newer headless Chrome fires a real `beforeunload` on the test page while the
// browser process is torn down after a successful singleRun. Karma's client
// (context.js) treats any beforeunload as "full page reload" and reports a
// false error even though all tests already passed (karma-runner/karma#3887).
// Clearing the handler once QUnit reports completion avoids that false
// positive while still catching genuine reloads that happen mid-run.
QUnit.done(() => {
    window.onbeforeunload = null;
});

wpdtest.fetchBlob = async function(filename) {
    const resp = await fetch(filename);
    return resp.blob();
};

wpdtest.fetchJSON = async function(filename) {
    const resp = await fetch(filename);
    return resp.json();
};

wpdtest.loadPlotData = async function(filename) {
    const resp = await fetch(filename);
    const data = await resp.json();
    // First, just deserialize JSON data from the file
    const plotData = new wpd.PlotData();
    if (!plotData.deserialize(data)) {
        throw new Error("error deserializing data!");
    }

    // Second, serialize then deserialize the same data. This helps testing if we're serializing the same information we're deserializing.
    const plotData2 = new wpd.PlotData();
    if (!plotData2.deserialize(plotData.serialize())) {
        throw new Error("error deserializing data!");
    }
    return {
        plotData,
        plotData2
    };
};

wpdtest.matCompare = function(mat1, mat2, eps) {
    if (mat1 == null || mat2 == null) {
        return false;
    }
    if (mat1.length != mat2.length) {
        return false;
    }
    const rows = mat1.length;
    const cols = mat2.length;
    for (let rowIdx = 0; rowIdx < rows; rowIdx++) {

        if (mat1[rowIdx].length != mat2[rowIdx].length) {
            return false;
        }

        for (let colIdx = 0; colIdx < cols; colIdx++) {
            if (Math.abs(mat1[rowIdx][colIdx] - mat2[rowIdx][colIdx]) > eps) {
                return false;
            }
        }
    }
    return true;
};

wpdtest.vecCompare = function(vec1, vec2, eps) {
    if (vec1 == null || vec2 == null) {
        return false;
    }
    if (vec1.length != vec2.length) {
        return false;
    }
    for (let vIdx = 0; vIdx < vec1.length; vIdx++) {
        if (Math.abs(vec1[vIdx] - vec2[vIdx]) > eps) {
            return false;
        }
    }
    return true;
};
