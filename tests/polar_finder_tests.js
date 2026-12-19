QUnit.module("Polar grids", {
    beforeEach: function() {
        // a polar grid about (cx, cy): rings at R k / rings, spokes every
        // `step` degrees over `turn` degrees, a black outer circle, labels,
        // a colored curve; opts: grid (color), curve (color), W, H
        this.polar = (o) => {
            o = Object.assign({
                W: 800,
                H: 600,
                cx: 400.3,
                cy: 300.7,
                R: 250,
                rings: 5,
                step: 45,
                turn: 360,
                grid: '#b0b0b0',
                curve: '#1f77b4'
            }, o);
            const c = document.createElement('canvas');
            c.width = o.W;
            c.height = o.H;
            const x = c.getContext('2d');
            x.fillStyle = '#fff';
            x.fillRect(0, 0, o.W, o.H);
            const end = -o.turn * Math.PI / 180;
            x.strokeStyle = o.grid;
            x.lineWidth = 1;
            for (let k = 1; k < o.rings; k++) {
                x.beginPath();
                x.arc(o.cx, o.cy, o.R * k / o.rings, 0, end, true);
                x.stroke();
            }
            for (let d = 0; d < 360 && d <= o.turn; d += o.step) {
                const a = d * Math.PI / 180;
                x.beginPath();
                x.moveTo(o.cx, o.cy);
                x.lineTo(o.cx + o.R * Math.cos(a), o.cy - o.R * Math.sin(a));
                x.stroke();
            }
            x.strokeStyle = '#000';
            x.lineWidth = 1.5;
            x.beginPath();
            x.arc(o.cx, o.cy, o.R, 0, end, true);
            x.stroke();
            x.fillStyle = '#000';
            x.font = '13px sans-serif';
            x.textAlign = 'center';
            x.textBaseline = 'middle';
            for (let d = 0; d < 360 && d <= o.turn; d += o.step) {
                const a = d * Math.PI / 180;
                x.fillText(d + '°', o.cx + (o.R + 18) * Math.cos(a), o.cy - (o.R + 18) * Math.sin(a));
            }
            x.strokeStyle = o.curve;
            x.lineWidth = 2;
            x.beginPath();
            for (let t = 0; t <= o.turn * Math.PI / 180; t += 0.01) {
                const r = o.R * (0.55 + 0.35 * Math.cos(3 * t));
                x.lineTo(o.cx + r * Math.cos(t), o.cy - r * Math.sin(t));
            }
            x.stroke();
            return x.getImageData(0, 0, o.W, o.H);
        };
        this.check = (assert, res, o, spokes) => {
            assert.ok(res != null, 'found');
            assert.ok(Math.hypot(res.center.x - o.cx, res.center.y - o.cy) < 0.1, `center ${res.center.x}, ${res.center.y}`);
            assert.deepEqual(res.rings.map(g => Math.round(g.r)), Array.from({
                length: o.rings
            }, (_, k) => Math.round(o.R * (k + 1) / o.rings)), 'rings');
            assert.ok(res.rings.every((g, k) => Math.abs(g.r - o.R * (k + 1) / o.rings) < 0.3), 'radii within 0.3 px: ' +
                res.rings.map(g => g.r).join(', '));
            const got = res.spokes.map(s => s.angle).sort((a, b) => a - b).map(a => a > 359.5 ? a - 360 : a).sort((a, b) => a - b);
            assert.equal(got.length, spokes.length, 'spokes: ' + got.join(', '));
            assert.ok(got.every((a, k) => Math.abs(a - spokes[k]) < 0.15), 'spoke angles within 0.15°');
        };
    }
});

QUnit.test("Polar grid: center, rings and spokes of a full, a half and a black grid", function(assert) {
    const full = {};
    this.check(assert, wpd.polarFinder.detect(this.polar(full)), Object.assign({
        cx: 400.3,
        cy: 300.7,
        R: 250,
        rings: 5
    }, full), [0, 45, 90, 135, 180, 225, 270, 315]);
    const half = {
        cx: 300.6,
        cy: 420.2,
        R: 280,
        rings: 4,
        step: 30,
        turn: 180
    };
    this.check(assert, wpd.polarFinder.detect(this.polar(half)), half, [0, 30, 60, 90, 120, 150, 180]);
    const black = {
        cx: 380.45,
        cy: 290.55,
        R: 220,
        rings: 4,
        step: 30,
        grid: '#000',
        curve: '#000'
    };
    this.check(assert, wpd.polarFinder.detect(this.polar(black)), black, [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]);
    // pointAt and angleOf agree
    const res = wpd.polarFinder.detect(this.polar({}));
    const p = wpd.polarFinder.pointAt(res, 100, 135);
    assert.ok(Math.abs(wpd.polarFinder.angleOf(p.x - res.center.x, p.y - res.center.y) - 135) < 1e-9, 'angleOf(pointAt)');
});

QUnit.test("Polar grid: none in an XY chart with a grid", function(assert) {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 600;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, 800, 600);
    x.strokeStyle = '#b0b0b0';
    for (let k = 1; k < 10; k++) {
        x.beginPath();
        x.moveTo(100 + 60 * k + 0.5, 100);
        x.lineTo(100 + 60 * k + 0.5, 500);
        x.moveTo(100, 100 + 40 * k + 0.5);
        x.lineTo(700, 100 + 40 * k + 0.5);
        x.stroke();
    }
    x.strokeStyle = '#000';
    x.lineWidth = 2;
    x.strokeRect(100, 100, 600, 400);
    x.strokeStyle = '#1f77b4';
    x.beginPath();
    for (let px = 100; px <= 700; px += 2) {
        x.lineTo(px, 300 + 150 * Math.sin(px / 60));
    }
    x.stroke();
    assert.equal(wpd.polarFinder.detect(x.getImageData(0, 0, 800, 600)), null, 'no polar grid');
});
