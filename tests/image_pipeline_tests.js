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

QUnit.module("Image pipeline tests");

const P = () => wpd.imagePipeline;

// width x height image filled by fn(x, y) -> [r, g, b, a]
function makeImage(width, height, fn) {
    const img = wpd.imagePipeline.createImageData(width, height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            img.data.set(fn(x, y), (y * width + x) * 4);
        }
    }
    return img;
}

function pixel(img, x, y) {
    const i = (y * img.width + x) * 4;
    return Array.from(img.data.slice(i, i + 4));
}

// white image with dark horizontal and vertical lines (a framed chart)
function chartImage(width, height) {
    return makeImage(width, height, (x, y) => {
        const inX = x >= 40 && x <= width - 40,
            inY = y >= 40 && y <= height - 40;
        const onH = inX && (y === 40 || y === height - 40 || (y - 40) % 50 === 0);
        const onV = inY && (x === 40 || x === width - 40 || (x - 40) % 60 === 0);
        return onH || onV ? [0, 0, 0, 255] : [255, 255, 255, 255];
    });
}

function closeTo(assert, actual, expected, tol, msg) {
    assert.true(Math.abs(actual - expected) <= tol, `${msg}: ${actual} ~ ${expected}`);
}

QUnit.test("crop copies the region and maps coordinates", (assert) => {
    const img = makeImage(10, 8, (x, y) => [x, y, 0, 255]);
    const op = {
        type: 'crop',
        x: 3,
        y: 2,
        width: 4,
        height: 5
    };
    const out = P().applyOp(img, op);
    assert.equal(out.width, 4);
    assert.equal(out.height, 5);
    assert.deepEqual(pixel(out, 0, 0), [3, 2, 0, 255], "top-left");
    assert.deepEqual(pixel(out, 3, 4), [6, 6, 0, 255], "bottom-right");
    const g = P().opGeometry(op, 10, 8);
    assert.deepEqual(g.forward(3.5, 2.5), {
        x: 0.5,
        y: 0.5
    });
    assert.deepEqual(g.inverse(0.5, 0.5), {
        x: 3.5,
        y: 2.5
    });
});

QUnit.test("crop outside the image is white", (assert) => {
    const img = makeImage(4, 4, () => [0, 0, 0, 255]);
    const out = P().applyOp(img, {
        type: 'crop',
        x: 2,
        y: 2,
        width: 4,
        height: 4
    });
    assert.deepEqual(pixel(out, 0, 0), [0, 0, 0, 255]);
    assert.deepEqual(pixel(out, 3, 3), [255, 255, 255, 255]);
});

QUnit.test("flip moves pixels and coordinates", (assert) => {
    const img = makeImage(5, 3, (x, y) => [x, y, 0, 255]);
    const h = P().applyOp(img, {
        type: 'flip',
        axis: 'h'
    });
    assert.deepEqual(pixel(h, 0, 1), [4, 1, 0, 255], "horizontal");
    const v = P().applyOp(img, {
        type: 'flip',
        axis: 'v'
    });
    assert.deepEqual(pixel(v, 1, 0), [1, 2, 0, 255], "vertical");
    const g = P().opGeometry({
        type: 'flip',
        axis: 'h'
    }, 5, 3);
    assert.deepEqual(g.forward(0.5, 1.5), {
        x: 4.5,
        y: 1.5
    });
});

QUnit.test("90 degree rotation is exact", (assert) => {
    const img = makeImage(6, 4, (x, y) => [x * 10, y * 10, 0, 255]);
    const op = {
        type: 'rotate',
        degrees: 90
    };
    const out = P().applyOp(img, op);
    assert.equal(out.width, 4, "width and height swap");
    assert.equal(out.height, 6);
    const g = P().opGeometry(op, 6, 4);
    // every source pixel lands exactly on the pixel the geometry says
    for (const [x, y] of [
            [0, 0],
            [5, 0],
            [2, 3],
            [5, 3]
        ]) {
        const q = g.forward(x + 0.5, y + 0.5);
        assert.deepEqual(pixel(out, Math.floor(q.x), Math.floor(q.y)), pixel(img, x, y), `pixel ${x},${y}`);
    }
    // clockwise on screen: the top-left corner goes to the top-right
    const tl = g.forward(0, 0);
    closeTo(assert, tl.x, 4, 1e-9, "top-left x");
    closeTo(assert, tl.y, 0, 1e-9, "top-left y");
});

