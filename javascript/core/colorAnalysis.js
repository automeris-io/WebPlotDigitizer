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

wpd.ColorGroup = (function() {
    var CGroup = function(tolerance) {
        var totalPixelCount = 0,
            averageColor = {
                r: 0,
                g: 0,
                b: 0
            };

        tolerance = tolerance == null ? 100 : tolerance;

        this.getPixelCount = function() {
            return totalPixelCount;
        };

        this.getAverageColor = function() {
            return averageColor;
        };

        this.isColorInGroup = function(r, g, b) {
            if (totalPixelCount === 0) {
                return true;
            }

            var dist = (averageColor.r - r) * (averageColor.r - r) +
                (averageColor.g - g) * (averageColor.g - g) +
                (averageColor.b - b) * (averageColor.b - b);

            return (dist <= tolerance * tolerance);
        };

        this.addPixel = function(r, g, b) {
            averageColor.r = (averageColor.r * totalPixelCount + r) / (totalPixelCount + 1.0);
            averageColor.g = (averageColor.g * totalPixelCount + g) / (totalPixelCount + 1.0);
            averageColor.b = (averageColor.b * totalPixelCount + b) / (totalPixelCount + 1.0);
            totalPixelCount = totalPixelCount + 1;
        };
    };
    return CGroup;
})();

// Series color discovery: the colors that make up a chart, as the color
// picker's chips and the digitize tool's `colors` list.
//  1. a histogram of RGB quantized to 5 bits per channel (mean color per bin)
//  2. mode seeking in CIELAB: the largest bin left becomes a center and takes
//     every bin within ΔE 10; the mode's color is its largest bin's mean (the
//     exact series color on clean images, not pulled toward edge blends)
//  3. anti-alias folding: a small mode near the segment from the background
//     to a bigger mode (within RGB distance 12, as renderers blend in sRGB)
//     is that mode's edge blend; its pixels count as the mode's `aaPixels`
//     instead of a color of their own
//  4. each mode is the background (the largest), neutral (chroma < 10: text,
//     axes, black or gray series) or chromatic
//  5. a color distance per mode: half the RGB distance to the nearest other
//     mode at least a quarter its size (tiny variants and blends don't
//     squeeze a series), within 30..120, so the series' pixels are in and
//     its neighbors out

