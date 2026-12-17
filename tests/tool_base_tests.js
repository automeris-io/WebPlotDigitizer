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

// The tool contract (wpd.Tool) and the shared tool helpers (U1, U2).
QUnit.module("Tool base", {
    afterEach: () => sinon.restore()
});

QUnit.test("every tool extends wpd.Tool", (assert) => {
    const tools = Object.keys(wpd).filter(k => /Tool$/.test(k) && typeof wpd[k] === 'function' && k !== 'Tool');
    assert.ok(tools.length >= 30, tools.length + " tools");
    for (const k of tools) {
        assert.ok(wpd[k].prototype instanceof wpd.Tool, k);
    }
    const t = new wpd.Tool();
    assert.strictEqual(t.snapsClicks, false);
    assert.strictEqual(t.handlesModifierKeys, false);
});

QUnit.test("snapsClicks is a boolean property on every tool that snaps", (assert) => {
    sinon.stub(wpd.graphicsWidget, "getAllContexts").returns({});
    assert.strictEqual(new wpd.ManualSelectionTool(new wpd.ImageAxes(), new wpd.Dataset()).snapsClicks, true);
    assert.strictEqual(new wpd.ColorBarTool({}, () => {}).snapsClicks, true);
    const calib = new wpd.AxesCornersTool(new wpd.Calibration(2), false);
    calib.isCapturingCorners = true;
    assert.strictEqual(calib.snapsClicks, true);
    calib.isCapturingCorners = false;
    assert.strictEqual(calib.snapsClicks, false);
    assert.ok(wpd.clickSnap.wants(new wpd.ColorBarTool({}, () => {})));
    assert.notOk(wpd.clickSnap.wants(new wpd.Tool()));
    assert.notOk(wpd.clickSnap.wants(null));
});

QUnit.test("toolUtils: reach and nudge (as seen on screen, also rotated)", (assert) => {
    sinon.stub(wpd.graphicsWidget, "getZoomRatio").returns(2);
    const dpr = sinon.stub(window, "devicePixelRatio").value(1);
    assert.equal(wpd.toolUtils.reach(6), 3);
    dpr.value(2);
    assert.equal(wpd.toolUtils.reach(6), 6);

    const key = (code, shift) => ({
        keyCode: code,
        shiftKey: !!shift
    });
    const rotation = sinon.stub(wpd.graphicsWidget, "getRotation").returns(0);
    sinon.stub(wpd.graphicsWidget, "getRotatedCoordinates").callsFake((from, to, x, y) => {
        // a 100 x 50 image turned 90 degrees clockwise and back
        if (from === 0 && to === 90) {
            return {
                x: 50 - y,
                y: x
            };
        }
        if (from === 90 && to === 0) {
            return {
                x: y,
                y: 50 - x
            };
        }
        return {
            x: x,
            y: y
        };
    });
    assert.deepEqual(wpd.toolUtils.nudge(key(39), 10, 10), {
        x: 10.25,
        y: 10
    }, "right: half a screen pixel");
    assert.deepEqual(wpd.toolUtils.nudge(key(38, true), 10, 10), {
        x: 10,
        y: 7.5
    }, "Shift+up: 5 screen pixels");
    assert.strictEqual(wpd.toolUtils.nudge(key(65), 10, 10), null, "not an arrow");
    rotation.returns(90);
    // right on screen is down in the image when it shows turned clockwise
    assert.deepEqual(wpd.toolUtils.nudge(key(39), 10, 10), {
        x: 10,
        y: 9.75
    });
});

QUnit.test("Adjust Point: Q/W select another point without moving or flagging it", (assert) => {
    const ds = new wpd.Dataset();
    ds.addPixel(1, 1);
    ds.addPixel(2, 2);
    ds.selectPixel(0);
    sinon.stub(wpd.graphicsWidget, "forceHandlerRepaint");
    sinon.stub(wpd.graphicsWidget, "updateZoomToImagePosn");
    sinon.stub(wpd.graphicsWidget, "getRotation").returns(0);
    const $el = document.createElement('div');
    sinon.stub(document, "getElementById").returns($el);
    const tool = new wpd.AdjustDataPointTool(new wpd.XYAxes(), ds);
    document.getElementById.restore();
    tool.onKeyDown({
        keyCode: 87,
        preventDefault: () => {},
        stopPropagation: () => {}
    });
    assert.deepEqual(ds.getSelectedPixels(), [1]);
    assert.notOk(ds.isManual(1), "only selected");
    assert.deepEqual([ds.getPixel(1).x, ds.getPixel(1).y], [2, 2]);
});
