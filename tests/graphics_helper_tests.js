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

// Shared drawing (U6): onLayers draws on the data layer (canvas px, sizes
// times the device pixel ratio) and the original-size layer (image px).
QUnit.module("Graphics helper", {
    afterEach: () => sinon.restore()
});

function stubLayers() {
    const make = () => {
        const c = document.createElement('canvas');
        c.width = 200;
        c.height = 200;
        return c.getContext('2d');
    };
    const ctx = {
        dataCtx: make(),
        oriDataCtx: make()
    };
    sinon.stub(wpd.graphicsWidget, "getAllContexts").returns(ctx);
    // the view: zoomed 0.5×
    sinon.stub(wpd.graphicsWidget, "imageToCanvasPx").callsFake((x, y) => ({
        x: x / 2,
        y: y / 2
    }));
    return ctx;
}

const alphaAt = (ctx, x, y) => ctx.getImageData(x, y, 1, 1).data[3];

QUnit.test("onLayers: both layers, their coordinates and scales", (assert) => {
    const ctx = stubLayers();
    sinon.stub(window, "devicePixelRatio").value(2);
    const seen = [];
    wpd.graphicsHelper.onLayers((c, at, s) => seen.push([c, at(100, 60), s]));
    assert.deepEqual(seen, [
        [ctx.dataCtx, {
            x: 50,
            y: 30
        }, 2],
        [ctx.oriDataCtx, {
            x: 100,
            y: 60
        }, 1]
    ]);
});

QUnit.test("a measurement is drawn on both layers", (assert) => {
    const ctx = stubLayers();
    sinon.stub(window, "devicePixelRatio").value(1);
    const ms = new wpd.ConnectedPoints(2);
    ms.addConnection([20, 100, 180, 100]);
    sinon.stub(wpd.measurementModes.distance, "getData").returns(ms);
    sinon.stub(wpd.measurement, "describe").returns({
        name: 'Dist0',
        value: '160 px'
    });
    const painter = new wpd.MeasurementRepainter(wpd.measurementModes.distance);
    painter.onAttach();
    painter.onRedraw();
    assert.ok(alphaAt(ctx.oriDataCtx, 20, 100) > 200, "point, original layer");
    assert.ok(alphaAt(ctx.oriDataCtx, 60, 100) > 0, "line, original layer");
    assert.ok(alphaAt(ctx.dataCtx, 10, 50) > 200, "point, data layer (view px)");
    assert.ok(alphaAt(ctx.dataCtx, 30, 50) > 0, "line, data layer");
    assert.equal(alphaAt(ctx.dataCtx, 150, 150), 0, "nothing elsewhere");
});

QUnit.test("drawPolyline: cased, dashed, back to plain afterwards", (assert) => {
    const ctx = stubLayers();
    sinon.stub(window, "devicePixelRatio").value(1);
    wpd.graphicsHelper.drawPolyline([{
        x: 20,
        y: 20
    }, {
        x: 180,
        y: 20
    }], "rgb(0, 0, 255)", 2, false, [4, 3], true);
    assert.ok(alphaAt(ctx.oriDataCtx, 21, 20) > 0);
    assert.deepEqual(ctx.oriDataCtx.getLineDash(), [], "dash not left on");
    assert.equal(ctx.dataCtx.lineWidth, 1, "width not left changed");
    assert.equal(ctx.dataCtx.lineCap, 'butt');
});
