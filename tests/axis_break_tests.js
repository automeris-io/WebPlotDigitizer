QUnit.module("Broken axes");

// x 0..10 over px 100..700; y 0..10 over px 500..300 (lower part), a break,
// then y 100..1000 over px 260..100 (upper part, ticks at 100 and 500)
function brokenAxes(opts) {
    const o = opts || {};
    const cal = new wpd.Calibration(2);
    cal.addPoint(100, 500, "0", "0");
    cal.addPoint(700, 500, "10", "0");
    cal.addPoint(100, o.y1px || 500, "0", o.y1 || "0");
    cal.addPoint(100, o.y2px || 300, "0", o.y2 || "10");
    const axes = new wpd.XYAxes();
    axes.calibrate(cal, false, !!o.logY, true);
    return axes;
}

QUnit.test("A Y axis in two parts reads each with its own scale", function(assert) {
    const axes = brokenAxes();
    assert.notOk(axes.hasBreaks());
    // the upper part: 100 at px 260, 500 at px 180 (5 per px)
    assert.ok(axes.addBreak('y', {
        p1: {
            x: 100,
            y: 260
        },
        p2: {
            x: 100,
            y: 180
        },
        v1: '100',
        v2: '500'
    }));
    assert.ok(axes.hasBreaks());
    const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
    // the lower part as before
    close(axes.pixelToData(400, 400)[1], 5, 'lower part');
    close(axes.pixelToData(400, 400)[0], 5, 'x');
    // the upper part
    close(axes.pixelToData(400, 220)[1], 300, 'upper part');
    close(axes.pixelToData(400, 120)[1], 800, 'upper part, beyond the ticks');
    // the parts meet halfway between px 300 (10) and px 260 (100): px 280
    close(axes.pixelToData(400, 281)[1], 10.95, 'just below the break');
    close(axes.pixelToData(400, 279)[1], 5, 'just above the break (upper scale)');
    const lines = axes.getBreakLines();
    assert.equal(lines.length, 1);
    close(lines[0].a.y, 280, 'break line');
    close(lines[0].b.y, 280, 'break line');
    // back to pixels in either part
    close(axes.dataToPixel(5, 300).y, 220, 'dataToPixel upper');
    close(axes.dataToPixel(5, 5).y, 400, 'dataToPixel lower');
    // a value in the gap: the upper part's scale carried on to the break
    close(axes.dataToPixel(5, 50).y, 270, 'gap');
    // overlapping ticks or bad values are refused
    assert.notOk(axes.addBreak('y', {
        p1: {
            x: 100,
            y: 450
        },
        p2: {
            x: 100,
            y: 200
        },
        v1: '1',
        v2: '2'
    }), 'overlaps the main part');
    assert.notOk(axes.addBreak('y', {
        p1: {
            x: 100,
            y: 90
        },
        p2: {
            x: 100,
            y: 80
        },
        v1: 'abc',
        v2: '2'
    }), 'bad value');
    // a calibration edit keeps the breaks (positions from the new
    // calibration): y 0..20 over the same pixels
    const cal = axes.calibration;
    cal.changePointPx(3, 100, 300);
    cal.setDataAt(3, 0, '20');
    axes.calibrate(cal, false, false, true);
    close(axes.pixelToData(400, 400)[1], 10, 'lower part after recalibration');
    close(axes.pixelToData(400, 220)[1], 300, 'upper part after recalibration');
});

