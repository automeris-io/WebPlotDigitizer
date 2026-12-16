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

QUnit.module("Curve tracker");

// curves drawn in black (dashed when asked), as a mask of dark pixels
function trackerMask(curves, dash) {
    const W = 600,
        H = 400;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    if (dash) {
        ctx.setLineDash(dash);
    }
    for (const f of curves) {
        ctx.beginPath();
        for (let x = 20; x <= 580; x++) {
            x === 20 ? ctx.moveTo(x, f(x)) : ctx.lineTo(x, f(x));
        }
        ctx.stroke();
    }
    const d = ctx.getImageData(0, 0, W, H).data;
    const m = new wpd.Mask(W, H);
    for (let i = 0; i < W * H; i++) {
        if (d[4 * i] < 140) {
            m.add(i);
        }
    }
    return {
        mask: m,
        W: W,
        H: H
    };
}

// the curve a track follows, and the share of its seen points on it
function trackerPurity(track, curves) {
    const seen = track.points.filter(p => !p[2]);
    const on = curves.map(f => seen.filter(p => Math.abs(p[1] - f(p[0])) <= 2.5).length);
    const own = on.indexOf(Math.max(...on));
    return {
        curve: own,
        purity: on[own] / seen.length
    };
}

QUnit.test("two curves of one color crossing five times", function(assert) {
    const curves = [x => 200 + 80 * Math.sin(x / 50), x => 200 - 80 * Math.sin(x / 50)];
    const {
        mask,
        W,
        H
    } = trackerMask(curves);
    const tracks = wpd.curveTracker.track(mask, W, H);
    assert.equal(tracks.length, 2, "two tracks");
    const p = tracks.map(t => trackerPurity(t, curves));
    assert.notEqual(p[0].curve, p[1].curve, "one track per curve");
    for (const k of [0, 1]) {
        assert.ok(p[k].purity > 0.98, `track ${k}: ${(100 * p[k].purity).toFixed(1)}% on its curve`);
        assert.ok(tracks[k].x0 < 25 && tracks[k].x1 > 575, "spans the curve");
        // estimated where the curves cross, and only there
        const interp = tracks[k].points.filter(p => p[2]);
        assert.ok(interp.length > 0 && interp.length < 0.1 * tracks[k].points.length, "a few interpolated points");
        assert.ok(interp.every(p => Math.abs(curves[0](p[0]) - curves[1](p[0])) < 12), "interpolated at the crossings");
        // and they still lie on the right curve
        assert.ok(interp.every(q => Math.abs(q[1] - curves[p[k].curve](q[0])) < 3), "interpolated points on the curve");
        // the crossings at full resolution (x = 50π k: 157, 314, 471)
        const at = tracks[k].crossings.map(([a, b]) => (a + b) / 2);
        assert.equal(at.length, 3, "three crossings");
        assert.ok(at.every((x, n) => Math.abs(x - 50 * Math.PI * (n + 1)) < 6), `crossings at ${at.map(Math.round)}`);
    }
});

QUnit.test("a shallow crossing and a steep curve across a line", function(assert) {
    for (const curves of [
            [x => 100 + 0.3 * x, x => 300 - 0.3 * x],
            [x => 200 - 150 * Math.tanh((x - 300) / 20), x => 120 + 0.25 * x]
        ]) {
        const {
            mask,
            W,
            H
        } = trackerMask(curves);
        const tracks = wpd.curveTracker.track(mask, W, H);
        assert.equal(tracks.length, 2, "two tracks");
        const p = tracks.map(t => trackerPurity(t, curves));
        assert.notEqual(p[0].curve, p[1].curve, "one track per curve");
        assert.ok(p[0].purity > 0.98 && p[1].purity > 0.98, "pure tracks");
    }
});

QUnit.test("dashed curves are joined across their gaps; output spacing", function(assert) {
    const curves = [x => 150 + 60 * Math.sin(x / 70), x => 260 - 40 * Math.cos(x / 60)];
    const {
        mask,
        W,
        H
    } = trackerMask(curves, [10, 6]);
    const tracks = wpd.curveTracker.track(mask, W, H, {
        xStep: 10
    });
    assert.equal(tracks.length, 2, "two tracks, not one per dash");
    for (const t of tracks) {
        assert.ok(t.x0 < 25 && t.x1 > 575, "each spans the curve");
        const steps = t.points.slice(1).map((p, k) => p[0] - t.points[k][0]);
        assert.ok(steps.slice(0, -1).every(s => s >= 10 && s <= 18), "one point every 10 px (gaps up to a dash)");
    }
});

QUnit.test("one curve gives one track; specks give none", function(assert) {
    const {
        mask,
        W,
        H
    } = trackerMask([x => 200 + 50 * Math.sin(x / 40)]);
    // a few specks
    for (const [x, y] of [
            [100, 50],
            [300, 350],
            [500, 60]
        ]) {
        mask.add(y * W + x);
    }
    const tracks = wpd.curveTracker.track(mask, W, H);
    assert.equal(tracks.length, 1, "one track");
    assert.equal(tracks[0].points.filter(p => p[2]).length, 0, "nothing interpolated");
    assert.equal(wpd.curveTracker.track(new wpd.Mask(W, H), W, H).length, 0, "empty mask: no tracks");
});

