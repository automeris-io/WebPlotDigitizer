QUnit.module("Error bars", {
    beforeEach: function() {
        let seed = 5;
        this.rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        // a chart drawn on a canvas (anti-aliased, as in images)
        this.draw = (W, H, fn) => {
            const c = document.createElement('canvas');
            c.width = W;
            c.height = H;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, W, H);
            fn(ctx);
            return ctx.getImageData(0, 0, W, H);
        };
        // points with error bars: {x, y, lo, hi} (lo: below/left, hi:
        // above/right), drawn with options {dir, caps, marker: 'filled' |
        // 'hollow' | 'white' | null, bars, line, width}
        this.chart = (pts, o) => {
            const opt = Object.assign({
                dir: 'y',
                caps: 8,
                marker: 'filled',
                bars: false,
                line: false,
                width: 1.5,
                color: '#1f77b4'
            }, o || {});
            return this.draw(500, 400, (x) => {
                if (opt.line) {
                    x.strokeStyle = opt.color;
                    x.lineWidth = 2;
                    x.beginPath();
                    pts.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y));
                    x.stroke();
                }
                if (opt.bars) {
                    x.fillStyle = opt.color;
                    for (const p of pts) {
                        x.fillRect(p.x - 20, p.y, 40, 380 - p.y);
                    }
                }
                x.strokeStyle = opt.bars ? '#000' : opt.color;
                x.lineWidth = opt.width;
                for (const p of pts) {
                    const a = opt.dir === 'y' ? [p.x, p.y + p.lo] : [p.x - p.lo, p.y];
                    const b = opt.dir === 'y' ? [p.x, p.y - p.hi] : [p.x + p.hi, p.y];
                    x.beginPath();
                    x.moveTo(a[0], a[1]);
                    x.lineTo(b[0], b[1]);
                    for (const e of opt.caps ? [a, b] : []) {
                        if (opt.dir === 'y') {
                            x.moveTo(e[0] - opt.caps / 2, e[1]);
                            x.lineTo(e[0] + opt.caps / 2, e[1]);
                        } else {
                            x.moveTo(e[0], e[1] - opt.caps / 2);
                            x.lineTo(e[0], e[1] + opt.caps / 2);
                        }
                    }
                    x.stroke();
                }
                for (const p of opt.bars ? [] : pts) {
                    if (opt.marker == null) {
                        continue;
                    }
                    x.beginPath();
                    x.arc(p.x, p.y, 4.5, 0, 2 * Math.PI);
                    if (opt.marker === 'filled') {
                        x.fillStyle = opt.color;
                        x.fill();
                    } else {
                        if (opt.marker === 'white') {
                            x.fillStyle = '#fff';
                            x.fill();
                        }
                        x.strokeStyle = opt.color;
                        x.lineWidth = 1.2;
                        x.stroke();
                    }
                }
            });
        };
        this.points = (n) => Array.from({
            length: n
        }, (_, i) => ({
            x: 60 + i * 75 + this.rnd() * 10 + 0.3,
            y: 130 + this.rnd() * 140 + 0.37,
            lo: 10 + this.rnd() * 40,
            hi: 10 + this.rnd() * 40
        }));
    }
});

QUnit.test("finds stems and caps to a fraction of a pixel: markers, hollow and white markers, a line, thick stems, no caps", function(assert) {
    const cases = [
        ['filled', {}, 0.5],
        ['hollow', {
            marker: 'hollow'
        }, 0.5],
        ['white-filled', {
            marker: 'white'
        }, 0.5],
        ['with a line', {
            line: true
        }, 0.5],
        ['thick', {
            width: 3
        }, 1.3],
        ['no caps', {
            caps: 0
        }, 1],
        ['horizontal', {
            dir: 'x'
        }, 0.5]
    ];
    for (const [name, opt, tol] of cases) {
        const pts = this.points(6);
        const img = this.chart(pts, opt);
        let worst = 0,
            missing = 0;
        for (const p of pts) {
            const res = wpd.errorBarFinder.find(img, p.x, p.y, {
                dir: opt.dir || 'y'
            });
            if (res == null) {
                missing++;
                continue;
            }
            const got = opt.dir === 'x' ? res.ends.map(e => e.x) : res.ends.map(e => e.y);
            const truth = opt.dir === 'x' ? [p.x - p.lo, p.x + p.hi] : [p.y - p.hi, p.y + p.lo];
            worst = Math.max(worst, ...got.map((g, i) => Math.abs(g - truth[i])));
            assert.ok(!res.ends[0].mirrored && !res.ends[1].mirrored, `${name}: both sides seen`);
            if (opt.caps !== 0) {
                assert.ok(res.ends[0].cap && res.ends[1].cap, `${name}: caps`);
            }
        }
        assert.equal(missing, 0, `${name}: all found`);
        assert.ok(worst < tol, `${name}: worst ${worst.toFixed(3)} px`);
    }
});

