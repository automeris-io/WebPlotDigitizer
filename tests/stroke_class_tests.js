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

QUnit.module("Stroke classification");

// classify one color of an image inside its plot frame, text and legend
// left out (as the digitize tool's series does)
function classifyColor(imageData, rgb, distance) {
    const W = imageData.width,
        H = imageData.height;
    const frame = wpd.plotFrame.detect(imageData);
    const text = wpd.textDetection.find(imageData, {
        frame: frame
    });
    const legend = wpd.legendDetection.find(imageData, {
        text: text,
        frame: frame
    });
    const excluded = wpd.legendDetection.exclusionMask(text, legend, W, H);
    const area = wpd.plotFrame.areaMask(frame, W, H);
    const ad = new wpd.AutoDetectionData();
    ad.fgColor = rgb;
    ad.colorDistance = distance || 60;
    ad.generateBinaryData(imageData);
    const m = new wpd.Mask(W, H);
    for (const i of ad.binaryData) {
        if (area.has(i) && !excluded.has(i)) {
            m.add(i);
        }
    }
    return wpd.strokeClass.classify(m, W, H, {
        box: frame.box
    });
}

function drawCase(name) {
    const c = wpdRegression.CASES.find(k => k.name === name);
    const canvas = document.createElement('canvas');
    canvas.width = wpdRegression.size.width;
    canvas.height = wpdRegression.size.height;
    const ctx = canvas.getContext('2d');
    c.draw(ctx);
    return {
        c: c,
        imageData: ctx.getImageData(0, 0, canvas.width, canvas.height)
    };
}

const hexRgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

QUnit.test("the regression charts' series", function(assert) {
    const expected = {
        'curve: sine 2 px': ['line'],
        'curve: sine 6 px': ['line'],
        'curve: gap': ['line'],
        'curve: dashed': ['dashed'],
        'curve: speckle noise': ['line'],
        'curve: same-color markers on it': ['line+markers'],
        'curve: same-color legend text': ['line'],
        'markers: circles 9 px': ['markers', 'circle'],
        'markers: squares 8 px': ['markers', 'square'],
        'markers: triangles 10 px': ['markers', 'triangle/diamond'],
        'markers: hollow circles': ['markers', 'hollow'],
        'markers: small dots 4 px': ['markers'],
        'shape: circles on a same-color line': ['line+markers'],
        'bars: clean': ['bars'],
        'bars: positive and negative': ['bars'],
        'bars: short': ['bars'],
        'bars: same-color error bars': ['bars'],
        'bars: hatched': ['bars'],
        'bars: outline, with axis line': ['bars'],
        'bars: histogram (touching)': ['bars']
    };
    for (const [name, [kind, shape]] of Object.entries(expected)) {
        const {
            c,
            imageData
        } = drawCase(name);
        const res = classifyColor(imageData, hexRgb(c.color), c.distance);
        assert.equal(res.kind, kind, name);
        if (shape) {
            assert.equal(res.markerShape, shape, name + ' shape');
        }
    }
    // each layer of a stack, each series of a group
    for (const name of ['stacked bars: 3 layers', 'grouped bars: 3 colors, legend']) {
        const {
            c,
            imageData
        } = drawCase(name);
        for (const [color] of c.truth) {
            assert.equal(classifyColor(imageData, hexRgb(color), 40).kind, 'bars', name + ' ' + color);
        }
    }
});

QUnit.test("measures: stroke width, marker size, coverage", function(assert) {
    let {
        c,
        imageData
    } = drawCase('curve: sine 6 px');
    let res = classifyColor(imageData, hexRgb(c.color), c.distance);
    assert.ok(Math.abs(res.strokeWidth - 6) <= 1, "6 px stroke: " + res.strokeWidth);
    assert.ok(res.xCoverage > 0.95, "covers the plot's width");
    ({
        c,
        imageData
    } = drawCase('markers: circles 9 px'));
    res = classifyColor(imageData, hexRgb(c.color), c.distance);
    assert.ok(Math.abs(res.markerSize - 9) <= 1, "9 px circles: " + res.markerSize);
    assert.equal(res.components, c.truth.length, "one piece per marker");
    ({
        c,
        imageData
    } = drawCase('shape: circles on a same-color line'));
    res = classifyColor(imageData, hexRgb(c.color), c.distance);
    assert.ok(Math.abs(res.markerSize - 9) <= 2, "9 px circles on a line: " + res.markerSize);
    assert.ok(res.strokeWidth <= 2.5, "the line between them is thin: " + res.strokeWidth);
});

QUnit.test("a dotted line, and no ink", function(assert) {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 400, 300);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, 360, 260);
    ctx.fillStyle = '#d62728';
    for (let x = 40; x < 360; x += 6) {
        ctx.fillRect(x, Math.round(200 - 0.3 * (x - 40)), 2, 2);
    }
    const im = ctx.getImageData(0, 0, 400, 300);
    assert.equal(classifyColor(im, [214, 39, 40]).kind, 'dotted');
    assert.equal(classifyColor(im, [44, 160, 44]).kind, 'none', "a color not drawn");
});

QUnit.test("strokeWidth of a Mask (its bytes, over its extent) is that of the same Set", function(assert) {
    const W = 120,
        H = 80;
    const m = new wpd.Mask(W, H);
    for (let x = 10; x < 110; x++) {
        const y = Math.round(40 + 25 * Math.sin(x / 12));
        for (let d = -2; d <= 2; d++) {
            m.add((y + d) * W + x);
        }
    }
    for (let y = 5; y < 75; y++) {
        m.add(y * W + 60);
        m.add(y * W + 61);
    }
    const viaMask = wpd.strokeClass.strokeWidth(m, W, H);
    assert.ok(viaMask > 0, "a width: " + viaMask);
    assert.strictEqual(viaMask, wpd.strokeClass.strokeWidth(new Set(m), W, H));
    assert.strictEqual(wpd.strokeClass.strokeWidth(new wpd.Mask(W, H), W, H), 0, "none in an empty mask");
});

QUnit.test("markers on a line that runs off the image's edges", function(assert) {
    // the distance transform is taken over the lines' box only: a line to
    // the image's edges (the box clamped to it) still measures its markers
    const W = 300,
        H = 160;
    const m = new wpd.Mask(W, H);
    const yOf = (x) => Math.round(80 + 0.45 * (x - 150));
    for (let x = 0; x < W; x++) {
        for (let d = -1; d <= 1; d++) {
            const y = yOf(x) + d;
            if (y >= 0 && y < H) {
                m.add(y * W + x);
            }
        }
    }
    for (const cx of [0, 40, 100, 160, 220, 299]) {
        const cy = yOf(cx);
        for (let y = cy - 6; y <= cy + 6; y++) {
            for (let x = cx - 6; x <= cx + 6; x++) {
                if (x >= 0 && x < W && y >= 0 && y < H && Math.hypot(x - cx, y - cy) <= 5.5) {
                    m.add(y * W + x);
                }
            }
        }
    }
    const res = wpd.strokeClass.classify(m, W, H);
    assert.equal(res.kind, 'line+markers');
    assert.ok(Math.abs(res.markerSize - 11) <= 1, "11 px markers: " + res.markerSize);
});
