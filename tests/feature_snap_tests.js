QUnit.module("Feature snap", {
    beforeEach: function() {
        this.W = 120;
        this.H = 120;
        // a chart drawn on a canvas (anti-aliased, as in images)
        this.draw = (fn) => {
            const c = document.createElement('canvas');
            c.width = this.W;
            c.height = this.H;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, this.W, this.H);
            fn(ctx);
            return ctx.getImageData(0, 0, this.W, this.H);
        };
        let seed = 3;
        this.rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        this.line = (ctx, cx, cy, th) => {
            ctx.beginPath();
            ctx.moveTo(cx - 80 * Math.cos(th), cy - 80 * Math.sin(th));
            ctx.lineTo(cx + 80 * Math.cos(th), cy + 80 * Math.sin(th));
            ctx.stroke();
        };
    }
});

QUnit.test("markers: the center, to a small fraction of a pixel", function(assert) {
    let worst = 0;
    for (let t = 0; t < 20; t++) {
        const cx = 60 + this.rnd(),
            cy = 60 + this.rnd(),
            r = 2.5 + 3 * this.rnd();
        const im = this.draw(ctx => {
            ctx.fillStyle = 'rgb(200,30,30)';
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, 2 * Math.PI);
            ctx.fill();
        });
        const s = wpd.featureSnap.snap(im, cx + 4 * (this.rnd() - 0.5), cy + 4 * (this.rnd() - 0.5));
        assert.equal(s && s.kind, 'marker');
        worst = Math.max(worst, s ? Math.hypot(s.x - cx, s.y - cy) : Infinity);
    }
    assert.ok(worst < 0.1, `worst ${worst.toFixed(3)} px`);
});

QUnit.test("lines (solid and dashed): the foot of the click on the center line", function(assert) {
    let worst = 0;
    for (let t = 0; t < 20; t++) {
        const th = Math.PI * this.rnd(),
            cx = 60 + this.rnd(),
            cy = 60 + this.rnd(),
            lw = 1 + 2 * this.rnd();
        const dashed = t % 2 === 1;
        const im = this.draw(ctx => {
            ctx.strokeStyle = '#222';
            ctx.lineWidth = lw;
            if (dashed) {
                ctx.setLineDash([6, 4]);
            }
            this.line(ctx, cx, cy, th);
        });
        const nx = -Math.sin(th),
            ny = Math.cos(th);
        const off = 3 * (this.rnd() - 0.5) * 2;
        const s = wpd.featureSnap.snap(im, cx + off * nx, cy + off * ny);
        assert.equal(s && s.kind, 'line', dashed ? 'dashed' : 'solid');
        worst = Math.max(worst, s ? Math.abs((s.x - cx) * nx + (s.y - cy) * ny) : Infinity);
    }
    assert.ok(worst < 0.4, `worst ${worst.toFixed(3)} px`);
});

QUnit.test("crossings and ticks: the intersection", function(assert) {
    let worst = 0;
    for (let t = 0; t < 20; t++) {
        const th = Math.PI * this.rnd(),
            th2 = th + (30 + 120 * this.rnd()) * Math.PI / 180,
            cx = 60 + this.rnd(),
            cy = 60 + this.rnd();
        const im = this.draw(ctx => {
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 1.5;
            this.line(ctx, cx, cy, th);
            this.line(ctx, cx, cy, th2);
        });
        const s = wpd.featureSnap.snap(im, cx + 4 * (this.rnd() - 0.5), cy + 4 * (this.rnd() - 0.5));
        assert.equal(s && s.kind, 'crossing');
        worst = Math.max(worst, s ? Math.hypot(s.x - cx, s.y - cy) : Infinity);
    }
    for (let t = 0; t < 10; t++) {
        // a 6 px tick below a horizontal axis line
        const cx = 60 + this.rnd(),
            cy = 60 + this.rnd();
        const im = this.draw(ctx => {
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, cy);
            ctx.lineTo(120, cy);
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx, cy + 6);
            ctx.stroke();
        });
        const s = wpd.featureSnap.snap(im, cx + 3 * (this.rnd() - 0.5), cy + 3 * (this.rnd() - 0.5));
        assert.equal(s && s.kind, 'crossing', 'tick');
        worst = Math.max(worst, s ? Math.hypot(s.x - cx, s.y - cy) : Infinity);
    }
    assert.ok(worst < 0.5, `worst ${worst.toFixed(3)} px`);
});

