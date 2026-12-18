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

    A.add(label('d', 10));
    A.duplicateSelected();
    const objects = A.getObjects();
    assert.equal(objects.length, 5);
    assert.equal(objects[4].text, 'd');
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

function box(x, y, w, h) {
    return wpd.annotationModel.create('rect', {
        p: [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h]
        ]
    }, {});
}

const boxX = (o) => o.p[0][0];
const boxY = (o) => o.p[0][1];

QUnit.test("multi-select: toggle, delete, duplicate, reorder, restyle", function(assert) {
    const A = wpd.annotations;
    A.addMany([box(0, 0, 10, 10), box(20, 0, 10, 10), box(40, 0, 10, 10)]);
    assert.deepEqual(A.getSelection(), [0, 1, 2], "added objects are selected");
    assert.equal(this.undo._actions.length, 1, "one undo step");
    A.select(0);
    A.toggleSelect(2);
    assert.deepEqual(A.getSelection(), [0, 2]);
    assert.equal(A.getSelected(), 2, "the last picked is the primary");
    A.toggleSelect(0);
    assert.deepEqual(A.getSelection(), [2]);
    A.setSelection([0, 2]);

    sinon.stub(wpd.annotationView, 'getScale').returns(1);
    A.duplicateSelected();
    assert.equal(A.getObjects().length, 5);
    assert.deepEqual(A.getSelection(), [3, 4], "the copies are selected");
    assert.deepEqual([boxX(A.getObjects()[3]), boxX(A.getObjects()[4])], [10, 50], "copies offset");
    this.undo.undo();
    assert.equal(A.getObjects().length, 3);

    A.setSelection([0, 2]);
    A.reorder(true);
    assert.deepEqual(A.getObjects().map(boxX), [20, 0, 40], "brought to front, in order");
    assert.deepEqual(A.getSelection(), [1, 2]);
    A.reorder(false);
    assert.deepEqual(A.getObjects().map(boxX), [0, 40, 20]);

    A.setSelection([0, 1]);
    document.body.insertAdjacentHTML('beforeend', '<input type="color" id="annotation-color" value="#00ff00" />');
    A.changeProperty('color');
    document.getElementById('annotation-color').remove();
    assert.deepEqual(A.getObjects().map(o => o.color), ['#00ff00', '#00ff00', '#e00000'], "both restyled");

    A.deleteSelected();
    assert.deepEqual(A.getObjects().map(boxX), [20]);
    assert.deepEqual(A.getSelection(), []);
});

QUnit.test("copy, cut and paste objects with their pictures", function(assert) {
    const A = wpd.annotations;
    sinon.stub(wpd.annotationView, 'getScale').returns(2);
    const ref = A.addAsset('data:image/png;base64,AAAA');
    A.addMany([box(0, 0, 10, 10), Object.assign(box(20, 0, 10, 10), {
        type: 'image',
        ref: ref
    })]);
    const text = A.copyText();
    assert.ok(text.indexOf('wpd-annotations:') === 0);
    assert.ok(A.pasteText(text));
    assert.equal(A.getObjects().length, 4);
    assert.deepEqual(A.getSelection(), [2, 3]);
    assert.equal(boxX(A.getObjects()[2]), 5, "offset over the originals (10 screen px)");
    const pasted = A.getObjects()[3];
    assert.equal(pasted.ref, ref, "the same picture shares its data");
    assert.equal(A.assetURL(pasted.ref), 'data:image/png;base64,AAAA');

    A.select(0);
    const cut = A.cutText();
    assert.equal(A.getObjects().length, 3);
    assert.ok(A.pasteText(cut));
    assert.equal(boxX(A.getObjects()[3]), 0, "nothing in the way: pasted in place");
    assert.notOk(A.pasteText('hello'), "other text is not ours");
});

QUnit.test("older projects: data labels load as text, removed kinds are left out", function(assert) {
    const A = wpd.annotations;
    const old = (type, extra) => Object.assign({
        type: type,
        color: '#000000',
        width: 2,
        p: [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10]
        ]
    }, extra);
    A.load({
        '0': {
            '1': [Object.assign(label('(1, 2)'), {
                    target: [5, 5],
                    data: {
                        ds: 'Run',
                        i: 0,
                        show: 'xy',
                        digits: 3
                    }
                }), old('callout', {
                    at: [1, 1],
                    text: '1'
                }), old('bracket', {
                    text: '*'
                }), old('inset', {
                    s: []
                }), old('colorbar'), old('chart'),
                label('kept')
            ]
        }
    });
    const objects = A.getObjects();
    assert.deepEqual(objects.map(o => o.type + ':' + o.text), ['text:(1, 2)', 'text:kept']);
    assert.notOk('data' in objects[0], "the label no longer follows a point");
    assert.deepEqual(objects[0].target, [5, 5], "its leader stays");
});

QUnit.test("the same picture placed twice is stored once", function(assert) {
    const A = wpd.annotations;
    const a = A.addAsset('data:image/png;base64,AAAA');
    const b = A.addAsset('data:image/png;base64,AAAA');
    const c = A.addAsset('data:image/png;base64,BBBB');
    assert.equal(b, a, "same ref");
    assert.notEqual(c, a, "another picture: its own ref");
});

QUnit.test("pictures are data, never links to elsewhere", function(assert) {
    const A = wpd.annotations;
    assert.equal(A.addAsset('https://example.com/beacon.png'), null);
    assert.equal(A.addAsset('javascript:alert(1)'), null);
    A.load({}, {
        good: 'data:image/png;base64,AAAA',
        bad: 'https://example.com/beacon.png'
    });
    assert.equal(A.assetURL('good'), 'data:image/png;base64,AAAA');
    assert.equal(A.assetURL('bad'), null, "a link in a project is left out");
});
