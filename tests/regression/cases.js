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
//   bars:    found / missed / extra bars, worst relative value error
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

    // ------------------------------------------------------------ running

    function calibration(points) {
        const cal = new wpd.Calibration(2);
        for (const [x, y, dx, dy] of points) {
            cal.addPoint(x, y, dx, dy);
        }
        return cal;
    }

    function xyAxes() {
        const axes = new wpd.XYAxes();
        axes.calibrate(calibration([
            [px(0), py(0), '0', '0'],
            [px(10), py(0), '10', '0'],
            [px(0), py(0), '0', '0'],
            [px(0), py(100), '0', '100']
        ]), false, false, true);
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
        const axes = c.kind === 'bars' ? barAxes(c.base) : xyAxes();
        const ad = new wpd.AutoDetectionData();
        ad.fgColor = hex(c.color);
        ad.colorDistance = c.distance;
        ad.imageWidth = W;
        ad.imageHeight = H;
        ad.setMask(plotMask());
        ad.generateBinaryData(imageData);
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

    function runCase(c) {
        const pts = extract(c, image(c));
        const m = c.kind === 'curve' ? scoreCurve(c, pts) : c.kind === 'markers' ? scoreMarkers(c, pts) :
            c.kind === 'multibars' ? scoreMultiBars(c, pts) : scoreBars(c, pts);
        return Object.assign({
            name: c.name
        }, m);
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
        slots: (b, n) => n < b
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
