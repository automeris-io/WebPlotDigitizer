QUnit.module("Multi-panel figures");

// a plot in [x0, y0, x1, y1]: a box (or the bottom-left axes), ticks,
// labels, a curve, a title above it
function drawPanel(ctx, x0, y0, x1, y1, opts) {
    const o = opts || {};
    ctx.strokeStyle = '#000';
    ctx.lineWidth = o.width || 1.5;
    ctx.beginPath();
    if (o.axesOnly) {
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0, y1);
        ctx.lineTo(x1, y1);
    } else {
        ctx.rect(x0, y0, x1 - x0, y1 - y0);
    }
    ctx.stroke();
    ticksAndLabels(ctx, x0, y0, x1, y1);
    if (o.grid) {
        ctx.strokeStyle = '#222';
        ctx.lineWidth = 1;
        for (let k = 1; k < 5; k++) {
            const x = x0 + k * (x1 - x0) / 5,
                y = y0 + k * (y1 - y0) / 5;
            ctx.beginPath();
            ctx.moveTo(x, y0);
            ctx.lineTo(x, y1);
            ctx.moveTo(x0, y);
            ctx.lineTo(x1, y);
            ctx.stroke();
        }
    }
    ctx.strokeStyle = o.color || '#c00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k <= 50; k++) {
        const x = x0 + 5 + k * (x1 - x0 - 10) / 50;
        const y = y1 - 5 - (y1 - y0 - 10) * (0.5 + 0.4 * Math.sin(k / 8));
        k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#000';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(o.label || '', x0 - 40, y0 - 10);
}

function checkPanels(assert, found, want, what) {
    assert.equal(found.length, want.length, `${what}: ${found.length} panels (want ${want.length})`);
    want.forEach((w, i) => {
        const f = found[i];
        if (!f) {
            return;
        }
        const err = Math.max(Math.abs(f.rect.x0 - w[0]), Math.abs(f.rect.y0 - w[1]), Math.abs(f.rect.x1 - w[2]), Math.abs(f.rect.y1 - w[3]));
        assert.ok(err <= 2, `${what}: panel ${i + 1} at ${JSON.stringify(f.rect)} (want ${w}), off ${err.toFixed(2)}`);
    });
}

QUnit.test("a 2 x 2 grid of boxed plots inside a figure border, in reading order", function(assert) {
    const want = [
        [80, 50, 360, 260],
        [480, 50, 760, 260],
        [80, 340, 360, 550],
        [480, 340, 760, 550]
    ];
    const im = frameImage(820, 610, (ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(4, 4, 812, 602);
        want.forEach((r, i) => drawPanel(ctx, r[0], r[1], r[2], r[3], {
            label: '(' + 'abcd' [i] + ')',
            grid: i === 3
        }));
    });
    checkPanels(assert, wpd.plotFrame.panels(im), want, '2 x 2');
    // the plot area of each is inside its lines
    const p = wpd.plotFrame.panels(im)[0];
    assert.ok(p.box.x0 > 80 && p.box.x0 < 83 && p.box.y1 < 260 && p.box.y1 > 257, 'plot area inside the lines');
    assert.ok(p.contains(200, 150) && !p.contains(500, 150), 'contains');
});

QUnit.test("three plots in a row with only x and y axes", function(assert) {
    const want = [
        [60, 40, 300, 330],
        [380, 40, 620, 330],
        [700, 40, 940, 330]
    ];
    const im = frameImage(980, 380, (ctx) => {
        want.forEach((r, i) => drawPanel(ctx, r[0], r[1], r[2], r[3], {
            axesOnly: true,
            label: 'ABC' [i]
        }));
    });
    checkPanels(assert, wpd.plotFrame.panels(im), want, '1 x 3 axes');
});

QUnit.test("one plot with an inset; one plot with dark grid lines", function(assert) {
    const im = frameImage(700, 500, (ctx) => {
        drawPanel(ctx, 80, 40, 660, 440);
        // the inset: a small box inside the plot
        ctx.fillStyle = '#fff';
        ctx.fillRect(430, 60, 200, 130);
        drawPanel(ctx, 460, 70, 630, 180, {
            width: 1
        });
    });
    checkPanels(assert, wpd.plotFrame.panels(im), [
        [80, 40, 660, 440]
    ], 'inset');
    const grid = frameImage(700, 500, (ctx) => drawPanel(ctx, 80, 40, 660, 440, {
        grid: true
    }));
    checkPanels(assert, wpd.plotFrame.panels(grid), [
        [80, 40, 660, 440]
    ], 'grid');
});

QUnit.test("a 3 x 2 grid of small panels of different sizes", function(assert) {
    const want = [];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 2; c++) {
            const x0 = 70 + c * 330,
                y0 = 30 + r * 230;
            want.push([x0, y0, x0 + (c === 0 ? 220 : 260), y0 + 170]);
        }
    }
    const im = frameImage(700, 720, (ctx) => want.forEach((r) => drawPanel(ctx, r[0], r[1], r[2], r[3])));
    checkPanels(assert, wpd.plotFrame.panels(im), want, '3 x 2');
});

QUnit.test("a large figure is searched at a reduced size", function(assert) {
    const want = [
        [160, 100, 720, 520],
        [960, 100, 1520, 520],
        [160, 680, 720, 1100],
        [960, 680, 1520, 1100]
    ];
    const im = frameImage(1640, 1220, (ctx) => want.forEach((r) => drawPanel(ctx, r[0], r[1], r[2], r[3], {
        width: 3
    })));
    const found = wpd.plotFrame.panels(im, {
        maxSide: 800
    });
    assert.equal(found.length, 4, '4 panels');
    want.forEach((w, i) => {
        const f = found[i];
        const err = Math.max(Math.abs(f.rect.x0 - w[0]), Math.abs(f.rect.y0 - w[1]), Math.abs(f.rect.x1 - w[2]), Math.abs(f.rect.y1 - w[3]));
        assert.ok(err <= 3, `panel ${i + 1} off ${err.toFixed(2)}`);
        assert.ok(f.contains((w[0] + w[2]) / 2, (w[1] + w[3]) / 2) && !f.contains(w[0] - 5, w[1] + 50), `contains ${i + 1}`);
    });
});
