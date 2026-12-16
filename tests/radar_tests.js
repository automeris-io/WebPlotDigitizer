QUnit.module("Radar charts", {
    beforeEach: function() {
        // a radar chart drawn on a canvas (anti-aliased): n spokes from the
        // center (250, 220), radius 160, the first at angle a0 (radians,
        // image y down) clockwise, grid rings, and series
        // [{values (0..1 per spoke), color, fill, width, markers}]
        this.chart = (opts) => {
            const n = opts.n,
                a0 = opts.a0 == null ? -Math.PI / 2 : opts.a0;
            const cx = 250,
                cy = 220,
                R = 160;
            const c = document.createElement('canvas');
            c.width = 500;
            c.height = 440;
            const x = c.getContext('2d');
            x.fillStyle = '#fff';
            x.fillRect(0, 0, 500, 440);
            const pt = (k, f) => [cx + f * R * Math.cos(a0 + k * 2 * Math.PI / n), cy + f * R * Math.sin(a0 + k * 2 * Math.PI / n)];
            x.strokeStyle = '#cccccc';
            x.lineWidth = 1;
            for (const f of [0.2, 0.4, 0.6, 0.8, 1]) {
                x.beginPath();
                for (let k = 0; k <= n; k++) {
                    const [px, py] = pt(k % n, f);
                    k ? x.lineTo(px, py) : x.moveTo(px, py);
                }
                x.stroke();
            }
            x.strokeStyle = opts.spokeColor || '#999999';
            for (let k = 0; k < n; k++) {
                x.beginPath();
                x.moveTo(cx, cy);
                x.lineTo(...pt(k, 1));
                x.stroke();
            }
            x.font = '14px sans-serif';
            x.fillStyle = '#000';
            for (let k = 0; k < n; k++) {
                const [px, py] = pt(k, 1.12);
                x.fillText('Axis ' + k, px - 20, py + 5);
            }
            for (const s of opts.series || []) {
                x.beginPath();
                s.values.forEach((v, k) => {
                    const [px, py] = pt(k, v);
                    k ? x.lineTo(px, py) : x.moveTo(px, py);
                });
                x.closePath();
                if (s.fill) {
                    x.globalAlpha = 0.25;
                    x.fillStyle = s.color;
                    x.fill();
                    x.globalAlpha = 1;
                }
                x.strokeStyle = s.color;
                x.lineWidth = s.width || 2;
                x.stroke();
                if (s.markers) {
                    x.fillStyle = s.color;
                    s.values.forEach((v, k) => {
                        x.beginPath();
                        x.arc(...pt(k, v), 4, 0, 2 * Math.PI);
                        x.fill();
                    });
                }
            }
            return {
                imageData: x.getImageData(0, 0, 500, 440),
                pt: pt,
                cx: cx,
                cy: cy,
                R: R
            };
        };
        this.axes = (img, n, opts) => {
            const cal = new wpd.Calibration(2);
            cal.addPoint(img.cx, img.cy, 0, 0);
            const [tx, ty] = img.pt(0, 1);
            cal.addPoint(tx, ty, 0, 0);
            const axes = new wpd.RadarAxes();
            assert.ok(axes.calibrate(cal, Object.assign({
                spokes: n,
                min: 0,
                max: 100
            }, opts || {})));
            return axes;
        };
        const assert = QUnit.assert;
    }
});

QUnit.test("Radar axes: values along spokes, own ranges, names", function(assert) {
    const img = this.chart({
        n: 6
    });
    const axes = this.axes(img, 6);
    // halfway out on spoke 3 (index 2)
    const [px, py] = img.pt(2, 0.5);
    let d = axes.pixelToData(px, py);
    assert.equal(d[0], 3);
    assert.ok(Math.abs(d[1] - 50) < 1e-9, `value ${d[1]}`);
    // a point off the spoke reads its projection on the nearest spoke
    const [qx, qy] = img.pt(2, 0.5);
    const a = axes.spokeAngle(2) + Math.PI / 2;
    d = axes.pixelToData(qx + 5 * Math.cos(a), qy + 5 * Math.sin(a));
    assert.equal(d[0], 3);
    assert.ok(Math.abs(d[1] - 50) < 1e-9);
    const back = axes.dataToPixel(3, 50);
    assert.ok(Math.hypot(back.x - px, back.y - py) < 1e-9);
    // own ranges for spoke 2 and names
    axes.calibrate(axes.calibration, {
        ranges: wpd.RadarAxes.parseRanges(', 10:20, , -5:5')
    });
    assert.deepEqual(axes.getOptions().ranges, [null, [10, 20], null, [-5, 5]]);
    assert.equal(wpd.RadarAxes.formatRanges(axes.getOptions().ranges), ', 10:20, , -5:5');
    assert.ok(Math.abs(axes.pixelToData(...img.pt(1, 0.5))[1] - 15) < 1e-9);
    assert.ok(Math.abs(axes.pixelToData(...img.pt(3, 0.25))[1] + 2.5) < 1e-9);
    assert.ok(Math.abs(axes.pixelToData(...img.pt(4, 0.25))[1] - 25) < 1e-9);
    axes.setMetadata({
        categories: ['Speed', 'Power']
    });
    assert.equal(axes.spokeName(1), 'Power');
    assert.equal(axes.spokeName(4), 'Spoke 5');
    // anticlockwise: spoke 2 is the other neighbor of spoke 1
    axes.calibrate(axes.calibration, {
        clockwise: false,
        ranges: null
    });
    assert.equal(axes.pixelToData(...img.pt(5, 0.5))[0], 2);
    // bad input
    assert.notOk(new wpd.RadarAxes().calibrate(axes.calibration, {
        spokes: 2
    }));
    assert.notOk(new wpd.RadarAxes().calibrate(axes.calibration, {
        min: 5,
        max: 5
    }));
});

