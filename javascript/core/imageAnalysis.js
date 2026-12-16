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

// Measurements on image pixels for the analysis tools: intensity profiles,
// region statistics, particle analysis (threshold, connected components,
// outlines, shape descriptors) and scale bar detection. Images are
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

    // Bilinear sample at a continuous position (pixel centers at i + 0.5);
    // positions outside the image take the nearest edge pixel.
    function sample(img, x, y, channel) {
        const u = Math.min(Math.max(x - 0.5, 0), img.width - 1),
            v = Math.min(Math.max(y - 0.5, 0), img.height - 1);
        const i0 = Math.floor(u),
            j0 = Math.floor(v);
        const i1 = Math.min(i0 + 1, img.width - 1),
            j1 = Math.min(j0 + 1, img.height - 1);
        const fu = u - i0,
            fv = v - j0;
        const w = img.width,
            d = img.data;
        const top = value(d, j0 * w + i0, channel) * (1 - fu) + value(d, j0 * w + i1, channel) * fu;
        const bottom = value(d, j1 * w + i0, channel) * (1 - fu) + value(d, j1 * w + i1, channel) * fu;
        return top * (1 - fv) + bottom * fv;
    }

    // Intensity along a polyline, one sample per pixel of length, each the
    // mean across `width` pixels perpendicular to the line.
    function profile(img, points, options) {
        const opts = Object.assign({
            width: 1,
            channel: 'l'
        }, options);
        const width = Math.max(1, Math.round(opts.width));
        const distance = [],
            values = [];
        let start = 0;
        for (let s = 0; s + 1 < points.length; s++) {
            const [ax, ay] = points[s], [bx, by] = points[s + 1];
            const len = Math.hypot(bx - ax, by - ay);
            if (len === 0) {
                continue;
            }
            const ux = (bx - ax) / len,
                uy = (by - ay) / len;
            const n = Math.floor(len);
            // the first segment includes its start; later ones start one step in
            for (let k = s === 0 ? 0 : 1; k <= n; k++) {
                const t = k;
                const cx = ax + ux * t,
                    cy = ay + uy * t;
                let sum = 0;
                for (let q = 0; q < width; q++) {
                    const o = q - (width - 1) / 2;
                    sum += sample(img, cx - uy * o, cy + ux * o, opts.channel);
                }
                distance.push(start + t);
                values.push(sum / width);
            }
            start += len;
        }
        return {
            distance: distance,
            value: values
        };
    }

    // ------------------------------------------------------------ regions

    // Pixels whose centers are inside a polygon, as {x0, y0, width,
    // height, data} (1 = inside) over the polygon's bounds within the image.
    function polygonRegion(points, imgW, imgH) {
        let xmin = Infinity,
            ymin = Infinity,
            xmax = -Infinity,
            ymax = -Infinity;
        for (const [x, y] of points) {
            xmin = Math.min(xmin, x);
            ymin = Math.min(ymin, y);
            xmax = Math.max(xmax, x);
            ymax = Math.max(ymax, y);
        }
        const x0 = Math.max(0, Math.floor(xmin)),
            y0 = Math.max(0, Math.floor(ymin));
        const x1 = Math.min(imgW, Math.ceil(xmax)),
            y1 = Math.min(imgH, Math.ceil(ymax));
        const w = Math.max(0, x1 - x0),
            h = Math.max(0, y1 - y0);
        const data = new Uint8Array(w * h);
        const n = points.length;
        for (let j = 0; j < h; j++) {
            const yc = y0 + j + 0.5;
            const xs = [];
            for (let a = 0, b = n - 1; a < n; b = a++) {
                const [xa, ya] = points[a], [xb, yb] = points[b];
                if ((ya > yc) !== (yb > yc)) {
                    xs.push(xa + (yc - ya) * (xb - xa) / (yb - ya));
                }
            }
            xs.sort((p, q) => p - q);
            for (let k = 0; k + 1 < xs.length; k += 2) {
                // centers x0 + i + 0.5 in [xs[k], xs[k + 1])
                const from = Math.max(0, Math.ceil(xs[k] - 0.5 - x0));
                const to = Math.min(w - 1, Math.ceil(xs[k + 1] - 0.5 - x0) - 1);
                for (let i = from; i <= to; i++) {
                    data[j * w + i] = 1;
                }
            }
        }
        return {
            x0: x0,
            y0: y0,
            width: w,
            height: h,
            data: data
        };
    }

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

    // Statistics of the values inside a region.
    function regionStats(img, region, channel) {
        let n = 0,
            sum = 0,
            sum2 = 0,
            min = Infinity,
            max = -Infinity;
        for (let j = 0; j < region.height; j++) {
            for (let i = 0; i < region.width; i++) {
                if (!region.data[j * region.width + i]) {
                    continue;
                }
                const v = value(img.data, (region.y0 + j) * img.width + region.x0 + i, channel);
                n++;
                sum += v;
                sum2 += v * v;
                min = Math.min(min, v);
                max = Math.max(max, v);
            }
        }
        const mean = n ? sum / n : NaN;
        return {
            count: n,
            mean: mean,
            sd: n > 1 ? Math.sqrt(Math.max(0, (sum2 - n * mean * mean) / (n - 1))) : 0,
            min: n ? min : NaN,
            max: n ? max : NaN,
            sum: sum
        };
    }

    function polygonArea(points) {
        let a = 0;
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
            a += points[j][0] * points[i][1] - points[i][0] * points[j][1];
        }
        return Math.abs(a) / 2;
    }

    function polylineLength(points, closed) {
        let len = 0;
        for (let i = 0; i + 1 < points.length; i++) {
            len += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
        }
        if (closed && points.length > 2) {
            const a = points[points.length - 1],
                b = points[0];
            len += Math.hypot(b[0] - a[0], b[1] - a[1]);
        }
        return len;
    }

    // Area and perimeter of an ellipse with semi-axis vectors a and b
    // (Ramanujan's perimeter approximation).
    function ellipseGeometry(a, b) {
        const ra = Math.hypot(a[0], a[1]),
            rb = Math.hypot(b[0], b[1]);
        const h = Math.pow(ra - rb, 2) / Math.pow(ra + rb, 2);
        return {
            area: Math.PI * Math.abs(a[0] * b[1] - a[1] * b[0]),
            perimeter: Math.PI * (ra + rb) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h)))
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

    // Outer outline of a component by marching squares over pixel centers
    // (center of pixel (i, j) at (i + 0.5, j + 0.5), in mask pixels).
    // Each vertex lies on the segment from an inside to an outside pixel:
    // where `level` (> 0 inside, <= 0 outside; e.g. the distance of a
    // pixel's value from the threshold) crosses zero, which follows smooth
    // edges to a fraction of a pixel, or halfway without `level`.
    // `pixels` (the component's pixel indices) saves a scan of the mask.
    function outline(labels, w, h, label, level, pixels) {
        const inside = (i, j) => i >= 0 && j >= 0 && i < w && j < h && labels[j * w + i] === label;
        // only cells around the component's pixels can be crossed
        const cells = new Set();
        const addCells = (p) => {
            const i = p % w,
                j = (p - i) / w;
            for (let dj = -1; dj <= 0; dj++) {
                for (let di = -1; di <= 0; di++) {
                    cells.add((j + dj + 1) * (w + 2) + (i + di + 1));
                }
            }
        };
        if (pixels) {
            pixels.forEach(addCells);
        } else {
            for (let p = 0; p < w * h; p++) {
                if (labels[p] === label) {
                    addCells(p);
                }
            }
        }
        // a vertex for each crossed pixel edge, keyed by the edge
        const nodes = new Map();
        const vertex = (a, b) => {
            // a, b: [i, j] pixels, exactly one of them inside
            const [pin, pout] = inside(a[0], a[1]) ? [a, b] : [b, a];
            const key = Math.min(a[0] + a[1] * (w + 2), b[0] + b[1] * (w + 2)) + ',' +
                Math.max(a[0] + a[1] * (w + 2), b[0] + b[1] * (w + 2));
            if (!nodes.has(key)) {
                let t = 0.5;
                if (level) {
                    const din = level(pin[0], pin[1]),
                        dout = pout[0] >= 0 && pout[1] >= 0 && pout[0] < w && pout[1] < h ?
                        level(pout[0], pout[1]) : -Infinity;
                    if (din > 0 && dout <= 0) {
                        t = isFinite(dout) ? Math.min(0.95, Math.max(0.05, din / (din - dout))) : 0.5;
                    }
                }
                nodes.set(key, {
                    p: [pin[0] + 0.5 + t * (pout[0] - pin[0]), pin[1] + 0.5 + t * (pout[1] - pin[1])],
                    n: []
                });
            }
            return key;
        };
        const link = (ka, kb) => {
            nodes.get(ka).n.push(kb);
            nodes.get(kb).n.push(ka);
        };
        for (const c of cells) {
            const ci = c % (w + 2) - 1,
                cj = Math.floor(c / (w + 2)) - 1;
            const A = [ci, cj],
                B = [ci + 1, cj],
                C = [ci + 1, cj + 1],
                D = [ci, cj + 1];
            const a = inside(ci, cj),
                b = inside(ci + 1, cj),
                cc = inside(ci + 1, cj + 1),
                d = inside(ci, cj + 1);
            const crossings = [];
            const T = a !== b ? vertex(A, B) : null,
                R = b !== cc ? vertex(B, C) : null,
                Bo = cc !== d ? vertex(C, D) : null,
                L = d !== a ? vertex(D, A) : null;
            for (const k of [T, R, Bo, L]) {
                if (k != null) {
                    crossings.push(k);
                }
            }
            if (crossings.length === 2) {
                link(crossings[0], crossings[1]);
            } else if (crossings.length === 4) {
                // saddle: the two inside corners are 8-connected
                if (a) {
                    link(T, R);
                    link(Bo, L);
                } else {
                    link(L, T);
                    link(R, Bo);
                }
            }
        }
        // walk every loop; the outer outline has the largest area
        const seen = new Set();
        let best = null,
            bestArea = -1;
        for (const [k0] of nodes) {
            if (seen.has(k0)) {
                continue;
            }
            const loop = [];
            let prev = null,
                cur = k0;
            while (cur != null && !seen.has(cur)) {
                seen.add(cur);
                const node = nodes.get(cur);
                loop.push(node.p);
                const nextKey = node.n.find(k => k !== prev && !seen.has(k));
                prev = cur;
                cur = nextKey;
            }
            const area = polygonArea(loop);
            if (area > bestArea) {
                bestArea = area;
                best = loop;
            }
        }
        return best || [];
    }

    // One pass of (1, 2, 1) / 4 averaging over a closed loop.
    function smooth(loop) {
        const n = loop.length;
        if (n < 4) {
            return loop;
        }
        return loop.map((p, k) => {
            const a = loop[(k + n - 1) % n],
                b = loop[(k + 1) % n];
            return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
        });
    }

    // Convex hull (monotone chain), counter-clockwise in y-down coordinates.
    function convexHull(points) {
        const pts = points.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
        if (pts.length < 3) {
            return pts;
        }
        const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        const lower = [],
            upper = [];
        for (const p of pts) {
            while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
                lower.pop();
            }
            lower.push(p);
        }
        for (let i = pts.length - 1; i >= 0; i--) {
            const p = pts[i];
            while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
                upper.pop();
            }
            upper.push(p);
        }
        upper.pop();
        lower.pop();
        return lower.concat(upper);
    }

    // Maximum and minimum caliper (Feret) diameters of a convex polygon.
    function feret(hull) {
        let max = 0,
            min = Infinity;
        for (let i = 0; i < hull.length; i++) {
            for (let j = i + 1; j < hull.length; j++) {
                max = Math.max(max, Math.hypot(hull[j][0] - hull[i][0], hull[j][1] - hull[i][1]));
            }
        }
        if (hull.length < 3) {
            return {
                max: max,
                min: 0
            };
        }
        for (let i = 0; i < hull.length; i++) {
            const a = hull[i],
                b = hull[(i + 1) % hull.length];
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (len === 0) {
                continue;
            }
            let far = 0;
            for (const p of hull) {
                far = Math.max(far, Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / len);
            }
            min = Math.min(min, far);
        }
        return {
            max: max,
            min: min
        };
    }

    // ------------------------------------------------------------ particles

    // Analyze the particles in `region` (default: the whole image).
    // options: {channel, polarity: 'dark' | 'light', threshold (default
    // Otsu), minArea, maxArea, excludeEdges}. Lengths and areas are in
    // pixels; outlines and centroids in image coordinates.
    function analyzeParticles(img, options) {
        const opts = Object.assign({
            channel: 'l',
            polarity: 'dark',
            threshold: null,
            minArea: 1,
            maxArea: Infinity,
            excludeEdges: false,
            region: null
        }, options);
        const region = opts.region || imageRegion(img);
        const threshold = opts.threshold == null ? otsu(histogram(img, region, opts.channel)) : opts.threshold;
        const mask = thresholdRegion(img, region, opts.channel, threshold, opts.polarity);
        const w = region.width,
            h = region.height;
        const cc = components(mask, w, h);
        // > 0 for foreground values, <= 0 for background
        const level = (i, j) => {
            const x = region.x0 + i,
                y = region.y0 + j;
            if (x < 0 || y < 0 || x >= img.width || y >= img.height) {
                return -Infinity;
            }
            const v = value(img.data, y * img.width + x, opts.channel);
            return opts.polarity === 'light' ? v - threshold - 0.5 : threshold + 0.5 - v;
        };
        const particles = [];
        for (const comp of cc.components) {
            if (comp.area < opts.minArea || comp.area > opts.maxArea) {
                continue;
            }
            let sx = 0,
                sy = 0,
                touches = false;
            for (const p of comp.pixels) {
                const i = p % w,
                    j = (p - i) / w;
                sx += i + 0.5;
                sy += j + 0.5;
                // a pixel next to the outside of the analyzed area
                const outside = (ii, jj) => ii < 0 || jj < 0 || ii >= w || jj >= h ||
                    !region.data[jj * w + ii] || region.x0 + ii < 0 || region.y0 + jj < 0 ||
                    region.x0 + ii >= img.width || region.y0 + jj >= img.height;
                if (outside(i - 1, j) || outside(i + 1, j) || outside(i, j - 1) || outside(i, j + 1)) {
                    touches = true;
                }
            }
            if (opts.excludeEdges && touches) {
                continue;
            }
            const loop = outline(cc.labels, w, h, comp.label, level, comp.pixels);
            // the perimeter of the outline smoothed once, which removes most
            // of the staircase of hard edges and keeps smooth ones
            const perimeter = Math.max(polylineLength(smooth(loop), true), 1);
            // calipers on the outline (a single pixel: its own square)
            const f = feret(convexHull(loop.length >= 3 ? loop : (() => {
                const i = comp.pixels[0] % w,
                    j = (comp.pixels[0] - i) / w;
                return [
                    [i, j],
                    [i + 1, j],
                    [i + 1, j + 1],
                    [i, j + 1]
                ];
            })()));
            particles.push({
                area: comp.area,
                perimeter: perimeter,
                circularity: Math.min(1, 4 * Math.PI * comp.area / (perimeter * perimeter)),
                diameter: 2 * Math.sqrt(comp.area / Math.PI),
                feretMax: f.max,
                feretMin: f.min,
                cx: region.x0 + sx / comp.area,
                cy: region.y0 + sy / comp.area,
                outline: loop.map(([x, y]) => [region.x0 + x, region.y0 + y])
            });
        }
        return {
            threshold: threshold,
            particles: particles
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
        sample: sample,
        profile: profile,
        polygonRegion: polygonRegion,
        imageRegion: imageRegion,
        regionStats: regionStats,
        polygonArea: polygonArea,
        polylineLength: polylineLength,
        ellipseGeometry: ellipseGeometry,
        histogram: histogram,
        otsu: otsu,
        thresholdRegion: thresholdRegion,
        components: components,
        outline: outline,
        convexHull: convexHull,
        feret: feret,
        analyzeParticles: analyzeParticles,
        detectScaleBar: detectScaleBar
    };
})();
