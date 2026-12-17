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

// Cleaning operations for scanned and photographed charts and micrographs:
// background flattening, denoising, sharpening, thresholding, palette
// reduction, color removal and region erasing. Each takes and returns an
// ImageData-like {width, height, data}; nothing here touches the DOM.
// They run as non-geometric ops of wpd.imagePipeline, so they are replayed
// on the original pixels like every other edit.
wpd.imageCleaning = (function() {

    // a real ImageData in browsers (canvases need one), a plain object elsewhere
    function newImage(w, h) {
        if (typeof ImageData !== 'undefined') {
            return new ImageData(w, h);
        }
        return {
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4)
        };
    }

    function copyImage(img) {
        const out = newImage(img.width, img.height);
        out.data.set(img.data);
        return out;
    }

    function luminance(img) {
        const n = img.width * img.height,
            out = new Float32Array(n),
            d = img.data;
        for (let p = 0; p < n; p++) {
            out[p] = wpd.colorUtils.luma(d[4 * p], d[4 * p + 1], d[4 * p + 2]);
        }
        return out;
    }

    function channel(img, c) {
        const n = img.width * img.height,
            out = new Float32Array(n);
        for (let p = 0; p < n; p++) {
            out[p] = img.data[4 * p + c];
        }
        return out;
    }

    // ------------------------------------------------------------ filters

    // Mean over a (2r + 1) square window, edges clamped; separable running sums.
    function boxBlur(src, w, h, r) {
        if (r < 1) {
            return Float32Array.from(src);
        }
        const tmp = new Float32Array(w * h),
            out = new Float32Array(w * h);
        const norm = 1 / (2 * r + 1);
        // along rows: a running sum over each row, the ends repeated past
        // the edges
        for (let y = 0; y < h; y++) {
            const base = y * w;
            const at = (k) => src[base + Math.min(w - 1, Math.max(0, k))];
            let sum = 0;
            for (let k = -r; k <= r; k++) {
                sum += at(k);
            }
            const first = src[base],
                last = src[base + w - 1];
            for (let x = 0; x < w; x++) {
                tmp[base + x] = sum * norm;
                const ki = x + r + 1,
                    ko = x - r;
                sum += (ki < w ? src[base + ki] : last) - (ko > 0 ? src[base + ko] : first);
            }
        }
        // down columns: the same running sums, one per column, kept for all
        // columns while going down the rows (memory in order)
        const sums = new Float64Array(w);
        for (let k = -r; k <= r; k++) {
            const row = Math.min(h - 1, Math.max(0, k)) * w;
            for (let x = 0; x < w; x++) {
                sums[x] += tmp[row + x];
            }
        }
        for (let y = 0; y < h; y++) {
            const base = y * w;
            const rin = Math.min(h - 1, y + r + 1) * w,
                rout = Math.max(0, y - r) * w;
            for (let x = 0; x < w; x++) {
                out[base + x] = sums[x] * norm;
                sums[x] += tmp[rin + x] - tmp[rout + x];
            }
        }
        return out;
    }

    // Gaussian blur of standard deviation sigma, approximated by three box blurs.
    function gaussianBlur(src, w, h, sigma) {
        if (sigma < 0.3) {
            return Float32Array.from(src);
        }
        // three boxes of odd widths wl or wl + 2 whose variances, (w^2 - 1) / 12
        // each, add up to about sigma^2
        const s2 = sigma * sigma;
        let wl = Math.floor(Math.sqrt(4 * s2 + 1));
        if (wl % 2 === 0) {
            wl--;
        }
        const m = Math.round((12 * s2 - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4));
        let out = src;
        for (let i = 0; i < 3; i++) {
            const width = i < m ? wl : wl + 2;
            out = boxBlur(out, w, h, (width - 1) / 2);
        }
        return out === src ? Float32Array.from(src) : out;
    }

    // Running max (or min) over a (2r + 1) window along lines (monotonic deque).
    function extremumLines(input, output, len, count, stride, step, r, isMax) {
        const idx = new Int32Array(len);
        for (let l = 0; l < count; l++) {
            const base = l * stride;
            let head = 0,
                tail = 0;
            const v = (k) => input[base + k * step];
            const better = isMax ? (a, b) => a >= b : (a, b) => a <= b;
            let next = 0;
            for (let k = 0; k < len; k++) {
                // add samples up to k + r
                while (next < len && next <= k + r) {
                    while (tail > head && better(v(next), v(idx[tail - 1]))) {
                        tail--;
                    }
                    idx[tail++] = next++;
                }
                while (idx[head] < k - r) {
                    head++;
                }
                output[base + k * step] = v(idx[head]);
            }
        }
    }

    function extremum(src, w, h, r, isMax) {
        const tmp = new Float32Array(w * h),
            out = new Float32Array(w * h);
        extremumLines(src, tmp, w, h, w, 1, r, isMax);
        extremumLines(tmp, out, h, w, 1, w, r, isMax);
        return out;
    }

    // ------------------------------------------------------------ flatten

    // Pad by P on every side, continuing each line linearly (point
    // reflection about the edge sample) but within the range of the last
    // `span` samples, so a ramp continues and a mark near the edge does not
    // turn into a bright or dark ghost.
    function padLinear(src, w, h, P, span) {
        const pw = w + 2 * P,
            ph = h + 2 * P;
        const out = new Float32Array(pw * ph);
        const extend = (get, set, len) => {
            // samples 0..len-1 at positions P..P+len-1
            for (let k = 0; k < len; k++) {
                set(P + k, get(k));
            }
            for (const side of [-1, 1]) {
                const edge = side < 0 ? 0 : len - 1;
                let lo = Infinity,
                    hi = -Infinity;
                for (let d = 0; d < Math.min(span, len); d++) {
                    const v = get(edge - side * d);
                    lo = Math.min(lo, v);
                    hi = Math.max(hi, v);
                }
                for (let d = 1; d <= P; d++) {
                    const inner = get(Math.min(len - 1, Math.max(0, edge - side * d)));
                    const v = 2 * get(edge) - inner;
                    set(P + edge + side * d, Math.min(hi, Math.max(lo, v)));
                }
            }
        };
        // rows, then columns (which fills the corners)
        for (let y = 0; y < h; y++) {
            extend((k) => src[y * w + k], (k, v) => {
                out[(y + P) * pw + k] = v;
            }, w);
        }
        for (let x = 0; x < pw; x++) {
            extend((k) => out[(k + P) * pw + x], (k, v) => {
                out[k * pw + x] = v;
            }, h);
        }
        return out;
    }

    // Background (paper or illumination) level of a luminance map: features
    // narrower than about 2 * radius are removed (max then min filter for a
    // light background, the reverse for a dark one), then smoothed. Works on
    // a reduced copy for large radii.
    function estimateBackground(lum, w, h, radius, light) {
        const f = Math.max(1, Math.floor(radius / 6));
        const sw = Math.ceil(w / f),
            sh = Math.ceil(h / f);
        const small = new Float32Array(sw * sh).fill(light ? -Infinity : Infinity);
        for (let y = 0; y < h; y++) {
            const sy = Math.floor(y / f) * sw;
            for (let x = 0; x < w; x++) {
                const k = sy + Math.floor(x / f),
                    v = lum[y * w + x];
                small[k] = light ? Math.max(small[k], v) : Math.min(small[k], v);
            }
        }
        const r = Math.max(1, Math.round(radius / f));
        // continue the image past its edges so the filters see whole windows
        const P = 3 * r;
        const padded = padLinear(small, sw, sh, P, 2 * r);
        const pw = sw + 2 * P,
            ph = sh + 2 * P;
        const closedP = extremum(extremum(padded, pw, ph, r, light), pw, ph, r, !light);
        const smoothP = boxBlur(boxBlur(closedP, pw, ph, r), pw, ph, r);
        const smooth = new Float32Array(sw * sh);
        for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
                smooth[y * sw + x] = smoothP[(y + P) * pw + x + P];
            }
        }
        // bilinear back to full size (block centers at (k + 0.5) f)
        const out = new Float32Array(w * h);
        for (let y = 0; y < h; y++) {
            const v = Math.min(sh - 1, Math.max(0, (y + 0.5) / f - 0.5));
            const j0 = Math.floor(v),
                j1 = Math.min(sh - 1, j0 + 1),
                fv = v - j0;
            for (let x = 0; x < w; x++) {
                const u = Math.min(sw - 1, Math.max(0, (x + 0.5) / f - 0.5));
                const i0 = Math.floor(u),
                    i1 = Math.min(sw - 1, i0 + 1),
                    fu = u - i0;
                out[y * w + x] = (smooth[j0 * sw + i0] * (1 - fu) + smooth[j0 * sw + i1] * fu) * (1 - fv) +
                    (smooth[j1 * sw + i0] * (1 - fu) + smooth[j1 * sw + i1] * fu) * fv;
            }
        }
        return out;
    }

    // Even out the background: on a light background each pixel is divided
    // by the local paper level (so shadows and uneven lighting become white
    // and colors keep their hue); on a dark one the local level is subtracted.
    function flatten(img, p) {
        const w = img.width,
            h = img.height;
        const light = p.background !== 'dark';
        const bg = estimateBackground(luminance(img), w, h, Math.max(2, p.radius || 40), light);
        const out = newImage(w, h),
            s = img.data,
            o = out.data;
        for (let k = 0; k < w * h; k++) {
            const b = bg[k];
            for (let c = 0; c < 3; c++) {
                o[4 * k + c] = light ? s[4 * k + c] * 255 / Math.max(b, 8) : s[4 * k + c] - b;
            }
            o[4 * k + 3] = s[4 * k + 3];
        }
        return out;
    }

    // ------------------------------------------------------------ denoise

    // Median over a 3 x 3 (radius 1) or 5 x 5 (radius 2) window, per
    // channel (edges clamped). Huang's running histogram: moving the window
    // one pixel updates 2r + 1 counts and walks the median a few bins.
    function median(img, p) {
        const r = p.radius === 2 ? 2 : 1;
        const w = img.width,
            h = img.height,
            s = img.data;
        const out = newImage(w, h),
            o = out.data;
        if (r === 1) {
            return median3(img);
        }
        const half = ((2 * r + 1) * (2 * r + 1)) >> 1; // values below the median
        const hist = new Int32Array(256);
        const cx = (x) => (x < 0 ? 0 : (x >= w ? w - 1 : x));
        const cy = (y) => (y < 0 ? 0 : (y >= h ? h - 1 : y));
        for (let c = 0; c < 3; c++) {
            for (let y = 0; y < h; y++) {
                hist.fill(0);
                const rows = [];
                for (let dy = -r; dy <= r; dy++) {
                    rows.push(cy(y + dy) * w);
                }
                for (const row of rows) {
                    for (let dx = -r; dx <= r; dx++) {
                        hist[s[4 * (row + cx(dx)) + c]]++;
                    }
                }
                // med: the median value; below: how many values are < med
                let med = 0,
                    below = 0;
                while (below + hist[med] <= half) {
                    below += hist[med];
                    med++;
                }
                for (let x = 0; x < w; x++) {
                    if (x > 0) {
                        const xo = cx(x - r - 1),
                            xi = cx(x + r);
                        for (const row of rows) {
                            const vo = s[4 * (row + xo) + c],
                                vi = s[4 * (row + xi) + c];
                            hist[vo]--;
                            if (vo < med) {
                                below--;
                            }
                            hist[vi]++;
                            if (vi < med) {
                                below++;
                            }
                        }
                        while (below > half) {
                            med--;
                            below -= hist[med];
                        }
                        while (below + hist[med] <= half) {
                            below += hist[med];
                            med++;
                        }
                    }
                    o[4 * (y * w + x) + c] = med;
                }
            }
        }
        for (let k = 3; k < o.length; k += 4) {
            o[k] = s[k];
        }
        return out;
    }

    // 3 x 3 median (edges clamped). Each column of three is sorted once per
    // row and the median of the nine is the middle of three: the largest of
    // the column minimums, the middle of the column middles and the smallest
    // of the column maximums.
    function median3(img) {
        const w = img.width,
            h = img.height,
            s = img.data;
        const out = newImage(w, h),
            o = out.data;
        const lo = new Int32Array(w),
            mid = new Int32Array(w),
            hi = new Int32Array(w);
        for (let y = 0; y < h; y++) {
            const r0 = 4 * (y > 0 ? y - 1 : 0) * w,
                r1 = 4 * y * w,
                r2 = 4 * (y < h - 1 ? y + 1 : y) * w;
            for (let c = 0; c < 3; c++) {
                // the sorted columns
                for (let x = 0; x < w; x++) {
                    let a = s[r0 + 4 * x + c],
                        b = s[r1 + 4 * x + c],
                        d = s[r2 + 4 * x + c];
                    if (a > b) {
                        const t = a;
                        a = b;
                        b = t;
                    }
                    if (b > d) {
                        const t = b;
                        b = d;
                        d = t;
                        if (a > b) {
                            const t2 = a;
                            a = b;
                            b = t2;
                        }
                    }
                    lo[x] = a;
                    mid[x] = b;
                    hi[x] = d;
                }
                for (let x = 0; x < w; x++) {
                    const x0 = x > 0 ? x - 1 : 0,
                        x2 = x < w - 1 ? x + 1 : x;
                    const A = Math.max(lo[x0], lo[x], lo[x2]),
                        B = med3(mid[x0], mid[x], mid[x2]),
                        C = Math.min(hi[x0], hi[x], hi[x2]);
                    o[r1 + 4 * x + c] = med3(A, B, C);
                }
            }
            for (let x = 0; x < w; x++) {
                o[r1 + 4 * x + 3] = s[r1 + 4 * x + 3];
            }
        }
        return out;
    }

    // the middle of three numbers
    function med3(a, b, c) {
        return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
    }

    // ------------------------------------------------------------ sharpen

    // Unsharp mask: add `amount` times the difference from a Gaussian blur.
    function sharpen(img, p) {
        const w = img.width,
            h = img.height;
        const amount = p.amount != null ? p.amount : 1,
            sigma = p.radius || 1;
        const out = newImage(w, h);
        for (let c = 0; c < 3; c++) {
            const ch = channel(img, c);
            const blur = gaussianBlur(ch, w, h, sigma);
            for (let k = 0; k < w * h; k++) {
                out.data[4 * k + c] = ch[k] + amount * (ch[k] - blur[k]);
            }
        }
        for (let k = 0; k < w * h; k++) {
            out.data[4 * k + 3] = img.data[4 * k + 3];
        }
        return out;
    }

    // ------------------------------------------------------------ threshold

    function otsuLevel(lum) {
        const hist = new Float64Array(256);
        for (let k = 0; k < lum.length; k++) {
            hist[Math.min(255, Math.max(0, Math.round(lum[k])))]++;
        }
        return wpd.imageAnalysis.otsu(hist);
    }

    // Black and white. 'otsu': one level for the image (or p.level);
    // 'adaptive': Sauvola's local level from the mean m and deviation s in
    // a window, T = m (1 + k (s / 128 - 1)), which copes with shading.
    function threshold(img, p) {
        const w = img.width,
            h = img.height;
        const lum = luminance(img);
        const out = newImage(w, h),
            o = out.data;
        const set = (k, dark) => {
            const v = dark ? 0 : 255;
            o[4 * k] = o[4 * k + 1] = o[4 * k + 2] = v;
            o[4 * k + 3] = 255;
        };
        if (p.method === 'adaptive') {
            const win = Math.max(3, Math.round(p.window || 31)) | 1,
                r = win >> 1;
            const kk = p.k != null ? p.k : 0.2;
            // integral images of values and squares
            const W = w + 1;
            const I = new Float64Array(W * (h + 1)),
                I2 = new Float64Array(W * (h + 1));
            for (let y = 0; y < h; y++) {
                let row = 0,
                    row2 = 0;
                for (let x = 0; x < w; x++) {
                    const v = lum[y * w + x];
                    row += v;
                    row2 += v * v;
                    I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row;
                    I2[(y + 1) * W + x + 1] = I2[y * W + x + 1] + row2;
                }
            }
            for (let y = 0; y < h; y++) {
                const y0 = Math.max(0, y - r),
                    y1 = Math.min(h, y + r + 1);
                for (let x = 0; x < w; x++) {
                    const x0 = Math.max(0, x - r),
                        x1 = Math.min(w, x + r + 1);
                    const n = (x1 - x0) * (y1 - y0);
                    const sum = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
                    const sum2 = I2[y1 * W + x1] - I2[y0 * W + x1] - I2[y1 * W + x0] + I2[y0 * W + x0];
                    const m = sum / n,
                        sd = Math.sqrt(Math.max(0, sum2 / n - m * m));
                    set(y * w + x, lum[y * w + x] <= m * (1 + kk * (sd / 128 - 1)));
                }
            }
        } else {
            const level = p.level != null ? p.level : otsuLevel(lum);
            for (let k = 0; k < w * h; k++) {
                set(k, lum[k] <= level);
            }
        }
        return out;
    }

    // ------------------------------------------------------------ colors

    // Pixels to sample: about `max` of them, spread evenly.
    function samplePixels(img, max) {
        const n = img.width * img.height;
        const step = Math.max(1, Math.floor(n / (max || 60000)));
        const out = [];
        for (let k = 0; k < n; k += step) {
            if (img.data[4 * k + 3] > 0) {
                out.push([img.data[4 * k], img.data[4 * k + 1], img.data[4 * k + 2]]);
            }
        }
        return out;
    }

    const dist2 = (a, b) => wpd.colorUtils.rgbDist2(a, b);

    // The k main colors (k-means, deterministic start: the most common
    // color, then repeatedly the sampled color farthest from those chosen),
    // most common first, as [[r, g, b], ...].
    function palette(img, k) {
        const pts = samplePixels(img);
        if (pts.length === 0) {
            return [];
        }
        // most common color on a 16-level grid
        const bins = new Map();
        for (const q of pts) {
            const key = (q[0] >> 4) << 8 | (q[1] >> 4) << 4 | (q[2] >> 4);
            bins.set(key, (bins.get(key) || 0) + 1);
        }
        let bestKey = 0,
            bestN = -1;
        for (const [key, n] of bins) {
            if (n > bestN) {
                bestN = n;
                bestKey = key;
            }
        }
        const centers = [pts.find(q => ((q[0] >> 4) << 8 | (q[1] >> 4) << 4 | (q[2] >> 4)) === bestKey).slice()];
        const near = new Float64Array(pts.length).fill(Infinity);
        while (centers.length < k) {
            const c = centers[centers.length - 1];
            let far = -1,
                farD = 0;
            for (let i = 0; i < pts.length; i++) {
                near[i] = Math.min(near[i], dist2(pts[i], c));
                if (near[i] > farD) {
                    farD = near[i];
                    far = i;
                }
            }
            if (far < 0 || farD < 1) {
                break;
            }
            centers.push(pts[far].slice());
        }
        const label = new Int32Array(pts.length);
        let counts = [];
        for (let iter = 0; iter < 12; iter++) {
            const sums = centers.map(() => [0, 0, 0]);
            counts = centers.map(() => 0);
            for (let i = 0; i < pts.length; i++) {
                let best = 0,
                    bd = Infinity;
                for (let c = 0; c < centers.length; c++) {
                    const d = dist2(pts[i], centers[c]);
                    if (d < bd) {
                        bd = d;
                        best = c;
                    }
                }
                label[i] = best;
                counts[best]++;
                sums[best][0] += pts[i][0];
                sums[best][1] += pts[i][1];
                sums[best][2] += pts[i][2];
            }
            for (let c = 0; c < centers.length; c++) {
                if (counts[c] > 0) {
                    centers[c] = sums[c].map(v => v / counts[c]);
                }
            }
        }
        return centers.map((c, i) => ({
                color: c.map(Math.round),
                n: counts[i]
            }))
            .filter(e => e.n > 0)
            .sort((a, b) => b.n - a.n)
            .map(e => e.color);
    }

    // Replace every pixel with the nearest palette color.
    function posterize(img, p) {
        const pal = p.palette || [];
        if (pal.length === 0) {
            return img;
        }
        const n = img.width * img.height,
            s = img.data;
        const out = newImage(img.width, img.height),
            o = out.data;
        const memo = new Map();
        for (let k = 0; k < n; k++) {
            const key = s[4 * k] << 16 | s[4 * k + 1] << 8 | s[4 * k + 2];
            let c = memo.get(key);
            if (c === undefined) {
                let bd = Infinity;
                const q = [s[4 * k], s[4 * k + 1], s[4 * k + 2]];
                for (let i = 0; i < pal.length; i++) {
                    const d = dist2(q, pal[i]);
                    if (d < bd) {
                        bd = d;
                        c = i;
                    }
                }
                memo.set(key, c);
            }
            o[4 * k] = pal[c][0];
            o[4 * k + 1] = pal[c][1];
            o[4 * k + 2] = pal[c][2];
            o[4 * k + 3] = s[4 * k + 3];
        }
        return out;
    }

    // Replace pixels within `tolerance` (RGB distance) of `color` by `fill`.
    function removeColor(img, p) {
        const out = copyImage(img);
        const fill = p.fill || [255, 255, 255];
        wpd.colorUtils.colorMask(img, p.color, p.tolerance).forEach((k) => {
            out.data[4 * k] = fill[0];
            out.data[4 * k + 1] = fill[1];
            out.data[4 * k + 2] = fill[2];
        });
        return out;
    }

    // Fill a rectangle (image pixels) with `fill`.
    function erase(img, p) {
        const out = copyImage(img);
        const x0 = Math.max(0, Math.round(p.x)),
            y0 = Math.max(0, Math.round(p.y));
        const x1 = Math.min(img.width, Math.round(p.x + p.width)),
            y1 = Math.min(img.height, Math.round(p.y + p.height));
        const fill = p.fill || [255, 255, 255];
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const k = 4 * (y * img.width + x);
                out.data[k] = fill[0];
                out.data[k + 1] = fill[1];
                out.data[k + 2] = fill[2];
                out.data[k + 3] = 255;
            }
        }
        return out;
    }

    // Typical color around a rectangle: the per-channel median of a 3 px
    // ring outside it (the paper around something to erase).
    function surroundingColor(img, x, y, width, height) {
        const vals = [
            [],
            [],
            []
        ];
        const x0 = Math.round(x),
            y0 = Math.round(y),
            x1 = Math.round(x + width),
            y1 = Math.round(y + height);
        for (let yy = y0 - 3; yy < y1 + 3; yy++) {
            for (let xx = x0 - 3; xx < x1 + 3; xx++) {
                const inside = xx >= x0 && xx < x1 && yy >= y0 && yy < y1;
                if (inside || xx < 0 || yy < 0 || xx >= img.width || yy >= img.height) {
                    continue;
                }
                const k = 4 * (yy * img.width + xx);
                vals[0].push(img.data[k]);
                vals[1].push(img.data[k + 1]);
                vals[2].push(img.data[k + 2]);
            }
        }
        if (vals[0].length === 0) {
            return [255, 255, 255];
        }
        return vals.map(v => wpd.stats.median(v, {
            upper: true
        }));
    }

    function hex(c) {
        return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    }

    return {
        boxBlur: boxBlur,
        gaussianBlur: gaussianBlur,
        extremum: extremum,
        estimateBackground: estimateBackground,
        flatten: flatten,
        median: median,
        sharpen: sharpen,
        threshold: threshold,
        palette: palette,
        posterize: posterize,
        removeColor: removeColor,
        erase: erase,
        surroundingColor: surroundingColor,
        hex: hex
    };
})();
