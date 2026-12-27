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


QUnit.module("Data export tests", {
    beforeEach: () => {
        wpd.appData.reset();
    },
    afterEach: () => {
        wpd.appData.reset();
    }
});

function makeBarDataset() {
    const barAxes = new wpd.BarAxes();
    barAxes.calibrate({
        getPoint: (index) => [{
            px: 0,
            py: 0,
            dy: 0
        }, {
            px: 10,
            py: 10,
            dy: 10
        }][index]
    }, false, false);
    const plotData = wpd.appData.getPlotData();
    plotData.addAxes(barAxes, false);
    const dataset = new wpd.Dataset();
    dataset.name = "bars";
    plotData.addDataset(dataset);
    plotData.setAxesForDataset(dataset, barAxes);
    return dataset;
}

QUnit.test("bar labels from point metadata are exported", (assert) => {
    const dataset = makeBarDataset();
    dataset.setMetadataKeys(["label"]);
    dataset.addPixel(0, 0, {
        label: "Apples"
    });
    dataset.addPixel(5, 5, {
        label: "Oranges"
    });

    const tables = wpd.dataExport.getDatasetTables();
    assert.equal(tables.length, 1);
    assert.deepEqual(tables[0].rows.map(r => r[0]), ["Apples", "Oranges"],
        "labels come from metadata.label, not metadata[0]");
});

QUnit.test("bar labels fall back to BarN when no label is stored", (assert) => {
    const dataset = makeBarDataset();
    dataset.addPixel(0, 0);
    dataset.addPixel(5, 5, {});

    const tables = wpd.dataExport.getDatasetTables();
    assert.deepEqual(tables[0].rows.map(r => r[0]), ["Bar0", "Bar1"]);
});

QUnit.test("bar labels survive loading a project file", async (assert) => {
    const loaded = await wpdtest.loadPlotData("files/wpd4.json");
    wpd.appData.getPlotData().deserialize(loaded.plotData.serialize());

    const bars = wpd.dataExport.getDatasetTables().find(t => t.name === "bar data");
    assert.deepEqual(bars.rows.map(r => r[0]), ["Bar0", "Bar1", "Bar2"],
        "labels stored in the project file are exported");
});

function makeXYDataset(name) {
    const plotData = wpd.appData.getPlotData();
    let axes = plotData.getAxesColl()[0];
    if (axes == null) {
        const calib = new wpd.Calibration(2);
        calib.addPoint(0, 100, "0", "0");
        calib.addPoint(100, 100, "10", "0");
        calib.addPoint(0, 100, "0", "0");
        calib.addPoint(0, 0, "0", "10");
        axes = new wpd.XYAxes();
        axes.calibrate(calib, false, false);
        plotData.addAxes(axes, false);
    }
    const dataset = new wpd.Dataset();
    dataset.name = name;
    plotData.addDataset(dataset);
    plotData.setAxesForDataset(dataset, axes);
    return dataset;
}

const plainSettings = {
    digits: 5,
    style: 'ignore',
    decimalSeparator: 'point',
    columnSeparator: ','
};

QUnit.test("point groups are exported as Tuple and Group columns (#330)", (assert) => {
    const dataset = makeXYDataset("grouped");
    dataset.setPointGroups(["mean", "error"]);
    dataset.addPixel(10, 50);
    dataset.addTuple(0);
    dataset.addPixel(10, 40);
    dataset.addToTupleAt(0, 1, 1);

    const table = wpd.dataExport.getDatasetTables()[0];
    assert.deepEqual(table.headers, ["X", "Y", "Tuple", "Group"], "group columns in headers");
    assert.deepEqual(table.rows[0].slice(2), [0, "mean"], "primary point");
    assert.deepEqual(table.rows[1].slice(2), [0, "error"], "secondary point");
});

QUnit.test("overrides are exported (#330)", (assert) => {
    const dataset = makeXYDataset("overridden");
    dataset.setMetadataKeys(["overrides"]);
    dataset.addPixel(10, 50, {
        overrides: {
            y: 42
        }
    });
    const table = wpd.dataExport.getDatasetTables()[0];
    assert.deepEqual(table.headers.slice(0, 2), ["X", "Y"]);
    assert.ok(table.headers.length > 2, "override columns added");
    assert.ok(table.rows[0].indexOf(42) > 1, "override value present");
});

QUnit.test("CSV repeats the dataset name over each column (#324)", (assert) => {
    const red = makeXYDataset("Red");
    red.addPixel(0, 100);
    const blue = makeXYDataset("Blue");
    blue.addPixel(100, 0);
    blue.addPixel(50, 50);

    const csv = wpd.dataExport.makeCSV(wpd.dataExport.getDatasetTables(), plainSettings);
    const lines = csv.trim().split('\n');
    assert.equal(lines[0], "Red,Red,Blue,Blue", "dataset names on every column");
    assert.equal(lines[1], "X,Y,X,Y", "column names");
    assert.equal(lines[2], "0,0,10,10", "first row");
    assert.equal(lines[3], ",,5,5", "shorter dataset padded with empty cells");
});

QUnit.test("CSV uses the formatting settings (#212, #318)", (assert) => {
    const dataset = makeXYDataset("Data, set");
    dataset.addPixel(12.3456, 50);

    const csv = wpd.dataExport.makeCSV(wpd.dataExport.getDatasetTables(), {
        digits: 2,
        style: 'fixed',
        decimalSeparator: 'comma',
        columnSeparator: '; '
    });
    const lines = csv.trim().split('\n');
    assert.equal(lines[0], "Data, set; Data, set", "name with a comma needs no quotes when ';' separates");
    assert.equal(lines[2], "1,23; 5,00", "fixed digits and decimal comma");

    const csv2 = wpd.dataExport.makeCSV(wpd.dataExport.getDatasetTables(), plainSettings);
    assert.equal(csv2.split('\n')[0], '"Data, set","Data, set"', "quoted when it contains the separator");
});
