QUnit.module("Pie charts", {
    beforeEach: function() {
        let seed = 11;
        this.rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        // a pie drawn on a canvas: fractions from angle t0 (radians, image y
        // down), with options {cx, cy, R, ratio, tilt, hole, separators,
        // labels}; returns {imageData, truth: boundary angles}
        this.pie = (fracs, o) => {
            const opt = Object.assign({
                W: 400,
                H: 320,
                cx: 200.3,
                cy: 160.6,
                R: 110,
                ratio: 1,
                tilt: 0,
                t0: -Math.PI / 2,
                hole: 0,
                separators: false,
                labels: false
            }, o || {});
            const colors = ['#4c72b0', '#dd8452', '#55a868', '#c44e52', '#8172b3', '#937860', '#da8bc3', '#ccb974'];
            const c = document.createElement('canvas');
            c.width = opt.W;
            c.height = opt.H;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, opt.W, opt.H);
            ctx.save();
            ctx.translate(opt.cx, opt.cy);
            ctx.rotate(opt.tilt);
            ctx.scale(1, opt.ratio);
            let t = opt.t0;
            const truth = [];
            fracs.forEach((f, i) => {
                const t1 = t + f * 2 * Math.PI;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.arc(0, 0, opt.R, t, t1);
                ctx.closePath();
                ctx.fillStyle = colors[i % colors.length];
                ctx.fill();
                if (opt.separators) {
                    ctx.strokeStyle = '#fff';
                    ctx.lineWidth = 2;
                    ctx.stroke();
                }
                truth.push(t + opt.tilt);
                t = t1;
            });
            if (opt.hole > 0) {
                ctx.beginPath();
                ctx.arc(0, 0, opt.R * opt.hole, 0, 2 * Math.PI);
                ctx.fillStyle = '#fff';
                ctx.fill();
            }
            ctx.restore();
            if (opt.labels) {
                ctx.font = 'bold 13px sans-serif';
                let tt = opt.t0;
                fracs.forEach((f) => {
                    const m = tt + f * Math.PI;
                    ctx.fillStyle = '#fff';
                    ctx.fillText((f * 100).toFixed(0) + '%', opt.cx + 0.6 * opt.R * Math.cos(m) - 12, opt.cy + 0.6 * opt.R * Math.sin(m) + 4);
                    ctx.fillStyle = '#222';
                    ctx.fillText('Item', opt.cx + 1.2 * opt.R * Math.cos(m) - 12, opt.cy + 1.2 * opt.R * Math.sin(m) + 4);
                    tt += f * 2 * Math.PI;
                });
            }
            return {
                imageData: ctx.getImageData(0, 0, opt.W, opt.H),
                truth: truth
            };
        };
        // worst angular distance (degrees) from found boundaries to the truth
        this.worst = (found, truth) => {
            let w = 0;
            for (const b of found) {
                let m = Infinity;
                for (const t of truth) {
                    const d = Math.abs(((b - t) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
                    m = Math.min(m, d);
                }
                w = Math.max(w, m);
            }
            return w * 180 / Math.PI;
        };
    }
});

QUnit.test("finds the pie: center and radius to a fraction of a pixel", function(assert) {
    const p = this.pie([0.4, 0.35, 0.25]);
    const e = wpd.pieFinder.findDisc(p.imageData);
    assert.ok(e != null, "found");
    assert.ok(Math.hypot(e.cx - 200.3, e.cy - 160.6) < 0.1, `center (${e.cx.toFixed(2)}, ${e.cy.toFixed(2)})`);
    assert.ok(Math.abs(e.a - 110) < 1 && Math.abs(e.b - 110) < 1, `radius ${e.a.toFixed(2)}`);
    assert.equal(e.inner, 0, "a pie, not a donut");
    assert.equal(wpd.pieFinder.findDisc(this.pie([]).imageData), null, "blank image: no pie");
});

QUnit.test("wedge boundaries to a fraction of a degree: plain, separators, donut, labels, tilted", function(assert) {
    const cases = [
        ['plain', {}],
        ['separators', {
            separators: true
        }],
        ['donut', {
            hole: 0.55
        }],
        ['labels', {
            labels: true,
            separators: true
        }],
        ['tilted', {
            ratio: 0.6,
            tilt: 0.3
        }]
    ];
    for (const [name, opt] of cases) {
        for (let k = 0; k < 4; k++) {
            const n = 2 + Math.floor(this.rnd() * 6);
            let fr = Array.from({
                length: n
            }, () => 0.15 + this.rnd());
            const sum = fr.reduce((a, b) => a + b);
            fr = fr.map((v) => v / sum);
            const p = this.pie(fr, Object.assign({
                t0: this.rnd() * 2 * Math.PI
            }, opt));
            const e = wpd.pieFinder.findDisc(p.imageData);
            const w = wpd.pieFinder.wedges(p.imageData, e);
            assert.equal(w.boundaries.length, n, `${name} ${k}: ${n} wedges`);
            const worst = this.worst(w.boundaries, p.truth);
            assert.ok(worst < 0.5, `${name} ${k}: worst ${worst.toFixed(3)}°`);
            if (name === 'donut') {
                assert.ok(Math.abs(e.inner - 0.55) < 0.03, `hole ${e.inner}`);
            }
            if (name === 'tilted') {
                assert.ok(Math.abs(e.b / e.a - 0.6) < 0.02, `ratio ${(e.b / e.a).toFixed(3)}`);
            }
        }
    }
});

QUnit.test("one color: a single wedge of 100%", function(assert) {
    const p = this.pie([1]);
    const e = wpd.pieFinder.findDisc(p.imageData);
    const w = wpd.pieFinder.wedges(p.imageData, e);
    assert.equal(w.wedges.length, 1);
    assert.ok(Math.abs(w.wedges[0].sweep - 2 * Math.PI) < 1e-9);
});

QUnit.test("pie axes: angles from the start in either direction, wedges add up to 100%", function(assert) {
    const cal = new wpd.Calibration(2);
    cal.addPoint(100, 100, 0, 0); // center
    cal.addPoint(100, 50, 0, 0); // start at 12 o'clock
    const axes = new wpd.PieAxes();
    assert.ok(axes.calibrate(cal, true));
    const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
    close(axes.angleAt(150, 100), 90, "3 o'clock is 90° clockwise");
    close(axes.angleAt(100, 150), 180, "6 o'clock");
    close(axes.pixelToData(50, 100)[1], 75, "9 o'clock is 75%");
    const p = axes.dataToPixel(90, 1);
    assert.ok(Math.hypot(p.x - 150, p.y - 100) < 1e-9, "dataToPixel inverts");

    const ds = new wpd.Dataset();
    ds.addPixel(150, 100); // 90°
    ds.addPixel(100, 60); // 0°
    ds.addPixel(100, 130); // 180°
    const w = axes.wedgesOf(ds);
    close(w[1].sweep, 90, "from the start to 3 o'clock");
    close(w[0].sweep, 90, "3 to 6 o'clock");
    close(w[2].sweep, 180, "6 o'clock round to the start");
    close(w.reduce((s, x) => s + x.percent, 0), 100, "adds up to 100%");

    const acw = new wpd.PieAxes();
    acw.calibrate(cal, false);
    close(acw.angleAt(50, 100), 90, "anticlockwise: 9 o'clock is 90°");
    const w2 = acw.wedgesOf(ds);
    close(w2[0].sweep, 90, "anticlockwise: 3 o'clock round to the start");
});

QUnit.test("pie axes: a tilted pie measures angles on the circle it is a view of", function(assert) {
    const cal = new wpd.Calibration(2);
    cal.addPoint(200, 150, 0, 0);
    cal.addPoint(200, 150 - 40, 0, 0); // 12 o'clock on an ellipse 100 x 40
    const axes = new wpd.PieAxes();
    axes.calibrate(cal, true, {
        ratio: 0.4,
        tilt: 0
    });
    // 45° on the circle is (cos, sin) scaled by (100, 40)
    const t = -Math.PI / 2 + Math.PI / 4;
    const x = 200 + 100 * Math.cos(t),
        y = 150 + 40 * Math.sin(t);
    assert.ok(Math.abs(axes.angleAt(x, y) - 45) < 1e-6, `${axes.angleAt(x, y)}`);
});

QUnit.test("pie axes and Pie Wedges: run, table, save and load", function(assert) {
    const fr = [0.35, 0.25, 0.225, 0.125, 0.05];
    const p = this.pie(fr, {
        separators: true
    });
    const e = wpd.pieFinder.findDisc(p.imageData);
    const cal = new wpd.Calibration(2);
    cal.addPoint(e.cx, e.cy, 0, 0);
    cal.addPoint(e.cx, e.cy - e.a, 0, 0);
    cal.labels = ['Center', 'Start'];
    cal.maxPointCount = 2;
    const axes = new wpd.PieAxes();
    axes.calibrate(cal, true, {
        ratio: 1,
        tilt: 0,
        inner: 0
    });
    axes.name = "Pie";
    axes.setMetadata({
        categories: ['A', 'B', 'C']
    });
    const ds = new wpd.Dataset();
    const algo = new wpd.PieWedgesAlgo();
    algo.run({}, ds, axes, p.imageData);
    assert.equal(ds.getCount(), 5, "five wedges");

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
    assert.deepEqual(t.fields, ['Label', 'Percent', 'Start', 'Sweep', 'Color']);
    assert.deepEqual(t.rawData.map((r) => r[0]), ['A', 'B', 'C', 'Wedge3', 'Wedge4'], "names in order from the start");
    t.rawData.forEach((r, i) => assert.ok(Math.abs(r[1] - fr[i] * 100) < 0.1, `wedge ${i}: ${r[1].toFixed(3)}%`));
    assert.equal(t.rawData[0][4], '#4c72b0', "the wedge's color");

    const loaded = new wpd.PlotData();
    loaded.deserialize(JSON.parse(JSON.stringify(plotData.serialize())));
    const ax2 = loaded.getAxesColl()[0];
    assert.ok(ax2 instanceof wpd.PieAxes && ax2.isClockwise(), "pie axes loaded");
    assert.deepEqual(table(loaded).rawData, t.rawData, "same table after save and load");
});

QUnit.test("pie axes through image edits: rotate and flip keep the wedges", function(assert) {
    const cal = new wpd.Calibration(2);
    cal.addPoint(200, 150, 0, 0);
    cal.addPoint(200 + 40 * Math.sin(0.3), 150 - 40 * Math.cos(0.3), 0, 0);
    const axes = new wpd.PieAxes();
    axes.calibrate(cal, true, {
        ratio: 0.4,
        tilt: 0.3,
        inner: 0
    });
    const ds = new wpd.Dataset();
    for (const deg of [0, 70, 200]) {
        const p = axes.dataToPixel(deg, 0.9);
        ds.addPixel(p.x, p.y);
    }
    const percents = () => axes.wedgesOf(ds).map((w) => w.percent);
    const before = percents();
    const W = 400,
        H = 300;
    const rotate = {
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
    };
    const flip = {
        forward: (x, y) => ({
            x: W - x,
            y: y
        }),
        inverse: (x, y) => ({
            x: W - x,
            y: y
        }),
        width: W,
        height: H,
        inputWidth: W,
        inputHeight: H
    };
    const objects = {
        axes: [axes],
        datasets: [ds]
    };
    const same = (a, b, msg) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-6), `${msg}: ${a} vs ${b}`);
    wpd.imageTransform.apply(objects, rotate);
    same(percents(), before, "rotated 90°");
    assert.ok(Math.abs(axes.getShape().tilt - (0.3 + Math.PI / 2)) < 1e-6 ||
        Math.abs(axes.getShape().tilt - (0.3 - Math.PI / 2)) < 1e-6, "the tilt turns with the image");
    wpd.imageTransform.apply(objects, flip);
    same(percents(), before, "flipped");
    assert.notOk(axes.isClockwise(), "a mirror image runs the other way");
});
