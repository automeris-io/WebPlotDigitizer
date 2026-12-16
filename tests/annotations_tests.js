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

QUnit.module("Annotations controller tests", {
    beforeEach: function() {
        this.page = 1;
        this.file = 0;
        this.undo = new wpd.UndoManager();
        sinon.stub(wpd.appData, 'getFileManager').returns({
            currentFileIndex: () => this.file
        });
        sinon.stub(wpd.appData, 'getPageManager').returns({
            currentPage: () => this.page
        });
        sinon.stub(wpd.appData, 'getUndoManager').returns(this.undo);
        sinon.stub(wpd.annotationView, 'render');
        wpd.annotations.clear();
    },
    afterEach: () => {
        wpd.annotations.clear();
        sinon.restore();
    }
});

function label(text, x) {
    return wpd.annotationModel.create('text', {
        at: [x || 0, 0],
        text: text
    }, {});
}

QUnit.test("add, update and delete are undoable", function(assert) {
    const A = wpd.annotations;
    A.add(label('one'));
    A.add(label('two'));
    assert.deepEqual(A.getObjects().map(o => o.text), ['one', 'two']);
    assert.equal(A.getSelected(), 1, "a new object is selected");

    A.update(0, Object.assign(label('ONE'), {
        color: '#0000ff'
    }));
    A.select(1);
    A.deleteSelected();
    assert.deepEqual(A.getObjects().map(o => o.text), ['ONE']);

    this.undo.undo();
    assert.deepEqual(A.getObjects().map(o => o.text), ['ONE', 'two'], "delete undone");
    this.undo.undo();
    assert.deepEqual(A.getObjects().map(o => o.text), ['one', 'two'], "update undone");
    this.undo.redo();
    assert.equal(A.getObjects()[0].color, '#0000ff', "update redone");
});

QUnit.test("an unchanged commit adds no undo step", function(assert) {
    const A = wpd.annotations;
    A.add(label('one'));
    const before = JSON.parse(JSON.stringify(A.getObjects()));
    A.commit(before);
    assert.equal(this.undo._actions.length, 1);
});

QUnit.test("each image has its own annotations", function(assert) {
    const A = wpd.annotations;
    A.add(label('page 1'));
    this.page = 2;
    assert.deepEqual(A.getObjects(), [], "page 2 starts empty");
    A.add(label('page 2'));
    this.file = 1;
    this.page = 1;
    assert.deepEqual(A.getObjects(), [], "another file starts empty");
    this.file = 0;
    assert.deepEqual(A.getObjects().map(o => o.text), ['page 1']);
    // undo applies to the image the change was made on
    this.undo.undo();
    this.page = 2;
    assert.deepEqual(A.getObjects(), [], "page 2 label undone while page 1 was shown");
});

QUnit.test("reorder and duplicate", function(assert) {
    const A = wpd.annotations;
    A.add(label('a'));
    A.add(label('b'));
    A.add(label('c'));
    A.select(2);
    A.reorder(false);
    assert.deepEqual(A.getObjects().map(o => o.text), ['c', 'a', 'b']);
    assert.equal(A.getSelected(), 0);
    A.reorder(true);
    assert.deepEqual(A.getObjects().map(o => o.text), ['a', 'b', 'c']);

    A.add(wpd.annotationModel.create('callout', {
        at: [10, 10],
        text: '1'
    }, {}));
    A.duplicateSelected();
    const objects = A.getObjects();
    assert.equal(objects.length, 5);
    assert.equal(objects[4].text, '2', "a duplicated marker gets the next number");
    assert.ok(objects[4].at[0] > 10, "the copy is offset");
});

QUnit.test("serialize and load", function(assert) {
    const A = wpd.annotations;
    assert.equal(A.serialize(), null, "nothing to save");
    A.add(label('kept'));
    this.page = 3;
    A.add(label('other page'));
    const saved = JSON.parse(JSON.stringify(A.serialize()));
    assert.deepEqual(Object.keys(saved), ['0']);
    assert.deepEqual(Object.keys(saved['0']).sort(), ['1', '3']);

    saved['0']['1'].push({
        type: 'bogus'
    }, null);
    A.load(saved);
    this.page = 1;
    assert.deepEqual(A.getObjects().map(o => o.text), ['kept'], "unknown objects are dropped");
    A.load(null);
    assert.deepEqual(A.getObjects(), []);
});