QUnit.test("a chart exported at high resolution: 70 px markers, 10 px stems and caps, clicks off the middle, a line crossing", function(assert) {
    // the points of a scatter plot drawn 4x, as a 600 dpi export
    const pts = [
        [300, 500, 150, 130],
        [700, 900, 120, 220],
        [1100, 700, 200, 90],
        [1500, 1200, 200, 200]
    ].map(([x, y, lo, hi]) => ({
        x: x + 0.4,
        y: y + 0.3,
        lo,
        hi
    }));
    const img = this.draw(1800, 1600, (x) => {
        x.strokeStyle = '#3cc870';
        x.lineWidth = 9;
        x.beginPath();
        x.moveTo(100, 380);
        x.lineTo(1700, 1300);
        x.stroke();
        x.strokeStyle = '#267b45';
        x.lineWidth = 10;
        for (const p of pts) {
            x.beginPath();
            x.moveTo(p.x, p.y + p.lo);
            x.lineTo(p.x, p.y - p.hi);
            for (const e of [p.y + p.lo, p.y - p.hi]) {
                x.moveTo(p.x - 25, e);
                x.lineTo(p.x + 25, e);
            }
            x.stroke();
            x.fillStyle = '#267b45';
            x.beginPath();
            x.arc(p.x, p.y, 35, 0, 2 * Math.PI);
            x.fill();
        }
    });
    let worst = 0;
    pts.forEach((p, i) => {
        // clicked up to 8 px off the marker's middle
        const res = wpd.errorBarFinder.find(img, p.x + (i % 2 ? 8 : -6), p.y + 5, {
            dir: 'y'
        });
        assert.ok(res != null, `point ${i + 1}: found`);
        if (res == null) {
            return;
        }
        assert.ok(!res.ends[0].mirrored && !res.ends[1].mirrored && res.ends[0].cap && res.ends[1].cap, `point ${i + 1}: both caps`);
        const err = Math.max(Math.abs(res.ends[0].y - (p.y - p.hi)), Math.abs(res.ends[1].y - (p.y + p.lo)));
        assert.ok(err < 1, `point ${i + 1}: ends ${res.ends[0].y.toFixed(2)}, ${res.ends[1].y.toFixed(2)} for ${(p.y - p.hi).toFixed(2)}, ${(p.y + p.lo).toFixed(2)}`);
        worst = Math.max(worst, err);
        assert.ok(Math.abs(res.ends[0].x - p.x) < 1, `point ${i + 1}: on the stem`);
    });
    assert.ok(worst < 1, `worst ${worst.toFixed(3)} px`);
});

QUnit.test("bars: the stem over the bar is followed inside it; a hidden side mirrors the other", function(assert) {
    const pts = this.points(6);
    const img = this.chart(pts, {
        bars: true
    });
    for (const p of pts) {
        const res = wpd.errorBarFinder.find(img, p.x, p.y);
        assert.ok(res != null, "found");
        const truth = [p.y - p.hi, p.y + p.lo];
        res.ends.forEach((e, i) => assert.ok(Math.abs(e.y - truth[i]) < 0.8, `end ${i}: ${e.y.toFixed(2)} vs ${truth[i].toFixed(2)}`));
    }
    // a black bar hides the stem inside it: mirrored
    const p = {
        x: 100.3,
        y: 150.4,
        lo: 20,
        hi: 30
    };
    const black = this.chart([p], {
        bars: true,
        color: '#000'
    });
    const res = wpd.errorBarFinder.find(black, p.x, p.y);
    assert.ok(Math.abs(res.ends[0].y - 120.4) < 0.5, "the side over paper");
    assert.ok(res.ends[1].mirrored && Math.abs(res.ends[1].y - 180.4) < 0.5, "the hidden side mirrors it");
    // nothing at a point with no error bar
    assert.equal(wpd.errorBarFinder.find(this.chart([p], {
        caps: 0,
        width: 0.001
    }), p.x, p.y), null, "no error bar");
});

