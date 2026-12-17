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

QUnit.module("Guided trace");

function traceImage(draw) {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 600, 400);
    draw(ctx);
    return ctx.getImageData(0, 0, 600, 400);
}

const traceStats = (errs) => ({
    max: Math.max(...errs),
    mean: errs.reduce((a, b) => a + b, 0) / errs.length
});

QUnit.test("a loop (not a function of x) traced through five clicks", function(assert) {
    const im = traceImage(ctx => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(300, 200, 120, 0, 2 * Math.PI);
        ctx.stroke();
    });
    const cm = wpd.guidedTrace.coverage(im, [0, 0, 0], 120);
    // clicks a little off the circle snap onto it
    const clicks = [0, 90, 180, 270, 359].map(a => wpd.guidedTrace.snap(cm, 300 + 123 * Math.cos(a * Math.PI / 180),
        200 + 123 * Math.sin(a * Math.PI / 180)));
    const pts = wpd.guidedTrace.trace(cm, clicks, 10);
    const s = traceStats(pts.map(([x, y]) => Math.abs(Math.hypot(x - 300, y - 200) - 120)));
    assert.ok(s.max < 0.8 && s.mean < 0.3, `on the circle (max ${s.max.toFixed(2)}, mean ${s.mean.toFixed(2)} px)`);
    // all the way round, every 10 px
    assert.ok(Math.abs(pts.length - 2 * Math.PI * 120 / 10) <= 3, `${pts.length} points every 10 px`);
});

QUnit.test("through crossings, the clicks choose the curve", function(assert) {
    const f1 = x => 200 + 100 * Math.sin(x / 60),
        f2 = x => 200 - 100 * Math.sin(x / 60);
    const im = traceImage(ctx => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        for (const f of [f1, f2]) {
            ctx.beginPath();
            for (let x = 10; x <= 590; x++) {
                x === 10 ? ctx.moveTo(x, f(x)) : ctx.lineTo(x, f(x));
            }
            ctx.stroke();
        }
    });
    const cm = wpd.guidedTrace.coverage(im, [0, 0, 0], 120);
    const clicks = [30, 120, 250, 330, 450, 570].map(x => wpd.guidedTrace.snap(cm, x, f1(x)));
    const pts = wpd.guidedTrace.trace(cm, clicks, 10);
    const s = traceStats(pts.map(([x, y]) => Math.abs(y - f1(x))));
    assert.ok(s.max < 1.5, `stays on the clicked curve (max ${s.max.toFixed(2)} px)`);
});

QUnit.test("the middle of a thick stroke, across a gap", function(assert) {
    const f = x => 200 + 100 * Math.sin(x / 60);
    const im = traceImage(ctx => {
        ctx.strokeStyle = 'rgb(200,30,30)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        for (let x = 10; x <= 590; x++) {
            x === 10 ? ctx.moveTo(x, f(x)) : ctx.lineTo(x, f(x));
        }
        ctx.stroke();
        // a label box hides part of it
        ctx.fillStyle = '#fff';
        ctx.fillRect(280, 150, 30, 120);
    });
    const palette = [{
        r: 255,
        g: 255,
        b: 255,
        kind: 'background',
        distance: 40
    }, {
        r: 200,
        g: 30,
        b: 30,
        kind: 'chromatic',
        distance: 100
    }];
    const pick = wpd.guidedTrace.colorAt(im, palette, 20, f(20) + 2);
    assert.deepEqual(pick.color, [200, 30, 30], "the curve's color under the first click");
    const cm = wpd.guidedTrace.coverage(im, pick.color, pick.distance);
    const pts = wpd.guidedTrace.trace(cm, [wpd.guidedTrace.snap(cm, 20, f(20)), wpd.guidedTrace.snap(cm, 580, f(580))], 10);
    const on = pts.filter(([x]) => x < 275 || x > 315);
    const s = traceStats(on.map(([x, y]) => Math.abs(y - f(x))));
    assert.ok(s.max < 1.5 && s.mean < 0.5, `on the middle (max ${s.max.toFixed(2)}, mean ${s.mean.toFixed(2)} px)`);
    assert.ok(pts[0][0] < 25 && pts[pts.length - 1][0] > 575, "end to end, across the gap");
});

QUnit.test("resample: every step px along the path, ends kept", function(assert) {
    const pts = wpd.guidedTrace.resample([
        [0, 0],
        [100, 0]
    ], 10);
    assert.equal(pts.length, 11, "11 points");
    assert.deepEqual(pts[5], [50, 0], "evenly spaced");
    assert.deepEqual(wpd.guidedTrace.resample([], 10), [], "empty");
});

