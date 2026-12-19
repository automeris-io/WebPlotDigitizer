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

QUnit.module("Marker shapes");

// A black and white chart, 600×400: series of 8 markers each (circle,
// hollow square, triangle, cross by default), optionally joined by lines,
// and a legend with marker swatches at the top right (x 470..590).
function shapesChart(opts) {
    opts = opts || {};
    const W = 600,
        H = 400;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    const draw = (shape, x, y, s) => {
        const r = s / 2;
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        if (shape === 'square') {
            ctx.rect(x - r, y - r, s, s);
            ctx.fillStyle = '#fff';
            ctx.fill();
            ctx.stroke();
            return;
        }
        if (shape === 'triangle-up') {
            ctx.moveTo(x, y - r);
            ctx.lineTo(x + r, y + r);
            ctx.lineTo(x - r, y + r);
            ctx.closePath();
            ctx.fill();
            return;
        }
        if (shape === 'cross') {
            ctx.lineWidth = 2;
            ctx.moveTo(x - r, y - r);
            ctx.lineTo(x + r, y + r);
            ctx.moveTo(x - r, y + r);
            ctx.lineTo(x + r, y - r);
            ctx.stroke();
            return;
        }
        ctx.arc(x, y, r, 0, 2 * Math.PI);
        ctx.fill();
    };
    const shapes = opts.shapes || ['circle', 'square', 'triangle-up', 'cross'];
    const series = shapes.map((shape, k) => {
        const pts = [];
        for (let j = 0; j < 8; j++) {
            const x = 60 + j * 48 + k * 9;
            pts.push([x, 330 - j * 22 - k * 40 + (j % 2) * 15 * (k % 2 ? 1 : -1)]);
        }
        return {
            shape: shape,
            pts: pts
        };
    });
    if (opts.lines) {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.2;
        for (const s of series) {
            ctx.beginPath();
            s.pts.forEach(([x, y], j) => j ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
            ctx.stroke();
        }
    }
    for (const s of series) {
        s.pts.forEach(([x, y]) => draw(s.shape, x, y, 11));
    }
    // the legend, in another order than the series
    ctx.font = '14px sans-serif';
    const order = shapes.slice().reverse();
    order.forEach((shape, k) => {
        const y = 40 + k * 24;
        draw(shape, 482, y, 11);
        ctx.fillStyle = '#000';
        ctx.fillText(['Alpha', 'Beta', 'Gamma', 'Delta'][k], 496, y + 5);
    });
    const imageData = ctx.getImageData(0, 0, W, H);
    // the black pixels left of the legend
    const mask = new Set();
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < 460; x++) {
            const i = 4 * (y * W + x);
            if (imageData.data[i] < 140) {
                mask.add(y * W + x);
            }
        }
    }
    return {
        W: W,
        H: H,
        imageData: imageData,
        mask: mask,
        series: series,
        legendOrder: order
    };
}

// the group whose markers fall on a series' points, and how many do
function groupOf(groups, pts) {
    let best = null,
        bn = 0;
    for (const g of groups) {
        const n = pts.filter(([x, y]) => g.markers.some(m => Math.hypot(m.x - x, m.y - y) <= 2)).length;
        if (n > bn) {
            bn = n;
            best = g;
        }
    }
    return [best, bn];
}

QUnit.test("markers of one color are grouped by shape and named", function(assert) {
    const c = shapesChart();
    const res = wpd.markerShapes.find(c.mask, c.W, c.H);
    assert.equal(res.groups.length, 4, "four shapes");
    const names = {
        circle: 'circle',
        square: 'hollow square',
        'triangle-up': 'triangle-up',
        cross: 'cross'
    };
    for (const s of c.series) {
        const [g, n] = groupOf(res.groups, s.pts);
        assert.ok(g, s.shape + " found");
        assert.equal(n, 8, s.shape + ": all its markers in one group");
        assert.equal(g.markers.length, 8, s.shape + ": no others in the group");
        assert.equal(g.name, names[s.shape], s.shape + " named " + g.name);
        const err = Math.max(...s.pts.map(([x, y]) => Math.min(...g.markers.map(m => Math.hypot(m.x - x, m.y - y)))));
        assert.ok(err <= 1, s.shape + ": positions within a pixel (" + err.toFixed(2) + ")");
    }
});

QUnit.test("markers on lines of their color", function(assert) {
    const c = shapesChart({
        lines: true,
        shapes: ['circle', 'square', 'triangle-up']
    });
    const res = wpd.markerShapes.find(c.mask, c.W, c.H);
    assert.equal(res.groups.length, 3, "three shapes, the lines not a shape");
    for (const s of c.series) {
        const [g, n] = groupOf(res.groups, s.pts);
        assert.ok(n >= 7, s.shape + ": " + n + " of 8 in one group");
        assert.ok(g && g.markers.length <= 9, s.shape + ": few others in the group");
    }
});

QUnit.test("one shape stays one group", function(assert) {
    const c = shapesChart({
        lines: true,
        shapes: ['circle']
    });
    const res = wpd.markerShapes.find(c.mask, c.W, c.H);
    assert.equal(res.groups.length, 1, "one group");
    assert.equal(res.groups[0].markers.length, 8, "all eight markers");
});

QUnit.test("legend swatches matched to the shapes", function(assert) {
    const c = shapesChart();
    const res = wpd.markerShapes.find(c.mask, c.W, c.H);
    const legend = wpd.legendDetection.find(c.imageData);
    assert.ok(legend.entries.length >= 4, legend.entries.length + " legend entries");
    wpd.markerShapes.matchLegend(res, c.imageData, legend.entries, [0, 0, 0], 120);
    for (const s of c.series) {
        const [g] = groupOf(res.groups, s.pts);
        assert.ok(g.legend != null, s.shape + ": an entry matched");
        if (g.legend != null) {
            const e = legend.entries[g.legend];
            const k = c.legendOrder.indexOf(s.shape);
            assert.ok(Math.abs((e.swatch.y0 + e.swatch.y1) / 2 - (40 + k * 24)) <= 4, s.shape + ": its own entry");
        }
    }
});

QUnit.test("nothing to group", function(assert) {
    const res = wpd.markerShapes.find(new Set(), 50, 50);
    assert.deepEqual(res.groups, [], "no groups");
});
