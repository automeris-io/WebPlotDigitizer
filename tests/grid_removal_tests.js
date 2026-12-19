/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

QUnit.module("Grid removal tests");

// Images built pixel by pixel (no canvas, so no renderer differences): a
// 240 x 180 page of `paper`, a plot box 20..220 x 20..160 in black with
// grid lines every 25 px inside it.
function gridImage(opts) {
    const o = Object.assign({
        paper: [255, 255, 255],
        grid: [190, 190, 190],
        dash: 0,
        frame: true
    }, opts);
    const W = 240,
        H = 180;
    const data = new Uint8ClampedArray(W * H * 4);
    const set = (x, y, c) => {
        const k = (y * W + x) * 4;
        data[k] = c[0];
        data[k + 1] = c[1];
        data[k + 2] = c[2];
        data[k + 3] = 255;
    };
    const get = (x, y) => {
        const k = (y * W + x) * 4;
        return [data[k], data[k + 1], data[k + 2]];
    };
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            set(x, y, o.paper);
        }
    }
    const on = (t) => !o.dash || (t % (2 * o.dash)) < o.dash;
    const gridYs = [45, 70, 95, 120, 145],
        gridXs = [45, 70, 95, 120, 145, 170, 195];
    if (o.grid) {
        for (const y of gridYs) {
            for (let x = 21; x < 219; x++) {
                if (on(x)) {
                    set(x, y, o.grid);
                }
            }
        }
        for (const x of gridXs) {
            for (let y = 21; y < 159; y++) {
                if (on(y)) {
                    set(x, y, o.grid);
                }
            }
        }
    }
    if (o.frame) {
        for (let x = 19; x <= 220; x++) {
            set(x, 19, [0, 0, 0]);
            set(x, 20, [0, 0, 0]);
            set(x, 159, [0, 0, 0]);
            set(x, 160, [0, 0, 0]);
        }
        for (let y = 19; y <= 160; y++) {
            set(19, y, [0, 0, 0]);
            set(20, y, [0, 0, 0]);
            set(219, y, [0, 0, 0]);
            set(220, y, [0, 0, 0]);
        }
    }
    if (o.curve) {
        // a 2 px stroke from (30, 150) up to (210, 30)
        for (let x = 30; x <= 210; x++) {
            const y = Math.round(150 - (x - 30) * 120 / 180);
            set(x, y, o.curve);
            set(x, y + 1, o.curve);
        }
    }
    return {
        image: {
            data,
            width: W,
            height: H
        },
        get: (img, x, y) => {
            const k = (y * W + x) * 4;
            return [img.data[k], img.data[k + 1], img.data[k + 2]];
        },
        gridYs,
        gridXs,
        orig: get
    };
}

QUnit.test("detect: the grid lines, not the frame", function(assert) {
    const g = gridImage();
    const found = wpd.gridRemoval.detect(g.image);
    const hs = found.lines.filter((l) => l.horizontal).map((l) => l.c).sort((a, b) => a - b);
    const vs = found.lines.filter((l) => !l.horizontal).map((l) => l.c).sort((a, b) => a - b);
    assert.deepEqual(hs.map((c) => Math.round(c * 2) / 2), g.gridYs.map((y) => y + 0.5), "horizontal lines at their middles");
    assert.deepEqual(vs.map((c) => Math.round(c * 2) / 2), g.gridXs.map((x) => x + 0.5), "vertical lines at their middles");
    assert.ok(found.lines.every((l) => l.half < 1 && Math.abs(l.angle) < 0.05), "thin and level");
    assert.deepEqual(found.colors, [
        [190, 190, 190]
    ], "the grid's color");
    assert.deepEqual(found.paper, [255, 255, 255], "the paper");
});

QUnit.test("remove: paper back, curves kept and joined", function(assert) {
    // a red curve crosses the gray grid; a black curve crosses a black grid
    for (const [grid, curve] of [
            [
                [190, 190, 190],
                [220, 30, 30]
            ],
            [
                [0, 0, 0],
                [0, 0, 0]
            ]
        ]) {
        const g = gridImage({
            grid,
            curve
        });
        const out = wpd.gridRemoval.remove(g.image).image;
        let left = 0;
        for (const y of g.gridYs) {
            for (let x = 25; x < 215; x += 3) {
                const c = g.orig(x, y);
                const isCurve = c[0] === curve[0] && c[1] === curve[1] && Math.abs(y - Math.round(150 - (x - 30) * 120 / 180)) <= 1;
                if (!isCurve && g.get(out, x, y).join() !== '255,255,255') {
                    left++;
                }
            }
        }
        assert.equal(left, 0, grid.join() + ": the grid lines are paper again");
        // the curve where it crosses the line y = 95: x = 30 + (150 - 95) * 1.5
        const x = 30 + Math.round((150 - 95) * 1.5);
        assert.deepEqual(g.get(out, x, 95), curve, grid.join() + ": the curve is there at the crossing");
        assert.deepEqual(g.get(out, 19, 95), [0, 0, 0], grid.join() + ": the frame is kept");
    }
});