QUnit.test("Detect spokes: count and the first spoke's angle", function(assert) {
    const cases = [{
        n: 5
    }, {
        n: 6,
        a0: -Math.PI / 2 + 0.3
    }, {
        n: 8,
        a0: 0.1
    }, {
        n: 12,
        a0: -1.2
    }, {
        n: 3
    }, {
        n: 7,
        spokeColor: '#dddddd'
    }];
    for (const c of cases) {
        const img = this.chart(Object.assign({
            series: [{
                values: Array.from({
                    length: c.n
                }, (v, k) => 0.3 + 0.6 * ((k * 37) % 10) / 10),
                color: '#1f77b4',
                fill: true
            }]
        }, c));
        // the center clicked 2 px off, the end 2° off the spoke and 3 px
        // beyond the outer ring
        const a0 = c.a0 == null ? -Math.PI / 2 : c.a0;
        const cx = img.cx + 1.5,
            cy = img.cy - 1.5;
        const t = [cx + (img.R + 3) * Math.cos(a0 + 0.035), cy + (img.R + 3) * Math.sin(a0 + 0.035)];
        const res = wpd.radarFinder.spokes(img.imageData, cx, cy, t[0], t[1]);
        assert.ok(res != null, `${c.n} spokes: found`);
        if (res == null) {
            continue;
        }
        assert.equal(res.count, c.n, `${c.n} spokes`);
        const err = Math.abs(Math.atan2(Math.sin(res.start - a0), Math.cos(res.start - a0))) * 180 / Math.PI;
        assert.ok(err < 0.2, `${c.n} spokes: start within ${err.toFixed(3)}°`);
        // where the spokes meet, and the outer ring
        const cerr = Math.hypot(res.center.x - img.cx, res.center.y - img.cy);
        // (three lines constrain the center least)
        assert.ok(cerr < (c.n === 3 ? 0.6 : 0.3), `${c.n} spokes: center within ${cerr.toFixed(3)} px`);
        assert.ok(Math.abs(res.radius - img.R) < 0.5, `${c.n} spokes: radius ${res.radius.toFixed(2)}`);
    }
    // no spokes: a blank image
    const blank = new ImageData(200, 200);
    blank.data.fill(255);
    assert.equal(wpd.radarFinder.spokes(blank, 100, 100, 100, 20), null);
});

