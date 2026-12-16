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

// The in-browser half of scripts/digitize/cli.js. It runs next to WPD's own
// source files (the same set the unit tests load), so calibration, extraction
// and the saved project are exactly what the app does. Images come in and go
// out as base64 PNG strings.

window.wpdAgent = (function() {

    // ---------------------------------------------------------------- images

    function b64ToBytes(b64) {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
        }
        return bytes;
    }

    function bytesToB64(bytes) {
        let bin = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return btoa(bin);
    }

    async function canvasToB64(canvas) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        return bytesToB64(new Uint8Array(await blob.arrayBuffer()));
    }

    function makeCanvas(width, height) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        return canvas;
    }

    // decode any image the browser can (PNG, JPEG, GIF, BMP, WebP, SVG) onto
    // a white background
    async function decode(b64, mimeType) {
        const blob = new Blob([b64ToBytes(b64)], {
            type: mimeType || 'image/png'
        });
        const url = URL.createObjectURL(blob);
        try {
            const img = new Image();
            await new Promise((resolve, reject) => {
                img.onload = resolve;
                img.onerror = () => reject(new Error('the browser cannot decode this image'));
                img.src = url;
            });
            const canvas = makeCanvas(img.naturalWidth, img.naturalHeight);
            const ctx = canvas.getContext('2d', {
                willReadFrequently: true
            });
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0);
            return {
                canvas,
                ctx,
                width: canvas.width,
                height: canvas.height,
                imageData: ctx.getImageData(0, 0, canvas.width, canvas.height)
            };
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    // any image -> PNG (what projects store)
    async function toPNG(b64, mimeType) {
        const im = await decode(b64, mimeType);
        return {
            png: await canvasToB64(im.canvas),
            width: im.width,
            height: im.height
        };
    }

    async function renderPdf(b64, {
        scale = 3,
        pages = null
    } = {}) {
        const pdfjsLib = await import('/node_modules/pdfjs-dist/build/pdf.min.mjs');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs';
        const pdf = await pdfjsLib.getDocument({
            data: b64ToBytes(b64)
        }).promise;
        const out = [];
        for (let p = 1; p <= pdf.numPages; p++) {
            if (pages != null && !pages.includes(p)) {
                continue;
            }
            const page = await pdf.getPage(p);
            const viewport = page.getViewport({
                scale
            });
            const canvas = makeCanvas(Math.round(viewport.width), Math.round(viewport.height));
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({
                canvasContext: ctx,
                viewport
            }).promise;
            out.push({
                page: p,
                png: await canvasToB64(canvas),
                width: canvas.width,
                height: canvas.height
            });
        }
        return {
            pageCount: pdf.numPages,
            pages: out
        };
    }

    function clampBox(box, width, height) {
        if (box == null) {
            return [0, 0, width, height];
        }
        const [x0, y0, x1, y1] = box.map(Math.round);
        const bx0 = Math.max(0, Math.min(x0, x1)),
            bx1 = Math.min(width, Math.max(x0, x1));
        const by0 = Math.max(0, Math.min(y0, y1)),
            by1 = Math.min(height, Math.max(y0, y1));
        if (bx1 - bx0 < 2 || by1 - by0 < 2) {
            throw new Error(`box ${JSON.stringify(box)} is empty or outside the ${width}x${height} image`);
        }
        return [bx0, by0, bx1, by1];
    }

    async function crop(b64, {
        box,
        scale = 1
    }) {
        const im = await decode(b64);
        const [x0, y0, x1, y1] = clampBox(box, im.width, im.height);
        const canvas = makeCanvas(Math.round((x1 - x0) * scale), Math.round((y1 - y0) * scale));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(im.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, canvas.width, canvas.height);
        return {
            png: await canvasToB64(canvas),
            width: canvas.width,
            height: canvas.height,
            box: [x0, y0, x1, y1]
        };
    }

    // ---------------------------------------------------------- grid views

    function niceStep(span, target) {
        const raw = span / target;
        const pow = Math.pow(10, Math.floor(Math.log10(raw)));
        for (const m of [1, 2, 5, 10]) {
            if (m * pow >= raw) {
                return m * pow;
            }
        }
        return 10 * pow;
    }

    // The image (or a zoomed part of it) with a labelled pixel grid, so
    // positions can be read off by eye. Pixels are drawn unsmoothed.
    async function grid(b64, {
        box = null,
        step = null,
        zoom = null,
        maxSize = 1600
    } = {}) {
        const im = await decode(b64);
        const [x0, y0, x1, y1] = clampBox(box, im.width, im.height);
        const w = x1 - x0,
            h = y1 - y0;
        if (zoom == null) {
            zoom = Math.min(maxSize / Math.max(w, h), 12);
            if (zoom > 1) {
                zoom = Math.floor(zoom);
            }
        }
        if (step == null) {
            step = Math.max(1, niceStep(Math.max(w, h), 12));
        }
        const margin = 44;
        const canvas = makeCanvas(Math.round(w * zoom) + margin, Math.round(h * zoom) + margin);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = zoom < 1;
        ctx.drawImage(im.canvas, x0, y0, w, h, margin, margin, w * zoom, h * zoom);

        const X = (x) => margin + (x - x0) * zoom;
        const Y = (y) => margin + (y - y0) * zoom;
        ctx.font = '11px monospace';
        ctx.lineWidth = 1;
        const first = (v0) => Math.ceil(v0 / step) * step;
        for (let x = first(x0); x <= x1; x += step) {
            const major = Math.round(x / step) % 5 === 0;
            ctx.strokeStyle = major ? 'rgba(255,0,200,0.75)' : 'rgba(255,0,200,0.35)';
            ctx.beginPath();
            ctx.moveTo(X(x) + 0.5, margin);
            ctx.lineTo(X(x) + 0.5, canvas.height);
            ctx.stroke();
            ctx.save();
            ctx.translate(X(x) + 4, 2);
            ctx.rotate(Math.PI / 2);
            ctx.fillStyle = '#c00090';
            ctx.fillText(String(+x.toFixed(2)), 0, 0);
            ctx.restore();
        }
        for (let y = first(y0); y <= y1; y += step) {
            const major = Math.round(y / step) % 5 === 0;
            ctx.strokeStyle = major ? 'rgba(255,0,200,0.75)' : 'rgba(255,0,200,0.35)';
            ctx.beginPath();
            ctx.moveTo(margin, Y(y) + 0.5);
            ctx.lineTo(canvas.width, Y(y) + 0.5);
            ctx.stroke();
            ctx.fillStyle = '#c00090';
            ctx.fillText(String(+y.toFixed(2)), 2, Y(y) + 4);
        }
        return {
            png: await canvasToB64(canvas),
            box: [x0, y0, x1, y1],
            zoom,
            step,
            note: `image pixel (x, y) is drawn at (${margin} + (x - ${x0}) * ${zoom}, ${margin} + (y - ${y0}) * ${zoom}); grid lines every ${step} px`
        };
    }

    // ------------------------------------------------------ pixel analysis

    function pixelAt(data, width, x, y) {
        const i = (y * width + x) * 4;
        return [data[i], data[i + 1], data[i + 2]];
    }

    function dist(a, b) {
        return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
    }

    function backgroundColor(im, box) {
        const counts = new Map();
        const [x0, y0, x1, y1] = box;
        const stride = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 40000)));
        for (let y = y0; y < y1; y += stride) {
            for (let x = x0; x < x1; x += stride) {
                const c = pixelAt(im.imageData.data, im.width, x, y);
                const key = (c[0] >> 3) << 10 | (c[1] >> 3) << 5 | (c[2] >> 3);
                counts.set(key, (counts.get(key) || 0) + 1);
            }
        }
        let best = 0,
            bestKey = 0;
        for (const [k, n] of counts) {
            if (n > best) {
                best = n;
                bestKey = k;
            }
        }
        return [((bestKey >> 10) & 31) * 8 + 4, ((bestKey >> 5) & 31) * 8 + 4, (bestKey & 31) * 8 + 4];
    }

    // The colors in a region (WPD's palette: modes in CIELAB with the
    // anti-aliased edge pixels folded into their color), the background left
    // out: series colors first, then gray/black, each with the share of its
    // edge blends and a suggested color distance.
    async function colors(b64, {
        box = null,
        top = 12
    } = {}) {
        const im = await decode(b64);
        box = clampBox(box, im.width, im.height);
        const pal = wpd.colorAnalyzer.getPalette(im.imageData, {
            box: box
        });
        const bg = pal.length ? [pal[0].r, pal[0].g, pal[0].b] : [255, 255, 255];
        return {
            background: bg,
            colors: pal.slice(1, top + 1).map((c) => {
                const rgb = [c.r, c.g, c.b];
                return {
                    rgb,
                    hex: '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join(''),
                    pixels: c.pixels,
                    percent: +c.percentage.toFixed(3),
                    edgePercent: +c.aaPercentage.toFixed(3),
                    distance: c.distance,
                    gray: c.kind === 'neutral'
                };
            })
        };
    }

    // pixels of `color` (within `distance`; default: the distance of the
    // palette color it snaps to, else 60) as a wpd.Mask
    function colorMask(im, color, distance) {
        const rgb = hexToRgb(color);
        if (distance == null) {
            const snap = wpd.colorAnalyzer.snapToPalette(rgb, wpd.colorAnalyzer.getPalette(im.imageData));
            distance = snap ? snap.distance : 60;
        }
        const ad = new wpd.AutoDetectionData();
        ad.fgColor = rgb;
        ad.colorDistance = distance;
        ad.generateBinaryData(im.imageData);
        return {
            mask: ad.binaryData,
            distance: distance
        };
    }

    // Runs of `color` down columns xs and along rows ys (inside the box):
    // [{a, b, center, weight}], a..b inclusive, center in WPD pixel
    // coordinates (pixel n spans n..n+1).
    async function profile(b64, {
        color,
        distance = null,
        xs = [],
        ys = [],
        box = null
    } = {}) {
        const im = await decode(b64);
        box = clampBox(box, im.width, im.height);
        const {
            mask,
            distance: d
        } = colorMask(im, color, distance);
        const inside = (lo, hi) => (r) => r.b >= lo && r.a < hi;
        return {
            distance: d,
            box: box,
            columns: xs.filter((x) => x >= 0 && x < im.width).map((x) => ({
                x: x,
                runs: wpd.vision.columnRuns(mask, x).filter(inside(box[1], box[3]))
            })),
            rows: ys.filter((y) => y >= 0 && y < im.height).map((y) => ({
                y: y,
                runs: wpd.vision.rowRuns(mask, y).filter(inside(box[0], box[2]))
            }))
        };
    }

    // A small box as characters, one per pixel: with a color, '#' within
    // the distance, '+' within twice it (edges), '.' otherwise; without,
    // '.' for the background, a letter per palette color (legend) and ':'
    // for blends and other colors.
    async function pixels(b64, {
        box,
        color = null,
        distance = null
    } = {}) {
        const im = await decode(b64);
        box = clampBox(box, im.width, im.height);
        const [x0, y0, x1, y1] = box;
        if (x1 - x0 > 160 || y1 - y0 > 100) {
            throw new Error(`box ${x1 - x0}x${y1 - y0} px is too large for pixels (at most 160x100); use a smaller box`);
        }
        const d = im.imageData.data,
            W = im.width;
        const at = (x, y) => {
            const i = (y * W + x) * 4;
            return d[i + 3] === 0 ? [255, 255, 255] : [d[i], d[i + 1], d[i + 2]];
        };
        const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        let classify, legend = [],
            used = distance;
        if (color != null) {
            const rgb = hexToRgb(color);
            if (used == null) {
                const snap = wpd.colorAnalyzer.snapToPalette(rgb, wpd.colorAnalyzer.getPalette(im.imageData));
                used = snap ? snap.distance : 60;
            }
            classify = (c) => {
                const e = dist(c, rgb);
                return e <= used ? '#' : e <= 2 * used ? '+' : '.';
            };
        } else {
            const pal = wpd.colorAnalyzer.getPalette(im.imageData).slice(0, 27);
            const letters = 'abcdefghijklmnopqrstuvwxyz';
            legend = pal.slice(1).map((c, k) => ({
                char: letters[k],
                hex: '#' + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join(''),
                kind: c.kind
            }));
            classify = (c) => {
                let best = -1,
                    bd = Infinity;
                pal.forEach((m, k) => {
                    const e = dist(c, [m.r, m.g, m.b]);
                    if (e < bd) {
                        bd = e;
                        best = k;
                    }
                });
                if (best < 0 || bd > Math.max(20, pal[best].distance / 2)) {
                    return ':';
                }
                return best === 0 ? '.' : letters[best - 1];
            };
        }
        const rows = [];
        for (let y = y0; y < y1; y++) {
            let text = '';
            for (let x = x0; x < x1; x++) {
                text += classify(at(x, y));
            }
            rows.push({
                y: y,
                text: text
            });
        }
        return {
            box: box,
            distance: color != null ? used : null,
            legend: legend,
            rows: rows
        };
    }

    // Long straight, nearly horizontal/vertical lines (axes, frames, grid
    // lines) and the tick marks on them, with sub-pixel positions. Lines may
    // be tilted by up to maxAngle degrees (scans).
    async function lines(b64, {
        box = null,
        minLength = 0.2,
        inkDistance = 30,
        maxAngle = 3,
        maxGap = 3
    } = {}) {
        const im = await decode(b64);
        box = clampBox(box, im.width, im.height);
        const [bx0, by0, bx1, by1] = box;
        const bg = backgroundColor(im, box);
        const W = im.width;
        const ink = new Uint8Array(W * im.height); // 0 none, 1 faint, 2 dark
        for (let y = by0; y < by1; y++) {
            for (let x = bx0; x < bx1; x++) {
                const c = pixelAt(im.imageData.data, W, x, y);
                const d = dist(c, bg);
                if (d >= inkDistance) {
                    const lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
                    ink[y * W + x] = lum < 140 && d >= 90 ? 2 : 1;
                }
            }
        }

        // horizontal: u = x (along the line), v = y; vertical: u = y, v = x
        function detect(horizontal) {
            const u0 = horizontal ? bx0 : by0,
                u1 = horizontal ? bx1 : by1;
            const v0 = horizontal ? by0 : bx0,
                v1 = horizontal ? by1 : bx1;
            const at = (u, v) => {
                if (u < u0 || u >= u1 || v < v0 || v >= v1) {
                    return 0;
                }
                return horizontal ? ink[v * W + u] : ink[u * W + v];
            };
            const minRun = Math.max(20, minLength * (u1 - u0));
            const uc = (u0 + u1) / 2;

            // vote: for each small angle, how many ink pixels fall on each
            // line v = b + (u - uc) * slope (1 px bins)
            const pts = [];
            for (let v = v0; v < v1; v++) {
                for (let u = u0; u < u1; u++) {
                    if (at(u, v)) {
                        pts.push(u, v);
                    }
                }
            }
            const nBins = v1 - v0 + 2 * Math.ceil((u1 - u0) * Math.tan(maxAngle * Math.PI / 180)) + 4;
            const shift = Math.ceil((u1 - u0) * Math.tan(maxAngle * Math.PI / 180)) + 2 - v0;
            const best = new Float64Array(nBins);
            const bestSlope = new Float64Array(nBins);
            const steps = Math.max(1, Math.round(maxAngle / 0.05));
            const acc = new Uint32Array(nBins);
            for (let k = -steps; k <= steps; k++) {
                const slope = Math.tan(k * 0.05 * Math.PI / 180);
                acc.fill(0);
                for (let i = 0; i < pts.length; i += 2) {
                    const b = Math.round(pts[i + 1] - (pts[i] - uc) * slope) + shift;
                    if (b >= 0 && b < nBins) {
                        acc[b]++;
                    }
                }
                for (let b = 0; b < nBins; b++) {
                    // prefer the flattest angle on ties
                    if (acc[b] > best[b] || (acc[b] === best[b] && Math.abs(slope) < Math.abs(bestSlope[b]))) {
                        best[b] = acc[b];
                        bestSlope[b] = slope;
                    }
                }
            }

            // candidate lines: bins with enough votes that are local maxima
            const cands = [];
            for (let b = 0; b < nBins; b++) {
                if (best[b] >= minRun && (b === 0 || best[b] >= best[b - 1]) && (b === nBins - 1 || best[b] > best[b + 1])) {
                    cands.push({
                        b: b - shift,
                        slope: bestSlope[b],
                        votes: best[b]
                    });
                }
            }
            cands.sort((a, c) => c.votes - a.votes);

            const found = [];
            const taken = (b, uA, uB) => found.some((f) => Math.abs(f.b - b) <= f.thickness / 2 + 2 &&
                Math.min(f.uB, uB) - Math.max(f.uA, uA) > 0);
            for (const c of cands.slice(0, 400)) {
                // walk along the line; per position, the ink band around it
                const band = [];
                for (let u = u0; u < u1; u++) {
                    const vc = c.b + (u - uc) * c.slope;
                    const vr = Math.round(vc);
                    let lo = null,
                        hi = null,
                        dark = 0;
                    for (let dv = -6; dv <= 6; dv++) {
                        const val = at(u, vr + dv);
                        if (val && Math.abs(dv) <= 1 + (lo == null ? 0 : 6)) {
                            if (lo == null || vr + dv < lo) {
                                lo = vr + dv;
                            }
                            if (hi == null || vr + dv > hi) {
                                hi = vr + dv;
                            }
                            if (val === 2) {
                                dark++;
                            }
                        } else if (lo != null && vr + dv > hi + 1) {
                            break;
                        }
                    }
                    band.push(lo == null ? null : {
                        u,
                        lo,
                        hi,
                        dark: dark > 0,
                        // band centre, in pixel-centre coordinates (pixel v spans v..v+1)
                        mid: (lo + hi + 1) / 2
                    });
                }
                // runs along the line, bridging small gaps
                let i = 0;
                while (i < band.length) {
                    if (band[i] == null) {
                        i++;
                        continue;
                    }
                    let j = i,
                        gap = 0,
                        last = i;
                    while (j < band.length && gap <= maxGap) {
                        if (band[j] != null) {
                            gap = 0;
                            last = j;
                        } else {
                            gap++;
                        }
                        j++;
                    }
                    const uA = u0 + i,
                        uB = u0 + last + 1;
                    if (uB - uA >= minRun) {
                        const seg = band.slice(i, last + 1).filter((x) => x != null);
                        // thickness: the most common band width (ticks and crossings are wider)
                        const widths = seg.map((x) => x.hi - x.lo + 1).sort((a, d) => a - d);
                        const thickness = widths[Math.floor(widths.length / 2)];
                        // least-squares fit of the band centres (without ticks
                        // and crossings): mid = b + (u + 0.5 - uc) * slope
                        const core = seg.filter((x) => x.hi - x.lo + 1 <= thickness);
                        let slope = c.slope,
                            b = c.b;
                        if (core.length >= 2) {
                            const n = core.length;
                            const mu = core.reduce((s, x) => s + x.u + 0.5 - uc, 0) / n;
                            const mv = core.reduce((s, x) => s + x.mid, 0) / n;
                            let sxx = 0,
                                sxy = 0;
                            for (const x of core) {
                                const du = x.u + 0.5 - uc - mu;
                                sxx += du * du;
                                sxy += du * (x.mid - mv);
                            }
                            slope = sxx > 0 && slope !== 0 ? sxy / sxx : 0;
                            b = mv - mu * slope;
                        }
                        if (thickness <= 12 && !taken(b, uA, uB)) {
                            found.push({
                                b,
                                slope,
                                uA,
                                uB,
                                thickness,
                                dark: seg.filter((x) => x.dark).length / seg.length
                            });
                        }
                    }
                    i = last + 1;
                }
                if (found.length >= 60) {
                    break;
                }
            }

            // ticks: short dark marks sticking out of a dark line
            // line centre at pixel-centre coordinate u
            const vAt = (f, u) => f.b + (u - uc) * f.slope;

            function ticks(f, side) {
                const marks = [];
                for (let u = f.uA; u < f.uB; u++) {
                    const centre = vAt(f, u + 0.5);
                    const edge = side > 0 ? Math.ceil(centre + f.thickness / 2) - 1 : Math.floor(centre - f.thickness / 2);
                    let n = 0;
                    for (let k = 1; k <= 25; k++) {
                        if (at(u, edge + side * k) !== 2) {
                            break;
                        }
                        n++;
                    }
                    marks.push(n);
                }
                const out = [];
                let i = 0;
                while (i < marks.length) {
                    if (marks[i] >= 3 && marks[i] <= 24) {
                        let j = i;
                        while (j < marks.length && marks[j] >= 3 && marks[j] <= 24) {
                            j++;
                        }
                        if (j - i <= 6) {
                            const u = f.uA + (i + j - 1) / 2 + 0.5;
                            out.push([u, Math.max(...marks.slice(i, j))]);
                        }
                        i = j;
                    } else {
                        i++;
                    }
                }
                return out;
            }

            const r2 = (v) => +v.toFixed(2);
            return found.sort((a, c) => a.b - c.b || a.uA - c.uA).map((f) => {
                // WPD pixel coordinates: x + 0.5 is the middle of pixel x
                const pos = (u) => vAt(f, u);
                const pair = (u) => horizontal ? [r2(u), r2(pos(u))] : [r2(pos(u)), r2(u)];
                const style = f.dark > 0.5 ? 'dark' : 'faint';
                // ticks: [x, y, length in px]
                const tick = (side) => style === 'dark' ? ticks(f, side).map(([u, len]) => [...pair(u), len]) : [];
                const angle = +(Math.atan(f.slope) * 180 / Math.PI).toFixed(2);
                return horizontal ? {
                    y: r2(pos((f.uA + f.uB) / 2)),
                    x0: f.uA,
                    x1: f.uB,
                    yAtX0: r2(pos(f.uA)),
                    yAtX1: r2(pos(f.uB)),
                    angle,
                    length: f.uB - f.uA,
                    thickness: f.thickness,
                    style,
                    ticksBelow: tick(1),
                    ticksAbove: tick(-1)
                } : {
                    x: r2(pos((f.uA + f.uB) / 2)),
                    y0: f.uA,
                    y1: f.uB,
                    xAtY0: r2(pos(f.uA)),
                    xAtY1: r2(pos(f.uB)),
                    angle,
                    length: f.uB - f.uA,
                    thickness: f.thickness,
                    style,
                    ticksRight: tick(1),
                    ticksLeft: tick(-1)
                };
            });
        }

        return {
            box,
            background: bg,
            horizontal: detect(true),
            vertical: detect(false)
        };
    }

    // ------------------------------------------------------------ the spec

    const ALGORITHMS = {
        'averaging-window': () => new wpd.AveragingWindowAlgo(),
        'x-step': () => new wpd.AveragingWindowWithStepSizeAlgo(),
        'x-step-interp': () => new wpd.XStepWithInterpolationAlgo(),
        'blobs': () => new wpd.BlobDetectorAlgo(),
        'bars': () => new wpd.BarExtractionAlgo(),
        'custom-x': () => new wpd.CustomIndependents(),
        // the template matcher with a drawn marker shape (or a seed marker)
        'markers': null,
    };

    // labels for the points from index `before` on, keeping the algorithm's
    // other columns (stacked bars: base, segment)
    function applyLabels(ds, before, labels) {
        if (!ds.getMetadataKeys().includes('label')) {
            ds.setMetadataKeys(['label'].concat(ds.getMetadataKeys()));
        }
        for (let i = before; i < ds.getCount() && i - before < labels.length; i++) {
            ds.setMetadataAt(i, Object.assign({}, ds.getPixel(i).metadata, {
                label: String(labels[i - before])
            }));
        }
    }

    function calibration(labels, labelPositions, points) {
        const cal = new wpd.Calibration(2);
        cal.labels = labels;
        cal.labelPositions = labelPositions;
        for (const [px, py, dx, dy] of points) {
            cal.addPoint(px, py, dx, dy);
        }
        return cal;
    }

    function pt(spec, key, axesName, n = 3) {
        const v = spec[key];
        if (!Array.isArray(v) || v.length < n) {
            throw new Error(`axes "${axesName}": calibration.${key} must be [${n === 4 ? 'px, py, r, theta' : n === 2 ? 'px, py' : 'px, py, value'}]`);
        }
        return v;
    }

    function makeAxes(spec) {
        const name = spec.name;
        const c = spec.calibration || {};
        const type = spec.type || 'xy';
        let axes;
        if (type === 'xy') {
            const x1 = pt(c, 'x1', name),
                x2 = pt(c, 'x2', name),
                y1 = pt(c, 'y1', name),
                y2 = pt(c, 'y2', name);
            axes = new wpd.XYAxes();
            // the XY sidebar passes text (numbers or dates) to the input parser
            const cal = calibration(['X1', 'X2', 'Y1', 'Y2'], ['N', 'N', 'E', 'E'], [
                [x1[0], x1[1], String(x1[2]), '0'],
                [x2[0], x2[1], String(x2[2]), '0'],
                [y1[0], y1[1], '0', String(y1[2])],
                [y2[0], y2[1], '0', String(y2[2])]
            ]);
            if (!axes.calibrate(cal, !!spec.xLog, !!spec.yLog, spec.noRotation !== false)) {
                throw new Error(`axes "${name}": XY calibration failed (check values; log axes need values of one sign)`);
            }
        } else if (type === 'bar') {
            const p1 = pt(c, 'p1', name),
                p2 = pt(c, 'p2', name);
            axes = new wpd.BarAxes();
            const cal = calibration(['P1', 'P2'], ['S', 'S'], [
                [p1[0], p1[1], '0', String(p1[2])],
                [p2[0], p2[1], '0', String(p2[2])]
            ]);
            if (!axes.calibrate(cal, !!spec.log, !!spec.rotated)) {
                throw new Error(`axes "${name}": bar calibration failed`);
            }
        } else if (type === 'polar') {
            const o = pt(c, 'origin', name, 2),
                p1 = pt(c, 'p1', name, 4),
                p2 = pt(c, 'p2', name, 4);
            axes = new wpd.PolarAxes();
            const cal = calibration(['Origin', 'P1', 'P2'], ['E', 'S', 'S'], [
                [o[0], o[1], 0, 0],
                [p1[0], p1[1], +p1[2], +p1[3]],
                [p2[0], p2[1], +p2[2], +p2[3]]
            ]);
            if (!axes.calibrate(cal, spec.degrees !== false, !!spec.clockwise, !!spec.rLog)) {
                throw new Error(`axes "${name}": polar calibration failed (P1 and P2 need different radii)`);
            }
        } else if (type === 'image') {
            axes = new wpd.ImageAxes();
            axes.calibrate();
        } else {
            throw new Error(`axes "${name}": unknown type "${type}" (xy, bar, polar or image)`);
        }
        axes.name = name;
        return axes;
    }

    // a calibration/check value (number, or date text such as "2024/01/15")
    // as the number WPD uses for it
    function num(v) {
        if (typeof v === 'number') {
            return v;
        }
        const ip = new wpd.InputParser();
        const n = ip.parse(String(v));
        if (!ip.isValid) {
            throw new Error(`cannot read the value ${JSON.stringify(v)} (a number or a date like "2024/01/15")`);
        }
        return n;
    }

    // Calibration checks: other labelled ticks, mapped through the calibration
    function runChecks(axes, spec) {
        const out = [];
        for (const chk of spec.checks || []) {
            const [px, py] = chk.px;
            const got = axes.pixelToData(px, py);
            const one = (label, expectedText, value, span, log) => {
                const expected = num(expectedText);
                const err = log ? Math.log10(value / expected) : value - expected;
                const rel = span ? Math.abs(err) / span : null;
                out.push({
                    px: chk.px,
                    axis: label,
                    expected: expectedText,
                    got: typeof expectedText === 'string' ? formatLike(value, expectedText) : +value.toPrecision(6),
                    errorPercentOfAxis: rel == null ? null : +(100 * rel).toFixed(3)
                });
            };
            if (spec.type === 'bar') {
                const c = spec.calibration;
                one('value', chk.value, got[0], Math.abs(c.p2[2] - c.p1[2]), !!spec.log);
            } else if (spec.type === 'polar') {
                if (chk.r != null) {
                    one('r', chk.r, got[0], Math.abs(spec.calibration.p2[2] - spec.calibration.p1[2]) || 1, !!spec.rLog);
                }
                if (chk.theta != null) {
                    let d = got[1] - chk.theta;
                    const full = spec.degrees === false ? 2 * Math.PI : 360;
                    d = ((d % full) + full + full / 2) % full - full / 2;
                    out.push({
                        px: chk.px,
                        axis: 'theta',
                        expected: chk.theta,
                        got: +got[1].toPrecision(6),
                        errorPercentOfAxis: +(100 * Math.abs(d) / full).toFixed(3)
                    });
                }
            } else {
                const c = spec.calibration;
                const span = (a, b, log) => log ? Math.abs(Math.log10(num(b) / num(a))) : Math.abs(num(b) - num(a));
                if (chk.x != null) {
                    one('x', chk.x, got[0], span(c.x1[2], c.x2[2], spec.xLog), !!spec.xLog);
                }
                if (chk.y != null) {
                    one('y', chk.y, got[1], span(c.y1[2], c.y2[2], spec.yLog), !!spec.yLog);
                }
            }
        }
        return out;
    }

    // Mask areas: a box [x0, y0, x1, y1], {"polygon": [[x, y], ...]}, or
    // {"band": [[x, y], ...], "width": px} (everything within width/2 of a
    // polyline, e.g. along one of two same-colored curves).
    function shapeOf(area, width, height) {
        if (Array.isArray(area) && area.length === 4 && area.every((v) => typeof v === 'number')) {
            const r = clampBox(area, width, height);
            return {
                bbox: r,
                has: () => true
            };
        }
        const pts = area && (area.polygon || area.band);
        if (!Array.isArray(pts) || pts.length < 2) {
            throw new Error(`mask area ${JSON.stringify(area).slice(0, 80)}: use [x0, y0, x1, y1], {"polygon": [[x, y], ...]} or {"band": [[x, y], ...], "width": px}`);
        }
        const pad = area.band ? (+area.width || 10) / 2 : 0;
        const xs = pts.map((p) => p[0]),
            ys = pts.map((p) => p[1]);
        const bbox = [Math.max(0, Math.floor(Math.min(...xs) - pad)), Math.max(0, Math.floor(Math.min(...ys) - pad)),
            Math.min(width, Math.ceil(Math.max(...xs) + pad) + 1), Math.min(height, Math.ceil(Math.max(...ys) + pad) + 1)
        ];
        if (area.polygon) {
            return {
                bbox,
                has: (x, y) => {
                    // pixel centre inside the polygon (even-odd rule)
                    const px = x + 0.5,
                        py = y + 0.5;
                    let inside = false;
                    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
                        const [xi, yi] = pts[i],
                            [xj, yj] = pts[j];
                        if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) {
                            inside = !inside;
                        }
                    }
                    return inside;
                }
            };
        }
        const r2 = pad * pad;
        return {
            bbox,
            has: (x, y) => {
                const px = x + 0.5,
                    py = y + 0.5;
                for (let i = 0; i + 1 < pts.length; i++) {
                    const [ax, ay] = pts[i],
                        [bx, by] = pts[i + 1];
                    const dx = bx - ax,
                        dy = by - ay;
                    const len2 = dx * dx + dy * dy;
                    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
                    const ex = ax + t * dx - px,
                        ey = ay + t * dy - py;
                    if (ex * ex + ey * ey <= r2) {
                        return true;
                    }
                }
                return false;
            }
        };
    }

    function buildMask(width, height, include, exclude, circles) {
        const excluded = new Uint8Array(width * height);
        for (const area of exclude || []) {
            const sh = shapeOf(area, width, height);
            for (let y = sh.bbox[1]; y < sh.bbox[3]; y++) {
                for (let x = sh.bbox[0]; x < sh.bbox[2]; x++) {
                    if (sh.has(x, y)) {
                        excluded[y * width + x] = 1;
                    }
                }
            }
        }
        const inCircles = circles || [];
        const mask = new Set();
        for (const area of include) {
            const sh = shapeOf(area, width, height);
            for (let y = sh.bbox[1]; y < sh.bbox[3]; y++) {
                for (let x = sh.bbox[0]; x < sh.bbox[2]; x++) {
                    const i = y * width + x;
                    if (excluded[i] || !sh.has(x, y)) {
                        continue;
                    }
                    if (inCircles.length && !inCircles.some(([cx, cy, rad]) => (x - cx) ** 2 + (y - cy) ** 2 <= rad * rad)) {
                        continue;
                    }
                    mask.add(i);
                }
            }
        }
        return mask;
    }

    function hexToRgb(c) {
        if (Array.isArray(c)) {
            return c.map(Number);
        }
        const m = /^#?([0-9a-f]{6})$/i.exec(String(c));
        if (!m) {
            throw new Error(`color ${JSON.stringify(c)}: use [r, g, b] or "#rrggbb"`);
        }
        const v = parseInt(m[1], 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }

    function extract(plotData, ds, axes, im, ex) {
        const make = ALGORITHMS[ex.algorithm];
        if (make === undefined) {
            throw new Error(`dataset "${ds.name}": unknown algorithm "${ex.algorithm}" (${Object.keys(ALGORITHMS).join(', ')})`);
        }
        const include = ex.box ? [ex.box] : ex.include;
        if (!include || include.length === 0) {
            throw new Error(`dataset "${ds.name}": extract needs a "box" (or "include" boxes) around the data`);
        }
        const ad = plotData.getAutoDetectionDataForDataset(ds);
        ad.fgColor = hexToRgb(ex.color);
        ad.colorDistance = ex.distance != null ? ex.distance : 60;
        ad.setMask(buildMask(im.width, im.height, include, ex.exclude, ex.circles));
        if (ex.algorithm === 'markers') {
            return extractMarkers(ds, im, ad, ex);
        }
        const algo = make();
        const params = Object.assign({}, ...Object.entries(algo.getParamList(axes)).map(([k, v]) => ({
            [k]: v[2]
        })), ex.params || {});
        algo.setParams(params);
        if (ex.algorithm === 'custom-x') {
            if (ex.xvals == null) {
                throw new Error(`dataset "${ds.name}": custom-x needs "xvals", e.g. [1, 2, 5, 10]`);
            }
            algo.setXVals(Array.isArray(ex.xvals) ? '[' + ex.xvals.join(', ') + ']' : String(ex.xvals));
        }
        ad.algorithm = algo;
        ad.imageWidth = im.width;
        ad.imageHeight = im.height;
        ad.generateBinaryData(im.imageData);
        const before = ds.getCount();
        algo.run(ad, ds, axes, im.imageData);
        let expected = null;
        if (ex.algorithm === 'custom-x' && Array.isArray(ex.xvals)) {
            expected = ex.xvals.length;
        }
        if (Array.isArray(ex.labels)) {
            applyLabels(ds, before, ex.labels);
        }
        return {
            matchedPixels: ad.binaryData.size,
            maskPixels: ad.mask.size,
            params: algo.getParams ? algo.getParams() : params,
            expectedPoints: expected,
            foundPoints: ds.getCount()
        };
    }

    // markers: normalized cross-correlation with a template drawn from
    // params.shape/size (hollow, stroke) or taken around params.seed [px, py]
    // (a marker in the image, as the UI's template matching); sub-pixel
    // positions
    function extractMarkers(ds, im, ad, ex) {
        const p = Object.assign({
            threshold: 0.6
        }, ex.params || {});
        ad.imageWidth = im.width;
        ad.imageHeight = im.height;
        ad.generateBinaryData(im.imageData);
        let templ;
        if (Array.isArray(p.seed)) {
            const algo = new wpd.TemplateMatcherAlgo();
            algo.setSeedPixel({
                x: Math.round(p.seed[0]),
                y: Math.round(p.seed[1])
            });
            templ = algo.extractTemplate(ad);
            if (templ == null) {
                throw new Error(`dataset "${ds.name}": no marker of the color at seed ${JSON.stringify(p.seed)}`);
            }
        } else {
            if (p.shape == null || !(p.size > 0)) {
                throw new Error(`dataset "${ds.name}": markers needs params.shape and params.size (px), or params.seed [px, py]`);
            }
            templ = wpd.TemplateMatcherAlgo.syntheticTemplate(p.shape, p.size, p);
        }
        const found = refineMatches(templ, matchTemplate(templ, p.threshold, ad.binaryData, im.width, im.height),
            ad.binaryData, im.width, im.height);
        const [xo, yo] = wpd.TemplateMatcherAlgo.matchOffset(templ);
        const before = ds.getCount();
        for (const [x, y] of found) {
            ds.addPixel(x + xo, y + yo);
        }
        if (Array.isArray(ex.labels)) {
            applyLabels(ds, before, ex.labels);
        }
        return {
            matchedPixels: ad.binaryData.size,
            maskPixels: ad.mask.size,
            params: p,
            expectedPoints: null,
            foundPoints: ds.getCount()
        };
    }

    function addPoints(ds, axes, points) {
        for (const p of points) {
            let px, py;
            if (p.px) {
                [px, py] = p.px;
            } else if (p.data) {
                if (!(axes instanceof wpd.XYAxes)) {
                    throw new Error(`dataset "${ds.name}": "data" points need XY axes; give "px" for ${axes.name}`);
                }
                const pix = axes.dataToPixel(num(p.data[0]), num(p.data[1]));
                if (!Number.isFinite(pix.x) || !Number.isFinite(pix.y)) {
                    throw new Error(`dataset "${ds.name}": point ${JSON.stringify(p.data)} is not on the axes (log axes need positive values)`);
                }
                px = pix.x;
                py = pix.y;
            } else {
                throw new Error(`dataset "${ds.name}": each point needs "px": [x, y] or "data": [x, y]`);
            }
            if (p.label != null) {
                if (ds.getMetadataKeys().indexOf('label') < 0) {
                    ds.setMetadataKeys(['label']);
                }
                ds.addPixel(px, py, {
                    label: String(p.label)
                });
            } else {
                ds.addPixel(px, py);
            }
        }
    }

    function sortDataset(ds, axes, by) {
        const items = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            const d = axes.pixelToData(p.x, p.y);
            items.push({
                x: p.x,
                y: p.y,
                metadata: p.metadata,
                key: by === 'x' ? d[0] : by === 'y' ? d[1] : by === 'theta' ? d[1] : by === 'px' ? p.x : p.y
            });
        }
        items.sort((a, b) => a.key - b.key);
        ds.clearAll();
        for (const it of items) {
            ds.addPixel(it.x, it.y, it.metadata);
        }
    }

    // the dataset's rows as WPD exports them (dates as text, in the
    // format of the calibration values)
    function tableFor(ds) {
        wpd.plotDataProvider.setDataSource(ds);
        const data = wpd.plotDataProvider.getData();
        return {
            fields: data.fields,
            rows: data.rawData.map((row) => row.map((v, i) => (data.fieldDateFormat[i] != null && v != null) ?
                wpd.dateConverter.formatDateNumber(v, data.fieldDateFormat[i]) : v))
        };
    }

    function formatLike(value, dateText) {
        return wpd.dateConverter.formatDateNumber(value, wpd.dateConverter.getFormatString(String(dateText)));
    }

    // warnings worth a look before trusting a dataset
    function datasetWarnings(ds, axes, spec, table) {
        const w = [];
        if (ds.getCount() === 0) {
            w.push('no points');
            return w;
        }
        if (axes instanceof wpd.XYAxes) {
            // points well outside the area spanned by the calibration and
            // check points (which sit on the axes) are suspicious
            const c = spec.calibration;
            const pts = [c.x1, c.x2, c.y1, c.y2].concat((spec.checks || []).map((k) => k.px));
            const xs = pts.map((p) => +p[0]),
                ys = pts.map((p) => +p[1]);
            const x0 = Math.min(...xs),
                x1 = Math.max(...xs),
                y0 = Math.min(...ys),
                y1 = Math.max(...ys);
            const mx = Math.max(20, 0.1 * (x1 - x0)),
                my = Math.max(20, 0.1 * (y1 - y0));
            let out = 0;
            for (let i = 0; i < ds.getCount(); i++) {
                const p = ds.getPixel(i);
                if (p.x < x0 - mx || p.x > x1 + mx || p.y < y0 - my || p.y > y1 + my) {
                    out++;
                }
            }
            if (out > 0) {
                w.push(`${out} point(s) lie well outside the calibrated area`);
            }
        }
        return w;
    }

    const OVERLAY_COLORS = ['#ff00ff', '#00b4ff', '#ff7f00', '#00c000', '#ff0040', '#7f3fff', '#b8a000', '#00a090'];

    async function overlay(im, imageIndex, plotData, axesByImage, datasets, extractsByImage, hideMasks) {
        const canvas = makeCanvas(im.width, im.height);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(im.canvas, 0, 0);
        // fade the chart so the marks stand out
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(0, 0, im.width, im.height);
        const s = Math.max(1, Math.min(im.width, im.height) / 700);
        ctx.lineWidth = 1.5 * s;

        const drawArea = (area, color, cross) => {
            if (Array.isArray(area)) {
                ctx.setLineDash([6 * s, 4 * s]);
                ctx.strokeStyle = color;
                ctx.lineWidth = 1.5 * s;
                ctx.strokeRect(area[0], area[1], area[2] - area[0], area[3] - area[1]);
                if (cross) {
                    ctx.beginPath();
                    ctx.moveTo(area[0], area[1]);
                    ctx.lineTo(area[2], area[3]);
                    ctx.stroke();
                }
                ctx.setLineDash([]);
            } else if (area.polygon) {
                ctx.setLineDash([6 * s, 4 * s]);
                ctx.strokeStyle = color;
                ctx.lineWidth = 1.5 * s;
                ctx.beginPath();
                area.polygon.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
                ctx.closePath();
                ctx.stroke();
                ctx.setLineDash([]);
            } else if (area.band) {
                // the band itself, translucent
                ctx.save();
                ctx.globalAlpha = 0.15;
                ctx.strokeStyle = color;
                ctx.lineWidth = +area.width || 10;
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.beginPath();
                area.band.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
                ctx.stroke();
                ctx.restore();
            }
        };
        if (!hideMasks) {
            for (const ex of extractsByImage[imageIndex] || []) {
                for (const area of ex.include) {
                    drawArea(area, 'rgba(0,90,255,0.9)', false);
                }
                for (const area of ex.exclude || []) {
                    drawArea(area, 'rgba(255,0,0,0.9)', true);
                }
            }
        }

        ctx.font = `${Math.round(12 * s)}px sans-serif`;
        for (const axes of axesByImage[imageIndex] || []) {
            const cal = axes.calibration;
            if (cal == null) {
                continue;
            }
            for (let i = 0; i < cal.getCount(); i++) {
                const p = cal.getPoint(i);
                const r = 9 * s;
                ctx.strokeStyle = '#d00000';
                ctx.lineWidth = 1.5 * s;
                ctx.beginPath();
                ctx.moveTo(p.px - r, p.py);
                ctx.lineTo(p.px + r, p.py);
                ctx.moveTo(p.px, p.py - r);
                ctx.lineTo(p.px, p.py + r);
                ctx.stroke();
                const label = (cal.labels ? cal.labels[i] : 'P' + i);
                ctx.fillStyle = '#d00000';
                ctx.fillText(label, p.px + r * 0.6, p.py - r * 0.6);
            }
        }

        const legend = [];
        datasets.forEach((d, i) => {
            if (d.image !== imageIndex) {
                return;
            }
            const color = OVERLAY_COLORS[i % OVERLAY_COLORS.length];
            legend.push([d.ds.name + ` (${d.ds.getCount()})`, color]);
            ctx.strokeStyle = color;
            ctx.lineWidth = 2 * s;
            for (let k = 0; k < d.ds.getCount(); k++) {
                const p = d.ds.getPixel(k);
                ctx.beginPath();
                ctx.arc(p.x, p.y, 3.5 * s, 0, 2 * Math.PI);
                ctx.stroke();
                if (p.metadata && p.metadata.label != null) {
                    ctx.fillStyle = color;
                    ctx.fillText(String(p.metadata.label), p.x + 5 * s, p.y - 5 * s);
                }
            }
        });

        // legend, top-left
        const lh = 16 * s;
        const lw = Math.max(80, ...legend.map(([t]) => ctx.measureText(t).width)) + 30 * s;
        if (legend.length) {
            ctx.fillStyle = 'rgba(255,255,255,0.9)';
            ctx.fillRect(4, 4, lw, lh * legend.length + 8);
            ctx.strokeStyle = '#444';
            ctx.lineWidth = 1;
            ctx.strokeRect(4, 4, lw, lh * legend.length + 8);
            legend.forEach(([t, color], i) => {
                const y = 8 + lh * i + lh / 2;
                ctx.strokeStyle = color;
                ctx.lineWidth = 2 * s;
                ctx.beginPath();
                ctx.arc(14 * s, y, 4 * s, 0, 2 * Math.PI);
                ctx.stroke();
                ctx.fillStyle = '#000';
                ctx.fillText(t, 24 * s, y + 4 * s);
            });
        }
        return canvasToB64(canvas);
    }

    // Build the whole project from a spec (see the skill's reference.md).
    // images: [{name, png}] in spec.images order.
    async function run(spec, images, {
        project = false,
        exports = [],
        hideMasks = false
    } = {}) {
        wpd.appData.reset();
        const plotData = wpd.appData.getPlotData();
        const decoded = [];
        for (const img of images) {
            decoded.push(await decode(img.png));
        }

        const axesByName = new Map();
        const axesSpecByName = new Map();
        const axesImage = new Map();
        const axesByImage = {};
        const report = {
            axes: [],
            datasets: [],
            warnings: []
        };

        for (const a of spec.axes || []) {
            if (!a.name) {
                throw new Error('every axes needs a "name"');
            }
            if (axesByName.has(a.name)) {
                throw new Error(`two axes are named "${a.name}"; names must be unique in a project`);
            }
            const imageIndex = a.image || 0;
            if (!(imageIndex >= 0 && imageIndex < decoded.length)) {
                throw new Error(`axes "${a.name}": image ${imageIndex} does not exist`);
            }
            const axes = makeAxes(a);
            plotData.addAxes(axes);
            axesByName.set(a.name, axes);
            axesSpecByName.set(a.name, a);
            axesImage.set(a.name, imageIndex);
            (axesByImage[imageIndex] = axesByImage[imageIndex] || []).push(axes);
            const checks = runChecks(axes, a);
            const worst = checks.reduce((m, c) => Math.max(m, c.errorPercentOfAxis || 0), 0);
            report.axes.push({
                name: a.name,
                type: a.type || 'xy',
                image: imageIndex,
                checks,
                worstCheckErrorPercent: checks.length ? worst : null
            });
            if (checks.length === 0 && a.type !== 'image') {
                report.warnings.push(`axes "${a.name}": no calibration checks; add "checks" with other labelled ticks`);
            } else if (worst > 1) {
                report.warnings.push(`axes "${a.name}": a calibration check is off by ${worst}% of the axis`);
            }
        }

        const datasets = [];
        const extractsByImage = {};
        const names = new Set();
        for (const d of spec.datasets || []) {
            if (!d.name) {
                throw new Error('every dataset needs a "name"');
            }
            if (names.has(d.name)) {
                throw new Error(`two datasets are named "${d.name}"; names must be unique in a project`);
            }
            names.add(d.name);
            const axes = axesByName.get(d.axes);
            if (axes == null) {
                throw new Error(`dataset "${d.name}": no axes named "${d.axes}"`);
            }
            const imageIndex = axesImage.get(d.axes);
            const ds = new wpd.Dataset();
            ds.name = d.name;
            const display = d.color || (d.extract && d.extract.color) || [200, 0, 0];
            const rgb = hexToRgb(display);
            ds.colorRGB = new wpd.Color(rgb[0], rgb[1], rgb[2]);
            plotData.addDataset(ds);
            plotData.setAxesForDataset(ds, axes);
            const entry = {
                name: d.name,
                axes: d.axes,
                image: imageIndex
            };
            if (d.extract) {
                // one automatic extraction per dataset, as in WPD (each run
                // replaces the dataset's points); several areas go in "include"
                if (Array.isArray(d.extract)) {
                    throw new Error(`dataset "${d.name}": "extract" is one object; put several areas in its "include" list`);
                }
                entry.extraction = extract(plotData, ds, axes, decoded[imageIndex], d.extract);
                if (entry.extraction.expectedPoints != null && entry.extraction.foundPoints < entry.extraction.expectedPoints) {
                    report.warnings.push(`dataset "${d.name}": custom-x found ${entry.extraction.foundPoints} of ${entry.extraction.expectedPoints} xvals (no matching pixels at the others, e.g. at the ends of the line); add those as points`);
                }
                (extractsByImage[imageIndex] = extractsByImage[imageIndex] || []).push({
                    include: d.extract.box ? [d.extract.box] : d.extract.include,
                    exclude: d.extract.exclude
                });
            }
            if (d.points) {
                addPoints(ds, axes, d.points);
            }
            if (d.sort) {
                sortDataset(ds, axes, d.sort);
            }
            const table = tableFor(ds);
            entry.count = ds.getCount();
            entry.fields = table.fields;
            entry.rows = table.rows;
            entry.pixels = [];
            for (let i = 0; i < ds.getCount(); i++) {
                const p = ds.getPixel(i);
                entry.pixels.push([+p.x.toFixed(2), +p.y.toFixed(2)]);
            }
            const warnings = datasetWarnings(ds, axes, axesSpecByName.get(d.axes), table);
            warnings.forEach((w) => report.warnings.push(`dataset "${d.name}": ${w}`));
            report.datasets.push(entry);
            datasets.push({
                ds,
                image: imageIndex
            });
        }

        const overlays = [];
        for (let i = 0; i < decoded.length; i++) {
            overlays.push(await overlay(decoded[i], i, plotData, axesByImage, datasets, extractsByImage, hideMasks));
        }

        const result = {
            report,
            overlays
        };

        // project file, as the app saves it (saveResume.buildProjectFile)
        if (project) {
            let metadata = {};
            if (images.length > 1) {
                const axesMap = {},
                    dsMap = {};
                for (const [name, idx] of axesImage) {
                    axesMap[name] = idx;
                }
                for (const d of report.datasets) {
                    dsMap[d.name] = d.image;
                }
                metadata = {
                    file: {
                        axes: axesMap,
                        datasets: dsMap,
                        measurements: []
                    }
                };
            }
            const json = JSON.stringify(plotData.serialize(metadata));
            const projectName = spec.name;
            const tarWriter = new tarball.TarWriter();
            tarWriter.addFolder(projectName + '/');
            tarWriter.addTextFile(projectName + '/info.json', JSON.stringify({
                version: [4, 0],
                json: 'wpd.json',
                images: images.map((im) => im.name)
            }));
            tarWriter.addTextFile(projectName + '/wpd.json', json);
            images.forEach((im) => {
                tarWriter.addFile(projectName + '/' + im.name, new Blob([b64ToBytes(im.png)], {
                    type: 'image/png'
                }));
            });
            const tarBytes = await tarWriter.write();
            result.project = bytesToB64(await wpd.compression.gzip(tarBytes));
        }

        // exports, through the app's own "Export All" code
        if (exports.length) {
            const tables = wpd.dataExport.getDatasetTables();
            result.exports = {};
            for (const fmt of exports) {
                if (fmt === 'csv') {
                    result.exports.csv = btoa(unescape(encodeURIComponent(wpd.dataExport.makeCSV(tables, {
                        digits: 5,
                        style: 'ignore',
                        decimalSeparator: 'point',
                        columnSeparator: ','
                    }))));
                } else if (fmt === 'xlsx') {
                    result.exports.xlsx = bytesToB64(await wpd.xlsxWriter.build(tables));
                } else if (fmt === 'mat') {
                    result.exports.mat = bytesToB64(wpd.matWriter.build(tables));
                } else if (fmt === 'python' || fmt === 'py') {
                    result.exports.py = btoa(unescape(encodeURIComponent(wpd.tableExport.toPythonText(tables))));
                } else if (fmt === 'json') {
                    result.exports.json = btoa(unescape(encodeURIComponent(JSON.stringify({
                        datasets: tables
                    }, null, 2))));
                } else {
                    throw new Error(`unknown export format "${fmt}" (csv, xlsx, mat, python, json)`);
                }
            }
        }
        return result;
    }

    return {
        toPNG,
        renderPdf,
        crop,
        grid,
        colors,
        profile,
        pixels,
        lines,
        run
    };
})();
