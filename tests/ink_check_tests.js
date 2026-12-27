/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This file is part of WebPlotDigitizer.

    WebPlotDigitizer is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    WebPlotDigitizer is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with WebPlotDigitizer.  If not, see <http://www.gnu.org/licenses/>.
*/

QUnit.module("Ink check");

function inkCheckCase(name) {
    const c = wpdRegression.CASES.find(k => k.name === name);
    const canvas = document.createElement('canvas');
    canvas.width = wpdRegression.size.width;
    canvas.height = wpdRegression.size.height;
    const ctx = canvas.getContext('2d');
    c.draw(ctx);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pts = wpdRegression.helpers.extract(c, imageData);
    return wpd.inkCheck.check(imageData, [{
        name: name,
        points: pts,
        color: [1, 3, 5].map(i => parseInt(c.color.slice(i, i + 2), 16)),
        distance: c.distance,
        area: wpdRegression.helpers.plotMask(),
        kind: /markers|template|blobs/.test(c.algorithm) ? 'markers' : 'line'
    }])[0];
}

QUnit.test("good extractions pass", function(assert) {
    for (const name of ['curve: sine 2 px', 'curve: sine 1 px', 'curve: dashed', 'curve: crossing, red',
            'x-step interp: sigmoid', 'custom-x: line at x = 1..9', 'markers: circles 9 px',
            'markers: hollow circles', 'markers: on a same-color line', 'shape: circles on a same-color line'
        ]) {
        const res = inkCheckCase(name);
        const sum = wpd.inkCheck.summary(res);
        assert.ok(sum.ok, name + ': ' + sum.text);
    }
});

QUnit.test("problems are flagged", function(assert) {
    let res = inkCheckCase('curve: same-color legend text');
    assert.ok(res.unexplained.length >= 3, "the legend text is unexplained ink");
    assert.ok(res.unexplained.every(u => u[1] < 60), "up where the legend is");
    res = inkCheckCase('x-step interp: gap');
    assert.ok(res.offInk.length > 5, "points interpolated across the gap are off the ink");
    res = inkCheckCase('curve: same-color markers on it');
    assert.ok(res.unexplained.length >= 3, "markers on the line");
    assert.notOk(wpd.inkCheck.summary(res).ok);
});

QUnit.test("a jump between two curves, and the same ink twice", function(assert) {
    const W = 300,
        H = 200;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    for (const y of [60, 140]) {
        ctx.beginPath();
        ctx.moveTo(20, y);
        ctx.lineTo(280, y);
        ctx.stroke();
    }
    const im = ctx.getImageData(0, 0, W, H);
    // a series that switches from the upper to the lower line at x = 150
    const pts = [];
    for (let x = 22; x < 280; x += 4) {
        pts.push([x, x < 150 ? 60 : 140]);
    }
    const upper = [];
    for (let x = 22; x < 280; x += 4) {
        upper.push([x, 60]);
    }
    const res = wpd.inkCheck.check(im, [{
        name: 'switching',
        points: pts,
        color: [0, 0, 0],
        distance: 80,
        kind: 'line'
    }, {
        name: 'upper',
        points: upper,
        color: [0, 0, 0],
        distance: 80,
        kind: 'line'
    }]);
    assert.equal(res[0].jumps.length, 1, "one jump");
    assert.ok(Math.abs(res[0].jumps[0][0] - 150) < 4 && Math.abs(res[0].jumps[0][1] - 100) < 2, "between the lines at x 150");
    assert.equal(res[0].offInk.length, 0, "every point is on ink");
    assert.equal(res[1].sameInkAs, null, "the full upper series is its own");
    assert.ok(res[0].explained < 0.6, "half of each line is left: " + res[0].explained);
    // the same series twice
    const twice = wpd.inkCheck.check(im, [{
        name: 'a',
        points: upper,
        color: [0, 0, 0],
        distance: 80,
        kind: 'line'
    }, {
        name: 'b',
        points: upper,
        color: [0, 0, 0],
        distance: 80,
        kind: 'line'
    }]);
    assert.equal(twice[0].sameInkAs, null, "the first keeps it");
    assert.equal(twice[1].sameInkAs, 'a', "the second is a duplicate");
});

