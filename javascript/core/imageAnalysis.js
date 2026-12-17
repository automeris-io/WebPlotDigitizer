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

// Scale bar detection (threshold, connected components) and the Otsu
// threshold the cleaning ops use. Images are
// ImageData-like {width, height, data}; pixel (i, j) covers i..i+1 and
// j..j+1, so its center is (i + 0.5, j + 0.5). Nothing here touches the DOM.
wpd.imageAnalysis = (function() {

    // ------------------------------------------------------------ values

    // 0..255 value of pixel index p: 'r', 'g', 'b' or (default) luminance
    // with Rec. 601 weights.
    function value(data, p, channel) {
        const i = 4 * p;
        switch (channel) {
            case 'r':
                return data[i];
            case 'g':
                return data[i + 1];
            case 'b':
                return data[i + 2];
            default:
                return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
    }

    // ------------------------------------------------------------ regions

    // The whole image as a region.
    function imageRegion(img) {
        return {
            x0: 0,
            y0: 0,
            width: img.width,
            height: img.height,
            data: new Uint8Array(img.width * img.height).fill(1)
        };
    }

    // ------------------------------------------------------------ threshold

    function histogram(img, region, channel) {
        const hist = new Float64Array(256);
        for (let j = 0; j < region.height; j++) {
            for (let i = 0; i < region.width; i++) {
                if (region.data[j * region.width + i]) {
                    const v = value(img.data, (region.y0 + j) * img.width + region.x0 + i, channel);
                    hist[Math.min(255, Math.max(0, Math.round(v)))]++;
                }
            }
        }
        return hist;
    }

    // Otsu's threshold: values <= t form one class, values > t the other.
    function otsu(hist) {
        let total = 0,
            sumAll = 0;
        for (let t = 0; t < 256; t++) {
            total += hist[t];
            sumAll += t * hist[t];
        }
        let w0 = 0,
            sum0 = 0,
            best = -1,
            first = 127,
            last = 127;
        for (let t = 0; t < 255; t++) {
            w0 += hist[t];
            sum0 += t * hist[t];
            const w1 = total - w0;
            if (w0 === 0 || w1 === 0) {
                continue;
            }
            const m0 = sum0 / w0,
                m1 = (sumAll - sum0) / w1;
            const between = w0 * w1 * (m0 - m1) * (m0 - m1);
            if (between > best * (1 + 1e-12)) {
                best = between;
                first = last = t;
            } else if (between >= best * (1 - 1e-12)) {
                // empty bins tie: take the middle of the gap between levels
                last = t;
            }
        }
        return Math.floor((first + last) / 2);
    }

    // Foreground mask over the region: 'dark' objects are <= threshold,
    // 'light' ones > threshold.
    function thresholdRegion(img, region, channel, threshold, polarity) {
        const mask = new Uint8Array(region.width * region.height);
        for (let j = 0; j < region.height; j++) {
            for (let i = 0; i < region.width; i++) {
                const k = j * region.width + i;
                if (!region.data[k]) {
                    continue;
                }
                const v = value(img.data, (region.y0 + j) * img.width + region.x0 + i, channel);
                mask[k] = polarity === 'light' ? (v > threshold ? 1 : 0) : (v <= threshold ? 1 : 0);
            }
        }
        return mask;
    }

    // ------------------------------------------------------------ components

    // 8-connected components of a w x h mask: {labels, components: [{label,
    // area, pixels (indices)}]}.
    function components(mask, w, h) {
        const labels = new Int32Array(w * h);
        const out = [];
        const stack = [];
        let next = 1;
        for (let start = 0; start < w * h; start++) {
            if (!mask[start] || labels[start]) {
                continue;
            }
            const label = next++;
            const pixels = [];
            labels[start] = label;
            stack.push(start);
            while (stack.length) {
                const p = stack.pop();
                pixels.push(p);
                const x = p % w,
                    y = (p - x) / w;
                for (let dy = -1; dy <= 1; dy++) {
                    const yy = y + dy;
                    if (yy < 0 || yy >= h) {
                        continue;
                    }
                    for (let dx = -1; dx <= 1; dx++) {
                        const xx = x + dx;
                        if (xx < 0 || xx >= w || (dx === 0 && dy === 0)) {
                            continue;
                        }
                        const q = yy * w + xx;
                        if (mask[q] && !labels[q]) {
                            labels[q] = label;
                            stack.push(q);
                        }
                    }
                }
            }
            out.push({
                label: label,
                area: pixels.length,
                pixels: pixels
            });
        }
        return {
            labels: labels,
            components: out
        };
    }

    // ------------------------------------------------------------ scale bar

    // Find a solid scale bar: a long, thin, filled rectangle, dark on light
    // or light on dark. Its length is measured to a fraction of a pixel from
    // the partial coverage of its end pixels. Returns null or {x0, x1, y,
    // length, thickness, polarity}.
    function detectScaleBar(img) {
        const region = imageRegion(img);
        const t = otsu(histogram(img, region, 'l'));
        let best = null;
        for (const polarity of ['dark', 'light']) {
            const mask = thresholdRegion(img, region, 'l', t, polarity);
            const cc = components(mask, img.width, img.height);
            for (const comp of cc.components) {
                if (comp.area < 12) {
                    continue;
                }
                let xmin = Infinity,
                    xmax = -Infinity,
                    ymin = Infinity,
                    ymax = -Infinity;
                for (const p of comp.pixels) {
                    const x = p % img.width,
                        y = (p - x) / img.width;
                    xmin = Math.min(xmin, x);
                    xmax = Math.max(xmax, x);
                    ymin = Math.min(ymin, y);
                    ymax = Math.max(ymax, y);
                }
                const bw = xmax - xmin + 1,
                    bh = ymax - ymin + 1;
                const fill = comp.area / (bw * bh);
                const aspect = bw / bh;
                if (fill < 0.85 || aspect < 5 || bh < 2 || bw < 0.03 * img.width || bw > 0.7 * img.width) {
                    continue;
                }
                // prefer bars in the lower part and near the corners
                const cy = (ymin + ymax) / 2 / img.height;
                const cx = Math.min(xmin, img.width - 1 - xmax) / img.width;
                const score = fill * Math.min(aspect / 8, 1) * (1 + cy) * (1.5 - Math.min(cx, 0.5)) * Math.sqrt(bw);
                if (best == null || score > best.score) {
                    best = {
                        score: score,
                        polarity: polarity,
                        xmin: xmin,
                        xmax: xmax,
                        ymin: ymin,
                        ymax: ymax
                    };
                }
            }
        }
        if (best == null) {
            return null;
        }
        // coverage-weighted length over the bar's inner rows
        const fgLevel = [],
            bgLevel = [];
        const ymid = Math.round((best.ymin + best.ymax) / 2);
        for (let x = best.xmin + 1; x < best.xmax; x++) {
            fgLevel.push(value(img.data, ymid * img.width + x, 'l'));
        }
        for (let y = best.ymin; y <= best.ymax; y++) {
            for (const x of [best.xmin - 3, best.xmax + 3]) {
                if (x >= 0 && x < img.width) {
                    bgLevel.push(value(img.data, y * img.width + x, 'l'));
                }
            }
        }
        const median = (arr) => {
            const s = arr.slice().sort((p, q) => p - q);
            return s.length ? s[Math.floor(s.length / 2)] : 0;
        };
        const F = median(fgLevel),
            Bk = median(bgLevel.length ? bgLevel : [best.polarity === 'dark' ? 255 : 0]);
        const rows = [];
        for (let y = best.ymin; y <= best.ymax; y++) {
            if (best.ymax - best.ymin >= 2 && (y === best.ymin || y === best.ymax)) {
                continue;
            }
            let len = 0,
                left = null;
            for (let x = Math.max(0, best.xmin - 2); x <= Math.min(img.width - 1, best.xmax + 2); x++) {
                const c = Math.min(1, Math.max(0, (value(img.data, y * img.width + x, 'l') - Bk) / (F - Bk)));
                len += c;
                if (x === best.xmin) {
                    // the left end: the fully covered side of the first pixel
                    left = x + 1 - c - (x > 0 ? Math.min(1, Math.max(0,
                        (value(img.data, y * img.width + x - 1, 'l') - Bk) / (F - Bk))) : 0);
                }
            }
            rows.push({
                len: len,
                left: left
            });
        }
        const length = rows.reduce((s, r) => s + r.len, 0) / rows.length;
        const x0 = rows.reduce((s, r) => s + r.left, 0) / rows.length;
        return {
            x0: x0,
            x1: x0 + length,
            y: (best.ymin + best.ymax + 1) / 2,
            length: length,
            thickness: best.ymax - best.ymin + 1,
            polarity: best.polarity
        };
    }

    return {
        value: value,
        imageRegion: imageRegion,
        histogram: histogram,
        otsu: otsu,
        thresholdRegion: thresholdRegion,
        components: components,
        detectScaleBar: detectScaleBar
    };
})();