QUnit.test("interpolated points: flagged, cleared when placed by hand, saved and loaded", function(assert) {
    const ds = new wpd.Dataset();
    ds.addPixel(10, 20);
    ds.addPixel(30, 40);
    ds.setInterpolated(1, true);
    assert.ok(ds.isInterpolated(1) && !ds.isInterpolated(0), "flagged");
    const plotData = new wpd.PlotData();
    const axes = new wpd.ImageAxes();
    axes.name = "Image";
    plotData.addAxes(axes);
    plotData.addDataset(ds);
    plotData.setAxesForDataset(ds, axes);
    const loaded = new wpd.PlotData();
    loaded.deserialize(JSON.parse(JSON.stringify(plotData.serialize())));
    const ds2 = loaded.getDatasets()[0];
    assert.ok(ds2.isInterpolated(1) && !ds2.isInterpolated(0), "saved and loaded");
    assert.deepEqual(ds2.getMetadataKeys(), [], "not a metadata column");
    ds2.setManual(1, true);
    assert.ok(!ds2.isInterpolated(1) && ds2.isManual(1), "placed by hand: no longer interpolated");
});

QUnit.test("swap curves from a point on, and back", function(assert) {
    const a = new wpd.Dataset(),
        b = new wpd.Dataset(),
        far = new wpd.Dataset();
    for (let x = 0; x <= 100; x += 10) {
        a.addPixel(x, x);
        b.addPixel(x, 100 - x);
        far.addPixel(x, 400);
    }
    a.setInterpolated(5, true);
    b.setManual(8, true);
    const p = a.getPixel(5); // (50, 50): where a and b cross
    assert.equal(wpd.curveTracker.crossingPartner(a, [a, b, far], p), b, "the crossing curve is the partner");
    assert.equal(wpd.curveTracker.crossingPartner(a, [a, far], p), null, "no curve near: none");
    const before = [JSON.stringify(a.getAllPixels()), JSON.stringify(b.getAllPixels())];
    const r = wpd.curveTracker.swapFrom(a, b, 50);
    assert.deepEqual(r.moved, [6, 6], "6 points each from x = 50 on");
    assert.deepEqual(a.getAllPixels().map(q => q.y), [0, 10, 20, 30, 40, 50, 40, 30, 20, 10, 0], "a: its start, then b's end");
    assert.deepEqual(b.getAllPixels().map(q => q.y), [100, 90, 80, 70, 60, 50, 60, 70, 80, 90, 100], "b: its start, then a's end");
    assert.ok(b.isInterpolated(5) && a.isManual(8), "flags go with their points");
    wpd.curveTracker.swapFrom(a, b, 50);
    assert.deepEqual([JSON.stringify(a.getAllPixels()), JSON.stringify(b.getAllPixels())], before, "swapping again undoes it");
});

QUnit.test("v2: touching curves turn back, very shallow crossings go on (fits from both sides)", function(assert) {
    const cases = [
        // tangent: an arch over a bowl, touching at x = 300
        [x => 200 - 0.003 * (x - 300) * (x - 300), x => 200 + 0.003 * (x - 300) * (x - 300)],
        // a bowl touching a line
        [x => 200 + 0.002 * (x - 280) * (x - 280), x => 200],
        // a 3° crossing
        [x => 200 + 0.026 * (x - 300), x => 200 - 0.026 * (x - 300)],
        // curved lines crossing shallowly
        [x => 200 + 30 * Math.sin(x / 90), x => 200 + 30 * Math.sin(x / 90 + 0.5) + 0.03 * (x - 300)]
    ];
    cases.forEach((curves, c) => {
        const {
            mask,
            W,
            H
        } = trackerMask(curves);
        const tracks = wpd.curveTracker.track(mask, W, H);
        assert.equal(tracks.length, 2, `case ${c}: two tracks`);
        const p = tracks.map(t => trackerPurity(t, curves));
        assert.notEqual(p[0].curve, p[1].curve, `case ${c}: one track per curve`);
        for (const k of [0, 1]) {
            assert.ok(p[k].purity > 0.97, `case ${c} track ${k}: ${(100 * p[k].purity).toFixed(1)}% on its curve`);
            // inside the merged stretch the points follow the curve
            const off = Math.max(...tracks[k].points.map(q => Math.abs(q[1] - curves[p[k].curve](q[0]))));
            assert.ok(off < 2.5, `case ${c} track ${k}: at most ${off.toFixed(2)} px off its curve`);
        }
    });
});

QUnit.test("v2: specks over the image and beside the curves start no shadow tracks", function(assert) {
    const curves = [0, 1, 2].map(i => x => 200 + 120 * Math.sin(x / (80 + 25 * i) + 1.4 * i));
    for (const [uniform, near] of [
            [500, 60],
            [1000, 100],
            [300, 150]
        ]) {
        const {
            mask,
            W,
            H
        } = trackerMask(curves);
        let s = 7;
        const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
        for (let k = 0; k < uniform; k++) {
            mask.add(Math.floor(rnd() * W * H));
        }
        // single pixels 4 px above or below a curve
        for (let k = 0; k < near; k++) {
            const x = 20 + Math.floor(rnd() * 560);
            mask.add(Math.round(curves[k % 3](x) + (rnd() < 0.5 ? 4 : -4)) * W + x);
        }
        const tracks = wpd.curveTracker.track(mask, W, H);
        const what = `${uniform} specks, ${near} beside the curves`;
        assert.equal(tracks.length, 3, `${what}: three tracks`);
        const p = tracks.map(t => trackerPurity(t, curves));
        assert.equal(new Set(p.map(q => q.curve)).size, 3, `${what}: one per curve`);
        p.forEach((q, k) => assert.ok(q.purity > 0.97 && tracks[k].x1 - tracks[k].x0 > 540,
            `${what}: track ${k} ${(100 * q.purity).toFixed(1)}%, ${Math.round(tracks[k].x1 - tracks[k].x0)} px`));
    }
});
