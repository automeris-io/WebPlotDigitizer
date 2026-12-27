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

QUnit.module("Plot frame detection");

function frameImage(width, height, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    draw(ctx);
    return ctx.getImageData(0, 0, width, height);
}

// ticks along the bottom and left of [x0, y0, x1, y1], outward, with labels
function ticksAndLabels(ctx, x0, y0, x1, y1) {
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#000';
    ctx.font = '12px sans-serif';
    for (let k = 0; k <= 5; k++) {
        const x = Math.round(x0 + k * (x1 - x0) / 5) + 0.5;
        const y = Math.round(y1 - k * (y1 - y0) / 5) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, y1);
        ctx.lineTo(x, y1 + 6);
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 - 6, y);
        ctx.stroke();
        ctx.fillText(String(k * 20), x - 6, y1 + 20);
        ctx.fillText(String(k * 20), x0 - 30, y + 4);
    }
}

function near(assert, got, want, tolerance, what) {
    assert.ok(Math.abs(got - want) <= tolerance, what + ": " + got.toFixed(2) + " vs " + want);
}

QUnit.test("box frame among a title, a legend box, a curve and a figure border", function(assert) {
    const im = frameImage(640, 480, (ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, 638, 478); // border around the figure
        ctx.strokeRect(80, 60, 500, 340); // the plot frame: lines at 80, 580 / 60, 400
        ticksAndLabels(ctx, 80, 60, 580, 400);
        ctx.lineWidth = 1;
        ctx.strokeRect(440.5, 80.5, 120, 50); // legend box
        ctx.font = '20px sans-serif';
        ctx.fillText('A chart title', 250, 40);
        ctx.strokeStyle = '#c00';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(90, 380);
        ctx.bezierCurveTo(200, 100, 400, 350, 570, 120);
        ctx.stroke();
    });
    const f = wpd.plotFrame.detect(im);
    assert.equal(f.kind, 'box');
    // lines 2 px wide centered on 80/580/60/400: the area clears them by 1 px
    near(assert, f.box.x0, 82, 0.5, "left");
    near(assert, f.box.x1, 578, 0.5, "right");
    near(assert, f.box.y0, 62, 0.5, "top");
    near(assert, f.box.y1, 398, 0.5, "bottom");
    const m = wpd.plotFrame.areaMask(f, 640, 480);
    assert.ok(m.has(200 * 640 + 300), "inside");
    assert.notOk(m.has(400 * 640 + 300), "not the bottom line");
    assert.notOk(m.has(40 * 640 + 300), "not the title");
    near(assert, m.size, (578 - 82) * (398 - 62), 600, "area");
});

QUnit.test("x and y axes only (an L)", function(assert) {
    const im = frameImage(600, 400, (ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(70, 30);
        ctx.lineTo(70, 340);
        ctx.lineTo(560, 340);
        ctx.stroke();
        ticksAndLabels(ctx, 70, 30, 560, 340);
    });
    const f = wpd.plotFrame.detect(im);
    assert.equal(f.kind, 'axes');
    near(assert, f.box.x0, 72, 0.5, "left");
    near(assert, f.box.y1, 338, 0.5, "bottom");
    near(assert, f.box.x1, 560, 2, "right: where the x axis ends");
    near(assert, f.box.y0, 30, 2, "top: where the y axis ends");
    assert.equal(f.right, null);
});

QUnit.test("grid lines without axes", function(assert) {
    const im = frameImage(600, 400, (ctx) => {
        ctx.strokeStyle = '#bbb';
        ctx.lineWidth = 1;
        for (let k = 0; k <= 4; k++) {
            ctx.beginPath();
            ctx.moveTo(60, 40.5 + k * 80);
            ctx.lineTo(560, 40.5 + k * 80);
            ctx.moveTo(60.5 + k * 125, 40);
            ctx.lineTo(60.5 + k * 125, 360);
            ctx.stroke();
        }
    });
    const f = wpd.plotFrame.detect(im);
    assert.equal(f.kind, 'grid');
    near(assert, f.box.x0, 61.5, 0.6, "left");
    near(assert, f.box.x1, 559.5, 0.6, "right");
    near(assert, f.box.y0, 41.5, 0.6, "top");
    near(assert, f.box.y1, 359.5, 0.6, "bottom");
});

