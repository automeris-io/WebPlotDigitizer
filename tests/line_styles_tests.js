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

QUnit.module("Line styles");

// A black and white chart, 640×420: lines of one color with dash patterns
// (in stroke widths, as matplotlib's; butt caps), and a legend of short
// strokes left of labels at the top right. The mask leaves the legend out.
function stylesChart(opts) {
    opts = opts || {};
    const W = 640,
        H = 420;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    const lw = opts.width || 1.5;
    const DASH = {
        solid: [],
        dashed: [3.7, 1.6],
        dotted: [1, 1.65],
        'dash-dot': [6.4, 1.6, 1, 1.6],
        'long-dash': [10, 4]
    };
    const FS = [x => 200 + 120 * Math.sin(x / 70), x => 330 - 0.5 * (x - 40), x => 100 + 0.0012 * (x - 300) ** 2,
        x => 250 + 60 * Math.cos(x / 45)
    ];
    const styles = opts.styles || ['solid', 'dashed', 'dotted', 'dash-dot'];
    const fs = opts.fs || FS;
    const line = (style, pts) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = lw;
        ctx.lineCap = 'butt';
        ctx.setLineDash(DASH[style].map(v => v * lw));
        ctx.beginPath();
        pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        ctx.setLineDash([]);
    };
    const series = styles.map((style, k) => {
        const pts = [];
        for (let x = 40; x <= 440; x++) {
            pts.push([x, fs[k](x)]);
        }
        line(style, pts);
        return {
            style: style,
            f: fs[k]
        };
    });
    // the legend, in reverse order
    ctx.font = '15px sans-serif';
    styles.map((s, k) => k).reverse().forEach((k, j) => {
        const y = 40 + 24 * j;
        line(styles[k], [
            [480, y],
            [520, y]
        ]);
        ctx.fillStyle = '#000';
        ctx.fillText(['Alpha', 'Beta', 'Gamma', 'Delta'][k], 528, y + 5);
    });
    const imageData = ctx.getImageData(0, 0, W, H);
    const mask = new Set();
    const d = imageData.data;
    for (let i = 0; i < W * H; i++) {
        if (i % W < 460 && Math.hypot(d[4 * i], d[4 * i + 1], d[4 * i + 2]) < 160) {
            mask.add(i);
        }
    }
    return {
        W: W,
        H: H,
        imageData: imageData,
        mask: mask,
        series: series
    };
}

// the median distance (px) of a line's points to a series
function offBy(points, f) {
    const d = points.map(p => Math.abs(p[1] - 0.5 - f(p[0] - 0.5))).sort((a, b) => a - b);
    return d[Math.floor(d.length / 2)];
}

QUnit.test("solid, dashed, dotted and dash-dot lines of one color", function(assert) {
    const c = stylesChart();
    const res = wpd.lineStyles.find(c.mask, c.W, c.H, {
        xStep: 5,
        imageData: c.imageData,
        color: [0, 0, 0],
        distance: 160
    });
    assert.deepEqual(res.groups.map(g => g.style).sort(), ['dash-dot', 'dashed', 'dotted', 'solid'], "four patterns");
    for (const s of c.series) {
        const g = res.groups.find(g => g.style === s.style);
        assert.equal(g.curves.length, 1, s.style + ": one line");
        const cv = g.curves[0];
        assert.ok(offBy(cv.points, s.f) <= 1, s.style + ": on its line (" + offBy(cv.points, s.f).toFixed(2) + " px)");
        assert.ok(cv.x0 <= 52 && cv.x1 >= 425, s.style + ": end to end (" + cv.x0 + ".." + cv.x1 + ")");
    }
});

QUnit.test("dashed and long-dash; thick lines", function(assert) {
    const c = stylesChart({
        styles: ['dashed', 'long-dash', 'dotted'],
        width: 2.5
    });
    const res = wpd.lineStyles.find(c.mask, c.W, c.H, {
        xStep: 5,
        imageData: c.imageData,
        color: [0, 0, 0],
        distance: 160
    });
    assert.deepEqual(res.groups.map(g => g.style).sort(), ['dashed', 'dotted', 'long-dash'], "three patterns");
    for (const s of c.series) {
        const g = res.groups.find(g => g.style === s.style);
        assert.ok(g && g.curves.length === 1 && offBy(g.curves[0].points, s.f) <= 1, s.style + ": one line, on it");
    }
    const dash = (s) => res.groups.find(g => g.style === s).dash;
    assert.ok(dash('long-dash') > 2 * dash('dashed'), "long dashes are longer");
});

QUnit.test("two dashed lines crossing stay apart", function(assert) {
    const c = stylesChart({
        styles: ['dashed', 'dashed', 'solid'],
        fs: [x => 200 + 100 * Math.sin(x / 50), x => 200 - 100 * Math.sin(x / 50), x => 360 - 0.3 * x]
    });
    const res = wpd.lineStyles.find(c.mask, c.W, c.H, {
        xStep: 5,
        imageData: c.imageData,
        color: [0, 0, 0],
        distance: 160
    });
    const dashed = res.groups.find(g => g.style === 'dashed');
    assert.equal(dashed.curves.length, 2, "two dashed lines");
    for (const s of c.series.slice(0, 2)) {
        const best = Math.min(...dashed.curves.map(cv => offBy(cv.points, s.f)));
        assert.ok(best <= 1, "a line on each through the crossings (" + best.toFixed(2) + " px)");
    }
    assert.equal(res.groups.find(g => g.style === 'solid').curves.length, 1, "the solid line");
});

QUnit.test("legend swatches matched to the patterns", function(assert) {
    const c = stylesChart();
    const res = wpd.lineStyles.find(c.mask, c.W, c.H, {
        xStep: 5,
        imageData: c.imageData,
        color: [0, 0, 0],
        distance: 160
    });
    const entries = wpd.lineStyles.matchLegend(res, c.imageData, [0, 0, 0], 160);
    assert.equal(entries.length, 4, "four swatches");
    // the legend lists the series in reverse order, top to bottom
    const order = c.series.map(s => s.style).reverse();
    for (const g of res.groups) {
        assert.ok(g.legend, g.style + " has a legend entry");
        assert.equal(g.legend && g.legend.index, order.indexOf(g.style), g.style + ": its entry");
    }
});

QUnit.test("a thin line broken up by anti-aliasing is not dotted", function(assert) {
    // a 1 px diagonal: its darkest pixels alone come in regular pieces
    const W = 300,
        H = 200;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(20, 30.3);
    ctx.lineTo(280, 170.7);
    ctx.stroke();
    const imageData = ctx.getImageData(0, 0, W, H);
    const mask = new Set();
    for (let i = 0; i < W * H; i++) {
        if (Math.hypot(imageData.data[4 * i], imageData.data[4 * i + 1], imageData.data[4 * i + 2]) < 120) {
            mask.add(i);
        }
    }
    const res = wpd.lineStyles.find(mask, W, H, {
        imageData: imageData,
        color: [0, 0, 0],
        distance: 120
    });
    assert.deepEqual(res.groups.filter(g => g.style !== 'solid').map(g => g.style), [], "no dashes or dots");
});

QUnit.test("style names and nothing to find", function(assert) {
    assert.equal(wpd.lineStyles.styleOf(' Dash Dot '), 'dash-dot', "dash dot");
    assert.equal(wpd.lineStyles.styleOf('longdash'), 'long-dash', "longdash");
    assert.equal(wpd.lineStyles.styleOf('wavy'), null, "not a style");
    assert.equal(wpd.lineStyles.find(new Set(), 100, 100).groups.length, 0, "an empty mask");
});