QUnit.test("filled areas: the edge (bar top) and the corner", function(assert) {
    let worstEdge = 0,
        worstCorner = 0;
    for (let t = 0; t < 20; t++) {
        const top = 60 + this.rnd(),
            x0 = 30 + this.rnd();
        const im = this.draw(ctx => {
            ctx.fillStyle = 'rgb(76,114,176)';
            ctx.fillRect(x0, top, 60, 120);
        });
        let s = wpd.featureSnap.snap(im, 60, top - 3 + 2 * this.rnd());
        assert.equal(s && s.kind, 'edge');
        worstEdge = Math.max(worstEdge, s ? Math.abs(s.y - top) : Infinity);
        s = wpd.featureSnap.snap(im, x0 + 2 * (this.rnd() - 0.5), top + 2 * (this.rnd() - 0.5));
        assert.equal(s && s.kind, 'corner');
        worstCorner = Math.max(worstCorner, s ? Math.hypot(s.x - x0, s.y - top) : Infinity);
    }
    assert.ok(worstEdge < 0.2, `edge: worst ${worstEdge.toFixed(3)} px`);
    assert.ok(worstCorner < 0.2, `corner: worst ${worstCorner.toFixed(3)} px`);
});

QUnit.test("a marker on a line of its color: the marker", function(assert) {
    let worst = 0,
        found = 0;
    for (let t = 0; t < 20; t++) {
        const cx = 60 + this.rnd(),
            cy = 60 + this.rnd(),
            r = 3.5 + 1.5 * this.rnd(),
            th = Math.PI * this.rnd();
        const im = this.draw(ctx => {
            ctx.strokeStyle = ctx.fillStyle = 'rgb(30,30,200)';
            ctx.lineWidth = 1.5;
            this.line(ctx, cx, cy, th);
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, 2 * Math.PI);
            ctx.fill();
        });
        const s = wpd.featureSnap.snap(im, cx + 3 * (this.rnd() - 0.5), cy + 3 * (this.rnd() - 0.5));
        if (s && s.kind === 'marker') {
            found++;
            worst = Math.max(worst, Math.hypot(s.x - cx, s.y - cy));
        }
    }
    assert.ok(found >= 19, `${found} of 20`);
    assert.ok(worst < 0.5, `worst ${worst.toFixed(3)} px`);
});

QUnit.test("solid markers larger than the window: the center from anywhere on them; not bars, wedges or grid cells", function(assert) {
    const canvas = (draw) => {
        const c = document.createElement('canvas');
        c.width = 900;
        c.height = 800;
        const ctx = c.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 900, 800);
        draw(ctx);
        return ctx.getImageData(0, 0, 900, 800);
    };
    const X = 400.3,
        Y = 350.6,
        r = 35;
    const shapes = {
        circle: (ctx) => ctx.arc(X, Y, r, 0, 2 * Math.PI),
        diamond: (ctx) => [
            [0, -r],
            [r, 0],
            [0, r],
            [-r, 0]
        ].forEach(([a, b]) => ctx.lineTo(X + a, Y + b)),
        square: (ctx) => ctx.rect(X - r, Y - r, 2 * r, 2 * r)
    };
    for (const name of Object.keys(shapes)) {
        // with an error bar and a line through it, of its color
        const im = canvas(ctx => {
            ctx.fillStyle = ctx.strokeStyle = 'rgb(38,123,69)';
            ctx.fillRect(X - 5, Y - 120, 10, 240);
            ctx.lineWidth = 9;
            ctx.beginPath();
            ctx.moveTo(X - 300, Y - 150);
            ctx.lineTo(X + 300, Y + 150);
            ctx.stroke();
            ctx.beginPath();
            shapes[name](ctx);
            ctx.fill();
        });
        let worst = 0;
        const missed = [];
        // (a square only from well inside: at its rim it could be a bar)
        const reach = name === 'square' ? 8 : name === 'diamond' ? 14 : 30;
        for (const radius of [8, 10, 24]) {
            for (let k = 0; k < 12; k++) {
                const a = k * Math.PI / 6,
                    q = k % 3 / 2 * (name === 'square' && radius === 24 ? 4 : reach);
                const s = wpd.featureSnap.snap(im, X + q * Math.cos(a), Y + q * Math.sin(a), {
                    radius: radius
                });
                if (s && s.kind === 'marker') {
                    worst = Math.max(worst, Math.hypot(s.x - X, s.y - Y));
                } else {
                    missed.push(`${s && s.kind} ${radius} ${k} ${q}`);
                }
            }
        }
        assert.deepEqual(missed, [], `${name}: the marker from every click`);
        assert.ok(worst < 0.6, `${name}: worst ${worst.toFixed(3)} px`);
    }

    const notMarker = (im, x, y, what) => {
        for (const radius of [8, 24]) {
            const s = wpd.featureSnap.snap(im, x, y, {
                radius: radius
            });
            assert.ok(s == null || s.kind !== 'marker', `${what}, radius ${radius}: ${s && s.kind}`);
        }
    };
    const bars = canvas(ctx => {
        ctx.fillStyle = 'rgb(76,114,176)';
        ctx.fillRect(200, 300, 60, 300);
        ctx.fillRect(400, 540, 60, 60);
        ctx.fillStyle = 'black';
        ctx.fillRect(100, 600, 600, 3);
    });
    notMarker(bars, 230, 303, "a bar's top");
    notMarker(bars, 230, 450, "a bar's middle");
    notMarker(bars, 430, 543, "a square bar's top");
    notMarker(bars, 430, 570, "a square bar's middle");
    const grid = canvas(ctx => {
        ctx.fillStyle = 'rgb(120,120,120)';
        for (let k = 0; k < 900; k += 60) {
            ctx.fillRect(k, 0, 2, 800);
            ctx.fillRect(0, k, 900, 2);
        }
    });
    notMarker(grid, 331, 331, "a grid cell");
    const wedge = canvas(ctx => {
        ctx.fillStyle = 'rgb(200,30,30)';
        ctx.beginPath();
        ctx.moveTo(400, 400);
        ctx.arc(400, 400, 70, 0, Math.PI / 2);
        ctx.fill();
    });
    notMarker(wedge, 402, 402, "a wedge's corner");
    notMarker(wedge, 425, 403, "a wedge's side");
});