QUnit.test("ordered: a traced loop is linked in its own order", function(assert) {
    const W = 400,
        H = 300;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#d62728';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(200, 150, 120, 60, 0, 0, 2 * Math.PI);
    ctx.stroke();
    const im = ctx.getImageData(0, 0, W, H);
    const pts = [];
    for (let a = 0; a <= 360; a += 5) {
        pts.push([200 + 120 * Math.cos(a * Math.PI / 180), 150 + 60 * Math.sin(a * Math.PI / 180)]);
    }
    const series = (ordered) => [{
        name: 'Loop',
        points: pts,
        color: [214, 39, 40],
        distance: 60,
        kind: 'line',
        strokeWidth: 2,
        ordered: ordered
    }];
    const inX = wpd.inkCheck.check(im, series(false))[0];
    const inOrder = wpd.inkCheck.check(im, series(true))[0];
    assert.ok(inX.jumps.length > 0, "in x order: the two halves make jumps");
    assert.equal(inOrder.jumps.length, 0, "in order: no jumps");
    assert.ok(inOrder.explained > 0.97, `in order: ${(100 * inOrder.explained).toFixed(0)}% explained`);
});

QUnit.test("issues: gaps in the curve, other marks, stray points (not jumps)", function(assert) {
    const W = 400,
        H = 240;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#c00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 160);
    ctx.lineTo(380, 100);
    ctx.stroke();
    // a word of the same color far from the curve
    ctx.fillStyle = '#c00';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('Label', 40, 40);
    const im = ctx.getImageData(0, 0, W, H);
    const y = (x) => 160 - 60 * (x - 20) / 360;
    // points every 4 px, none from x 180 to 240, one stray point at x 100
    const pts = [];
    for (let x = 22; x < 378; x += 4) {
        if (x < 180 || x > 240) {
            pts.push([x, x === 102 ? y(x) - 50 : y(x)]);
        }
    }
    const res = wpd.inkCheck.check(im, [{
        name: 's',
        points: pts,
        color: [204, 0, 0],
        distance: 90,
        kind: 'line'
    }])[0];
    const is = wpd.inkCheck.issues(res, pts);
    assert.ok(is.missed.some(({
        rect
    }) => rect[0] < 200 && rect[2] > 220), "the gap is a missed part: " + JSON.stringify(is.missed));
    assert.equal(is.other.length, 1, "the word is one other place: " + JSON.stringify(is.other));
    assert.ok(is.other[0].rect[1] < 45 && is.other[0].rect[0] < 60, "up where the word is");
    assert.equal(is.offInk.length, 1, "the stray point");
    assert.equal(pts[is.offInk[0].index][0], 102, "at x 102");
    assert.equal(is.jumps.length, 0, "a stray point is no jump: " + JSON.stringify(res.jumpSegments));
});

QUnit.test("issues: grouping many unexplained regions stays fast (#499)", function(assert) {
    // 1200 small unexplained regions in two clusters (previously O(M^3))
    const unexplained = [];
    for (let k = 0; k < 600; k++) {
        unexplained.push([k * 3, 20, k * 3 + 2, 24, 8]);
        unexplained.push([k * 3, 180, k * 3 + 2, 184, 8]);
    }
    const pts = [];
    for (let x = 0; x < 1800; x += 10) {
        pts.push([x, 22]);
    }
    const t0 = performance.now();
    const is = wpd.inkCheck.issues({
        kind: 'line',
        strokeWidth: 2,
        unexplained: unexplained,
        offInk: [],
        jumpSegments: []
    }, pts);
    const ms = performance.now() - t0;
    assert.equal(is.missed.length, 1, "top row merges into 1 missed region");
    assert.equal(is.other.length, 1, "bottom row merges into 1 other region");
    assert.ok(ms < 250, `grouped 1200 rects in ${Math.round(ms)} ms`);
});
