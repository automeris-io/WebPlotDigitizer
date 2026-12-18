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

QUnit.module("Shared algorithm helpers");

// w x h RGBA image filled by paint(x, y) → [r, g, b, a] (default opaque white)
function helperImage(w, h, paint) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const c = (paint && paint(x, y)) || [255, 255, 255, 255];
            data.set([c[0], c[1], c[2], c[3] == null ? 255 : c[3]], 4 * (y * w + x));
        }
    }
    return {
        width: w,
        height: h,
        data: data
    };
}

QUnit.test("stats.median: odd, even, upper, empty, typed arrays", function(assert) {
    const S = wpd.stats;
    const v = [5, 1, 4, 2];
    assert.equal(S.median([3, 1, 2]), 2, "odd count");
    assert.equal(S.median(v), 3, "even count: mean of the middle two");
    assert.equal(S.median(v, {
        upper: true
    }), 4, "even count, upper middle");
    assert.deepEqual(v, [5, 1, 4, 2], "input left unsorted");
    assert.ok(Number.isNaN(S.median([])), "empty: NaN");
    assert.equal(S.median([], {
        empty: 0
    }), 0, "empty value given");
    assert.equal(S.median([], {
        empty: null
    }), null, "empty: null");
    assert.equal(S.median([], {
        empty: undefined
    }), undefined, "empty: undefined");
    assert.equal(S.median(new Float32Array([0.5, 2.5, 1.5])), 1.5, "typed array");
    assert.equal(S.median([10, -3, 7, 7]), 7, "duplicates");
});

QUnit.test("stats.quantile by rank", function(assert) {
    const S = wpd.stats;
    const v = [9, 1, 8, 2, 7, 3, 6, 4, 5, 0];
    assert.equal(S.quantile(v, 0), 0);
    assert.equal(S.quantile(v, 0.5), 5, "upper median");
    assert.equal(S.quantile(v, 0.9), 9);
    assert.equal(S.quantile(v, 1), 9, "clamped to the last");
    assert.ok(Number.isNaN(S.quantile([], 0.5)));
    assert.equal(S.quantile([], 0.5, {
        empty: -1
    }), -1);
});

QUnit.test("colorUtils.luma and rgbAt alpha policies", function(assert) {
    const C = wpd.colorUtils;
    assert.equal(C.luma(255, 255, 255), 255);
    assert.equal(C.luma(0, 0, 0), 0);
    assert.equal(C.luma(100, 50, 200), 0.299 * 100 + 0.587 * 50 + 0.114 * 200);
    const d = new Uint8ClampedArray([10, 20, 30, 0, 100, 100, 100, 51]);
    assert.deepEqual(C.rgbAt(d, 0, 'ignore'), [10, 20, 30]);
    assert.deepEqual(C.rgbAt(d, 0, 'clear-white'), [255, 255, 255]);
    assert.deepEqual(C.rgbAt(d, 4, 'clear-white'), [100, 100, 100], "only fully transparent pixels turn white");
    assert.deepEqual(C.rgbAt(d, 0, 'over-white'), [255, 255, 255]);
    const a = 51 / 255;
    assert.deepEqual(C.rgbAt(d, 4, 'over-white'), [100 * a + 255 * (1 - a), 100 * a + 255 * (1 - a), 100 * a + 255 * (1 - a)]);
});

