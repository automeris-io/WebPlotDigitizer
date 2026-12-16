QUnit.module("Area charts", {
    beforeEach: function() {
        // a chart drawn on a canvas (anti-aliased, as in images): layers
        // [{top(x), bottom(x), color, alpha, line}] filled over x 40..460,
        // the x axis at y 360
        this.chart = (layers) => {
            const c = document.createElement('canvas');
            c.width = 500;
            c.height = 400;
            const x = c.getContext('2d');
            x.fillStyle = '#fff';
            x.fillRect(0, 0, 500, 400);
            for (const l of layers) {
                x.beginPath();
                x.moveTo(40, l.bottom(40));
                for (let t = 40; t <= 460; t++) {
                    x.lineTo(t, l.top(t));
                }
                for (let t = 460; t >= 40; t--) {
                    x.lineTo(t, l.bottom(t));
                }
                x.closePath();
                x.globalAlpha = l.alpha || 1;
                x.fillStyle = l.color;
                x.fill();
                x.globalAlpha = 1;
                if (l.line) {
                    x.beginPath();
                    for (let t = 40; t <= 460; t++) {
                        t === 40 ? x.moveTo(t, l.top(t)) : x.lineTo(t, l.top(t));
                    }
                    x.strokeStyle = l.line;
                    x.lineWidth = 1.5;
                    x.stroke();
                }
            }
            x.strokeStyle = '#000';
            x.lineWidth = 1;
            x.beginPath();
            x.moveTo(40, 360.5);
            x.lineTo(460, 360.5);
            x.stroke();
            return x.getImageData(0, 0, 500, 400);
        };
        this.hex = (c) => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
        // a color seen through opacity a over white
        this.over = (c, a) => c.map(v => Math.round(a * v + (1 - a) * 255));
        // the worst |found - truth| of the top (and bottom) edges
        this.worst = (pts, layer, lower) => {
            let m = 0;
            for (const p of pts) {
                m = Math.max(m, Math.abs(p.top - layer.top(p.x)));
                if (lower) {
                    m = Math.max(m, Math.abs(p.bottom - layer.bottom(p.x)));
                }
            }
            return m;
        };
    }
});

QUnit.test("Opaque, outlined and stacked areas: edges to a fraction of a pixel", function(assert) {
    const wave = (b, a, f) => (t) => b - a * Math.sin(t / f);
    const blue = [76, 114, 176];
    // one solid area
    const one = {
        top: wave(200, 60, 50),
        bottom: () => 360,
        color: this.hex(blue)
    };
    let pts = wpd.areaFinder.trace(this.chart([one]), blue, 30, {
        step: 5
    });
    assert.ok(pts.length >= 80, `columns: ${pts.length}`);
    assert.ok(this.worst(pts, one) < 0.6, `solid: ${this.worst(pts, one).toFixed(2)} px`);

    // translucent with a line of its color along the top: the line's middle
    const light = {
        top: wave(180, 50, 40),
        bottom: () => 360,
        color: this.hex(blue),
        alpha: 0.4,
        line: this.hex(blue)
    };
    pts = wpd.areaFinder.trace(this.chart([light]), this.over(blue, 0.4), 30, {
        step: 5
    });
    assert.ok(this.worst(pts, light) < 0.6, `outlined: ${this.worst(pts, light).toFixed(2)} px`);

    // stacked: the middle layer's upper and lower edges
    const h1 = wave(80, 20, 60),
        h2 = wave(60, 25, 30),
        h3 = wave(50, 15, 45);
    const layers = [{
        top: (t) => 360 - h1(t),
        bottom: () => 360,
        color: '#4c72b0'
    }, {
        top: (t) => 360 - h1(t) - h2(t),
        bottom: (t) => 360 - h1(t),
        color: '#dd8452'
    }, {
        top: (t) => 360 - h1(t) - h2(t) - h3(t),
        bottom: (t) => 360 - h1(t) - h2(t),
        color: '#55a868'
    }];
    pts = wpd.areaFinder.trace(this.chart(layers), [221, 132, 82], 120, {
        step: 5,
        lower: true
    });
    assert.ok(pts.length >= 80, `columns: ${pts.length}`);
    assert.ok(this.worst(pts, layers[1], true) < 0.6, `stacked (distance 120): ${this.worst(pts, layers[1], true).toFixed(2)} px`);
});

