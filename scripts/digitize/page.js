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

    async function openPdf(b64) {
        const pdfjsLib = await import('/node_modules/pdfjs-dist/build/pdf.min.mjs');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs';
        const pdf = await pdfjsLib.getDocument({
            data: b64ToBytes(b64)
        }).promise;
        return {
            pdfjsLib,
            pdf
        };
    }

    async function renderPdf(b64, {
        scale = 3,
        pages = null
    } = {}) {
        const {
            pdf
        } = await openPdf(b64);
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

    // an image record (as decode gives) for pixels in an ImageData-like
    function fromImageData(img) {
        const canvas = makeCanvas(img.width, img.height);
        const ctx = canvas.getContext('2d', {
            willReadFrequently: true
        });
        const data = ctx.createImageData(img.width, img.height);
        data.data.set(img.data);
        ctx.putImageData(data, 0, 0);
        return {
            canvas,
            ctx,
            width: img.width,
            height: img.height,
            imageData: data
        };
    }

    // The image edits a scan needs, as WPD's Image Editing would make them
    // (wpd.imagePipeline ops, saved with the project): flatten an uneven
    // paper (the paper's brightness varying across the image), remove noise
    // (dark specks on the paper), then straighten a tilt (estimateSkew on
    // the cleaned image, as the Straighten button). Returns {ops,
    // reasons, png (the edited image), width, height}.
    async function clean(b64) {
        const im = await decode(b64);
        const ops = [],
            reasons = [];
        const W = im.width,
            H = im.height,
            d = im.imageData.data;
        const lum = (i) => 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
        // the paper: the brightest tenth of each block of an 8x8 grid
        const papers = [];
        for (let by = 0; by < 8; by++) {
            for (let bx = 0; bx < 8; bx++) {
                const vals = [];
                for (let y = Math.floor(by * H / 8); y < Math.floor((by + 1) * H / 8); y += 2) {
                    for (let x = Math.floor(bx * W / 8); x < Math.floor((bx + 1) * W / 8); x += 2) {
                        vals.push(lum(y * W + x));
                    }
                }
                if (vals.length) {
                    vals.sort((a, b) => a - b);
                    papers.push(vals[Math.floor(0.9 * (vals.length - 1))]);
                }
            }
        }
        papers.sort((a, b) => a - b);
        const spread = papers[papers.length - 2] - papers[1];
        if (spread > 25) {
            ops.push({
                type: 'flatten',
                radius: Math.max(20, Math.round(Math.min(W, H) / 25)),
                background: 'light'
            });
            reasons.push(`uneven paper (brightness ${Math.round(papers[1])}..${Math.round(papers[papers.length - 2])})`);
        }
        // specks: on the paper, pixels much darker than most of their 3x3
        let specks = 0,
            paperPixels = 0;
        const paper = papers[Math.floor(papers.length / 2)];
        for (let y = 1; y < H - 1; y += 2) {
            for (let x = 1; x < W - 1; x += 2) {
                const v = lum(y * W + x);
                let light = 0;
                for (const [dx, dy] of [
                        [-1, 0],
                        [1, 0],
                        [0, -1],
                        [0, 1]
                    ]) {
                    if (lum((y + dy) * W + x + dx) > paper - 30) {
                        light++;
                    }
                }
                if (light === 4) {
                    paperPixels++;
                    if (v < paper - 60) {
                        specks++;
                    }
                }
            }
        }
        if (paperPixels > 0 && specks / paperPixels > 0.02) {
            ops.push({
                type: 'median',
                radius: 1
            });
            reasons.push(`noisy (${(100 * specks / paperPixels).toFixed(2)}% specks)`);
        }
        // the tilt, measured on the cleaned paper (specks and shading blur
        // the profiles)
        const flat = ops.length ? wpd.imagePipeline.renderOps(im.imageData, ops) : im.imageData;
        const est = wpd.imagePipeline.estimateSkew(flat);
        if (est.confidence >= 1.5 && Math.abs(est.degrees) >= 0.2) {
            ops.push({
                type: 'rotate',
                degrees: +(-est.degrees).toFixed(2),
                auto: true
            });
            reasons.unshift(`tilted ${Math.abs(est.degrees).toFixed(2)}°`);
        }
        const out = ops.length ? fromImageData(wpd.imagePipeline.renderOps(im.imageData, ops)) : im;
        return {
            ops,
            reasons,
            png: await canvasToB64(out.canvas),
            width: out.width,
            height: out.height
        };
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

    // The axes of a chart: the plot frame, the tick marks along its bottom
    // and left lines (or the grid lines when there are no ticks), major and
    // minor ticks by length, the evenly spaced fit of the major ticks, log
    // spacing of the minor ticks, the text label of each major tick and a
    // numbered montage of the labels. With `labels` ({x: [...], y: [...]},
    // one value per major tick, null to skip), an XY axes spec fragment.
    async function axes(b64, {
        labels = null,
        montage = true,
        minLength = 0.25
    } = {}) {
        const im = await decode(b64);
        const W = im.width,
            H = im.height;
        const frame = wpd.plotFrame.detect(im.imageData, {
            minLength: minLength
        });
        if (!frame || !frame.bottom || !frame.left) {
            return {
                frame: frame ? {
                    kind: frame.kind,
                    box: boxOf(frame.box)
                } : null
            };
        }
        const text = wpd.textDetection.find(im.imageData, {
            frame: frame
        });
        const found = wpd.lineDetection.detect(im.imageData, {
            minLength: minLength
        });
        const r2 = (v) => +v.toFixed(2);
        const LOG_FRACTIONS = [2, 3, 4, 5, 6, 7, 8, 9].map(Math.log10);

        const axis = (horizontal) => {
            const line = horizontal ? frame.bottom : frame.left;
            // along the axis in the direction of increasing values
            const along = (t) => horizontal ? t[0] : -t[1];
            let ticks = (horizontal ? line.ticksBelow.concat(line.ticksAbove) : line.ticksLeft.concat(line.ticksRight))
                .map((t) => ({
                    px: [t[0], t[1]],
                    u: along(t),
                    length: t[2]
                }));
            let source = 'ticks';
            // within the frame (a line running on past the corner)
            const lo = horizontal ? frame.box.x0 - 4 : -(frame.box.y1 + 4),
                hi = horizontal ? frame.box.x1 + 4 : -(frame.box.y0 - 4);
            ticks = ticks.filter((t) => t.u >= lo && t.u <= hi);
            // the same tick on both sides (crossing the line)
            ticks.sort((a, b) => a.u - b.u);
            ticks = ticks.filter((t, k) => {
                const n = ticks[k + 1];
                if (n && Math.abs(n.u - t.u) <= 1.5) {
                    n.length += t.length;
                    return false;
                }
                return true;
            });
            if (ticks.length < 3) {
                // grid lines across the plot as ticks
                const span = horizontal ? frame.box.y1 - frame.box.y0 : frame.box.x1 - frame.box.x0;
                const sides = (horizontal ? [frame.left, frame.right] : [frame.top, frame.bottom]).filter(Boolean)
                    .map((l) => horizontal ? l.x : l.y);
                const grid = (horizontal ? found.vertical : found.horizontal).filter((l) => l.length >= 0.8 * span &&
                    sides.every((v) => Math.abs((horizontal ? l.x : l.y) - v) > 3));
                const at = (l) => horizontal ? [l.x, line.y] : [line.x, l.y];
                const gt = grid.map((l) => ({
                    px: at(l),
                    u: along(at(l)),
                    length: 0
                })).sort((a, b) => a.u - b.u);
                // the frame's sides are ticks too when grid lines fall between
                if (gt.length >= 1) {
                    const ends = horizontal ? [frame.left, frame.right] : [frame.bottom, frame.top];
                    ends.filter(Boolean).forEach((l) => gt.push({
                        px: horizontal ? [l.x, line.y] : [line.x, l.y],
                        u: along(horizontal ? [l.x, line.y] : [line.x, l.y]),
                        length: 0
                    }));
                    gt.sort((a, b) => a.u - b.u);
                    ticks = gt;
                    source = 'grid';
                }
            }
            if (ticks.length < 2) {
                return {
                    line: horizontal ? line.y : line.x,
                    ticks: [],
                    anchors: [],
                    source: source
                };
            }
            // major ticks: the long ones (when lengths differ clearly)
            // the major length: the longest that at least two ticks share (a
            // line touching the axis makes one long mark)
            const lengths = ticks.map((t) => t.length).sort((a, b) => b - a);
            const maxLen = lengths.find((v, k) => lengths.filter((w) => Math.abs(w - v) <= 1).length >= 2) ?? lengths[0];
            const minLen = Math.min(...ticks.map((t) => t.length));
            ticks.forEach((t) => {
                t.major = maxLen === 0 || minLen >= 0.7 * maxLen || (t.length >= 0.7 * maxLen && t.length <= 1.3 * maxLen + 1);
            });
            const major = ticks.filter((t) => t.major);
            if (major.length < 2) {
                return {
                    line: horizontal ? line.y : line.x,
                    ticks: [],
                    anchors: [],
                    source: source
                };
            }
            let fit = major.length >= 3 ? wpd.vision.ransac1D(major.map((t) => t.u), {
                tol: 1.5
            }) : null;
            // marks off the spacing of most major ticks are not ticks (a
            // curve touching the axis)
            let offSpacing = 0;
            if (fit && fit.inliers.length >= 3 && fit.inliers.length >= 0.7 * major.length) {
                const keep = new Set(fit.inliers.map((i) => major[i]));
                for (let k = major.length - 1; k >= 0; k--) {
                    if (!keep.has(major[k])) {
                        offSpacing++;
                        ticks.splice(ticks.indexOf(major[k]), 1);
                        major.splice(k, 1);
                    }
                }
                fit = wpd.vision.ransac1D(major.map((t) => t.u), {
                    tol: 1.5
                });
            }
            // a longer mark on the spacing is a major tick (a line touching
            // the axis there lengthens it)
            if (fit) {
                ticks.filter((t) => !t.major && t.length > maxLen).forEach((t) => {
                    const k = Math.round((t.u - fit.offset) / fit.step);
                    if (Math.abs(fit.offset + k * fit.step - t.u) <= 1.5) {
                        t.major = true;
                        major.push(t);
                    }
                });
                major.sort((a, b) => a.u - b.u);
            }
            // with ticks, a major tick hidden in a corner of the frame: the
            // spacing lands on a side
            const sideU = (horizontal ? [frame.left, frame.right] : [frame.bottom, frame.top]).filter(Boolean)
                .map((l) => horizontal ? l.x : -l.y);
            const fitStep = fit ? fit.step : major.length === 2 ? major[1].u - major[0].u : null;
            if (source === 'ticks' && fitStep && fitStep > 8) {
                const offset = fit ? fit.offset : major[0].u;
                for (const su of sideU) {
                    const k = Math.round((su - offset) / fitStep);
                    const near = Math.abs(offset + k * fitStep - su) <= Math.max(2, 0.02 * fitStep);
                    if (near && !major.some((t) => Math.abs(t.u - su) < 0.5 * fitStep)) {
                        const t = {
                            px: horizontal ? [su, line.y] : [line.x, -su],
                            u: su,
                            length: maxLen,
                            major: true,
                            corner: true
                        };
                        ticks.push(t);
                        major.push(t);
                    }
                }
                ticks.sort((a, b) => a.u - b.u);
                major.sort((a, b) => a.u - b.u);
                if (major.length >= 3) {
                    fit = wpd.vision.ransac1D(major.map((t) => t.u), {
                        tol: 1.5
                    });
                }
            }
            // log: minor ticks at log10(2..9) of each major interval
            const minor = ticks.filter((t) => !t.major);
            let logScore = null,
                linScore = null,
                perInterval = 0;
            if (minor.length >= 3 && major.length >= 2) {
                const fr = [];
                const counts = [];
                for (let k = 0; k + 1 < major.length; k++) {
                    const a = major[k].u,
                        b = major[k + 1].u;
                    const inside = minor.filter((t) => t.u > a && t.u < b);
                    counts.push(inside.length);
                    inside.forEach((t) => fr.push({
                        f: (t.u - a) / (b - a),
                        n: inside.length
                    }));
                }
                perInterval = counts.length ? Math.max(...counts) : 0;
                if (fr.length >= 3) {
                    const near = (f, set) => Math.min(...set.map((v) => Math.abs(v - f)));
                    logScore = fr.reduce((sum, x) => sum + near(x.f, LOG_FRACTIONS), 0) / fr.length;
                    linScore = fr.reduce((sum, x) => sum + near(x.f, Array.from({
                        length: x.n
                    }, (_, i) => (i + 1) / (x.n + 1))), 0) / fr.length;
                }
            }
            const log = logScore != null && logScore < 0.02 && logScore < 0.5 * linScore;
            // labels: the words of the text just outside the axis (lines
            // split at gaps wider than half their height: a row of tick
            // labels can be one text line), each to its nearest tick
            const step = fit ? fit.step : Math.abs(major[1].u - major[0].u);
            const reach = Math.max(8, 0.5 * step);
            const lineAt = horizontal ? line.y : line.x;
            const words = [];
            for (const l of text.lines) {
                const gap = horizontal ? l.y0 - lineAt : lineAt - l.x1 - 1;
                if (gap < 0 || gap > 4 * l.height + maxLen + 6) {
                    continue;
                }
                const ms = l.members.slice().sort((a, b) => a.bbox.x0 - b.bbox.x0);
                let w = null;
                for (const m of ms) {
                    if (w && m.bbox.x0 - w.x1 - 1 <= Math.max(2, 0.5 * l.height)) {
                        w.x1 = Math.max(w.x1, m.bbox.x1);
                        w.y0 = Math.min(w.y0, m.bbox.y0);
                        w.y1 = Math.max(w.y1, m.bbox.y1);
                    } else {
                        w = {
                            x0: m.bbox.x0,
                            y0: m.bbox.y0,
                            x1: m.bbox.x1,
                            y1: m.bbox.y1,
                            gap: gap
                        };
                        words.push(w);
                    }
                }
            }
            // rotated text (the y axis title): words stacked in a column with
            // small gaps, taller than 2.5 glyphs
            if (!horizontal && words.length) {
                const parentOf = words.map((w, i) => i);
                const find = (i) => parentOf[i] === i ? i : (parentOf[i] = find(parentOf[i]));
                for (let i = 0; i < words.length; i++) {
                    for (let j = i + 1; j < words.length; j++) {
                        const a = words[i],
                            b = words[j];
                        const h = Math.min(a.y1 - a.y0, b.y1 - b.y0) + 1;
                        const xo = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1;
                        const yg = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1) - 1;
                        if (xo >= 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0) && yg <= 0.5 * h) {
                            parentOf[find(j)] = find(i);
                        }
                    }
                }
                // (a dense column of tick labels chains too: most of its words
                // are centered on major ticks)
                const tickStep = fit ? fit.step : Math.abs(major[1].u - major[0].u);
                const onTick = (w) => major.some((t) => Math.abs(t.px[1] - (w.y0 + w.y1 + 1) / 2) <= 0.2 * tickStep);
                const span = new Map();
                words.forEach((w, i) => {
                    const r = find(i);
                    const v = span.get(r) || {
                        y0: Infinity,
                        y1: -Infinity,
                        h: Infinity,
                        n: 0,
                        on: 0
                    };
                    v.n++;
                    v.on += onTick(w) ? 1 : 0;
                    v.y0 = Math.min(v.y0, w.y0);
                    v.y1 = Math.max(v.y1, w.y1);
                    v.h = Math.min(v.h, w.y1 - w.y0 + 1);
                    span.set(r, v);
                });
                for (let k = words.length - 1; k >= 0; k--) {
                    const v = span.get(find(k));
                    if (v.y1 - v.y0 + 1 > 2.5 * Math.max(v.h, 6) && v.on < 0.7 * v.n) {
                        words.splice(k, 1);
                    }
                }
            }
            // the words in the row (column) nearest the axis
            if (words.length) {
                const g0 = Math.min(...words.map((w) => w.gap));
                for (let k = words.length - 1; k >= 0; k--) {
                    const w = words[k];
                    if (w.gap > g0 + (horizontal ? 0.8 * (w.y1 - w.y0 + 1) : 40)) {
                        words.splice(k, 1);
                    }
                }
            }
            // labels between the ticks (categories): anchor them to the
            // middles of the intervals
            const wc = (w) => horizontal ? (w.x0 + w.x1 + 1) / 2 : (w.y0 + w.y1 + 1) / 2;
            const pos = (t) => horizontal ? t.px[0] : t.px[1];
            let between = false;
            if (words.length >= 2 && major.length >= 3) {
                const offs = words.map((w) => {
                    const c = wc(w);
                    // the interval holding c
                    for (let j = 0; j + 1 < major.length; j++) {
                        const a = pos(major[j]),
                            b = pos(major[j + 1]);
                        if ((c - a) * (c - b) <= 0) {
                            return Math.abs((c - a) / (b - a) - 0.5);
                        }
                    }
                    return 0.5;
                }).sort((a, b) => a - b);
                between = offs[offs.length >> 1] < 0.15;
            }
            const anchors = between ? major.slice(1).map((t, k) => ({
                px: [(major[k].px[0] + t.px[0]) / 2, (major[k].px[1] + t.px[1]) / 2],
                between: true
            })) : major;
            // y labels: words left of the axis in a tick's row join up (the
            // label is all of it, "1.5 x 10")
            anchors.forEach((t, k) => {
                t.n = k + 1;
                const tc = pos(t);
                const mine = words.filter((w) => {
                    const c = horizontal ? (w.x0 + w.x1 + 1) / 2 : (w.y0 + w.y1 + 1) / 2;
                    if (Math.abs(c - tc) > reach) {
                        return false;
                    }
                    // nearest tick for this word
                    return anchors.every((o) => o === t || Math.abs(pos(o) - c) >= Math.abs(c - tc));
                });
                if (!mine.length) {
                    t.label = null;
                    return;
                }
                const near = mine;
                let use = near;
                if (!horizontal) {
                    // from the axis leftwards while the words follow on
                    // (same row: overlapping the nearest word, similar height;
                    // not the rotated axis title)
                    near.sort((a, b) => b.x1 - a.x1);
                    const first = near[0];
                    const fh = first.y1 - first.y0 + 1;
                    use = [first];
                    let left = first.x0;
                    for (const w of near.slice(1)) {
                        const h = w.y1 - w.y0 + 1;
                        const overlap = Math.min(w.y1, first.y1) - Math.max(w.y0, first.y0) + 1;
                        if (left - w.x1 - 1 <= 0.8 * fh && h <= 1.5 * fh && overlap >= 0.5 * Math.min(h, fh)) {
                            use.push(w);
                            left = Math.min(left, w.x0);
                        }
                    }
                }
                t.label = [Math.min(...use.map((w) => w.x0)), Math.min(...use.map((w) => w.y0)),
                    Math.max(...use.map((w) => w.x1)) + 1, Math.max(...use.map((w) => w.y1)) + 1
                ];
            });
            return {
                line: lineAt,
                source: source,
                ticks: ticks.map((t) => ({
                    px: [r2(t.px[0]), r2(t.px[1])],
                    major: t.major,
                    corner: t.corner || undefined,
                    length: t.length
                })),
                // where the labels belong: the major ticks, or the middles
                // between them (categories)
                anchors: anchors.map((t) => ({
                    n: t.n,
                    px: [r2(t.px[0]), r2(t.px[1])],
                    label: t.label
                })),
                between: between,
                majors: major.length,
                step: fit ? r2(fit.step) : null,
                rms: fit ? r2(fit.rms) : null,
                regular: !!fit && fit.inliers.length === major.length,
                outliers: fit ? major.length - fit.inliers.length : null,
                offSpacing: offSpacing,
                minorPerInterval: perInterval,
                log: log,
                logScore: logScore != null ? r2(logScore) : null
            };
        };
        const x = axis(true),
            y = axis(false);
        // the labels read (wpd.labelReader) and checked against the ticks
        readTicks(im.imageData, x, true);
        readTicks(im.imageData, y, false);
        const out = {
            frame: {
                kind: frame.kind,
                box: boxOf(frame.box),
                angle: +frame.angle.toFixed(2)
            },
            x: x,
            y: y
        };
        if (montage === 'always' || (montage && !(x.read && x.read.sure && y.read && y.read.sure))) {
            out.montage = await labelMontage(im, [
                ['x', x],
                ['y', y]
            ]);
        }
        if (labels) {
            out.spec = axesSpec(x, y, labels);
        } else if (x.read && x.read.sure && y.read && y.read.sure) {
            out.spec = axesSpec(x, y, {
                x: x.read.values,
                y: y.read.values
            });
            out.spec.proposed = true;
        }
        return out;
    }

    // A polar plot's grid (wpd.polarFinder): the center, the rings and the
    // spokes, the label beside each (ring labels about their radius, angle
    // labels past the outer ring on their spoke's line) and a montage of
    // them tagged r1.. (inner to outer) and a1.. (counterclockwise from
    // east). With `labels` ({r: [...], a: [...]}, one value per ring and
    // spoke, null to skip), a polar axes spec fragment.
    async function polar(b64, {
        labels = null,
        montage = true
    } = {}) {
        const im = await decode(b64);
        const det = wpd.polarFinder.detect(im.imageData);
        if (det == null) {
            return {
                found: false
            };
        }
        const c = det.center,
            R = det.outer;
        const r2 = (v) => +v.toFixed(2);
        const paper = wpd.colorUtils.paperColor(im.imageData, {
            method: 'mode',
            step: 2,
            alpha: 'over-white'
        });
        // the text with the grid lines taken out: across a ring or spoke,
        // the band of 2 px each side is painted paper where there is paper
        // 3.5 px each side (glyph strokes crossing a line keep their pixels)
        const W = im.width,
            H = im.height;
        const src = im.imageData.data;
        const copy = new Uint8ClampedArray(src);
        const lp = wpd.colorUtils.luma(...paper);
        const inkAt = (x, y) => {
            const xi = Math.floor(x),
                yi = Math.floor(y);
            if (xi < 0 || yi < 0 || xi >= W || yi >= H) {
                return false;
            }
            const i = 4 * (yi * W + xi);
            return wpd.colorUtils.rgbDist([src[i], src[i + 1], src[i + 2]], paper) > 40 ||
                lp - wpd.colorUtils.luma(src[i], src[i + 1], src[i + 2]) > 25;
        };
        // a line at (x, y) with (nx, ny) across it
        const clear = (x, y, nx, ny) => {
            if (inkAt(x - 3.5 * nx, y - 3.5 * ny) || inkAt(x + 3.5 * nx, y + 3.5 * ny)) {
                return;
            }
            for (let o = -2; o <= 2; o += 0.5) {
                const xi = Math.floor(x + o * nx),
                    yi = Math.floor(y + o * ny);
                if (xi >= 0 && yi >= 0 && xi < W && yi < H) {
                    const i = 4 * (yi * W + xi);
                    copy[i] = paper[0];
                    copy[i + 1] = paper[1];
                    copy[i + 2] = paper[2];
                }
            }
        };
        for (const rg of det.rings) {
            const n = Math.ceil(4 * Math.PI * rg.r);
            for (let k = 0; k < n; k++) {
                const a = 2 * Math.PI * k / n;
                const ux = Math.cos(a),
                    uy = Math.sin(a);
                clear(c.x + rg.r * ux, c.y + rg.r * uy, ux, uy);
            }
        }
        for (const s of det.spokes) {
            const a = s.angle * Math.PI / 180;
            const ux = Math.cos(a),
                uy = -Math.sin(a);
            for (let r = 0; r <= R; r += 0.5) {
                clear(c.x + r * ux, c.y + r * uy, -uy, ux);
            }
        }
        const text = wpd.textDetection.find({
            data: copy,
            width: W,
            height: H
        }, {
            background: paper,
            frame: {
                contains: () => false
            }
        });
        // words: lines split at gaps wider than half their height
        const words = [];
        for (const l of text.lines) {
            const ms = l.members.slice().sort((a, b) => a.bbox.x0 - b.bbox.x0);
            let w = null;
            for (const m of ms) {
                if (w && m.bbox.x0 - w.x1 - 1 <= Math.max(2, 0.5 * l.height)) {
                    w.x1 = Math.max(w.x1, m.bbox.x1);
                    w.y0 = Math.min(w.y0, m.bbox.y0);
                    w.y1 = Math.max(w.y1, m.bbox.y1);
                } else {
                    w = {
                        x0: m.bbox.x0,
                        y0: m.bbox.y0,
                        x1: m.bbox.x1,
                        y1: m.bbox.y1
                    };
                    words.push(w);
                }
            }
        }
        for (const w of words) {
            const wx = (w.x0 + w.x1 + 1) / 2,
                wy = (w.y0 + w.y1 + 1) / 2;
            w.rho = Math.hypot(wx - c.x, wy - c.y);
            w.angle = wpd.polarFinder.angleOf(wx - c.x, wy - c.y);
            w.h = w.y1 - w.y0 + 1;
            w.half = 0.5 * Math.hypot(w.x1 - w.x0 + 1, w.h);
            // (a little wider: a curve crossing a glyph can cut it off)
            const grow = Math.round(Math.max(2, 0.4 * w.h));
            w.box = [Math.max(0, w.x0 - grow), w.y0, Math.min(W, w.x1 + 1 + grow), w.y1 + 1];
        }
        const used = new Set();
        // angle labels: past the outer ring, on the spoke's line
        const spokes = det.spokes.slice().sort((p, q) => p.angle - q.angle).map((s, k) => {
            let best = null,
                bestD = Infinity;
            for (const w of words) {
                if (w.rho < R + 2 || w.rho > R + 4 * w.h + 40) {
                    continue;
                }
                let da = Math.abs(w.angle - s.angle) % 360;
                da = Math.min(da, 360 - da);
                const off = w.rho * Math.sin(Math.min(90, da) * Math.PI / 180);
                if (da < 90 && off < w.half + 6 && off < bestD) {
                    best = w;
                    bestD = off;
                }
            }
            if (best) {
                used.add(best);
            }
            return {
                n: k + 1,
                angle: s.angle,
                score: s.score,
                label: best ? best.box : null
            };
        });
        const rings = det.rings.map((rg, k) => {
            let best = null,
                bestD = Infinity;
            for (const w of words) {
                const d = Math.abs(w.rho - rg.r);
                if (!used.has(w) && w.rho <= R + 0.5 * w.h + 4 && d < Math.max(6, 0.6 * w.h) && d < bestD) {
                    best = w;
                    bestD = d;
                }
            }
            return {
                n: k + 1,
                r: rg.r,
                score: rg.score,
                label: best ? best.box : null
            };
        });
        const out = {
            found: true,
            center: [r2(c.x), r2(c.y)],
            rings: rings,
            spokes: spokes
        };
        if (montage) {
            out.montage = await labelMontage(im, [
                ['r', {
                    anchors: rings
                }],
                ['a', {
                    anchors: spokes
                }]
            ]);
        }
        if (labels) {
            out.spec = polarSpec(det, rings, spokes, labels);
        }
        return out;
    }

    // A polar axes spec fragment from ring and spoke values: p1 on the
    // innermost valued ring, p2 on the outermost, at valued spokes' angles;
    // the other valued rings and spokes are checks. Degrees unless every
    // angle value fits radians with a fraction; the direction from how the
    // angle values go round; a log radius when the ring values fit it far
    // better.
    function polarSpec(det, rings, spokes, labels) {
        const errors = [];
        const rv = labels.r || [],
            av = labels.a || [];
        if (rv.length !== rings.length) {
            errors.push(`r: ${rv.length} values for ${rings.length} rings`);
        }
        if (av.length !== spokes.length) {
            errors.push(`a: ${av.length} values for ${spokes.length} spokes`);
        }
        const rs = rings.map((g, k) => ({
            px: g.r,
            v: rv[k]
        })).filter(p => typeof p.v === 'number');
        const as = spokes.map((s, k) => ({
            phi: s.angle,
            v: av[k]
        })).filter(p => typeof p.v === 'number');
        if (rs.length < 2) {
            errors.push('r: give values for at least two rings');
        }
        if (as.length < 1) {
            errors.push('a: give a value for at least one spoke');
        }
        if (errors.length) {
            return {
                errors: errors
            };
        }
        const degrees = !(as.every(p => Math.abs(p.v) <= 2 * Math.PI + 1e-9) && as.some(p => p.v !== Math.round(p.v)));
        const toDeg = (v) => degrees ? v : v * 180 / Math.PI;
        // the direction: the angle values against the screen angles
        const spread = (s) => {
            const offs = as.map(p => ((toDeg(p.v) - s * p.phi) % 360 + 360) % 360);
            let best = Infinity;
            for (const ref of offs) {
                const dev = offs.map(o => {
                    const d = Math.abs(o - ref) % 360;
                    return Math.min(d, 360 - d);
                });
                best = Math.min(best, Math.max(...dev));
            }
            return best;
        };
        const ccw = spread(1),
            cw = spread(-1);
        const clockwise = as.length >= 2 && cw < ccw;
        const angleError = as.length >= 2 ? Math.min(cw, ccw) : 0;
        // linear or log radius: residual (px) of a straight fit of the
        // ring radii against the values (or their logs)
        const residual = (f) => {
            const xs = rs.map(p => f(p.v)),
                ys = rs.map(p => p.px);
            if (xs.some(x => !isFinite(x))) {
                return Infinity;
            }
            const n = xs.length,
                mx = xs.reduce((a, b) => a + b) / n,
                my = ys.reduce((a, b) => a + b) / n;
            let sxx = 0,
                sxy = 0;
            xs.forEach((x, i) => {
                sxx += (x - mx) ** 2;
                sxy += (x - mx) * (ys[i] - my);
            });
            const b = sxx ? sxy / sxx : 0;
            return Math.sqrt(xs.reduce((s, x, i) => s + (my + b * (x - mx) - ys[i]) ** 2, 0) / n);
        };
        const lin = residual(v => v),
            lg = residual(v => v > 0 ? Math.log10(v) : NaN);
        const rLog = rs.length >= 3 && lg < 0.5 * lin && lin > 1;
        const at = (r, phi) => {
            const p = wpd.polarFinder.pointAt(det, r, phi);
            return [+p.x.toFixed(2), +p.y.toFixed(2)];
        };
        const inner = rs[0],
            outer = rs[rs.length - 1];
        const a1 = as[0];
        // p2 on another valued spoke, about a quarter turn on
        const a2 = as.slice(1).sort((p, q) => Math.abs(Math.abs(p.phi - a1.phi) - 90) - Math.abs(Math.abs(q.phi - a1.phi) - 90))[0] || a1;
        const checks = [];
        for (const p of rs.slice(1, -1)) {
            checks.push({
                px: at(p.px, a1.phi),
                r: p.v,
                theta: a1.v
            });
        }
        for (const p of as) {
            if (p !== a1 && p !== a2) {
                checks.push({
                    px: at(outer.px, p.phi),
                    r: outer.v,
                    theta: p.v
                });
            }
        }
        return {
            axes: {
                type: 'polar',
                degrees: degrees,
                clockwise: clockwise,
                rLog: rLog,
                calibration: {
                    origin: [+det.center.x.toFixed(2), +det.center.y.toFixed(2)],
                    p1: [...at(inner.px, a1.phi), inner.v, a1.v],
                    p2: [...at(outer.px, a2.phi), outer.v, a2.v]
                },
                checks: checks
            },
            residual: {
                r: +(rLog ? lg : lin).toFixed(2),
                theta: +angleError.toFixed(2)
            }
        };
    }

    // The right-hand Y axis (a second Y scale): `axes` on the image
    // mirrored left to right, its y axis mirrored back (x -> W - x in WPD's
    // continuous coordinates). Null unless at least two of its ticks have
    // labels right of the frame.
    async function rightAxis(b64, minLength) {
        const im = await decode(b64);
        const W = im.width;
        const canvas = makeCanvas(W, im.height);
        const ctx = canvas.getContext('2d');
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(im.canvas, 0, 0);
        const m = await axes(await canvasToB64(canvas), {
            montage: false,
            minLength: minLength
        });
        if (!m.y || !m.frame) {
            return null;
        }
        const r2 = (v) => +v.toFixed(2);
        const y = m.y;
        y.line = r2(W - y.line);
        (y.anchors || []).forEach((t) => {
            t.px = [r2(W - t.px[0]), t.px[1]];
            t.label = t.label && [W - t.label[2], t.label[1], W - t.label[0], t.label[3]];
        });
        (y.ticks || []).forEach((t) => (t.px = [r2(W - t.px[0]), t.px[1]]));
        const frameRight = W - m.frame.box[0];
        const labeled = (y.anchors || []).filter((t) => t.label && t.label[0] >= frameRight - 2);
        return labeled.length >= 2 ? y : null;
    }

    function boxOf(b) {
        return [b.x0, b.y0, b.x1, b.y1].map((v) => +v.toFixed(1));
    }

    // The tick labels of axis a (from axis()) read by wpd.labelReader and
    // checked against the ticks: a.read (values, confidences, sure...).
    function readTicks(imageData, a, horizontal) {
        if (!a || !a.anchors || !a.anchors.length || a.between || !a.anchors.some((t) => t.label)) {
            return;
        }
        const r = wpd.labelReader.readAxis(imageData, a.anchors.map((t) => ({
            pos: horizontal ? t.px[0] : t.px[1],
            box: t.label
        })), {
            log: a.log
        });
        a.read = {
            values: r.values,
            texts: r.texts,
            confidences: r.confidences.map((c) => +c.toFixed(2)),
            fixed: r.fixed,
            flagged: r.flagged,
            scale: r.scale,
            consistent: r.consistent,
            sure: r.sure,
            confidence: +r.confidence.toFixed(2),
            residual: r.residual
        };
    }

    // The tick labels side by side, each scaled to about 30 px high and
    // tagged x1, x2, ... and y1, y2, ...: one image to read them all.
    // extra: more cells [{tag, box}] (legend labels, tagged L1..), a row
    // of their own
    async function labelMontage(im, axesList, extra) {
        const cells = [];
        for (const [name, a] of axesList) {
            (a.anchors || []).filter((t) => t.label).forEach((t) => cells.push({
                tag: name + t.n,
                box: t.label
            }));
        }
        cells.push(...(extra || []));
        if (!cells.length) {
            return null;
        }
        const pad = 3,
            tagH = 14,
            maxWidth = 1000;
        cells.forEach((c) => {
            const [x0, y0, x1, y1] = c.box;
            c.sx = Math.max(0, x0 - pad);
            c.sy = Math.max(0, y0 - pad);
            c.sw = Math.min(im.width, x1 + pad) - c.sx;
            c.sh = Math.min(im.height, y1 + pad) - c.sy;
            c.scale = Math.max(1, Math.min(4, 30 / c.sh));
            c.w = Math.max(Math.round(c.sw * c.scale), 28);
            c.h = Math.round(c.sh * c.scale);
        });
        // rows: x labels, then y labels, wrapped at maxWidth
        const rows = [];
        let row = null;
        for (const c of cells) {
            if (!row || row.axis !== c.tag[0] || row.w + c.w + 8 > maxWidth) {
                row = {
                    axis: c.tag[0],
                    w: 4,
                    h: 0,
                    cells: []
                };
                rows.push(row);
            }
            c.x = row.w;
            row.w += c.w + 8;
            row.h = Math.max(row.h, c.h);
            row.cells.push(c);
        }
        const width = Math.max(...rows.map((r) => r.w)) + 4;
        const height = rows.reduce((sum, r) => sum + r.h + tagH + 10, 4);
        const canvas = makeCanvas(width, height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.imageSmoothingEnabled = false;
        let y = 4;
        for (const r of rows) {
            for (const c of r.cells) {
                ctx.fillStyle = '#d00000';
                ctx.font = 'bold 12px sans-serif';
                ctx.fillText(c.tag, c.x, y + 11);
                ctx.drawImage(im.canvas, c.sx, c.sy, c.sw, c.sh, c.x, y + tagH, Math.round(c.sw * c.scale), c.h);
                ctx.strokeStyle = '#c8c8c8';
                ctx.strokeRect(c.x - 0.5, y + tagH - 0.5, Math.round(c.sw * c.scale) + 1, c.h + 1);
            }
            y += r.h + tagH + 10;
        }
        return {
            png: await canvasToB64(canvas),
            width: width,
            height: height
        };
    }

    // An XY axes spec fragment from the major ticks and their values: the
    // first and last valued ticks calibrate, the others are checks. Log when
    // the values grow by a constant factor (or the minor ticks say so).
    function axesSpec(x, y, labels) {
        const one = (a, values, name) => {
            const majors = a.anchors || [];
            if (!values) {
                return {
                    error: `no ${name} values`
                };
            }
            if (values.length !== majors.length) {
                return {
                    error: `${values.length} ${name} values for ${majors.length} ${a.between ? 'labels between ticks' : 'major ticks'} (use _ to skip one)`
                };
            }
            const pts = majors.map((t, k) => ({
                px: t.px,
                value: values[k]
            })).filter((p) => p.value != null);
            if (pts.length < 2) {
                return {
                    error: `${name}: fewer than two values`
                };
            }
            const nums = pts.every((p) => typeof p.value === 'number');
            let log = a.log;
            if (nums) {
                const pos = pts.every((p) => p.value > 0);
                const ratios = pts.slice(1).map((p, k) => p.value / pts[k].value);
                const diffs = pts.slice(1).map((p, k) => p.value - pts[k].value);
                const same = (v) => v.every((r) => Math.abs(r - v[0]) <= 1e-6 * Math.max(1, Math.abs(v[0])));
                if (pts.length >= 3) {
                    log = pos && same(ratios) && !same(diffs) ? true : same(diffs) ? false : log;
                }
            }
            // fit residual: values against pixel positions (px off a
            // straight fit, the worst tick)
            const fit = (list) => {
                const u = list.map((p) => name === 'x' ? p.px[0] : p.px[1]);
                const v = list.map((p) => log ? Math.log10(p.value) : p.value);
                const n = u.length,
                    mu = u.reduce((s, q) => s + q, 0) / n,
                    mv = v.reduce((s, q) => s + q, 0) / n;
                let suv = 0,
                    suu = 0;
                for (let k = 0; k < n; k++) {
                    suv += (u[k] - mu) * (v[k] - mv);
                    suu += (u[k] - mu) * (u[k] - mu);
                }
                const slope = suv / suu;
                return {
                    residual: n > 2 ? Math.max(...u.map((q, k) => Math.abs(q - (mu + (v[k] - mv) / slope)))) : 0,
                    slope: slope
                };
            };
            let residual = null;
            let main = pts,
                breaks = [];
            if (nums) {
                residual = fit(pts).residual;
                // a broken axis: no one scale fits, but the ticks split in
                // two runs of three or more that each fit one, with scales
                // that differ (two ticks would fit any value: a mistyped
                // label at an end is not a break)
                if (residual > 1.5 && pts.length >= 6) {
                    let best = null;
                    for (let k = 3; k <= pts.length - 3; k++) {
                        const a = pts.slice(0, k),
                            b = pts.slice(k);
                        const fa = fit(a),
                            fb = fit(b);
                        const worst = Math.max(fa.residual, fb.residual);
                        const differ = Math.abs(fa.slope - fb.slope) > 0.05 * Math.max(Math.abs(fa.slope), Math.abs(fb.slope)) ||
                            Math.abs(fit([a[a.length - 1], b[0]]).slope - fa.slope) > 0.05 * Math.abs(fa.slope);
                        if (worst <= 1 && differ && (best == null || worst < best.worst)) {
                            best = {
                                a: a,
                                b: b,
                                worst: worst
                            };
                        }
                    }
                    if (best) {
                        // the part with more ticks calibrates, the other is the break
                        const [m, o] = best.a.length >= best.b.length ? [best.a, best.b] : [best.b, best.a];
                        main = m;
                        breaks = [{
                            p1: [o[0].px[0], o[0].px[1], o[0].value],
                            p2: [o[o.length - 1].px[0], o[o.length - 1].px[1], o[o.length - 1].value]
                        }];
                        residual = best.worst;
                    }
                }
                residual = +residual.toFixed(2);
            }
            return {
                pts: main,
                all: pts,
                breaks: breaks,
                log: !!log,
                residual: residual
            };
        };
        const fx = one(x, labels.x, 'x'),
            fy = one(y, labels.y, 'y');
        const errors = [fx.error, fy.error].filter(Boolean);
        if (errors.length) {
            return {
                errors: errors
            };
        }
        const cal = (p) => [p.px[0], p.px[1], p.value];
        // every valued tick but the calibration points is a check (also
        // those of a break's part)
        const used = new Set([fx.pts[0], fx.pts[fx.pts.length - 1], fy.pts[0], fy.pts[fy.pts.length - 1]]);
        const checks = [];
        fx.all.filter((p) => !used.has(p)).forEach((p) => checks.push({
            px: p.px,
            x: p.value
        }));
        fy.all.filter((p) => !used.has(p)).forEach((p) => checks.push({
            px: p.px,
            y: p.value
        }));
        const breaks = {};
        if (fx.breaks.length) {
            breaks.x = fx.breaks;
        }
        if (fy.breaks.length) {
            breaks.y = fy.breaks;
        }
        return {
            residual: {
                x: fx.residual,
                y: fy.residual
            },
            axes: {
                type: 'xy',
                xLog: fx.log,
                yLog: fy.log,
                calibration: {
                    x1: cal(fx.pts[0]),
                    x2: cal(fx.pts[fx.pts.length - 1]),
                    y1: cal(fy.pts[0]),
                    y2: cal(fy.pts[fy.pts.length - 1])
                },
                ...(Object.keys(breaks).length ? {
                    breaks: breaks
                } : {}),
                checks: checks
            }
        };
    }

    // The series of a chart: the plot frame, the legend (entries with their
    // colors and label boxes), and per palette color what it draws inside the
    // plot area (text and legend left out): line, dashed, dotted, markers,
    // line+markers, bars, area, with stroke width, marker size, x coverage,
    // and the legend entry of the same color.
    // the panels of a multi-panel figure (wpd.plotFrame.panels), in reading
    // order: each frame and a crop box with room for its tick labels
    async function panels(b64) {
        const im = await decode(b64);
        const W = im.width,
            H = im.height;
        const r1 = (v) => Math.round(v * 10) / 10;
        // full size: a figure reduced to 1400 px turns thin axes faint
        return wpd.plotFrame.panels(im.imageData, {
            maxSide: 10000
        }).map((p) => {
            const r = p.rect,
                c = wpd.plotFrame.labelRegion(r);
            return {
                kind: p.kind,
                frame: [r1(r.x0), r1(r.y0), r1(r.x1), r1(r.y1)],
                crop: [Math.max(0, Math.floor(c.x0)), Math.max(0, Math.floor(c.y0)),
                    Math.min(W, Math.ceil(c.x1)), Math.min(H, Math.ceil(c.y1))
                ]
            };
        });
    }

    // The figures on a document page (a rendered PDF page): the plots
    // (wpd.plotFrame.panels) with room for their tick labels, grown over the
    // ink beside them (legends, titles, axis titles) but not over body text
    // or captions (text lines wider than a quarter of the page), panels of
    // one figure merged; in reading order. Returns [{box, panels}].
    async function figures(b64) {
        // about the size of a page at prepare's scale 3, where text and thin
        // axes have the sizes the finders know; not down to panels' 1400 px,
        // which turns thin axes faint
        const full = await decode(b64);
        const shrink = Math.ceil(Math.max(full.width, full.height) / 2600);
        const im = shrink > 1 ? {
            imageData: wpd.plotFrame.reduce(full.imageData, shrink)
        } : full;
        const W = im.imageData.width,
            H = im.imageData.height;
        const text = wpd.textDetection.find(im.imageData);
        // the plots are looked for with the text taken out: a page's rows of
        // body text have more ink than the short axes of small panels, and
        // the line finder would spend its candidates on them
        const words = wpd.textDetection.mask({
            lines: text.lines.filter((l) => l.members.length >= 4)
        }, W, H, 1);
        const clean = {
            data: new Uint8ClampedArray(im.imageData.data),
            width: W,
            height: H
        };
        if (shrink > 1) {
            // each block's darkest pixel: averaged, hairline axes turn gray
            const src = full.imageData.data;
            for (let y = 0; y < H; y++) {
                for (let x = 0; x < W; x++) {
                    let dark = 0,
                        least = Infinity;
                    for (let dy = 0; dy < shrink; dy++) {
                        for (let dx = 0; dx < shrink; dx++) {
                            const i = 4 * ((y * shrink + dy) * full.width + x * shrink + dx);
                            const v = wpd.colorUtils.luma(src[i], src[i + 1], src[i + 2]);
                            if (v < least) {
                                least = v;
                                dark = i;
                            }
                        }
                    }
                    clean.data.set(src.subarray(dark, dark + 4), 4 * (y * W + x));
                }
            }
        }
        for (const j of words) {
            clean.data.set([...text.background, 255], 4 * j);
        }
        // (panels of a small multi-panel figure are a twentieth of the page)
        const ps = wpd.plotFrame.panels(clean, {
            minSize: 0.05,
            minLength: 0.05,
            maxSide: 10000
        });
        if (!ps.length) {
            return [];
        }
        const body = text.lines.filter((l) => l.x1 - l.x0 + 1 > 0.25 * W);
        const overlaps = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
        const inBody = (b) => body.some((l) => overlaps(b, l));
        const pieces = text.components.filter((c) => c.area >= 3 && c.w < 0.9 * W && c.h < 0.9 * H && !inBody(c.bbox));
        let regions = ps.map((p) => {
            const r = wpd.plotFrame.labelRegion(p.rect);
            return {
                x0: Math.max(0, r.x0),
                y0: Math.max(0, r.y0),
                x1: Math.min(W - 1, r.x1),
                y1: Math.min(H - 1, r.y1),
                panels: 1
            };
        });
        // trim the label room back where it reaches body text
        for (const r of regions) {
            for (const l of body) {
                if (!overlaps(r, l)) {
                    continue;
                }
                if (l.y0 >= (r.y0 + r.y1) / 2) {
                    r.y1 = Math.min(r.y1, l.y0 - 1);
                } else if (l.y1 <= (r.y0 + r.y1) / 2) {
                    r.y0 = Math.max(r.y0, l.y1 + 1);
                }
            }
        }
        const gap = 0.012 * Math.max(W, H);
        // the caption line right below a region (a body line starting within
        // its width), to tell figures side by side from panels of one
        const captionOf = (r) => body.find((l) => l.y0 > r.y1 && l.y0 - r.y1 < 0.06 * H && l.x0 < r.x1 && l.x1 > r.x0 &&
            !body.some((o) => o !== l && o.y0 > r.y1 && o.y0 < l.y0 && o.x0 < r.x1 && o.x1 > r.x0)) || null;
        // one figure: regions in a row or a column with no body text between
        // them, unless each has a caption of its own
        const between = (a, b) => ({
            x0: Math.min(a.x1, b.x1),
            y0: Math.min(a.y1, b.y1),
            x1: Math.max(a.x0, b.x0),
            y1: Math.max(a.y0, b.y0)
        });
        const together = (a, b) => {
            if (overlaps(a, b)) {
                return true;
            }
            const rows = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
            const cols = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0);
            if (!rows && !cols) {
                return false;
            }
            const g = between(a, b);
            const span = rows ? {
                x0: g.x0,
                x1: g.x1,
                y0: Math.max(a.y0, b.y0),
                y1: Math.min(a.y1, b.y1)
            } : {
                x0: Math.max(a.x0, b.x0),
                x1: Math.min(a.x1, b.x1),
                y0: g.y0,
                y1: g.y1
            };
            if (body.some((l) => overlaps(l, span))) {
                return false;
            }
            const ca = captionOf(a),
                cb = captionOf(b);
            return !(rows && ca && cb && ca !== cb);
        };
        for (let pass = 0; pass < 40; pass++) {
            let grew = false;
            for (const r of regions) {
                const reach = {
                    x0: r.x0 - gap,
                    y0: r.y0 - gap,
                    x1: r.x1 + gap,
                    y1: r.y1 + gap
                };
                for (const c of pieces) {
                    if (overlaps(c.bbox, reach) && !(c.bbox.x0 >= r.x0 && c.bbox.x1 <= r.x1 && c.bbox.y0 >= r.y0 && c.bbox.y1 <= r.y1)) {
                        grew = true;
                        r.x0 = Math.min(r.x0, c.bbox.x0);
                        r.y0 = Math.min(r.y0, c.bbox.y0);
                        r.x1 = Math.max(r.x1, c.bbox.x1);
                        r.y1 = Math.max(r.y1, c.bbox.y1);
                    }
                }
            }
            // panels of one figure
            const merged = [];
            for (const r of regions) {
                const m = merged.find((q) => together(q, r));
                if (m) {
                    m.x0 = Math.min(m.x0, r.x0);
                    m.y0 = Math.min(m.y0, r.y0);
                    m.x1 = Math.max(m.x1, r.x1);
                    m.y1 = Math.max(m.y1, r.y1);
                    m.panels += r.panels;
                } else {
                    merged.push(Object.assign({}, r));
                }
            }
            grew = grew || merged.length < regions.length;
            regions = merged;
            if (!grew) {
                break;
            }
        }
        const pad = Math.round(0.004 * Math.max(W, H));
        regions.sort((a, b) => (a.y1 < b.y0 ? -1 : b.y1 < a.y0 ? 1 : a.x0 - b.x0));
        return regions.map((r) => ({
            box: [Math.max(0, Math.floor(r.x0) - pad) * shrink, Math.max(0, Math.floor(r.y0) - pad) * shrink,
                Math.min(full.width, (Math.ceil(r.x1) + 1 + pad) * shrink), Math.min(full.height, (Math.ceil(r.y1) + 1 + pad) * shrink)
            ],
            panels: r.panels
        }));
    }

    async function series(b64, {
        box = null,
        top = 12
    } = {}) {
        const im = await decode(b64);
        box = clampBox(box, im.width, im.height);
        const W = im.width,
            H = im.height;
        const pal = wpd.colorAnalyzer.getPalette(im.imageData, {
            box: box
        });
        const inBox = (x, y) => x >= box[0] && x < box[2] && y >= box[1] && y < box[3];
        let frame = wpd.plotFrame.detect(im.imageData);
        if (frame && !inBox(frame.box.x0 + 1, frame.box.y0 + 1)) {
            frame = null;
        }
        const text = wpd.textDetection.find(im.imageData, {
            frame: frame,
            box: box
        });
        const legend = wpd.legendDetection.find(im.imageData, {
            text: text,
            frame: frame
        });
        const excluded = wpd.legendDetection.exclusionMask(text, legend, W, H);
        const area = frame ? wpd.plotFrame.areaMask(frame, W, H) : null;
        const plotBox = frame ? frame.box : {
            x0: box[0],
            y0: box[1],
            x1: box[2],
            y1: box[3]
        };
        const rgbDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        const hex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
        const out = [];
        // colors with a real share first: sub-pixel text rendering and JPEG
        // noise make many faint chromatic colors that would crowd out the
        // black and gray series
        const share = (c) => c.percentage + c.aaPercentage;
        const rest = pal.slice(1);
        const ordered = rest.filter((c) => share(c) >= 0.25).concat(rest.filter((c) => share(c) < 0.25));
        for (const c of ordered.slice(0, top)) {
            const rgb = [c.r, c.g, c.b];
            const ad = new wpd.AutoDetectionData();
            ad.fgColor = rgb;
            ad.colorDistance = c.distance;
            ad.generateBinaryData(im.imageData);
            const m = new wpd.Mask(W, H);
            for (const i of ad.binaryData) {
                const x = i % W,
                    y = Math.floor(i / W);
                if ((area ? area.has(i) : inBox(x, y)) && !excluded.has(i)) {
                    m.add(i);
                }
            }
            const cls = wpd.strokeClass.classify(m, W, H, {
                box: plotBox
            });
            let entry = null;
            legend.entries.forEach((e, k) => {
                if (rgbDist(e.color, rgb) <= 40 && (entry == null || rgbDist(e.color, rgb) < entry.d)) {
                    entry = {
                        index: k,
                        d: rgbDist(e.color, rgb),
                        kind: e.kind,
                        label: [e.label.x0, e.label.y0, e.label.x1 + 1, e.label.y1 + 1]
                    };
                }
            });
            if (entry) {
                delete entry.d;
            }
            // lines of several dash patterns (series told apart by their
            // line style): one line each, matched to legend swatches (and to
            // the legend entry with the same label, when there is one)
            let styles = null;
            if (['line', 'dashed', 'dotted', 'mixed'].includes(cls.kind)) {
                const res = wpd.lineStyles.find(m, W, H, {
                    xStep: 4,
                    imageData: im.imageData,
                    color: rgb,
                    distance: c.distance
                });
                wpd.lineStyles.matchLegend(res, im.imageData, rgb, c.distance);
                // lines across the plot, not a scatter of dots followed in
                // short stretches (many made-up dotted lines)
                const plotW = frame ? frame.box.x1 - frame.box.x0 : box[2] - box[0];
                const spans = res.groups.flatMap((g) => g.curves.map((cv) => cv.x1 - cv.x0));
                const lines = spans.length <= 8 && wpd.stats.median(spans) >= 0.25 * plotW;
                if (res.groups.length >= 2 && lines) {
                    const overlaps = (a, e) => a && e && a[0] <= e.x1 && e.x0 <= a[2] && a[1] <= e.y1 && e.y0 <= a[3];
                    styles = [];
                    for (const g of res.groups) {
                        g.curves.forEach((cv) => {
                            const k = g.legend ? legend.entries.findIndex((e) => overlaps(g.legend.label, e.label)) : -1;
                            const q = cv.points[Math.floor(cv.points.length / 2)];
                            styles.push({
                                style: g.style,
                                dash: g.dash,
                                x: [Math.round(cv.x0), Math.round(cv.x1)],
                                near: [+q[0].toFixed(1), +q[1].toFixed(1)],
                                curves: g.curves.length,
                                swatch: g.legend ? g.legend.index : null,
                                label: g.legend ? g.legend.label : null,
                                legend: k >= 0 ? k : null
                            });
                        });
                    }
                }
            }
            // markers of several shapes (series told apart by their
            // markers): the shapes, matched to legend entries
            let shapes = null;
            // (not the dots and dashes of lines told apart by style; not
            // markers of a few pixels, whose shapes can't be told apart: the
            // small dots of a scatter plot split into made-up shapes)
            if (['markers', 'line+markers', 'mixed'].includes(cls.kind) && !styles) {
                const res = wpd.markerShapes.find(m, W, H);
                // (shapes of 8 px or less are not told apart reliably)
                const size = cls.markerSize || wpd.stats.median(res.groups.map((g) => g.size));
                if (res.groups.length >= 2 && size >= 9) {
                    wpd.markerShapes.matchLegend(res, im.imageData, legend.entries, rgb, c.distance);
                    shapes = res.groups.map((g) => ({
                        shape: g.name,
                        count: g.markers.length,
                        size: g.size,
                        legend: g.legend != null ? g.legend : null
                    }));
                }
            }
            out.push({
                hex: hex(rgb),
                rgb: rgb,
                distance: c.distance,
                percent: +c.percentage.toFixed(3),
                gray: c.kind === 'neutral',
                kind: cls.kind,
                plotPixels: cls.pixels,
                pieces: cls.components,
                xCoverage: +(100 * cls.xCoverage).toFixed(0),
                strokeWidth: cls.strokeWidth,
                markerSize: cls.markerSize,
                markerShape: cls.markerShape,
                dashes: cls.dashes,
                legend: entry,
                shapes: shapes,
                styles: styles
            });
        }
        const r1 = (v) => +v.toFixed(1);
        return {
            chart: chartKind(im, frame, box),
            background: pal.length ? [pal[0].r, pal[0].g, pal[0].b] : [255, 255, 255],
            frame: frame ? {
                kind: frame.kind,
                box: [r1(frame.box.x0), r1(frame.box.y0), r1(frame.box.x1), r1(frame.box.y1)],
                angle: +frame.angle.toFixed(2)
            } : null,
            legend: legend.box ? {
                box: [legend.box.x0, legend.box.y0, legend.box.x1 + 1, legend.box.y1 + 1],
                entries: legend.entries.map((e) => ({
                    hex: hex(e.color),
                    kind: e.kind,
                    label: [e.label.x0, e.label.y0, e.label.x1 + 1, e.label.y1 + 1]
                }))
            } : null,
            text: text.lines.length,
            series: out
        };
    }

    // A draft spec for a chart: the XY axes from `axes` (with `labels`, the
    // values of the tick labels), and a dataset per color that draws data
    // in the plot area (`series`): the plot area with text and legend left
    // out, "algorithm": "auto" ("curves" with near "all" when the color
    // draws several long curves; a "marker-finder" dataset per shape when
    // its markers have several shapes; a "curves" dataset per line with its
    // "style" when its lines have several dash patterns), "ignoreGrid" when the color is close to
    // the grid's; bars (most data colors draw bars) get bar axes on the y
    // ticks and the x labels as categories. Names from `names` ({L1: ...}
    // by legend entry, or {"#rrggbb": ...}), else the legend entry's tag.
    // Without labels: what was found and a montage of the tick labels and
    // the legend labels to read them from. labels 'read': the tick labels
    // as read (wpd.labelReader) when both axes are sure, else as without.
    async function draft(b64, {
        labels = null,
        names = null,
        minLength = 0.25,
        panel = null
    } = {}) {
        if (panel != null) {
            // one panel of a multi-panel figure: drafted on its crop, the
            // positions moved back into the whole image
            const ps = await panels(b64);
            if (!(panel >= 1 && panel <= ps.length)) {
                return {
                    errors: [`panel ${panel}: the image has ${ps.length} panel(s) (see the panels command)`]
                };
            }
            const cut = await crop(b64, {
                box: ps[panel - 1].crop
            });
            const inner = await draft(cut.png, {
                labels: labels,
                names: names,
                minLength: minLength
            });
            return shiftDraft(inner, cut.box[0], cut.box[1], panel);
        }
        const im = await decode(b64);
        const W = im.width,
            H = im.height;
        // labels 'read': the values read from the tick labels when sure
        const readLabels = labels === 'read';
        const ax = await axes(b64, {
            labels: readLabels ? null : labels,
            montage: false,
            minLength: minLength
        });
        const se = await series(b64, {});
        const right = ax.x ? await rightAxis(b64, minLength) : null;
        readTicks(im.imageData, right, false);
        const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        const frame = se.frame ? se.frame.box : [0, 0, W, H];
        const plotArea = Math.max(1, (frame[2] - frame[0]) * (frame[3] - frame[1]));
        const grid = wpd.gridRemoval.detect(im.imageData);
        const gridColors = grid.lines.length >= 3 ? grid.colors : [];
        let gridless = null;
        const DATA = ['line', 'dashed', 'dotted', 'markers', 'line+markers', 'bars', 'area', 'mixed'];
        // a scan's specks: a gray in pieces of a few pixels, as many high
        // as low in every stretch of x (a dotted or dashed curve keeps to
        // a band; markers are larger)
        const isSpeckle = (c) => {
            if (!c.gray || !['dotted', 'dashed', 'markers'].includes(c.kind) || c.pieces < 30 || c.plotPixels / c.pieces > 6 ||
                (c.markerSize || c.strokeWidth || 1) > 2) {
                return false;
            }
            const ad = new wpd.AutoDetectionData();
            ad.fgColor = c.rgb;
            ad.colorDistance = c.distance;
            ad.generateBinaryData(im.imageData);
            const bins = new Map();
            for (const i of ad.binaryData) {
                const x = i % W,
                    y = (i - x) / W;
                if (x >= frame[0] && x < frame[2] && y >= frame[1] && y < frame[3]) {
                    const b = Math.floor((x - frame[0]) / 40);
                    (bins.get(b) || bins.set(b, []).get(b)).push(y);
                }
            }
            const spreads = [...bins.values()].filter((ys) => ys.length >= 4).map((ys) => {
                ys.sort((a, b) => a - b);
                return (wpd.stats.quantile(ys, 0.9) - wpd.stats.quantile(ys, 0.1)) / (frame[3] - frame[1]);
            });
            return spreads.length >= 3 && wpd.stats.median(spreads) > 0.4;
        };
        const picked = [];
        for (const c of se.series) {
            if (!DATA.includes(c.kind) || c.plotPixels < Math.max(40, 0.001 * plotArea)) {
                continue;
            }
            if (isSpeckle(c)) {
                continue;
            }
            // black or gray series over a grid of a similar gray (hatching
            // and colored lines found as a grid are left alone)
            const nearGrid = c.gray && c.kind !== 'bars' && gridColors.some((g) => dist(g, c.rgb) <= c.distance + 20);
            let ignoreGrid = false;
            if (nearGrid) {
                // the grid itself, or a series drawn over a grid of its color
                gridless = gridless || wpd.gridRemoval.removedFor(im.imageData);
                const ad = new wpd.AutoDetectionData();
                ad.fgColor = c.rgb;
                ad.colorDistance = c.distance;
                ad.generateBinaryData(gridless);
                let left = 0;
                for (const i of ad.binaryData) {
                    const x = i % W,
                        y = (i - x) / W;
                    if (x >= frame[0] && x < frame[2] && y >= frame[1] && y < frame[3]) {
                        left++;
                    }
                }
                if (left < Math.max(40, 0.25 * c.plotPixels)) {
                    continue;
                }
                ignoreGrid = true;
            }
            picked.push({
                c: c,
                ignoreGrid: ignoreGrid
            });
        }
        // shades of one gray ink (anti-aliasing, thin lines between pixel
        // rows) are one series: the gray drawing the most, and other grays
        // only when they draw lines or markers of their own, far from it
        const grays = picked.filter((p) => p.c.gray).sort((a, b) => b.c.plotPixels - a.c.plotPixels);
        for (const p of grays.slice(1)) {
            const main = grays[0].c;
            const own = ['line', 'dashed', 'dotted', 'markers', 'line+markers'].includes(p.c.kind) && dist(p.c.rgb, main.rgb) > 100 &&
                p.c.plotPixels >= 0.3 * main.plotPixels;
            if (!own) {
                picked.splice(picked.indexOf(p), 1);
            }
        }
        // several long curves of one color: "curves" with near "all"
        for (const p of picked) {
            if (!['line', 'dashed'].includes(p.c.kind)) {
                continue;
            }
            const ad = new wpd.AutoDetectionData();
            ad.fgColor = p.c.rgb;
            ad.colorDistance = p.c.distance;
            const area = new Set();
            for (let y = Math.ceil(frame[1]) + 2; y < Math.floor(frame[3]) - 2; y++) {
                for (let x = Math.ceil(frame[0]) + 2; x < Math.floor(frame[2]) - 2; x++) {
                    area.add(y * W + x);
                }
            }
            ad.setMask(area);
            ad.generateBinaryData(p.ignoreGrid ? gridless : im.imageData);
            const tracks = wpd.curveTracker.track(ad.binaryData, W, H, {
                xStep: 10
            }).filter((t) => t.points.length >= 3 && t.points[t.points.length - 1][0] - t.points[0][0] >= 0.3 * (frame[2] - frame[0]));
            p.curves = tracks.length;
        }
        const bars = picked.length > 0 && picked.filter((p) => p.c.kind === 'bars').length * 2 > picked.length;
        if (readLabels) {
            const sure = (a) => a && a.read && a.read.sure;
            labels = !bars && sure(ax.x) && sure(ax.y) && (!right || sure(right)) ? {
                x: ax.x.read.values,
                y: ax.y.read.values
            } : null;
            if (labels && right) {
                labels.r = right.read.values;
            }
        }
        const legendTags = [];
        if (se.legend) {
            se.legend.entries.forEach((e, k) => legendTags.push({
                tag: 'L' + (k + 1),
                box: e.label
            }));
        }
        picked.forEach((p) => (p.tag = p.c.legend ? 'L' + (p.c.legend.index + 1) : null));
        // labels written beside the curves (no legend entry): a text line in
        // the plot or just right of it, nearest to the series' ink (its own
        // color first), tagged after the legend's
        const unlabeled = picked.filter((p) => !p.tag && p.curves <= 1);
        if (unlabeled.length && se.frame) {
            const [fx0, fy0, fx1, fy1] = se.frame.box;
            const lb = se.legend ? se.legend.box : null;
            const text = wpd.textDetection.find(im.imageData);
            const lines = text.lines.filter((l) => {
                const cx = (l.x0 + l.x1) / 2,
                    cy = (l.y0 + l.y1) / 2;
                const inside = cx > fx0 && cx < fx1 && cy > fy0 && cy < fy1;
                const atEnd = cx >= fx1 && cx < fx1 + 0.2 * (fx1 - fx0) && cy > fy0 && cy < fy1;
                const inLegend = lb && cx >= lb[0] && cx <= lb[2] && cy >= lb[1] && cy <= lb[3];
                // a word: two glyphs or more, or touching letters as wide
                return (inside || atEnd) && !inLegend && (l.members.length >= 2 || l.x1 - l.x0 >= 1.5 * (l.y1 - l.y0));
            });
            const inkOf = (p) => {
                const ad = new wpd.AutoDetectionData();
                ad.fgColor = p.c.rgb;
                ad.colorDistance = p.c.distance;
                ad.generateBinaryData(p.ignoreGrid ? gridless : im.imageData);
                return ad.binaryData;
            };
            const pairs = [];
            for (const p of unlabeled) {
                const ink = inkOf(p);
                for (const l of lines) {
                    const r = 2 * l.height;
                    let near = Infinity;
                    for (let y = Math.max(0, Math.floor(l.y0 - r)); y <= Math.min(H - 1, l.y1 + r); y++) {
                        for (let x = Math.max(0, Math.floor(l.x0 - r)); x <= Math.min(W - 1, l.x1 + r); x++) {
                            if (ink.has(y * W + x)) {
                                const dx = Math.max(0, l.x0 - x, x - l.x1),
                                    dy = Math.max(0, l.y0 - y, y - l.y1);
                                near = Math.min(near, Math.hypot(dx, dy));
                            }
                        }
                    }
                    // the label's own glyphs in the series' color count as on it
                    const own = dist(l.color, p.c.rgb) <= p.c.distance;
                    if (near <= r || own) {
                        pairs.push({
                            p: p,
                            l: l,
                            cost: (own ? 0 : 1000) + (near === Infinity ? 999 : near)
                        });
                    }
                }
            }
            pairs.sort((a, b) => a.cost - b.cost);
            let n = legendTags.length;
            const usedLines = new Set();
            for (const q of pairs) {
                if (q.p.tag || usedLines.has(q.l)) {
                    continue;
                }
                usedLines.add(q.l);
                q.p.tag = 'L' + (++n);
                q.p.inline = true;
                legendTags.push({
                    tag: q.p.tag,
                    box: [q.l.x0, q.l.y0, q.l.x1 + 1, q.l.y1 + 1]
                });
            }
        }
        const out = {
            frame: se.frame,
            // a pie/donut or box plots (series' guess)
            chart: se.chart,
            axesFound: !!ax.x,
            x: ax.x || null,
            y: ax.y || null,
            r: right,
            legend: se.legend,
            bars: bars,
            grid: gridColors.length ? {
                lines: grid.lines.length,
                colors: gridColors.map((g) => g.map(Math.round))
            } : null,
            // the labels to read: legend entries and labels beside curves
            labels: legendTags.map((t) => ({
                tag: t.tag,
                box: t.box
            })),
            series: picked.map((p) => ({
                hex: p.c.hex,
                kind: p.c.kind,
                legend: p.tag,
                inlineLabel: !!p.inline,
                ignoreGrid: p.ignoreGrid,
                curves: p.curves || 1,
                shapes: p.c.shapes ? p.c.shapes.map((sh) => sh.shape + (sh.legend != null ? ' L' + (sh.legend + 1) : '')) : undefined,
                styles: p.c.styles ? p.c.styles.map((st) => st.style + (st.legend != null ? ' L' + (st.legend + 1) : '')) : undefined
            }))
        };
        if (!labels) {
            // tick labels read for sure are left out (bar categories are text)
            const sure = (a) => a && a.read && a.read.sure;
            const tagged = [];
            if (ax.x) {
                if (bars || !sure(ax.x)) {
                    tagged.push(['x', ax.x]);
                }
                if (!sure(ax.y)) {
                    tagged.push(['y', ax.y]);
                }
                if (right && !sure(right)) {
                    tagged.push(['r', right]);
                }
            }
            out.montage = await labelMontage(im, tagged, legendTags);
            return out;
        }
        // the spec
        const spec = {
            axes: [],
            datasets: []
        };
        const nameOf = (p, k) => {
            const tag = p.tag;
            if (names && tag && names[tag] != null) {
                return String(names[tag]);
            }
            if (names && names[p.c.hex] != null) {
                return String(names[p.c.hex]);
            }
            return tag ? `Series ${tag}` : `Series ${k + 1}`;
        };
        let axesName = 'Plot';
        if (!ax.x) {
            out.errors = ['no plot frame with bottom and left lines: calibrate by hand (calibrate.md)'];
            return out;
        }
        const frag = ax.spec;
        if (frag.errors) {
            out.errors = frag.errors;
            if (!bars) {
                return out;
            }
        }
        if (bars) {
            // the value axis: the y ticks; the x labels name the bars
            const ys = (ax.y.anchors || []).map((t, k) => ({
                px: t.px,
                value: labels.y ? labels.y[k] : null
            })).filter((t) => typeof t.value === 'number');
            if (ys.length < 2) {
                out.errors = ['bars: give at least two y values'];
                return out;
            }
            const a = ys[0],
                b = ys[ys.length - 1];
            spec.axes.push({
                name: axesName,
                type: 'bar',
                calibration: {
                    p1: [a.px[0], a.px[1], a.value],
                    p2: [b.px[0], b.px[1], b.value]
                },
                checks: ys.slice(1, -1).map((t) => ({
                    px: t.px,
                    value: t.value
                }))
            });
            delete out.errors;
        } else {
            spec.axes.push(Object.assign({
                name: axesName
            }, frag.axes));
            out.residual = frag.residual;
            if (right && labels.r) {
                // the right axis: the same x, its own y
                const rf = axesSpec(ax.x, right, {
                    x: labels.x,
                    y: labels.r
                });
                if (rf.errors) {
                    out.errors = rf.errors.map((e) => e.replace(/\by\b/g, 'r'));
                    return out;
                }
                spec.axes.push(Object.assign({
                    name: axesName + ' (right)'
                }, rf.axes, {
                    checks: rf.axes.checks.filter((c) => c.y != null)
                }));
                out.residual.r = rf.residual.y;
            }
        }
        const categories = bars && labels.x ? labels.x.filter((v) => v != null).map(String) : null;
        const used = new Set();
        picked.forEach((p, k) => {
            if (p.c.styles) {
                // lines of the color told apart by their dash pattern: one
                // dataset per line, named by its legend entry
                for (const st of p.c.styles) {
                    const tag = st.legend != null ? 'L' + (st.legend + 1) : null;
                    let name = tag && names && names[tag] != null ? String(names[tag]) : tag ? `Series ${tag}` : st.style;
                    while (used.has(name)) {
                        name += ' ' + p.c.hex;
                    }
                    used.add(name);
                    const ex = {
                        algorithm: 'curves',
                        color: p.c.hex,
                        distance: p.c.distance,
                        params: {
                            style: st.style
                        }
                    };
                    if (st.curves > 1) {
                        ex.params.near = st.near;
                    }
                    if (p.ignoreGrid) {
                        ex.ignoreGrid = true;
                    }
                    spec.datasets.push({
                        name: name,
                        axes: axesName,
                        extract: ex
                    });
                }
                return;
            }
            if (p.c.shapes && !(categories && p.c.kind === 'bars')) {
                // series of the color told apart by their markers: one
                // dataset per shape, named by its legend entry
                for (const sh of p.c.shapes) {
                    const tag = sh.legend != null ? 'L' + (sh.legend + 1) : null;
                    let name = tag && names && names[tag] != null ? String(names[tag]) : tag ? `Series ${tag}` :
                        `${nameOf(p, k)} ${sh.shape}`;
                    while (used.has(name)) {
                        name += ' ' + sh.shape;
                    }
                    used.add(name);
                    const ex = {
                        algorithm: 'marker-finder',
                        color: p.c.hex,
                        distance: p.c.distance,
                        params: {
                            shape: sh.shape
                        }
                    };
                    if (p.ignoreGrid) {
                        ex.ignoreGrid = true;
                    }
                    spec.datasets.push({
                        name: name,
                        axes: axesName,
                        extract: ex
                    });
                }
                return;
            }
            let name = nameOf(p, k);
            while (used.has(name)) {
                name += ' ' + p.c.hex;
            }
            used.add(name);
            const ex = {
                algorithm: p.curves > 1 ? 'curves' : 'auto',
                color: p.c.hex,
                distance: p.c.distance
            };
            if (p.ignoreGrid) {
                ex.ignoreGrid = true;
            }
            if (p.curves > 1) {
                ex.params = {
                    near: 'all'
                };
            }
            if (categories && p.c.kind === 'bars') {
                ex.labels = categories;
            }
            spec.datasets.push({
                name: name,
                axes: axesName,
                extract: ex
            });
        });
        out.spec = spec;
        return out;
    }

    // a panel's draft (positions in its crop) moved by dx, dy into the image
    function shiftDraft(d, dx, dy, panel) {
        const r2 = (v) => +v.toFixed(2);
        const pt = (p) => p && [r2(p[0] + dx), r2(p[1] + dy)].concat(p.slice(2));
        const box = (b) => b && [r2(b[0] + dx), r2(b[1] + dy), r2(b[2] + dx), r2(b[3] + dy)];
        if (d.frame) {
            d.frame.box = box(d.frame.box);
        }
        for (const [a, along] of [
                [d.x, dy],
                [d.y, dx]
            ]) {
            if (!a) {
                continue;
            }
            a.line = r2(a.line + along);
            (a.anchors || []).forEach((t) => {
                t.px = pt(t.px);
                t.label = box(t.label);
            });
            (a.ticks || []).forEach((t) => (t.px = pt(t.px)));
        }
        if (d.legend) {
            d.legend.box = box(d.legend.box);
            d.legend.entries.forEach((e) => (e.label = box(e.label)));
        }
        if (d.spec) {
            for (const a of d.spec.axes) {
                for (const k of Object.keys(a.calibration || {})) {
                    a.calibration[k] = pt(a.calibration[k]);
                }
                (a.checks || []).forEach((c) => (c.px = pt(c.px)));
            }
        }
        d.panel = panel;
        d.offset = [dx, dy];
        return d;
    }

    // A cheap guess at a chart that needs its own axes or algorithm: a pie
    // or donut (no frame, a disc of two or more wedges) or box plots (two or
    // more boxes in the frame with a median and both whiskers). null: other.
    function chartKind(im, frame, box) {
        if (frame == null) {
            const e = wpd.pieFinder.findDisc(im.imageData);
            if (e != null && e.a > 0.1 * Math.min(box[2] - box[0], box[3] - box[1])) {
                const n = wpd.pieFinder.wedges(im.imageData, e).wedges.length;
                if (n >= 2) {
                    return {
                        kind: e.inner > 0 ? 'donut' : 'pie',
                        wedges: n,
                        center: [+e.cx.toFixed(1), +e.cy.toFixed(1)]
                    };
                }
            }
            return null;
        }
        for (const dir of ['y', 'x']) {
            const boxes = wpd.boxFinder.findAll(im.imageData, {
                dir: dir,
                area: frame.box
            }).filter((b) => b.median != null && b.whiskers.every((w) => w != null));
            if (boxes.length >= 2) {
                return {
                    kind: 'box plots',
                    boxes: boxes.length,
                    dir: dir
                };
            }
        }
        return null;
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
    // lines) and the tick marks on them (wpd.lineDetection)
    async function lines(b64, opts = {}) {
        const im = await decode(b64);
        return wpd.lineDetection.detect(im.imageData, Object.assign({}, opts, {
            box: clampBox(opts.box || null, im.width, im.height)
        }));
    }

    // ------------------------------------------------------------ the spec

    const ALGORITHMS = {
        'averaging-window': () => new wpd.AveragingWindowAlgo(),
        'x-step': () => new wpd.AveragingWindowWithStepSizeAlgo(),
        'x-step-interp': () => new wpd.XStepWithInterpolationAlgo(),
        'blobs': () => new wpd.BlobDetectorAlgo(),
        // markers with no shape or size given: the template learned from the
        // chart's own markers (overlaps, markers on a line of their color)
        'marker-finder': () => new wpd.MarkerFinderAlgo(),
        'bars': () => new wpd.BarExtractionAlgo(),
        // the upper edge of a filled area (stacked: lower and height too)
        'area': () => new wpd.AreaFillAlgo(),
        // a value per heatmap cell from params.colorBar (two ticks)
        'heatmap': () => new wpd.HeatmapAlgo(),
        'custom-x': () => new wpd.CustomIndependents(),
        // pie axes: every wedge (boundary point, percent, color); no color
        'pie-wedges': () => new wpd.PieWedgesAlgo(),
        // radar axes: where the color's series crosses each spoke
        'radar': () => new wpd.RadarAlgo(),
        // a point per box at its median with its edges and whiskers, the
        // outliers in "<name> Outliers" (as the Box Plot tool's Find All)
        'box-plot': null,
        // the template matcher with a drawn marker shape (or a seed marker)
        'markers': null,
        // a curve followed through params.via points (wpd.guidedTrace)
        'trace': null,
        // one of several curves of the color (wpd.curveTracker), the one
        // through params.near
        'curves': null,
    };

    // labels for the points from index `before` on, keeping the algorithm's
    // ---------------------------------------------------------- PDF vectors

    // A PDF page's vector figure (wpd.pdfVectors): series with exact points,
    // the plot frames (wpd.plotFrame on the page rendered at `scale`, as
    // prepare renders it) and the axes from ticks and their labels. With a
    // box (page px), only what lies in it, in the box's own px (as `crop
    // --box` cuts it). Cached per PDF, page, scale and box.
    const vectorCache = new Map();

    async function vectorPage(b64, {
        page = 1,
        scale = 3,
        box = null
    } = {}) {
        const key = JSON.stringify([b64.length, b64.slice(0, 64), b64.slice(-64), page, scale, box]);
        if (vectorCache.has(key)) {
            return vectorCache.get(key);
        }
        const {
            pdfjsLib,
            pdf
        } = await openPdf(b64);
        if (!(page >= 1 && page <= pdf.numPages)) {
            throw new Error(`page ${page} does not exist (the PDF has ${pdf.numPages})`);
        }
        const pg = await pdf.getPage(page);
        const viewport = pg.getViewport({
            scale
        });
        const W = Math.round(viewport.width),
            H = Math.round(viewport.height);
        const b = box ? clampBox(box, W, H) : [0, 0, W, H];
        // page px -> box px
        const transform = [1, 0, 0, 1, -b[0], -b[1]];
        const t = viewport.transform;
        const vt = [t[0], t[1], t[2], t[3], t[4] + transform[4], t[5] + transform[5]];
        const canvas = makeCanvas(b[2] - b[0], b[3] - b[1]);
        const ctx = canvas.getContext('2d', {
            willReadFrequently: true
        });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await pg.render({
            canvasContext: ctx,
            viewport,
            transform
        }).promise;
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        let frames = wpd.plotFrame.panels(imageData).map((p) => [p.rect.x0, p.rect.y0, p.rect.x1, p.rect.y1]);
        if (frames.length === 0) {
            const f = wpd.plotFrame.detect(imageData);
            if (f) {
                frames = [
                    [f.box.x0, f.box.y0, f.box.x1, f.box.y1]
                ];
            }
        }
        const opList = await pg.getOperatorList();
        const paths = wpd.pdfVectors.paths(opList, pdfjsLib.OPS, vt);
        const texts = wpd.pdfVectors.texts(await pg.getTextContent(), vt);
        const res = wpd.pdfVectors.analyze(paths, texts, {
            frames,
            scale,
            box: [0, 0, canvas.width, canvas.height]
        });
        res.page = page;
        res.pageCount = pdf.numPages;
        res.width = canvas.width;
        res.height = canvas.height;
        res.box = box ? b : null;
        res.paths = paths.length;
        vectorCache.set(key, res);
        return res;
    }

    // `vectors`: the series without their points (bars keep their count)
    async function vectors(b64, opts) {
        const res = await vectorPage(b64, opts);
        return {
            page: res.page,
            pageCount: res.pageCount,
            width: res.width,
            height: res.height,
            box: res.box,
            paths: res.paths,
            texts: res.texts.length,
            rules: res.rules.length,
            axes: res.axes,
            series: res.series.map((s) => ({
                index: s.index,
                kind: s.kind,
                stroke: s.stroke || null,
                fill: s.fill || null,
                shape: s.shape || null,
                size: s.size || null,
                count: s.points.length,
                pieces: s.pieces ? s.pieces.length : null,
                baseline: s.baseline != null ? s.baseline : null,
                horizontal: s.horizontal || false,
                labels: s.labels || null,
                bbox: s.bbox,
                frame: s.frame,
                label: s.label
            }))
        };
    }

    // a spec dataset's "vector": the chosen series' points
    async function vectorPoints(d, pdfs) {
        const v = d.vector;
        const b64 = pdfs[v.pdf];
        if (b64 == null) {
            throw new Error(`dataset "${d.name}": vector.pdf "${v.pdf}" was not read`);
        }
        const res = await vectorPage(b64, {
            page: v.page || 1,
            scale: v.scale || 3,
            box: v.box || null
        });
        let s = null;
        const list = (ss) => ss.map((q) => `${q.index} ${q.kind} ${q.stroke ? q.stroke.color : q.fill}`).join('; ');
        if (v.series != null) {
            s = res.series.find((q) => q.index === v.series);
            if (s == null) {
                throw new Error(`dataset "${d.name}": no vector series ${v.series} (${list(res.series)})`);
            }
        } else if (v.color) {
            const want = hexToRgb(v.color);
            const close = (c) => c && /^#[0-9a-f]{6}$/.test(c) && Math.hypot(...hexToRgb(c).map((u, k) => u - want[k])) <= 12;
            let found = res.series.filter((q) => (close(q.stroke && q.stroke.color) || close(q.fill)) && (!v.kind || q.kind === v.kind));
            if (found.length > 1) {
                found = found.filter((q) => q.frame >= 0);
            }
            if (found.length !== 1) {
                throw new Error(`dataset "${d.name}": ${found.length ? 'several' : 'no'} vector series of color ${v.color}${v.kind ? ' and kind ' + v.kind : ''}; give "series" (${list(res.series)})`);
            }
            s = found[0];
        } else {
            throw new Error(`dataset "${d.name}": vector needs "series" (a number from the vectors command) or "color"`);
        }
        let points = s.points;
        if (s.pieces) {
            let pieces = s.pieces;
            if (v.piece != null) {
                if (!pieces[v.piece - 1]) {
                    throw new Error(`dataset "${d.name}": vector series ${s.index} has ${pieces.length} piece(s), no piece ${v.piece}`);
                }
                pieces = [pieces[v.piece - 1]];
            }
            points = [].concat(...pieces.map((pc) => wpd.pdfVectors.simplify(pc, v.simplify || 0)));
        }
        return {
            series: s,
            points,
            width: res.width,
            height: res.height
        };
    }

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

    function makeAxes(spec, im) {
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
            // broken axes: {"y": [{"p1": [px, py, value], "p2": [px, py, value]}]}
            for (const axis of ['x', 'y']) {
                for (const b of (spec.breaks && spec.breaks[axis]) || []) {
                    const ok = Array.isArray(b.p1) && Array.isArray(b.p2) && axes.addBreak(axis, {
                        p1: {
                            x: b.p1[0],
                            y: b.p1[1]
                        },
                        p2: {
                            x: b.p2[0],
                            y: b.p2[1]
                        },
                        v1: String(b.p1[2]),
                        v2: String(b.p2[2])
                    });
                    if (!ok) {
                        throw new Error(`axes "${name}": a ${axis} break needs p1 and p2 [px, py, value] on another part of the axis than its calibration points (and other breaks)`);
                    }
                }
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
        } else if (type === 'pie') {
            axes = pieAxes(spec, im);
        } else if (type === 'radar') {
            axes = radarAxes(spec, im);
        } else {
            throw new Error(`axes "${name}": unknown type "${type}" (xy, bar, polar, pie, radar or image)`);
        }
        axes.name = name;
        if (Array.isArray(spec.names) && spec.names.length) {
            // wedge or spoke names (as the calibration sidebars' names field)
            axes.setMetadata(Object.assign({}, axes.getMetadata(), {
                categories: spec.names.map(String)
            }));
        }
        return axes;
    }

    // what pie/radar axes detection found, for the report
    const axesFound = new WeakMap();

    // Pie axes as Detect Pie makes them (axesCalibClasses.js): the disc
    // (center, tilt, donut hole) from wpd.pieFinder.findDisc, the start at
    // 12 o'clock (or calibration.start) moved onto a wedge boundary within
    // a degree. calibration.center (or "hint") picks the pie; "detect":
    // false takes calibration.center and .start as given (a round pie).
    function pieAxes(spec, im) {
        const name = spec.name;
        const c = spec.calibration || {};
        const axes = new wpd.PieAxes();
        const clockwise = spec.clockwise !== false;
        const cal = calibration(['Center', 'Start'], ['E', 'N'], []);
        let shape = null,
            found = null;
        if (spec.detect === false) {
            const o = pt(c, 'center', name, 2),
                s = pt(c, 'start', name, 2);
            cal.addPoint(o[0], o[1], 0, 0);
            cal.addPoint(s[0], s[1], 0, 0);
        } else {
            const hint = c.center || spec.hint;
            const e = wpd.pieFinder.findDisc(im.imageData, {
                hint: Array.isArray(hint) ? {
                    x: +hint[0],
                    y: +hint[1]
                } : null
            });
            if (e == null) {
                throw new Error(`axes "${name}": no pie found; give calibration.center (a point inside the pie) or "detect": false with center and start`);
            }
            shape = {
                ratio: e.b / e.a,
                tilt: e.phi,
                inner: e.inner
            };
            let t = Array.isArray(c.start) ? wpd.pieFinder.angleOf(e, +c.start[0], +c.start[1]) : -Math.PI / 2;
            const w = wpd.pieFinder.wedges(im.imageData, e);
            for (const b of w.boundaries) {
                if (w.boundaries.length > 1 && Math.abs(Math.atan2(Math.sin(b - t), Math.cos(b - t))) < Math.PI / 180) {
                    t = b;
                    break;
                }
            }
            const s = wpd.pieFinder.pointAt(e, t, 1);
            cal.addPoint(e.cx, e.cy, 0, 0);
            cal.addPoint(s.x, s.y, 0, 0);
            found = {
                center: [+e.cx.toFixed(2), +e.cy.toFixed(2)],
                radius: +e.a.toFixed(1),
                ratio: +(e.b / e.a).toFixed(3),
                hole: +(e.inner || 0).toFixed(3),
                start: [+s.x.toFixed(1), +s.y.toFixed(1)]
            };
        }
        if (!axes.calibrate(cal, clockwise, shape)) {
            throw new Error(`axes "${name}": pie calibration failed (center and start must differ)`);
        }
        axesFound.set(axes, found);
        return axes;
    }

    // Radar axes from calibration.center and .tip (the outer end of the
    // first spoke; both approximate) refined by Detect Spokes
    // (wpd.radarFinder.spokes: the center where the spokes meet, the tip on
    // the outer ring, the spoke count) unless "detect": false. Options:
    // spokes, clockwise, min/max (values at the center and the tips),
    // ranges ([min, max] or null per spoke).
    function radarAxes(spec, im) {
        const name = spec.name;
        const c = spec.calibration || {};
        const o = pt(c, 'center', name, 2),
            t = pt(c, 'tip', name, 2);
        let center = [+o[0], +o[1]],
            tip = [+t[0], +t[1]],
            count = spec.spokes,
            found = null;
        if (spec.detect !== false) {
            const res = wpd.radarFinder.spokes(im.imageData, center[0], center[1], tip[0], tip[1]);
            if (res == null) {
                throw new Error(`axes "${name}": no spokes found from calibration.center and .tip (put the center where the spokes meet and the tip at the end of one spoke), or give "detect": false and "spokes"`);
            }
            center = [res.center.x, res.center.y];
            tip = [res.center.x + res.radius * Math.cos(res.start), res.center.y + res.radius * Math.sin(res.start)];
            found = {
                spokes: res.count,
                center: center.map((v) => +v.toFixed(2)),
                tip: tip.map((v) => +v.toFixed(2)),
                radius: +res.radius.toFixed(1)
            };
            if (count == null) {
                count = res.count;
            } else if (+count !== res.count) {
                found.spokesGiven = +count;
            }
        }
        if (count == null) {
            throw new Error(`axes "${name}": give "spokes" (the number of spokes) with "detect": false`);
        }
        const axes = new wpd.RadarAxes();
        const cal = calibration(['Center', 'Tip'], ['E', 'N'], [
            [center[0], center[1], 0, 0],
            [tip[0], tip[1], 0, 0]
        ]);
        if (!axes.calibrate(cal, {
                spokes: count,
                clockwise: spec.clockwise !== false,
                min: spec.min != null ? +spec.min : 0,
                max: spec.max != null ? +spec.max : 100,
                ranges: spec.ranges || null
            })) {
            throw new Error(`axes "${name}": radar calibration failed (3 to 360 spokes, min and max different, the tip away from the center)`);
        }
        axesFound.set(axes, found);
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

    // allowed (optional): a Uint8Array per pixel, 1 where the area may be
    function buildMask(width, height, include, exclude, circles, allowed) {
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
                    if (excluded[i] || !sh.has(x, y) || (allowed && !allowed[i])) {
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

    // The plot area of an extraction with no box (or box "plot"): the plot
    // frame holding the axes' calibration points (wpd.plotFrame), inset by
    // the tick marks pointing into it, with text and the legend left out
    // (wpd.legendDetection.exclusionMask) unless keepText: what the mask
    // row's Plot Area and Legend/Text buttons give in WPD. Cached per image.
    // Returns {box, allowed (Uint8Array), textPixels} or null (no frame).
    const autoAreas = new WeakMap();

    function autoArea(im, axesSpec, keepText) {
        const hints = [];
        for (const v of Object.values((axesSpec && axesSpec.calibration) || {})) {
            if (Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number') {
                hints.push([v[0], v[1]]);
            }
        }
        const key = JSON.stringify([hints, !!keepText]);
        let cache = autoAreas.get(im.imageData);
        if (cache == null) {
            autoAreas.set(im.imageData, cache = new Map());
        }
        if (cache.has(key)) {
            return cache.get(key);
        }
        const W = im.width,
            H = im.height;
        // with hints (the calibration points pick the panel), the shorter
        // lines of small panels count too
        const frame = wpd.plotFrame.detect(im.imageData, {
            hints: hints,
            minLength: hints.length ? 0.1 : 0.25
        });
        let out = null;
        if (frame != null) {
            // ticks pointing in: the median length of a side's (label glyphs
            // and data touching the line are fewer, or longer); grid lines
            // meeting the frame are not ticks
            const lines = wpd.lineDetection.detect(im.imageData, {
                minLength: 0.25
            });
            const gridX = lines.vertical.map((l) => l.x),
                gridY = lines.horizontal.map((l) => l.y);
            const inset = (line, side) => {
                const along = side === 'ticksAbove' || side === 'ticksBelow';
                const grid = along ? gridX : gridY;
                const ticks = (line ? line[side] || [] : []).filter((t) => !grid.some((g) => Math.abs(g - t[along ? 0 : 1]) < 2.5));
                if (ticks.length < 2) {
                    return 0;
                }
                return Math.min(15, Math.ceil(wpd.stats.median(ticks.map((t) => t[2])))) + 1;
            };
            const b = frame.box;
            const tilted = Math.abs(frame.angle) > 0.5;
            const box = tilted ? [b.x0, b.y0, b.x1, b.y1] : [b.x0 + inset(frame.left, 'ticksRight'), b.y0 + inset(frame.top, 'ticksBelow'),
                b.x1 - inset(frame.right, 'ticksLeft'), b.y1 - inset(frame.bottom, 'ticksAbove')
            ];
            const area = tilted ? wpd.plotFrame.areaMask(frame, W, H) : null;
            const allowed = new Uint8Array(W * H);
            const [x0, y0, x1, y1] = [Math.max(0, Math.ceil(box[0])), Math.max(0, Math.ceil(box[1])),
                Math.min(W, Math.floor(box[2])), Math.min(H, Math.floor(box[3]))
            ];
            for (let y = y0; y < y1; y++) {
                for (let x = x0; x < x1; x++) {
                    const i = y * W + x;
                    allowed[i] = area == null || area.has(i) ? 1 : 0;
                }
            }
            let textPixels = 0;
            if (!keepText) {
                const text = wpd.textDetection.find(im.imageData, {
                    frame: frame
                });
                const legend = wpd.legendDetection.find(im.imageData, {
                    text: text,
                    frame: frame
                });
                for (const i of wpd.legendDetection.exclusionMask(text, legend, W, H)) {
                    if (allowed[i]) {
                        allowed[i] = 0;
                        textPixels++;
                    }
                }
            }
            out = {
                box: [x0, y0, x1, y1],
                allowed: allowed,
                textPixels: textPixels
            };
        }
        cache.set(key, out);
        return out;
    }

    // "algorithm": "auto": what the color draws in the area
    // (wpd.strokeClass) picks the algorithm and step, as the suggestion
    // under WPD's Algorithm menu does
    const AUTO_KEYS = {
        'averaging-window': 'averagingWindow',
        'marker-finder': 'markerFinder',
        'bars': 'barExtraction',
        'area': 'areaFill'
    };

    function autoAlgorithm(ad, im, axes) {
        const W = im.width,
            H = im.height;
        let x0 = W,
            y0 = H,
            x1 = 0,
            y1 = 0;
        for (const i of ad.mask) {
            const x = i % W,
                y = (i - x) / W;
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x + 1);
            y1 = Math.max(y1, y + 1);
        }
        const cls = wpd.strokeClass.classify(ad.binaryData, W, H, {
            box: {
                x0: x0,
                y0: y0,
                x1: x1,
                y1: y1
            }
        });
        const step = Math.max(3, Math.min(20, Math.round(2.5 * (cls.strokeWidth || 2))));
        let algorithm = 'averaging-window',
            params = {
                xStep: step,
                yStep: step
            };
        if (cls.kind === 'dotted') {
            params = {
                xStep: 10,
                yStep: 10
            };
        } else if (cls.kind === 'area') {
            algorithm = 'area';
            params = {};
        } else if (cls.kind === 'markers' || cls.kind === 'line+markers') {
            algorithm = 'marker-finder';
            params = {};
        } else if (cls.kind === 'bars') {
            algorithm = 'bars';
            params = {};
        }
        const offered = wpd.extractionAlgorithms.forAxes(axes).map((e) => e.key);
        if (!offered.includes(AUTO_KEYS[algorithm])) {
            algorithm = offered.includes('averagingWindow') ? 'averaging-window' : null;
            params = {};
        }
        return {
            algorithm: algorithm,
            params: params,
            kind: cls.kind
        };
    }

    // "curves" with "near": "all": one dataset per curve of the color,
    // named "<name> 1", "<name> 2", ... top to bottom, each with "near" on
    // its curve; "marker-finder" with "shape": "each": one dataset per
    // marker shape of the color (wpd.markerShapes), named "<name> <shape>"
    // in the legend's order, each with its "shape"; "curves" with "style":
    // "each": one dataset per line of the color by dash pattern
    // (wpd.lineStyles), named "<name> <style>" in the legend's order. Returns
    // the datasets to run and notes on the expansions.
    function expandCurves(list, decoded, axesImage, axesSpecByName) {
        const out = [],
            notes = [];
        for (const d of list) {
            const ex = d.extract,
                p = ex && ex.params;
            const im = decoded[axesImage.get(d.axes)];
            const curves = ex && ex.algorithm === 'curves' && p && p.near === 'all';
            const shapes = ex && ex.algorithm === 'marker-finder' && p && p.shape === 'each';
            const styles = ex && ex.algorithm === 'curves' && p && p.style === 'each';
            if (!(curves || shapes || styles) || im == null) {
                out.push(d);
                continue;
            }
            const ad = new wpd.AutoDetectionData();
            ad.ignoreGrid = !!ex.ignoreGrid;
            const read = Object.assign({}, im, {
                imageData: ad.imageFor(im.imageData)
            });
            let include = ex.box && ex.box !== 'plot' ? [ex.box] : ex.include,
                allowed = null;
            if (!include || include.length === 0) {
                const a = autoArea(read, axesSpecByName.get(d.axes), ex.keepText);
                if (a == null) {
                    out.push(d);
                    continue;
                }
                include = [a.box];
                allowed = a.allowed;
            }
            ad.fgColor = hexToRgb(ex.color);
            ad.colorDistance = ex.distance != null ? ex.distance : 60;
            ad.setMask(buildMask(im.width, im.height, include, ex.exclude, ex.circles, allowed));
            ad.generateBinaryData(read.imageData);
            if (shapes) {
                const res = wpd.markerShapes.find(ad.binaryData, im.width, im.height);
                wpd.markerShapes.matchLegend(res, im.imageData, wpd.legendDetection.find(im.imageData).entries,
                    ad.fgColor, ad.colorDistance);
                const groups = res.groups.slice().sort((a, b) => (a.legend != null ? a.legend : 1e9) - (b.legend != null ? b.legend : 1e9));
                if (groups.length === 0) {
                    out.push(d);
                    continue;
                }
                const seen = new Set();
                for (const g of groups) {
                    if (seen.has(g.name)) {
                        continue;
                    }
                    seen.add(g.name);
                    const copy = JSON.parse(JSON.stringify(d));
                    copy.name = `${d.name} ${g.name}`;
                    copy.extract.params.shape = g.name;
                    out.push(copy);
                }
                notes.push(`dataset "${d.name}": ${seen.size} marker shape${seen.size > 1 ? 's' : ''} of the color, as ${groups.filter((g, k) => groups.findIndex((h) => h.name === g.name) === k).map((g) => `"${d.name} ${g.name}" (${g.markers.length}${g.legend != null ? ', legend ' + (g.legend + 1) : ''})`).join(', ')}; to name them, give one dataset per shape with "shape"`);
                continue;
            }
            if (styles) {
                const res = wpd.lineStyles.find(ad.binaryData, im.width, im.height, {
                    xStep: Math.max(1, +(p.step || 10)),
                    imageData: read.imageData,
                    color: ad.fgColor,
                    distance: ad.colorDistance
                });
                wpd.lineStyles.matchLegend(res, im.imageData, ad.fgColor, ad.colorDistance);
                const groups = res.groups.slice().sort((a, b) => (a.legend ? a.legend.index : 1e9) - (b.legend ? b.legend.index : 1e9));
                const made = [];
                for (const g of groups) {
                    g.curves.forEach((c, j) => {
                        const copy = JSON.parse(JSON.stringify(d));
                        copy.name = `${d.name} ${g.style}` + (g.curves.length > 1 ? ` ${j + 1}` : '');
                        copy.extract.params.style = g.style;
                        delete copy.extract.params.near;
                        if (g.curves.length > 1) {
                            const q = c.points[Math.floor(c.points.length / 2)];
                            copy.extract.params.near = [+q[0].toFixed(1), +q[1].toFixed(1)];
                        }
                        out.push(copy);
                        made.push(`"${copy.name}"` + (g.legend ? ` (legend swatch ${g.legend.index + 1})` : ''));
                    });
                }
                if (made.length === 0) {
                    out.push(d);
                    continue;
                }
                notes.push(`dataset "${d.name}": ${made.length} line${made.length > 1 ? 's' : ''} of the color by dash pattern, as ${made.join(', ')}; to name them, give one dataset per line with "style"`);
                continue;
            }
            const tracks = wpd.curveTracker.track(ad.binaryData, im.width, im.height, {
                xStep: Math.max(1, +(p.step || 10))
            }).filter((t) => t.points.length >= 5);
            // a point of each curve near its middle, not at a crossing
            const anchors = tracks.map((t) => {
                const own = t.points.filter((q) => !q[2]);
                const q = (own.length ? own : t.points)[Math.floor((own.length || t.points.length) / 2)];
                return [+q[0].toFixed(1), +q[1].toFixed(1), t.points.reduce((sum, r) => sum + r[1], 0) / t.points.length];
            }).sort((a, b) => a[2] - b[2]);
            if (anchors.length === 0) {
                out.push(d);
                continue;
            }
            anchors.forEach((a, k) => {
                const copy = JSON.parse(JSON.stringify(d));
                copy.name = `${d.name} ${k + 1}`;
                copy.extract.params.near = [a[0], a[1]];
                out.push(copy);
            });
            notes.push(`dataset "${d.name}": ${anchors.length} curve${anchors.length > 1 ? 's' : ''} of the color, as "${d.name} 1".."${d.name} ${anchors.length}" top to bottom; to name them, give one dataset per curve with "near" (${anchors.map((a) => `[${a[0]}, ${a[1]}]`).join(', ')})`);
        }
        return {
            list: out,
            notes: notes
        };
    }

    // ex: the dataset's "extract"; returns its report with `resolved`, the
    // extract as run (the algorithm "auto" chose, the area used)
    function extract(plotData, ds, axes, im, ex, axesSpec) {
        if (ex.algorithm !== 'auto' && ALGORITHMS[ex.algorithm] === undefined) {
            throw new Error(`dataset "${ds.name}": unknown algorithm "${ex.algorithm}" (auto, ${Object.keys(ALGORITHMS).join(', ')})`);
        }
        // pie and radar axes have one algorithm each
        const only = axes instanceof wpd.PieAxes ? 'pie-wedges' : axes instanceof wpd.RadarAxes ? 'radar' : null;
        if (ex.algorithm === 'auto' && only) {
            ex = Object.assign({}, ex, {
                algorithm: only
            });
        }
        if (only !== (ex.algorithm === 'pie-wedges' || ex.algorithm === 'radar' ? ex.algorithm : null)) {
            throw new Error(`dataset "${ds.name}": ${only ? `"${only}" is the algorithm for ${only === 'radar' ? 'radar' : 'pie'} axes` : `"${ex.algorithm}" needs ${ex.algorithm === 'radar' ? 'radar' : 'pie'} axes`}`);
        }
        if (ex.algorithm === 'radar' && ex.color == null) {
            throw new Error(`dataset "${ds.name}": radar needs the series' "color"`);
        }
        if (ex.algorithm === 'box-plot') {
            return extractBoxes(ds, axes, im, ex);
        }
        const ad = plotData.getAutoDetectionDataForDataset(ds);
        // Ignore grid lines: extraction reads the image without them
        // (wpd.gridRemoval), as the option in WPD (saved with the dataset)
        ad.ignoreGrid = !!ex.ignoreGrid;
        if (ad.ignoreGrid) {
            im = Object.assign({}, im, {
                imageData: ad.imageFor(im.imageData)
            });
        }
        let include = ex.box && ex.box !== 'plot' ? [ex.box] : ex.include;
        let allowed = null,
            area = null;
        if ((!include || include.length === 0) && ex.algorithm === 'heatmap') {
            // the cells' region is found by the algorithm (the bar's colors)
            include = [];
        } else if (only && (!include || include.length === 0)) {
            // the whole image: the pie or the radar is found from the axes
            include = ex.exclude && ex.exclude.length ? [
                [0, 0, im.width, im.height]
            ] : [];
        } else if (!include || include.length === 0) {
            area = autoArea(im, axesSpec, ex.keepText);
            if (area == null) {
                throw new Error(`dataset "${ds.name}": no plot frame found; give extract a "box" (or "include" boxes) around the data`);
            }
            include = [area.box];
            allowed = area.allowed;
        }
        ex = Object.assign({}, ex, {
            include: include
        });
        delete ex.box;
        ad.fgColor = ex.color == null && (ex.algorithm === 'heatmap' || ex.algorithm === 'pie-wedges') ? [0, 0, 0] : hexToRgb(ex.color);
        ad.colorDistance = ex.distance != null ? ex.distance : 60;
        ad.setMask(buildMask(im.width, im.height, include, ex.exclude, ex.circles, allowed));
        let autoKind = null;
        if (ex.algorithm === 'auto') {
            ad.imageWidth = im.width;
            ad.imageHeight = im.height;
            ad.generateBinaryData(im.imageData);
            const pick = autoAlgorithm(ad, im, axes);
            if (pick.algorithm == null) {
                throw new Error(`dataset "${ds.name}": no automatic algorithm for these axes; name one`);
            }
            autoKind = pick.kind;
            ex.algorithm = pick.algorithm;
            ex.params = Object.assign(pick.params, ex.params || {});
        }
        const finish = (out) => {
            out.algorithm = ex.algorithm;
            if (autoKind) {
                out.chosenFor = autoKind;
            }
            if (area) {
                out.area = area.box;
                out.textPixelsLeftOut = area.textPixels;
            }
            if (ad.ignoreGrid) {
                out.ignoreGrid = true;
            }
            if (!['bars', 'area', 'heatmap'].includes(ex.algorithm)) {
                // the color of a series the ink check covers (the verdict)
                out.color = ad.fgColor.map(Math.round);
            }
            out.resolved = ex;
            out.image = im;
            return out;
        };
        if (ex.algorithm === 'markers') {
            return finish(extractMarkers(ds, im, ad, ex));
        }
        if (ex.algorithm === 'trace' || ex.algorithm === 'curves') {
            return finish(extractCurve(ds, im, ad, ex));
        }
        if (ex.algorithm === 'marker-finder' && ex.params && Array.isArray(ex.params.near)) {
            // the marker shape with a marker nearest params.near
            ad.imageWidth = im.width;
            ad.imageHeight = im.height;
            ad.generateBinaryData(im.imageData);
            const groups = wpd.markerShapes.find(ad.binaryData, im.width, im.height).groups;
            let best = null;
            for (const g of groups) {
                for (const m of g.markers) {
                    const dd = Math.hypot(m.x - ex.params.near[0], m.y - ex.params.near[1]);
                    if (best == null || dd < best.d) {
                        best = {
                            d: dd,
                            g: g
                        };
                    }
                }
            }
            if (best == null) {
                throw new Error(`dataset "${ds.name}": no marker shapes of the color found for params.near`);
            }
            ex.params = Object.assign({}, ex.params, {
                shape: best.g.name
            });
            delete ex.params.near;
        }
        const make = ALGORITHMS[ex.algorithm];
        const algo = make();
        // the defaults as values (getParamList applies the axes' defaults;
        // the table shows dates and days on a date axis), then the spec's
        // (numbers, or dates and days as strings on a date axis)
        algo.getParamList(axes);
        const params = Object.assign({}, algo.getParams(), ex.params || {});
        algo.setParams(params, axes);
        let barFound = null;
        if (algo instanceof wpd.HeatmapAlgo) {
            barFound = findHeatmapBar(ds, im, algo, params.colorBar);
        }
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
        if (algo instanceof wpd.HeatmapAlgo) {
            const r = algo.lastResult || {};
            if (r.error) {
                throw new Error(`dataset "${ds.name}": ${{
                    'no-bar': 'heatmap needs params.colorBar {v1, v2, log} (p1, p2: [px, py] when the bar is not found)',
                    'bar-not-found': 'no color bar at params.colorBar p1/p2 (put them on the bar or its tick marks, far apart)',
                    'no-cells': 'no cells in the color bar\'s colors inside the box'
                }[r.error]}`);
            }
            params.grid = `${r.rows} x ${r.cols}`;
            if (r.ambiguous) {
                params.ambiguous = r.ambiguous;
            }
        }
        const warnings = [];
        let found = null;
        if (algo instanceof wpd.PieWedgesAlgo) {
            found = `${ds.getCount()} wedges`;
            if (ex.names && typeof ex.names === 'object' && !Array.isArray(ex.names)) {
                warnings.push(...nameWedges(ds, ex.names));
            }
        }
        if (algo instanceof wpd.RadarAlgo && algo.lastResult) {
            const r = algo.lastResult;
            found = `${r.found} of ${r.spokes} spokes`;
            if (r.missing.length) {
                warnings.push(`radar: the color not found on spoke(s) ${r.missing.map((k) => k + 1).join(', ')} (a larger "distance", or add those points by hand)`);
            }
        }
        if (algo.getFoundSize && algo.getFoundSize() > 0) {
            // the marker finder: the marker width it used
            params.foundSize = algo.getFoundSize();
        }
        // one marker shape: the other shapes' markers are not this
        // dataset's to explain (the check leaves them out)
        let otherInk = null;
        if (algo instanceof wpd.MarkerFinderAlgo && algo.getParams().shape !== 'all') {
            otherInk = new wpd.Mask(im.width, im.height);
            for (const g of wpd.markerShapes.find(ad.binaryData, im.width, im.height).groups) {
                if (g.name === algo.getParams().shape) {
                    continue;
                }
                const r = g.size / 2 + 1.5;
                for (const m of g.markers) {
                    for (let y = Math.max(0, Math.floor(m.y - r)); y <= Math.min(im.height - 1, Math.ceil(m.y + r)); y++) {
                        for (let x = Math.max(0, Math.floor(m.x - r)); x <= Math.min(im.width - 1, Math.ceil(m.x + r)); x++) {
                            if (ad.binaryData.has(y * im.width + x)) {
                                otherInk.add(y * im.width + x);
                            }
                        }
                    }
                }
            }
        }
        let expected = null;
        if (ex.algorithm === 'custom-x' && Array.isArray(ex.xvals)) {
            expected = ex.xvals.length;
        }
        if (Array.isArray(ex.labels)) {
            applyLabels(ds, before, ex.labels);
        }
        return finish({
            colorBarFound: barFound,
            matchedPixels: ad.binaryData.size,
            maskPixels: ad.mask.size,
            params: algo.getParams ? Object.assign(algo.getParams(), params.foundSize ? {
                foundSize: params.foundSize
            } : {}) : params,
            expectedPoints: expected,
            foundPoints: ds.getCount(),
            found: found || undefined,
            warnings: warnings,
            otherInk: otherInk
        });
    }

    // A heatmap's color bar with no p1/p2 given: found with its ticks
    // (wpd.heatmapFinder.findColorBar), p1/p2 on the outermost labeled ticks
    // (p1 bottom or left); the values v1/v2 at them still come from the
    // spec. What was found, or null when p1/p2 were given.
    function findHeatmapBar(ds, im, algo, given) {
        given = given || {};
        if (given.p1 != null && given.p2 != null) {
            return null;
        }
        const f = wpd.heatmapFinder.findColorBar(im.imageData);
        const r1 = (v) => Math.round(v * 10) / 10;
        const pt = (p) => [r1(p.x), r1(p.y)];
        if (f == null || f.p1 == null) {
            throw new Error(`dataset "${ds.name}": no color bar with ticks found; give params.colorBar p1/p2 (two labeled ticks)`);
        }
        const out = {
            orientation: f.orientation,
            ends: f.ends.map(pt),
            p1: pt(f.p1),
            p2: pt(f.p2),
            ticks: f.ticks.length,
            labeled: f.ticks.filter(t => t.label).map(t => ({
                at: pt(t),
                label: [t.label.x0, t.label.y0, t.label.x1 + 1, t.label.y1 + 1]
            }))
        };
        if (!Number.isFinite(parseFloat(given.v1)) || !Number.isFinite(parseFloat(given.v2))) {
            const lab = (p) => {
                const l = out.labeled.find(k => k.at[0] === p[0] && k.at[1] === p[1]);
                return l ? ` (label box [${l.label.join(',')}])` : '';
            };
            throw new Error(`dataset "${ds.name}": color bar found (${f.orientation}); give params.colorBar {"v1", "v2"}: ` +
                `the values at p1 [${out.p1.join(',')}]${lab(out.p1)} (${f.orientation === 'vertical' ? 'bottom' : 'left'}) and ` +
                `p2 [${out.p2.join(',')}]${lab(out.p2)}`);
        }
        algo.setColorBar({
            p1: f.p1,
            p2: f.p2,
            v1: given.v1,
            v2: given.v2,
            log: given.log
        });
        return out;
    }

    // Pie wedges named by their color: names {"#rrggbb": "name"} (legend
    // colors); each wedge takes the name of the nearest color within 60
    function nameWedges(ds, names) {
        const list = Object.entries(names).map(([c, n]) => [hexToRgb(c), String(n)]);
        const used = new Set();
        const unmatched = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const meta = ds.getPixel(i).metadata || {};
            if (meta.color == null) {
                continue;
            }
            const rgb = hexToRgb(meta.color);
            let best = null,
                bestD = 60;
            for (const [c, n] of list) {
                const d = wpd.colorUtils.rgbDist(rgb, c);
                if (d < bestD) {
                    bestD = d;
                    best = n;
                }
            }
            if (best == null) {
                unmatched.push(`${meta.label} (${meta.color})`);
                continue;
            }
            used.add(best);
            ds.setMetadataAt(i, Object.assign({}, meta, {
                label: best
            }));
        }
        const out = [];
        if (unmatched.length) {
            out.push(`no name's color near wedge(s) ${unmatched.join(', ')}`);
        }
        const missing = list.map(([, n]) => n).filter((n) => !used.has(n));
        if (missing.length) {
            out.push(`no wedge of the color of ${missing.map((n) => JSON.stringify(n)).join(', ')}`);
        }
        return out;
    }

    // Box plots as the Box Plot tool's Find All (boxPlotTool.js): a point
    // per box at its median (labeled on bar axes) with the box (edges,
    // whiskers) on it; the outliers are returned for "<name> Outliers".
    // ex.dir: 'y' (vertical boxes) or 'x'; ex.box: the area (default: the
    // plot frame's).
    function extractBoxes(ds, axes, im, ex) {
        const dir = ex.dir ? (ex.dir === 'x' ? 'x' : 'y') : wpd.ErrorBarTool.defaultDirection(axes);
        let area = null;
        if (Array.isArray(ex.box)) {
            area = {
                x0: ex.box[0],
                y0: ex.box[1],
                x1: ex.box[2],
                y1: ex.box[3]
            };
        } else {
            const frame = wpd.plotFrame.detect(im.imageData);
            area = frame ? frame.box : null;
        }
        const boxes = wpd.boxFinder.findAll(im.imageData, {
            dir: dir,
            area: area
        });
        const labels = Array.isArray(ex.labels) ? ex.labels : wpd.BarExtractionAlgo.categoriesOf(axes);
        const outliers = [];
        boxes.forEach((box, k) => {
            const mid = box.median || {
                x: (box.edges[0].x + box.edges[1].x) / 2,
                y: (box.edges[0].y + box.edges[1].y) / 2
            };
            let label = null;
            if (axes.dataPointsHaveLabels) {
                if (!ds.getMetadataKeys().includes('label')) {
                    ds.setMetadataKeys(['label'].concat(ds.getMetadataKeys()));
                }
                label = k < labels.length ? String(labels[k]) : (axes.dataPointsLabelPrefix || 'Bar') + k;
            }
            const i = ds.addPixel(mid.x, mid.y, label != null ? {
                label: label
            } : undefined);
            ds.setBox(i, box);
            for (const o of box.outliers) {
                outliers.push({
                    x: o.x,
                    y: o.y,
                    label: label
                });
            }
        });
        const r1 = (v) => +v.toFixed(1);
        const warnings = [];
        const noMedian = boxes.filter((b) => b.median == null).length;
        if (noMedian) {
            warnings.push(`${noMedian} box(es) with no median line found (the point is the box's middle)`);
        }
        const resolved = Object.assign({}, ex, {
            include: area ? [
                [area.x0, area.y0, area.x1, area.y1].map(r1)
            ] : []
        });
        delete resolved.box;
        return {
            algorithm: 'box-plot',
            dir: dir,
            found: `${boxes.length} boxes, ${outliers.length} outliers`,
            area: area ? [area.x0, area.y0, area.x1, area.y1].map(r1) : undefined,
            outliers: outliers,
            warnings: warnings,
            resolved: resolved,
            image: im
        };
    }

    // Error bars at every point (as the Error Bars tool's Find All,
    // errorBarTool.js): dirs 'y', 'x' or 'both'. Returns {y: {found,
    // mirrored}, ...}
    function findErrorBars(ds, imageData, dirs) {
        const paper = wpd.pieFinder.paperColor(imageData);
        const out = {};
        for (const dir of dirs === 'both' ? ['y', 'x'] : [dirs === 'x' ? 'x' : 'y']) {
            let found = 0,
                mirrored = 0;
            for (let i = 0; i < ds.getCount(); i++) {
                const p = ds.getPixel(i);
                const res = wpd.errorBarFinder.find(imageData, p.x, p.y, {
                    dir: dir,
                    paper: paper
                });
                if (res == null) {
                    continue;
                }
                ds.setErrorBar(i, dir, res.ends);
                found++;
                if (res.ends.some((e) => e.mirrored)) {
                    mirrored++;
                }
            }
            out[dir] = {
                found: found,
                of: ds.getCount(),
                mirrored: mirrored
            };
        }
        return out;
    }

    // y of a track at each column (linear between its points; NaN outside)
    function trackColumns(points, W) {
        const ys = new Float32Array(W).fill(NaN);
        for (let k = 1; k < points.length; k++) {
            const [ax, ay] = points[k - 1], [bx, by] = points[k];
            for (let x = Math.ceil(ax - 0.5); x <= Math.floor(bx - 0.5); x++) {
                if (x >= 0 && x < W) {
                    const t = bx === ax ? 0 : (x + 0.5 - ax) / (bx - ax);
                    ys[x] = ay + t * (by - ay);
                }
            }
        }
        return ys;
    }

    // trace: the guided trace through params.via [[px, py], ...] (in order
    // along the curve), points every params.step px on the stroke's middle;
    // curves: the tracker's curve through params.near [px, py], points every
    // params.step px of x, estimated ones (crossings) flagged interpolated
    function extractCurve(ds, im, ad, ex) {
        const p = Object.assign({
            step: 10
        }, ex.params || {});
        const W = im.width,
            H = im.height;
        ad.imageWidth = W;
        ad.imageHeight = H;
        ad.generateBinaryData(im.imageData);
        const warnings = [];
        const out = {
            matchedPixels: ad.binaryData.size,
            maskPixels: ad.mask.size,
            params: p,
            expectedPoints: null,
            warnings: warnings
        };
        const r1 = (v) => Math.round(v * 10) / 10;
        if (ex.algorithm === 'trace') {
            if (!Array.isArray(p.via) || p.via.length < 2) {
                throw new Error(`dataset "${ds.name}": trace needs params.via, two or more [px, py] points along the curve, in order`);
            }
            const cm = wpd.guidedTrace.coverage(im.imageData, ad.fgColor, ad.colorDistance);
            for (let i = 0; i < W * H; i++) {
                if (!ad.mask.has(i)) {
                    cm.cov[i] = 0;
                }
            }
            const clicks = p.via.map(([x, y], k) => {
                const c = wpd.guidedTrace.snap(cm, x, y);
                if (cm.cov[c[1] * W + c[0]] < 0.5) {
                    warnings.push(`via point ${k + 1} [${x}, ${y}] is not on the color's ink (nothing within 6 px)`);
                }
                return c;
            });
            let path = [];
            for (let k = 1; k < clicks.length; k++) {
                const seg = wpd.guidedTrace.shortestPath(cm, clicks[k - 1], clicks[k]) || [clicks[k - 1], clicks[k]];
                path = path.concat(k > 1 ? seg.slice(1) : seg);
            }
            // stretches of the path off the ink: gaps the trace bridged
            const gaps = [];
            let run = null;
            path.forEach(([x, y], k) => {
                const off = cm.cov[y * W + x] < 0.3;
                if (off && run == null) {
                    run = [x, y, x, y, 1];
                } else if (off) {
                    run[2] = x;
                    run[3] = y;
                    run[4]++;
                }
                if ((!off || k === path.length - 1) && run != null) {
                    if (run[4] >= 4) {
                        gaps.push(run);
                    }
                    run = null;
                }
            });
            gaps.sort((a, b) => b[4] - a[4]);
            out.gaps = gaps.slice(0, 10);
            if (gaps.length) {
                const g = gaps[0];
                warnings.push(`the trace crosses ${gaps.length} stretch${gaps.length > 1 ? 'es' : ''} off the ink (longest ${g[4]} px, [${g.slice(0, 4).join(', ')}]): a gap in the curve, or a via point on another curve; check the overlay`);
            }
            const pts = wpd.guidedTrace.resample(wpd.guidedTrace.centerline(cm, path), Math.max(1, +p.step));
            for (const [x, y] of pts) {
                // as placed by hand in WPD: a run there keeps them
                ds.setManual(ds.addPixel(x, y), true);
            }
        } else {
            let tracks, pool, swatches = [];
            if (p.style != null) {
                // lines of the color by dash pattern (wpd.lineStyles): this
                // dataset's are those of params.style
                const style = wpd.lineStyles.styleOf(p.style);
                if (style == null) {
                    throw new Error(`dataset "${ds.name}": params.style "${p.style}" is not one of ${wpd.lineStyles.STYLES.join(', ')} (or "each")`);
                }
                const res = wpd.lineStyles.find(ad.binaryData, W, H, {
                    xStep: Math.max(1, +p.step),
                    imageData: im.imageData,
                    color: ad.fgColor,
                    distance: ad.colorDistance
                });
                // (legend swatches left out, also from the check)
                swatches = wpd.lineStyles.matchLegend(res, im.imageData, ad.fgColor, ad.colorDistance).map((e) => e.swatch);
                tracks = [];
                res.groups.forEach((g) => g.curves.forEach((c) => tracks.push(Object.assign({
                    style: g.style
                }, c))));
                pool = tracks.filter((t) => t.style === style);
                out.styles = res.groups.map((g) => `${g.style} ${g.curves.length}`);
                if (pool.length === 0) {
                    warnings.push(`no ${style} line of the color in the mask (found: ${out.styles.join(', ') || 'none'})`);
                    out.foundPoints = 0;
                    return out;
                }
            } else {
                tracks = wpd.curveTracker.track(ad.binaryData, W, H, {
                    xStep: Math.max(1, +p.step)
                });
                pool = tracks;
            }
            const describe = (t, k) => {
                const a = t.points[0],
                    b = t.points[t.points.length - 1];
                return `curve ${k + 1}: [${r1(a[0])}, ${r1(a[1])}] to [${r1(b[0])}, ${r1(b[1])}]`;
            };
            out.tracks = pool.map(describe);
            if (pool.length === 0) {
                warnings.push('no curve of the color in the mask');
                out.foundPoints = 0;
                return out;
            }
            let chosen = pool[0];
            if (Array.isArray(p.near)) {
                let best = Infinity;
                for (const t of pool) {
                    for (const q of t.points) {
                        const d = Math.hypot(q[0] - p.near[0], q[1] - p.near[1]);
                        if (d < best) {
                            best = d;
                            chosen = t;
                        }
                    }
                }
                if (best > 10) {
                    warnings.push(`params.near [${p.near}] is ${Math.round(best)} px from the nearest curve`);
                }
            } else if (pool.length > 1) {
                throw new Error(`dataset "${ds.name}": the color draws ${pool.length} ${p.style != null ? p.style + ' lines' : 'curves'}; give params.near [px, py], a pixel on the one for this dataset (${out.tracks.join('; ')})`);
            }
            for (const [x, y, interp] of chosen.points) {
                const i = ds.addPixel(x, y);
                if (interp) {
                    ds.setInterpolated(i, true);
                }
            }
            // crossings: stretches followed by prediction; long ones
            // (shallow or touching curves) may have taken the wrong branch
            const crossings = chosen.crossings.map(([a, b]) => [r1(a), r1(b)]);
            out.crossings = crossings;
            const long = crossings.filter(([a, b]) => b - a > 15);
            if (long.length) {
                warnings.push(`curves run together at x ${long.map(([a, b]) => `${Math.round(a)}..${Math.round(b)}`).join(', ')} px (estimated there): check in the overlay that the curve leaves on the right branch, else use "trace" with via points`);
            }
            // the other curves' ink, left out of the check
            const others = tracks.filter(t => t !== chosen).map(t => trackColumns(t.points, W));
            const own = trackColumns(chosen.points, W);
            const otherInk = new wpd.Mask(W, H);
            for (const i of ad.binaryData) {
                const x = i % W,
                    y = (i - x) / W;
                const dOwn = isNaN(own[x]) ? Infinity : Math.abs(y + 0.5 - own[x]);
                if (swatches.some((b) => x >= b[0] - 2 && x <= b[2] + 2 && y >= b[1] - 2 && y <= b[3] + 2)) {
                    otherInk.add(i);
                    continue;
                }
                for (const ys of others) {
                    if (!isNaN(ys[x]) && Math.abs(y + 0.5 - ys[x]) + 1 < dOwn) {
                        otherInk.add(i);
                        break;
                    }
                }
            }
            out.otherInk = otherInk;
        }
        out.foundPoints = ds.getCount();
        return out;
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

    // the exact feature (marker center, line, crossing, bar edge or corner)
    // near an approximate pixel: {kind, px, moved} or null (nothing within
    // radius px)
    function snapPixel(imageData, x, y, radius, color, distance) {
        const s = wpd.featureSnap.snap(imageData, x, y, {
            radius: radius || 8,
            color: color != null ? hexToRgb(color) : null,
            distance: distance
        });
        if (s == null) {
            return null;
        }
        const r = (v) => Math.round(v * 100) / 100;
        return {
            kind: s.kind,
            px: [r(s.x), r(s.y)],
            moved: r(Math.hypot(s.x - x, s.y - y))
        };
    }

    async function snap(b64, {
        points,
        radius = 8,
        color = null,
        distance = null
    } = {}) {
        const im = await decode(b64);
        return points.map(([x, y]) => ({
            at: [x, y],
            snap: snapPixel(im.imageData, x, y, radius, color, distance)
        }));
    }

    // points of the spec; "snap": true (or a radius in px) moves a point
    // onto the feature near it. Returns warnings.
    function addPoints(ds, axes, points, imageData) {
        const warnings = [];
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
            if (p.snap) {
                const s = snapPixel(imageData, px, py, typeof p.snap === 'number' ? p.snap : 8);
                if (s == null) {
                    warnings.push(`point ${JSON.stringify(p.px || p.data)}: nothing to snap to within ${typeof p.snap === 'number' ? p.snap : 8} px (kept as given)`);
                } else {
                    [px, py] = s.px;
                }
            }
            if (p.label != null) {
                if (ds.getMetadataKeys().indexOf('label') < 0) {
                    ds.setMetadataKeys(['label']);
                }
                ds.setManual(ds.addPixel(px, py, {
                    label: String(p.label)
                }), true);
            } else {
                // placed by hand: a run in the app keeps them
                ds.setManual(ds.addPixel(px, py), true);
            }
        }
        return warnings;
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
    function datasetWarnings(ds, axes, spec, table, imageData) {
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
            let out = [];
            for (let i = 0; i < ds.getCount(); i++) {
                const p = ds.getPixel(i);
                if (p.x < x0 - mx || p.x > x1 + mx || p.y < y0 - my || p.y > y1 + my) {
                    out.push(p);
                }
            }
            // ticks that don't reach the ends of the axes: what is inside
            // the plot frame holding them is fine
            const frame = out.length && imageData ? wpd.plotFrame.detect(imageData, {
                hints: [c.x1, c.x2, c.y1, c.y2].map((p) => [+p[0], +p[1]]),
                minLength: 0.1
            }) : null;
            if (frame) {
                const b = frame.box;
                out = out.filter((p) => p.x < b.x0 - 5 || p.x > b.x1 + 5 || p.y < b.y0 - 5 || p.y > b.y1 + 5);
            }
            if (out.length > 0) {
                w.push(`${out.length} point(s) lie well outside the calibrated area`);
            }
        }
        return w;
    }

    const OVERLAY_COLORS = ['#ff00ff', '#00b4ff', '#ff7f00', '#00c000', '#ff0040', '#7f3fff', '#b8a000', '#00a090'];

    // the overlays of the last run, for the issue views
    let overlayCanvases = [];

    // Numbers printed beside the data (bar values, point labels) against the
    // extracted values: per image, the labels in the plot area
    // (wpd.labelReader.dataLabels) go to the nearest point of any dataset;
    // a label agrees when the point's value (y on XY axes, the bar value on
    // bar axes) rounds to it: within half its last digit plus 1.5 px of the
    // axis. Sets entry.dataLabels {checked, agree}; returns warnings.
    function dataLabelChecks(decoded, datasets) {
        const warnings = [];
        decoded.forEach((im, imageIndex) => {
            const onImage = datasets.filter((d) => d.image === imageIndex && d.ds.getCount() > 0 &&
                (d.axes instanceof wpd.XYAxes || d.axes instanceof wpd.BarAxes));
            // per axes, in its own plot area (the frame its calibration
            // points pick: one panel of a figure); none found, no check, as
            // the tick labels outside it would read as data labels
            for (const axes of new Set(onImage.map((d) => d.axes))) {
                const here = onImage.filter((d) => d.axes === axes);
                const hints = [];
                for (let i = 0; i < axes.calibration.getCount(); i++) {
                    const c = axes.calibration.getPoint(i);
                    hints.push([c.px, c.py]);
                }
                const frame = wpd.plotFrame.detect(im.imageData, {
                    hints: hints,
                    minLength: 0.1
                });
                if (!frame) {
                    continue;
                }
                const box = [frame.box.x0, frame.box.y0, frame.box.x1, frame.box.y1];
                const points = [];
                here.forEach((d) => {
                    for (let i = 0; i < d.ds.getCount(); i++) {
                        const p = d.ds.getPixel(i);
                        points.push({
                            x: p.x,
                            y: p.y,
                            d: d,
                            i: i
                        });
                    }
                });
                const labels = wpd.labelReader.dataLabels(im.imageData, points, {
                    box: box
                });
                for (const l of labels) {
                    const p = points[l.point];
                    const axes = p.d.axes;
                    const k = axes instanceof wpd.XYAxes ? 1 : 0;
                    const value = axes.pixelToData(p.x, p.y)[k];
                    const perPx = Math.max(Math.abs(axes.pixelToData(p.x, p.y + 1)[k] - value), Math.abs(axes.pixelToData(p.x + 1, p.y)[k] - value));
                    const tol = 0.5 * Math.pow(10, -(l.decimals || 0)) + 1.5 * perPx;
                    const e = p.d.entry;
                    e.dataLabels = e.dataLabels || {
                        checked: 0,
                        agree: 0
                    };
                    e.dataLabels.checked++;
                    if (Math.abs(value - l.value) <= tol) {
                        e.dataLabels.agree++;
                    } else {
                        warnings.push(`dataset "${p.d.ds.name}": data label "${l.text}" at [${l.box.join(',')}] reads ${l.value}, ` +
                            `point ${p.i + 1} [${p.x.toFixed(1)}, ${p.y.toFixed(1)}] is ${+value.toPrecision(4)} (beyond rounding ±${+tol.toPrecision(2)})`);
                    }
                }
            }
        });
        return warnings;
    }

    // Render-and-compare check of an extracted dataset (wpd.inkCheck): its
    // points drawn back over the ink of its color inside its mask
    // (markerSize: the markers' width when known, e.g. one marker shape's)
    function inkCheckOf(ds, im, ad, ex, exclude, markerSize) {
        if (!ex || ['bars', 'area', 'heatmap', 'pie-wedges', 'radar', 'box-plot'].includes(ex.algorithm) || ds.getCount() === 0) {
            return null;
        }
        const pts = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            pts.push([p.x, p.y]);
        }
        const markers = ['markers', 'blobs', 'template', 'marker-finder'].includes(ex.algorithm);
        const res = wpd.inkCheck.check(im.imageData, [{
            name: ds.name,
            points: pts,
            color: hexToRgb(ex.color),
            distance: ex.distance != null ? ex.distance : 60,
            area: ad.mask,
            kind: markers ? 'markers' : 'line',
            markerSize: markers && ex.params && ex.params.size > 0 ? +ex.params.size : markers && markerSize > 0 ? markerSize : undefined,
            // a traced path: its points in order (loops, vertical parts)
            ordered: ex.algorithm === 'trace'
        }], {
            // curves: the other curves of the color
            exclude: exclude || null
        })[0];
        const sum = wpd.inkCheck.summary(res);
        return {
            ok: sum.ok,
            text: sum.text,
            kind: res.kind,
            explained: +res.explained.toFixed(3),
            unexplained: res.unexplained.slice(0, 5),
            offInk: res.offInk.slice(0, 10).map((i) => pts[i].map((v) => +v.toFixed(1))),
            offInkCount: res.offInk.length,
            jumps: res.jumps.slice(0, 10),
            jumpSegments: res.jumpSegments.slice(0, 10),
            jumpCount: res.jumps.length
        };
    }

    // One image of only the flagged spots of the checks, cropped from the
    // overlays (points drawn on the chart), tagged with the dataset and issue
    async function issueViews(report) {
        const cells = [];
        for (const d of report.datasets) {
            const ck = d.check;
            if (!ck || ck.ok || !overlayCanvases[d.image]) {
                continue;
            }
            const add = (what, box) => cells.push({
                tag: `${d.name}: ${what}`,
                image: d.image,
                box: box
            });
            ck.unexplained.slice(0, 3).forEach((u, k) => add(`unexplained ink ${k + 1}`, u.slice(0, 4)));
            ck.jumpSegments.slice(0, 2).forEach((j, k) => add(`jump ${k + 1}`, [Math.min(j[0], j[2]) - 2, Math.min(j[1], j[3]) - 2,
                Math.max(j[0], j[2]) + 2, Math.max(j[1], j[3]) + 2
            ]));
            ck.offInk.slice(0, 2).forEach((p, k) => add(`off the ink ${k + 1}`, [p[0] - 1, p[1] - 1, p[0] + 1, p[1] + 1]));
        }
        if (!cells.length) {
            return null;
        }
        const size = 160,
            tagH = 16,
            perRow = 4;
        const width = perRow * (size + 8) + 4;
        const rows = Math.ceil(cells.length / perRow);
        const canvas = makeCanvas(width, rows * (size + tagH + 10) + 4);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        cells.forEach((c, k) => {
            const src = overlayCanvases[c.image];
            const [x0, y0, x1, y1] = c.box;
            // the spot with some context around it, square
            const side = Math.min(Math.max(100, 1.4 * (x1 - x0), 1.4 * (y1 - y0)), src.width, src.height);
            const cx = (x0 + x1) / 2,
                cy = (y0 + y1) / 2;
            const sx = Math.max(0, Math.min(src.width - side, cx - side / 2)),
                sy = Math.max(0, Math.min(src.height - side, cy - side / 2));
            const ox = 4 + (k % perRow) * (size + 8),
                oy = 4 + Math.floor(k / perRow) * (size + tagH + 10);
            ctx.fillStyle = '#d00000';
            ctx.font = 'bold 11px sans-serif';
            ctx.fillText(c.tag.length > 28 ? c.tag.slice(0, 27) + '…' : c.tag, ox, oy + 11);
            ctx.imageSmoothingEnabled = side < size;
            ctx.drawImage(src, sx, sy, side, side, ox, oy + tagH, size, size);
            // the flagged box
            const sc = size / side;
            ctx.strokeStyle = '#d00000';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(ox + (x0 - sx) * sc - 3, oy + tagH + (y0 - sy) * sc - 3, (x1 - x0) * sc + 6, (y1 - y0) * sc + 6);
            ctx.strokeStyle = '#c8c8c8';
            ctx.lineWidth = 1;
            ctx.strokeRect(ox - 0.5, oy + tagH - 0.5, size + 1, size + 1);
        });
        return {
            png: await canvasToB64(canvas),
            count: cells.length
        };
    }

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
            // the pie's rim, the radar's spokes
            ctx.strokeStyle = 'rgba(208,0,0,0.6)';
            ctx.lineWidth = s;
            if (axes instanceof wpd.PieAxes) {
                const e = axes.getEllipse();
                ctx.beginPath();
                ctx.ellipse(e.cx, e.cy, e.a, e.b, e.phi, 0, 2 * Math.PI);
                ctx.stroke();
            } else if (axes instanceof wpd.RadarAxes) {
                const c = axes.getCenter(),
                    r = axes.getRadius();
                for (let k = 0; k < axes.getSpokeCount(); k++) {
                    const a = axes.spokeAngle(k);
                    ctx.beginPath();
                    ctx.moveTo(c.x, c.y);
                    ctx.lineTo(c.x + r * Math.cos(a), c.y + r * Math.sin(a));
                    ctx.stroke();
                    ctx.fillStyle = '#d00000';
                    ctx.fillText(String(k + 1), c.x + 1.06 * r * Math.cos(a) - 4 * s, c.y + 1.06 * r * Math.sin(a) + 4 * s);
                }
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
                // error bars, box edges and whiskers
                const seg = (a, b) => {
                    ctx.beginPath();
                    ctx.moveTo(a.x, a.y);
                    ctx.lineTo(b.x, b.y);
                    ctx.stroke();
                };
                for (const ends of Object.values(p.errorBars || {})) {
                    seg(ends[0], ends[1]);
                    for (const e of ends) {
                        ctx.strokeRect(e.x - 2 * s, e.y - 2 * s, 4 * s, 4 * s);
                    }
                }
                if (p.box) {
                    const b = p.box,
                        h = b.half,
                        dx = b.dir === 'x' ? 0 : h,
                        dy = b.dir === 'x' ? h : 0;
                    for (const e of b.edges) {
                        seg({
                            x: e.x - dx,
                            y: e.y - dy
                        }, {
                            x: e.x + dx,
                            y: e.y + dy
                        });
                    }
                    b.whiskers.forEach((w, k) => w && seg(b.edges[k], w));
                }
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
        overlayCanvases[imageIndex] = canvas;
        return canvasToB64(canvas);
    }

    // Build the whole project from a spec (see the skill's reference.md).
    // images: [{name, png}] in spec.images order.
    async function run(spec, images, {
        project = false,
        exports = [],
        hideMasks = false,
        issueViews: wantIssueViews = false,
        pdfs = {}
    } = {}) {
        overlayCanvases = [];
        wpd.appData.reset();
        const plotData = wpd.appData.getPlotData();
        const decoded = [];
        const edits = Array.isArray(spec.imageEdits) ? spec.imageEdits : [];
        for (let i = 0; i < images.length; i++) {
            const im = await decode(images[i].png);
            // the image edits (WPD's Image Editing ops), replayed on the
            // original as WPD does; positions are on the edited image
            decoded.push(Array.isArray(edits[i]) && edits[i].length ? fromImageData(wpd.imagePipeline.renderOps(im.imageData, edits[i])) : im);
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
            const axes = makeAxes(a, decoded[imageIndex]);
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
                worstCheckErrorPercent: checks.length ? worst : null,
                // pie: the disc found; radar: the spokes found
                found: axesFound.get(axes) || undefined
            });
            const found = axesFound.get(axes);
            if (found && found.spokesGiven != null) {
                report.warnings.push(`axes "${a.name}": ${found.spokes} spokes found, "spokes" says ${found.spokesGiven} (the spec's number is used)`);
            }
            if (checks.length === 0 && !['image', 'pie', 'radar'].includes(a.type)) {
                report.warnings.push(`axes "${a.name}": no calibration checks; add "checks" with other labelled ticks`);
            } else if (worst > 1) {
                report.warnings.push(`axes "${a.name}": a calibration check is off by ${worst}% of the axis`);
            }
        }

        const datasets = [];
        const extractsByImage = {};
        // per dataset: the ink of the color drawn by other curves ("curves")
        const otherInkOf = new Map();
        const names = new Set();
        const expanded = expandCurves(spec.datasets || [], decoded, axesImage, axesSpecByName);
        report.notes = expanded.notes;
        for (const d of expanded.list) {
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
            // the extract as run and the image it read
            let resolved = null,
                readImage = null;
            if (d.extract) {
                // one automatic extraction per dataset, as in WPD (each run
                // replaces the dataset's points); several areas go in "include"
                if (Array.isArray(d.extract)) {
                    throw new Error(`dataset "${d.name}": "extract" is one object; put several areas in its "include" list`);
                }
                entry.extraction = extract(plotData, ds, axes, decoded[imageIndex], d.extract, axesSpecByName.get(d.axes));
                resolved = entry.extraction.resolved;
                readImage = entry.extraction.image;
                delete entry.extraction.resolved;
                delete entry.extraction.image;
                (entry.extraction.warnings || []).forEach((w) => report.warnings.push(`dataset "${d.name}": ${w}`));
                delete entry.extraction.warnings;
                otherInkOf.set(ds, entry.extraction.otherInk || null);
                delete entry.extraction.otherInk;
                if (entry.extraction.expectedPoints != null && entry.extraction.foundPoints < entry.extraction.expectedPoints) {
                    report.warnings.push(`dataset "${d.name}": custom-x found ${entry.extraction.foundPoints} of ${entry.extraction.expectedPoints} xvals (no matching pixels at the others, e.g. at the ends of the line); add those as points`);
                }
                (extractsByImage[imageIndex] = extractsByImage[imageIndex] || []).push({
                    include: resolved.include,
                    exclude: resolved.exclude
                });
            }
            if (d.vector) {
                // exact points from the PDF's drawing, as placed by hand
                const v = await vectorPoints(d, pdfs);
                // within: only the points in a box of the image (one panel)
                const w = d.vector.within;
                if (w) {
                    if (!Array.isArray(w) || w.length !== 4) {
                        throw new Error(`dataset "${d.name}": vector "within" is a box [x0, y0, x1, y1] in image px`);
                    }
                    v.points = v.points.filter(([x, y]) => x >= w[0] && x <= w[2] && y >= w[1] && y <= w[3]);
                }
                const before = ds.getCount();
                for (const [x, y] of v.points) {
                    ds.setManual(ds.addPixel(x, y), true);
                }
                // bars: the category names under them
                const labels = d.vector.labels || v.series.labels;
                if (labels) {
                    applyLabels(ds, before, labels);
                }
                const s = v.series;
                entry.vector = {
                    series: s.index,
                    kind: s.kind,
                    color: s.stroke ? s.stroke.color : s.fill,
                    points: v.points.length
                };
                const im = decoded[imageIndex];
                if (im.width !== v.width || im.height !== v.height) {
                    report.warnings.push(`dataset "${d.name}": the image is ${im.width}x${im.height} px but the vector page` +
                        (d.vector.box ? ' box' : '') + ` is ${v.width}x${v.height} px; the points line up only with the page as prepare renders it at this scale (or its crop --box at scale 1)`);
                }
            }
            if (d.points) {
                addPoints(ds, axes, d.points, decoded[imageIndex].imageData)
                    .forEach((w) => report.warnings.push(`dataset "${d.name}": ${w}`));
            }
            if (d.sort) {
                sortDataset(ds, axes, d.sort);
            }
            if (d.errorBars) {
                if (!['y', 'x', 'both'].includes(d.errorBars)) {
                    throw new Error(`dataset "${d.name}": "errorBars" is "y", "x" or "both"`);
                }
                if (!wpd.ErrorBarTool.isSupported(axes)) {
                    throw new Error(`dataset "${d.name}": error bars need xy, bar or image axes`);
                }
                entry.errorBars = findErrorBars(ds, decoded[imageIndex].imageData, d.errorBars);
                for (const [dir, r] of Object.entries(entry.errorBars)) {
                    if (r.found < r.of) {
                        report.warnings.push(`dataset "${d.name}": ${dir} error bars found at ${r.found} of ${r.of} points (none drawn there, or hidden by the marker)`);
                    }
                }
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
            const warnings = datasetWarnings(ds, axes, axesSpecByName.get(d.axes), table, decoded[imageIndex].imageData);
            warnings.forEach((w) => report.warnings.push(`dataset "${d.name}": ${w}`));
            if (d.extract) {
                entry.check = inkCheckOf(ds, readImage, plotData.getAutoDetectionDataForDataset(ds), resolved,
                    otherInkOf.get(ds), entry.extraction.params && entry.extraction.params.shape &&
                    entry.extraction.params.shape !== 'all' ? entry.extraction.params.foundSize : null);
                if (entry.check && !entry.check.ok) {
                    report.warnings.push(`dataset "${d.name}": check: ${entry.check.text}`);
                }
            }
            report.datasets.push(entry);
            datasets.push({
                ds,
                image: imageIndex,
                axes: axes,
                entry: entry
            });
            // box plots: the outliers in their own dataset, as the Box Plot tool
            const outliers = entry.extraction && entry.extraction.outliers;
            if (outliers) {
                delete entry.extraction.outliers;
            }
            if (outliers && outliers.length) {
                const od = new wpd.Dataset();
                od.name = d.name + ' Outliers';
                if (names.has(od.name)) {
                    throw new Error(`two datasets are named "${od.name}"; names must be unique in a project`);
                }
                names.add(od.name);
                od.colorRGB = new wpd.Color(80, 80, 80);
                if (axes.dataPointsHaveLabels) {
                    od.setMetadataKeys(['label']);
                }
                for (const o of outliers) {
                    od.addPixel(o.x, o.y, o.label != null ? {
                        label: o.label
                    } : undefined);
                }
                plotData.addDataset(od);
                plotData.setAxesForDataset(od, axes);
                const t = tableFor(od);
                report.datasets.push({
                    name: od.name,
                    axes: d.axes,
                    image: imageIndex,
                    count: od.getCount(),
                    fields: t.fields,
                    rows: t.rows,
                    pixels: od.getAllPixels().map((p) => [+p.x.toFixed(2), +p.y.toFixed(2)])
                });
                datasets.push({
                    ds: od,
                    image: imageIndex
                });
            }
        }
        dataLabelChecks(decoded, datasets).forEach((w) => report.warnings.push(w));

        const overlays = [];
        for (let i = 0; i < decoded.length; i++) {
            overlays.push(await overlay(decoded[i], i, plotData, axesByImage, datasets, extractsByImage, hideMasks));
        }

        const result = {
            report,
            overlays
        };
        if (wantIssueViews) {
            result.issues = await issueViews(report);
        }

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
            const saved = {};
            edits.forEach((ops, i) => {
                if (Array.isArray(ops) && ops.length && i < images.length) {
                    saved[String(i)] = {
                        '1': {
                            ops: ops,
                            grid: null,
                            adjust: null
                        }
                    };
                }
            });
            if (Object.keys(saved).length) {
                metadata.misc = {
                    imageEdits: saved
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
        vectors,
        crop,
        clean,
        grid,
        colors,
        panels,
        figures,
        series,
        axes,
        draft,
        polar,
        profile,
        pixels,
        snap,
        lines,
        run
    };
})();
