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

QUnit.module("Duplicate dataset names", {
    beforeEach: () => {
        wpd.appData.reset();
    },
    afterEach: () => {
        wpd.appData.reset();
        sinon.restore();
    }
});

function makeXYAxes(name) {
    const calib = new wpd.Calibration(2);
    calib.addPoint(0, 100, "0", "0");
    calib.addPoint(100, 100, "10", "0");
    calib.addPoint(0, 100, "0", "0");
    calib.addPoint(0, 0, "0", "10");
    const axes = new wpd.XYAxes();
    axes.name = name;
    axes.calibrate(calib, false, false);
    return axes;
}

QUnit.test("TreeWidget distinguishes duplicate item labels by object identity", (assert) => {
    const $elem = document.createElement("div");
    document.body.appendChild($elem);
    try {
        const tree = new wpd.TreeWidget($elem);
        const ds1 = new wpd.Dataset();
        ds1.name = "'08";
        ds1.colorRGB = new wpd.Color(200, 0, 0);
        const ds2 = new wpd.Dataset();
        ds2.name = "'08";
        ds2.colorRGB = new wpd.Color(0, 0, 200);

        tree.render([{
            "Datasets": [{
                label: ds1.name,
                color: ds1.colorRGB,
                data: ds1,
                hint: "Panel 2",
                title: "'08 (Panel 2)"
            }, {
                label: ds2.name,
                color: ds2.colorRGB,
                data: ds2,
                hint: "Panel 3",
                title: "'08 (Panel 3)"
            }]
        }], {});

        const $items = $elem.querySelectorAll(".tree-item");
        assert.equal($items.length, 2, "both items rendered");
        assert.equal($items[0].querySelector(".tree-item-icon").style.backgroundColor, "rgb(200, 0, 0)",
            "first item keeps its own swatch color");
        assert.equal($items[1].querySelector(".tree-item-icon").style.backgroundColor, "rgb(0, 0, 200)",
            "second item keeps its own swatch color");
        assert.equal($items[0].querySelector(".tree-item-hint").textContent, " (Panel 2)",
            "first item shows axes hint");
        assert.equal($items[1].querySelector(".tree-item-hint").textContent, " (Panel 3)",
            "second item shows axes hint");

        let selected = null;
        tree.onItemSelection((el, path, suppress, data) => {
            selected = {
                el,
                path,
                suppress,
                data
            };
        });

        // clicking the second item's label, icon, or hint selects ds2
        $items[1].click();
        assert.strictEqual(selected.data, ds2, "clicking second item selects ds2");
        assert.strictEqual(tree.getSelectedData(), ds2);

        $items[0].querySelector(".tree-item-icon").click();
        assert.strictEqual(selected.data, ds1, "clicking color swatch selects ds1");

        $items[1].querySelector(".tree-item-hint").click();
        assert.strictEqual(selected.data, ds2, "clicking hint span selects ds2");

        // selectData selects the exact item even when paths collide
        assert.true(tree.selectData(ds2, true));
        assert.strictEqual(selected.data, ds2);
        assert.true(selected.suppress);
        assert.true($items[1].classList.contains("tree-selected"));
        assert.false($items[0].classList.contains("tree-selected"));
    } finally {
        document.body.removeChild($elem);
    }
});

QUnit.test("dataExport disambiguates duplicate dataset names while leaving unique ones intact", (assert) => {
    const plotData = wpd.appData.getPlotData();
    const ax1 = makeXYAxes("Panel 1");
    const ax2 = makeXYAxes("Panel 2");
    const ax3 = makeXYAxes("Panel 3");
    plotData.addAxes(ax1);
    plotData.addAxes(ax2);
    plotData.addAxes(ax3);

    const uniqueDs = new wpd.Dataset();
    uniqueDs.name = "JOLTS";
    uniqueDs.addPixel(10, 90);
    plotData.addDataset(uniqueDs);
    plotData.setAxesForDataset(uniqueDs, ax1);

    const dup1 = new wpd.Dataset();
    dup1.name = "'08";
    dup1.addPixel(20, 80);
    plotData.addDataset(dup1);
    plotData.setAxesForDataset(dup1, ax2);

    const dup2 = new wpd.Dataset();
    dup2.name = "'08";
    dup2.addPixel(30, 70);
    plotData.addDataset(dup2);
    plotData.setAxesForDataset(dup2, ax3);

    const dup3 = new wpd.Dataset();
    dup3.name = "'08";
    dup3.addPixel(40, 60);
    plotData.addDataset(dup3);
    plotData.setAxesForDataset(dup3, ax3);

    const literal = new wpd.Dataset();
    literal.name = "'08 (Panel 2)";
    literal.addPixel(50, 50);
    plotData.addDataset(literal);
    plotData.setAxesForDataset(literal, ax2);

    const tables = wpd.dataExport.getDatasetTables();
    assert.deepEqual(tables.map(t => t.name), [
        "JOLTS",
        "'08 (Panel 2) (2)",
        "'08 (Panel 3)",
        "'08 (Panel 3) (2)",
        "'08 (Panel 2)"
    ], "unique names kept verbatim and duplicates disambiguated without colliding");
});

