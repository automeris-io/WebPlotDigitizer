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

// Bugs found in the maintainability review (B2-B5).
QUnit.module("Review fixes", {
    afterEach: () => sinon.restore()
});

QUnit.test("deleting axes takes them off their file too", (assert) => {
    sinon.stub(document, "getElementsByClassName").returns([{
        hidden: null
    }]);
    sinon.stub(document, "getElementById").returns({
        hidden: null
    });
    const fm = new wpd.FileManager();
    sinon.restore();
    const a = new wpd.XYAxes(),
        b = new wpd.XYAxes();
    a.name = "A";
    b.name = "B";
    fm.addAxesToCurrentFile([a, b]);
    fm.deleteAxesFromCurrentFile([a]);
    assert.deepEqual(fm.filterToCurrentFileAxes([a, b]), [b]);
    assert.deepEqual(Object.keys(fm.getAxesNameMap()), ["B"], "the saved name map has no deleted axes");
});

QUnit.test("a project is resumed only once its files' metadata is loaded", async (assert) => {
    const order = [];
    let release;
    const fileManager = {
        loadMetadata: () => new Promise((resolve) => {
            release = () => {
                order.push("metadata");
                resolve();
            };
        })
    };
    sinon.stub(wpd.appData, "getFileManager").returns(fileManager);
    sinon.stub(wpd.appData, "getPlotData").returns({
        deserialize: () => ({
            misc: {}
        }),
        getDatasetCount: () => 0
    });
    sinon.stub(wpd.imageEdits, "load").callsFake(() => order.push("imageEdits"));
    sinon.stub(wpd.annotations, "load").callsFake(() => order.push("annotations"));
    sinon.stub(wpd.canvasDocs, "load");
    sinon.stub(wpd.appData, "clearUndoHistory");
    sinon.stub(wpd.graphicsWidget, "resetData");
    sinon.stub(wpd.graphicsWidget, "removeTool");
    sinon.stub(wpd.graphicsWidget, "removeRepainter");
    sinon.stub(wpd.tree, "refresh");
    sinon.stub(wpd.tree, "selectPath");
    const file = new Blob(["{}"]);
    const done = wpd.saveResume.readJSONFileOnly(file, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(order, [], "nothing restored while the metadata loads");
    release();
    await done;
    assert.deepEqual(order, ["metadata", "imageEdits", "annotations"]);
});

QUnit.test("Custom X values are only read from a Custom Independents algorithm", (assert) => {
    const plotData = new wpd.PlotData();
    const ds = new wpd.Dataset();
    plotData.addDataset(ds);
    const autoDetector = plotData.getAutoDetectionDataForDataset(ds);
    autoDetector.algorithm = new wpd.AveragingWindowAlgo();
    sinon.stub(wpd.appData, "getPlotData").returns(plotData);
    sinon.stub(wpd.tree, "getActiveDataset").returns(ds);
    const show = sinon.stub(wpd.popup, "show");
    sinon.stub(console, "error");
    wpd.algoManager.getCustomXValues();
    assert.ok(show.notCalled, "no dialog for another algorithm");
    assert.ok(console.error.calledOnce);
});

QUnit.test("box plot and error bar tools reach the same screen distance on any display", (assert) => {
    // the zoom ratio is in device pixels per image pixel
    sinon.stub(wpd.graphicsWidget, "getZoomRatio").returns(2);
    const dpr = sinon.stub(window, "devicePixelRatio");
    for (const ratio of [1, 2]) {
        dpr.value(ratio);
        // 8 screen px are 8 * ratio device px: 4 * ratio image px
        assert.equal(new wpd.BoxPlotTool(null, null)._reach(8), 4 * ratio);
        assert.equal(new wpd.ErrorBarTool(null, null)._reach(8), 4 * ratio);
    }
});
