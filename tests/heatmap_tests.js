QUnit.module("Heatmaps", {
    beforeEach: function() {
        wpd.appData.reset();
        let seed = 11;
        this.rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const cl = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
        const C = [
            [0.2777, 0.0054, 0.3341],
            [0.1051, 1.4046, 1.3846],
            [-0.3309, 0.2148, 0.0951],
            [-4.6342, -5.7991, -19.3324],
            [6.2283, 14.1799, 56.6906],
            [4.7764, -13.7451, -65.3530],
            [-5.4355, 4.6459, 26.3124]
        ];
        // colormaps: t in 0..1 → [r, g, b]
        this.maps = {
            viridis: (t) => [0, 1, 2].map(k => cl(C.reduceRight((acc, c) => acc * t + c[k], 0))),
            rdbu: (t) => {
                const a = [33, 102, 172],
                    m = [247, 247, 247],
                    b = [178, 24, 43];
                return t < 0.5 ? a.map((v, k) => Math.round(v + (m[k] - v) * t * 2)) :
                    m.map((v, k) => Math.round(v + (b[k] - v) * (t - 0.5) * 2));
            },
            // hue around the circle: red again at the top
            hsv: (t) => [0, 1, 2].map(k => cl(0.5 + 0.5 * Math.cos(2 * Math.PI * (t - k / 3))))
        };
        // a heatmap of rows × cols cells over x 70..530, y 50..430 with a
        // vertical color bar at x 580..600 from vmin (y 430) to vmax (y
        // 50), ticks at integers beside it (x 601..605); opts: gap (px
        // between cells), numbers (values printed in cells), horizontal
        // (the bar under the heatmap instead)
        this.heatmap = (map, rows, cols, vmin, vmax, opts) => {
            opts = opts || {};
            const c = document.createElement('canvas');
            c.width = 700;
            c.height = 540;
            const x = c.getContext('2d');
            x.fillStyle = '#fff';
            x.fillRect(0, 0, 700, 540);
            const cw = 460 / cols,
                ch = 380 / rows;
            const gap = opts.gap || 0;
            const truth = [];
            for (let r = 0; r < rows; r++) {
                for (let q = 0; q < cols; q++) {
                    const t = this.rnd();
                    const col = map(t);
                    x.fillStyle = `rgb(${col.join(',')})`;
                    x.fillRect(70 + q * cw + gap / 2, 50 + r * ch + gap / 2, cw - gap, ch - gap);
                    truth.push({
                        x: 70 + (q + 0.5) * cw,
                        y: 50 + (r + 0.5) * ch,
                        row: r,
                        col: q,
                        v: vmin + (vmax - vmin) * t
                    });
                    if (opts.numbers) {
                        x.fillStyle = (col[0] + col[1] + col[2]) / 3 > 140 ? '#000' : '#fff';
                        x.font = '11px sans-serif';
                        x.textAlign = 'center';
                        x.fillText((vmin + (vmax - vmin) * t).toFixed(1), 70 + (q + 0.5) * cw, 50 + (r + 0.5) * ch + 4);
                    }
                }
            }
            x.fillStyle = '#000';
            const ticks = [];
            if (opts.horizontal) {
                // x 100 (vmin) .. 500 (vmax), y 470..490, ticks below
                for (let px = 100; px < 500; px++) {
                    x.fillStyle = `rgb(${map((px - 100 + 0.5) / 400).join(',')})`;
                    x.fillRect(px, 470, 1, 20);
                }
                x.fillStyle = '#000';
                for (let v = Math.ceil(vmin); v <= vmax; v++) {
                    const px = 100 + (v - vmin) / (vmax - vmin) * 400;
                    x.fillRect(Math.round(px) - 0.5, 491, 1, 4);
                    ticks.push([v, {
                        x: px,
                        y: 493
                    }]);
                }
            } else {
                for (let y = 50; y < 430; y++) {
                    x.fillStyle = `rgb(${map((430 - y - 0.5) / 380).join(',')})`;
                    x.fillRect(580, y, 20, 1);
                }
                x.strokeStyle = '#000';
                x.lineWidth = 1;
                x.strokeRect(579.5, 49.5, 21, 381);
                x.fillStyle = '#000';
                for (let v = Math.ceil(vmin); v <= vmax; v++) {
                    const y = 430 - (v - vmin) / (vmax - vmin) * 380;
                    x.fillRect(601, Math.round(y) - 0.5, 4, 1);
                    ticks.push([v, {
                        x: 603,
                        y: y
                    }]);
                }
            }
            return {
                image: x.getImageData(0, 0, 700, 540),
                truth: truth,
                ticks: ticks,
                cw: cw,
                ch: ch
            };
        };
    },
    afterEach: function() {
        wpd.appData.reset();
    }
});