QUnit.test("PlotData.serialize preserves file/page metadata for duplicate dataset names", (assert) => {
    const plotData = new wpd.PlotData();
    const ax1 = makeXYAxes("Panel 2");
    const ax2 = makeXYAxes("Panel 3");
    plotData.addAxes(ax1);
    plotData.addAxes(ax2);

    const ds1 = new wpd.Dataset();
    ds1.name = "'08";
    ds1.addPixel(10, 90);
    plotData.addDataset(ds1);
    plotData.setAxesForDataset(ds1, ax1);

    const ds2 = new wpd.Dataset();
    ds2.name = "'08";
    ds2.addPixel(40, 60);
    plotData.addDataset(ds2);
    plotData.setAxesForDataset(ds2, ax2);

    const saved = plotData.serialize({
        file: {
            axes: {
                "Panel 2": 0,
                "Panel 3": 1
            },
            datasets: [0, 1],
            measurements: []
        },
        page: {
            axes: {
                "Panel 2": 1,
                "Panel 3": 2
            },
            datasets: [1, 2],
            measurements: []
        }
    });

    assert.equal(saved.datasetColl[0].file, 0, "first duplicate keeps file 0");
    assert.equal(saved.datasetColl[1].file, 1, "second duplicate keeps file 1");
    assert.equal(saved.datasetColl[0].page, 1, "first duplicate keeps page 1");
    assert.equal(saved.datasetColl[1].page, 2, "second duplicate keeps page 2");

    // round-trip deserialize keeps both datasets in their distinct file/page buckets
    const reloaded = new wpd.PlotData();
    const meta = reloaded.deserialize(saved);
    assert.equal(reloaded.getDatasetCount(), 2);
    assert.equal(meta.file.datasets[0].length, 1);
    assert.equal(meta.file.datasets[1].length, 1);
    assert.strictEqual(reloaded.getAxesForDataset(meta.file.datasets[0][0]).name, "Panel 2");
    assert.strictEqual(reloaded.getAxesForDataset(meta.file.datasets[1][0]).name, "Panel 3");

    // legacy name-keyed metadata still works for backward compatibility
    const legacySaved = plotData.serialize({
        file: {
            axes: {
                "Panel 2": 0
            },
            datasets: {
                "'08": 0
            },
            measurements: []
        }
    });
    assert.equal(legacySaved.datasetColl[0].file, 0);
    assert.equal(legacySaved.axesColl[0].file, 0);
});

