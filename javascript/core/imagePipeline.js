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

// Non-destructive image editing: an image is its original pixels plus an
// ordered list of operations ("ops"). Every op is a plain JSON object
// {type, ...params}, so an edit list is small, can be saved in a project and
// replayed exactly.
//
// Geometric ops (crop, rotate, flip, perspective, resample) also give the
// mapping between their input and output pixel coordinates, so everything
// placed on the image (calibration points, data points, measurements, masks)
// can be moved with it. Coordinates are continuous: pixel (i, j) covers
// [i, i+1) x [j, j+1) and its center is (i + 0.5, j + 0.5).
//
// Tone adjustments are not ops in the list but one trailing set of
// parameters (see adjust()), by default applied only to what is displayed.
//
// Nothing here touches the DOM, so the module also runs in Node.
wpd.imagePipeline = (function() {

    const WHITE = [255, 255, 255, 255];

    function createImageData(width, height) {
        if (typeof ImageData !== 'undefined') {
            return new ImageData(width, height);
        }
        return {
            width: width,
            height: height,
            data: new Uint8ClampedArray(width * height * 4)
        };
    }

    function cloneImageData(img) {
        const out = createImageData(img.width, img.height);
        out.data.set(img.data);
        return out;
    }

    // Bilinear sample at continuous position (x, y); outside the image gives
    // `fill`. Writes RGBA into out[o..o+3].
    function sampleBilinear(img, x, y, out, o, fill) {
        const w = img.width,
            h = img.height,
            d = img.data;
        const u = x - 0.5,
            v = y - 0.5;
        if (u < -0.5 || v < -0.5 || u > w - 0.5 || v > h - 0.5) {
            out[o] = fill[0];
            out[o + 1] = fill[1];
            out[o + 2] = fill[2];
            out[o + 3] = fill[3];
            return;
        }
        let x0 = Math.floor(u),
            y0 = Math.floor(v);
        const fx = u - x0,
            fy = v - y0;
        let x1 = x0 + 1,
            y1 = y0 + 1;
        // clamp to the edge pixels (half a pixel past the border)
        x0 = x0 < 0 ? 0 : x0;
        y0 = y0 < 0 ? 0 : y0;
        x1 = x1 > w - 1 ? w - 1 : x1;
        y1 = y1 > h - 1 ? h - 1 : y1;
        const i00 = (y0 * w + x0) * 4,
            i10 = (y0 * w + x1) * 4,
            i01 = (y1 * w + x0) * 4,
            i11 = (y1 * w + x1) * 4;
        const w00 = (1 - fx) * (1 - fy),
            w10 = fx * (1 - fy),
            w01 = (1 - fx) * fy,
            w11 = fx * fy;
        for (let c = 0; c < 4; c++) {
            out[o + c] = d[i00 + c] * w00 + d[i10 + c] * w10 + d[i01 + c] * w01 + d[i11 + c] * w11;
        }
    }

    // Fill the output by mapping each output pixel center back to the input.
    function warp(img, outW, outH, inverse, fill) {
        const out = createImageData(outW, outH);
        const od = out.data;
        fill = fill || WHITE;
        for (let j = 0; j < outH; j++) {
            for (let i = 0; i < outW; i++) {
                const p = inverse(i + 0.5, j + 0.5);
                sampleBilinear(img, p.x, p.y, od, (j * outW + i) * 4, fill);
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- homography

    // Solve A x = b in place (Gaussian elimination, partial pivoting).
    function solveLinear(A, b) {
        const n = b.length;
        for (let col = 0; col < n; col++) {
            let piv = col;
            for (let r = col + 1; r < n; r++) {
                if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) {
                    piv = r;
                }
            }
            if (Math.abs(A[piv][col]) < 1e-12) {
                return null;
            }
            [A[col], A[piv]] = [A[piv], A[col]];
            [b[col], b[piv]] = [b[piv], b[col]];
            for (let r = col + 1; r < n; r++) {
                const f = A[r][col] / A[col][col];
                for (let c = col; c < n; c++) {
                    A[r][c] -= f * A[col][c];
                }
                b[r] -= f * b[col];
            }
        }
        const x = new Array(n);
        for (let r = n - 1; r >= 0; r--) {
            let s = b[r];
            for (let c = r + 1; c < n; c++) {
                s -= A[r][c] * x[c];
            }
            x[r] = s / A[r][r];
        }
        return x;
    }

    // Homography H (3x3, row-major array of 9) with H * src[k] ~ dst[k], k = 0..3.
    function solveHomography(src, dst) {
        const A = [],
            b = [];
        for (let k = 0; k < 4; k++) {
            const [x, y] = src[k],
                [u, v] = dst[k];
            A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
            b.push(u);
            A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
            b.push(v);
        }
        const h = solveLinear(A, b);
        if (h == null) {
            return null;
        }
        return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
    }

    function applyHomography(H, x, y) {
        const w = H[6] * x + H[7] * y + H[8];
        return {
            x: (H[0] * x + H[1] * y + H[2]) / w,
            y: (H[3] * x + H[4] * y + H[5]) / w
        };
    }

    function invert3(m) {
        const [a, b, c, d, e, f, g, h, i] = m;
        const A = e * i - f * h,
            B = -(d * i - f * g),
            C = d * h - e * g;
        const det = a * A + b * B + c * C;
        if (Math.abs(det) < 1e-18) {
            return null;
        }
        return [
            A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
            B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
            C / det, -(a * h - b * g) / det, (a * e - b * d) / det
        ];
    }

    // Output size for straightening the quad `corners` (TL, TR, BR, BL):
    // the mean lengths of opposite sides.
    function perspectiveOutputSize(corners) {
        const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
        const [tl, tr, br, bl] = corners;
        return {
            width: Math.max(1, Math.round((dist(tl, tr) + dist(bl, br)) / 2)),
            height: Math.max(1, Math.round((dist(tl, bl) + dist(tr, br)) / 2))
        };
    }

    function perspectiveMatrix(p) {
        const dst = [
            [0, 0],
            [p.width, 0],
            [p.width, p.height],
            [0, p.height]
        ];
        return solveHomography(p.corners, dst);
    }

    // ----------------------------------------------------------------- resample

    const KERNELS = {
        nearest: {
            support: 0.5,
            f: (t) => (t >= -0.5 && t < 0.5) ? 1 : 0
        },
        bilinear: {
            support: 1,
            f: (t) => {
                t = Math.abs(t);
                return t < 1 ? 1 - t : 0;
            }
        },
        // Keys cubic convolution, a = -0.5 (Catmull-Rom)
        bicubic: {
            support: 2,
            f: (t) => {
                const a = -0.5;
                t = Math.abs(t);
                if (t <= 1) {
                    return (a + 2) * t * t * t - (a + 3) * t * t + 1;
                }
                if (t < 2) {
                    return a * t * t * t - 5 * a * t * t + 8 * a * t - 4 * a;
                }
                return 0;
            }
        },
        lanczos: {
            support: 3,
            f: (t) => {
                if (t === 0) {
                    return 1;
                }
                if (Math.abs(t) >= 3) {
                    return 0;
                }
                const pt = Math.PI * t;
                return 3 * Math.sin(pt) * Math.sin(pt / 3) / (pt * pt);
            }
        }
    };

    // Precomputed 1-D resampling weights from inSize to outSize samples.
    function resampleWeights(inSize, outSize, kernel) {
        const scale = outSize / inSize;
        const stretch = scale < 1 ? 1 / scale : 1; // widen the kernel when shrinking
        const support = kernel.support * stretch;
        const table = [];
        for (let o = 0; o < outSize; o++) {
            const center = (o + 0.5) / scale; // continuous input position
            const lo = Math.max(0, Math.floor(center - support - 0.5));
            const hi = Math.min(inSize - 1, Math.ceil(center + support - 0.5));
            const idx = [],
                wts = [];
            let sum = 0;
            for (let k = lo; k <= hi; k++) {
                const wgt = kernel.f((k + 0.5 - center) / stretch);
                if (wgt !== 0) {
                    idx.push(k);
                    wts.push(wgt);
                    sum += wgt;
                }
            }
            if (sum === 0) {
                idx.push(Math.min(inSize - 1, Math.max(0, Math.floor(center))));
                wts.push(1);
                sum = 1;
            }
            table.push({
                idx: idx,
                wts: wts.map((v) => v / sum)
            });
        }
        return table;
    }

    function resampleImage(img, outW, outH, method) {
        const kernel = KERNELS[method] || KERNELS.bicubic;
        const w = img.width,
            h = img.height,
            d = img.data;
        // horizontal pass into a float buffer, then vertical pass
        const tx = resampleWeights(w, outW, kernel);
        const tmp = new Float32Array(outW * h * 4);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < outW; x++) {
                const {
                    idx,
                    wts
                } = tx[x];
                const o = (y * outW + x) * 4;
                for (let k = 0; k < idx.length; k++) {
                    const i = (y * w + idx[k]) * 4,
                        wk = wts[k];
                    tmp[o] += d[i] * wk;
                    tmp[o + 1] += d[i + 1] * wk;
                    tmp[o + 2] += d[i + 2] * wk;
                    tmp[o + 3] += d[i + 3] * wk;
                }
            }
        }
        const ty = resampleWeights(h, outH, kernel);
        const out = createImageData(outW, outH);
        const od = out.data;
        for (let y = 0; y < outH; y++) {
            const {
                idx,
                wts
            } = ty[y];
            for (let x = 0; x < outW; x++) {
                let r = 0,
                    g = 0,
                    b = 0,
                    a = 0;
                for (let k = 0; k < idx.length; k++) {
                    const i = (idx[k] * outW + x) * 4,
                        wk = wts[k];
                    r += tmp[i] * wk;
                    g += tmp[i + 1] * wk;
                    b += tmp[i + 2] * wk;
                    a += tmp[i + 3] * wk;
                }
                const o = (y * outW + x) * 4;
                od[o] = r; // Uint8ClampedArray rounds and clamps
                od[o + 1] = g;
                od[o + 2] = b;
                od[o + 3] = a;
            }
        }
        return out;
    }

    // ---------------------------------------------------------------------- ops

    function rotationGeometry(degrees, w, h) {
        const t = degrees * Math.PI / 180;
        let cos = Math.cos(t),
            sin = Math.sin(t);
        // exact quarter turns
        if (Math.abs(cos) < 1e-12) cos = 0;
        if (Math.abs(sin) < 1e-12) sin = 0;
        const outW = Math.max(1, Math.ceil(Math.abs(w * cos) + Math.abs(h * sin) - 1e-6));
        const outH = Math.max(1, Math.ceil(Math.abs(w * sin) + Math.abs(h * cos) - 1e-6));
        const cx = w / 2,
            cy = h / 2,
            ox = outW / 2,
            oy = outH / 2;
        return {
            width: outW,
            height: outH,
            // positive degrees turn the picture clockwise on screen (y down)
            forward: (x, y) => ({
                x: ox + (x - cx) * cos - (y - cy) * sin,
                y: oy + (x - cx) * sin + (y - cy) * cos
            }),
            inverse: (x, y) => ({
                x: cx + (x - ox) * cos + (y - oy) * sin,
                y: cy - (x - ox) * sin + (y - oy) * cos
            })
        };
    }

    // Each op: geometry(p, w, h) -> {width, height, forward, inverse} for
    // geometric ops; apply(img, p) -> new image; describe(p) -> log text.
    const OPS = {
        crop: {
            geometric: true,
            geometry: (p) => ({
                width: p.width,
                height: p.height,
                forward: (x, y) => ({
                    x: x - p.x,
                    y: y - p.y
                }),
                inverse: (x, y) => ({
                    x: x + p.x,
                    y: y + p.y
                })
            }),
            apply: (img, p) => {
                const out = createImageData(p.width, p.height);
                for (let j = 0; j < p.height; j++) {
                    const sy = j + p.y;
                    for (let i = 0; i < p.width; i++) {
                        const sx = i + p.x,
                            o = (j * p.width + i) * 4;
                        if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) {
                            out.data.set(WHITE, o);
                        } else {
                            const s = (sy * img.width + sx) * 4;
                            out.data[o] = img.data[s];
                            out.data[o + 1] = img.data[s + 1];
                            out.data[o + 2] = img.data[s + 2];
                            out.data[o + 3] = img.data[s + 3];
                        }
                    }
                }
                return out;
            },
            describe: (p) => `crop to ${p.width}×${p.height} px at (${p.x}, ${p.y})`
        },
        rotate: {
            geometric: true,
            geometry: (p, w, h) => rotationGeometry(p.degrees, w, h),
            apply: (img, p) => {
                const g = rotationGeometry(p.degrees, img.width, img.height);
                return warp(img, g.width, g.height, g.inverse, p.fill || WHITE);
            },
            describe: (p) => `rotate ${formatNumber(Math.abs(p.degrees))}° ${p.degrees >= 0 ? 'clockwise' : 'counter-clockwise'}` +
                (p.auto ? ' (straighten)' : '')
        },
        flip: {
            geometric: true,
            geometry: (p, w, h) => ({
                width: w,
                height: h,
                forward: p.axis === 'v' ? (x, y) => ({
                    x: x,
                    y: h - y
                }) : (x, y) => ({
                    x: w - x,
                    y: y
                }),
                inverse: p.axis === 'v' ? (x, y) => ({
                    x: x,
                    y: h - y
                }) : (x, y) => ({
                    x: w - x,
                    y: y
                })
            }),
            apply: (img, p) => {
                const w = img.width,
                    h = img.height,
                    out = createImageData(w, h);
                for (let j = 0; j < h; j++) {
                    for (let i = 0; i < w; i++) {
                        const si = p.axis === 'v' ? i : w - 1 - i,
                            sj = p.axis === 'v' ? h - 1 - j : j;
                        const s = (sj * w + si) * 4,
                            o = (j * w + i) * 4;
                        out.data[o] = img.data[s];
                        out.data[o + 1] = img.data[s + 1];
                        out.data[o + 2] = img.data[s + 2];
                        out.data[o + 3] = img.data[s + 3];
                    }
                }
                return out;
            },
            describe: (p) => p.axis === 'v' ? 'flip vertically' : 'flip horizontally'
        },
        perspective: {
            geometric: true,
            geometry: (p) => {
                const H = perspectiveMatrix(p),
                    Hi = invert3(H);
                return {
                    width: p.width,
                    height: p.height,
                    forward: (x, y) => applyHomography(H, x, y),
                    inverse: (x, y) => applyHomography(Hi, x, y)
                };
            },
            apply: (img, p) => {
                const Hi = invert3(perspectiveMatrix(p));
                return warp(img, p.width, p.height, (x, y) => applyHomography(Hi, x, y), WHITE);
            },
            describe: (p) => `perspective correction to ${p.width}×${p.height} px`
        },
        resample: {
            geometric: true,
            geometry: (p, w, h) => {
                const W = Math.max(1, Math.round(w * p.scale)),
                    Hh = Math.max(1, Math.round(h * p.scale));
                const sx = W / w,
                    sy = Hh / h;
                return {
                    width: W,
                    height: Hh,
                    forward: (x, y) => ({
                        x: x * sx,
                        y: y * sy
                    }),
                    inverse: (x, y) => ({
                        x: x / sx,
                        y: y / sy
                    })
                };
            },
            apply: (img, p) => resampleImage(img,
                Math.max(1, Math.round(img.width * p.scale)),
                Math.max(1, Math.round(img.height * p.scale)), p.method),
            describe: (p) => `resize ×${formatNumber(p.scale)} (${p.method || 'bicubic'})`
        },
        // Paint pixels (indices into this op's input image, run-length
        // encoded as [[start, count], ...]) with a fill color. Used for grid
        // removal, so the original pixels are kept and the removal is undoable.
        // mode 'repair': the pixels (and pixels2, the lines the other way) are
        // grid lines repaired by wpd.gridRemoval (p.colors, p.paper) instead.
        paint: {
            geometric: false,
            apply: (img, p) => {
                if (p.mode === 'repair') {
                    const sets = [p.pixels, p.pixels2 || []].map((runs) => {
                        const set = new Set();
                        for (const [start, count] of runs) {
                            for (let k = start; k < start + count; k++) {
                                set.add(k);
                            }
                        }
                        return set;
                    });
                    return wpd.gridRemoval.repair(img, sets, {
                        colors: p.colors,
                        paper: p.paper
                    });
                }
                const out = cloneImageData(img),
                    n = img.width * img.height;
                const fill = p.fill || WHITE;
                for (const [start, count] of p.pixels) {
                    for (let k = start; k < start + count && k < n; k++) {
                        out.data[k * 4] = fill[0];
                        out.data[k * 4 + 1] = fill[1];
                        out.data[k * 4 + 2] = fill[2];
                        out.data[k * 4 + 3] = 255;
                    }
                }
                return out;
            },
            describe: (p) => p.reason === 'grid' ? 'remove grid lines' : 'paint pixels'
        },
        // cleaning (wpd.imageCleaning)
        flatten: {
            geometric: false,
            apply: (img, p) => wpd.imageCleaning.flatten(img, p),
            describe: (p) => `flatten ${p.background === 'dark' ? 'dark' : 'light'} background (radius ${p.radius} px)`
        },
        median: {
            geometric: false,
            apply: (img, p) => wpd.imageCleaning.median(img, p),
            describe: (p) => `remove noise (median ${p.radius === 2 ? '5×5' : '3×3'})`
        },
        sharpen: {
            geometric: false,
            apply: (img, p) => wpd.imageCleaning.sharpen(img, p),
            describe: (p) => `sharpen (amount ${formatNumber(p.amount)}, radius ${formatNumber(p.radius)} px)`
        },
        threshold: {
            geometric: false,
            apply: (img, p) => wpd.imageCleaning.threshold(img, p),
            describe: (p) => p.method === 'adaptive' ? `black and white (adaptive, ${p.window} px window)` : 'black and white' + (p.level != null ? ` (level ${p.level})` : ' (automatic level)')
        },
        posterize: {
            geometric: false,
            apply: (img, p) => wpd.imageCleaning.posterize(img, p),
            describe: (p) => `reduce to ${p.palette.length} colors`
        },
        removeColor: {
            geometric: false,
            apply: (img, p) => wpd.imageCleaning.removeColor(img, p),
            describe: (p) => `remove color ${wpd.imageCleaning.hex(p.color)} (tolerance ${p.tolerance})`
        },
        erase: {
            geometric: false,
            apply: (img, p) => wpd.imageCleaning.erase(img, p),
            describe: (p) => `erase ${Math.round(p.width)}×${Math.round(p.height)} px at (${Math.round(p.x)}, ${Math.round(p.y)})`
        }
    };

    function formatNumber(v) {
        return String(Math.round(v * 100) / 100);
    }

    function isGeometric(op) {
        return OPS[op.type] != null && OPS[op.type].geometric;
    }

    function applyOp(img, op) {
        const def = OPS[op.type];
        if (def == null) {
            throw new Error('unknown image op: ' + op.type);
        }
        return def.apply(img, op);
    }

    function describeOp(op) {
        const def = OPS[op.type];
        return def ? def.describe(op) : op.type;
    }

    // Geometry of one op for an input of size w x h; identity for pixel ops.
    function opGeometry(op, w, h) {
        if (isGeometric(op)) {
            return OPS[op.type].geometry(op, w, h);
        }
        const id = (x, y) => ({
            x: x,
            y: y
        });
        return {
            width: w,
            height: h,
            forward: id,
            inverse: id
        };
    }

    // Combined mapping through `ops` for an input of size w x h.
    function composeGeometry(ops, w, h) {
        const steps = [];
        let cw = w,
            ch = h;
        for (const op of ops) {
            const g = opGeometry(op, cw, ch);
            steps.push(g);
            cw = g.width;
            ch = g.height;
        }
        return {
            width: cw,
            height: ch,
            forward: (x, y) => {
                let p = {
                    x: x,
                    y: y
                };
                for (const g of steps) {
                    p = g.forward(p.x, p.y);
                }
                return p;
            },
            inverse: (x, y) => {
                let p = {
                    x: x,
                    y: y
                };
                for (let k = steps.length - 1; k >= 0; k--) {
                    p = steps[k].inverse(p.x, p.y);
                }
                return p;
            }
        };
    }

    // Images a render cache keeps: the last two results (the recorded edits
    // and a preview of one more op), and checkpoints after the slowest ops
    // (rotations, filters...) so that undoing or changing an op reruns
    // only the cheap ones after it. Each kept image is a full copy of the
    // image, so their number is bounded.
    const CACHE_LAST = 2;
    const CACHE_CHECKPOINTS = 3;
    const CHECKPOINT_MS = 30;

    // Apply ops in order. `cache` (optional, an object the caller keeps)
    // remembers each op's key and some of the results (see above), so that
    // editing the end of the list only reruns the ops after the first change
    // (from the nearest image kept before it). cache.applied counts the ops
    // run.
    function renderOps(src, ops, cache) {
        if (cache == null) {
            return ops.reduce((img, op) => applyOp(img, op), src);
        }
        if (cache.src !== src) {
            cache.src = src;
            cache.keys = [];
            cache.images = [];
            cache.costs = [];
        }
        cache.applied = cache.applied || 0;
        let same = 0;
        while (same < ops.length && same < cache.keys.length &&
            cache.keys[same] === JSON.stringify(ops[same])) {
            same++;
        }
        cache.keys.length = same;
        cache.images.length = same;
        cache.costs.length = same;
        // from the last image kept within the unchanged ops
        let k = same - 1;
        while (k >= 0 && cache.images[k] == null) {
            k--;
        }
        let img = k >= 0 ? cache.images[k] : src;
        for (let j = k + 1; j < ops.length; j++) {
            const t0 = Date.now();
            img = applyOp(img, ops[j]);
            cache.applied++;
            if (j >= same) {
                cache.keys.push(JSON.stringify(ops[j]));
                cache.costs.push(Date.now() - t0);
            }
            cache.images[j] = img;
        }
        trimCache(cache);
        return img;
    }

    function trimCache(cache) {
        const n = cache.images.length;
        const keep = new Set();
        for (let j = Math.max(0, n - CACHE_LAST); j < n; j++) {
            keep.add(j);
        }
        // the newest slow ops
        let checkpoints = 0;
        for (let j = n - 1 - CACHE_LAST; j >= 0 && checkpoints < CACHE_CHECKPOINTS; j--) {
            if (cache.costs[j] >= CHECKPOINT_MS) {
                keep.add(j);
                checkpoints++;
            }
        }
        for (let j = 0; j < n; j++) {
            if (!keep.has(j)) {
                cache.images[j] = null;
            }
        }
    }

    // ------------------------------------------------------------ tone adjust

    function defaultAdjust() {
        return {
            brightness: 0, // -100..100
            contrast: 0, // -100..100
            gamma: 1, // 0.1..10
            black: 0, // levels input black point
            white: 255, // levels input white point
            channel: 'rgb', // rgb | r | g | b | l (show one channel as gray)
            invert: false,
            grayscale: false,
            polarity: false, // dark-theme charts: flip lightness, keep hue
            use: 'view' // 'view': display only; 'extract': also used by extraction
        };
    }

    function isIdentityAdjust(a) {
        if (a == null) {
            return true;
        }
        const d = defaultAdjust();
        return ['brightness', 'contrast', 'gamma', 'black', 'white', 'channel', 'invert',
            'grayscale', 'polarity'
        ].every((k) => a[k] == null || a[k] === d[k]);
    }

    function toneLUT(a) {
        const lut = new Uint8ClampedArray(256);
        const black = a.black != null ? a.black : 0,
            white = a.white != null ? a.white : 255;
        const range = Math.max(1, white - black);
        const gamma = a.gamma > 0 ? a.gamma : 1;
        const contrast = (a.contrast || 0) / 100,
            brightness = (a.brightness || 0) / 100;
        // contrast slope: 0 -> 1, +100 -> steep, -100 -> flat
        const slope = contrast >= 0 ? 1 / Math.max(0.01, 1 - contrast) : 1 + contrast;
        for (let v = 0; v < 256; v++) {
            let t = (v - black) / range;
            t = t < 0 ? 0 : (t > 1 ? 1 : t);
            t = Math.pow(t, 1 / gamma);
            t = (t - 0.5) * slope + 0.5 + brightness;
            if (a.invert) {
                t = 1 - t;
            }
            lut[v] = t * 255;
        }
        return lut;
    }

    function adjust(img, a) {
        if (isIdentityAdjust(a)) {
            return img;
        }
        const out = createImageData(img.width, img.height);
        const s = img.data,
            o = out.data,
            lut = toneLUT(a);
        const channel = a.channel || 'rgb';
        for (let i = 0; i < s.length; i += 4) {
            let r = s[i],
                g = s[i + 1],
                b = s[i + 2];
            if (a.polarity) {
                const shift = 255 - 2 * wpd.colorUtils.luma(r, g, b);
                r += shift;
                g += shift;
                b += shift;
                r = r < 0 ? 0 : (r > 255 ? 255 : r);
                g = g < 0 ? 0 : (g > 255 ? 255 : g);
                b = b < 0 ? 0 : (b > 255 ? 255 : b);
            }
            if (channel !== 'rgb' || a.grayscale) {
                let v;
                if (channel === 'r') v = r;
                else if (channel === 'g') v = g;
                else if (channel === 'b') v = b;
                else v = wpd.colorUtils.luma(r, g, b);
                r = g = b = v;
            }
            o[i] = lut[Math.round(r)];
            o[i + 1] = lut[Math.round(g)];
            o[i + 2] = lut[Math.round(b)];
            o[i + 3] = s[i + 3];
        }
        return out;
    }

    function describeAdjust(a) {
        if (isIdentityAdjust(a)) {
            return null;
        }
        const parts = [];
        if (a.polarity) parts.push('dark-theme flip');
        if (a.channel && a.channel !== 'rgb') parts.push('channel ' + a.channel.toUpperCase());
        if (a.grayscale) parts.push('grayscale');
        if (a.black || (a.white != null && a.white !== 255)) parts.push(`levels ${a.black}–${a.white}`);
        if (a.gamma != null && a.gamma !== 1) parts.push('gamma ' + formatNumber(a.gamma));
        if (a.brightness) parts.push('brightness ' + a.brightness);
        if (a.contrast) parts.push('contrast ' + a.contrast);
        if (a.invert) parts.push('invert');
        return 'adjust: ' + parts.join(', ') +
            (a.use === 'extract' ? ' (used for extraction)' : ' (display only)');
    }

    // Full render: the image used for extraction and the image displayed.
    // edits = {ops: [...], grid: {pixels, fill} | null, adjust: {...} | null};
    // grid removal paints pixels of the image after all ops.
    function render(src, edits, cache) {
        const ops = (edits && edits.ops) || [];
        let geometric = renderOps(src, ops, cache);
        // grid removal and tone adjustment: the last two results of each are
        // kept (the recorded settings and a preview's; the same input and
        // settings give the same image)
        const memo = (name, input, key, make) => {
            if (cache == null) {
                return make();
            }
            const list = cache[name] = cache[name] || [];
            const hit = list.find((m) => m.input === input && m.key === key);
            if (hit != null) {
                return hit.output;
            }
            const output = make();
            list.unshift({
                input: input,
                key: key,
                output: output
            });
            list.length = Math.min(list.length, 2);
            return output;
        };
        if (edits && edits.grid != null) {
            const base = geometric;
            geometric = memo('grid', base, JSON.stringify(edits.grid), () => applyOp(base, {
                type: 'paint',
                pixels: edits.grid.pixels,
                pixels2: edits.grid.pixels2,
                fill: edits.grid.fill,
                mode: edits.grid.mode,
                colors: edits.grid.colors,
                paper: edits.grid.paper,
                reason: 'grid'
            }));
        }
        const a = edits && edits.adjust;
        const view = isIdentityAdjust(a) ? geometric : memo('adjust', geometric, JSON.stringify(a), () => adjust(geometric, a));
        return {
            extract: (a && a.use === 'extract') ? view : geometric,
            view: view
        };
    }

    // ------------------------------------------------------------ deskew

    // Estimate how far (degrees, clockwise positive) the image content is
    // rotated from upright, using projection profiles of dark pixels: axis
    // lines, gridlines and text rows make the row (and column) histograms
    // sharpest when they are level. Returns {degrees, confidence} where
    // confidence > 1 means a clear peak (best score over the median score).
    function estimateSkew(img, options) {
        options = options || {};
        const maxAngle = options.maxAngle != null ? options.maxAngle : 10;
        const w = img.width,
            h = img.height,
            d = img.data;
        // luminance threshold halfway between the paper (90th percentile)
        // and the darkest ink (2nd percentile)
        const hist = new Uint32Array(256);
        const step = Math.max(1, Math.floor(Math.sqrt(w * h / 250000)));
        for (let y = 0; y < h; y += step) {
            for (let x = 0; x < w; x += step) {
                const i = (y * w + x) * 4;
                hist[Math.round(wpd.colorUtils.luma(d[i], d[i + 1], d[i + 2]))]++;
            }
        }
        let total = 0;
        for (let v = 0; v < 256; v++) total += hist[v];
        const pct = (q) => {
            let c = 0;
            for (let v = 0; v < 256; v++) {
                c += hist[v];
                if (c >= q * total) return v;
            }
            return 255;
        };
        const paper = pct(0.9),
            ink = pct(0.001);
        if (paper - ink < 30) {
            return {
                degrees: 0,
                confidence: 0
            };
        }
        const thr = (paper + ink) / 2;
        // ink pixels, weighted by darkness (keeps anti-aliasing information)
        const xs = [],
            ys = [],
            ws = [];
        for (let y = 0; y < h; y += step) {
            for (let x = 0; x < w; x += step) {
                const i = (y * w + x) * 4;
                const lum = wpd.colorUtils.luma(d[i], d[i + 1], d[i + 2]);
                if (lum < paper - 10) {
                    xs.push(x + 0.5 - w / 2);
                    ys.push(y + 0.5 - h / 2);
                    ws.push((paper - lum) / (paper - ink));
                }
            }
        }
        const n = xs.length;
        if (n < 20) {
            return {
                degrees: 0,
                confidence: 0
            };
        }
        const binW = step * 0.5;
        const nb = Math.ceil(Math.hypot(w, h) / binW) + 4;
        const rows = new Float64Array(nb),
            cols = new Float64Array(nb);
        // linear splat into half-pixel bins so the score varies smoothly with
        // angle; pixel centers fall on bin centers when level
        const splat = (arr, v, wt) => {
            const f = v / binW + nb / 2,
                k = Math.floor(f),
                t = f - k;
            arr[k] += wt * (1 - t);
            arr[k + 1] += wt * t;
        };
        const score = (deg) => {
            const t = deg * Math.PI / 180,
                c = Math.cos(t),
                s = Math.sin(t);
            rows.fill(0);
            cols.fill(0);
            for (let k = 0; k < n; k++) {
                // undo a clockwise rotation by deg
                splat(cols, c * xs[k] + s * ys[k], ws[k]);
                splat(rows, -s * xs[k] + c * ys[k], ws[k]);
            }
            let sum = 0;
            for (let k = 0; k < nb; k++) {
                sum += rows[k] * rows[k] + cols[k] * cols[k];
            }
            return sum;
        };
        let best = 0,
            bestScore = -1;
        const scores = [];
        for (let deg = -maxAngle; deg <= maxAngle + 1e-9; deg += 0.1) {
            const sc = score(deg);
            scores.push(sc);
            if (sc > bestScore) {
                bestScore = sc;
                best = deg;
            }
        }
        // fine scan; short strokes give a flat top, so take the center of
        // the run of angles within a hair of the best score
        const coarse = best;
        const fine = [];
        for (let k = -15; k <= 15; k++) {
            const deg = coarse + k * 0.01;
            const sc = score(deg);
            fine.push([deg, sc]);
            if (sc > bestScore) {
                bestScore = sc;
            }
        }
        let peak = 0;
        for (let k = 1; k < fine.length; k++) {
            if (fine[k][1] > fine[peak][1]) {
                peak = k;
            }
        }
        const tol = bestScore * 2e-5;
        let lo = peak,
            hi = peak;
        while (lo > 0 && fine[lo - 1][1] >= bestScore - tol) lo--;
        while (hi < fine.length - 1 && fine[hi + 1][1] >= bestScore - tol) hi++;
        best = (fine[lo][0] + fine[hi][0]) / 2;
        const median = wpd.stats.median(scores, {
            upper: true,
            empty: undefined
        });
        return {
            degrees: Math.round(best * 100) / 100 || 0,
            confidence: median > 0 ? bestScore / median : 0
        };
    }

    return {
        createImageData: createImageData,
        cloneImageData: cloneImageData,
        solveHomography: solveHomography,
        applyHomography: applyHomography,
        invert3: invert3,
        perspectiveOutputSize: perspectiveOutputSize,
        resampleImage: resampleImage,
        isGeometric: isGeometric,
        applyOp: applyOp,
        describeOp: describeOp,
        opGeometry: opGeometry,
        composeGeometry: composeGeometry,
        renderOps: renderOps,
        defaultAdjust: defaultAdjust,
        isIdentityAdjust: isIdentityAdjust,
        adjust: adjust,
        describeAdjust: describeAdjust,
        render: render,
        estimateSkew: estimateSkew
    };
})();
