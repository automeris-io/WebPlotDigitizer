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

// scripts/digitize/cli.js (the tool behind the /digitize skill): find the
// axes of a drawn chart, extract a line and markers, write a project and
// exports, and open that project in the app.

const fs = require('node:fs');
const path = require('node:path');
const {
    execFileSync
} = require('node:child_process');
const {
    test,
    expect,
    makeChart,
    CHART,
} = require('./helpers');

const ROOT = path.join(__dirname, '..', '..');
const CLI = path.join(ROOT, 'scripts', 'digitize', 'cli.js');
const writableURL = process.env.WPD_E2E_WRITABLE_URL;
const writableDir = process.env.WPD_E2E_WRITABLE_DIR;

function cli(...args) {
    return execFileSync(process.execPath, [CLI, ...args], {
        cwd: ROOT,
        encoding: 'utf8'
    });
}

const MARKERS = [
    [1, 20],
    [3, 45],
    [5, 60],
    [7, 52],
    [9, 80]
];

test('the digitize tool calibrates, extracts and writes a project the app opens', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize');
    fs.mkdirSync(dir, {
        recursive: true
    });

    // a blue line y = 10 x and red square markers on the standard test chart
    await page.goto('/index.html');
    const png = await makeChart(page, `(ctx) => {
        const P = ${CHART.toPixel.toString()};
        ctx.strokeStyle = 'rgb(0,0,255)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(...P(0, 0));
        ctx.lineTo(...P(10, 100));
        ctx.stroke();
        ctx.fillStyle = 'rgb(255,0,0)';
        for (const [x, y] of ${JSON.stringify(MARKERS)}) {
            const [px, py] = P(x, y);
            ctx.fillRect(px - 5, py - 5, 10, 10);
        }
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);

    // the plot frame: strokeRect(100, 100, 600, 400), 2 px wide
    // compact: one line per axis line
    const lines = cli('lines', image);
    expect(lines).toMatch(/^  y 500  x 99\.\.701  2 px dark$/m);
    expect(lines).toMatch(/^  x 100  y 99\.\.501  2 px dark$/m);
    // a long, nearly flat piece of data (2°) is left out
    const flat = path.join(dir, 'flat.png');
    fs.writeFileSync(flat, await makeChart(page, `(ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(150, 300);
        ctx.lineTo(650, 300 - 500 * Math.tan(2 * Math.PI / 180));
        ctx.stroke();
    }`));
    const flatLines = cli('lines', flat);
    expect(flatLines).toContain('(1 line(s) at another angle left out, likely data; --raw lists them)');
    expect(flatLines).toMatch(/^  y 500  x 99\.\.701  2 px dark$/m);
    expect(cli('lines', flat, '--raw')).toMatch(/"angle":-?2/);
    // --raw: every line as JSON
    const raw = cli('lines', image, '--raw');
    expect(raw).toMatch(/"y":500,"x0":99,"x1":701/);
    expect(raw).toMatch(/"x":100,"y0":99,"y1":501/);
    // colors: one line each
    const colors = cli('colors', image, '--box', '103,103,698,498');
    const colorLines = colors.trim().split('\n').slice(1);
    for (const l of colorLines) {
        expect(l).toMatch(/^  #[0-9a-f]{6}  rgb\(\d+,\d+,\d+\)  [\d.]+%( \(\+[\d.]+% edges\))?  distance \d+(  gray)?$/);
    }
    const rgbs = colorLines.map((l) => /rgb\((\d+),(\d+),(\d+)\)/.exec(l).slice(1).map(Number));
    const near = (c) => rgbs.some((q) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) < 40);
    expect(near([0, 0, 255]), colors).toBe(true);
    expect(near([255, 0, 0]), colors).toBe(true);
    expect(JSON.parse(cli('colors', image, '--json')).colors.length).toBeGreaterThan(1);

    const name = `e2e_digitize_${Date.now()}_${test.info().workerIndex}`;
    const spec = {
        name,
        images: ['chart.png'],
        axes: [{
            name: 'Chart',
            calibration: {
                x1: [100, 500, 0],
                x2: [700, 500, 10],
                y1: [100, 500, 0],
                y2: [100, 100, 100]
            },
            checks: [{
                px: [400, 500],
                x: 5
            }, {
                px: [100, 300],
                y: 50
            }]
        }],
        datasets: [{
            name: 'Line',
            axes: 'Chart',
            extract: {
                algorithm: 'averaging-window',
                color: '#0000ff',
                // a band along the line
                include: [{
                    band: [
                        [103, 497],
                        [698, 102]
                    ],
                    width: 14
                }],
                params: {
                    xStep: 5,
                    yStep: 5
                }
            }
        }, {
            name: 'Markers',
            axes: 'Chart',
            extract: {
                algorithm: 'blobs',
                color: '#ff0000',
                box: [103, 103, 698, 498],
                params: {
                    minDia: 5,
                    maxDia: 30
                }
            }
        }]
    };
    // a first run with a mistake, patched by --set; --quiet output
    const wrong = JSON.parse(JSON.stringify(spec));
    wrong.datasets[1].extract.params.maxDia = 3;
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(wrong));
    let quiet = cli('run', path.join(dir, 'spec.json'), '--quiet');
    expect(quiet).toMatch(/^  Markers \[axes Chart\]: 0 points$/m);
    expect(quiet).toContain('dataset "Markers": no points');
    quiet = cli('run', path.join(dir, 'spec.json'), '--quiet', '--set', 'datasets[Markers].extract.params.maxDia=30',
        '--set', 'axes[0].checks[1].y=50');
    expect(quiet).toContain('set datasets[Markers].extract.params.maxDia: 3 -> 30');
    expect(quiet).toMatch(/^  Markers \[axes Chart\]: 5 points$/m);
    expect(quiet).toContain('no warnings');
    expect(quiet.split('\n').length).toBeLessThan(10);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'spec.json'), 'utf8'))).toEqual(spec);

    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec));
    const out = cli('run', path.join(dir, 'spec.json'), '--project', '--projects-dir', writableDir,
        '--export', 'csv,xlsx');
    expect(out).toContain('2 checks, worst error 0% of axis');

    const results = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const line = results.datasets.find((d) => d.name === 'Line');
    expect(line.count).toBeGreaterThan(50);
    for (const [x, y] of line.rows) {
        // markers cover the line in places; elsewhere it is y = 10 x
        if (!MARKERS.some(([mx]) => Math.abs(mx - x) < 0.3)) {
            expect(Math.abs(y - 10 * x), `line at x=${x}`).toBeLessThan(1.5);
        }
    }
    const markers = results.datasets.find((d) => d.name === 'Markers');
    expect(markers.rows.map((r) => [+r[0].toFixed(1), Math.round(r[1])])).toEqual(MARKERS);
    expect(fs.existsSync(path.join(dir, 'overlay-chart.png'))).toBe(true);
    expect(fs.readFileSync(path.join(dir, name + '.csv'), 'utf8').split('\n')[0])
        .toMatch(/^Line,Line,Markers,Markers/);
    expect(fs.readFileSync(path.join(dir, name + '.xlsx')).subarray(0, 2).toString('latin1')).toBe('PK');

    // the project opens in the app with the same data
    const projectFile = path.join(writableDir, name + '.tar.gz');
    try {
        await page.goto(`${writableURL}/index.html?project=${name}.tar.gz`);
        await page.waitForFunction(() => window.wpd && wpd.appData.getPlotData().getDatasetCount() === 2);
        const counts = await page.evaluate(() => wpd.appData.getPlotData().getDatasets()
            .map((ds) => [ds.name, ds.getCount()]));
        expect(counts).toEqual([
            ['Line', line.count],
            ['Markers', 5]
        ]);
        // the extraction settings are saved with the dataset
        expect(await page.evaluate(() => {
            const pd = wpd.appData.getPlotData();
            return pd.getAutoDetectionDataForDataset(pd.getDatasets()[1]).algorithm instanceof wpd.BlobDetectorAlgo;
        })).toBe(true);
    } finally {
        fs.rmSync(projectFile, {
            force: true
        });
    }
});

test('probes (profile, pixels) and the markers algorithm on markers joined by a same-color line', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-markers');
    fs.mkdirSync(dir, {
        recursive: true
    });
    // red circles (10 px) joined by a red line: one blob, so blobs can't
    // separate them; a blue line y = 90 - 8 x crosses
    await page.goto('/index.html');
    const png = await makeChart(page, `(ctx) => {
        const P = ${CHART.toPixel.toString()};
        const M = ${JSON.stringify(MARKERS)};
        ctx.strokeStyle = 'rgb(255,0,0)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        M.forEach(([x, y], k) => k ? ctx.lineTo(...P(x, y)) : ctx.moveTo(...P(x, y)));
        ctx.stroke();
        ctx.fillStyle = 'rgb(255,0,0)';
        for (const [x, y] of M) {
            ctx.beginPath();
            ctx.arc(...P(x, y), 5, 0, 2 * Math.PI);
            ctx.fill();
        }
        ctx.strokeStyle = 'rgb(0,0,255)';
        ctx.beginPath();
        ctx.moveTo(...P(0, 90));
        ctx.lineTo(...P(10, 10));
        ctx.stroke();
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);

    // profile: the blue line crosses column x=400 (x = 5) at y = 50 -> py 300
    const prof = cli('profile', image, '--color', '#0000ff', '--x', '400,100000');
    const m = /^  x 400: (\d+)\.\.(\d+) \(([\d.]+), (\d+)\)$/m.exec(prof);
    expect(m, prof).not.toBeNull();
    expect(Math.abs(+m[3] - 300)).toBeLessThan(1);
    expect(+m[4]).toBeLessThanOrEqual(4);
    expect(prof.split('\n').filter((l) => l.startsWith('  x ')).length, 'columns off the image are left out').toBe(1);
    const rowProf = JSON.parse(cli('profile', image, '--color', '#ff0000', '--y', '420', '--json'));
    expect(rowProf.rows[0].runs.length).toBeGreaterThan(0);

    // pixels: a marker at (1, 20) -> px (160, 420), as characters
    const [mx, my] = CHART.toPixel(1, 20);
    const pix = cli('pixels', image, '--box', `${mx - 8},${my - 8},${mx + 9},${my + 9}`, '--color', '#ff0000');
    const rows = pix.trim().split('\n');
    expect(rows[0]).toMatch(/^'#' #ff0000 \(distance \d+\), '\+' edges, '\.' other$/);
    expect(rows[2].trim()).toMatch(/^\d{17}$/);
    const grid = rows.slice(3).map((r) => r.slice(7));
    expect(grid.length).toBe(17);
    expect(grid[8][8], 'the marker center').toBe('#');
    expect(grid[0][0]).toBe('.');
    expect(cli('pixels', image, '--box', '100,100,180,140')).toMatch(/^'\.' background, ':' blends\/other, a #/);
    expect(() => cli('pixels', image, '--box', '0,0,500,500')).toThrow(/too large/);

    const spec = {
        name: 'markers',
        images: ['chart.png'],
        axes: [{
            name: 'Chart',
            calibration: {
                x1: [100, 500, 0],
                x2: [700, 500, 10],
                y1: [100, 500, 0],
                y2: [100, 100, 100]
            }
        }],
        datasets: [{
            name: 'Circles',
            axes: 'Chart',
            extract: {
                algorithm: 'markers',
                color: '#ff0000',
                box: [103, 103, 698, 498],
                params: {
                    shape: 'circle',
                    size: 10
                }
            }
        }, {
            name: 'Seeded',
            axes: 'Chart',
            extract: {
                algorithm: 'markers',
                color: '#ff0000',
                box: [103, 103, 698, 498],
                params: {
                    seed: CHART.toPixel(9, 80),
                    threshold: 0.7
                }
            }
        }]
    };
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec));
    const out = cli('run', path.join(dir, 'spec.json'), '--quiet');
    expect(out).toMatch(/^  Circles \[axes Chart\]: 5 points$/m);
    const results = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const circles = results.datasets.find((d) => d.name === 'Circles');
    const sorted = circles.rows.map((r) => [+r[0], +r[1]]).sort((a, b) => a[0] - b[0]);
    sorted.forEach(([x, y], k) => {
        // 0.05 x units = 3 px, 0.5 y units = 2 px
        expect(Math.abs(x - MARKERS[k][0]), `x of marker ${k}`).toBeLessThan(0.02);
        expect(Math.abs(y - MARKERS[k][1]), `y of marker ${k}`).toBeLessThan(0.15);
    });
    // the seed marker is cut out of the line, so it only matches itself well
    const seeded = results.datasets.find((d) => d.name === 'Seeded');
    expect(seeded.count).toBeGreaterThanOrEqual(1);
    // a spec mistake is explained
    spec.datasets = [spec.datasets[0]];
    delete spec.datasets[0].extract.params.size;
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec));
    expect(() => cli('run', path.join(dir, 'spec.json'), '--quiet')).toThrow(/markers needs params.shape and params.size/);
});