QUnit.test("arbitrary rotation expands the canvas and round-trips", (assert) => {
    const op = {
        type: 'rotate',
        degrees: 30
    };
    const g = P().opGeometry(op, 200, 100);
    const c = Math.cos(Math.PI / 6),
        s = Math.sin(Math.PI / 6);
    assert.equal(g.width, Math.ceil(200 * c + 100 * s - 1e-6));
    assert.equal(g.height, Math.ceil(200 * s + 100 * c - 1e-6));
    const p = g.inverse(...Object.values(g.forward(37.25, 81.5)));
    closeTo(assert, p.x, 37.25, 1e-9, "x");
    closeTo(assert, p.y, 81.5, 1e-9, "y");
});

QUnit.test("homography maps the four corners", (assert) => {
    const src = [
        [10, 20],
        [190, 5],
        [200, 150],
        [0, 140]
    ];
    const dst = [
        [0, 0],
        [100, 0],
        [100, 80],
        [0, 80]
    ];
    const H = P().solveHomography(src, dst);
    for (let k = 0; k < 4; k++) {
        const q = P().applyHomography(H, src[k][0], src[k][1]);
        closeTo(assert, q.x, dst[k][0], 1e-9, `corner ${k} x`);
        closeTo(assert, q.y, dst[k][1], 1e-9, `corner ${k} y`);
    }
    const Hi = P().invert3(H);
    const back = P().applyHomography(Hi, 50, 40);
    const fwd = P().applyHomography(H, back.x, back.y);
    closeTo(assert, fwd.x, 50, 1e-9, "inverse x");
    closeTo(assert, fwd.y, 40, 1e-9, "inverse y");
    assert.equal(P().solveHomography([
        [0, 0],
        [1, 1],
        [2, 2],
        [3, 3]
    ], dst), null, "collinear points have no solution");
});

QUnit.test("perspective straightens a skewed rectangle", (assert) => {
    // a black quad on white; after correction the whole output is black
    const corners = [
        [20, 10],
        [80, 20],
        [75, 70],
        [15, 60]
    ];
    const H = P().solveHomography(corners, [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1]
    ]);
    const img = makeImage(100, 80, (x, y) => {
        const q = P().applyHomography(H, x + 0.5, y + 0.5);
        const inside = q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1;
        return inside ? [0, 0, 0, 255] : [255, 255, 255, 255];
    });
    const size = P().perspectiveOutputSize(corners);
    const out = P().applyOp(img, {
        type: 'perspective',
        corners: corners,
        width: size.width,
        height: size.height
    });
    let dark = 0;
    for (let y = 2; y < out.height - 2; y++) {
        for (let x = 2; x < out.width - 2; x++) {
            dark += pixel(out, x, y)[0] < 128 ? 1 : 0;
        }
    }
    assert.equal(dark, (out.width - 4) * (out.height - 4), "interior is all inside the quad");
});

QUnit.test("resample keeps flat color and scales coordinates", (assert) => {
    const img = makeImage(7, 5, () => [40, 120, 200, 255]);
    for (const method of ['nearest', 'bilinear', 'bicubic', 'lanczos']) {
        const out = P().applyOp(img, {
            type: 'resample',
            scale: 2.5,
            method: method
        });
        assert.equal(out.width, 18, method + " width");
        assert.equal(out.height, 13, method + " height");
        assert.deepEqual(pixel(out, 9, 6), [40, 120, 200, 255], method + " color");
    }
    const g = P().opGeometry({
        type: 'resample',
        scale: 2
    }, 7, 5);
    assert.deepEqual(g.forward(3.5, 2.5), {
        x: 7,
        y: 5
    });
});