QUnit.test("thin dark lines at every phase; a straight curve beside them is kept", function(assert) {
    // 1 px black lines between pixel rows (anti-aliased over two of them,
    // each line at another phase: they look lighter or darker), a black
    // 2 px curve running flat across the plot off the grid's spacing, and a
    // black curve lying on a vertical line for a stretch
    const g = gridImage({
        grid: null
    });
    const W = g.image.width;
    const shade = (x, y, a) => {
        const k = (y * W + x) * 4;
        for (let ch = 0; ch < 3; ch++) {
            g.image.data[k + ch] = Math.min(g.image.data[k + ch], Math.round(255 * (1 - a)));
        }
    };
    const phases = [0, 0.25, 0.5, 0.75, 0.4, 0.6, 0.15];
    g.gridYs.forEach((y, i) => {
        for (let x = 21; x < 219; x++) {
            shade(x, y, 1 - phases[i]);
            shade(x, y + 1, phases[i]);
        }
    });
    g.gridXs.forEach((x, i) => {
        for (let y = 21; y < 159; y++) {
            shade(x, y, 1 - phases[i]);
            shade(x + 1, y, phases[i]);
        }
    });
    for (let x = 30; x < 215; x++) {
        shade(x, 152, 1);
        shade(x, 153, 1);
    }
    // along the line x = 120 from y = 50 to 70, a pixel to its left
    for (let y = 50; y <= 70; y++) {
        shade(119, y, 1);
    }
    const found = wpd.gridRemoval.detect(g.image);
    // (a line's middle: half a pixel past its first row, and its phase)
    const matches = (horizontal, at) => {
        const cs = found.lines.filter((l) => l.horizontal === horizontal).map((l) => l.c).sort((a, b) => a - b);
        return cs.length === at.length && cs.every((c, i) => Math.abs(c - (at[i] + 0.5 + phases[i])) <= 0.5);
    };
    assert.ok(matches(true, g.gridYs), "every horizontal line, not the flat curve");
    assert.ok(matches(false, g.gridXs), "every vertical line");
    assert.equal(found.colors.length, 1, "one grid color");
    const out = wpd.gridRemoval.remove(g.image).image;
    assert.ok(g.get(out, 100, 152)[0] < 60, "the flat curve is kept");
    assert.ok(g.get(out, 119, 60)[0] < 60, "the curve along the line is kept");
    assert.ok(g.get(out, 120, 100)[0] > 230 && g.get(out, 121, 100)[0] > 230, "the line is gone where nothing lies on it");
});

QUnit.test("dashed lines; a colored panel; nothing on a plot without a grid", function(assert) {
    let g = gridImage({
        dash: 3
    });
    let found = wpd.gridRemoval.detect(g.image);
    assert.equal(found.lines.length, 12, "dashed lines found");

    g = gridImage({
        paper: [235, 235, 235],
        grid: [255, 255, 255],
        frame: false
    });
    const out = wpd.gridRemoval.remove(g.image);
    assert.equal(out.found.lines.length, 12, "white lines on a gray panel found");
    assert.deepEqual(g.get(out.image, 100, 70), [235, 235, 235], "filled with the panel's gray");

    g = gridImage({
        grid: null,
        curve: [30, 30, 200]
    });
    found = wpd.gridRemoval.detect(g.image);
    assert.equal(found.lines.length, 0, "no grid, no lines");
});

QUnit.test("a given color and box; one direction only", function(assert) {
    const g = gridImage({
        curve: [190, 190, 190]
    });
    const found = wpd.gridRemoval.detect(g.image, {
        color: [190, 190, 190],
        box: {
            x0: 21,
            y0: 21,
            x1: 219,
            y1: 159
        },
        vertical: false
    });
    assert.ok(found.lines.length === 5 && found.lines.every((l) => l.horizontal), "the horizontal lines only");
    const [hs, vs] = wpd.gridRemoval.masks(240, 180, found);
    assert.ok(hs.size > 0 && vs.size === 0, "a mask of horizontal lines");
    assert.ok([...hs].every((i) => i % 240 >= 21 && i % 240 < 219), "inside the box");
});

QUnit.test("the pipeline replays the repair; older projects' fill still paints", function(assert) {
    const g = gridImage({
        curve: [220, 30, 30]
    });
    const found = wpd.gridRemoval.detect(g.image);
    const sets = wpd.gridRemoval.masks(240, 180, found);
    const enc = (s) => wpd.rle.encode([...s].sort((a, b) => a - b));
    const repaired = wpd.imagePipeline.applyOp(g.image, {
        type: 'paint',
        mode: 'repair',
        pixels: enc(sets[0]),
        pixels2: enc(sets[1]),
        colors: found.colors,
        paper: found.paper
    });
    const direct = wpd.gridRemoval.repair(g.image, sets, found);
    assert.deepEqual(Array.from(repaired.data), Array.from(direct.data), "the same as repairing directly");

    const painted = wpd.imagePipeline.applyOp(g.image, {
        type: 'paint',
        pixels: [
            [70 * 240 + 30, 5]
        ],
        fill: [0, 255, 0, 255]
    });
    assert.deepEqual(g.get(painted, 32, 70), [0, 255, 0], "a fill as before");
});
