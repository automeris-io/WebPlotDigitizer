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

QUnit.module("ColorGroup tests");

QUnit.test("isColorInGroup - empty group always accepts", function(assert) {
    const g = new wpd.ColorGroup(100);
    assert.true(g.isColorInGroup(255, 0, 0), "empty group accepts any color");
    assert.true(g.isColorInGroup(0, 0, 0), "empty group accepts black");
});

QUnit.test("isColorInGroup - within and outside tolerance", function(assert) {
    const g = new wpd.ColorGroup(50);
    g.addPixel(100, 100, 100); // avg = (100, 100, 100), count = 1

    // Same color → dist=0, in group
    assert.true(g.isColorInGroup(100, 100, 100), "same color in group");

    // Just within tolerance: dist = sqrt(50^2) = 50, check is dist <= tolerance → dist^2 <= tol^2 = 2500
    // (100+50, 100, 100): dist^2 = 50^2 = 2500 ≤ 2500 ✓
    assert.true(g.isColorInGroup(150, 100, 100), "on tolerance boundary");

    // Just outside: dist^2 = 51^2 = 2601 > 2500
    assert.false(g.isColorInGroup(151, 100, 100), "outside tolerance");
});

QUnit.test("addPixel - running average and count", function(assert) {
    const eps = 1e-6;
    const g = new wpd.ColorGroup(200);
    g.addPixel(100, 0, 0);
    assert.equal(g.getPixelCount(), 1, "count = 1");
    let avg = g.getAverageColor();
    assert.ok(Math.abs(avg.r - 100) < eps, "avg.r after 1st = 100");

    g.addPixel(200, 0, 0);
    assert.equal(g.getPixelCount(), 2, "count = 2");
    avg = g.getAverageColor();
    assert.ok(Math.abs(avg.r - 150) < eps, "avg.r after 2nd = 150");

    g.addPixel(0, 0, 0);
    assert.equal(g.getPixelCount(), 3, "count = 3");
    avg = g.getAverageColor();
    assert.ok(Math.abs(avg.r - 100) < eps, "avg.r after 3rd = 100");
});

QUnit.module("colorAnalyzer tests");

QUnit.test("getTopColors - all-red image", function(assert) {
    // 4 red pixels: RGBA = [255,0,0,255] each
    const data = new Uint8ClampedArray([
        255, 0, 0, 255,
        255, 0, 0, 255,
        255, 0, 0, 255,
        255, 0, 0, 255
    ]);
    const imageData = {
        data: data,
        width: 2,
        height: 2
    };
    const colors = wpd.colorAnalyzer.getTopColors(imageData);
    assert.ok(colors.length >= 1, "at least one color group");
    assert.equal(colors[0].r, 255, "top color is red (r=255)");
    assert.equal(colors[0].g, 0, "top color is red (g=0)");
    assert.equal(colors[0].b, 0, "top color is red (b=0)");
    assert.equal(colors[0].pixels, 4, "4 pixels in top group");
});

QUnit.test("getTopColors - two distinct color groups, sorted by count", function(assert) {
    // 3 red pixels + 1 blue pixel; red should sort first
    const data = new Uint8ClampedArray([
        255, 0, 0, 255, // red
        255, 0, 0, 255, // red
        255, 0, 0, 255, // red
        0, 0, 255, 255 // blue
    ]);
    const imageData = {
        data: data,
        width: 2,
        height: 2
    };
    const colors = wpd.colorAnalyzer.getTopColors(imageData);
    assert.ok(colors.length >= 2, "at least two color groups");
    assert.ok(colors[0].pixels >= colors[1].pixels, "sorted by descending pixel count");
    assert.equal(colors[0].pixels, 3, "dominant group has 3 pixels");
});

QUnit.test("getTopColors - transparent pixels treated as white", function(assert) {
    // 2 transparent pixels (a=0) should count as white (255,255,255)
    const data = new Uint8ClampedArray([
        0, 0, 0, 0, // transparent → treated as white
        0, 0, 0, 0 // transparent → treated as white
    ]);
    const imageData = {
        data: data,
        width: 1,
        height: 2
    };
    const colors = wpd.colorAnalyzer.getTopColors(imageData);
    assert.ok(colors.length >= 1, "at least one group");
    assert.equal(colors[0].r, 255, "transparent → white r=255");
    assert.equal(colors[0].g, 255, "transparent → white g=255");
    assert.equal(colors[0].b, 255, "transparent → white b=255");
});

