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

var wpd = wpd || {};

// Pixel color helpers shared by the extraction algorithms (DOM-free):
// luma, RGB distances, masks of the pixels near a color, the paper
// (background) color of an image or a window.
// Loaded before the other core files (javascript/scripts.json).
//
// Transparent pixels: `alpha` options take one of
//   'ignore'      the stored RGB as it is (alpha not read)
//   'over-white'  composited over white (r * a + 255 * (1 - a), a = alpha / 255)
//   'clear-white' white where alpha is 0, else the stored RGB
wpd.colorUtils = (function() {

    // Rec. 601 luma (0..255) of an sRGB color
    function luma(r, g, b) {
        return 0.299 * r + 0.587 * g + 0.114 * b;
    }

    // RGB distance (Euclidean, Math.hypot) between [r, g, b] colors
    function rgbDist(a, b) {
        return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }

    // squared RGB distance
    function rgbDist2(a, b) {
        const dr = a[0] - b[0],
            dg = a[1] - b[1],
            db = a[2] - b[2];
        return dr * dr + dg * dg + db * db;
    }

    // The pixels whose RGB distance to `color` passes a test against
    // `distance`, as a mask. opts:
    //   alpha: 'ignore' (default) or 'clear-white' (see above)
    //   metric: 'squared' (default: dr² + dg² + db² against distance²) or
    //     'sqrt' (Math.sqrt of that sum against distance, as wpd.dist3d);
    //     the two can differ by a rounding step at the threshold
    //   test: '<=' (default: within), '<', '>=' or '>' (away from the color)
    //   pixels: the pixel indices to test, in order (default: all)
    //   exclude: pixels left out ({has(i)})
    //   into: what the pixels are added to ({add(i)}; default a new
    //     wpd.Mask of the image's size); returned
    function colorMask(imageData, color, distance, opts) {
        opts = opts || {};
        const d = imageData.data;
        const out = opts.into || new wpd.Mask(imageData.width, imageData.height);
        const clear = opts.alpha === 'clear-white';
        const sqrt = opts.metric === 'sqrt';
        const limit = sqrt ? distance : distance * distance;
        const test = opts.test || '<=';
        const exclude = opts.exclude;
        // a Mask's bytes are read directly (no has() call per pixel)
        const exBytes = exclude instanceof wpd.Mask ? exclude.data : null;
        const c0 = color[0],
            c1 = color[1],
            c2 = color[2];
        const visit = (i) => {
            let r = d[4 * i],
                g = d[4 * i + 1],
                b = d[4 * i + 2];
            if (clear && d[4 * i + 3] === 0) {
                r = 255;
                g = 255;
                b = 255;
            }
            const s = (r - c0) * (r - c0) + (g - c1) * (g - c1) + (b - c2) * (b - c2);
            const v = sqrt ? Math.sqrt(s) : s;
            const pass = test === '<=' ? v <= limit : test === '<' ? v < limit : test === '>=' ? v >= limit : v > limit;
            if (pass && !(exBytes ? exBytes[i] : exclude && exclude.has(i))) {
                out.add(i);
            }
        };
        if (opts.pixels instanceof wpd.Mask) {
            // in index order, as its iterator, without the generator
            const px = opts.pixels.data;
            for (let i = 0; i < px.length; i++) {
                if (px[i]) {
                    visit(i);
                }
            }
        } else if (opts.pixels) {
            for (const i of opts.pixels) {
                visit(i);
            }
        } else {
            const n = d.length / 4;
            for (let i = 0; i < n; i++) {
                visit(i);
            }
        }
        return out;
    }

    // [r, g, b] of the pixel at byte offset i of `data` (RGBA) under an alpha
    // policy (see above)
    function rgbAt(data, i, alpha) {
        if (alpha === 'over-white') {
            const a = data[i + 3] / 255;
            return [data[i] * a + 255 * (1 - a), data[i + 1] * a + 255 * (1 - a), data[i + 2] * a + 255 * (1 - a)];
        }
        if (alpha === 'clear-white' && data[i + 3] === 0) {
            return [255, 255, 255];
        }
        return [data[i], data[i + 1], data[i + 2]];
    }

    // The paper color from the border pixels of the image, or of a window
    // (or from all its pixels).
    // opts:
    //   rect: [x0, y0, x1, y1] (x1, y1 exclusive), the window (whole image)
    //   area: all pixels of the window (rows top down), not its border
    //   step: every step-th pixel along the border, or every step-th row
    //     and column of the area (1)
    //   method: 'median' (per channel, default) or 'mode' (the commonest
    //     color, RGB quantized to 5 bits per channel; the bin's middle;
    //     ties: the bin met first going along the border)
    //   upper: for 'median', the upper middle value for an even count
    //     instead of the mean of the two
    //   alpha: 'ignore' (default), 'over-white' or 'clear-white'
    // The border is walked top and bottom rows (x ascending, both at each x),
    // then left and right columns, so corners count twice.
    function paperColor(imageData, opts) {
        opts = opts || {};
        const d = imageData.data,
            W = imageData.width;
        const [x0, y0, x1, y1] = opts.rect || [0, 0, imageData.width, imageData.height];
        const step = opts.step || 1;
        const alpha = opts.alpha || 'ignore';
        const border = [];
        const add = (x, y) => border.push(rgbAt(d, 4 * (y * W + x), alpha));
        if (opts.area) {
            for (let y = y0; y < y1; y += step) {
                for (let x = x0; x < x1; x += step) {
                    add(x, y);
                }
            }
        } else {
            for (let x = x0; x < x1; x += step) {
                add(x, y0);
                add(x, y1 - 1);
            }
            for (let y = y0; y < y1; y += step) {
                add(x0, y);
                add(x1 - 1, y);
            }
        }
        if (opts.method === 'mode') {
            const counts = new Map();
            for (const p of border) {
                const key = ((p[0] >> 3) << 10) | ((p[1] >> 3) << 5) | (p[2] >> 3);
                counts.set(key, (counts.get(key) || 0) + 1);
            }
            let best = 0,
                n = -1;
            for (const [k, c] of counts) {
                if (c > n) {
                    n = c;
                    best = k;
                }
            }
            return [(best >> 10) * 8 + 4, ((best >> 5) & 31) * 8 + 4, (best & 31) * 8 + 4];
        }
        const mopts = {
            upper: !!opts.upper
        };
        return [0, 1, 2].map(k => wpd.stats.median(border.map(p => p[k]), mopts));
    }

    return {
        luma: luma,
        rgbDist: rgbDist,
        rgbDist2: rgbDist2,
        colorMask: colorMask,
        rgbAt: rgbAt,
        paperColor: paperColor
    };
})();