QUnit.test("a tilted frame (scan)", function(assert) {
    const im = frameImage(640, 480, (ctx) => {
        ctx.translate(320, 240);
        ctx.rotate(2 * Math.PI / 180);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(-240, -160, 480, 320);
    });
    const f = wpd.plotFrame.detect(im);
    assert.equal(f.kind, 'box');
    near(assert, f.angle, 2, 0.15, "angle");
    // the corners of the area lie on the rotated frame, 2 px in
    const rot = (x, y) => [320 + x * Math.cos(2 * Math.PI / 180) - y * Math.sin(2 * Math.PI / 180),
        240 + x * Math.sin(2 * Math.PI / 180) + y * Math.cos(2 * Math.PI / 180)
    ];
    const tl = rot(-238, -158);
    near(assert, f.corners[0][0], tl[0], 0.6, "top-left x");
    near(assert, f.corners[0][1], tl[1], 0.6, "top-left y");
    const m = wpd.plotFrame.areaMask(f, 640, 480);
    const inner = rot(230, 150);
    assert.ok(m.has(Math.floor(inner[1]) * 640 + Math.floor(inner[0])), "inside near the corner");
    const outer = rot(-236, 162);
    assert.notOk(m.has(Math.floor(outer[1]) * 640 + Math.floor(outer[0])), "outside the bottom line");
});

QUnit.test("two panels: hints choose the panel", function(assert) {
    const im = frameImage(800, 400, (ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(60, 40, 300, 300);
        ctx.strokeRect(460, 40, 320, 300);
    });
    assert.equal(Math.round(wpd.plotFrame.detect(im).box.x0), 462, "the larger panel without hints");
    const f = wpd.plotFrame.detect(im, {
        hints: [
            [60, 340],
            [360, 340]
        ]
    });
    near(assert, f.box.x0, 62, 0.5, "the panel with the calibration points");
    near(assert, f.box.x1, 358, 0.5, "its right side");
});

QUnit.test("no frame", function(assert) {
    const im = frameImage(300, 200, (ctx) => {
        ctx.fillStyle = '#000';
        ctx.font = '20px sans-serif';
        ctx.fillText('just text', 40, 100);
    });
    assert.equal(wpd.plotFrame.detect(im), null);
});

QUnit.test("an axes L inside a border around the image", function(assert) {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 600, 400);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.strokeRect(6.5, 6.5, 587, 387);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(80, 30);
    ctx.lineTo(80, 340);
    ctx.lineTo(570, 340);
    ctx.stroke();
    const f = wpd.plotFrame.detect(ctx.getImageData(0, 0, 600, 400));
    assert.equal(f.kind, 'axes', "the axes, not the border");
    assert.ok(Math.abs(f.left.x - 80) <= 1 && Math.abs(f.bottom.y - 340) <= 1, "at the axes lines");
});

QUnit.test("dense dark grid stays fast in detect and panels (#499)", function(assert) {
    const W = 600,
        H = 600;
    const im = frameImage(W, H, (ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        for (let k = 0; k <= 24; k++) {
            const p = Math.round(50 + k * 500 / 24) + 0.5;
            ctx.beginPath();
            ctx.moveTo(50, p);
            ctx.lineTo(550, p);
            ctx.moveTo(p, 50);
            ctx.lineTo(p, 550);
            ctx.stroke();
        }
    });
    const t0 = performance.now();
    const f = wpd.plotFrame.detect(im);
    const p = wpd.plotFrame.panels(im);
    const ms = performance.now() - t0;
    assert.ok(f != null && f.kind === 'box', "outer box detected");
    assert.ok(p.length >= 1, "panels returns cleanly");
    assert.ok(ms < 1500, `25x25 dark grid finished in ${Math.round(ms)} ms`);
});