QUnit.test("Color bar: values from two ticks beside it, linear and horizontal, ambiguity", function(assert) {
    const hm = this.heatmap(this.maps.viridis, 6, 8, -2, 6);
    const [a, b] = [hm.ticks[1], hm.ticks[hm.ticks.length - 2]];
    const bar = wpd.heatmapFinder.colorBar(hm.image, a[1], b[1], a[0], b[0]);
    assert.ok(bar != null, 'bar found');
    assert.ok(Math.abs(bar.ends[0].x - 590) < 1.5, `on the bar's middle: x ${bar.ends[0].x}`);
    // followed to both ends (y 430 and 50)
    const ys = bar.ends.map(e => e.y).sort((p, q) => p - q);
    assert.ok(Math.abs(ys[0] - 50) < 2 && Math.abs(ys[1] - 430) < 2, `ends ${ys.map(v => v.toFixed(1))}`);
    assert.equal(bar.ambiguous, null);
    // every color of the map reads back as its value
    let worst = 0;
    for (let t = 0.02; t < 1; t += 0.05) {
        const v = wpd.heatmapFinder.valueOf(bar, wpd.heatmapFinder.oklab(...this.maps.viridis(t)));
        worst = Math.max(worst, Math.abs(v.value - (-2 + 8 * t)) / 8);
    }
    assert.ok(worst < 0.01, `within ${(100 * worst).toFixed(2)}% of the range`);

    // horizontal, diverging (paper-colored middle)
    const h = this.heatmap(this.maps.rdbu, 4, 5, 0, 4, {
        horizontal: true
    });
    const hb = wpd.heatmapFinder.colorBar(h.image, h.ticks[0][1], h.ticks[4][1], 0, 4);
    assert.ok(hb != null && Math.abs(hb.ends[0].y - 480) < 1.5, 'horizontal bar found');
    const mid = wpd.heatmapFinder.valueOf(hb, wpd.heatmapFinder.oklab(...this.maps.rdbu(0.5)));
    assert.ok(Math.abs(mid.value - 2) < 0.05, `white middle: ${mid.value}`);

    // a map that comes back to its first color is flagged
    const c = this.heatmap(this.maps.hsv, 3, 3, 0, 10);
    const cb = wpd.heatmapFinder.colorBar(c.image, c.ticks[0][1], c.ticks[10][1], 0, 10);
    assert.ok(cb != null && cb.ambiguous != null, `ambiguous: ${cb && cb.ambiguous}`);
    // bad input
    assert.equal(wpd.heatmapFinder.colorBar(hm.image, a[1], b[1], 1, 1), null);
    assert.equal(wpd.heatmapFinder.colorBar(hm.image, a[1], b[1], 0, 1, {
        log: true
    }), null);
});

