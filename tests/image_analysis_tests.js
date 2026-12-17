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

QUnit.module("Image analysis tests");

// A white w x h image; paint(x, y) returns a gray level or null for white.
function analysisImage(w, h, paint) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const v = paint ? paint(x, y) : null;
            const g = v == null ? 255 : v;
            const i = 4 * (y * w + x);
            data[i] = data[i + 1] = data[i + 2] = g;
            data[i + 3] = 255;
        }
    }
    return {
        width: w,
        height: h,
        data: data
    };
}

// Gray level of a disk of radius r at (cx, cy), anti-aliased by 4x4
// supersampling, on white.
function disk(cx, cy, r) {
    return (x, y) => {
        let inside = 0;
        for (let a = 0; a < 4; a++) {
            for (let b = 0; b < 4; b++) {
                const dx = x + (a + 0.5) / 4 - cx,
                    dy = y + (b + 0.5) / 4 - cy;
                inside += dx * dx + dy * dy <= r * r ? 1 : 0;
            }
        }
        return inside ? Math.round(255 * (1 - inside / 16)) : null;
    };
}

QUnit.test("Otsu threshold and components", function(assert) {
    const IA = wpd.imageAnalysis;
    const hist = new Float64Array(256);
    hist[40] = 100;
    hist[200] = 300;
    const tOtsu = IA.otsu(hist);
    assert.ok(tOtsu >= 40 && tOtsu < 200, "between the two levels: " + tOtsu);

    // two blobs touching diagonally are one 8-connected component
    const mask = new Uint8Array([
        1, 1, 0, 0, 0,
        1, 1, 0, 0, 0,
        0, 0, 1, 0, 1,
        0, 0, 0, 0, 1
    ]);
    const cc = IA.components(mask, 5, 4);
    assert.equal(cc.components.length, 2);
    assert.equal(cc.components[0].area, 5);
    assert.equal(cc.components[1].area, 2);
});

QUnit.test("scale bar detection to a fraction of a pixel", function(assert) {
    const IA = wpd.imageAnalysis;
    // a micrograph-like image: noise-free gray texture with blobs, and a
    // white bar from x = 150.3 to 250.0 (99.7 px), 6 px thick, on a dark
    // label box in the lower right corner
    const x0 = 150.3,
        x1 = 250.0;
    const img = analysisImage(300, 200, (x, y) => {
        if (y >= 170 && y < 176) {
            const cover = Math.max(0, Math.min(x + 1, x1) - Math.max(x, x0));
            if (cover > 0) {
                return Math.round(20 + 235 * cover);
            }
        }
        if (x >= 140 && x < 260 && y >= 160 && y < 186) {
            return 20;
        }
        return 120 + Math.round(30 * Math.sin(x / 7) * Math.cos(y / 9));
    });
    const bar = IA.detectScaleBar(img);
    assert.ok(bar != null, "found");
    assert.equal(bar.polarity, 'light');
    assert.ok(Math.abs(bar.length - 99.7) < 0.1, "length " + bar.length);
    assert.ok(Math.abs(bar.x0 - x0) < 0.1, "left end " + bar.x0);
    assert.equal(bar.thickness, 6);
    assert.equal(bar.y, 173);

    // a dark bar on white
    const dark = analysisImage(300, 200, (x, y) => (y >= 180 && y < 184 && x >= 20 && x < 80 ? 0 : null));
    const b2 = IA.detectScaleBar(dark);
    assert.equal(b2.polarity, 'dark');
    assert.ok(Math.abs(b2.length - 60) < 0.05, "length " + b2.length);

    assert.equal(IA.detectScaleBar(analysisImage(100, 100, disk(50, 50, 20))), null, "no bar");
});
