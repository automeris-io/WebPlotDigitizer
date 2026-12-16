QUnit.module("Box plots", {
    beforeEach: function() {
        let seed = 13;
        this.rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        // boxes {c (across), half, med, q1, q3, lo, hi, outl: [values]} in
        // pixels, drawn in a style: 'mpl' (outlined, colored median, capped
        // whiskers, hollow outliers), 'seaborn' (filled, gray outline, no
        // caps), 'fill' (fill only, white median), horizontal: values along x
        this.boxes = (n, horiz) => Array.from({
            length: n
        }, (_, i) => {
            const span = horiz ? 380 : 540;
            const c = (horiz ? 40 : 60) + span * (i + 0.5) / n + 0.3;
            const med = (horiz ? 140 : 140) + this.rnd() * 200;
            const q1 = med + 8 + this.rnd() * 25,
                q3 = med - 8 - this.rnd() * 25;
            const lo = q1 + 12 + this.rnd() * 30,
                hi = q3 - 12 - this.rnd() * 30;
            return {
                c: c,
                half: 20 + this.rnd() * 4,
                med: med,
                q1: q1,
                q3: q3,
                lo: lo,
                hi: hi,
                outl: i % 2 ? [hi - 15] : [lo + 15]
            };
        });
        this.draw = (boxes, style, horiz) => {
            const c = document.createElement('canvas');
            c.width = 640;
            c.height = 480;
            const x = c.getContext('2d');
            x.fillStyle = '#fff';
            x.fillRect(0, 0, 640, 480);
            x.strokeStyle = '#000';
            x.lineWidth = 1;
            x.strokeRect(60.5, 40.5, 540, 380);
            const P = (a, v) => horiz ? [v, a] : [a, v];
            const line = (a1, v1, a2, v2) => {
                const p = P(a1, v1),
                    q = P(a2, v2);
                x.beginPath();
                x.moveTo(p[0], p[1]);
                x.lineTo(q[0], q[1]);
                x.stroke();
            };
            const pal = ['#4c72b0', '#dd8452', '#55a868', '#c44e52'];
            boxes.forEach((b, i) => {
                const outline = style === 'mpl' ? '#1f77b4' : style === 'seaborn' ? '#3d3d3d' : null;
                x.strokeStyle = style === 'mpl' ? '#000' : '#333';
                x.lineWidth = 1.5;
                line(b.c, b.q3, b.c, b.hi);
                line(b.c, b.q1, b.c, b.lo);
                if (style === 'mpl') {
                    line(b.c - b.half / 2, b.hi, b.c + b.half / 2, b.hi);
                    line(b.c - b.half / 2, b.lo, b.c + b.half / 2, b.lo);
                }
                const r = P(b.c - b.half, b.q3),
                    r2 = P(b.c + b.half, b.q1);
                const rect = [Math.min(r[0], r2[0]), Math.min(r[1], r2[1]), Math.abs(r2[0] - r[0]), Math.abs(r2[1] - r[1])];
                if (style !== 'mpl') {
                    x.fillStyle = pal[i % 4];
                    x.fillRect(...rect);
                }
                if (outline) {
                    x.strokeStyle = outline;
                    x.strokeRect(...rect);
                }
                x.strokeStyle = style === 'mpl' ? '#ff7f0e' : style === 'fill' ? '#fff' : '#3d3d3d';
                line(b.c - b.half, b.med, b.c + b.half, b.med);
                for (const o of b.outl) {
                    const p = P(b.c, o);
                    x.beginPath();
                    x.arc(p[0], p[1], 3.5, 0, 2 * Math.PI);
                    x.strokeStyle = '#000';
                    x.lineWidth = 1;
                    x.stroke();
                }
            });
            return x.getImageData(0, 0, 640, 480);
        };
    }
});

