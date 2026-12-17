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

// The registry of automatic extraction algorithms (A1).
QUnit.module("Extraction algorithms");

const menuFor = (axes) => wpd.extractionAlgorithms.forAxes(axes).map(a => a.key);

QUnit.test("the menu for each axes type (as before the registry)", (assert) => {
    assert.deepEqual(menuFor(new wpd.XYAxes()), ['averagingWindow', 'templateMatcher', 'XStepWithInterpolation', 'XStep',
        'CustomIndependents', 'blobDetector', 'markerFinder', 'histogram', 'areaFill', 'heatmap'
    ]);
    assert.deepEqual(menuFor(new wpd.BarAxes()), ['barExtraction', 'templateMatcher']);
    assert.deepEqual(menuFor(new wpd.ImageAxes()), ['averagingWindow', 'templateMatcher', 'blobDetector', 'markerFinder', 'heatmap']);
    assert.deepEqual(menuFor(new wpd.MapAxes()), ['averagingWindow', 'templateMatcher', 'blobDetector', 'markerFinder', 'heatmap']);
    assert.deepEqual(menuFor(new wpd.PolarAxes()), ['averagingWindow', 'templateMatcher', 'blobDetector', 'markerFinder']);
    assert.deepEqual(menuFor(new wpd.PieAxes()), ['pieWedges'], "pie: its own only");
    assert.deepEqual(menuFor(new wpd.RadarAxes()), ['radar'], "radar: its own only");
});

QUnit.test("every algorithm: created by key, found by its saved type", (assert) => {
    for (const a of wpd.extractionAlgorithms.list()) {
        const algo = wpd.extractionAlgorithms.create(a.key);
        assert.ok(algo instanceof a.cls(), a.key);
        assert.ok(wpd.extractionAlgorithms.byType(a.type).cls() === a.cls(), a.type);
    }
    assert.strictEqual(wpd.extractionAlgorithms.create('nope'), null);
    assert.strictEqual(wpd.extractionAlgorithms.byType('NopeAlgo'), null);
});

QUnit.test("of: a shared class named by the axes", (assert) => {
    const bars = new wpd.BarExtractionAlgo();
    assert.equal(wpd.extractionAlgorithms.of(bars, new wpd.BarAxes()).key, 'barExtraction');
    assert.equal(wpd.extractionAlgorithms.of(bars, new wpd.XYAxes()).key, 'histogram');
    assert.equal(wpd.extractionAlgorithms.of(new wpd.MarkerFinderAlgo()).check, 'markers');
    assert.equal(wpd.extractionAlgorithms.of(new wpd.AreaFillAlgo()).check, null);
    assert.strictEqual(wpd.extractionAlgorithms.of(null), null);
});

QUnit.test("a project's algorithm: by its saved type; an unknown one is left out", (assert) => {
    const ad = new wpd.AutoDetectionData();
    const algo = new wpd.AveragingWindowWithStepSizeAlgo();
    algo.setParams({
        xmin: 0,
        xmax: 10,
        delx: 0.5,
        lineWidth: 3,
        ymin: 0,
        ymax: 5
    });
    algo._wasRun = true;
    ad.algorithm = algo;
    ad.fgColor = [0, 0, 255];
    const json = ad.serialize();
    const back = new wpd.AutoDetectionData();
    back.deserialize(json);
    assert.ok(back.algorithm instanceof wpd.AveragingWindowWithStepSizeAlgo);
    assert.deepEqual(back.algorithm.getParams(), algo.getParams());
    json.algorithm.algoType = 'NopeAlgo';
    const unknown = new wpd.AutoDetectionData();
    unknown.deserialize(json);
    assert.strictEqual(unknown.algorithm, null);
});
