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

QUnit.module("Image cleaning tests");

function cleanImage(w, h, rgb) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const c = rgb(x, y);
            data.set([c[0], c[1], c[2], 255], 4 * (y * w + x));
        }
    }
    return {
        width: w,
        height: h,
        data: data
    };
}

function px(img, x, y) {
    const k = 4 * (y * img.width + x);
    return [img.data[k], img.data[k + 1], img.data[k + 2]];
}

QUnit.test("box blur, Gaussian blur and running extrema", function(assert) {
    const C = wpd.imageCleaning;
    const w = 9,
        h = 1;
    const impulse = new Float32Array(w);
    impulse[4] = 9;
    const b = C.boxBlur(impulse, w, h, 1);
    assert.deepEqual(Array.from(b), [0, 0, 0, 3, 3, 3, 0, 0, 0]);
    // the sum is kept away from the edges
    const big = new Float32Array(41 * 41);
    big[20 * 41 + 20] = 1000;
    const g = C.gaussianBlur(big, 41, 41, 2);
    assert.ok(Math.abs(g.reduce((s, v) => s + v, 0) - 1000) < 1e-3, "Gaussian keeps the total");
    // variance about sigma^2 = 4 along x
    let v = 0,
        tot = 0;
    for (let x = 0; x < 41; x++) {
        let col = 0;
        for (let y = 0; y < 41; y++) col += g[y * 41 + x];
        v += col * (x - 20) * (x - 20);
        tot += col;
    }
    assert.ok(Math.abs(v / tot - 4) < 0.7, "variance " + v / tot);

    const line = Float32Array.from([5, 1, 7, 2, 2, 9, 0, 3]);
    assert.deepEqual(Array.from(C.extremum(line, 8, 1, 1, true)), [5, 7, 7, 7, 9, 9, 9, 3]);
    assert.deepEqual(Array.from(C.extremum(line, 8, 1, 1, false)), [1, 1, 1, 2, 2, 0, 0, 0]);
});

QUnit.test("flatten: uneven lighting becomes even, ink stays dark", function(assert) {
    const C = wpd.imageCleaning;
    // paper lit from the left (255 down to 140), with a dark 3-px line at y = 40
    const img = cleanImage(200, 80, (x, y) => {
        const light = 255 - 115 * x / 199;
        const ink = y >= 39 && y <= 41 ? 0.2 : 1;
        return [light * ink, light * ink, light * ink];
    });
    const out = C.flatten(img, {
        radius: 20
    });
    const paper = [5, 60, 100, 150, 195].map(x => px(out, x, 10)[0]);
    for (const v of paper) {
        assert.ok(v >= 245, "paper is white: " + paper);
    }
    const ink = [5, 100, 195].map(x => px(out, x, 40)[0]);
    for (const v of ink) {
        assert.ok(v >= 40 && v <= 62, "ink is 20% of the paper everywhere: " + ink);
    }
    // a dark background: the local level is subtracted
    const dark = cleanImage(100, 40, (x, y) => (y === 20 ? [200, 200, 200] : [20 + x, 20 + x, 20 + x]));
    const d = C.flatten(dark, {
        radius: 10,
        background: 'dark'
    });
    assert.ok(px(d, 90, 5)[0] <= 3, "background goes to black");
    assert.ok(px(d, 90, 20)[0] >= 70, "the line stays bright");
});

QUnit.test("median removes salt and pepper, keeps edges", function(assert) {
    const C = wpd.imageCleaning;
    const img = cleanImage(20, 20, (x, y) => {
        if ((x * 7 + y * 13) % 17 === 0) return [0, 0, 0]; // pepper
        return x < 10 ? [255, 255, 255] : [100, 100, 100];
    });
    const out = C.median(img, {
        radius: 1
    });
    let pepper = 0;
    for (let y = 1; y < 19; y++) {
        for (let x = 1; x < 19; x++) {
            if (px(out, x, y)[0] === 0) pepper++;
        }
    }
    assert.equal(pepper, 0, "no isolated dark pixels left");
    assert.deepEqual(px(out, 9, 5), [255, 255, 255], "edge kept");
    assert.deepEqual(px(out, 10, 5), [100, 100, 100], "edge kept");
});