test('stacked bars: a dataset per color keeps base and segment with its labels', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-stacked');
    fs.mkdirSync(dir, {
        recursive: true
    });
    // values 0..100 over py 500..100; three categories, two layers
    const STACK = [
        ['#4c72b0', [20, 30, 15]],
        ['#dd8452', [25, 10, 30]]
    ];
    await page.goto('/index.html');
    const png = await makeChart(page, `(ctx) => {
        const tops = [0, 0, 0];
        for (const [color, vals] of ${JSON.stringify(STACK)}) {
            ctx.fillStyle = color;
            vals.forEach((v, c) => {
                ctx.fillRect(170 + c * 180, 500 - 4 * (tops[c] + v), 80, 4 * v);
                tops[c] += v;
            });
        }
    }`);
    fs.writeFileSync(path.join(dir, 'chart.png'), png);
    const spec = {
        name: 'stacked',
        images: ['chart.png'],
        axes: [{
            name: 'Bars',
            type: 'bar',
            calibration: {
                p1: [100, 500, 0],
                p2: [100, 100, 100]
            }
        }],
        datasets: STACK.map(([color], k) => ({
            name: 'Layer ' + k,
            axes: 'Bars',
            extract: {
                algorithm: 'bars',
                color: color,
                box: [103, 103, 698, 498],
                labels: ['Q1', 'Q2', 'Q3']
            }
        }))
    };
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec));
    const out = cli('run', path.join(dir, 'spec.json'), '--quiet');
    expect(out).toMatch(/^  Layer 1 \[axes Bars\]: 3 points$/m);
    const results = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const [bottom, top] = results.datasets;
    expect(bottom.fields).toEqual(['Label', 'Value']);
    expect(bottom.rows.map((r) => r[0])).toEqual(['Q1', 'Q2', 'Q3']);
    expect(top.fields).toEqual(['Label', 'Value', 'Base', 'Segment']);
    top.rows.forEach((r, c) => {
        expect(r[0]).toBe(['Q1', 'Q2', 'Q3'][c]);
        expect(Math.abs(+r[2] - STACK[0][1][c]), `base ${c}`).toBeLessThan(0.05);
        expect(Math.abs(+r[3] - STACK[1][1][c]), `segment ${c}`).toBeLessThan(0.05);
    });
});

