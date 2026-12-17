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

// The parts saved beside a project's data, in wpd.json's misc (D3).
QUnit.module("Project extras", {
    afterEach: () => sinon.restore()
});

QUnit.test("the app's parts are registered in load order", (assert) => {
    assert.deepEqual(wpd.projectExtras.list().map(p => p.name), ['imageEdits', 'annotations', 'canvases']);
});

QUnit.test("saving merges every part's keys; null values are left out", (assert) => {
    sinon.stub(wpd.imageEdits, "serialize").returns(null);
    sinon.stub(wpd.annotations, "serialize").returns({
        "0": {
            "0": []
        }
    });
    sinon.stub(wpd.annotations, "serializeAssets").returns(null);
    sinon.stub(wpd.canvasDocs, "serialize").returns(null);
    assert.deepEqual(wpd.projectExtras.saveInto({
        pageLabel: {}
    }), {
        pageLabel: {},
        annotations: {
            "0": {
                "0": []
            }
        }
    }, "added to the files' misc");
    wpd.annotations.serialize.returns(null);
    assert.strictEqual(wpd.projectExtras.saveInto(null), null, "nothing to save");
});

QUnit.test("a part that fails to load doesn't stop the others", async (assert) => {
    const order = [];
    sinon.stub(wpd.imageEdits, "load").callsFake(() => order.push('imageEdits'));
    sinon.stub(wpd.annotations, "load").throws(new Error('bad annotations'));
    sinon.stub(wpd.canvasDocs, "load").callsFake((c) => order.push(['canvases', c]));
    const failures = await wpd.projectExtras.loadFrom({
        canvases: {
            "1": {}
        }
    });
    assert.deepEqual(order, ['imageEdits', ['canvases', {
        "1": {}
    }]]);
    assert.deepEqual(failures.map(f => [f.part.name, f.error.message]), [
        ['annotations', 'bad annotations']
    ]);
});

QUnit.test("a project that can't be read says so; parts that fail are named", async (assert) => {
    const shown = sinon.stub(wpd.messagePopup, "show");
    sinon.stub(console, "error");
    sinon.stub(wpd.busyNote, "close");
    sinon.stub(wpd.graphicsWidget, "resetData");
    sinon.stub(wpd.graphicsWidget, "removeTool");
    sinon.stub(wpd.graphicsWidget, "removeRepainter");
    sinon.stub(wpd.tree, "refresh");
    sinon.stub(wpd.tree, "selectPath");
    sinon.stub(wpd.appData, "clearUndoHistory");
    sinon.stub(wpd.appData, "getFileManager").returns({
        loadMetadata: () => Promise.resolve()
    });
    const plotData = {
        deserialize: () => false,
        getDatasetCount: () => 0
    };
    sinon.stub(wpd.appData, "getPlotData").returns(plotData);

    // not readable
    assert.false(await wpd.saveResume.readJSONFileOnly(new Blob(["{}"])));
    assert.equal(shown.lastCall.args[1], wpd.gettext('project-load-failed'));
    assert.false(await wpd.saveResume.readJSONFileOnly(new Blob(["not json"])), "not JSON either");

    // read, but the annotations fail: named, and no "loaded" message
    plotData.deserialize = () => ({
        misc: {}
    });
    sinon.stub(wpd.imageEdits, "load");
    sinon.stub(wpd.annotations, "load").throws(new Error('bad'));
    sinon.stub(wpd.canvasDocs, "load");
    shown.resetHistory();
    assert.true(await wpd.saveResume.readJSONFileOnly(new Blob(["{}"])));
    assert.ok(shown.calledOnce);
    assert.equal(shown.lastCall.args[1], wpd.gettext('project-load-partial') + ' ' + wpd.gettext('annotations'));
});
