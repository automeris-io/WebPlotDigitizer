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

// wpd.appData's project state: objects added to and filtered by the current
// image and PDF page.
QUnit.module("Project state", {
    beforeEach: function() {
        // a file or page manager: which file/page each object is on
        const place = (kinds) => {
            const where = new Map();
            const m = {
                current: 0
            };
            for (const k of kinds) {
                m['add' + k] = (list) => list.forEach(o => where.set(o, m.current));
                m['delete' + k] = (list) => list.forEach(o => where.delete(o));
                m['filter' + k] = (list) => list.filter(o => where.get(o) === m.current);
            }
            return m;
        };
        const fm = place(['File']);
        const pm = place(['Page']);
        const rename = (m, suffix) => {
            for (const kind of ['Axes', 'Datasets', 'Measurements']) {
                m['add' + kind + 'ToCurrent' + suffix] = m['add' + suffix];
                m['delete' + kind + 'FromCurrent' + suffix] = m['delete' + suffix];
                m['filterToCurrent' + suffix + kind] = m['filter' + suffix];
            }
        };
        rename(fm, 'File');
        rename(pm, 'Page');
        this.fm = fm;
        this.pm = pm;
        this.multipage = false;
        this.plotData = new wpd.PlotData();
        this.events = [];
        sinon.stub(wpd.appData, "getPlotData").returns(this.plotData);
        sinon.stub(wpd.appData, "getFileManager").returns(fm);
        sinon.stub(wpd.appData, "getPageManager").returns(pm);
        sinon.stub(wpd.appData, "isMultipage").callsFake(() => this.multipage);
        sinon.stub(wpd.events, "dispatch").callsFake((type, payload) => this.events.push(type));
    },
    afterEach: () => sinon.restore()
});

QUnit.test("objects belong to the image they were added on", function(assert) {
    const a = new wpd.XYAxes();
    wpd.appData.addAxes(a);
    const ds = new wpd.Dataset();
    wpd.appData.addDataset(ds, a);
    const ms = new wpd.DistanceMeasurement();
    wpd.appData.addMeasurement(ms, a);

    this.fm.current = 1;
    const b = new wpd.ImageAxes();
    wpd.appData.addAxes(b);
    const ds2 = new wpd.Dataset();
    wpd.appData.addDataset(ds2);

    assert.deepEqual(wpd.appData.getCurrentAxes(), [b]);
    assert.deepEqual(wpd.appData.getCurrentDatasets(), [ds2]);
    assert.deepEqual(wpd.appData.getCurrentMeasurements(), []);
    assert.notOk(this.plotData.getAxesForDataset(ds2), "no axes given, none set");

    this.fm.current = 0;
    assert.deepEqual(wpd.appData.getCurrentAxes(), [a]);
    assert.deepEqual(wpd.appData.getCurrentDatasets(), [ds]);
    assert.deepEqual(wpd.appData.getCurrentMeasurements(wpd.DistanceMeasurement), [ms]);
    assert.deepEqual(wpd.appData.getCurrentMeasurements(wpd.AngleMeasurement), []);
    assert.strictEqual(this.plotData.getAxesForDataset(ds), a);
    assert.strictEqual(this.plotData.getAxesForMeasurement(ms), a);
    assert.deepEqual(this.events, ["wpd.axes.add", "wpd.dataset.add", "wpd.axes.add", "wpd.dataset.add"]);
});

QUnit.test("on a PDF, objects belong to their page", function(assert) {
    this.multipage = true;
    const a = new wpd.XYAxes();
    wpd.appData.addAxes(a);
    this.pm.current = 2;
    const b = new wpd.XYAxes();
    wpd.appData.addAxes(b);
    assert.deepEqual(wpd.appData.getCurrentAxes(), [b]);
    this.pm.current = 0;
    assert.deepEqual(wpd.appData.getCurrentAxes(), [a]);
});

QUnit.test("removing takes objects off the project, the image and the page", function(assert) {
    this.multipage = true;
    const a = new wpd.XYAxes();
    wpd.appData.addAxes(a);
    const d1 = new wpd.Dataset(),
        d2 = new wpd.Dataset(),
        d3 = new wpd.Dataset();
    [d1, d2, d3].forEach(ds => wpd.appData.addDataset(ds, a));
    this.events = [];

    wpd.appData.removeDatasets([d1, d3]);
    assert.deepEqual(this.plotData.getDatasets(), [d2]);
    assert.deepEqual(wpd.appData.getCurrentDatasets(), [d2]);

    wpd.appData.removeAxes(a);
    assert.deepEqual(this.plotData.getAxesColl(), []);
    assert.deepEqual(wpd.appData.getCurrentAxes(), []);
    assert.strictEqual(this.plotData.getAxesForDataset(d2), null, "datasets keep no axes");
    assert.deepEqual(this.events, ["wpd.dataset.delete", "wpd.dataset.delete", "wpd.axes.delete"]);
});

// U11: what controllers keep about the project's objects goes with it
QUnit.module("Project change", {
    afterEach: () => sinon.restore()
});

QUnit.test("a new or loaded project drops the units' axes chosen before", (assert) => {
    const old = new wpd.MapAxes();
    sinon.stub(wpd.appData, "getPlotData").returns({
        getAxesColl: () => [old],
        setAxesForMeasurement: () => {}
    });
    sinon.stub(wpd.measurementModes.distance, "getData").returns(null);
    sinon.stub(wpd.measurementModes.area, "getData").returns(null);
    sinon.stub(wpd.measurementModes, "defaultAxes").returns(null);
    sinon.stub(wpd.tree, "refreshPreservingSelection");
    wpd.measurement.setScaleAxes(0);
    assert.strictEqual(wpd.measurement.getScaleAxes(), old, "chosen");
    const calls = [];
    wpd.appData.onProjectChange(() => calls.push(true));
    wpd.appData.projectChanged();
    assert.equal(calls.length, 1, "hooks run");
    // the default for the new project (here pixels), not the old axes
    assert.strictEqual(wpd.measurement.getScaleAxes(), null);
});

QUnit.test("point undo histories and a calibration under way are dropped", (assert) => {
    const ds = new wpd.Dataset();
    const $sb = document.createElement('div');
    $sb.id = 'acquire-data-sidebar';
    $sb.style.display = 'inline-block';
    document.body.appendChild($sb);
    const done = assert.async();
    wpd.pointUndo.track(ds);
    ds.addPixel(1, 1);
    setTimeout(() => {
        assert.ok(wpd.pointUndo.canUndo(), "an edit to undo");
        wpd.appData.projectChanged();
        assert.notOk(wpd.pointUndo.canUndo(), "gone with the project");
        $sb.remove();
        done();
    }, 10);
});

QUnit.test("projectExtras.clearAll clears every part that can", (assert) => {
    const cleared = [];
    for (const part of wpd.projectExtras.list()) {
        if (part.clear) {
            sinon.stub(part, "clear").callsFake(() => cleared.push(part.name));
        }
    }
    wpd.projectExtras.clearAll();
    assert.deepEqual(cleared, ['imageEdits', 'annotations', 'canvases']);
});