QUnit.test("median matches a sort of each window", function(assert) {
    const C = wpd.imageCleaning;
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) % 256;
    const img = cleanImage(13, 9, () => [rnd(), rnd(), rnd()]);
    for (const r of [1, 2]) {
        const out = C.median(img, {
            radius: r
        });
        let bad = 0;
        for (let y = 0; y < 9; y++) {
            for (let x = 0; x < 13; x++) {
                for (let c = 0; c < 3; c++) {
                    const vals = [];
                    for (let dy = -r; dy <= r; dy++) {
                        for (let dx = -r; dx <= r; dx++) {
                            vals.push(px(img, Math.min(12, Math.max(0, x + dx)), Math.min(8, Math.max(0, y + dy)))[c]);
                        }
                    }
                    vals.sort((a, b) => a - b);
                    if (px(out, x, y)[c] !== vals[vals.length >> 1]) bad++;
                }
            }
        }
        assert.equal(bad, 0, "radius " + r);
    }
});

QUnit.test("sharpen raises edge contrast", function(assert) {
    const C = wpd.imageCleaning;
    const img = cleanImage(30, 5, (x) => (x < 15 ? [80, 80, 80] : [180, 180, 180]));
    const out = C.sharpen(img, {
        amount: 1,
        radius: 1
    });
    assert.ok(px(out, 14, 2)[0] < 80, "dark side undershoots");
    assert.ok(px(out, 15, 2)[0] > 180, "light side overshoots");
    assert.deepEqual(px(out, 3, 2), [80, 80, 80], "flat areas unchanged");
});

QUnit.test("threshold: global and adaptive", function(assert) {
    const C = wpd.imageCleaning;
    // text-like dark marks on paper shaded from 250 (left) to 90 (right)
    const img = cleanImage(240, 40, (x, y) => {
        const paper = 250 - 160 * x / 239;
        const mark = (x % 20 >= 8 && x % 20 < 12 && y > 10 && y < 30);
        const v = mark ? paper * 0.35 : paper;
        return [v, v, v];
    });
    const global = C.threshold(img, {
        method: 'otsu'
    });
    assert.deepEqual(px(global, 230, 5), [0, 0, 0], "one level turns the shaded paper black");
    const adaptive = C.threshold(img, {
        method: 'adaptive',
        window: 31
    });
    let wrong = 0;
    for (let x = 0; x < 240; x++) {
        for (const y of [5, 20]) {
            const mark = (x % 20 >= 8 && x % 20 < 12 && y > 10 && y < 30);
            if ((px(adaptive, x, y)[0] === 0) !== mark) wrong++;
        }
    }
    assert.ok(wrong <= 4, "adaptive: paper white and marks black everywhere (" + wrong + " wrong)");
    const fixed = C.threshold(img, {
        level: 30
    });
    assert.deepEqual(px(fixed, 10, 20), [255, 255, 255], "a set level");
});

QUnit.test("palette, posterize, remove color, erase", function(assert) {
    const C = wpd.imageCleaning;
    // white paper, a red and a blue curve with JPEG-like fringes
    const img = cleanImage(60, 60, (x, y) => {
        if (y === 20) return [220, 30, 40];
        if (y === 21) return [235, 140, 140]; // fringe
        if (y === 40) return [30, 40, 210];
        if (y === 41) return [100, 105, 225]; // fringe
        return [255, 255, 255];
    });
    // five groups: paper, two curves, two fringes
    const pal = C.palette(img, 5);
    assert.equal(pal.length, 5);
    assert.deepEqual(pal[0], [255, 255, 255], "paper first");
    for (const c of [
            [220, 30, 40],
            [30, 40, 210],
            [235, 140, 140],
            [100, 105, 225]
        ]) {
        assert.ok(pal.some(q => q.join() === c.join()), "has " + c);
    }
    // three colors: the fringes join the nearest groups
    assert.equal(C.palette(img, 3).length, 3);
    const post = C.posterize(img, {
        palette: [
            [255, 255, 255],
            [220, 30, 40],
            [30, 40, 210]
        ]
    });
    assert.deepEqual(px(post, 5, 21), [220, 30, 40], "fringe joins the red curve");
    assert.deepEqual(px(post, 5, 41), [30, 40, 210], "fringe joins the blue curve");
    assert.deepEqual(px(post, 5, 5), [255, 255, 255]);

    const noRed = C.removeColor(img, {
        color: [220, 30, 40],
        tolerance: 20,
        fill: [255, 255, 255]
    });
    assert.deepEqual(px(noRed, 5, 20), [255, 255, 255], "red removed");
    assert.deepEqual(px(noRed, 5, 40), [30, 40, 210], "blue kept");

    assert.deepEqual(C.surroundingColor(img, 10, 18, 5, 5), [255, 255, 255], "paper around it");
    const erased = C.erase(img, {
        x: 10,
        y: 18,
        width: 5,
        height: 5,
        fill: [255, 255, 255]
    });
    assert.deepEqual(px(erased, 12, 20), [255, 255, 255], "inside erased");
    assert.deepEqual(px(erased, 9, 20), [220, 30, 40], "outside kept");
    assert.equal(C.hex([255, 16, 0]), '#ff1000');
});