QUnit.test("Translucent areas that overlap: the opacity and each layer under the others", function(assert) {
    const colors = [
        [76, 114, 176],
        [221, 132, 82],
        [85, 168, 104]
    ];
    const bump = (c, w, h) => (t) => 360 - 12 - h * Math.exp(-(((t - c) / w) ** 2));
    const layers = [bump(120, 70, 200), bump(250, 60, 150), bump(370, 80, 230)].map((top, i) => ({
        top: top,
        bottom: () => 360,
        color: this.hex(colors[i]),
        alpha: 0.5
    }));
    const img = this.chart(layers);
    layers.forEach((layer, i) => {
        const seen = this.over(colors[i], 0.5);
        const comp = wpd.areaFinder.composites(img, seen);
        assert.ok(Math.abs(comp.alpha - 0.5) < 0.06, `layer ${i}: opacity ${comp.alpha}`);
        const pts = wpd.areaFinder.trace(img, seen, 30, {
            step: 5,
            composites: comp.colors,
            without: comp.without
        });
        assert.ok(pts.length >= 80, `layer ${i}: columns ${pts.length}`);
        assert.ok(this.worst(pts, layer) < 1.2, `layer ${i}: ${this.worst(pts, layer).toFixed(2)} px`);
    });
    // an opaque layer: no overlaps
    assert.equal(wpd.areaFinder.composites(this.chart([{
        top: () => 200,
        bottom: () => 360,
        color: '#4c72b0'
    }]), colors[0]).alpha, 1);
});

QUnit.test("Area Fill algorithm: values, stacked columns, save and load", function(assert) {
    // x 0..10 over px 40..460, y 0..100 over px 360..40
    const cal = new wpd.Calibration(2);
    cal.addPoint(40, 360, "0", "0");
    cal.addPoint(460, 360, "10", "0");
    cal.addPoint(40, 360, "0", "0");
    cal.addPoint(40, 40, "0", "100");
    const axes = new wpd.XYAxes();
    axes.calibrate(cal, false, false);
    const lower = {
        top: (t) => 360 - 3.2 * (30 + 10 * Math.sin(t / 60)),
        bottom: () => 360,
        color: '#4c72b0'
    };
    const upper = {
        top: (t) => lower.top(t) - 3.2 * 25,
        bottom: lower.top,
        color: '#dd8452'
    };
    const img = this.chart([lower, upper]);
    const run = (color) => {
        const ad = new wpd.AutoDetectionData();
        ad.fgColor = color;
        ad.colorDistance = 30;
        ad.imageWidth = 500;
        ad.imageHeight = 400;
        const algo = new wpd.AreaFillAlgo();
        algo.setParams({
            xStep: 10
        });
        ad.algorithm = algo;
        const ds = new wpd.Dataset();
        algo.run(ad, ds, axes, img);
        return {
            ad,
            ds
        };
    };
    // on the x axis: values only
    let {
        ds
    } = run([76, 114, 176]);
    assert.ok(ds.getCount() >= 40, `points: ${ds.getCount()}`);
    assert.deepEqual(ds.getMetadataKeys(), []);
    let worst = 0;
    for (let i = 0; i < ds.getCount(); i++) {
        const p = ds.getPixel(i);
        const [x, y] = axes.pixelToData(p.x, p.y);
        worst = Math.max(worst, Math.abs(y - (30 + 10 * Math.sin((40 + 42 * x) / 60))));
    }
    assert.ok(worst < 0.25, `values within ${worst.toFixed(3)}`);

    // stacked on it: lower and height (25 everywhere)
    const res = run([221, 132, 82]);
    ds = res.ds;
    assert.deepEqual(ds.getMetadataKeys(), ['lower', 'height']);
    let worstH = 0;
    for (let i = 0; i < ds.getCount(); i++) {
        worstH = Math.max(worstH, Math.abs(ds.getPixel(i).metadata.height - 25));
    }
    assert.ok(worstH < 0.4, `heights within ${worstH.toFixed(3)}`);

    // saved with the dataset's auto-detection data
    const saved = res.ad.serialize();
    assert.equal(saved.algorithm.algoType, 'AreaFillAlgo');
    const back = new wpd.AutoDetectionData();
    back.deserialize(saved);
    assert.ok(back.algorithm instanceof wpd.AreaFillAlgo);
    assert.equal(back.algorithm.getParams().xStep, 10);
});
