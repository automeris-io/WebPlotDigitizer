#!/usr/bin/env node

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

// Regenerate the example projects in projects/: draw each chart on a canvas,
// then calibrate and digitize it in the built app (the same steps as in the
// UI, including automatic extraction) and save it as a project file.
//
//   npm run build && node scripts/make_example_projects.js
//
// Uses Playwright's Chromium (or Chrome with WPD_E2E_BROWSER=chrome).

const path = require('node:path');
const fs = require('node:fs');
const {
    chromium
} = require('@playwright/test');
const {
    createServer
} = require('../server.js');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'projects');

const PALETTE = {
    blue: [31, 119, 180],
    orange: [230, 97, 0],
    green: [44, 160, 44],
    bar: [70, 130, 180],
};

// ---------------------------------------------------------------------------
// The examples. `draw` and `digitize` run in the page; `geom` is shared by
// both so the calibration points sit exactly on the drawn axes.

const lineChart = {
    file: 'example_line_chart',
    width: 1000,
    height: 680,
    geom: {
        left: 100,
        top: 80,
        right: 940,
        bottom: 600,
        xMax: 10,
        yMax: 1.6,
        legend: [690, 420, 930, 590],
        palette: PALETTE,
        // "measured" points of the underdamped response
        measured: [
            [0.5, 0.31],
            [1.5, 1.11],
            [2.5, 1.12],
            [3.5, 0.84],
            [4.5, 1.01],
            [5.5, 1.07],
            [6.5, 0.97],
            [7.5, 0.99],
            [8.5, 1.02],
            [9.5, 0.98]
        ],
    },
    draw: (ctx, w, h, g) => {
        const X = (t) => g.left + t / g.xMax * (g.right - g.left);
        const Y = (v) => g.bottom - v / g.yMax * (g.bottom - g.top);
        const rgb = (c) => `rgb(${c.join(',')})`;
        ctx.font = '15px Helvetica, Arial, sans-serif';
        // grid
        ctx.strokeStyle = '#dddddd';
        ctx.lineWidth = 1;
        for (let t = 0; t <= 10; t++) {
            ctx.beginPath();
            ctx.moveTo(X(t), g.top);
            ctx.lineTo(X(t), g.bottom);
            ctx.stroke();
        }
        for (let v = 0; v <= 1.6001; v += 0.2) {
            ctx.beginPath();
            ctx.moveTo(g.left, Y(v));
            ctx.lineTo(g.right, Y(v));
            ctx.stroke();
        }
        // ticks and labels
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (let t = 0; t <= 10; t++) {
            ctx.beginPath();
            ctx.moveTo(X(t), g.bottom);
            ctx.lineTo(X(t), g.bottom + 6);
            ctx.stroke();
            ctx.fillText(String(t), X(t), g.bottom + 10);
        }
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (let i = 0; i <= 8; i++) {
            const v = i * 0.2;
            ctx.beginPath();
            ctx.moveTo(g.left - 6, Y(v));
            ctx.lineTo(g.left, Y(v));
            ctx.stroke();
            ctx.fillText(v.toFixed(1), g.left - 10, Y(v));
        }
        // curves
        const curve = (f, color) => {
            ctx.strokeStyle = rgb(color);
            ctx.lineWidth = 3;
            ctx.beginPath();
            for (let i = 0; i <= 500; i++) {
                const t = i / 50;
                i === 0 ? ctx.moveTo(X(t), Y(f(t))) : ctx.lineTo(X(t), Y(f(t)));
            }
            ctx.stroke();
        };
        curve((t) => 1 - Math.exp(-t / 1.5), g.palette.blue);
        curve((t) => 1 - Math.exp(-0.5 * t) * (Math.cos(2 * t) + 0.25 * Math.sin(2 * t)), g.palette.orange);
        // measured points
        ctx.fillStyle = rgb(g.palette.green);
        for (const [t, v] of g.measured) {
            ctx.beginPath();
            ctx.arc(X(t), Y(v), 6, 0, 2 * Math.PI);
            ctx.fill();
        }
        // frame
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(g.left, g.top, g.right - g.left, g.bottom - g.top);
        // legend
        const [lx0, ly0, lx1, ly1] = g.legend;
        ctx.fillStyle = '#fff';
        ctx.fillRect(lx0, ly0, lx1 - lx0, ly1 - ly0);
        ctx.strokeStyle = '#999';
        ctx.lineWidth = 1;
        ctx.strokeRect(lx0, ly0, lx1 - lx0, ly1 - ly0);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#000';
        const entries = [
            ['Overdamped', g.palette.blue, 'line'],
            ['Underdamped', g.palette.orange, 'line'],
            ['Measured', g.palette.green, 'dot']
        ];
        entries.forEach(([label, color, kind], i) => {
            const y = ly0 + 30 + i * 50;
            if (kind === 'line') {
                ctx.strokeStyle = rgb(color);
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.moveTo(lx0 + 15, y);
                ctx.lineTo(lx0 + 60, y);
                ctx.stroke();
            } else {
                ctx.fillStyle = rgb(color);
                ctx.beginPath();
                ctx.arc(lx0 + 37, y, 6, 0, 2 * Math.PI);
                ctx.fill();
            }
            ctx.fillStyle = '#000';
            ctx.fillText(label, lx0 + 75, y);
        });
        // titles
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.font = 'bold 20px Helvetica, Arial, sans-serif';
        ctx.fillText('Step Response of a Second-Order System', (g.left + g.right) / 2, 45);
        ctx.font = '16px Helvetica, Arial, sans-serif';
        ctx.fillText('Time (s)', (g.left + g.right) / 2, g.bottom + 60);
        ctx.save();
        ctx.translate(35, (g.top + g.bottom) / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('Output (normalized)', 0, 0);
        ctx.restore();
    },
    digitize: (g, h) => {
        const X = (t) => g.left + t / g.xMax * (g.right - g.left);
        const Y = (v) => g.bottom - v / g.yMax * (g.bottom - g.top);
        const axes = h.xyAxes('Step Response', [
            [X(0), g.bottom, 0, 0],
            [X(10), g.bottom, 10, 0],
            [g.left, Y(0), 0, 0],
            [g.left, Y(1.6), 0, 1.6]
        ]);
        // inside the plot box, without the legend
        const [lx0, ly0, lx1, ly1] = g.legend;
        const plotArea = (x, y) => x > g.left + 2 && x < g.right - 2 && y > g.top + 2 && y < g.bottom - 2 &&
            !(x >= lx0 - 2 && x <= lx1 + 2 && y >= ly0 - 2 && y <= ly1 + 2);
        h.autoExtract(h.dataset('Overdamped', axes, g.palette.blue), g.palette.blue, plotArea, 8);
        h.autoExtract(h.dataset('Underdamped', axes, g.palette.orange), g.palette.orange, plotArea, 8);
        const measured = h.dataset('Measured', axes, g.palette.green);
        for (const [t, v] of g.measured) {
            measured.addPixel(X(t), Y(v));
        }
    },
};

const barChart = {
    file: 'example_bar_chart',
    width: 900,
    height: 620,
    geom: {
        left: 90,
        top: 80,
        right: 870,
        bottom: 520,
        yMax: 120,
        months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
        values: [104.2, 86.5, 79.8, 45.1, 27.6, 9.4, 2.1, 3.3, 11.7, 38.9, 71.2, 98.6],
        barColor: PALETTE.bar,
    },
    draw: (ctx, w, h, g) => {
        const Y = (v) => g.bottom - v / g.yMax * (g.bottom - g.top);
        const slot = (g.right - g.left) / g.months.length;
        ctx.font = '15px Helvetica, Arial, sans-serif';
        ctx.strokeStyle = '#dddddd';
        ctx.lineWidth = 1;
        ctx.fillStyle = '#000';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (let v = 0; v <= g.yMax; v += 20) {
            ctx.beginPath();
            ctx.moveTo(g.left, Y(v));
            ctx.lineTo(g.right, Y(v));
            ctx.stroke();
            ctx.fillText(String(v), g.left - 10, Y(v));
        }
        ctx.fillStyle = `rgb(${g.barColor.join(',')})`;
        g.values.forEach((v, i) => {
            const cx = g.left + slot * (i + 0.5);
            ctx.fillRect(cx - 22, Y(v), 44, g.bottom - Y(v));
        });
        ctx.fillStyle = '#000';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        g.months.forEach((m, i) => ctx.fillText(m, g.left + slot * (i + 0.5), g.bottom + 10));
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(g.left, g.top);
        ctx.lineTo(g.left, g.bottom);
        ctx.lineTo(g.right, g.bottom);
        ctx.stroke();
        ctx.textBaseline = 'alphabetic';
        ctx.font = 'bold 20px Helvetica, Arial, sans-serif';
        ctx.fillText('Average Monthly Rainfall', (g.left + g.right) / 2, 45);
        ctx.font = '16px Helvetica, Arial, sans-serif';
        ctx.fillText('Month', (g.left + g.right) / 2, g.bottom + 65);
        ctx.save();
        ctx.translate(30, (g.top + g.bottom) / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('Rainfall (mm)', 0, 0);
        ctx.restore();
    },
    digitize: (g, h) => {
        const Y = (v) => g.bottom - v / g.yMax * (g.bottom - g.top);
        const slot = (g.right - g.left) / g.months.length;
        const axes = h.barAxes('Rainfall', [
            [g.left, Y(0), 0],
            [g.left, Y(120), 120]
        ]);
        const ds = h.dataset('Rainfall (mm)', axes, [200, 0, 0]);
        ds.setMetadataKeys(['label']);
        g.values.forEach((v, i) => {
            ds.addPixel(g.left + slot * (i + 0.5), Y(v), {
                label: g.months[i]
            });
        });
    },
};

const polarChart = {
    file: 'example_polar_chart',
    width: 800,
    height: 820,
    geom: {
        cx: 400,
        cy: 430,
        radius: 320, // pixels for r = 1
        color: PALETTE.blue,
    },
    draw: (ctx, w, h, g) => {
        const P = (r, deg) => [g.cx + r * g.radius * Math.cos(deg * Math.PI / 180),
            g.cy - r * g.radius * Math.sin(deg * Math.PI / 180)
        ];
        ctx.font = '15px Helvetica, Arial, sans-serif';
        ctx.strokeStyle = '#cccccc';
        ctx.lineWidth = 1;
        for (let r = 0.2; r <= 1.0001; r += 0.2) {
            ctx.beginPath();
            ctx.arc(g.cx, g.cy, r * g.radius, 0, 2 * Math.PI);
            ctx.stroke();
        }
        ctx.fillStyle = '#000';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let deg = 0; deg < 360; deg += 30) {
            const [x, y] = P(1, deg);
            ctx.strokeStyle = '#cccccc';
            ctx.beginPath();
            ctx.moveTo(g.cx, g.cy);
            ctx.lineTo(x, y);
            ctx.stroke();
            const [lx, ly] = P(1.09, deg);
            ctx.fillText(deg + '°', lx, ly);
        }
        ctx.textAlign = 'left';
        for (let i = 1; i <= 5; i++) {
            const r = i * 0.2;
            const [x, y] = P(r, 75);
            ctx.fillText(r.toFixed(1), x + 4, y);
        }
        ctx.strokeStyle = `rgb(${g.color.join(',')})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i <= 720; i++) {
            const deg = i / 2;
            const t = deg * Math.PI / 180;
            const r = 0.15 + 0.85 * Math.pow(Math.cos(t), 2) * (deg < 90 || deg > 270 ? 1 : 0.6);
            const [x, y] = P(r, deg);
            i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.fillStyle = '#000';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.font = 'bold 20px Helvetica, Arial, sans-serif';
        ctx.fillText('Antenna Radiation Pattern (relative gain)', g.cx, 45);
    },
    digitize: (g, h) => {
        const axes = h.polarAxes('Radiation Pattern', [
            [g.cx, g.cy, 0, 0],
            // P1 and P2 at different radii
            [g.cx + 0.2 * g.radius, g.cy, 0.2, 0],
            [g.cx, g.cy - g.radius, 1, 90]
        ]);
        // everything inside the r = 1 circle
        const inside = (x, y) => Math.hypot(x - g.cx, y - g.cy) < g.radius - 2;
        h.autoExtract(h.dataset('Gain', axes, g.color), g.color, inside, 6);
    },
};

const EXAMPLES = [lineChart, barChart, polarChart];

// ---------------------------------------------------------------------------
// Runs in the page: helpers that do what the calibration, dataset and
// automatic extraction steps of the UI do.

function pageHelpers() {
    const plotData = wpd.appData.getPlotData();
    const fileManager = wpd.appData.getFileManager();

    function addAxes(axes, name) {
        axes.name = name;
        plotData.addAxes(axes);
        fileManager.addAxesToCurrentFile([axes]);
        return axes;
    }

    function calibration(spec, points, asText = true) {
        const cal = new wpd.Calibration(2);
        cal.labels = spec.labels;
        cal.labelPositions = spec.labelPositions;
        // values as the sidebars pass them: text for XY and bar axes (parsed
        // later), numbers for polar axes
        for (const [px, py, dx, dy] of points) {
            cal.addPoint(px, py, asText ? String(dx) : dx, asText ? String(dy) : dy);
        }
        return cal;
    }

    return {
        xyAxes(name, points) {
            const axes = new wpd.XYAxes();
            if (!axes.calibrate(calibration({
                    labels: ['X1', 'X2', 'Y1', 'Y2'],
                    labelPositions: ['N', 'N', 'E', 'E']
                }, points), false, false, false)) {
                throw new Error('XY calibration failed');
            }
            return addAxes(axes, name);
        },
        barAxes(name, points) {
            const axes = new wpd.BarAxes();
            if (!axes.calibrate(calibration({
                    labels: ['P1', 'P2'],
                    labelPositions: ['S', 'S']
                }, points.map(([px, py, v]) => [px, py, 0, v])), false, false)) {
                throw new Error('bar calibration failed');
            }
            return addAxes(axes, name);
        },
        polarAxes(name, points) {
            const axes = new wpd.PolarAxes();
            if (!axes.calibrate(calibration({
                    labels: ['Origin', 'P1', 'P2'],
                    labelPositions: ['E', 'S', 'S']
                }, points, false), true, false, false)) {
                throw new Error('polar calibration failed');
            }
            return addAxes(axes, name);
        },
        dataset(name, axes, color) {
            const ds = new wpd.Dataset();
            ds.name = name;
            ds.colorRGB = new wpd.Color(color[0], color[1], color[2]);
            plotData.addDataset(ds);
            plotData.setAxesForDataset(ds, axes);
            fileManager.addDatasetsToCurrentFile([ds]);
            return ds;
        },
        // Averaging window extraction of `color` inside a mask, as with the
        // box/pen mask and "Run" in the automatic extraction sidebar.
        autoExtract(ds, color, inMask, step) {
            const size = wpd.graphicsWidget.getImageSize();
            const ctx = wpd.graphicsWidget.getAllContexts();
            const imageData = ctx.oriImageCtx.getImageData(0, 0, size.width, size.height);
            const mask = new Set();
            for (let y = 0; y < size.height; y++) {
                for (let x = 0; x < size.width; x++) {
                    if (inMask(x, y)) {
                        mask.add(y * size.width + x);
                    }
                }
            }
            const ad = plotData.getAutoDetectionDataForDataset(ds);
            ad.fgColor = color;
            ad.colorDistance = 60;
            ad.setMask(mask);
            ad.algorithm = new wpd.AveragingWindowAlgo();
            ad.algorithm.setParams({
                xStep: step,
                yStep: step
            });
            ad.imageWidth = size.width;
            ad.imageHeight = size.height;
            ad.generateBinaryData(imageData);
            ad.algorithm.run(ad, ds, plotData.getAxesForDataset(ds), imageData);
            if (ds.getCount() === 0) {
                throw new Error('automatic extraction found nothing for ' + ds.name);
            }
        },
    };
}

async function makeExample(page, baseURL, ex) {
    await page.goto(baseURL + 'index.html');
    await page.waitForFunction(() => window.wpd && wpd.appData && wpd.appData.getFileManager().getFiles().length > 0);

    const summary = await page.evaluate(async ([ex, helpersSrc]) => {
        const fn = (src) => new Function('return ' + src)();
        // draw the chart
        const canvas = document.createElement('canvas');
        canvas.width = ex.width;
        canvas.height = ex.height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, ex.width, ex.height);
        fn(ex.draw)(ctx, ex.width, ex.height, ex.geom);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        const file = new File([blob], ex.file + '.png', {
            type: 'image/png'
        });

        // load it as a new image
        wpd.popup.close('loadNewImage');
        wpd.imageManager.initializeFileManager([file]);
        wpd.appData.setPageManager(null);
        await wpd.imageManager.loadFromFile(file);
        wpd.popup.close('calibrate-axes-options');

        // calibrate and digitize
        fn(ex.digitize)(ex.geom, fn(helpersSrc)());
        wpd.tree.refresh();

        // save
        document.getElementById('project-name-input').value = ex.file;
        const project = await wpd.saveResume.buildProjectFile(ex.file);
        let bin = '';
        for (const b of project.bytes) {
            bin += String.fromCharCode(b);
        }
        const plotData = wpd.appData.getPlotData();
        return {
            fileName: project.fileName,
            b64: btoa(bin),
            datasets: plotData.getDatasets().map((ds) => `${ds.name}: ${ds.getCount()} points`),
        };
    }, [{
        ...ex,
        draw: ex.draw.toString(),
        digitize: ex.digitize.toString()
    }, pageHelpers.toString()]);

    const out = path.join(OUT_DIR, summary.fileName);
    fs.writeFileSync(out, Buffer.from(summary.b64, 'base64'));
    console.log(`${path.relative(ROOT, out)}: ${summary.datasets.join(', ')}`);
}

async function main() {
    fs.mkdirSync(OUT_DIR, {
        recursive: true
    });
    const server = createServer({
        host: '127.0.0.1',
        projectsDir: OUT_DIR,
        allowProjectWrites: false
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseURL = `http://localhost:${server.address().port}/`;

    const channel = process.env.WPD_E2E_BROWSER === 'chrome' ? 'chrome' : undefined;
    const browser = await chromium.launch({
        channel
    });
    try {
        const page = await browser.newPage();
        page.on('pageerror', (err) => {
            throw err;
        });
        page.on('dialog', (dialog) => dialog.accept());
        for (const ex of EXAMPLES) {
            await makeExample(page, baseURL, ex);
        }
    } finally {
        await browser.close();
        server.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
