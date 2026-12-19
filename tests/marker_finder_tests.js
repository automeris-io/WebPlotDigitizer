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

QUnit.module("Marker finder");

// markers (and optional lines) drawn in one color; the mask of that color
function finderMask(draw) {
    const W = 500,
        H = 300;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = ctx.strokeStyle = 'rgb(148,103,189)';
    draw(ctx);
    const d = ctx.getImageData(0, 0, W, H).data;
    const m = new wpd.Mask(W, H);
    for (let i = 0; i < W * H; i++) {
        if (Math.hypot(d[4 * i] - 148, d[4 * i + 1] - 103, d[4 * i + 2] - 189) <= 60) {
            m.add(i);
        }
    }
    return {
        mask: m,
        W: W,
        H: H
    };
}

function disc(ctx, x, y, size) {
    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, 2 * Math.PI);
    ctx.fill();
}

// each truth point matched by one found marker within tol px
function finderMatch(found, truth, tol) {
    const used = new Set();
    let hits = 0,
        worst = 0;
    for (const [x, y] of truth) {
        let best = -1,
            bd = tol;
        found.forEach((m, k) => {
            const d = Math.hypot(m.x - x, m.y - y);
            if (!used.has(k) && d <= bd) {
                bd = d;
                best = k;
            }
        });
        if (best >= 0) {
            used.add(best);
            hits++;
            worst = Math.max(worst, bd);
        }
    }
    return {
        hits: hits,
        extra: found.length - used.size,
        worst: worst
    };
}

const FINDER_PTS = [];
for (let k = 0; k < 10; k++) {
    FINDER_PTS.push([40 + 45 * k, 60 + ((k * 53) % 180)]);
}

QUnit.test("separate markers: size and positions learned from the chart", function(assert) {
    const {
        mask,
        W,
        H
    } = finderMask(ctx => FINDER_PTS.forEach(([x, y]) => disc(ctx, x, y, 9)));
    const r = wpd.markerFinder.find(mask, W, H);
    const m = finderMatch(r.markers, FINDER_PTS, 3);
    assert.equal(m.hits, 10, "all 10 found");
    assert.equal(m.extra, 0, "nothing else");
    assert.ok(m.worst < 0.3, `within ${m.worst.toFixed(2)} px`);
    assert.ok(Math.abs(r.size - 9) < 1, `size ${r.size} px`);
});

QUnit.test("overlapping pairs are explained away into two markers each", function(assert) {
    const truth = [];
    FINDER_PTS.forEach(([x, y], k) => {
        truth.push([x, y]);
        if (k % 2 === 0) {
            truth.push([x + 5, y + 3]);
        }
    });
    const {
        mask,
        W,
        H
    } = finderMask(ctx => truth.forEach(([x, y]) => disc(ctx, x, y, 9)));
    const r = wpd.markerFinder.find(mask, W, H);
    const m = finderMatch(r.markers, truth, 3);
    assert.equal(m.hits, truth.length, `${m.hits} of ${truth.length} found`);
    assert.equal(m.extra, 0, "nothing else");
    assert.ok(m.worst < 1, `within ${m.worst.toFixed(2)} px`);
});

QUnit.test("markers on a line of their color: the line is not a marker", function(assert) {
    const {
        mask,
        W,
        H
    } = finderMask(ctx => {
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        FINDER_PTS.forEach(([x, y], k) => k ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        ctx.stroke();
        FINDER_PTS.forEach(([x, y]) => disc(ctx, x, y, 9));
    });
    const r = wpd.markerFinder.find(mask, W, H);
    const m = finderMatch(r.markers, FINDER_PTS, 3);
    assert.equal(m.hits, 10, "all 10 found");
    assert.equal(m.extra, 0, "none on the line between them");
    assert.ok(m.worst < 0.6, `within ${m.worst.toFixed(2)} px`);
});

QUnit.test("hollow markers; specks and a long line alone are not markers", function(assert) {
    const {
        mask,
        W,
        H
    } = finderMask(ctx => {
        ctx.lineWidth = 1.5;
        FINDER_PTS.forEach(([x, y]) => {
            ctx.beginPath();
            ctx.arc(x, y, 5, 0, 2 * Math.PI);
            ctx.stroke();
        });
    });
    const r = wpd.markerFinder.find(mask, W, H);
    const m = finderMatch(r.markers, FINDER_PTS, 3);
    assert.equal(m.hits, 10, "all 10 rings found");
    assert.equal(m.extra, 0, "nothing else");
    const line = finderMask(ctx => {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(20, 150);
        ctx.lineTo(480, 120);
        ctx.stroke();
        ctx.fillRect(100, 50, 1, 1);
    });
    assert.equal(wpd.markerFinder.find(line.mask, line.W, line.H).markers.length, 0, "a line alone: no markers");
});

QUnit.test("MarkerFinderAlgo: auto or a size, saved and loaded", function(assert) {
    const algo = new wpd.MarkerFinderAlgo();
    assert.deepEqual(algo.getParams(), {
        markerSize: 'auto',
        shape: 'all'
    }, "auto by default, every shape");
    algo.setParams({
        markerSize: '9'
    });
    assert.deepEqual(algo.getParams(), {
        markerSize: 9,
        shape: 'all'
    }, "a size");
    algo.setParams({
        shape: ' Hollow Circle '
    });
    assert.equal(algo.getParams().shape, 'hollow circle', "a shape");
    algo.setParams({
        shape: 'blob'
    });
    assert.equal(algo.getParams().shape, 'all', "not a shape: every shape");
    algo.setParams({
        markerSize: 'Auto'
    });
    assert.equal(algo.getParams().markerSize, 'auto', "auto again");
    assert.equal(algo.serialize(), null, "not run: not saved");
    const {
        mask,
        W,
        H
    } = finderMask(ctx => FINDER_PTS.forEach(([x, y]) => disc(ctx, x, y, 9)));
    const ad = new wpd.AutoDetectionData();
    ad.imageWidth = W;
    ad.imageHeight = H;
    ad.binaryData = mask;
    const ds = new wpd.Dataset();
    algo.run(ad, ds, null, null);
    assert.equal(ds.getCount(), 10, "10 points");
    assert.ok(Math.abs(algo.getFoundSize() - 9) < 1, "the size it found");
    ad.algorithm = algo;
    ad.setMask(new Set([1, 2, 3]));
    const ad2 = new wpd.AutoDetectionData();
    ad2.deserialize(JSON.parse(JSON.stringify(ad.serialize())));
    assert.ok(ad2.algorithm instanceof wpd.MarkerFinderAlgo, "loaded as the marker finder");
});