QUnit.test("composed geometry round-trips through every op type", (assert) => {
    const ops = [{
        type: 'rotate',
        degrees: 17
    }, {
        type: 'crop',
        x: 10,
        y: 5,
        width: 200,
        height: 150
    }, {
        type: 'flip',
        axis: 'h'
    }, {
        type: 'resample',
        scale: 1.7,
        method: 'lanczos'
    }, {
        type: 'perspective',
        corners: [
            [5, 7],
            [330, 3],
            [340, 250],
            [2, 240]
        ],
        width: 320,
        height: 240
    }];
    const g = P().composeGeometry(ops, 400, 300);
    assert.equal(g.width, 320);
    assert.equal(g.height, 240);
    let maxErr = 0;
    for (let k = 0; k < 50; k++) {
        const x = (k * 37) % 400 + 0.3,
            y = (k * 53) % 300 + 0.7;
        const f = g.forward(x, y);
        const b = g.inverse(f.x, f.y);
        maxErr = Math.max(maxErr, Math.hypot(b.x - x, b.y - y));
    }
    assert.true(maxErr < 1e-8, "max round-trip error " + maxErr);
});

QUnit.test("renderOps cache reruns only the ops after a change", (assert) => {
    const img = chartImage(120, 100);
    const cache = {};
    const ops = [{
        type: 'flip',
        axis: 'h'
    }, {
        type: 'crop',
        x: 0,
        y: 0,
        width: 60,
        height: 50
    }];
    const a = P().renderOps(img, ops, cache);
    const flipped = cache.images[0];
    const b = P().renderOps(img, [ops[0], {
        type: 'crop',
        x: 0,
        y: 0,
        width: 30,
        height: 50
    }], cache);
    assert.strictEqual(cache.images[0], flipped, "first op reused");
    assert.equal(a.width, 60);
    assert.equal(b.width, 30);
    const c = P().renderOps(img, [], cache);
    assert.strictEqual(c, img, "no ops returns the source");
});

QUnit.test("renderOps cache keeps a bounded number of images", (assert) => {
    const img = chartImage(60, 40);
    const cache = {};
    const ops = [];
    for (let k = 0; k < 12; k++) {
        ops.push({
            type: 'flip',
            axis: k % 2 ? 'h' : 'v'
        });
    }
    const full = P().renderOps(img, ops, cache);
    const kept = cache.images.filter((im) => im != null).length;
    assert.true(kept <= 5, "images kept: " + kept);
    assert.strictEqual(cache.images[11], full, "the last result is kept");
    assert.deepEqual(Array.from(full.data), Array.from(P().renderOps(img, ops).data), "same as without a cache");
    // a preview of one more op, then back: nothing rerun
    const before = cache.applied;
    const more = ops.concat([{
        type: 'flip',
        axis: 'h'
    }]);
    P().renderOps(img, more, cache);
    assert.equal(cache.applied, before + 1, "the preview runs one op");
    assert.strictEqual(P().renderOps(img, ops, cache), full, "the recorded image is still cached");
    assert.equal(cache.applied, before + 1, "nothing rerun");
    P().renderOps(img, more, cache);
    assert.equal(cache.applied, before + 2, "previewing again runs the op again (one image kept past the edits)");
    // undoing ops reruns only from the nearest image kept
    const undone = P().renderOps(img, ops.slice(0, 6), cache);
    assert.deepEqual(Array.from(undone.data), Array.from(P().renderOps(img, ops.slice(0, 6)).data), "undo gives the same image");
});

QUnit.test("render keeps the last grid removal and tone result", (assert) => {
    const img = chartImage(40, 30);
    const cache = {};
    const edits = {
        ops: [],
        grid: {
            pixels: wpd.rle.encode([0, 1, 2]),
            fill: [255, 255, 255, 255]
        },
        adjust: Object.assign(P().defaultAdjust(), {
            invert: true
        })
    };
    const a = P().render(img, edits, cache);
    const b = P().render(img, JSON.parse(JSON.stringify(edits)), cache);
    assert.strictEqual(b.view, a.view, "same settings: the same image");
    const c = P().render(img, Object.assign({}, edits, {
        adjust: P().defaultAdjust()
    }), cache);
    assert.notStrictEqual(c.view, a.view, "other settings: rendered again");
    assert.equal(c.view.data[0], 255, "grid pixel painted");
});

