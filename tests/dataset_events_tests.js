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

// Datasets report every edit of their points (D7); the app sends them as
// events.
QUnit.module("Dataset change events", {
    beforeEach: function() {
        this.changes = [];
        this.hook = wpd.Dataset.onChange;
        wpd.Dataset.onChange = (ds, change) => this.changes.push([change.kind, change.index]);
    },
    afterEach: function() {
        wpd.Dataset.onChange = this.hook;
        sinon.restore();
    }
});

QUnit.test("every point edit reports itself", function(assert) {
    const ds = new wpd.Dataset();
    ds.addPixel(1, 2);
    ds.addPixel(3, 4, {
        label: 'a'
    });
    ds.insertPixel(1, 5, 6);
    ds.setPixelAt(0, 7, 8);
    ds.setManual(0, true);
    ds.setInterpolated(1, true);
    ds.setMetadataAt(2, null);
    ds.setErrorBar(0, 'y', [{
        x: 7,
        y: 1
    }, {
        x: 7,
        y: 9
    }]);
    ds.setErrorBar(0, 'y', null);
    ds.setBox(1, {
        dir: 'y',
        edges: [{
            x: 5,
            y: 2
        }, {
            x: 5,
            y: 9
        }],
        half: 3
    });
    ds.removePixelAtIndex(1);
    ds.removeNearestPixel(3, 4);
    ds.setAllPixels([{
        x: 0,
        y: 0
    }]);
    ds.clearAll();
    assert.deepEqual(this.changes, [
        ['add', 0],
        ['add', 1],
        ['add', 1],
        ['move', 0],
        ['update', 0],
        ['update', 1],
        ['update', 2],
        ['update', 0],
        ['update', 0],
        ['update', 1],
        ['delete', 1],
        ['delete', 1],
        ['reset', undefined],
        ['reset', undefined]
    ]);

    // reading and selecting change nothing
    this.changes = [];
    ds.addPixel(1, 1);
    this.changes = [];
    ds.getPixel(0);
    ds.selectPixel(0);
    ds.findNearestPixel(1, 1);
    ds.unselectAll();
    ds.removePixelAtIndex(5);
    assert.deepEqual(this.changes, [], "no change, no report");
});

QUnit.test("the app sends them as events with the dataset's axes", function(assert) {
    wpd.Dataset.onChange = this.hook;
    const ds = new wpd.Dataset();
    const axes = new wpd.XYAxes();
    const plotData = new wpd.PlotData();
    plotData.setAxesForDataset(ds, axes);
    sinon.stub(wpd.appData, "getPlotData").returns(plotData);
    const sent = [];
    sinon.stub(wpd.events, "dispatch").callsFake((type, payload) => sent.push([type, payload]));

    ds.addPixel(1, 2);
    ds.setPixelAt(0, 3, 4);
    ds.removePixelAtIndex(0);
    assert.deepEqual(sent, [
        ["wpd.dataset.change", {
            axes: axes,
            dataset: ds,
            kind: 'add',
            index: 0
        }],
        ["wpd.dataset.point.add", {
            axes: axes,
            dataset: ds,
            index: 0
        }],
        ["wpd.dataset.change", {
            axes: axes,
            dataset: ds,
            kind: 'move',
            index: 0
        }],
        ["wpd.dataset.change", {
            axes: axes,
            dataset: ds,
            kind: 'delete',
            index: 0
        }],
        ["wpd.dataset.point.delete", {
            axes: axes,
            dataset: ds,
            index: 0
        }]
    ]);
});

QUnit.test("getTuplePlaces gives each point's tuple and group", (assert) => {
    const ds = new wpd.Dataset();
    for (let i = 0; i < 7; i++) {
        ds.addPixel(i, i);
    }
    ds.setPointGroups(["a", "b", "c"]);
    ds.addTuple(0);
    ds.addToTupleAt(0, 1, 1);
    ds.addTuple(2);
    ds.addToTupleAt(1, 2, 3);
    ds.addTuple(4);
    const places = ds.getTuplePlaces();
    for (let i = 0; i < 7; i++) {
        const t = ds.getTupleIndex(i);
        const expected = t > -1 ? {
            tuple: t,
            group: ds.getPointGroupIndexInTuple(t, i)
        } : undefined;
        assert.deepEqual(places.get(i), expected, "point " + i);
    }
});