QUnit.test("error bars on points: values, table columns, save and load, image edits", function(assert) {
    const cal = new wpd.Calibration(2);
    cal.addPoint(0, 400, "0", "0");
    cal.addPoint(400, 400, "10", "0");
    cal.addPoint(0, 400, "0", "0");
    cal.addPoint(0, 0, "0", "100");
    const axes = new wpd.XYAxes();
    axes.calibrate(cal, false, false);
    axes.name = "XY";
    const ds = new wpd.Dataset();
    ds.addPixel(200, 200); // (5, 50)
    ds.addPixel(300, 100); // (7.5, 75)
    ds.setErrorBar(0, 'y', [{
        x: 200,
        y: 180,
        manual: true
    }, {
        x: 200,
        y: 230,
        mirrored: true
    }]);
    assert.deepEqual(ds.errorBarDirections(), ['y']);
    const plotData = new wpd.PlotData();
    plotData.addAxes(axes);
    plotData.addDataset(ds);
    plotData.setAxesForDataset(ds, axes);
    const table = (pd) => {
        wpd.plotDataProvider.setDataSource(pd.getDatasets()[0]);
        const appData = wpd.appData.getPlotData;
        wpd.appData.getPlotData = () => pd;
        try {
            return wpd.plotDataProvider.getData();
        } finally {
            wpd.appData.getPlotData = appData;
        }
    };
    const t = table(plotData);
    assert.deepEqual(t.fields, ['X', 'Y', 'Y Lo', 'Y Hi']);
    assert.ok(Math.abs(t.rawData[0][2] - 42.5) < 1e-9 && Math.abs(t.rawData[0][3] - 55) < 1e-9, `lo/hi ${t.rawData[0]}`);
    assert.deepEqual(t.rawData[1].slice(2), [null, null], "a point with none");

    const loaded = new wpd.PlotData();
    loaded.deserialize(JSON.parse(JSON.stringify(plotData.serialize())));
    assert.deepEqual(table(loaded).rawData, t.rawData, "saved and loaded");
    assert.ok(loaded.getDatasets()[0].getErrorBar(0, 'y')[1].mirrored, "mirrored flag kept");
    assert.ok(loaded.getDatasets()[0].getErrorBar(0, 'y')[0].manual, "manual flag kept");

    // a quarter turn: vertical error bars become horizontal
    const W = 400,
        H = 400;
    wpd.imageTransform.apply({
        axes: [axes],
        datasets: [ds]
    }, {
        forward: (x, y) => ({
            x: H - y,
            y: x
        }),
        inverse: (x, y) => ({
            x: y,
            y: H - x
        }),
        width: H,
        height: W,
        inputWidth: W,
        inputHeight: H
    });
    assert.deepEqual(ds.errorBarDirections(), ['x'], "now horizontal");
    const ends = ds.getErrorBar(0, 'x');
    assert.ok(ends[0].x < ends[1].x, "ends in order");
    const t2 = table(plotData);
    assert.deepEqual(t2.fields, ['X', 'Y', 'Y Lo', 'Y Hi'], "still y error bars in data");
    assert.ok(Math.abs(t2.rawData[0][2] - 42.5) < 1e-6 && Math.abs(t2.rawData[0][3] - 55) < 1e-6, `same values after the edit: ${t2.rawData[0]}`);

    ds.setErrorBar(0, 'x', null);
    assert.deepEqual(ds.errorBarDirections(), [], "removed");
    assert.notOk('errorBars' in ds.getPixel(0), "nothing left on the point");
});

QUnit.test("bar axes: Value Lo / Value Hi", function(assert) {
    const cal = new wpd.Calibration(2);
    cal.addPoint(0, 400, "0", "0");
    cal.addPoint(0, 0, "0", "100");
    const axes = new wpd.BarAxes();
    axes.calibrate(cal, false, false);
    const ds = new wpd.Dataset();
    ds.setMetadataKeys(['label']);
    ds.addPixel(50, 200, {
        label: 'A'
    });
    ds.setErrorBar(0, 'y', [{
        x: 50,
        y: 160
    }, {
        x: 50,
        y: 240
    }]);
    const plotData = new wpd.PlotData();
    plotData.addAxes(axes);
    plotData.addDataset(ds);
    plotData.setAxesForDataset(ds, axes);
    wpd.plotDataProvider.setDataSource(ds);
    const appData = wpd.appData.getPlotData;
    wpd.appData.getPlotData = () => plotData;
    let t;
    try {
        t = wpd.plotDataProvider.getData();
    } finally {
        wpd.appData.getPlotData = appData;
    }
    assert.deepEqual(t.fields, ['Label', 'Value', 'Value Lo', 'Value Hi']);
    assert.ok(Math.abs(t.rawData[0][2] - 40) < 1e-9 && Math.abs(t.rawData[0][3] - 60) < 1e-9, `${t.rawData[0]}`);
});