QUnit.test("colorUtils.paperColor: border median, mode, window, area", function(assert) {
    const C = wpd.colorUtils;
    // light gray paper with a black frame 1 px in from the border and a
    // blue square in the middle
    const img = helperImage(20, 10, (x, y) => {
        if (x >= 8 && x < 12 && y >= 3 && y < 7) {
            return [0, 0, 255];
        }
        return [240, 240, 230];
    });
    assert.deepEqual(C.paperColor(img), [240, 240, 230], "border median");
    assert.deepEqual(C.paperColor(img, {
        method: 'mode'
    }), [244, 244, 228], "mode: the 5-bit bin's middle");
    assert.deepEqual(C.paperColor(img, {
        rect: [8, 3, 12, 7]
    }), [0, 0, 255], "the border of a window");
    assert.deepEqual(C.paperColor(img, {
        rect: [6, 1, 14, 9],
        area: true,
        method: 'mode'
    }), [244, 244, 228], "commonest color of an area");
    // a transparent border: white with 'clear-white' and 'over-white'
    const clear = helperImage(6, 6, (x, y) => x === 0 || y === 0 || x === 5 || y === 5 ? [0, 0, 0, 0] : [9, 9, 9]);
    assert.deepEqual(C.paperColor(clear), [0, 0, 0], "alpha ignored");
    assert.deepEqual(C.paperColor(clear, {
        alpha: 'clear-white'
    }), [255, 255, 255]);
    assert.deepEqual(C.paperColor(clear, {
        alpha: 'over-white'
    }), [255, 255, 255]);
    // even count: mean of the middle two, or the upper one
    const half = helperImage(4, 2, (x, y) => y === 0 ? [100, 100, 100] : [200, 200, 200]);
    assert.deepEqual(C.paperColor(half), [150, 150, 150]);
    assert.deepEqual(C.paperColor(half, {
        upper: true
    }), [200, 200, 200]);
});

QUnit.test("colorAnalyzer.rgbToOklab", function(assert) {
    const ok = wpd.colorAnalyzer.rgbToOklab;
    const white = ok(255, 255, 255),
        black = ok(0, 0, 0),
        red = ok(255, 0, 0);
    assert.ok(Math.abs(white[0] - 100) < 0.01 && Math.abs(white[1]) < 0.01 && Math.abs(white[2]) < 0.01, "white");
    assert.ok(Math.abs(black[0]) < 1e-9, "black");
    // reference OKLab of sRGB red: L 0.62796, a 0.22486, b 0.12585
    assert.ok(Math.abs(red[0] - 62.796) < 0.01 && Math.abs(red[1] - 22.486) < 0.01 && Math.abs(red[2] - 12.585) < 0.01, "red");
    assert.deepEqual(wpd.heatmapFinder.oklab(10, 200, 30), ok(10, 200, 30), "the heatmap finder uses it");
});

QUnit.test("vision.linearFit: weighted least squares", function(assert) {
    const V = wpd.vision;
    const f = V.linearFit([0, 1, 2, 3], [1, 3, 5, 7], null);
    assert.ok(Math.abs(f.slope - 2) < 1e-12 && Math.abs(f.intercept - 1) < 1e-12);
    assert.equal(f.meanX, 1.5);
    assert.equal(f.meanY, 4);
    assert.equal(f.sw, 4);
    // a zero weight leaves a point out
    const g = V.linearFit([0, 1, 2, 3], [0, 1, 2, 100], [1, 1, 1, 0]);
    assert.ok(Math.abs(g.slope - 1) < 1e-12 && Math.abs(g.intercept) < 1e-12);
    // all x equal: slope 0 (also within eps)
    const h = V.linearFit([2, 2, 2], [1, 2, 3], null);
    assert.equal(h.slope, 0);
    assert.equal(h.intercept, 2);
    const k = V.linearFit([0, 1e-6], [0, 1], null, {
        eps: 1e-9
    });
    assert.equal(k.slope, 0, "determinant under eps");
});

QUnit.test("vision.fitLineTLS: total least squares", function(assert) {
    const V = wpd.vision;
    // points on y = 2x + 1 with a little noise across
    const pts = [];
    for (let i = 0; i < 20; i++) {
        const n = (i % 2 ? 0.1 : -0.1);
        pts.push([i - 2 * n / Math.sqrt(5), 2 * i + 1 + n / Math.sqrt(5)]);
    }
    const L = V.fitLineTLS(pts, 1, 0);
    assert.ok(Math.abs(L.dy / L.dx - 2) < 0.01, "direction");
    assert.ok(L.dx > 0, "pointing along the hint");
    const M = V.fitLineTLS(pts, -1, 0);
    assert.ok(M.dx < 0 && Math.abs(M.dy / M.dx - 2) < 0.01, "flipped by the hint");
    assert.ok(Math.abs(L.py - (2 * L.px + 1)) < 1e-6, "through the mean");
    // a vertical line works too
    const V2 = V.fitLineTLS([
        [3, 0],
        [3, 1],
        [3, 2]
    ], 0, 1);
    assert.ok(Math.abs(V2.dx) < 1e-12 && Math.abs(V2.dy - 1) < 1e-12);
});