QUnit.test("nothing near: null; a color limits the ink", function(assert) {
    const im = this.draw(ctx => {
        ctx.fillStyle = 'rgb(200,30,30)';
        ctx.beginPath();
        ctx.arc(30, 30, 4, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = 'rgb(30,30,200)';
        ctx.beginPath();
        ctx.arc(38, 30, 4, 0, 2 * Math.PI);
        ctx.fill();
    });
    assert.equal(wpd.featureSnap.snap(im, 90, 90), null, "blank paper");
    const s = wpd.featureSnap.snap(im, 34, 30, {
        color: [30, 30, 200],
        distance: 60
    });
    assert.ok(s && Math.hypot(s.x - 38, s.y - 30) < 0.2, `blue marker: ${s && s.x.toFixed(2)}, ${s && s.y.toFixed(2)}`);
});

QUnit.test("clickSnap: snapping tools only, off by setting or Alt", function(assert) {
    const im = this.draw(ctx => {
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(50.3, 40.6, 4, 0, 2 * Math.PI);
        ctx.fill();
    });
    const stubs = [
        sinon.stub(wpd.graphicsWidget, 'getImageData').returns(im),
        sinon.stub(wpd.graphicsWidget, 'screenToImagePx').callsFake((x, y) => ({
            x: x,
            y: y
        }))
    ];
    const was = wpd.clickSnap.isOn();
    try {
        wpd.clickSnap.setOn(true);
        const s = wpd.clickSnap.find({
            altKey: false
        }, {
            x: 53,
            y: 42
        });
        assert.ok(s && Math.hypot(s.x - 50.3, s.y - 40.6) < 0.25, "snapped to the marker: " + JSON.stringify(s));
        assert.equal(wpd.clickSnap.find({
            altKey: true
        }, {
            x: 53,
            y: 42
        }), null, "Alt: exactly where clicked");
        wpd.clickSnap.setOn(false);
        assert.equal(wpd.clickSnap.find({}, {
            x: 53,
            y: 42
        }), null, "off");
        assert.equal(window.localStorage.getItem('wpd.snapClicks'), 'off', "kept between sessions");
        assert.ok(wpd.clickSnap.wants(new wpd.ManualSelectionTool(null, null)), "Add Point snaps");
        assert.notOk(wpd.clickSnap.wants(new wpd.DeleteDataPointTool(null, null)), "Delete Point does not");
    } finally {
        wpd.clickSnap.setOn(was);
        stubs.forEach(s => s.restore());
    }
});

QUnit.test("full-window ink (multi-color junction or solid color) does not hang (#499)", function(assert) {
    // 3-color junction (cyan, magenta, yellow) whose border per-channel median
    // is white [255, 255, 255], giving every pixel in the snap window wt = 1
    const W = 60,
        H = 60;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            if (x < 25) {
                data[i] = 0;
                data[i + 1] = 255;
                data[i + 2] = 255;
            } else if (y < 30) {
                data[i] = 255;
                data[i + 1] = 0;
                data[i + 2] = 255;
            } else {
                data[i] = 255;
                data[i + 1] = 255;
                data[i + 2] = 0;
            }
            data[i + 3] = 255;
        }
    }
    const im = {
        width: W,
        height: H,
        data: data
    };
    const t0 = performance.now();
    const s1 = wpd.featureSnap.snap(im, 30, 30, {
        radius: 10
    });
    // Also solid color matching opts.color across the entire window
    const solid = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < solid.length; i += 4) {
        solid[i] = 30;
        solid[i + 1] = 60;
        solid[i + 2] = 200;
        solid[i + 3] = 255;
    }
    const s2 = wpd.featureSnap.snap({
        width: W,
        height: H,
        data: solid
    }, 30, 30, {
        radius: 10,
        color: [30, 60, 200],
        distance: 50
    });
    const elapsed = performance.now() - t0;
    assert.ok(elapsed < 500, `terminated quickly (${Math.round(elapsed)} ms)`);
    assert.ok(s1 === null || typeof s1.x === 'number', "multi-color junction returned cleanly");
    assert.ok(s2 === null || typeof s2.x === 'number', "solid color window returned cleanly");
});