test('series: frame, legend, and what each color draws', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-series');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    const png = await makeChart(page, `(ctx) => {
        const P = ${CHART.toPixel.toString()};
        const curve = (f, color, width, dash) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.setLineDash(dash || []);
            ctx.beginPath();
            for (let x = 0; x <= 10; x += 0.05) {
                x ? ctx.lineTo(...P(x, f(x))) : ctx.moveTo(...P(x, f(x)));
            }
            ctx.stroke();
            ctx.setLineDash([]);
        };
        curve((x) => 20 + 6 * x, '#1f77b4', 2);
        curve((x) => 80 - 5 * x, '#ff7f0e', 2, [10, 6]);
        ctx.fillStyle = '#2ca02c';
        for (let x = 0.5; x < 10; x += 1) {
            ctx.beginPath();
            ctx.arc(...P(x, 50 + 15 * Math.sin(x)), 4, 0, 2 * Math.PI);
            ctx.fill();
        }
        curve((x) => 10 + 0.8 * x * x, '#d62728', 2);
        ctx.fillStyle = '#d62728';
        for (let x = 1; x < 10; x += 2) {
            const [px, py] = P(x, 10 + 0.8 * x * x);
            ctx.fillRect(px - 5, py - 5, 10, 10);
        }
        // the legend, outside the plot on the right, and a title
        ctx.font = '14px sans-serif';
        const entries = [['#1f77b4', 'Linear'], ['#ff7f0e', 'Falling'], ['#2ca02c', 'Samples'], ['#d62728', 'Square']];
        entries.forEach(([color, label], k) => {
            const y = 130 + 24 * k;
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.setLineDash(k === 1 ? [6, 4] : []);
            if (k === 2) {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(728, y, 4, 0, 2 * Math.PI);
                ctx.fill();
            } else {
                ctx.beginPath();
                ctx.moveTo(716, y);
                ctx.lineTo(740, y);
                ctx.stroke();
            }
            ctx.setLineDash([]);
            ctx.fillStyle = '#222';
            ctx.fillText(label, 746, y + 5);
        });
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText('Four series', 330, 70);
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const out = cli('series', image);
    const lines = out.split('\n');
    expect(lines[1]).toMatch(/^frame box \[102,102,698,498\]/);
    expect(out).toMatch(/^legend \[\d+,\d+,\d+,\d+\]: 1 #1f77b4 stroke .*; 2 #ff7f0e stroke .*; 3 #[0-9a-f]{6} marker .*; 4 #d62728 stroke /m);
    const of = (hex) => lines.find((l) => l.startsWith('  ' + hex)) || '';
    expect(of('#1f77b4')).toMatch(/^  #1f77b4  line, [12](\.\d)? px, x 9\d%  distance \d+  legend 1 \(stroke\)/);
    expect(of('#ff7f0e')).toMatch(/^  #ff7f0e  dashed, [12](\.\d)? px, \d+ pieces, x \d+%  distance \d+  legend 2/);
    expect(of('#2ca02c')).toMatch(/^  #2ca02c  markers \d px circle, 10 found, x \d+%  distance \d+  legend 3 \(marker\)/);
    expect(of('#d62728')).toMatch(/^  #d62728  line\+markers, [12](\.\d)? px, markers \d+ px, x \d+%  distance \d+  legend 4/);
    expect(lines.find((l) => l.startsWith('  #000000'))).toMatch(/not in the plot area/);
    const json = JSON.parse(cli('series', image, '--json'));
    expect(json.frame.kind).toBe('box');
    expect(json.legend.entries.length).toBe(4);
});
