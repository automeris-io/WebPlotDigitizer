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

QUnit.module("Annotation model tests");

const AM = () => wpd.annotationModel;

function square(x0, y0, x1, y1, style) {
    return wpd.annotationModel.create('rect', {
        p: [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y1]
        ]
    }, style);
}

QUnit.test("create applies the style that fits the type", (assert) => {
    const line = AM().create('line', {
        p: [
            [0, 0],
            [10, 0]
        ]
    }, {
        color: '#00ff00',
        width: 3,
        head: 'both'
    });
    assert.equal(line.color, '#00ff00');
    assert.equal(line.width, 3);
    assert.equal(line.head, 'both');
    assert.notOk('size' in line, "lines have no text size");
    const text = AM().create('text', {
        at: [1, 2],
        text: 'hi'
    }, {
        size: 30
    });
    assert.equal(text.size, 30);
    assert.notOk('head' in text);
    assert.deepEqual(text.at, [1, 2]);
});

QUnit.test("panel labels continue the sequence", (assert) => {
    const panel = (t) => ({
        type: 'text',
        panel: true,
        text: t
    });
    assert.equal(AM().nextPanelLabel([], 'A'), 'A');
    assert.equal(AM().nextPanelLabel([], 'a'), 'a');
    assert.equal(AM().nextPanelLabel([], '1'), '1');
    assert.equal(AM().nextPanelLabel([panel('A'), panel('C')], 'A'), 'D');
    assert.equal(AM().nextPanelLabel([panel('b')], 'a'), 'c');
    assert.equal(AM().nextPanelLabel([panel('Z')], 'A'), 'AA');
    assert.equal(AM().nextPanelLabel([panel('2')], '1'), '3');
    // plain text labels don't count
    assert.equal(AM().nextPanelLabel([{
        type: 'text',
        text: 'F'
    }], 'A'), 'A');
});

QUnit.test("callout numbers count up", (assert) => {
    assert.equal(AM().nextCalloutNumber([]), '1');
    assert.equal(AM().nextCalloutNumber([{
        type: 'callout',
        text: '1'
    }, {
        type: 'callout',
        text: '4'
    }, {
        type: 'text',
        text: '9'
    }]), '5');
});

QUnit.test("scale bar lengths are 1, 2 or 5 x 10^n", (assert) => {
    // 4 px per unit, 800 px wide: 20% is 40 units -> 50 (within 25%)
    assert.equal(AM().niceLength(4, 800, 0.2), 50);
    assert.equal(AM().niceLength(10, 1000, 0.2), 20);
    assert.equal(AM().niceLength(0.05, 500, 0.2), 2000);
    assert.equal(AM().niceLength(1000, 500, 0.2), 0.1);
    assert.equal(AM().formatLength(0.1, 'mm'), '0.1 mm');
    assert.equal(AM().formatLength(50, ''), '50');
});

QUnit.test("scale bar pixels come from the map axes", (assert) => {
    const calib = new wpd.Calibration(2);
    calib.addPoint(100, 550);
    calib.addPoint(300, 550);
    const axes = new wpd.MapAxes();
    axes.calibrate(calib, 50, 'um', 'top-left', 600);
    axes.name = 'Scale';
    const bar = AM().create('scalebar', {
        at: [10, 10],
        length: 25,
        unit: 'um',
        axes: 'Scale'
    }, {});
    assert.equal(AM().scaleBarPixels(bar, [axes]), 100);
    assert.equal(AM().scaleBarPixels(Object.assign({}, bar, {
        axes: 'Missing'
    }), [axes]), null);
    const b = AM().bounds(bar, {
        axes: [axes]
    });
    assert.equal(b.x, 10);
    assert.equal(b.width, 100);
});

QUnit.test("hit testing by type", (assert) => {
    const line = AM().create('line', {
        p: [
            [0, 0],
            [100, 0]
        ]
    }, {
        width: 2
    });
    assert.ok(AM().hitTest(line, 50, 3, 2), "near the line");
    assert.notOk(AM().hitTest(line, 50, 10, 2), "away from the line");
    assert.notOk(AM().hitTest(line, 110, 0, 2), "past its end");

    const open = square(0, 0, 100, 100);
    assert.ok(AM().hitTest(open, 100, 50, 2), "outline");
    assert.notOk(AM().hitTest(open, 50, 50, 2), "inside of an unfilled box");
    const filled = square(0, 0, 100, 100, {
        fill: '#ffff00'
    });
    assert.ok(AM().hitTest(filled, 50, 50, 2), "inside of a filled box");

    const ellipse = AM().create('ellipse', {
        c: [50, 50],
        a: [40, 0],
        b: [0, 20]
    }, {});
    assert.ok(AM().hitTest(ellipse, 90, 50, 2), "end of the long axis");
    assert.ok(AM().hitTest(ellipse, 50, 30, 2), "end of the short axis");
    assert.notOk(AM().hitTest(ellipse, 50, 50, 2), "center of an unfilled ellipse");

    const text = AM().create('text', {
        at: [10, 10],
        text: 'label',
        target: [200, 200]
    }, {
        size: 20
    });
    assert.ok(AM().hitTest(text, 15, 20, 1), "inside the text box");
    const box = AM().textBox(text);
    const mid = [(box.x + box.width / 2 + 200) / 2, (box.y + box.height / 2 + 200) / 2];
    assert.ok(AM().hitTest(text, mid[0], mid[1], 2), "on the leader");
    assert.notOk(AM().hitTest(text, 300, 20, 2));

    const tri = AM().create('polygon', {
        p: [
            [0, 0],
            [100, 0],
            [0, 100]
        ]
    }, {
        fill: '#00ff00'
    });
    assert.ok(AM().hitTest(tri, 20, 20, 1));
    assert.notOk(AM().hitTest(tri, 80, 80, 1));
});