QUnit.test("colorAt: a click on or near a curve next to an axis line picks the curve (start.png)", function(assert) {
    const done = assert.async();
    const img = new Image();
    img.onload = function() {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const im = ctx.getImageData(0, 0, img.width, img.height);
        const palette = wpd.colorAnalyzer.getPalette(im);
        const px = (x, y) => Array.from(im.data.slice(4 * (y * im.width + x), 4 * (y * im.width + x) + 3));
        // the curve's darkest pixel in a column (a 1 px line, anti-aliased)
        const curveY = (x, is) => {
            let best = null,
                bestS = -1;
            for (let y = 50; y < 540; y++) {
                const [r, g, b] = px(x, y);
                const s = is(r, g, b);
                if (s > bestS) {
                    bestS = s;
                    best = y;
                }
            }
            return best;
        };
        const green = (r, g, b) => g - r - b;
        const red = (r, g, b) => r - g - b;
        // the plot box's left axis is at x 100, the right one at x 720
        for (const [name, is, x] of [
                ['green, 3 px from the left axis', green, 103],
                ['green, 4 px from the left axis', green, 104],
                ['red, 3 px from the left axis', red, 103],
                ['red, 3 px from the right axis', red, 716],
                ['green, 4 px from the right axis', green, 715]
            ]) {
            const y = curveY(x, is);
            // on the line, and a pixel or so off it either way
            for (const dy of [0.5, -0.8, 1.6]) {
                const pick = wpd.guidedTrace.colorAt(im, palette, x + 0.5, y + dy);
                assert.ok(pick != null && is(...pick.color) > 60, `${name}, ${dy} px: ${JSON.stringify(pick && pick.color)}`);
            }
        }
        done();
    };
    img.src = '../start.png';
});

QUnit.test("shortestPath stops at its target with the same path as the full window", function(assert) {
    // random coverage with a few strokes: the path found by stopping when
    // the target is reached is the one the full search gives
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const W = 160,
        H = 120;
    const cov = new Float32Array(W * H);
    for (let i = 0; i < cov.length; i++) {
        cov[i] = rnd() < 0.7 ? 0 : rnd();
    }
    for (let x = 0; x < W; x++) {
        cov[Math.round(60 + 30 * Math.sin(x / 15)) * W + x] = 1;
    }
    const cm = {
        cov: cov,
        width: W,
        height: H
    };
    for (let k = 0; k < 40; k++) {
        const a = [Math.floor(rnd() * W), Math.floor(rnd() * H)],
            b = [Math.floor(rnd() * W), Math.floor(rnd() * H)];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const m = Math.max(20, 0.3 * len);
        const full = new wpd.guidedTrace.Wire(cm, a, {
            x0: Math.min(a[0], b[0]) - m,
            y0: Math.min(a[1], b[1]) - m,
            x1: Math.max(a[0], b[0]) + m,
            y1: Math.max(a[1], b[1]) + m
        }).pathTo(b[0], b[1]);
        assert.deepEqual(wpd.guidedTrace.shortestPath(cm, a, b), full, `${a} → ${b}`);
    }
});

QUnit.test("coverage is the per-pixel formula (runs of one color reuse it)", function(assert) {
    // the coverage as first written: each pixel by itself
    const reference = (imageData, color, distance, paper) => {
        const d = imageData.data;
        const cov = new Float32Array(imageData.width * imageData.height);
        const half = Math.max(1, distance / 2);
        const P = paper || [255, 255, 255];
        const dr0 = color[0] - P[0],
            dg0 = color[1] - P[1],
            db0 = color[2] - P[2];
        const len2 = dr0 * dr0 + dg0 * dg0 + db0 * db0;
        const fit = (dist) => dist <= half ? 1 : dist >= distance ? 0 : (distance - dist) / half;
        for (let i = 0; i < cov.length; i++) {
            const [r, g, b] = wpd.colorUtils.rgbAt(d, 4 * i, 'over-white');
            const full = fit(Math.hypot(r - color[0], g - color[1], b - color[2]));
            let mixed = 0;
            if (len2 > 400) {
                const t = Math.max(0, Math.min(1, ((r - P[0]) * dr0 + (g - P[1]) * dg0 + (b - P[2]) * db0) / len2));
                mixed = t * fit(Math.hypot(r - P[0] - t * dr0, g - P[1] - t * dg0, b - P[2] - t * db0));
            }
            cov[i] = Math.max(full, mixed);
        }
        return cov;
    };
    let seed = 5;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const W = 80,
        H = 60;
    const data = new Uint8ClampedArray(W * H * 4);
    let c = [255, 255, 255, 255];
    for (let i = 0; i < W * H; i++) {
        // runs of a color, some only differing in alpha
        if (rnd() < 0.3) {
            c = rnd() < 0.5 ? [c[0], c[1], c[2], Math.floor(rnd() * 256)] : [0, 1, 2, 3].map(() => Math.floor(rnd() * 256));
        }
        data.set(c, 4 * i);
    }
    const im = {
        width: W,
        height: H,
        data: data
    };
    for (const [color, distance, paper] of [
            [
                [30, 100, 200], 60, null
            ],
            [
                [0, 0, 0], 120, [250, 245, 240]
            ],
            [
                [250, 250, 250], 40, null
            ]
        ]) {
        const got = wpd.guidedTrace.coverage(im, color, distance, paper).cov;
        const want = reference(im, color, distance, paper);
        assert.ok(got.every((v, i) => Object.is(v, want[i])), `${color} ${distance}`);
    }
});
