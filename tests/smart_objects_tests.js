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

QUnit.module("Smart objects tests");

const M_ = () => wpd.annotationModel;

function bracket(p0, p1, extra) {
    return M_().create('bracket', Object.assign({
        p: [p0, p1],
        text: '**'
    }, extra || {}), {
        size: 20,
        width: 2
    });
}

QUnit.test("bracket: label side, ticks, hit test, transforms", function(assert) {
    const M = M_();
    const h = M.bracketGeometry(bracket([100, 50], [200, 50]));
    assert.deepEqual(h.normal.map(v => v + 0), [0, -1], "left to right: label above");
    assert.deepEqual(h.line[0], [100, 60], "ticks go down (drop = size / 2)");
    assert.deepEqual(h.line[3], [200, 60]);
    assert.ok(h.center[1] < 50 && h.center[0] === 150, "label centered above");
    const v = M.bracketGeometry(bracket([100, 50], [100, 150], {
        drop: 6
    }));
    assert.ok(v.center[0] > 100 && v.center[1] === 100, "top to bottom: label on the right");
    assert.deepEqual(v.line[0], [94, 50], "ticks to the left");

    const b = bracket([100, 50], [200, 50]);
    assert.ok(M.hitTest(b, 150, 51, 2), "on the bar");
    assert.ok(M.hitTest(b, 150, h.center[1], 2), "on the label");
    assert.notOk(M.hitTest(b, 150, 80, 2));
    const scaled = M.transform(b, (x, y) => ({
        x: 2 * x,
        y: 2 * y
    }));
    assert.equal(scaled.drop, 20, "tick length scales with image edits");
    assert.equal(scaled.size, 40);
    const box = M.bounds(b);
    const fitted = M.fitTo(b, box, {
        x: box.x,
        y: box.y,
        width: box.width * 2,
        height: box.height
    });
    assert.equal(fitted.p[1][0] - fitted.p[0][0], 200, "wider");
    assert.equal(fitted.drop, 10, "same tick length");
});

QUnit.test("inset: links, source box through moves and edits", function(assert) {
    const M = M_();
    const rect = (x, y, w, h) => [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h]
    ];
    const inset = M.create('inset', {
        s: rect(0, 0, 10, 10),
        p: rect(30, -10, 25, 25)
    }, {});
    const links = M.insetLinks(inset);
    const key = (l) => JSON.stringify(l);
    assert.deepEqual(links.map(key).sort(), [
        [
            [0, 0],
            [30, -10]
        ],
        [
            [0, 10],
            [30, 15]
        ]
    ].map(key).sort(), "the outer lines, from the left corners");
    const below = M.create('inset', {
        s: rect(0, 0, 10, 10),
        p: rect(-5, 30, 20, 20)
    }, {});
    assert.deepEqual(M.insetLinks(below).map(key).sort(), [
        [
            [0, 0],
            [-5, 30]
        ],
        [
            [10, 0],
            [15, 30]
        ]
    ].map(key).sort(), "copy below: lines from the top corners");
    const inside = M.create('inset', {
        s: rect(10, 10, 5, 5),
        p: rect(0, 0, 50, 50)
    }, {});
    assert.equal(M.insetLinks(inside).length, 0, "no lines when the copy covers the source");

    assert.ok(M.hitTest(inset, 40, 0, 1), "inside the copy");
    assert.ok(M.hitTest(inset, 5, 0, 1), "on the source box");
    assert.deepEqual(M.bounds(inset), {
        x: 30,
        y: -10,
        width: 25,
        height: 25
    }, "bounds: the copy");
    const moved = M.translate(inset, 5, 5);
    assert.deepEqual(moved.s, inset.s, "moving by hand leaves the source");
    assert.deepEqual(moved.p[0], [35, -5]);
    const edited = M.transform(inset, (x, y) => ({
        x: x + 5,
        y: y
    }));
    assert.deepEqual(edited.s[0], [5, 0], "an image edit moves the source too");
});

QUnit.test("nice ticks and number labels", function(assert) {
    const M = M_();
    assert.deepEqual(M.niceTicks(0, 1, 5), [0, 0.25, 0.5, 0.75, 1]);
    assert.deepEqual(M.niceTicks(0, 100, 5), [0, 25, 50, 75, 100]);
    assert.deepEqual(M.niceTicks(-3, 7, 5), [-2.5, 0, 2.5, 5]);
    assert.deepEqual(M.niceTicks(1, 0, 5), [0, 0.25, 0.5, 0.75, 1], "reversed range");
    assert.deepEqual(M.niceTicks(0.1, 0.3, 3), [0.1, 0.2, 0.3], "no float noise");
    assert.deepEqual(M.niceTicks(5, 5, 5), [5]);
    assert.equal(M.formatNumber(0.1 + 0.2), '0.3');
});