QUnit.test("findAt returns the topmost object", (assert) => {
    const objects = [square(0, 0, 100, 100, {
        fill: '#ff0000'
    }), square(40, 40, 60, 60, {
        fill: '#0000ff'
    })];
    assert.equal(AM().findAt(objects, 50, 50, 1), 1);
    assert.equal(AM().findAt(objects, 10, 10, 1), 0);
    assert.equal(AM().findAt(objects, 500, 500, 1), -1);
});

QUnit.test("transform moves points and scales sizes", (assert) => {
    // rotate 90 degrees clockwise in a 200 px tall image: (x, y) -> (200 - y, x)
    const rot = (x, y) => ({
        x: 200 - y,
        y: x
    });
    const ellipse = AM().create('ellipse', {
        c: [50, 20],
        a: [40, 0],
        b: [0, 10]
    }, {
        width: 2
    });
    const r = AM().transform(ellipse, rot);
    assert.deepEqual(r.c, [180, 50]);
    assert.deepEqual(r.a, [0, 40], "semi-axes turn with the image");
    assert.deepEqual(r.b, [-10, 0]);
    assert.equal(r.width, 2, "a rotation keeps the line width");
    assert.deepEqual(ellipse.c, [50, 20], "the original is unchanged");

    const text = AM().create('text', {
        at: [10, 10],
        text: 'x',
        target: [30, 40]
    }, {
        size: 20
    });
    const half = (x, y) => ({
        x: x / 2,
        y: y / 2
    });
    const t = AM().transform(text, half);
    assert.deepEqual(t.at, [5, 5]);
    assert.deepEqual(t.target, [15, 20]);
    assert.equal(t.size, 10, "text scales with the image");

    const moved = AM().translate(square(0, 0, 10, 10), 5, -5);
    assert.deepEqual(moved.p[0], [5, -5]);
    assert.deepEqual(moved.p[2], [15, 5]);
});

QUnit.test("fitTo scales into a new box", (assert) => {
    const rect = square(0, 0, 10, 20);
    const fitted = AM().fitTo(rect, {
        x: 0,
        y: 0,
        width: 10,
        height: 20
    }, {
        x: 100,
        y: 100,
        width: 50,
        height: 40
    });
    assert.deepEqual(fitted.p, [
        [100, 100],
        [150, 100],
        [150, 140],
        [100, 140]
    ]);
    const callout = AM().create('callout', {
        at: [10, 10],
        text: '1'
    }, {
        size: 20
    });
    const c = AM().fitTo(callout, AM().bounds(callout), {
        x: 0,
        y: 0,
        width: 40,
        height: 30
    });
    assert.deepEqual(c.at, [20, 15], "a callout stays round, centered in the box");
    assert.equal(c.size, 30);
});

QUnit.test("image objects: hit inside, move with their corners", (assert) => {
    const img = {
        type: 'image',
        ref: 'img1',
        width: 2,
        p: [
            [10, 10],
            [110, 10],
            [110, 60],
            [10, 60]
        ]
    };
    assert.ok(AM().hitTest(img, 50, 30, 1), "anywhere on the picture");
    assert.notOk(AM().hitTest(img, 150, 30, 1));
    const moved = AM().transform(img, (x, y) => ({
        x: 2 * x,
        y: 2 * y
    }));
    assert.deepEqual(moved.p[2], [220, 120]);
    assert.equal(moved.ref, 'img1');
    assert.deepEqual(AM().bounds(img), {
        x: 10,
        y: 10,
        width: 100,
        height: 50
    });
});

QUnit.test("findAt skips hidden and locked objects", (assert) => {
    const objects = [square(0, 0, 100, 100, {
        fill: '#ff0000'
    }), Object.assign(square(0, 0, 100, 100, {
        fill: '#00ff00'
    }), {
        locked: true
    }), Object.assign(square(0, 0, 100, 100, {
        fill: '#0000ff'
    }), {
        hidden: true
    })];
    assert.equal(AM().findAt(objects, 50, 50, 1), 0);
});