QUnit.test("X breaks, log axes, three parts, save and load, image edits", function(assert) {
    // log y: 1..10 over px 500..300; above a break 1000..10000 over 260..180
    const axes = brokenAxes({
        logY: true,
        y1: '1',
        y2: '10'
    });
    assert.ok(axes.addBreak('y', {
        p1: {
            x: 100,
            y: 260
        },
        p2: {
            x: 100,
            y: 180
        },
        v1: '1000',
        v2: '10000'
    }));
    assert.ok(Math.abs(axes.pixelToData(400, 220)[1] - Math.sqrt(1000 * 10000)) < 1e-6, 'log upper part');
    assert.ok(Math.abs(axes.pixelToData(400, 400)[1] - Math.sqrt(10)) < 1e-9, 'log lower part');
    // an X axis in three parts: 0..10 over 100..700 (main), 50..60 over
    // 760..820, 100..200 over 880..940
    assert.ok(axes.addBreak('x', {
        p1: {
            x: 760,
            y: 500
        },
        p2: {
            x: 820,
            y: 500
        },
        v1: '50',
        v2: '60'
    }));
    assert.ok(axes.addBreak('x', {
        p1: {
            x: 940,
            y: 500
        },
        p2: {
            x: 880,
            y: 500
        },
        v1: '200',
        v2: '100'
    }));
    const xAt = (px) => axes.pixelToData(px, 400)[0];
    assert.ok(Math.abs(xAt(400) - 5) < 1e-9);
    assert.ok(Math.abs(xAt(790) - 55) < 1e-9);
    assert.ok(Math.abs(xAt(910) - 150) < 1e-9);
    // boundaries halfway: 730 and 850
    assert.ok(Math.abs(xAt(729) - 10 * 629 / 600) < 1e-9, 'main part up to 730');
    assert.ok(Math.abs(xAt(731) - (50 - 29 / 6)) < 1e-9, 'second part from 730');
    assert.ok(Math.abs(xAt(851) - (100 - 29 * 100 / 60)) < 1e-9, 'third part from 850');
    assert.equal(axes.getBreakLines().length, 3);

    // save and load
    const plotData = new wpd.PlotData();
    axes.name = 'XY';
    plotData.addAxes(axes);
    const json = JSON.parse(JSON.stringify(plotData.serialize()));
    const loaded = new wpd.PlotData();
    loaded.deserialize(json);
    const ax2 = loaded.getAxesColl()[0];
    assert.deepEqual(ax2.getBreaks(), axes.getBreaks());
    for (const [px, py] of [
            [400, 220],
            [790, 400],
            [910, 120],
            [300, 450]
        ]) {
        const a = axes.pixelToData(px, py),
            b = ax2.pixelToData(px, py);
        assert.ok(Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9, `loaded: ${px}, ${py}`);
    }

    // image edits keep every part's values
    for (const op of [{
            type: 'crop',
            x: 50,
            y: 40,
            width: 900,
            height: 500
        }, {
            type: 'rotate',
            degrees: 90
        }, {
            type: 'flip',
            axis: 'h'
        }, {
            type: 'resample',
            scale: 1.5,
            method: 'bicubic'
        }]) {
        const ax = loaded.getAxesColl()[0];
        const copy = new wpd.PlotData();
        copy.deserialize(JSON.parse(JSON.stringify(loaded.serialize())));
        const axc = copy.getAxesColl()[0];
        const ds = new wpd.Dataset();
        [
            [400, 220],
            [790, 400],
            [910, 120],
            [300, 450]
        ].forEach(([x, y]) => ds.addPixel(x, y));
        const before = [0, 1, 2, 3].map((i) => axc.pixelToData(ds.getPixel(i).x, ds.getPixel(i).y));
        const g = Object.assign({
            inputWidth: 1000,
            inputHeight: 600
        }, wpd.imagePipeline.opGeometry(op, 1000, 600));
        wpd.imageTransform.apply({
            axes: [axc],
            datasets: [ds],
            measurements: []
        }, g);
        const after = [0, 1, 2, 3].map((i) => axc.pixelToData(ds.getPixel(i).x, ds.getPixel(i).y));
        let worst = 0;
        after.forEach((v, i) => {
            worst = Math.max(worst, Math.abs(v[0] - before[i][0]) / Math.max(1, Math.abs(before[i][0])),
                Math.abs(v[1] - before[i][1]) / Math.max(1, Math.abs(before[i][1])));
        });
        assert.ok(worst < 1e-9, `${op.type}: values kept (${worst})`);
        assert.ok(ax.hasBreaks());
    }
});