QUnit.test("PlotData preserves duplicate axes names across files/pages and matches datasets to their own axes", (assert) => {
    const plotData = new wpd.PlotData();
    const axFile0 = makeXYAxes("XY");
    // distinct calibration on file 1 so we can verify datasets bind to the right axes
    const calib1 = new wpd.Calibration(2);
    calib1.addPoint(0, 100, "0", "0");
    calib1.addPoint(100, 100, "100", "0");
    calib1.addPoint(0, 100, "0", "0");
    calib1.addPoint(0, 0, "0", "100");
    const axFile1 = new wpd.XYAxes();
    axFile1.name = "XY";
    axFile1.calibrate(calib1, false, false);
    plotData.addAxes(axFile0);
    plotData.addAxes(axFile1);

    const ds0 = new wpd.Dataset();
    ds0.name = "Series";
    ds0.addPixel(50, 50);
    plotData.addDataset(ds0);
    plotData.setAxesForDataset(ds0, axFile0);

    const ds1 = new wpd.Dataset();
    ds1.name = "Series";
    ds1.addPixel(50, 50);
    plotData.addDataset(ds1);
    plotData.setAxesForDataset(ds1, axFile1);

    const saved = plotData.serialize({
        file: {
            axes: [0, 1],
            datasets: [0, 1],
            measurements: []
        },
        page: {
            axes: [1, 2],
            datasets: [1, 2],
            measurements: []
        }
    });

    assert.equal(saved.axesColl[0].file, 0);
    assert.equal(saved.axesColl[1].file, 1);
    assert.equal(saved.axesColl[0].page, 1);
    assert.equal(saved.axesColl[1].page, 2);

    const reloaded = new wpd.PlotData();
    const meta = reloaded.deserialize(saved);
    assert.equal(reloaded.getAxesCount(), 2);
    assert.equal(meta.file.axes[0].length, 1);
    assert.equal(meta.file.axes[1].length, 1);

    const reloadedDs = reloaded.getDatasets();
    const reloadedAx0 = reloaded.getAxesForDataset(reloadedDs[0]);
    const reloadedAx1 = reloaded.getAxesForDataset(reloadedDs[1]);
    assert.strictEqual(reloadedAx0, meta.file.axes[0][0], "file 0 dataset binds to file 0 XY axes");
    assert.strictEqual(reloadedAx1, meta.file.axes[1][0], "file 1 dataset binds to file 1 XY axes");
    assert.ok(Math.abs(reloadedAx0.pixelToData(50, 50)[0] - 5) < 1e-6);
    assert.ok(Math.abs(reloadedAx1.pixelToData(50, 50)[0] - 50) < 1e-6);
});

QUnit.test("disambiguateHints and axesDisambiguationHints handle unique, distinct-detail, and identical duplicates", (assert) => {
    const hints = wpd.utils.disambiguateHints([{
        name: "A",
        detail: "P1"
    }, {
        name: "B",
        detail: "P1"
    }, {
        name: "B",
        detail: "P2"
    }, {
        name: "C",
        detail: "P1"
    }, {
        name: "C",
        detail: "P1"
    }, {
        name: "D",
        detail: ""
    }, {
        name: "D",
        detail: ""
    }], x => x.name, x => x.detail);

    assert.deepEqual(hints, [null, "P1", "P2", "P1 #1", "P1 #2", "#1", "#2"]);

    const xy1 = makeXYAxes("XY");
    const xy2 = makeXYAxes("XY");
    assert.deepEqual(wpd.utils.axesDisambiguationHints([xy1, xy2]), ["#1", "#2"],
        "same-type duplicate axes get numbered hints");

    const bar = new wpd.BarAxes();
    bar.name = "XY";
    assert.deepEqual(wpd.utils.axesDisambiguationHints([xy1, bar]), ["XYAxes", "BarAxes"],
        "mixed-type duplicate axes show their type");
});

QUnit.test("PlotData binds measurements to the duplicate axes on their own file/page", (assert) => {
    const makeMap = (scaleLength) => {
        const cal = new wpd.Calibration(2);
        cal.addPoint(0, 0, "0", "0");
        cal.addPoint(100, 0, "0", "0");
        const ax = new wpd.MapAxes();
        ax.name = "Map";
        ax.calibrate(cal, scaleLength, "km");
        return ax;
    };

    const plotData = new wpd.PlotData();
    const map0 = makeMap(10);
    const map1 = makeMap(500);
    plotData.addAxes(map0);
    plotData.addAxes(map1);

    const dist0 = new wpd.DistanceMeasurement();
    dist0.addConnection([0, 0, 100, 0]);
    plotData.addMeasurement(dist0, true);
    plotData.setAxesForMeasurement(dist0, map0);

    const dist1 = new wpd.DistanceMeasurement();
    dist1.addConnection([0, 0, 100, 0]);
    plotData.addMeasurement(dist1, true);
    plotData.setAxesForMeasurement(dist1, map1);

    const saved = plotData.serialize({
        file: {
            axes: [0, 1],
            datasets: [],
            measurements: [0, 1]
        }
    });

    const reloaded = new wpd.PlotData();
    reloaded.deserialize(saved);
    const ms = reloaded.getMeasurementsByType(wpd.DistanceMeasurement);
    assert.equal(ms.length, 2);
    assert.ok(Math.abs(reloaded.getAxesForMeasurement(ms[0]).pixelToDataDistance(ms[0].getDistance(0)) - 10) < 1e-6,
        "file 0 measurement uses file 0 Map axes");
    assert.ok(Math.abs(reloaded.getAxesForMeasurement(ms[1]).pixelToDataDistance(ms[1].getDistance(0)) - 500) < 1e-6,
        "file 1 measurement uses file 1 Map axes");
});