QUnit.test("image edits move annotations; undo restores them", function(assert) {
    const A = wpd.annotations;
    A.add(wpd.annotationModel.create('line', {
        p: [
            [10, 20],
            [30, 40]
        ]
    }, {}));
    const crop = (x, y) => ({
        x: x - 5,
        y: y - 10
    });
    const uncrop = (x, y) => ({
        x: x + 5,
        y: y + 10
    });
    const record = A.transformForEdit(crop);
    assert.deepEqual(A.getObjects()[0].p, [
        [5, 10],
        [25, 30]
    ]);
    A.undoTransformForEdit(record, uncrop);
    assert.deepEqual(A.getObjects()[0].p, [
        [10, 20],
        [30, 40]
    ], "exact restore");

    // edited after the image edit: moved back with the inverse map
    const record2 = A.transformForEdit(crop);
    A.update(0, wpd.annotationModel.translate(A.getObjects()[0], 1, 1));
    A.undoTransformForEdit(record2, uncrop);
    assert.deepEqual(A.getObjects()[0].p, [
        [11, 21],
        [31, 41]
    ]);
});

QUnit.test("renaming axes keeps their scale bars on every image", function(assert) {
    const A = wpd.annotations;
    const bar = (axes) => wpd.annotationModel.create('scalebar', {
        at: [0, 0],
        length: 1,
        unit: 'mm',
        axes: axes
    }, {});
    A.add(bar('Map'));
    A.add(bar('Other'));
    this.page = 2;
    A.add(bar('Map'));
    A.renameAxes('Map', 'Scope');
    assert.equal(A.getObjects()[0].axes, 'Scope');
    this.page = 1;
    assert.deepEqual(A.getObjects().map(o => o.axes), ['Scope', 'Other']);
});

QUnit.test("loading shows annotations that were hidden", function(assert) {
    wpd.annotationView.setVisible(false);
    wpd.annotations.load(null);
    assert.ok(wpd.annotationView.isVisible());
});

QUnit.test("images keep their data in the assets, not in undo steps", function(assert) {
    sinon.stub(wpd.graphicsWidget, 'getImageSize').returns({
        width: 1000,
        height: 500
    });
    sinon.stub(wpd.graphicsWidget, 'setTool');
    const url = 'data:image/png;base64,' + 'A'.repeat(1000);
    wpd.annotations.insertImage(url, 2000, 1000, 'photo.png');
    const [img] = wpd.annotations.getObjects();
    assert.equal(img.type, 'image');
    assert.equal(img.name, 'photo.png');
    assert.notOk('href' in img, "no data in the object");
    assert.equal(wpd.annotations.assetURL(img.ref), url);
    // fits in 60% of the image, centered
    assert.deepEqual(img.p[0], [200, 100]);
    assert.deepEqual(img.p[2], [800, 400]);
    assert.notOk(JSON.stringify(this.undo._actions).includes('AAAA'), "undo steps hold the reference only");

    const assets = wpd.annotations.serializeAssets();
    assert.deepEqual(assets, {
        [img.ref]: url
    });
    // deleted: its data is no longer saved
    wpd.annotations.select(0);
    wpd.annotations.deleteSelected();
    assert.equal(wpd.annotations.serializeAssets(), null);
    // but undo brings it back with its data
    this.undo.undo();
    assert.equal(wpd.annotations.assetURL(wpd.annotations.getObjects()[0].ref), url);

    const saved = wpd.annotations.serialize();
    wpd.annotations.load(saved, assets);
    assert.equal(wpd.annotations.assetURL(img.ref), url, "loaded with the project");
});

QUnit.test("hide and lock are undoable", function(assert) {
    const A = wpd.annotations;
    A.add(label('x'));
    A.toggleFlag(0, 'hidden');
    A.toggleFlag(0, 'locked');
    assert.ok(A.getObjects()[0].hidden && A.getObjects()[0].locked);
    this.undo.undo();
    assert.notOk(A.getObjects()[0].locked);
    A.toggleFlag(0, 'hidden');
    assert.notOk('hidden' in A.getObjects()[0], "shown again");
});

QUnit.test("the selection is dropped when another image is shown", function(assert) {
    const A = wpd.annotations;
    A.add(label('a'));
    A.add(label('b'));
    assert.equal(A.getSelected(), 1);
    this.page = 2;
    A.refresh();
    assert.equal(A.getSelected(), -1, "page 2 has no object 1");
});
