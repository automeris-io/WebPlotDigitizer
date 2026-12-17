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

// The project data format: migrations of older forms, and the saved forms
// of datasets and measurements (D4).
QUnit.module("Project format");

QUnit.test("WPD 3 data becomes the current form", (assert) => {
    const v3 = {
        wpd: {
            version: [3, 8],
            axesType: "MapAxes",
            axesParameters: {
                scaleLength: 10,
                unitString: "km"
            },
            calibration: [{
                px: 0,
                py: 0,
                dx: 0,
                dy: 0
            }, {
                px: 100,
                py: 0,
                dx: 0,
                dy: 0
            }],
            dataSeries: [{
                name: "A",
                metadataKeys: ["Label"],
                data: [{
                    x: 1,
                    y: 2,
                    metadata: ["a"]
                }]
            }],
            distanceMeasurementData: [
                [0, 0, 50, 0]
            ],
            angleMeasurementData: [
                [0, 0, 1, 1, 2, 0]
            ]
        }
    };
    const d = wpd.projectMigrations.migrate(v3);
    assert.deepEqual(d.version, wpd.projectMigrations.CURRENT);
    assert.deepEqual(d.axesColl[0].name, "Map");
    assert.equal(d.axesColl[0].originLocation, "top-left");
    assert.deepEqual(d.datasetColl[0].metadataKeys, ["label"]);
    assert.deepEqual(d.datasetColl[0].data[0].metadata, {
        label: "a"
    });
    assert.deepEqual(d.measurementColl.map(m => [m.type, m.axesName]), [
        ["Distance", "Map"],
        ["Angle", undefined]
    ]);
    assert.ok(v3.wpd.dataSeries[0].data[0].metadata instanceof Array, "the saved data is left alone");

    // read as before: the distance in the map's units
    const pd = new wpd.PlotData();
    pd.deserialize(v3);
    const dist = pd.getMeasurementsByType(wpd.DistanceMeasurement)[0];
    assert.equal(pd.getAxesForMeasurement(dist), pd.getAxesColl()[0]);
    assert.equal(pd.getDatasets()[0].getPixel(0).metadata.label, "a");

    assert.equal(wpd.projectMigrations.migrate({
        foo: 1
    }), null, "not project data");
    assert.throws(() => wpd.projectMigrations.migrate({
        wpd: {
            version: [3, 0],
            axesType: "XYAxes"
        }
    }), "a WPD 3 project with axes but no calibration is broken");
});

QUnit.test("WPD 4 point metadata arrays become objects", (assert) => {
    const d = wpd.projectMigrations.migrate({
        version: [4, 0],
        datasetColl: [{
            name: "A",
            metadataKeys: ["label", "overrides"],
            data: [{
                x: 1,
                y: 2,
                metadata: ["Bar0", null]
            }, {
                x: 3,
                y: 4,
                metadata: {
                    label: "Bar1"
                }
            }]
        }]
    });
    assert.deepEqual(d.datasetColl[0].data.map(p => p.metadata), [{
        label: "Bar0",
        overrides: null
    }, {
        label: "Bar1"
    }]);
});

QUnit.test("a dataset's saved form round-trips, and saving leaves its points alone", (assert) => {
    const ds = new wpd.Dataset();
    ds.name = "A";
    ds.colorRGB = new wpd.Color(1, 2, 3);
    ds.setMetadataKeys(["label"]);
    ds.setMetadata({
        note: "n"
    });
    ds.setPointGroups(["low", "high"]);
    ds.addTuple(ds.addPixel(1, 2, {
        label: "a"
    }));
    ds.addToTupleAt(0, 1, ds.addPixel(1, 5));
    ds.setManual(0, true);
    ds.setInterpolated(1, true);
    ds.setErrorBar(0, 'y', [{
        x: 1,
        y: 1
    }, {
        x: 1,
        y: 3
    }]);
    const json = ds.toJSON();
    assert.deepEqual(json.data.map(p => [p.tuple, p.group]), [
        [0, 0],
        [0, 1]
    ]);
    assert.strictEqual(ds.getPixel(0).tuple, undefined, "the points are copied");
    const back = wpd.Dataset.fromJSON(JSON.parse(JSON.stringify(json)));
    assert.deepEqual(back.toJSON(), json);
    assert.deepEqual(back.getAllTuples(), ds.getAllTuples());

    // PlotData.serialize adds values to the copies only
    const pd = new wpd.PlotData();
    const axes = new wpd.ImageAxes();
    pd.addAxes(axes);
    pd.addDataset(ds);
    pd.setAxesForDataset(ds, axes);
    const saved = pd.serialize();
    assert.deepEqual(saved.datasetColl[0].data[0].value, [1, 2]);
    assert.strictEqual(ds.getPixel(0).value, undefined, "no value written onto the dataset's point");
});

QUnit.test("measurements by type", (assert) => {
    for (const type of Object.keys(wpd.measurementTypes)) {
        const Cls = wpd.measurementTypes[type];
        assert.equal(Cls.typeName, type);
        const ms = new Cls();
        ms.addConnection([1, 2, 3, 4, 5, 6]);
        const json = ms.toJSON();
        assert.equal(json.type, type);
        const back = wpd.ConnectedPoints.fromJSON(json);
        assert.ok(back instanceof Cls);
        assert.deepEqual(back.getConnectionAt(0), [1, 2, 3, 4, 5, 6]);
    }
    assert.strictEqual(wpd.ConnectedPoints.fromJSON({
        type: "Volume",
        data: []
    }), null);
});