QUnit.test("tone adjustment", (assert) => {
    const img = makeImage(2, 1, (x) => x === 0 ? [50, 100, 150, 255] : [200, 200, 200, 128]);
    assert.strictEqual(P().adjust(img, P().defaultAdjust()), img, "identity returns the input");
    const inv = P().adjust(img, {
        invert: true
    });
    assert.deepEqual(pixel(inv, 0, 0), [205, 155, 105, 255], "invert");
    assert.equal(pixel(inv, 1, 0)[3], 128, "alpha kept");
    const levels = P().adjust(img, {
        black: 50,
        white: 150
    });
    assert.deepEqual(pixel(levels, 0, 0), [0, 128, 255, 255], "levels stretch");
    const red = P().adjust(img, {
        channel: 'r'
    });
    assert.deepEqual(pixel(red, 0, 0), [50, 50, 50, 255], "red channel as gray");
    const dark = makeImage(1, 1, () => [20, 20, 60, 255]);
    const flipped = pixel(P().adjust(dark, {
        polarity: true
    }), 0, 0);
    assert.true(flipped[0] > 200 && flipped[2] > flipped[0], "dark-theme flip: light, still blue " + flipped);
    assert.equal(P().describeAdjust(null), null);
    assert.true(P().describeAdjust({
        invert: true,
        use: 'extract'
    }).indexOf('extraction') > 0);
});

QUnit.test("render separates the view and extraction images", (assert) => {
    const img = makeImage(3, 3, () => [10, 10, 10, 255]);
    const viewOnly = P().render(img, {
        ops: [],
        adjust: {
            invert: true,
            use: 'view'
        }
    });
    assert.deepEqual(pixel(viewOnly.view, 1, 1), [245, 245, 245, 255], "view is adjusted");
    assert.deepEqual(pixel(viewOnly.extract, 1, 1), [10, 10, 10, 255], "extraction is not");
    const both = P().render(img, {
        ops: [],
        adjust: {
            invert: true,
            use: 'extract'
        }
    });
    assert.strictEqual(both.extract, both.view, "extraction uses the adjusted image");
});

QUnit.test("grid removal paints pixels after the ops", (assert) => {
    const img = makeImage(4, 2, () => [0, 0, 0, 255]);
    const out = P().render(img, {
        ops: [{
            type: 'crop',
            x: 1,
            y: 0,
            width: 3,
            height: 2
        }],
        grid: {
            pixels: [
                [1, 2]
            ],
            fill: [255, 255, 255, 255]
        }
    });
    assert.deepEqual(pixel(out.extract, 0, 0), [0, 0, 0, 255]);
    assert.deepEqual(pixel(out.extract, 1, 0), [255, 255, 255, 255]);
    assert.deepEqual(pixel(out.extract, 2, 0), [255, 255, 255, 255]);
    assert.deepEqual(pixel(img, 1, 0), [0, 0, 0, 255], "source untouched");
});

QUnit.test("describeOp", (assert) => {
    assert.equal(P().describeOp({
        type: 'crop',
        x: 1,
        y: 2,
        width: 3,
        height: 4
    }), 'crop to 3×4 px at (1, 2)');
    assert.equal(P().describeOp({
        type: 'rotate',
        degrees: -2.345
    }), 'rotate 2.35° counter-clockwise');
    assert.equal(P().describeOp({
        type: 'flip',
        axis: 'v'
    }), 'flip vertically');
    assert.throws(() => P().applyOp(makeImage(1, 1, () => [0, 0, 0, 0]), {
        type: 'nope'
    }), /unknown image op/);
});

QUnit.test("estimateSkew finds the tilt of a rotated chart", (assert) => {
    const chart = chartImage(400, 300);
    for (const degrees of [3, -2.5, 0.7, -7]) {
        const rotated = P().applyOp(chart, {
            type: 'rotate',
            degrees: degrees
        });
        const est = P().estimateSkew(rotated);
        closeTo(assert, est.degrees, degrees, 0.05, "tilt " + degrees);
        assert.true(est.confidence > 1.5, "confident " + est.confidence);
    }
    const level = P().estimateSkew(chart);
    closeTo(assert, level.degrees, 0, 0.02, "level chart");
    const blank = P().estimateSkew(makeImage(50, 50, () => [255, 255, 255, 255]));
    assert.equal(blank.confidence, 0, "blank image: no estimate");
});