QUnit.test("Radar Vertices: a point per spoke for lines, fills and markers", function(assert) {
    const values = {
        a: [0.8, 0.55, 0.9, 0.35, 0.7, 0.6],
        b: [0.4, 0.75, 0.3, 0.65, 0.2, 0.85],
        c: [0.6, 0.6, 0.15, 0.95, 0.5, 0.3]
    };
    const img = this.chart({
        n: 6,
        series: [{
            values: values.a,
            color: '#d62728',
            width: 2
        }, {
            values: values.b,
            color: '#1f77b4',
            fill: true,
            width: 2.5
        }, {
            values: values.c,
            color: '#2ca02c',
            markers: true,
            width: 1.5
        }]
    });
    const axes = this.axes(img, 6);
    const run = (color, ds) => {
        const ad = new wpd.AutoDetectionData();
        ad.fgColor = color;
        ad.colorDistance = 70;
        ad.imageWidth = 500;
        ad.imageHeight = 440;
        ad.generateBinaryData(img.imageData);
        const algo = new wpd.RadarAlgo();
        ad.algorithm = algo;
        algo.run(ad, ds, axes, img.imageData);
        return algo;
    };
    for (const [key, color] of [
            ['a', [214, 39, 40]],
            ['b', [31, 119, 180]],
            ['c', [44, 160, 44]]
        ]) {
        const ds = new wpd.Dataset();
        const algo = run(color, ds);
        assert.equal(ds.getCount(), 6, `${key}: a point per spoke`);
        assert.deepEqual(algo.lastResult.missing, []);
        let worst = 0;
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            const [spoke, value] = axes.pixelToData(p.x, p.y);
            assert.equal(spoke, i + 1);
            worst = Math.max(worst, Math.abs(value - 100 * values[key][i]));
        }
        // within half a pixel (100 = 160 px)
        const got = [];
        for (let i = 0; i < ds.getCount(); i++) {
            got.push(axes.pixelToData(ds.getPixel(i).x, ds.getPixel(i).y)[1].toFixed(2));
        }
        assert.ok(worst < 0.35, `${key}: values within ${worst.toFixed(3)} ${got}`);
    }
    // a color that is not there: every spoke missing
    const ds = new wpd.Dataset();
    const algo = run([255, 0, 255], ds);
    assert.equal(ds.getCount(), 0);
    assert.equal(algo.lastResult.missing.length, 6);
    // the table: label, value, spoke; save and load keep the axes
    run([214, 39, 40], ds);
    axes.setMetadata({
        categories: ['A', 'B', 'C', 'D', 'E', 'F']
    });
    const plotData = new wpd.PlotData();
    axes.name = 'Radar';
    ds.name = 'Red';
    plotData.addAxes(axes);
    plotData.addDataset(ds);
    plotData.setAxesForDataset(ds, axes);
    wpd.plotDataProvider.setDataSource(ds);
    const stub = sinon.stub(wpd.appData, 'getPlotData').returns(plotData);
    const data = wpd.plotDataProvider.getData();
    stub.restore();
    assert.deepEqual(data.fields, ['Label', 'Value', 'Spoke']);
    assert.equal(data.rawData[2][0], 'C');
    assert.equal(data.rawData[2][2], 3);
    assert.ok(Math.abs(data.rawData[2][1] - 90) < 0.35);
    const json = JSON.parse(JSON.stringify(plotData.serialize()));
    const loaded = new wpd.PlotData();
    loaded.deserialize(json);
    const ax2 = loaded.getAxesColl()[0];
    assert.ok(ax2 instanceof wpd.RadarAxes);
    assert.deepEqual(ax2.getOptions(), axes.getOptions());
    assert.deepEqual(ax2.getMetadata().categories, ['A', 'B', 'C', 'D', 'E', 'F']);
    const p = loaded.getDatasets()[0].getPixel(2);
    assert.ok(Math.abs(ax2.pixelToData(p.x, p.y)[1] - data.rawData[2][1]) < 1e-9);
});

QUnit.test("Radar values survive crop, rotation and flips", function(assert) {
    const img = this.chart({
        n: 7
    });
    for (const op of [{
            type: 'crop',
            x: 30,
            y: 20,
            width: 440,
            height: 400
        }, {
            type: 'rotate',
            degrees: 90
        }, {
            type: 'rotate',
            degrees: -4
        }, {
            type: 'flip',
            axis: 'h'
        }, {
            type: 'flip',
            axis: 'v'
        }]) {
        const axes = this.axes(img, 7, {
            ranges: [null, [0, 10]]
        });
        const ds = new wpd.Dataset();
        [
            [0, 0.8],
            [1, 0.35],
            [4, 0.6],
            [6, 0.9]
        ].forEach(([k, f]) => ds.addPixel(...img.pt(k, f)));
        const values = () => {
            const out = [];
            for (let i = 0; i < ds.getCount(); i++) {
                out.push(axes.pixelToData(ds.getPixel(i).x, ds.getPixel(i).y));
            }
            return out;
        };
        const before = values();
        const g = Object.assign({
            inputWidth: 500,
            inputHeight: 440
        }, wpd.imagePipeline.opGeometry(op, 500, 440));
        wpd.imageTransform.apply({
            axes: [axes],
            datasets: [ds],
            measurements: []
        }, g);
        const after = values();
        let worst = 0;
        after.forEach((v, i) => {
            assert.equal(v[0], before[i][0], `${op.type} ${op.axis || ''}: spoke`);
            worst = Math.max(worst, Math.abs(v[1] - before[i][1]));
        });
        assert.ok(worst < 1e-6, `${op.type} ${op.axis || ''}: values within ${worst}`);
    }
});