QUnit.test("colorUtils.rgbDist and rgbDist2", function(assert) {
    const C = wpd.colorUtils;
    assert.equal(C.rgbDist([0, 0, 0], [3, 4, 12]), 13);
    assert.equal(C.rgbDist2([0, 0, 0], [3, 4, 12]), 169);
    assert.equal(C.rgbDist([10, 20, 30], [10, 20, 30]), 0);
});

QUnit.test("colorUtils.colorMask: tests, metrics, alpha, pixels, exclude", function(assert) {
    const C = wpd.colorUtils;
    // a row of grays 0, 10, ..., 90 and one transparent black pixel
    const img = helperImage(11, 1, (x) => x === 10 ? [0, 0, 0, 0] : [10 * x, 10 * x, 10 * x]);
    const list = (m) => [...m];
    // distance from black: 10x·√3 (17.3 per step)
    assert.deepEqual(list(C.colorMask(img, [0, 0, 0], 35)), [0, 1, 2, 10], "within (≤), alpha ignored");
    assert.deepEqual(list(C.colorMask(img, [0, 0, 0], 35, {
        alpha: 'clear-white'
    })), [0, 1, 2], "transparent pixels white");
    assert.deepEqual(list(C.colorMask(img, [0, 0, 0], 20 * Math.sqrt(3), {
        test: '<'
    })), [0, 1, 10], "strictly within");
    assert.deepEqual(list(C.colorMask(img, [0, 0, 0], 17.33, {
        metric: 'sqrt'
    })), [0, 1, 10], "sqrt metric");
    assert.deepEqual(list(C.colorMask(img, [0, 0, 0], 120, {
        test: '>=',
        alpha: 'clear-white'
    })), [7, 8, 9, 10], "away from the color");
    assert.deepEqual(list(C.colorMask(img, [0, 0, 0], 120, {
        test: '>'
    })), [7, 8, 9]);
    assert.deepEqual(list(C.colorMask(img, [0, 0, 0], 35, {
        pixels: [10, 2, 5, 0],
        exclude: new Set([0])
    })), [2, 10], "only the pixels given, without the excluded");
    const into = new Set();
    assert.equal(C.colorMask(img, [0, 0, 0], 35, {
        pixels: [10, 2, 0],
        into: into
    }), into, "into a Set");
    assert.deepEqual([...into], [10, 2, 0], "in the order given");
    assert.ok(C.colorMask(img, [0, 0, 0], 1) instanceof wpd.Mask);
    // a Mask of pixels and of excluded ones (read as bytes): as the Sets
    const pix = wpd.Mask.fromSet([0, 2, 5, 10], 11, 1),
        ex = wpd.Mask.fromSet([0, 9], 11, 1);
    assert.deepEqual(list(C.colorMask(img, [0, 0, 0], 35, {
        pixels: pix,
        exclude: ex
    })), [2, 10], "Mask pixels and exclude");
    assert.deepEqual(list(C.colorMask(img, [0, 0, 0], 120, {
        test: '>',
        pixels: wpd.Mask.fromSet([1, 8, 9], 11, 1),
        exclude: ex
    })), [8]);
});