QUnit.test("FileManager + PageManager + PlotData round-trip duplicate dataset and axes names", (assert) => {
    const plotData = wpd.appData.getPlotData();
    const ax0 = makeXYAxes("XY");
    const ax1 = makeXYAxes("XY");
    const ds0 = new wpd.Dataset();
    ds0.name = "'08";
    ds0.addPixel(10, 90);
    const ds1 = new wpd.Dataset();
    ds1.name = "'08";
    ds1.addPixel(80, 20);

    plotData.addAxes(ax0);
    plotData.addAxes(ax1);
    plotData.addDataset(ds0);
    plotData.setAxesForDataset(ds0, ax0);
    plotData.addDataset(ds1);
    plotData.setAxesForDataset(ds1, ax1);

    const fm = wpd.appData.getFileManager();
    fm.files = [new File([], "a.pdf"), new File([], "b.pdf")];
    fm.axesByFile = {
        0: [ax0],
        1: [ax1]
    };
    fm.datasetsByFile = {
        0: [ds0],
        1: [ds1]
    };
    const pm0 = new wpd.PageManager();
    pm0.axesByPage = {
        1: [ax0]
    };
    pm0.datasetsByPage = {
        1: [ds0]
    };
    const pm1 = new wpd.PageManager();
    pm1.axesByPage = {
        3: [ax1]
    };
    pm1.datasetsByPage = {
        3: [ds1]
    };
    fm.pageManagers = {
        0: pm0,
        1: pm1
    };

    const metadata = fm.getMetadata();
    assert.deepEqual(metadata.file.axes, [0, 1]);
    assert.deepEqual(metadata.file.datasets, [0, 1]);
    assert.deepEqual(metadata.page.axes, [1, 3]);
    assert.deepEqual(metadata.page.datasets, [1, 3]);

    const saved = plotData.serialize(metadata);
    const reloaded = new wpd.PlotData();
    const restoredMeta = reloaded.deserialize(saved);
    assert.equal(restoredMeta.file.axes[0].length, 1);
    assert.equal(restoredMeta.file.axes[1].length, 1);
    assert.equal(restoredMeta.file.datasets[0].length, 1);
    assert.equal(restoredMeta.file.datasets[1].length, 1);
    assert.equal(restoredMeta.page.axes[1].length, 1);
    assert.equal(restoredMeta.page.axes[3].length, 1);
    assert.equal(restoredMeta.page.datasets[1].length, 1);
    assert.equal(restoredMeta.page.datasets[3].length, 1);
});

QUnit.test("CSV, Python, MAT, and XLSX exports all handle duplicate dataset names cleanly", async (assert) => {
    const plotData = wpd.appData.getPlotData();
    const ax2 = makeXYAxes("Panel 2");
    const ax3 = makeXYAxes("Panel 3");
    plotData.addAxes(ax2);
    plotData.addAxes(ax3);

    const ds1 = new wpd.Dataset();
    ds1.name = "'08";
    ds1.addPixel(20, 80);
    plotData.addDataset(ds1);
    plotData.setAxesForDataset(ds1, ax2);

    const ds2 = new wpd.Dataset();
    ds2.name = "'08";
    ds2.addPixel(70, 30);
    plotData.addDataset(ds2);
    plotData.setAxesForDataset(ds2, ax3);

    const tables = wpd.dataExport.getDatasetTables();
    const csv = wpd.dataExport.makeCSV(tables, {
        digits: 2,
        style: 'ignore',
        decimalSeparator: 'point',
        columnSeparator: ','
    });
    assert.equal(csv.split('\n')[0], "'08 (Panel 2),'08 (Panel 2),'08 (Panel 3),'08 (Panel 3)");

    const py = wpd.tableExport.toPythonText(tables);
    assert.ok(py.includes('Panel_2'), 'Python export distinguishes Panel 2');
    assert.ok(py.includes('Panel_3'), 'Python export distinguishes Panel 3');

    const mat = wpd.matWriter.build(tables);
    assert.ok(mat.length > 128, 'MAT export builds without error');

    const xlsx = await wpd.xlsxWriter.build(tables);
    assert.deepEqual([...xlsx.subarray(0, 2)], [0x50, 0x4b], 'XLSX export builds valid zip');
});