QUnit.test("Cells: the region, the grid (gaps, numbers in cells) and every value", function(assert) {
    for (const [name, opts] of [
            ['plain', {}],
            ['gaps', {
                gap: 2
            }],
            ['numbers', {
                numbers: true
            }]
        ]) {
        const rows = 7,
            cols = 9;
        const hm = this.heatmap(this.maps.viridis, rows, cols, 0, 5, opts);
        const bar = wpd.heatmapFinder.colorBar(hm.image, hm.ticks[0][1], hm.ticks[5][1], 0, 5);
        const box = wpd.heatmapFinder.region(hm.image, bar);
        assert.ok(box && Math.abs(box.x0 - 70) <= 3 && Math.abs(box.x1 - 530) <= 3 && Math.abs(box.y0 - 50) <= 3 && Math.abs(box.y1 - 430) <= 3,
            `${name}: region ${JSON.stringify(box)}`);
        const res = wpd.heatmapFinder.cells(hm.image, bar, box);
        assert.deepEqual([res.grid.rows, res.grid.cols], [rows, cols], `${name}: grid`);
        let worst = 0,
            off = 0,
            found = 0;
        for (const t of hm.truth) {
            const c = res.cells.find(cc => cc.row === t.row && cc.col === t.col);
            if (c) {
                found++;
                worst = Math.max(worst, Math.abs(c.value - t.v) / 5);
                off = Math.max(off, Math.hypot(c.x - t.x, c.y - t.y));
            }
        }
        assert.equal(found, rows * cols, `${name}: every cell`);
        assert.ok(worst < 0.01, `${name}: values within ${(100 * worst).toFixed(2)}%`);
        assert.ok(off < 1.5, `${name}: centers within ${off.toFixed(2)} px`);
    }
});

QUnit.test("Heatmap algorithm: points with value/row/col, save and load, matrix export", function(assert) {
    const hm = this.heatmap(this.maps.viridis, 3, 4, 0, 10);
    // x 0..4 over px 70..530, y 0..3 over px 430..50: cell (r, c) at x
    // c + 0.5, y 2.5 - r
    const cal = new wpd.Calibration(2);
    cal.addPoint(70, 430, "0", "0");
    cal.addPoint(530, 430, "4", "0");
    cal.addPoint(70, 430, "0", "0");
    cal.addPoint(70, 50, "0", "3");
    const axes = new wpd.XYAxes();
    axes.calibrate(cal, false, false);
    const plotData = wpd.appData.getPlotData();
    plotData.addAxes(axes, false);
    const ds = new wpd.Dataset();
    ds.name = 'grid';
    plotData.addDataset(ds);
    plotData.setAxesForDataset(ds, axes);

    const ad = plotData.getAutoDetectionDataForDataset(ds);
    const algo = new wpd.HeatmapAlgo();
    ad.algorithm = algo;
    // no color bar yet
    algo.run(ad, ds, axes, hm.image);
    assert.equal(algo.lastResult.error, 'no-bar');
    algo.setColorBar({
        p1: hm.ticks[1][1],
        p2: hm.ticks[9][1],
        v1: '1',
        v2: '9'
    });
    algo.run(ad, ds, axes, hm.image);
    assert.equal(algo.lastResult.cells, 12);
    assert.deepEqual(ds.getMetadataKeys(), ['value', 'row', 'col']);
    let worst = 0;
    for (let i = 0; i < ds.getCount(); i++) {
        const p = ds.getPixel(i);
        const t = hm.truth.find(tt => tt.row === p.metadata.row && tt.col === p.metadata.col);
        worst = Math.max(worst, Math.abs(p.metadata.value - t.v) / 10);
        const [x, y] = axes.pixelToData(p.x, p.y);
        assert.ok(Math.abs(x - (t.col + 0.5)) < 0.02 && Math.abs(y - (2.5 - t.row)) < 0.02, `cell ${t.row},${t.col} at ${x.toFixed(2)}, ${y.toFixed(2)}`);
    }
    assert.ok(worst < 0.01, `values within ${(100 * worst).toFixed(2)}%`);

    // the export: the cells and the matrix (rows top to bottom)
    const tables = wpd.dataExport.getDatasetTables();
    const matrix = tables.find(t => t.name === 'grid matrix');
    assert.ok(matrix != null, 'matrix table');
    assert.deepEqual(matrix.headers.slice(1).map(Number), [0.5, 1.5, 2.5, 3.5].map(v => matrix.headers.slice(1).map(Number).find(h => Math.abs(h - v) < 0.02)));
    assert.equal(matrix.rows.length, 3);
    assert.ok(Math.abs(matrix.rows[0][0] - 2.5) < 0.02 && Math.abs(matrix.rows[2][0] - 0.5) < 0.02, 'Y down the side');
    const t01 = hm.truth.find(tt => tt.row === 0 && tt.col === 1);
    assert.ok(Math.abs(matrix.rows[0][2] - t01.v) < 0.1, 'cell value in place');

    // saved and loaded with the color bar
    const saved = ad.serialize();
    const back = new wpd.AutoDetectionData();
    back.deserialize(saved);
    assert.ok(back.algorithm instanceof wpd.HeatmapAlgo);
    assert.deepEqual(back.algorithm.getColorBar(), algo.getColorBar());
    assert.equal(back.algorithm.getParams().cell, 'auto');
});