QUnit.test("cleaning ops in the pipeline are pixel ops", function(assert) {
    const P = wpd.imagePipeline;
    for (const type of ['flatten', 'median', 'sharpen', 'threshold', 'posterize', 'removeColor', 'erase']) {
        assert.notOk(P.isGeometric({
            type: type
        }), type);
    }
    const img = cleanImage(10, 10, () => [200, 200, 200]);
    const out = P.renderOps(img, [{
        type: 'erase',
        x: 2,
        y: 2,
        width: 3,
        height: 3,
        fill: [0, 0, 0]
    }, {
        type: 'threshold',
        method: 'otsu'
    }]);
    assert.deepEqual(px(out, 3, 3), [0, 0, 0]);
    assert.deepEqual(px(out, 8, 8), [255, 255, 255]);
    assert.equal(P.describeOp({
        type: 'removeColor',
        color: [255, 0, 0],
        tolerance: 30
    }), 'remove color #ff0000 (tolerance 30)');
});

QUnit.test("3 x 3 median and box blur are the straightforward ones, bit for bit", function(assert) {
    let seed = 9;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    // the 3 x 3 median: the nine values (edges clamped) sorted
    const median3 = (img) => {
        const w = img.width,
            h = img.height,
            s = img.data;
        const o = new Uint8ClampedArray(w * h * 4);
        const cl = (v, n) => Math.min(n - 1, Math.max(0, v));
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                for (let c = 0; c < 3; c++) {
                    const v = [];
                    for (let dy = -1; dy <= 1; dy++) {
                        for (let dx = -1; dx <= 1; dx++) {
                            v.push(s[4 * (cl(y + dy, h) * w + cl(x + dx, w)) + c]);
                        }
                    }
                    o[4 * (y * w + x) + c] = v.sort((a, b) => a - b)[4];
                }
                o[4 * (y * w + x) + 3] = s[4 * (y * w + x) + 3];
            }
        }
        return o;
    };
    // the box blur as first written: a running sum along each line, every
    // sample read through a clamping at()
    const boxBlur = (src, w, h, r) => {
        const tmp = new Float32Array(w * h),
            out = new Float32Array(w * h);
        const pass = (input, output, len, count, stride, step) => {
            const norm = 1 / (2 * r + 1);
            for (let l = 0; l < count; l++) {
                const base = l * stride;
                const at = (k) => input[base + Math.min(len - 1, Math.max(0, k)) * step];
                let sum = 0;
                for (let k = -r; k <= r; k++) {
                    sum += at(k);
                }
                for (let k = 0; k < len; k++) {
                    output[base + k * step] = sum * norm;
                    sum += at(k + r + 1) - at(k - r);
                }
            }
        };
        pass(src, tmp, w, h, w, 1);
        pass(tmp, out, h, w, 1, w);
        return out;
    };
    for (const [w, h] of [
            [1, 1],
            [1, 7],
            [9, 1],
            [2, 3],
            [37, 23]
        ]) {
        // few levels, so values repeat
        const img = cleanImage(w, h, () => [0, 1, 2].map(() => Math.floor(rnd() * 6) * 50));
        const got = wpd.imageCleaning.median(img, {}).data;
        const want = median3(img);
        assert.ok(got.every((v, i) => v === want[i]), `median ${w}×${h}`);
        const f = new Float32Array(w * h).map(() => rnd() * 255);
        for (const r of [1, 2, 5, 40]) {
            const a = wpd.imageCleaning.boxBlur(f, w, h, r),
                b = boxBlur(f, w, h, r);
            assert.ok(a.every((v, i) => Object.is(v, b[i])), `box blur ${w}×${h}, r ${r}`);
        }
    }
});