QUnit.test("Find All: quartiles, median, whiskers and outliers in each style", function(assert) {
    for (const [style, horiz] of [
            ['mpl', false],
            ['seaborn', false],
            ['fill', false],
            ['mpl', true]
        ]) {
        const name = style + (horiz ? ' horizontal' : '');
        const truth = this.boxes(4, horiz);
        const img = this.draw(truth, style, horiz);
        const found = wpd.boxFinder.findAll(img, {
            dir: horiz ? 'x' : 'y',
            area: {
                x0: 61,
                y0: 41,
                x1: 599,
                y1: 419
            }
        });
        assert.equal(found.length, 4, `${name}: 4 boxes`);
        const A = (p) => horiz ? p.x : p.y;
        let worst = 0,
            outliers = 0;
        found.forEach((f, i) => {
            const b = truth[i];
            const got = [A(f.edges[0]), A(f.edges[1]), A(f.median), A(f.whiskers[0]), A(f.whiskers[1])];
            const want = [b.q3, b.q1, b.med, b.hi, b.lo];
            worst = Math.max(worst, ...got.map((g, k) => Math.abs(g - want[k])));
            assert.ok(Math.abs(f.half - b.half) < 1.5, `${name} ${i}: half width ${f.half.toFixed(2)}`);
            outliers += f.outliers.filter(o => Math.abs(A(o) - b.outl[0]) < 1).length;
        });
        assert.ok(worst < 1, `${name}: worst ${worst.toFixed(3)} px`);
        assert.equal(outliers, 4, `${name}: outliers`);
    }
});

QUnit.test("a click inside a box finds it; outside none", function(assert) {
    const truth = this.boxes(3, false);
    const img = this.draw(truth, 'mpl', false);
    const b = truth[1];
    const box = wpd.boxFinder.boxAt(img, b.c + 3, (b.med + b.q1) / 2);
    assert.ok(box != null && Math.abs(box.median.y - b.med) < 0.6, "the middle box");
    const onMedian = wpd.boxFinder.boxAt(img, b.c, b.med);
    assert.ok(onMedian != null && Math.abs(onMedian.edges[1].y - b.q1) < 0.6, "a click on the median line");
    assert.equal(wpd.boxFinder.boxAt(img, 20, 20), null, "outside the plot");
});

QUnit.test("boxes on points: table columns, save and load, a quarter turn", function(assert) {
    const cal = new wpd.Calibration(2);
    cal.addPoint(0, 400, "0", "0");
    cal.addPoint(400, 400, "10", "0");
    cal.addPoint(0, 400, "0", "0");
    cal.addPoint(0, 0, "0", "100");
    const axes = new wpd.XYAxes();
    axes.calibrate(cal, false, false);
    const ds = new wpd.Dataset();
    ds.addPixel(200, 200); // median 50
    ds.setBox(0, {
        dir: 'y',
        edges: [{
            x: 200,
            y: 160
        }, {
            x: 200,
            y: 240
        }], // Q3 60, Q1 40
        whiskers: [{
            x: 200,
            y: 100
        }, null], // 75; none below: Q1
        half: 20
    });
    ds.addPixel(300, 100);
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
    const close = (a, b) => a.every((v, i) => b[i] == null ? v == null : Math.abs(v - b[i]) < 1e-6);
    let t = table(plotData);
    assert.deepEqual(t.fields, ['X', 'Y', 'Whisker Lo', 'Q1', 'Q3', 'Whisker Hi']);
    assert.ok(close(t.rawData[0], [5, 50, 40, 40, 60, 75]), `${t.rawData[0]}`);
    assert.ok(close(t.rawData[1].slice(2), [null, null, null, null]), "a point with no box");

    const loaded = new wpd.PlotData();
    loaded.deserialize(JSON.parse(JSON.stringify(plotData.serialize())));
    assert.deepEqual(table(loaded).rawData, t.rawData, "saved and loaded");

    wpd.imageTransform.apply({
        axes: [axes],
        datasets: [ds]
    }, {
        forward: (x, y) => ({
            x: 400 - y,
            y: x
        }),
        inverse: (x, y) => ({
            x: y,
            y: 400 - x
        }),
        width: 400,
        height: 400,
        inputWidth: 400,
        inputHeight: 400
    });
    assert.equal(ds.getBox(0).dir, 'x', "now horizontal in the image");
    assert.ok(Math.abs(ds.getBox(0).half - 20) < 1e-6, "same width");
    t = table(plotData);
    assert.ok(close(t.rawData[0], [5, 50, 40, 40, 60, 75]), `same values after the turn: ${t.rawData[0]}`);
});