QUnit.test("colorUtils.colorMask: Masks give the same pixels as Sets on a random image", function(assert) {
    const C = wpd.colorUtils;
    let seed = 3;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const W = 50,
        H = 40;
    const img = helperImage(W, H, () => [Math.floor(rnd() * 256), Math.floor(rnd() * 256), Math.floor(rnd() * 256), rnd() < 0.1 ? 0 : 255]);
    const pixSet = new Set(),
        exSet = new Set();
    for (let i = 0; i < W * H; i++) {
        if (rnd() < 0.6) {
            pixSet.add(i);
        }
        if (rnd() < 0.2) {
            exSet.add(i);
        }
    }
    for (const opts of [{}, {
            alpha: 'clear-white',
            metric: 'sqrt',
            test: '>='
        }, {
            test: '<'
        }]) {
        const viaSets = C.colorMask(img, [120, 60, 200], 150, Object.assign({
            pixels: pixSet,
            exclude: exSet
        }, opts));
        const viaMasks = C.colorMask(img, [120, 60, 200], 150, Object.assign({
            pixels: wpd.Mask.fromSet(pixSet, W, H),
            exclude: wpd.Mask.fromSet(exSet, W, H)
        }, opts));
        assert.ok(viaSets.size > 0 && viaSets.data.every((v, i) => v === viaMasks.data[i]), JSON.stringify(opts));
        assert.equal(viaSets.size, viaMasks.size);
    }
});

QUnit.test("imageAnalysis.components: wpd.vision's components with pixel lists", function(assert) {
    const mask = new Uint8Array([
        0, 255, 0, 0, 1,
        1, 1, 0, 0, 1,
        0, 0, 0, 0, 0,
        0, 7, 7, 0, 1
    ]);
    const cc = wpd.imageAnalysis.components(mask, 5, 4);
    assert.deepEqual(cc.components.map(c => c.label), [1, 2, 3, 4]);
    assert.deepEqual(cc.components.map(c => c.pixels), [
        [1, 5, 6],
        [4, 9],
        [16, 17],
        [19]
    ], "first pixels in raster order, any nonzero value set");
    assert.equal(cc.labels[6], 1);
    assert.equal(cc.labels[19], 4);
});

QUnit.test("extraction with Ignore grid lines reads the image without its grid", function(assert) {
    // white with a gray grid line every 10 px (rows 10, 20, ...) and a
    // black dot
    const img = helperImage(60, 60, (x, y) => (x === 30 && y === 33) ? [0, 0, 0, 255] :
        (y % 10 === 0 && y > 0 && x > 2 && x < 57) || (x % 10 === 0 && x > 0 && y > 2 && y < 57) ? [180, 180, 180, 255] : [255, 255, 255, 255]);
    const ad = new wpd.AutoDetectionData();
    assert.strictEqual(ad.imageFor(img), img, "off: the image itself");
    ad.ignoreGrid = true;
    const clean = ad.imageFor(img);
    assert.notStrictEqual(clean, img, "on: another image");
    assert.strictEqual(ad.imageFor(img), clean, "kept for the same image");
    assert.deepEqual(Array.from(clean.data.slice(4 * (20 * 60 + 25), 4 * (20 * 60 + 25) + 3)), [255, 255, 255], "a grid pixel is paper");
    assert.deepEqual(Array.from(clean.data.slice(4 * (33 * 60 + 30), 4 * (33 * 60 + 30) + 3)), [0, 0, 0], "the dot stays");
    assert.equal(img.data[4 * (20 * 60 + 25)], 180, "the image is not changed");

    ad.algorithm = new wpd.AveragingWindowAlgo();
    ad.algorithm._wasRun = true;
    const json = ad.serialize();
    assert.equal(json.ignoreGrid, true, "saved");
    const back = new wpd.AutoDetectionData();
    back.deserialize(json);
    assert.equal(back.ignoreGrid, true, "read back");
    const old = new wpd.AutoDetectionData();
    old.deserialize({
        fgColor: [0, 0, 0],
        colorDistance: 10
    });
    assert.equal(old.ignoreGrid, false, "off in older projects");
});

QUnit.test("tuning constants", function(assert) {
    const T = wpd.tuning;
    assert.equal(T.colorDistance, 60);
    assert.equal(T.paperDeltaE, 12);
    assert.equal(T.fullInkDeltaE, 60);
    assert.equal(T.madToSigma, 1.4826);
    assert.ok(Object.isFrozen(T), "read-only");
});