function paletteChart() {
    // white page, black frame and text, an orange and a red anti-aliased
    // curve (RGB distance ~ 112: one color under the old 120 tolerance), a
    // thin blue curve
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 300, 200);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1;
    ctx.strokeRect(20.5, 10.5, 270, 170);
    ctx.fillStyle = '#000000';
    ctx.font = '12px sans-serif';
    ctx.fillText('Time (s)', 120, 196);
    const curve = (color, width, f) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let x = 25; x < 285; x += 2) {
            const y = f(x);
            if (x === 25) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }
        ctx.stroke();
    };
    curve('#ff7f0e', 3, x => 100 + 50 * Math.sin(x / 30));
    curve('#d62728', 3, x => 60 + 0.3 * x);
    curve('#1f77b4', 1.5, x => 160 - 40 * Math.cos(x / 25));
    return ctx.getImageData(0, 0, 300, 200);
}

QUnit.test("getPalette - series colors, anti-aliasing folded, a distance each", function(assert) {
    const im = paletteChart();
    const pal = wpd.colorAnalyzer.getPalette(im);
    const hex = c => '#' + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('');
    assert.equal(pal[0].kind, 'background');
    assert.equal(hex(pal[0]), '#ffffff');
    const chromatic = pal.filter(c => c.kind === 'chromatic');
    const near = (target) => chromatic.find(c => wpd.colorAnalyzer.deltaE(wpd.colorAnalyzer.rgbToLab(c.r, c.g, c.b),
        wpd.colorAnalyzer.rgbToLab(...target)) < 4);
    const orange = near([255, 127, 14]),
        red = near([214, 39, 40]),
        blue = near([31, 119, 180]);
    assert.ok(orange && red && blue, 'orange, red and blue apart: ' + chromatic.map(hex).join(' '));
    assert.equal(chromatic.length, 3, 'no edge blends listed as colors: ' + chromatic.map(hex).join(' '));
    assert.ok(blue.aaPixels > 0, 'the thin line has anti-aliased edge pixels');
    assert.ok(pal.some(c => c.kind === 'neutral'), 'black is neutral');
    assert.ok(pal.indexOf(orange) < pal.indexOf(pal.find(c => c.kind === 'neutral')), 'series colors before gray/black');
    assert.ok(red.distance >= 30 && red.distance <= 60, 'red and orange are close: distance ' + red.distance);
    assert.ok(blue.distance > red.distance, 'blue has more room: ' + blue.distance);
    // the old shape stays for older callers
    assert.ok(pal[0].percentage > 80 && pal[0].pixels > 0);
    // a box
    const boxed = wpd.colorAnalyzer.getPalette(im, {
        box: [0, 0, 300, 45]
    });
    assert.deepEqual(boxed.filter(c => c.kind === 'chromatic'), [], 'only the box (above the curves) is analyzed');
});

QUnit.test("eyedropper sampling and snapping", function(assert) {
    const im = paletteChart();
    const pal = wpd.colorAnalyzer.getPalette(im);
    // on the red line at x = 101: y = 60 + 0.3 * 101
    const s = wpd.colorAnalyzer.sampleColor(im, 101, Math.round(60 + 0.3 * 101));
    const snap = wpd.colorAnalyzer.snapToPalette(s, pal);
    assert.ok(snap != null && snap.kind === 'chromatic' && snap.r > 200 && snap.g < 60, 'snaps to red: ' + s);
    assert.equal(wpd.colorAnalyzer.snapToPalette([128, 0, 255], pal), null, 'a color not in the image');
    // transparent pixels sample as white
    const t = wpd.colorAnalyzer.sampleColor({
        data: new Uint8ClampedArray(4 * 9),
        width: 3,
        height: 3
    }, 1, 1);
    assert.deepEqual(t, [255, 255, 255]);
});
