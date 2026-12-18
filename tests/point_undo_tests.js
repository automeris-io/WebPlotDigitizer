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

// Undo for point edits in Manual Extraction (D6).
QUnit.module("Point undo", {
    beforeEach: function() {
        this.$sb = document.createElement('div');
        this.$sb.id = 'acquire-data-sidebar';
        this.$sb.style.display = 'inline-block';
        document.body.appendChild(this.$sb);
        sinon.stub(wpd.graphicsWidget, "resetData");
        sinon.stub(wpd.graphicsWidget, "forceHandlerRepaint");
        sinon.stub(wpd.dataPointCounter, "setCount");
        this.ds = new wpd.Dataset();
        this.ds.addPixel(1, 1);
        wpd.pointUndo.track(this.ds);
        this.xs = () => this.ds.getAllPixels().map(p => p.x);
    },
    afterEach: function() {
        wpd.pointUndo.track(null);
        this.$sb.remove();
        sinon.restore();
    }
});

QUnit.test("each gesture is one step to undo and redo", function(assert) {
    this.ds.addPixel(2, 2);
    wpd.pointUndo.flush();
    this.ds.addPixel(3, 3);
    this.ds.setManual(2, true);
    wpd.pointUndo.flush();
    assert.deepEqual(this.xs(), [1, 2, 3]);

    wpd.pointUndo.undo();
    assert.deepEqual(this.xs(), [1, 2], "the second gesture (add and flag) undone at once");
    wpd.pointUndo.undo();
    assert.deepEqual(this.xs(), [1]);
    assert.notOk(wpd.pointUndo.canUndo());
    wpd.pointUndo.redo();
    wpd.pointUndo.redo();
    assert.deepEqual(this.xs(), [1, 2, 3]);
    assert.ok(this.ds.isManual(2), "flags come back");

    // an edit after an undo drops what could be redone
    wpd.pointUndo.undo();
    this.ds.removePixelAtIndex(0);
    wpd.pointUndo.flush();
    assert.deepEqual(this.xs(), [2]);
    assert.notOk(wpd.pointUndo.canRedo());
    wpd.pointUndo.undo();
    assert.deepEqual(this.xs(), [1, 2]);
});

QUnit.test("moving the same point again is one step (drags, nudges)", function(assert) {
    for (let x = 2; x <= 6; x++) {
        this.ds.setPixelAt(0, x, 1);
        this.ds.setManual(0, true);
        wpd.pointUndo.flush();
    }
    this.ds.addPixel(9, 9);
    wpd.pointUndo.flush();
    this.ds.setPixelAt(1, 8, 8);
    wpd.pointUndo.flush();
    wpd.pointUndo.undo();
    assert.deepEqual(this.xs(), [6, 9], "another point's move is its own step");
    wpd.pointUndo.undo();
    wpd.pointUndo.undo();
    assert.deepEqual(this.xs(), [1], "the five moves undone at once");
});

QUnit.test("a run between begin and end is one step", function(assert) {
    wpd.pointUndo.begin();
    this.ds.clearAll();
    wpd.pointUndo.flush();
    for (let i = 0; i < 5; i++) {
        this.ds.addPixel(10 + i, 0);
    }
    wpd.pointUndo.end();
    assert.equal(this.ds.getCount(), 5);
    wpd.pointUndo.undo();
    assert.deepEqual(this.xs(), [1]);
    assert.notOk(wpd.pointUndo.canUndo());
});

QUnit.test("point groups come back with the points", function(assert) {
    this.ds.setPointGroups(['a', 'b']);
    this.ds.addTuple(0);
    this.ds.addPixel(2, 2);
    this.ds.addToTupleAt(0, 1, 1);
    wpd.pointUndo.flush();
    const tuples = JSON.stringify(this.ds.getAllTuples());
    this.ds.removePixelAtIndex(1);
    this.ds.refreshTuplesAfterPixelRemoval(1);
    wpd.pointUndo.flush();
    wpd.pointUndo.undo();
    assert.equal(JSON.stringify(this.ds.getAllTuples()), tuples);
    assert.deepEqual(this.ds.getPointGroups(), ['a', 'b']);
});

