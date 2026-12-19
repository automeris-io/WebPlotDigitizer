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


// Synthetic regression suite for the extraction algorithms: charts drawn on
// a canvas with exact truth, extracted with WPD's own algorithms the way a
// careful user would set them up (exact calibration, the series color, the
// plot area as the mask), and scored:
//   curves:  median / p95 distance of the points to the true curve (px),
//            coverage (share of the curve with a point within 6 px),
//            outliers (share of points more than 3 px off)
//   markers: F1 (match within half a marker diameter), mean position error
//   shapes:  per truth series the marker group assigned to it, scored as
//            markers (F1, error averaged); groups found / missed / extra
//   bars:    found / missed / extra bars, worst relative value error
//   heatmap: cells found / missed / extra, worst value error / value range
//   pie:     wedges found / missed / extra, worst percent error (points)
//   radar:   vertices found / missed / extra, worst value error / range
//   tracker: per truth curve the track assigned to it, scored as a curve
//            against that curve only; tracks found / missed / extra
//   styles:  as tracker, over the lines found by dash pattern, a curve
//            taking only a line of its own pattern
//   boxes:   boxes found / missed / extra, worst quartile/median/whisker
//            error (px)
//   errorbars: found / missed, worst end error (px)
//   grid:    grid ink left and data ink changed by the grid removal (0..1),
//            and the curve extracted from the result
// (x-step and area-fill cases are curves)
// tests/regression_tests.js checks the metrics against
// tests/files/regression_baseline.json; scripts/regression.js prints them.
var wpdRegression = (function() {
    const W = 500,
        H = 350;
    // plot frame and calibration: x 0..10 over px 50..470, y 0..100 over 310..30
    const F = {
        x0: 50,
        x1: 470,
        y0: 30,
        y1: 310
    };
    const px = (x) => F.x0 + x * (F.x1 - F.x0) / 10;
    const py = (y) => F.y1 - y * (F.y1 - F.y0) / 100;

    function sample(f, x0, x1, step) {
        const pts = [];
        for (let x = x0; x <= x1 + 1e-9; x += step || 0.02) {
            pts.push([px(x), py(f(x))]);
        }
        return pts;
    }

    // a seeded random generator (mulberry32, as wpd.vision.random; here so
    // the cases can be built without WPD loaded, as scripts/regression.js
    // does to compare)
    function random(seed) {
        let a = seed >>> 0;
        return function() {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // ------------------------------------------------------------ drawing

    function frame(ctx, opts) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, W, H);
        if (opts && opts.grid) {
            ctx.strokeStyle = '#cccccc';
            ctx.lineWidth = 1;
            for (let k = 1; k < 10; k++) {
                ctx.beginPath();
                ctx.moveTo(px(k), F.y0);
                ctx.lineTo(px(k), F.y1);
                ctx.moveTo(F.x0, py(k * 10));
                ctx.lineTo(F.x1, py(k * 10));
                ctx.stroke();
            }
        }
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        ctx.strokeRect(F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0);
        ctx.fillStyle = '#000000';
        ctx.font = '12px sans-serif';
        for (let k = 0; k <= 10; k += 2) {
            ctx.fillText(String(k), px(k) - 4, F.y1 + 16);
            ctx.fillText(String(k * 10), F.x0 - 28, py(k * 10) + 4);
        }
    }

    function stroke(ctx, pts, color, width, dash) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.setLineDash(dash || []);
        ctx.beginPath();
        pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.stroke();
        ctx.setLineDash([]);
    }

    function marker(ctx, shape, x, y, size, color, hollow) {
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const r = size / 2;
        if (shape === 'square') {
            ctx.rect(x - r, y - r, size, size);
        } else if (shape === 'triangle') {
            ctx.moveTo(x, y - r);
            ctx.lineTo(x + r, y + r * 0.8);
            ctx.lineTo(x - r, y + r * 0.8);
            ctx.closePath();
        } else if (shape === 'triangle-down') {
            ctx.moveTo(x, y + r);
            ctx.lineTo(x + r, y - r);
            ctx.lineTo(x - r, y - r);
            ctx.closePath();
        } else if (shape === 'diamond') {
            ctx.moveTo(x, y - r);
            ctx.lineTo(x + r, y);
            ctx.lineTo(x, y + r);
            ctx.lineTo(x - r, y);
            ctx.closePath();
        } else if (shape === 'plus' || shape === 'cross') {
            // strokes only
            const d = shape === 'plus' ? [
                [-r, 0, r, 0],
                [0, -r, 0, r]
            ] : [
                [-r, -r, r, r],
                [-r, r, r, -r]
            ];
            for (const [ax, ay, bx, by] of d) {
                ctx.moveTo(x + ax, y + ay);
                ctx.lineTo(x + bx, y + by);
            }
            ctx.lineWidth = 2;
            ctx.stroke();
            return;
        } else {
            ctx.arc(x, y, r, 0, 2 * Math.PI);
        }
        if (hollow) {
            ctx.stroke();
        } else {
            ctx.fill();
        }
    }

    // ------------------------------------------------------------ the cases

    const sine = (x) => 50 + 30 * Math.sin(x * 0.9);
    const sigmoid = (x) => 10 + 80 / (1 + Math.exp(-4 * (x - 5)));
    const decay = (x) => 5 + 85 * Math.exp(-x / 2);
    const cross1 = (x) => 20 + 6 * x,
        cross2 = (x) => 80 - 6 * x;
    const MARKS = [];
    for (let k = 0; k < 12; k++) {
        MARKS.push([0.7 + k * 0.78, 20 + ((k * 37) % 60)]);
    }

    function curveCase(name, opts) {
        return Object.assign({
            kind: 'curve',
            name: name,
            color: '#1f77b4',
            distance: 60,
            algorithm: 'averaging-window',
            params: {
                xStep: 5,
                yStep: 5
            }
        }, opts);
    }

    function lines(fs, opts) {
        return (ctx) => {
            frame(ctx, opts);
            for (const [pts, color, width, dash] of fs) {
                stroke(ctx, pts, color, width, dash);
            }
        };
    }

    const sinePts = sample(sine, 0.2, 9.8);
    const sigPts = sample(sigmoid, 0.2, 9.8);
    const gapA = sample(sine, 0.2, 4),
        gapB = sample(sine, 6, 9.8);

    const CASES = [
        curveCase('curve: sine 2 px', {
            draw: lines([
                [sinePts, '#1f77b4', 2]
            ]),
            truth: [sinePts]
        }),
        curveCase('curve: sine 1 px', {
            draw: lines([
                [sinePts, '#1f77b4', 1]
            ]),
            truth: [sinePts],
            distance: 90
        }),
        curveCase('curve: sine 6 px', {
            draw: lines([
                [sinePts, '#1f77b4', 6]
            ]),
            truth: [sinePts]
        }),
        curveCase('curve: steep sigmoid', {
            draw: lines([
                [sigPts, '#d62728', 2]
            ]),
            truth: [sigPts],
            color: '#d62728'
        }),
        curveCase('curve: decay', {
            draw: lines([
                [sample(decay, 0.2, 9.8), '#2ca02c', 2]
            ]),
            truth: [sample(decay, 0.2, 9.8)],
            color: '#2ca02c'
        }),
        curveCase('curve: gap', {
            draw: lines([
                [gapA, '#1f77b4', 2],
                [gapB, '#1f77b4', 2]
            ]),
            truth: [gapA, gapB]
        }),
        curveCase('curve: dashed', {
            draw: lines([
                [sinePts, '#1f77b4', 2, [8, 5]]
            ]),
            truth: [sinePts],
            gapsAllowed: 14
        }),
        curveCase('curve: crossing, red', {
            draw: lines([
                [sample(cross1, 0.2, 9.8), '#d62728', 2],
                [sample(cross2, 0.2, 9.8), '#1f77b4', 2]
            ]),
            truth: [sample(cross1, 0.2, 9.8)],
            color: '#d62728'
        }),
        curveCase('curve: crossing, blue on top', {
            draw: lines([
                [sample(cross1, 0.2, 9.8), '#d62728', 2],
                [sample(cross2, 0.2, 9.8), '#1f77b4', 2]
            ]),
            truth: [sample(cross2, 0.2, 9.8)]
        }),
        curveCase('curve: over gridlines', {
            draw: lines([
                [sinePts, '#555555', 2]
            ], {
                grid: true
            }),
            truth: [sinePts],
            color: '#555555',
            distance: 40
        }),
        curveCase('curve: same-color markers on it', {
            draw: (ctx) => {
                lines([
                    [sinePts, '#1f77b4', 2]
                ])(ctx);
                for (let x = 1; x < 10; x += 1.5) {
                    marker(ctx, 'circle', px(x), py(sine(x)), 9, '#1f77b4');
                }
            },
            truth: [sinePts]
        }),
        curveCase('curve: speckle noise', {
            draw: (ctx) => {
                lines([
                    [sinePts, '#1f77b4', 2]
                ])(ctx);
                const rnd = wpd.vision.random(5);
                ctx.fillStyle = '#1f77b4';
                for (let k = 0; k < 60; k++) {
                    ctx.fillRect(F.x0 + 5 + rnd() * (F.x1 - F.x0 - 10), F.y0 + 5 + rnd() * (F.y1 - F.y0 - 10), 2, 2);
                }
            },
            truth: [sinePts]
        }),
        curveCase('curve: same-color legend text', {
            draw: (ctx) => {
                lines([
                    [sinePts, '#1f77b4', 2]
                ])(ctx);
                ctx.fillStyle = '#1f77b4';
                ctx.font = 'bold 16px sans-serif';
                ctx.fillText('Series A', px(7), py(95));
            },
            truth: [sinePts]
        }),
        curveCase('x-step interp: sine', {
            draw: lines([
                [sinePts, '#1f77b4', 2]
            ]),
            truth: [sinePts],
            algorithm: 'x-step-interp',
            params: {
                xmin: 0.2,
                xmax: 9.8,
                delx: 0.1
            }
        }),
        curveCase('x-step interp: sigmoid', {
            draw: lines([
                [sigPts, '#d62728', 2]
            ]),
            truth: [sigPts],
            color: '#d62728',
            algorithm: 'x-step-interp',
            params: {
                xmin: 0.2,
                xmax: 9.8,
                delx: 0.1
            }
        }),
        curveCase('x-step interp: gap', {
            draw: lines([
                [gapA, '#1f77b4', 2],
                [gapB, '#1f77b4', 2]
            ]),
            truth: [gapA, gapB],
            algorithm: 'x-step-interp',
            params: {
                xmin: 0.2,
                xmax: 9.8,
                delx: 0.1
            }
        }),
        curveCase('custom-x: line at x = 1..9', {
            draw: lines([
                [sinePts, '#1f77b4', 2]
            ]),
            truth: [sinePts],
            algorithm: 'custom-x',
            xvals: [1, 2, 3, 4, 5, 6, 7, 8, 9],
            params: {
                ymin: 0,
                ymax: 100,
                curveWidth: 5
            },
            sparse: true
        }),
        curveCase('custom-x: line ends at x = 0.2, 9.8', {
            draw: lines([
                [sinePts, '#1f77b4', 3]
            ]),
            truth: [sinePts],
            algorithm: 'custom-x',
            xvals: [0.2, 9.8],
            params: {
                ymin: 0,
                ymax: 100,
                curveWidth: 5
            },
            sparse: true,
            expectPoints: 2
        })
    ];

    function markerCase(name, shape, size, opts) {
        const pts = MARKS.map(([x, y]) => [px(x), py(y)]);
        return Object.assign({
            kind: 'markers',
            name: name,
            color: '#9467bd',
            distance: 60,
            algorithm: 'blobs',
            params: {
                minDia: 0,
                maxDia: 30
            },
            size: size,
            truth: pts,
            draw: (ctx) => {
                frame(ctx);
                if (opts && opts.line) {
                    stroke(ctx, pts, opts.line, 1.5);
                }
                pts.forEach(([x, y]) => marker(ctx, shape, x, y, size, '#9467bd', opts && opts.hollow));
            }
        }, opts || {});
    }

    CASES.push(
        markerCase('markers: circles 9 px', 'circle', 9),
        markerCase('markers: squares 8 px', 'square', 8),
        markerCase('markers: triangles 10 px', 'triangle', 10),
        markerCase('markers: small dots 4 px', 'circle', 4),
        markerCase('markers: hollow circles', 'circle', 10, {
            hollow: true
        }),
        markerCase('markers: on a gray line', 'circle', 9, {
            line: '#888888'
        }),
        markerCase('markers: on a same-color line', 'circle', 9, {
            line: '#9467bd'
        }),
        markerCase('template: circles 9 px', 'circle', 9, {
            algorithm: 'template',
            params: {
                matchThreshold: 0.5
            }
        }),
        markerCase('template: triangles on a gray line', 'triangle', 11, {
            algorithm: 'template',
            line: '#888888',
            params: {
                matchThreshold: 0.5
            }
        }),
        // the digitize tool's `markers`: the matcher with a drawn shape
        markerCase('shape: circles 9 px', 'circle', 9, {
            algorithm: 'markers',
            params: {
                shape: 'circle',
                size: 9
            }
        }),
        markerCase('shape: squares 8 px', 'square', 8, {
            algorithm: 'markers',
            params: {
                shape: 'square',
                size: 8
            }
        }),
        markerCase('shape: triangles 10 px', 'triangle', 10, {
            algorithm: 'markers',
            params: {
                shape: 'triangle',
                size: 10
            }
        }),
        markerCase('shape: hollow circles', 'circle', 10, {
            algorithm: 'markers',
            hollow: true,
            params: {
                shape: 'circle',
                size: 11.5,
                hollow: true,
                stroke: 1.5
            }
        }),
        markerCase('shape: circles on a same-color line', 'circle', 9, {
            algorithm: 'markers',
            line: '#9467bd',
            params: {
                shape: 'circle',
                size: 9
            }
        })
    );

    // the marker finder: no shape or size given
    const finder = {
        algorithm: 'finder',
        params: {}
    };
    CASES.push(
        markerCase('finder: circles 9 px', 'circle', 9, finder),
        markerCase('finder: squares 8 px', 'square', 8, finder),
        markerCase('finder: triangles 10 px', 'triangle', 10, finder),
        markerCase('finder: small dots 4 px', 'circle', 4, finder),
        markerCase('finder: hollow circles', 'circle', 10, Object.assign({
            hollow: true
        }, finder)),
        markerCase('finder: on a gray line', 'circle', 9, Object.assign({
            line: '#888888'
        }, finder)),
        markerCase('finder: on a same-color line', 'circle', 9, Object.assign({
            line: '#9467bd'
        }, finder)),
        // pairs of markers overlapping (centers 6 px apart, 9 px markers)
        (() => {
            const c = markerCase('finder: overlapping circles', 'circle', 9, finder);
            const pts = [];
            MARKS.forEach(([x, y], k) => {
                pts.push([px(x), py(y)]);
                if (k % 2 === 0) {
                    pts.push([px(x) + 5, py(y) + 3]);
                }
            });
            c.truth = pts;
            c.draw = (ctx) => {
                frame(ctx);
                pts.forEach(([x, y]) => marker(ctx, 'circle', x, y, 9, '#9467bd'));
            };
            return c;
        })()
    );

    // several series of one color told apart by their marker shapes
    // (wpd.markerShapes): series [{shape, hollow, size, f (data y of x),
    // line (joined by a line of the color)}], 9 markers each
    function shapesCase(name, series, opts) {
        const o = opts || {};
        const truth = series.map((s, k) => {
            const pts = [];
            for (let j = 0; j < 9; j++) {
                const x = 0.7 + j * 1.05 + (o.spread != null ? o.spread : 0.22) * k;
                pts.push([px(x), py(s.f(x))]);
            }
            return pts;
        });
        return {
            kind: 'shapes',
            name: name,
            color: '#000000',
            distance: 120,
            size: Math.max(...series.map(s => s.size)),
            series: series,
            truth: truth,
            draw: (ctx) => {
                frame(ctx);
                series.forEach((s, k) => {
                    if (s.line) {
                        stroke(ctx, truth[k], '#000000', 1.5);
                    }
                });
                series.forEach((s, k) => {
                    if (s.line && s.hollow) {
                        // hollow markers on a line: filled with paper
                        truth[k].forEach(([x, y]) => marker(ctx, s.shape, x, y, s.size, '#ffffff'));
                    }
                    truth[k].forEach(([x, y]) => marker(ctx, s.shape, x, y, s.size, '#000000', s.hollow));
                });
            }
        };
    }
    const rise = (x) => 15 + 6.5 * x,
        fall = (x) => 85 - 6 * x,
        wave = (x) => 50 + 25 * Math.sin(0.8 * x),
        bowl = (x) => 20 + 0.6 * (x - 5) ** 2;
    CASES.push(
        shapesCase('shapes: four series, no lines', [{
                shape: 'circle',
                size: 9,
                f: rise
            },
            {
                shape: 'circle',
                size: 10,
                hollow: true,
                f: fall
            },
            {
                shape: 'square',
                size: 8,
                f: wave
            },
            {
                shape: 'triangle',
                size: 10,
                f: bowl
            }
        ]),
        shapesCase('shapes: three series on lines', [{
                shape: 'circle',
                size: 9,
                f: rise,
                line: true
            },
            {
                shape: 'square',
                size: 8,
                f: fall,
                line: true
            },
            {
                shape: 'triangle-down',
                size: 10,
                f: wave,
                line: true
            }
        ]),
        shapesCase('shapes: diamond, plus, cross', [{
                shape: 'diamond',
                size: 11,
                f: rise
            },
            {
                shape: 'plus',
                size: 10,
                f: fall
            },
            {
                shape: 'cross',
                size: 9,
                f: wave
            }
        ]),
        shapesCase('shapes: hollow markers on lines', [{
                shape: 'circle',
                size: 10,
                hollow: true,
                f: rise,
                line: true
            },
            {
                shape: 'square',
                size: 9,
                hollow: true,
                f: wave,
                line: true
            }
        ]),
        // markers of the two series overlap
        shapesCase('shapes: overlapping series', [{
                shape: 'circle',
                size: 9,
                f: wave
            },
            {
                shape: 'square',
                size: 9,
                hollow: true,
                f: (x) => wave(x) + 2.5
            }
        ], {
            spread: 0.08
        }),
        shapesCase('shapes: one series on a line', [{
            shape: 'circle',
            size: 8,
            f: wave,
            line: true
        }])
    );

    // bars: [x, value] with width w (data units on y)
    function barCase(name, bars, width, opts) {
        const o = Object.assign({
            kind: 'bars',
            name: name,
            color: '#4c72b0',
            distance: 60,
            algorithm: 'bars',
            params: {},
            base: 0,
            truth: bars.map(([x, v]) => [px(x), v])
        }, opts || {});
        // style: 'outline' (o.color strokes), 'hatched' (outline plus
        // diagonal hatching, both o.color) or 'edge' (o.color fill with a
        // dark edge); strokes are centered on the bar's sides
        o.draw = (ctx) => {
            frame(ctx);
            const b0 = py(o.base);
            ctx.fillStyle = o.color;
            for (const [x, v] of bars) {
                const top = py(o.base + v);
                const x0 = px(x) - width / 2,
                    y0 = Math.min(top, b0),
                    h = Math.abs(top - b0);
                if (o.style) {
                    if (o.style === 'edge') {
                        ctx.fillRect(x0, y0, width, h);
                    }
                    ctx.strokeStyle = o.style === 'edge' ? '#222222' : o.color;
                    ctx.lineWidth = o.lineWidth || 2;
                    ctx.strokeRect(x0, y0, width, h);
                    if (o.style === 'hatched') {
                        ctx.save();
                        ctx.beginPath();
                        ctx.rect(x0, y0, width, h);
                        ctx.clip();
                        ctx.lineWidth = 1;
                        ctx.beginPath();
                        for (let d = -h; d < width; d += 8) {
                            ctx.moveTo(x0 + d, y0 + h);
                            ctx.lineTo(x0 + d + h, y0);
                        }
                        ctx.stroke();
                        ctx.restore();
                    }
                    continue;
                }
                ctx.fillRect(x0, y0, width, h);
                if (o.errorBars) {
                    ctx.strokeStyle = o.color;
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.moveTo(px(x), py(o.base + v - 8));
                    ctx.lineTo(px(x), py(o.base + v + 8));
                    ctx.moveTo(px(x) - 6, py(o.base + v + 8));
                    ctx.lineTo(px(x) + 6, py(o.base + v + 8));
                    ctx.stroke();
                }
            }
            if (o.swatch) {
                ctx.fillRect(px(8.5), py(97), 18, 10);
            }
            if (o.axisLine) {
                ctx.fillRect(F.x0 + 3, b0, F.x1 - F.x0 - 6, 2);
            }
        };
        return o;
    }

    const BARS = [
        [1, 40],
        [3, 75],
        [5, 55],
        [7, 90],
        [9, 25]
    ];
    CASES.push(
        barCase('bars: clean', BARS, 40),
        barCase('bars: narrow gaps', [
            [1, 40],
            [2, 75],
            [3, 55],
            [4, 90],
            [5, 25],
            [6, 60]
        ], 36),
        barCase('bars: positive and negative', [
            [1, 30],
            [3, -20],
            [5, 45],
            [7, -35],
            [9, 10]
        ], 40, {
            base: 50
        }),
        barCase('bars: same-color legend swatch', BARS, 40, {
            swatch: true
        }),
        barCase('bars: same-color error bars', BARS, 40, {
            errorBars: true
        }),
        barCase('bars: same-color axis line', BARS, 40, {
            axisLine: true
        }),
        barCase('bars: equal heights, narrow gaps', [
            [1, 60],
            [2, 60],
            [3, 60],
            [4, 60],
            [5, 60],
            [6, 60]
        ], 36),
        barCase('bars: short', [
            [1, 3],
            [3, 5],
            [5, 2],
            [7, 4]
        ], 40),
        barCase('bars: anti-aliased ends', [
            [1, 41.3],
            [3, 76.1],
            [5, 55.7],
            [7, 88.4],
            [9, 26.2]
        ], 40),
        barCase('bars: histogram, equal neighbors and an empty bin', [
            [0.5, 30],
            [1.5, 30],
            [2.5, 55],
            [3.5, 0],
            [4.5, 40],
            [5.5, 40],
            [6.5, 12]
        ], 42),
        barCase('bars: outline, with axis line', BARS, 40, {
            style: 'outline',
            color: '#222222',
            axisLine: true
        }),
        barCase('bars: hatched', BARS, 40, {
            style: 'hatched',
            color: '#222222'
        }),
        barCase('bars: filled with a dark edge', BARS, 40, {
            style: 'edge'
        }),
        barCase('bars: outline histogram, dip and empty bin', [
            [0.5, 30],
            [1.5, 55],
            [2.5, 20],
            [3.5, 45],
            [4.5, 0],
            [5.5, 35],
            [6.5, 12]
        ], 42, {
            style: 'outline',
            color: '#222222'
        }),
        barCase('bars: histogram (touching)', [
            [0.5, 20],
            [1.5, 45],
            [2.5, 70],
            [3.5, 60],
            [4.5, 30],
            [5.5, 15]
        ], 42)
    );

    // several bar series (grouped side by side, or stacked): truth per series
    // [color, [[category, value (segment for stack layers)], ...]]
    function multiBarCase(name, series, opts) {
        const o = Object.assign({
            kind: 'multibars',
            name: name,
            base: 0,
            width: 30,
            stacked: false,
            truth: series
        }, opts || {});
        o.draw = (ctx) => {
            frame(ctx);
            const n = series.length;
            const tops = {};
            series.forEach(([color, bars], k) => {
                ctx.fillStyle = color;
                for (const [cat, v] of bars) {
                    let x0, from;
                    if (o.stacked) {
                        x0 = px(cat) - o.width / 2;
                        from = tops[cat] || 0;
                    } else {
                        x0 = px(cat) - n * o.width / 2 + k * o.width;
                        from = 0;
                    }
                    const a = py(o.base + from),
                        b = py(o.base + from + v);
                    ctx.fillRect(x0, Math.min(a, b), o.width, Math.abs(a - b));
                    tops[cat] = from + v;
                }
            });
            if (o.legend) {
                series.forEach(([color], k) => {
                    ctx.fillStyle = color;
                    ctx.fillRect(px(8.2), py(96 - 6 * k), 14, 8);
                });
            }
        };
        return o;
    }

    const GROUPS = [
        ['#4c72b0', [
            [1.5, 40],
            [4, 62],
            [6.5, 35],
            [9, 80]
        ]],
        ['#dd8452', [
            [1.5, 55],
            [4, 30],
            [6.5, 48],
            [9, 66]
        ]],
        ['#55a868', [
            [1.5, 20],
            [4, 45],
            [6.5, 72],
            [9, 25]
        ]]
    ];
    CASES.push(
        multiBarCase('grouped bars: 3 colors', GROUPS),
        multiBarCase('grouped bars: 3 colors, legend', GROUPS, {
            legend: true
        }),
        multiBarCase('stacked bars: 3 layers', [
            ['#4c72b0', [
                [1.5, 20],
                [4, 30],
                [6.5, 15],
                [9, 25]
            ]],
            ['#dd8452', [
                [1.5, 25],
                [4, 10],
                [6.5, 30],
                [9, 20]
            ]],
            ['#55a868', [
                [1.5, 15],
                [4, 35],
                [6.5, 20],
                [9, 30]
            ]]
        ], {
            stacked: true,
            width: 60
        })
    );

    // the X Step algorithm (AveragingWindowWithStepSizeAlgo); the log-X case
    // reads the same drawing with x 1..1000 on a log scale
    const xstep = {
        algorithm: 'x-step',
        params: {
            xmin: 0.2,
            xmax: 9.8,
            delx: 0.05
        }
    };
    CASES.push(
        curveCase('x-step: sine', Object.assign({
            draw: lines([
                [sinePts, '#1f77b4', 2]
            ]),
            truth: [sinePts]
        }, xstep)),
        curveCase('x-step: steep sigmoid', Object.assign({
            draw: lines([
                [sigPts, '#d62728', 2]
            ]),
            truth: [sigPts],
            color: '#d62728'
        }, xstep)),
        curveCase('x-step: sine, log x', {
            draw: lines([
                [sinePts, '#1f77b4', 2]
            ]),
            truth: [sinePts],
            algorithm: 'x-step',
            logX: true,
            params: {
                xmin: 1.6,
                xmax: 900,
                delx: 1
            }
        })
    );

    // area charts (Area Fill): the upper edge of a layer, scored as a curve.
    // layers [top(x) data, bottom(x) data, color, alpha] filled over x
    // 0.2..9.8
    function areaCase(name, layers, scored, opts) {
        const top = sample(layers[scored][0], 0.2, 9.8);
        return curveCase(name, Object.assign({
            algorithm: 'area-fill',
            params: {
                xStep: 3
            },
            truth: [top],
            draw: (ctx) => {
                frame(ctx);
                for (const [t, b, color, alpha] of layers) {
                    const up = sample(t, 0.2, 9.8),
                        down = sample(b, 0.2, 9.8).reverse();
                    ctx.beginPath();
                    up.concat(down).forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
                    ctx.closePath();
                    ctx.globalAlpha = alpha || 1;
                    ctx.fillStyle = color;
                    ctx.fill();
                    ctx.globalAlpha = 1;
                }
            }
        }, opts));
    }
    const zero = () => 0;
    const lowLayer = (x) => 25 + 10 * Math.sin(x * 0.7);
    const highLayer = (x) => lowLayer(x) + 30 + 15 * Math.cos(x * 0.5);
    const bump = (c, w, h) => (x) => 3 + h * Math.exp(-(((x - c) / w) ** 2));
    // a color seen through opacity a over white
    const over = (c, a) => '#' + hex(c).map(v => Math.round(a * v + (1 - a) * 255).toString(16).padStart(2, '0')).join('');
    CASES.push(
        areaCase('area: single fill', [
            [sine, zero, '#4c72b0']
        ], 0, {
            color: '#4c72b0'
        }),
        areaCase('area: stacked, top layer', [
            [lowLayer, zero, '#4c72b0'],
            [highLayer, lowLayer, '#dd8452']
        ], 1, {
            color: '#dd8452'
        }),
        areaCase('area: stacked, bottom layer', [
            [lowLayer, zero, '#4c72b0'],
            [highLayer, lowLayer, '#dd8452']
        ], 0, {
            color: '#4c72b0'
        }),
        areaCase('area: translucent overlap', [
            [bump(3.5, 2, 70), zero, '#4c72b0', 0.5],
            [bump(6.5, 2, 55), zero, '#dd8452', 0.5]
        ], 0, {
            color: over('#4c72b0', 0.5),
            distance: 30
        })
    );

    // heatmaps: rows × cols cells over x 50..410, y 30..310 with a vertical
    // color bar at x 440..460 from 0 (y 310) to 10 (y 30), ticks at
    // integers beside it (x 461..465). opts: find (the bar and its ticks
    // found by wpd.heatmapFinder.findColorBar, the values of the outermost
    // labeled ticks given), labels (tick label values drawn beside the
    // ticks), outline (false: none), ticks (false: no tick marks, only
    // labels), horizontal (cells over y 30..250, the bar under them at
    // y 285..300 over x 50..410, ticks and labels below), steps (a discrete
    // bar of that many colors; cells take their middles)
    const cl = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
    const VIRIDIS = [
        [0.2777, 0.0054, 0.3341],
        [0.1051, 1.4046, 1.3846],
        [-0.3309, 0.2148, 0.0951],
        [-4.6342, -5.7991, -19.3324],
        [6.2283, 14.1799, 56.6906],
        [4.7764, -13.7451, -65.3530],
        [-5.4355, 4.6459, 26.3124]
    ];
    const MAPS = {
        viridis: (t) => [0, 1, 2].map(k => cl(VIRIDIS.reduceRight((acc, c) => acc * t + c[k], 0))),
        rdbu: (t) => {
            const a = [33, 102, 172],
                m = [247, 247, 247],
                b = [178, 24, 43];
            return t < 0.5 ? a.map((v, k) => Math.round(v + (m[k] - v) * t * 2)) :
                m.map((v, k) => Math.round(v + (b[k] - v) * (t - 0.5) * 2));
        }
    };

    function heatmapCase(name, map0, rows, cols, opts) {
        const o = Object.assign({
            kind: 'heatmap',
            name: name,
            gap: 0,
            seed: 11,
            vmin: 0,
            vmax: 10,
            outline: true,
            ticks: true
        }, opts || {});
        const map = o.steps ? (t) => map0((Math.min(o.steps - 1, Math.floor(t * o.steps)) + 0.5) / o.steps) : map0;
        const hh = o.horizontal ? 220 : 280;
        const cw = 360 / cols,
            ch = hh / rows;
        const rnd = random(o.seed);
        o.truth = [];
        for (let r = 0; r < rows; r++) {
            for (let q = 0; q < cols; q++) {
                const t = rnd();
                o.truth.push({
                    x: 50 + (q + 0.5) * cw,
                    y: 30 + (r + 0.5) * ch,
                    t: o.steps ? (Math.floor(t * o.steps) + 0.5) / o.steps : t
                });
            }
        }
        o.cell = Math.min(cw, ch);
        // the bar's position of a value (y on a vertical bar, x on a
        // horizontal one)
        const at = (v) => o.horizontal ? 50 + (v - o.vmin) / (o.vmax - o.vmin) * 360 :
            310 - (v - o.vmin) / (o.vmax - o.vmin) * 280;
        const pt = (v) => o.horizontal ? {
            x: at(v),
            y: 292
        } : {
            x: 463,
            y: at(v)
        };
        if (o.find) {
            o.values = [o.labels[0], o.labels[o.labels.length - 1]];
        } else {
            o.bar = {
                p1: pt(2),
                p2: pt(8),
                v1: 2,
                v2: 8
            };
        }
        o.draw = (ctx) => {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, W, H);
            for (const c of o.truth) {
                ctx.fillStyle = `rgb(${map(c.t).join(',')})`;
                ctx.fillRect(c.x - cw / 2 + o.gap / 2, c.y - ch / 2 + o.gap / 2, cw - o.gap, ch - o.gap);
            }
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 1;
            if (o.horizontal) {
                for (let x = 50; x < 410; x++) {
                    ctx.fillStyle = `rgb(${map((x - 50 + 0.5) / 360).join(',')})`;
                    ctx.fillRect(x, 285, 1, 15);
                }
                if (o.outline) {
                    ctx.strokeRect(49.5, 284.5, 361, 16);
                }
            } else {
                for (let y = 30; y < 310; y++) {
                    ctx.fillStyle = `rgb(${map((310 - y - 0.5) / 280).join(',')})`;
                    ctx.fillRect(440, y, 20, 1);
                }
                if (o.outline) {
                    ctx.strokeRect(439.5, 29.5, 21, 281);
                }
            }
            ctx.fillStyle = '#000000';
            for (let v = o.vmin; v <= o.vmax && o.ticks; v++) {
                if (o.horizontal) {
                    ctx.fillRect(Math.round(at(v)) - 0.5, 301, 1, 4);
                } else {
                    ctx.fillRect(461, Math.round(at(v)) - 0.5, 4, 1);
                }
            }
            ctx.font = '11px sans-serif';
            for (const v of o.labels || []) {
                if (o.horizontal) {
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'top';
                    ctx.fillText(String(v), at(v), 308);
                } else {
                    ctx.textAlign = 'left';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(String(v), 469, at(v));
                }
            }
        };
        return o;
    }
    CASES.push(
        heatmapCase('heatmap: viridis 6 × 8', MAPS.viridis, 6, 8),
        heatmapCase('heatmap: viridis 6 × 8, gaps', MAPS.viridis, 6, 8, {
            gap: 4,
            seed: 12
        }),
        heatmapCase('heatmap: diverging 10 × 12', MAPS.rdbu, 10, 12, {
            seed: 13
        }),
        heatmapCase('heatmap: bar found, viridis 6 × 8', MAPS.viridis, 6, 8, {
            find: true,
            labels: [1, 3, 5, 7, 9],
            seed: 14
        }),
        heatmapCase('heatmap: bar found, diverging, no outline', MAPS.rdbu, 10, 12, {
            find: true,
            labels: [0, 2, 4, 6, 8, 10],
            outline: false,
            seed: 15
        }),
        heatmapCase('heatmap: bar found, horizontal 5 × 10', MAPS.viridis, 5, 10, {
            find: true,
            labels: [0, 5, 10],
            horizontal: true,
            seed: 16
        }),
        heatmapCase('heatmap: bar found, discrete, labels only', MAPS.viridis, 6, 8, {
            find: true,
            labels: [2, 4, 6, 8],
            ticks: false,
            outline: false,
            steps: 5,
            seed: 17
        })
    );

    // pie and donut charts: fractions clockwise from the top, center
    // (250.3, 175.6), radius 130
    const PIE = {
        cx: 250.3,
        cy: 175.6,
        R: 130
    };

    function pieCase(name, fracs, opts) {
        const o = Object.assign({
            kind: 'pie',
            name: name,
            truth: fracs,
            hole: 0,
            separators: false
        }, opts || {});
        o.draw = (ctx) => {
            const colors = ['#4c72b0', '#dd8452', '#55a868', '#c44e52', '#8172b3', '#937860', '#da8bc3'];
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, W, H);
            let t = -Math.PI / 2;
            fracs.forEach((f, i) => {
                const t1 = t + f * 2 * Math.PI;
                ctx.beginPath();
                ctx.moveTo(PIE.cx, PIE.cy);
                ctx.arc(PIE.cx, PIE.cy, PIE.R, t, t1);
                ctx.closePath();
                ctx.fillStyle = colors[i % colors.length];
                ctx.fill();
                if (o.separators) {
                    ctx.strokeStyle = '#ffffff';
                    ctx.lineWidth = 2;
                    ctx.stroke();
                }
                t = t1;
            });
            if (o.hole > 0) {
                ctx.beginPath();
                ctx.arc(PIE.cx, PIE.cy, PIE.R * o.hole, 0, 2 * Math.PI);
                ctx.fillStyle = '#ffffff';
                ctx.fill();
            }
        };
        return o;
    }
    const FRACS = [0.32, 0.24, 0.18, 0.12, 0.08, 0.06];
    CASES.push(
        pieCase('pie: 6 wedges', FRACS),
        pieCase('pie: separators', FRACS, {
            separators: true
        }),
        pieCase('pie: donut', FRACS, {
            hole: 0.55,
            separators: true
        })
    );

    // radar charts: 6 spokes from (250, 180), radius 140, the first up,
    // clockwise, grid rings; a filled red series and an outlined blue one
    const RADAR = {
        cx: 250,
        cy: 180,
        R: 140,
        n: 6
    };
    const radarPt = (k, f) => {
        const a = -Math.PI / 2 + k * 2 * Math.PI / RADAR.n;
        return [RADAR.cx + f * RADAR.R * Math.cos(a), RADAR.cy + f * RADAR.R * Math.sin(a)];
    };
    const RADAR_SERIES = [{
        values: [0.8, 0.55, 0.9, 0.35, 0.7, 0.6],
        color: '#d62728',
        fill: true,
        width: 2
    }, {
        values: [0.4, 0.75, 0.3, 0.65, 0.2, 0.85],
        color: '#1f77b4',
        width: 1.5
    }];

    function radarCase(name, k) {
        return {
            kind: 'radar',
            name: name,
            color: RADAR_SERIES[k].color,
            distance: 70,
            truth: RADAR_SERIES[k].values.map(v => 100 * v),
            draw: (ctx) => {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, W, H);
                ctx.strokeStyle = '#cccccc';
                ctx.lineWidth = 1;
                for (const f of [0.2, 0.4, 0.6, 0.8, 1]) {
                    stroke(ctx, Array.from({
                        length: RADAR.n + 1
                    }, (_, j) => radarPt(j % RADAR.n, f)), '#cccccc', 1);
                }
                for (let j = 0; j < RADAR.n; j++) {
                    stroke(ctx, [radarPt(j, 0), radarPt(j, 1)], '#999999', 1);
                }
                for (const s of RADAR_SERIES) {
                    const pts = s.values.map((v, j) => radarPt(j, v));
                    if (s.fill) {
                        ctx.beginPath();
                        pts.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
                        ctx.closePath();
                        ctx.globalAlpha = 0.25;
                        ctx.fillStyle = s.color;
                        ctx.fill();
                        ctx.globalAlpha = 1;
                    }
                    stroke(ctx, pts.concat([pts[0]]), s.color, s.width);
                }
            }
        };
    }
    CASES.push(
        radarCase('radar: filled series', 0),
        radarCase('radar: outlined series', 1)
    );

    // same-color curves that cross or touch, separated by the curve tracker
    function trackerCase(name, fs) {
        const truth = fs.map(f => sample(f, 0.2, 9.8));
        return {
            kind: 'tracker',
            name: name,
            color: '#1f77b4',
            distance: 60,
            truth: truth,
            draw: lines(truth.map(pts => [pts, '#1f77b4', 2]))
        };
    }
    CASES.push(
        trackerCase('tracker: two sines crossing', [sine, (x) => 100 - sine(x)]),
        trackerCase('tracker: touching bowl and arch', [(x) => 50 + 1.2 * (x - 5) ** 2, (x) => 50 - 1.2 * (x - 5) ** 2]),
        trackerCase('tracker: shallow crossing', [(x) => 50 + 2 * (x - 5), (x) => 52 - 2.4 * (x - 5) + 0.3 * (x - 5) ** 2])
    );

    // same-color lines told apart by their dash pattern (wpd.lineStyles):
    // series [{style, f}] drawn black with butt caps (as most plotting
    // libraries do), dashes in stroke widths as matplotlib's
    const DASHES = {
        solid: [],
        dashed: [3.7, 1.6],
        dotted: [1, 1.65],
        'dash-dot': [6.4, 1.6, 1, 1.6],
        'long-dash': [10, 4]
    };

    function stylesCase(name, series, opts) {
        const o = opts || {};
        const lw = o.width || 1.5;
        const truth = series.map(s => sample(s.f, 0.2, 9.8));
        return {
            kind: 'styles',
            name: name,
            color: '#000000',
            distance: o.distance || 160,
            styles: series.map(s => s.style),
            truth: truth,
            draw: (ctx) => {
                frame(ctx);
                series.forEach((s, k) => {
                    ctx.strokeStyle = '#000000';
                    ctx.lineWidth = lw;
                    ctx.lineJoin = 'round';
                    ctx.lineCap = 'butt';
                    ctx.setLineDash(DASHES[s.style].map(v => v * lw));
                    ctx.beginPath();
                    truth[k].forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
                    ctx.stroke();
                    ctx.setLineDash([]);
                });
            }
        };
    }
    CASES.push(
        stylesCase('styles: solid, dashed, dotted, dash-dot', [{
            style: 'solid',
            f: sine
        }, {
            style: 'dashed',
            f: (x) => 15 + 7 * x
        }, {
            style: 'dotted',
            f: (x) => 85 - 0.5 * (x - 5) ** 2
        }, {
            style: 'dash-dot',
            f: (x) => 30 + 20 * Math.cos(0.7 * x)
        }]),
        stylesCase('styles: dashed and long-dash crossing', [{
            style: 'dashed',
            f: cross1
        }, {
            style: 'long-dash',
            f: cross2
        }], {
            width: 2
        }),
        stylesCase('styles: two solid and a dotted', [{
            style: 'solid',
            f: (x) => 20 + 6 * x
        }, {
            style: 'solid',
            f: (x) => 80 - 6 * x
        }, {
            style: 'dotted',
            f: (x) => 50 + 25 * Math.sin(0.8 * x)
        }], {
            width: 2
        }),
        stylesCase('styles: two dashed crossing and a solid', [{
            style: 'dashed',
            f: sine
        }, {
            style: 'dashed',
            f: (x) => 100 - sine(x)
        }, {
            style: 'solid',
            f: (x) => 10 + 4 * x
        }]),
        stylesCase('styles: thick lines', [{
            style: 'dashed',
            f: sigmoid
        }, {
            style: 'dotted',
            f: decay
        }, {
            style: 'dash-dot',
            f: (x) => 50 + 3 * x
        }], {
            width: 3
        })
    );

    // box plots (vertical, values in px): 4 boxes {c, half, med, q1, q3, lo,
    // hi, outl}; styles 'outline' (outlined, colored median, capped
    // whiskers, hollow outliers), 'filled' (filled, gray outline, no caps),
    // 'fill' (fill only, white median)
    function boxCase(name, style, seed) {
        const rnd = random(seed);
        const truth = Array.from({
            length: 4
        }, (_, i) => {
            const med = 140 + rnd() * 70;
            const q1 = med + 8 + rnd() * 25,
                q3 = med - 8 - rnd() * 25;
            const lo = q1 + 12 + rnd() * 30,
                hi = q3 - 12 - rnd() * 30;
            return {
                c: F.x0 + (F.x1 - F.x0) * (i + 0.5) / 4 + 0.3,
                half: 20 + rnd() * 4,
                med: med,
                q1: q1,
                q3: q3,
                lo: lo,
                hi: hi,
                outl: i % 2 ? hi - 15 : lo + 15
            };
        });
        const pal = ['#4c72b0', '#dd8452', '#55a868', '#c44e52'];
        return {
            kind: 'boxes',
            name: name,
            truth: truth,
            draw: (ctx) => {
                frame(ctx);
                truth.forEach((b, i) => {
                    // butt caps: the whiskers end exactly at lo and hi
                    const line = (x0, y0, x1, y1, color) => {
                        ctx.lineCap = 'butt';
                        ctx.strokeStyle = color;
                        ctx.lineWidth = 1.5;
                        ctx.beginPath();
                        ctx.moveTo(x0, y0);
                        ctx.lineTo(x1, y1);
                        ctx.stroke();
                    };
                    const whisker = style === 'outline' ? '#000000' : '#333333';
                    line(b.c, b.q3, b.c, b.hi, whisker);
                    line(b.c, b.q1, b.c, b.lo, whisker);
                    if (style === 'outline') {
                        line(b.c - b.half / 2, b.hi, b.c + b.half / 2, b.hi, whisker);
                        line(b.c - b.half / 2, b.lo, b.c + b.half / 2, b.lo, whisker);
                    }
                    const rect = [b.c - b.half, b.q3, 2 * b.half, b.q1 - b.q3];
                    if (style !== 'outline') {
                        ctx.fillStyle = pal[i];
                        ctx.fillRect(...rect);
                    }
                    if (style !== 'fill') {
                        ctx.strokeStyle = style === 'outline' ? '#1f77b4' : '#3d3d3d';
                        ctx.lineWidth = 1.5;
                        ctx.strokeRect(...rect);
                    }
                    line(b.c - b.half, b.med, b.c + b.half, b.med, style === 'outline' ? '#ff7f0e' : style === 'fill' ? '#ffffff' : '#3d3d3d');
                    ctx.beginPath();
                    ctx.arc(b.c, b.outl, 3.5, 0, 2 * Math.PI);
                    ctx.strokeStyle = '#000000';
                    ctx.lineWidth = 1;
                    ctx.stroke();
                });
            }
        };
    }
    CASES.push(
        boxCase('boxes: outlined, capped whiskers', 'outline', 13),
        boxCase('boxes: filled, gray outline', 'filled', 14),
        boxCase('boxes: fill only, white median', 'fill', 15)
    );

    // error bars at the markers of a scatter: {x, y, lo, hi} in px (lo
    // below, hi above), caps (width in px, 0: none), marker style
    function errorBarCase(name, opts) {
        const o = Object.assign({
            kind: 'errorbars',
            name: name,
            caps: 8,
            marker: 'filled',
            line: false,
            color: '#1f77b4'
        }, opts || {});
        const rnd = random(o.seed || 5);
        o.truth = Array.from({
            length: 6
        }, (_, i) => ({
            x: 85 + i * 65 + rnd() * 10 + 0.3,
            y: 120 + rnd() * 120 + 0.37,
            lo: 10 + rnd() * 35,
            hi: 10 + rnd() * 35
        }));
        o.draw = (ctx) => {
            frame(ctx);
            if (o.line) {
                stroke(ctx, o.truth.map(p => [p.x, p.y]), o.color, 2);
            }
            ctx.lineCap = 'butt';
            ctx.strokeStyle = o.color;
            ctx.lineWidth = 1.5;
            for (const p of o.truth) {
                ctx.beginPath();
                ctx.moveTo(p.x, p.y + p.lo);
                ctx.lineTo(p.x, p.y - p.hi);
                for (const e of o.caps ? [p.y + p.lo, p.y - p.hi] : []) {
                    ctx.moveTo(p.x - o.caps / 2, e);
                    ctx.lineTo(p.x + o.caps / 2, e);
                }
                ctx.stroke();
            }
            for (const p of o.truth) {
                marker(ctx, 'circle', p.x, p.y, 9, o.marker === 'white' ? '#ffffff' : o.color);
                if (o.marker === 'white') {
                    marker(ctx, 'circle', p.x, p.y, 9, o.color, true);
                }
            }
        };
        return o;
    }
    CASES.push(
        errorBarCase('error bars: capped'),
        errorBarCase('error bars: no caps', {
            caps: 0,
            seed: 6
        }),
        errorBarCase('error bars: white markers on a line', {
            marker: 'white',
            line: true,
            seed: 7
        })
    );

    // grid removal: a chart drawn with and without its grid; the removal
    // (automatic, as a user's one click) is scored against the chart without
    // it: `left`, the share of the grid's ink left (0: all gone), `damage`,
    // the share of the data's ink changed (0: none; crossings restored count),
    // and, with a curve, the curve extracted from the result.
    // o.grid: {color, width, dash, xs, ys (data values), offset (px)},
    // o.minor: the same for a second set; o.panel (plot area color),
    // o.gradient ([from, to] paper colors), o.tilt (degrees), o.gridOnTop,
    // o.noFrame, o.noise (amplitude), o.curve: [pts, color, width],
    // o.content(ctx); o.grid null: a chart with no grid (nothing to remove)
    function gridCase(name, o) {
        const c = Object.assign({
            kind: 'grid',
            name: name,
            distance: 60,
            algorithm: 'averaging-window',
            params: {
                xStep: 5,
                yStep: 5
            }
        }, o);
        if (c.curve) {
            // (turned with the chart)
            const t = (c.tilt || 0) * Math.PI / 180;
            c.truth = [c.curve[0].map(([x, y]) => [W / 2 + (x - W / 2) * Math.cos(t) - (y - H / 2) * Math.sin(t),
                H / 2 + (x - W / 2) * Math.sin(t) + (y - H / 2) * Math.cos(t)
            ])];
            c.color = c.curve[1];
        }
        const gridLines = (ctx, g) => {
            ctx.strokeStyle = g.color;
            ctx.lineWidth = g.width || 1;
            ctx.lineCap = 'butt';
            ctx.setLineDash(g.dash || []);
            const d = g.offset || 0;
            ctx.beginPath();
            for (const x of g.xs || [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
                ctx.moveTo(px(x) + d, F.y0);
                ctx.lineTo(px(x) + d, F.y1);
            }
            for (const y of g.ys || [10, 20, 30, 40, 50, 60, 70, 80, 90]) {
                ctx.moveTo(F.x0, py(y) + d);
                ctx.lineTo(F.x1, py(y) + d);
            }
            ctx.stroke();
            ctx.setLineDash([]);
        };
        // what: 'grid' (all), 'clean' (no grid), 'blank' (paper and frame)
        c.render = (ctx, what) => {
            if (c.gradient) {
                const gr = ctx.createLinearGradient(0, 0, W, H);
                gr.addColorStop(0, c.gradient[0]);
                gr.addColorStop(1, c.gradient[1]);
                ctx.fillStyle = gr;
            } else {
                ctx.fillStyle = '#ffffff';
            }
            ctx.fillRect(0, 0, W, H);
            ctx.save();
            if (c.tilt) {
                ctx.translate(W / 2, H / 2);
                ctx.rotate(c.tilt * Math.PI / 180);
                ctx.translate(-W / 2, -H / 2);
            }
            if (c.panel) {
                ctx.fillStyle = c.panel;
                ctx.fillRect(F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0);
            }
            const grid = () => {
                if (what === 'grid' && c.grid) {
                    if (c.minor) {
                        gridLines(ctx, c.minor);
                    }
                    gridLines(ctx, c.grid);
                }
            };
            if (!c.gridOnTop) {
                grid();
            }
            if (what !== 'blank') {
                if (c.content) {
                    c.content(ctx);
                }
                if (c.curve) {
                    stroke(ctx, c.curve[0], c.curve[1], c.curve[2]);
                }
            }
            if (c.gridOnTop) {
                grid();
            }
            if (!c.noFrame) {
                ctx.strokeStyle = '#000000';
                ctx.lineWidth = 2;
                ctx.strokeRect(F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0);
                ctx.fillStyle = '#000000';
                ctx.font = '12px sans-serif';
                for (let k = 0; k <= 10; k += 2) {
                    ctx.fillText(String(k), px(k) - 4, F.y1 + 16);
                    ctx.fillText(String(k * 10), F.x0 - 28, py(k * 10) + 4);
                }
            }
            ctx.restore();
            if (c.noise) {
                // the same noise on every rendering (a scan's grain)
                const im = ctx.getImageData(0, 0, W, H);
                const rnd = random(11);
                for (let k = 0; k < im.data.length; k += 4) {
                    const n = (rnd() + rnd() + rnd() - 1.5) * c.noise;
                    for (let ch = 0; ch < 3; ch++) {
                        im.data[k + ch] = Math.max(0, Math.min(255, im.data[k + ch] + n));
                    }
                }
                ctx.putImageData(im, 0, 0);
            }
        };
        c.draw = (ctx) => c.render(ctx, 'grid');
        return c;
    }

    const step = (x) => x < 3 ? 50 : x < 6.5 ? 30 : 75;
    const stepPts = [];
    for (let x = 0.2; x <= 9.8 + 1e-9; x += 0.02) {
        stepPts.push([px(x), py(step(x))]);
    }
    const logY = [0, 25, 50, 75, 100];
    const logMinor = [];
    for (const base of [0, 25, 50, 75]) {
        for (let m = 2; m <= 9; m++) {
            logMinor.push(base + 25 * Math.log10(m));
        }
    }
    CASES.push(
        gridCase('grid: light gray', {
            grid: {
                color: '#cccccc',
                offset: 0.5
            },
            curve: [sinePts, '#1f77b4', 2]
        }),
        gridCase('grid: anti-aliased gray', {
            grid: {
                color: '#888888'
            },
            curve: [sinePts, '#1f77b4', 2]
        }),
        gridCase('grid: black, black curve', {
            grid: {
                color: '#000000',
                offset: 0.5
            },
            curve: [sinePts, '#000000', 2]
        }),
        gridCase('grid: dashed', {
            grid: {
                color: '#aaaaaa',
                dash: [4, 3],
                offset: 0.5
            },
            curve: [sinePts, '#d62728', 2]
        }),
        gridCase('grid: dotted', {
            grid: {
                color: '#999999',
                dash: [1, 3],
                offset: 0.5
            },
            curve: [sinePts, '#1f77b4', 2]
        }),
        gridCase('grid: tilted 1.5 degrees', {
            grid: {
                color: '#bbbbbb'
            },
            tilt: 1.5,
            curve: [sinePts, '#1f77b4', 2]
        }),
        gridCase('grid: ggplot panel', {
            panel: '#ebebeb',
            grid: {
                color: '#ffffff',
                width: 1.2
            },
            minor: {
                color: '#ffffff',
                width: 0.6,
                xs: [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5],
                ys: [5, 15, 25, 35, 45, 55, 65, 75, 85, 95]
            },
            noFrame: true,
            curve: [sinePts, '#d62728', 2]
        }),
        gridCase('grid: log minor lines', {
            grid: {
                color: '#999999',
                ys: logY,
                offset: 0.5
            },
            minor: {
                color: '#dddddd',
                xs: [],
                ys: logMinor,
                offset: 0.5
            },
            curve: [sigPts, '#2ca02c', 2]
        }),
        gridCase('grid: on top of the curve', {
            grid: {
                color: '#bbbbbb',
                offset: 0.5
            },
            gridOnTop: true,
            curve: [sinePts, '#1f77b4', 2]
        }),
        gridCase('grid: flat curve on grid lines', {
            grid: {
                color: '#cccccc'
            },
            curve: [stepPts, '#d62728', 2]
        }),
        gridCase('grid: scanned paper', {
            gradient: ['#ffffff', '#e8dcc2'],
            grid: {
                color: '#c0ac8c',
                offset: 0.5
            },
            curve: [sinePts, '#000000', 2]
        }),
        gridCase('grid: hidden by bars and a legend', {
            grid: {
                color: '#bbbbbb',
                offset: 0.5
            },
            content: (ctx) => {
                ctx.fillStyle = '#ff7f0e';
                for (let k = 0; k < 9; k++) {
                    const x = px(0.6 + k * 1.05);
                    const y = py(20 + 60 * Math.abs(Math.sin(k)));
                    ctx.fillRect(x, y, 22, F.y1 - y);
                }
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = '#000000';
                ctx.lineWidth = 1;
                ctx.fillRect(px(6.6), py(97), 120, 40);
                ctx.strokeRect(px(6.6) + 0.5, py(97) + 0.5, 120, 40);
                ctx.fillStyle = '#000000';
                ctx.font = '13px sans-serif';
                ctx.fillText('Measured', px(7.4), py(90));
            }
        }),
        gridCase('grid: noisy scan', {
            grid: {
                color: '#b4b4b4',
                offset: 0.5
            },
            noise: 24,
            curve: [sinePts, '#1f77b4', 2]
        }),
        gridCase('grid: none (nothing to remove)', {
            grid: null,
            content: (ctx) => {
                ctx.fillStyle = '#ff7f0e';
                for (let k = 0; k < 4; k++) {
                    ctx.fillRect(px(0.5 + k * 2.4), py(15 + 15 * k), 30, F.y1 - py(15 + 15 * k));
                }
                for (let x = 1; x < 10; x += 1.5) {
                    marker(ctx, 'square', px(x), py(85 - 4 * x), 8, '#2ca02c');
                }
                stroke(ctx, [
                    [px(0.3), py(60)],
                    [px(9.7), py(60)]
                ], '#999999', 1, [6, 4]);
                ctx.fillStyle = '#000000';
                ctx.font = '14px sans-serif';
                ctx.fillText('Threshold', px(7.5), py(63));
            },
            curve: [sinePts, '#1f77b4', 2]
        }),
        // a datasheet figure: thin dark lines between pixel rows at every
        // phase, black curves (steep ones along the vertical lines, a flat
        // one beside the frame), labels on white boxes over the lines
        gridCase('grid: thin dark lines, black curves', {
            grid: {
                color: '#111111',
                xs: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5],
                ys: [12.5, 25, 37.5, 50, 62.5, 75, 87.5],
                offset: 0.3
            },
            content: (ctx) => {
                const black = '#000000';
                for (const k of [6, 9, 13]) {
                    stroke(ctx, [
                        [px(0), py(0)],
                        [px(100 / k), py(100)]
                    ], black, 1.5);
                }
                for (const [top, knee] of [
                        [80, 1.2],
                        [45, 1.5],
                        [18, 0.8]
                    ]) {
                    const pts = [];
                    for (let x = 0; x <= 10 + 1e-9; x += 0.05) {
                        pts.push([px(x), py(top * (1 - Math.exp(-x / knee)) + 1.2 * x)]);
                    }
                    stroke(ctx, pts, black, 1.5);
                }
                stroke(ctx, [
                    [px(0), py(0)],
                    [px(0.3), py(3)],
                    [px(10), py(4)]
                ], black, 1.5);
                ctx.font = '11px sans-serif';
                for (const [x, y, t] of [
                        [4, 50, 'VGS = -3.0V'],
                        [6.5, 75, 'VGS = -4.5V'],
                        [5, 12.5, 'VGS = -2.5V']
                    ]) {
                    const w = ctx.measureText(t).width;
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(px(x) - 2, py(y) - 8, w + 4, 12);
                    ctx.fillStyle = black;
                    ctx.fillText(t, px(x), py(y) + 2);
                }
            }
        }),
        gridCase('grid: log grid hidden by bars', {
            grid: {
                color: '#bbbbbb',
                ys: logY.slice(1, 4).concat(logMinor),
                offset: 0.5
            },
            content: (ctx) => {
                ctx.fillStyle = '#2ca02c';
                for (let k = 0; k < 9; k++) {
                    const x = px(0.6 + k * 1.05);
                    const y = py(20 + 50 * Math.abs(Math.cos(k)));
                    ctx.fillRect(x, y, 16, F.y1 - y);
                }
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = '#000000';
                ctx.lineWidth = 1;
                ctx.fillRect(px(3.5), py(98), 150, 70);
                ctx.strokeRect(px(3.5) + 0.5, py(98) + 0.5, 150, 70);
                ctx.fillStyle = '#000000';
                ctx.font = '13px sans-serif';
                ctx.fillText('Counts per bin', px(4), py(88));
            }
        }),
        gridCase('grid: thick, markers on it', {
            grid: {
                color: '#999999',
                width: 2
            },
            content: (ctx) => {
                for (let x = 1; x < 10; x += 1) {
                    marker(ctx, 'circle', px(x), py(sine(x)), 9, '#1f77b4');
                }
            }
        })
    );

    // ------------------------------------------------------------ running

    function calibration(points) {
        const cal = new wpd.Calibration(2);
        for (const [x, y, dx, dy] of points) {
            cal.addPoint(x, y, dx, dy);
        }
        return cal;
    }

    // x 0..10 (or 1..1000 on a log scale), y 0..100 over the frame
    function xyAxes(logX) {
        const axes = new wpd.XYAxes();
        axes.calibrate(calibration([
            [px(0), py(0), logX ? '1' : '0', '0'],
            [px(10), py(0), logX ? '1000' : '10', '0'],
            [px(0), py(0), '0', '0'],
            [px(0), py(100), '0', '100']
        ]), !!logX, false, true);
        return axes;
    }

    function barAxes(base) {
        const axes = new wpd.BarAxes();
        axes.calibrate(calibration([
            [px(0), py(base), '0', '0'],
            [px(0), py(base + 50), '0', '50']
        ]), false, false);
        return axes;
    }

    function hex(c) {
        const v = parseInt(c.slice(1), 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }

    function rendered(c, what) {
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        c.render(ctx, what);
        return ctx.getImageData(0, 0, W, H);
    }

    function image(c) {
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        c.draw(ctx);
        return ctx.getImageData(0, 0, W, H);
    }

    // the plot area inside the frame, as a careful user masks it
    function plotMask() {
        const m = new Set();
        for (let y = F.y0 + 3; y < F.y1 - 2; y++) {
            for (let x = F.x0 + 3; x < F.x1 - 2; x++) {
                m.add(y * W + x);
            }
        }
        return m;
    }

    // the series color's mask inside the plot area
    function autoDetection(c, imageData, noMask) {
        const ad = new wpd.AutoDetectionData();
        ad.fgColor = hex(c.color);
        ad.colorDistance = c.distance;
        ad.imageWidth = W;
        ad.imageHeight = H;
        if (!noMask) {
            ad.setMask(plotMask());
        }
        ad.generateBinaryData(imageData);
        return ad;
    }

    // extracted points (image px) of a case
    function extract(c, imageData) {
        if (c.kind === 'multibars') {
            const axes = barAxes(c.base);
            const series = wpd.barFinder.findAll({
                width: W,
                height: H,
                vertical: true,
                baseline: wpd.BarExtractionAlgo.baselineOf(axes, true, W, H),
                baseSide: 1,
                imageData: imageData,
                palette: wpd.colorAnalyzer.getPalette(imageData),
                userMask: plotMask()
            });
            return series.map(s => {
                const ds = new wpd.Dataset();
                wpd.BarExtractionAlgo.writeBars(ds, axes, s.bars, true, s.baseline);
                const rows = [];
                for (let i = 0; i < ds.getCount(); i++) {
                    const p = ds.getPixel(i);
                    const m = p.metadata || {};
                    rows.push({
                        x: p.x,
                        slot: s.bars[i].slot,
                        value: m.segment != null ? m.segment : axes.pixelToData(p.x, p.y)[0]
                    });
                }
                return {
                    color: s.color,
                    rows: rows
                };
            });
        }
        const axes = c.kind === 'bars' ? barAxes(c.base) : xyAxes(c.logX);
        const ad = autoDetection(c, imageData);
        const ds = new wpd.Dataset();
        if (c.algorithm === 'markers') {
            const templ = wpd.TemplateMatcherAlgo.syntheticTemplate(c.params.shape, c.params.size, c.params);
            const [xo, yo] = wpd.TemplateMatcherAlgo.matchOffset(templ);
            const found = matchTemplate(templ, c.params.threshold || 0.6, ad.binaryData, W, H);
            return refineMatches(templ, found, ad.binaryData, W, H).map(m => [m[0] + xo, m[1] + yo]);
        }
        if (c.algorithm === 'template') {
            // seed on the first marker, then match as the worker does
            const algo = new wpd.TemplateMatcherAlgo();
            algo.setSeedPixel({
                x: Math.round(c.truth[0][0]),
                y: Math.round(c.truth[0][1])
            });
            const templ = algo.extractTemplate(ad);
            if (templ == null) {
                return [];
            }
            const [xo, yo] = wpd.TemplateMatcherAlgo.matchOffset(templ);
            const found = matchTemplate(templ, c.params.matchThreshold, ad.binaryData, W, H);
            return refineMatches(templ, found, ad.binaryData, W, H).map(m => [m[0] + xo, m[1] + yo]);
        }
        const algo = {
            'averaging-window': () => new wpd.AveragingWindowAlgo(),
            'x-step-interp': () => new wpd.XStepWithInterpolationAlgo(),
            'x-step': () => new wpd.AveragingWindowWithStepSizeAlgo(),
            'area-fill': () => new wpd.AreaFillAlgo(),
            'custom-x': () => new wpd.CustomIndependents(),
            'blobs': () => new wpd.BlobDetectorAlgo(),
            'finder': () => new wpd.MarkerFinderAlgo(),
            'bars': () => new wpd.BarExtractionAlgo()
        } [c.algorithm]();
        const defaults = {};
        for (const [k, v] of Object.entries(algo.getParamList(axes))) {
            defaults[k] = v[2];
        }
        algo.setParams(Object.assign(defaults, c.params));
        if (c.xvals) {
            algo.setXVals('[' + c.xvals.join(', ') + ']');
        }
        algo.run(ad, ds, axes, imageData);
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            out.push(c.kind === 'bars' ? [p.x, axes.pixelToData(p.x, p.y)[0]] : [p.x, p.y]);
        }
        return out;
    }

    // distance from p to a polyline
    function distTo(p, poly) {
        let best = Infinity;
        for (let k = 1; k < poly.length; k++) {
            const a = poly[k - 1],
                b = poly[k];
            const dx = b[0] - a[0],
                dy = b[1] - a[1];
            const L = dx * dx + dy * dy;
            let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0;
            t = Math.max(0, Math.min(1, t));
            best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
        }
        return best;
    }

    function quantile(v, q) {
        if (v.length === 0) {
            return NaN;
        }
        const s = v.slice().sort((a, b) => a - b);
        return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))];
    }

    const r3 = (v) => isFinite(v) ? Math.round(v * 1000) / 1000 : v;

    function scoreCurve(c, pts) {
        const d = pts.map(p => Math.min(...c.truth.map(poly => distTo(p, poly))));
        // coverage: truth samples (every ~2 px) with a point within 6 px (or,
        // for sparse methods, the expected count found)
        let covered = 0,
            total = 0;
        if (!c.sparse) {
            const tol = c.gapsAllowed || 6;
            for (const poly of c.truth) {
                let last = null;
                for (const q of poly) {
                    if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 2) {
                        continue;
                    }
                    last = q;
                    total++;
                    if (pts.some(p => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol)) {
                        covered++;
                    }
                }
            }
        } else {
            total = c.expectPoints || c.xvals.length;
            covered = Math.min(total, d.filter(v => v <= 3).length);
        }
        return {
            points: pts.length,
            median: r3(quantile(d, 0.5)),
            p95: r3(quantile(d, 0.95)),
            coverage: r3(total ? covered / total : 0),
            outliers: r3(pts.length ? d.filter(v => v > 3).length / pts.length : 0)
        };
    }

    function scoreMarkers(c, pts) {
        const tol = c.size / 2 + 0.5;
        const used = new Set();
        let tp = 0,
            err = 0;
        for (const t of c.truth) {
            let best = -1,
                bd = Infinity;
            pts.forEach((p, k) => {
                const dd = Math.hypot(p[0] - t[0], p[1] - t[1]);
                if (!used.has(k) && dd <= tol && dd < bd) {
                    best = k;
                    bd = dd;
                }
            });
            if (best >= 0) {
                used.add(best);
                tp++;
                err += bd;
            }
        }
        const prec = pts.length ? tp / pts.length : 0,
            rec = tp / c.truth.length;
        return {
            points: pts.length,
            f1: r3(prec + rec ? 2 * prec * rec / (prec + rec) : 0),
            error: r3(tp ? err / tp : NaN)
        };
    }

    // the marker groups of the color (wpd.markerShapes), as point lists
    function extractShapes(c, imageData) {
        const ad = autoDetection(c, imageData);
        return wpd.markerShapes.find(ad.binaryData, W, H).groups.map(g => g.markers.map(m => [m.x, m.y]));
    }

    // each truth series gets the group with the most markers on it (the
    // best assignment overall) and is scored as markers against it: F1 and
    // error averaged over the series; found/missed/extra groups
    function scoreShapes(c, groups) {
        const on = c.truth.map(t => groups.map(g => scoreMarkers({
            size: c.size,
            truth: t
        }, g)));
        let best = null;
        (function assign(k, taken, total, pick) {
            if (k === c.truth.length) {
                if (best == null || total > best.total) {
                    best = {
                        total: total,
                        pick: pick.slice()
                    };
                }
                return;
            }
            assign(k + 1, taken, total, pick.concat([-1]));
            groups.forEach((g, j) => {
                if (!taken.has(j) && on[k][j].f1 > 0) {
                    taken.add(j);
                    assign(k + 1, taken, total + on[k][j].f1, pick.concat([j]));
                    taken.delete(j);
                }
            });
        })(0, new Set(), 0, []);
        let f1 = 0,
            err = 0,
            ne = 0;
        best.pick.forEach((j, k) => {
            if (j >= 0) {
                f1 += on[k][j].f1;
                if (isFinite(on[k][j].error)) {
                    err += on[k][j].error;
                    ne++;
                }
            }
        });
        const found = best.pick.filter(j => j >= 0).length;
        return {
            points: groups.reduce((n, g) => n + g.length, 0),
            f1: r3(f1 / c.truth.length),
            error: r3(ne ? err / ne : NaN),
            found: found,
            missed: c.truth.length - found,
            extra: groups.length - found
        };
    }

    function scoreBars(c, pts) {
        let found = 0,
            worst = 0;
        const used = new Set();
        for (const [x, v] of c.truth) {
            const k = pts.findIndex((p, j) => !used.has(j) && Math.abs(p[0] - x) <= 10);
            if (k >= 0) {
                used.add(k);
                found++;
                // relative error (of at least 10 units, so an empty bin counts)
                worst = Math.max(worst, Math.abs(pts[k][1] - v) / Math.max(10, Math.abs(v)));
            }
        }
        return {
            points: pts.length,
            found: found,
            missed: c.truth.length - found,
            extra: pts.length - found,
            error: r3(worst)
        };
    }

    // series found/missed/extra (by color), bars per series, worst relative
    // error of the values (segments for stack layers), and whether the
    // category slots line up across series
    function scoreMultiBars(c, series) {
        const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 30;
        let found = 0,
            worst = 0,
            barsOK = true;
        const used = new Set();
        const slotsBy = [];
        for (const [color, bars] of c.truth) {
            const rgb = hex(color);
            const k = series.findIndex((s, j) => !used.has(j) && near(s.color, rgb));
            if (k < 0) {
                barsOK = false;
                continue;
            }
            used.add(k);
            found++;
            const rows = series[k].rows.slice().sort((a, b) => a.x - b.x);
            if (rows.length !== bars.length) {
                barsOK = false;
            }
            bars.forEach(([, v], i) => {
                if (rows[i]) {
                    worst = Math.max(worst, Math.abs(rows[i].value - v) / Math.max(10, Math.abs(v)));
                }
            });
            slotsBy.push(rows.map(r => r.slot));
        }
        const slotsAgree = slotsBy.every(sl => JSON.stringify(sl) === JSON.stringify(slotsBy[0]));
        return {
            points: series.reduce((n, s) => n + s.rows.length, 0),
            found: found,
            missed: c.truth.length - found,
            extra: series.length - found,
            error: r3(worst),
            slots: slotsAgree && barsOK ? 1 : 0
        };
    }

    // heatmap cells [{x, y, value}] with the color bar set from two ticks,
    // or found with its ticks and given the values of the outermost labeled
    // ones (no mask: the region is found)
    function extractHeatmap(c, imageData) {
        const ad = new wpd.AutoDetectionData();
        ad.imageWidth = W;
        ad.imageHeight = H;
        const ds = new wpd.Dataset();
        const algo = new wpd.HeatmapAlgo();
        let bar = c.bar;
        if (c.find) {
            const found = wpd.heatmapFinder.findColorBar(imageData);
            if (found == null || found.p1 == null) {
                return [];
            }
            bar = {
                p1: found.p1,
                p2: found.p2,
                v1: c.values[0],
                v2: c.values[1]
            };
        }
        algo.setColorBar(bar);
        algo.run(ad, ds, xyAxes(), imageData);
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            out.push({
                x: p.x,
                y: p.y,
                value: p.metadata.value
            });
        }
        return out;
    }

    // cells found/missed/extra (a found cell within half a cell of the
    // truth's center), worst value error relative to the value range
    function scoreHeatmap(c, cells) {
        const used = new Set();
        let found = 0,
            worst = 0;
        for (const t of c.truth) {
            const k = cells.findIndex((p, j) => !used.has(j) && Math.hypot(p.x - t.x, p.y - t.y) < c.cell / 2);
            if (k < 0) {
                continue;
            }
            used.add(k);
            found++;
            const v = c.vmin + t.t * (c.vmax - c.vmin);
            worst = Math.max(worst, Math.abs(cells[k].value - v) / (c.vmax - c.vmin));
        }
        return {
            points: cells.length,
            found: found,
            missed: c.truth.length - found,
            extra: cells.length - found,
            error: r3(worst)
        };
    }

    // pie wedges [{start (degrees clockwise from the top), percent}] from
    // exact Center and Start points
    function extractPie(c, imageData) {
        const cal = calibration([
            [PIE.cx, PIE.cy, 0, 0],
            [PIE.cx, PIE.cy - PIE.R, 0, 0]
        ]);
        cal.labels = ['Center', 'Start'];
        cal.maxPointCount = 2;
        const axes = new wpd.PieAxes();
        axes.calibrate(cal, true, {
            ratio: 1,
            tilt: 0,
            inner: c.hole
        });
        const ds = new wpd.Dataset();
        new wpd.PieWedgesAlgo().run({}, ds, axes, imageData);
        return axes.wedgesOf(ds);
    }

    // wedges found/missed/extra (a boundary within 2° of the truth's),
    // worst percent error of the found wedges (percentage points)
    function scorePie(c, wedges) {
        const used = new Set();
        let found = 0,
            worst = 0,
            start = 0;
        for (const f of c.truth) {
            const k = wedges.findIndex((w, j) => !used.has(j) &&
                Math.abs(((w.start - start + 540) % 360) - 180) < 2);
            if (k >= 0) {
                used.add(k);
                found++;
                worst = Math.max(worst, Math.abs(wedges[k].percent - 100 * f));
            }
            start += 360 * f;
        }
        return {
            points: wedges.length,
            found: found,
            missed: c.truth.length - found,
            extra: wedges.length - found,
            error: r3(worst)
        };
    }

    // radar vertices [[spoke (1..n), value]] from exact Center and Tip
    function extractRadar(c, imageData) {
        const axes = new wpd.RadarAxes();
        axes.calibrate(calibration([
            [RADAR.cx, RADAR.cy, 0, 0],
            [...radarPt(0, 1), 0, 0]
        ]), {
            spokes: RADAR.n,
            min: 0,
            max: 100
        });
        const ad = autoDetection(c, imageData, true);
        const ds = new wpd.Dataset();
        new wpd.RadarAlgo().run(ad, ds, axes, imageData);
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            out.push(axes.pixelToData(p.x, p.y));
        }
        return out;
    }

    // spokes found/missed/extra, worst value error relative to the range
    function scoreRadar(c, pts) {
        const used = new Set();
        let found = 0,
            worst = 0;
        c.truth.forEach((v, k) => {
            const j = pts.findIndex((p, i) => !used.has(i) && p[0] === k + 1);
            if (j >= 0) {
                used.add(j);
                found++;
                worst = Math.max(worst, Math.abs(pts[j][1] - v) / 100);
            }
        });
        return {
            points: pts.length,
            found: found,
            missed: c.truth.length - found,
            extra: pts.length - found,
            error: r3(worst)
        };
    }

    // the curve tracker's tracks (points [x, y], image px) over the series
    // color's mask
    function extractTracks(c, imageData) {
        const ad = autoDetection(c, imageData);
        return wpd.curveTracker.track(ad.binaryData, W, H, {
            box: {
                x0: F.x0 + 3,
                x1: F.x1 - 2
            }
        }).map(t => t.points.map(p => [p[0], p[1]]));
    }

    // each truth curve gets the track with the most points on it (the
    // best assignment overall); its points are scored against that curve
    // only (so a swap at a crossing shows): median/p95 distance, coverage,
    // outliers; found/missed/extra tracks
    function scoreTracks(c, tracks, allowed) {
        const on = c.truth.map((poly, k) => tracks.map(t => allowed && !allowed(k, t) ? 0 : t.filter(p => distTo(p, poly) <= 3).length));
        let best = null;
        (function assign(k, taken, total, pick) {
            if (k === c.truth.length) {
                if (best == null || total > best.total) {
                    best = {
                        total: total,
                        pick: pick.slice()
                    };
                }
                return;
            }
            // or none for this curve
            assign(k + 1, taken, total, pick.concat([-1]));
            tracks.forEach((t, j) => {
                if (!taken.has(j) && on[k][j] > 0) {
                    taken.add(j);
                    assign(k + 1, taken, total + on[k][j], pick.concat([j]));
                    taken.delete(j);
                }
            });
        })(0, new Set(), 0, []);
        const d = [];
        let covered = 0,
            total = 0;
        c.truth.forEach((poly, k) => {
            const t = best.pick[k] >= 0 ? tracks[best.pick[k]] : [];
            t.forEach(p => d.push(distTo(p, poly)));
            let last = null;
            for (const q of poly) {
                if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 2) {
                    continue;
                }
                last = q;
                total++;
                if (t.some(p => Math.hypot(p[0] - q[0], p[1] - q[1]) <= 6)) {
                    covered++;
                }
            }
        });
        const found = best.pick.filter(j => j >= 0).length;
        return {
            points: tracks.reduce((n, t) => n + t.length, 0),
            median: r3(quantile(d, 0.5)),
            p95: r3(quantile(d, 0.95)),
            coverage: r3(total ? covered / total : 0),
            outliers: r3(d.length ? d.filter(v => v > 3).length / d.length : 0),
            found: found,
            missed: c.truth.length - found,
            extra: tracks.length - found
        };
    }

    // the lines of the color by dash pattern (wpd.lineStyles): one point
    // list per line, with its pattern
    function extractStyles(c, imageData) {
        const ad = autoDetection(c, imageData);
        const out = [];
        for (const g of wpd.lineStyles.find(ad.binaryData, W, H, {
                xStep: 2,
                imageData: imageData,
                color: hex(c.color),
                distance: c.distance
            }).groups) {
            for (const cv of g.curves) {
                const pts = cv.points.map(p => [p[0], p[1]]);
                pts.style = g.style;
                out.push(pts);
            }
        }
        return out;
    }

    // as the tracker's, but a truth line only takes a line of its pattern
    function scoreStyles(c, lines) {
        return scoreTracks(c, lines, (k, t) => t.style === c.styles[k]);
    }

    function extractBoxes(c, imageData) {
        return wpd.boxFinder.findAll(imageData, {
            dir: 'y',
            area: {
                x0: F.x0 + 2,
                y0: F.y0 + 2,
                x1: F.x1 - 2,
                y1: F.y1 - 2
            }
        });
    }

    // boxes found/missed/extra (by center), worst error (px) of the
    // quartiles, median and whisker ends of the found ones
    function scoreBoxes(c, boxes) {
        const used = new Set();
        let found = 0,
            worst = 0;
        for (const b of c.truth) {
            const k = boxes.findIndex((f, j) => !used.has(j) && Math.abs(f.edges[0].x - b.c) < b.half);
            if (k < 0) {
                continue;
            }
            used.add(k);
            found++;
            const f = boxes[k];
            const got = [f.edges[0], f.edges[1], f.median, f.whiskers[0], f.whiskers[1]];
            [b.q3, b.q1, b.med, b.hi, b.lo].forEach((v, i) => {
                // a part not found counts as 99 px off
                worst = Math.max(worst, got[i] ? Math.abs(got[i].y - v) : 99);
            });
        }
        return {
            points: boxes.length,
            found: found,
            missed: c.truth.length - found,
            extra: boxes.length - found,
            error: r3(worst)
        };
    }

    // the error bar at each marker, clicked at its center
    function extractErrorBars(c, imageData) {
        return c.truth.map(p => wpd.errorBarFinder.find(imageData, p.x, p.y, {
            dir: 'y'
        }));
    }

    // error bars found/missed, worst error (px) of their ends
    function scoreErrorBars(c, found) {
        let n = 0,
            worst = 0;
        c.truth.forEach((p, k) => {
            const r = found[k];
            if (r == null) {
                return;
            }
            n++;
            worst = Math.max(worst, Math.abs(r.ends[0].y - (p.y - p.hi)), Math.abs(r.ends[1].y - (p.y + p.lo)));
        });
        return {
            points: n,
            found: n,
            missed: c.truth.length - n,
            error: r3(worst)
        };
    }

    // grid removal as a user's one click: everything automatic
    function removeGrid(c, imageData) {
        return wpd.gridRemoval.remove(imageData).image;
    }

    function scoreGrid(c, result) {
        const withGrid = image(c),
            clean = rendered(c, 'clean'),
            blank = rendered(c, 'blank');
        const dist = (a, b, k) => Math.sqrt((a[k] - b[k]) ** 2 + (a[k + 1] - b[k + 1]) ** 2 + (a[k + 2] - b[k + 2]) ** 2);
        let gridInk = 0,
            gridLeft = 0,
            dataInk = 0,
            dataChanged = 0;
        for (let k = 0; k < W * H * 4; k += 4) {
            const g = dist(withGrid.data, clean.data, k);
            if (g > 8) {
                gridInk += g;
                gridLeft += Math.min(g, dist(result.data, clean.data, k));
            }
            const ink = dist(clean.data, blank.data, k);
            if (ink > 40) {
                dataInk += ink;
                dataChanged += Math.min(ink, dist(result.data, clean.data, k));
            }
        }
        const out = {
            left: r3(gridInk ? gridLeft / gridInk : 0),
            damage: r3(dataInk ? dataChanged / dataInk : 0)
        };
        if (c.curve) {
            Object.assign(out, scoreCurve(c, extract(c, result)));
        }
        return out;
    }

    // per kind: [extract(c, imageData), score(c, extracted)]
    const KINDS = {
        curve: [extract, scoreCurve],
        markers: [extract, scoreMarkers],
        shapes: [extractShapes, scoreShapes],
        styles: [extractStyles, scoreStyles],
        bars: [extract, scoreBars],
        multibars: [extract, scoreMultiBars],
        heatmap: [extractHeatmap, scoreHeatmap],
        pie: [extractPie, scorePie],
        radar: [extractRadar, scoreRadar],
        tracker: [extractTracks, scoreTracks],
        boxes: [extractBoxes, scoreBoxes],
        errorbars: [extractErrorBars, scoreErrorBars],
        grid: [removeGrid, scoreGrid]
    };

    function runCase(c) {
        const [run, score] = KINDS[c.kind];
        return Object.assign({
            name: c.name
        }, score(c, run(c, image(c))));
    }

    function runAll() {
        return CASES.map(runCase);
    }

    // Compare results with a baseline: [{name, metric, baseline, now}] of
    // the metrics that got worse beyond the tolerances.
    const WORSE = {
        median: (b, n) => n > b * 1.1 + 0.1,
        p95: (b, n) => n > b * 1.1 + 0.3,
        coverage: (b, n) => n < b - 0.02,
        outliers: (b, n) => n > b + 0.02,
        f1: (b, n) => n < b - 0.02,
        error: (b, n) => n > b * 1.1 + 0.05,
        missed: (b, n) => n > b,
        extra: (b, n) => n > b,
        slots: (b, n) => n < b,
        left: (b, n) => n > b + 0.02,
        damage: (b, n) => n > b + 0.02
    };

    function compare(baseline, results) {
        const worse = [];
        for (const r of results) {
            const b = baseline[r.name];
            if (b == null) {
                continue;
            }
            for (const k in WORSE) {
                if (r[k] == null || b[k] == null) {
                    continue;
                }
                const bv = b[k] === null || Number.isNaN(b[k]) ? NaN : b[k];
                if (isFinite(bv) && (!isFinite(r[k]) || WORSE[k](bv, r[k]))) {
                    worse.push({
                        name: r.name,
                        metric: k,
                        baseline: bv,
                        now: r[k]
                    });
                }
            }
        }
        return worse;
    }

    return {
        CASES: CASES,
        runCase: runCase,
        runAll: runAll,
        compare: compare,
        // for debugging a case
        helpers: {
            barAxes: barAxes,
            plotMask: plotMask,
            extract: extract
        },
        size: {
            width: W,
            height: H
        }
    };
})();