QUnit.test("Color bar found by itself: vertical and horizontal, its ticks, labels; none in a plain chart", function(assert) {
    const hm = this.heatmap(this.maps.viridis, 6, 8, -2, 6);
    const f = wpd.heatmapFinder.findColorBar(hm.image);
    assert.equal(f.orientation, 'vertical', 'vertical');
    assert.equal(f.side, 'right', 'ticks on the right');
    assert.equal(f.width, 20, 'width');
    assert.equal(f.ticks.length, hm.ticks.length, 'every tick');
    f.ticks.forEach((t, k) => assert.ok(Math.abs(t.y - hm.ticks[k][1].y) < 0.6, 'tick ' + k + ' at ' + t.y));
    assert.ok(Math.abs(f.p1.y - 430) < 0.6 && Math.abs(f.p2.y - 50) < 0.6, 'p1 at the bottom, p2 at the top');
    assert.ok(Math.abs(f.p1.x - 590) < 0.6, 'on the middle line');
    assert.ok(Math.abs(f.ends[0].y - 430) < 1 && Math.abs(f.ends[1].y - 50) < 1, 'ends');

    // horizontal, no outline, labels under some ticks: the outermost labeled
    const h = this.heatmap(this.maps.rdbu, 4, 6, 0, 8, {
        horizontal: true
    });
    const c = document.createElement('canvas');
    c.width = 700;
    c.height = 540;
    const ctx = c.getContext('2d');
    ctx.putImageData(h.image, 0, 0);
    ctx.fillStyle = '#000';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const v of [1, 4, 7]) {
        ctx.fillText(String(v), 100 + v * 50, 500);
    }
    const g = wpd.heatmapFinder.findColorBar(ctx.getImageData(0, 0, 700, 540));
    assert.equal(g.orientation, 'horizontal', 'horizontal');
    assert.equal(g.side, 'bottom', 'ticks below');
    assert.equal(g.ticks.filter(t => t.label).length, 3, 'three labeled ticks');
    assert.ok(Math.abs(g.p1.x - 150) < 0.6 && Math.abs(g.p2.x - 450) < 0.6, 'the ticks of 1 and 7: ' + g.p1.x + ', ' + g.p2.x);
    assert.ok(Math.abs(g.p1.y - 480) < 0.6, 'on the middle line');

    // a line chart: no bar
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 700, 540);
    ctx.strokeStyle = '#000';
    ctx.strokeRect(60.5, 40.5, 500, 400);
    ctx.strokeStyle = '#1f77b4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 60; x <= 560; x += 5) {
        ctx.lineTo(x, 240 + 150 * Math.sin(x / 50));
    }
    ctx.stroke();
    assert.equal(wpd.heatmapFinder.findColorBar(ctx.getImageData(0, 0, 700, 540)), null, 'no bar in a line chart');
});