QUnit.test("each dataset has its own history; edits elsewhere drop it", function(assert) {
    this.ds.addPixel(2, 2);
    wpd.pointUndo.flush();
    const other = new wpd.Dataset();
    wpd.pointUndo.track(other);
    assert.notOk(wpd.pointUndo.canUndo(), "the other dataset has no edits");
    other.addPixel(5, 5);
    wpd.pointUndo.flush();
    wpd.pointUndo.track(this.ds);
    wpd.pointUndo.undo();
    assert.deepEqual(this.xs(), [1], "undo takes back this dataset's edit");
    assert.equal(other.getCount(), 1, "not the other's");

    // an image edit moving the points (outside the sidebar): the history
    // no longer fits
    wpd.pointUndo.redo();
    this.$sb.style.display = 'none';
    this.ds.setPixelAt(0, 7, 7);
    wpd.pointUndo.flush();
    this.$sb.style.display = 'inline-block';
    wpd.pointUndo.track(this.ds);
    assert.notOk(wpd.pointUndo.canUndo());
    assert.notOk(wpd.pointUndo.canRedo());

    // recording starts again from the points as they are
    this.ds.addPixel(8, 8);
    wpd.pointUndo.flush();
    wpd.pointUndo.undo();
    assert.deepEqual(this.xs(), [7, 2]);
});

QUnit.test("Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z in the sidebar", function(assert) {
    this.ds.addPixel(2, 2);
    const key = (k, mods) => Object.assign({
        key: k,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        preventDefault: sinon.spy(),
        stopPropagation: sinon.spy()
    }, mods);
    const z = key('z', {
        metaKey: true
    });
    assert.ok(wpd.pointUndo.handleKey(z), "pending edits recorded, then undone");
    assert.ok(z.preventDefault.called);
    assert.deepEqual(this.xs(), [1]);
    assert.ok(wpd.pointUndo.handleKey(key('Z', {
        ctrlKey: true,
        shiftKey: true
    })));
    assert.deepEqual(this.xs(), [1, 2]);
    assert.notOk(wpd.pointUndo.handleKey(key('z')), "plain z is a tool key");
    assert.notOk(wpd.pointUndo.handleKey(key('c', {
        ctrlKey: true
    })));
    this.$sb.style.display = 'none';
    assert.notOk(wpd.pointUndo.handleKey(key('z', {
        ctrlKey: true
    })), "other sidebars keep their own");
});

QUnit.test("a dataset's history is bounded (actions and points)", function(assert) {
    const limits = wpd.pointUndo.limits;
    for (let k = 0; k < limits.actions + 10; k++) {
        this.ds.addPixel(10 + k, 10);
        wpd.pointUndo.flush();
    }
    let undone = 0;
    while (wpd.pointUndo.canUndo()) {
        wpd.pointUndo.undo();
        undone++;
    }
    assert.equal(undone, limits.actions, "at most " + limits.actions + " steps");
    assert.equal(this.ds.getCount(), 11, "back to the oldest state kept");

    // big datasets: fewer steps (the points kept are bounded)
    const big = new wpd.Dataset();
    const n = Math.ceil(limits.points / 20);
    const pts = [];
    for (let i = 0; i < n; i++) {
        pts.push({
            x: i,
            y: i
        });
    }
    big.setAllPixels(pts);
    wpd.pointUndo.track(big);
    for (let k = 0; k < 30; k++) {
        big.addPixel(-k, 0);
        wpd.pointUndo.flush();
    }
    let steps = 0;
    while (wpd.pointUndo.canUndo()) {
        wpd.pointUndo.undo();
        steps++;
    }
    assert.true(steps < 20 && steps >= 18, "steps kept for " + n + " points: " + steps);
});