wpd.colorAnalyzer = (function() {
    function srgbToLinear(c) {
        c /= 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }

    // CIELAB (D65) of an sRGB color
    function rgbToLab(r, g, b) {
        const R = srgbToLinear(r),
            G = srgbToLinear(g),
            B = srgbToLinear(b);
        const f = (t) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
        const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047),
            Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B),
            Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
        return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
    }

    // OKLab of an sRGB color, scaled by 100 (distances read like ΔE)
    function rgbToOklab(r, g, b) {
        const R = srgbToLinear(r),
            G = srgbToLinear(g),
            B = srgbToLinear(b);
        const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
        const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
        const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
        return [
            100 * (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s),
            100 * (1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s),
            100 * (0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)
        ];
    }

    function deltaE(a, b) {
        return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }

    function rgbDistance(a, b) {
        return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }

    // distance from p to the segment a-b and the position t along it (any
    // 3-D color space)
    function segment(p, a, b) {
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
            ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
        const L = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
        const t = L ? (ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / L : 0;
        const tc = Math.max(0, Math.min(1, t));
        return {
            d: rgbDistance(p, [a[0] + tc * ab[0], a[1] + tc * ab[1], a[2] + tc * ab[2]]),
            t: t
        };
    }

    // The palette of imageData (optionally of a box [x0, y0, x1, y1]):
    // [{r, g, b, pixels, aaPixels, percentage, aaPercentage, kind, distance}]
    // with the background first, then chromatic colors, then neutral ones,
    // each by pixel count. Modes under minShare of the pixels are left out.
    function getPalette(imageData, options) {
        const opts = options || {};
        const data = imageData.data;
        const W = imageData.width || 0;
        const box = opts.box && W ? opts.box : null;
        const minShare = opts.minShare != null ? opts.minShare : 0.0005;
        const maxModes = opts.maxModes || 64;
        const n = new Uint32Array(32768),
            sr = new Float64Array(32768),
            sg = new Float64Array(32768),
            sb = new Float64Array(32768);
        let total = 0;
        const add = (i) => {
            let r = data[i],
                g = data[i + 1],
                b = data[i + 2];
            if (data[i + 3] === 0) {
                r = g = b = 255;
            }
            const k = (r >> 3) << 10 | (g >> 3) << 5 | (b >> 3);
            n[k]++;
            sr[k] += r;
            sg[k] += g;
            sb[k] += b;
            total++;
        };
        if (box) {
            for (let y = box[1]; y < box[3]; y++) {
                for (let x = box[0]; x < box[2]; x++) {
                    add((y * W + x) * 4);
                }
            }
        } else {
            for (let i = 0; i < data.length; i += 4) {
                add(i);
            }
        }
        if (total === 0) {
            return [];
        }
        const bins = [];
        for (let k = 0; k < 32768; k++) {
            if (n[k]) {
                const rgb = [sr[k] / n[k], sg[k] / n[k], sb[k] / n[k]];
                bins.push({
                    n: n[k],
                    rgb: rgb,
                    lab: rgbToLab(rgb[0], rgb[1], rgb[2])
                });
            }
        }
        bins.sort((a, b) => b.n - a.n);
        // mode seeking
        const modes = [];
        for (const b of bins) {
            let best = null,
                bd = Infinity;
            for (const m of modes) {
                const d = deltaE(b.lab, m.lab);
                if (d < bd) {
                    bd = d;
                    best = m;
                }
            }
            if (best && bd < 10) {
                best.n += b.n;
            } else if (modes.length < maxModes) {
                modes.push({
                    lab: b.lab,
                    rgb: b.rgb,
                    n: b.n,
                    aa: 0
                });
            }
        }
        modes.sort((a, b) => b.n - a.n);
        // anti-alias folding
        const bg = modes[0];
        const kept = [bg];
        for (let k = 1; k < modes.length; k++) {
            const c = modes[k];
            let host = null;
            for (const o of kept) {
                if (o === bg || o.n <= c.n) {
                    continue;
                }
                const s = segment(c.rgb, bg.rgb, o.rgb);
                if (s.d < 12 && s.t > 0.05 && s.t < 0.98) {
                    host = o;
                    break;
                }
            }
            if (host) {
                host.aa += c.n;
            } else {
                kept.push(c);
            }
        }
        const shown = kept.filter(m => m === bg || m.n + m.aa >= total * minShare);
        for (const m of shown) {
            m.kind = m === bg ? 'background' : Math.hypot(m.lab[1], m.lab[2]) < 10 ? 'neutral' : 'chromatic';
            let gap = Infinity;
            for (const o of shown) {
                if (o !== m && o.n + o.aa >= 0.25 * (m.n + m.aa)) {
                    gap = Math.min(gap, rgbDistance(m.rgb, o.rgb));
                }
            }
            m.distance = Math.round(Math.max(30, Math.min(120, isFinite(gap) ? gap / 2 : 120)));
        }
        const order = {
            background: 0,
            chromatic: 1,
            neutral: 2
        };
        shown.sort((a, b) => order[a.kind] - order[b.kind] || (b.n + b.aa) - (a.n + a.aa));
        return shown.map(m => ({
            r: Math.round(m.rgb[0]),
            g: Math.round(m.rgb[1]),
            b: Math.round(m.rgb[2]),
            pixels: m.n,
            aaPixels: m.aa,
            percentage: 100 * m.n / total,
            aaPercentage: 100 * m.aa / total,
            kind: m.kind,
            distance: m.distance
        }));
    }

    // The palette color nearest to rgb within ΔE maxDeltaE (12), or null.
    function snapToPalette(rgb, palette, maxDeltaE) {
        const lab = rgbToLab(rgb[0], rgb[1], rgb[2]);
        let best = null,
            bd = maxDeltaE != null ? maxDeltaE : 12;
        for (const c of palette || []) {
            const d = deltaE(lab, rgbToLab(c.r, c.g, c.b));
            if (d < bd) {
                bd = d;
                best = c;
            }
        }
        return best;
    }

    // The color under a click: the mean of the 3x3 neighbors that are close to
    // the clicked pixel (RGB distance < 40), so one anti-aliased pixel does
    // not decide. Transparent pixels count as white.
    function sampleColor(imageData, x, y) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        const at = (px, py) => {
            const i = (py * W + px) * 4;
            return d[i + 3] === 0 ? [255, 255, 255] : [d[i], d[i + 1], d[i + 2]];
        };
        const c = at(x, y);
        const sum = [0, 0, 0];
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const px = x + dx,
                    py = y + dy;
                if (px < 0 || py < 0 || px >= W || py >= H) {
                    continue;
                }
                const q = at(px, py);
                if (rgbDistance(q, c) < 40) {
                    sum[0] += q[0];
                    sum[1] += q[1];
                    sum[2] += q[2];
                    n++;
                }
            }
        }
        return sum.map(v => Math.round(v / n));
    }

    // the palette (kept under this name for older callers)
    function getTopColors(imageData) {
        return getPalette(imageData);
    }

    return {
        getPalette: getPalette,
        getTopColors: getTopColors,
        snapToPalette: snapToPalette,
        sampleColor: sampleColor,
        rgbToLab: rgbToLab,
        rgbToOklab: rgbToOklab,
        deltaE: deltaE
    };
})();