QUnit.test("color bar layout", function(assert) {
    const M = M_();
    const bar = (p, extra) => M.create('colorbar', Object.assign({
        p: p,
        min: 0,
        max: 100,
        cmap: 'magma',
        text: 'Counts'
    }, extra || {}), {
        size: 10
    });
    const v = M.colorbarLayout(bar([
        [0, 0],
        [10, 0],
        [10, 100],
        [0, 100]
    ]));
    assert.ok(v.vertical);
    assert.deepEqual(v.ticks.map(t => t.label), ['0', '25', '50', '75', '100']);
    assert.deepEqual(v.ticks[0].a, [10, 100], "min at the bottom, on the right edge");
    assert.deepEqual(v.ticks[4].a, [10, 0]);
    assert.ok(v.ticks[0].center[0] > 10, "labels right of the bar");
    assert.ok(v.title.center[1] < -10, "title above, clear of the top label");
    const h = M.colorbarLayout(bar([
        [0, 0],
        [100, 0],
        [100, 10],
        [0, 10]
    ], {
        text: ''
    }));
    assert.notOk(h.vertical);
    assert.deepEqual(h.ticks[0].a, [0, 10], "min on the left, bottom edge");
    assert.ok(h.ticks[0].center[1] > 10, "labels below");
    assert.equal(h.title, null);
    const b = M.bounds(bar([
        [0, 0],
        [10, 0],
        [10, 100],
        [0, 100]
    ]));
    assert.ok(b.width > 20 && b.y < 0, "bounds include labels and title");
    assert.equal(M.colormapStops('magma').length, 9);
    assert.equal(M.colormapStops('nope'), M.COLORMAPS.viridis);
});

QUnit.test("data label text", function(assert) {
    const T = M_().dataLabelText;
    assert.equal(T([1.23456, 78.9123], 'xy', 3), '(1.23, 78.9)');
    assert.equal(T([1.23456, 78.9123], 'y', 4), '78.91');
    assert.equal(T([1.23456, 78.9123], 'x', 2), '1.2');
    assert.equal(T([42.42], 'xy', 3), '42.4', "one value (bar charts)");
    assert.equal(T([0.000123456, 2], 'x', 3), '0.000123');
    assert.equal(T([20000, 5], 'xy', 3, [(v) => 'day ' + v]), '(day 20000, 5)', "dates");
    assert.equal(T(null, 'xy', 3), '?');
});

QUnit.test("inset placement avoids other objects", function(assert) {
    const U = wpd.annotationToolUtils;
    const page = {
        width: 800,
        height: 600
    };
    const src = {
        x: 100,
        y: 100,
        width: 100,
        height: 60
    };
    const right = U.placeInset(src, page, []);
    assert.deepEqual([right.x > 200, right.width], [true, 250], "2.5x, on the right");
    const blocked = U.placeInset(src, page, [{
        x: 210,
        y: 0,
        width: 590,
        height: 600
    }]);
    assert.ok(blocked.y > 160 && blocked.x + blocked.width <= 215, "below, (almost) clear of the object on the right");
    const big = U.placeInset({
        x: 0,
        y: 0,
        width: 700,
        height: 500
    }, page, []);
    assert.ok(big.width <= 320, "no room: a smaller copy");
});

QUnit.test("chart scales, ticks and ranges", function(assert) {
    const M = M_();
    assert.equal(M.axisFraction({
        min: 0,
        max: 10
    }, 2.5), 0.25);
    assert.equal(M.axisFraction({
        min: 1,
        max: 1000,
        log: true
    }, 10), 1 / 3);
    assert.ok(isNaN(M.axisFraction({
        min: 1,
        max: 1000,
        log: true
    }, 0)), "no log of 0");
    assert.deepEqual(M.axisTicks({
        min: 1,
        max: 1000,
        log: true
    }), [1, 10, 100, 1000]);
    assert.deepEqual(M.axisTicks({
        min: 1,
        max: 50,
        log: true
    }), [1, 2, 5, 10, 20, 50], "under two decades: 2x and 5x too");
    assert.deepEqual(M.axisTicks({
        min: 0,
        max: 10
    }), [0, 2, 4, 6, 8, 10]);
    assert.deepEqual(M.niceRange(0.3, 9.7), [0, 10]);
    assert.deepEqual(M.niceRange(-13, 42), [-20, 60], "steps of 20");
    assert.deepEqual(M.niceRange(3, 450, true), [1, 1000]);
    assert.deepEqual(M.niceRange(5, 5), [4.4, 5.6], "one value: padded by 10%, rounded out");
    assert.deepEqual(M.niceRange(NaN, 1), [0, 1]);
});

QUnit.test("chart mapping and layout", function(assert) {
    const M = M_();
    const chart = M.create('chart', {
        p: [
            [100, 100],
            [300, 100],
            [300, 200],
            [100, 200]
        ],
        axes: 'XY',
        datasets: null,
        x: {
            min: 0,
            max: 10,
            title: 'Time'
        },
        y: {
            min: 1,
            max: 100,
            log: true,
            title: 'Signal'
        },
        show: 'both',
        legend: true
    }, {
        size: 10
    });
    assert.deepEqual(M.chartPoint(chart, 0, 1), [100, 200], "origin at the bottom left");
    assert.deepEqual(M.chartPoint(chart, 10, 100), [300, 100]);
    assert.deepEqual(M.chartPoint(chart, 5, 10), [200, 150], "log: 10 is half way");
    assert.equal(M.chartPoint(chart, 5, -1), null);
    const L = M.chartLayout(chart);
    assert.deepEqual(L.xTicks.map(t => t.label), ['0', '2', '4', '6', '8', '10']);
    assert.deepEqual(L.yTicks.map(t => t.label), ['1', '2', '5', '10', '20', '50', '100']);
    assert.ok(L.xTicks[0].center[1] > 200, "x labels below");
    assert.ok(L.yTicks[0].center[0] < 100, "y labels on the left");
    assert.ok(L.yTitle.center[0] < L.yTicks[0].center[0], "y title left of its labels");
    assert.ok(L.xTitle.center[1] > L.xTicks[0].center[1], "x title below its labels");
    const b = M.bounds(chart);
    assert.ok(b.x < 90 && b.y + b.height > 215, "bounds include labels and titles");
    const moved = M.translate(chart, 10, 0);
    assert.deepEqual(M.chartPoint(moved, 0, 1), [110, 200]);
});
