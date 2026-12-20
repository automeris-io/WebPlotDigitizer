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
    makePng,
    makePdf,
    CHART,
    makePolar,
    POLAR,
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
    expect(quiet).toMatch(/^  Markers \[axes Chart\]: 5 points; check OK, 100% of the ink explained$/m);
    expect(quiet).toMatch(/^  Line \[axes Chart\]: \d+ points; check OK, \d+% of the ink explained$/m);
    expect(quiet).toContain('verdict: OK, nothing to look at');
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

    const [mx, my] = CHART.toPixel(1, 20);
    // snap: approximate pixels -> the marker center (on its line), the
    // frame corner, nothing on blank paper
    const sn = cli('snap', image, '--at', `${mx + 2},${my - 3};97,503;300,150`);
    const snapLines = sn.trim().split('\n');
    const sm = /^[\d.]+,[\d.]+ -> ([\d.]+),([\d.]+)  marker, moved [\d.]+ px$/.exec(snapLines[0]);
    expect(sm, sn).not.toBeNull();
    // (the line leaving this end marker pulls the center a little)
    expect(Math.hypot(+sm[1] - mx, +sm[2] - my)).toBeLessThan(0.5);
    expect(snapLines[1]).toMatch(/^97,503 -> 100,500  crossing, moved 4\.24 px$/);
    expect(snapLines[2]).toBe('300,150 -> nothing within 8 px');
    const snapJson = JSON.parse(cli('snap', image, '--at', '97,503', '--json'));
    expect(snapJson[0].snap.kind).toBe('crossing');

    // pixels: a marker at (1, 20) -> px (160, 420), as characters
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
        }, {
            name: 'Found',
            axes: 'Chart',
            extract: {
                algorithm: 'marker-finder',
                color: '#ff0000',
                box: [103, 103, 698, 498]
            }
        }, {
            // approximate points snapped onto the markers
            name: 'Snapped',
            axes: 'Chart',
            points: MARKERS.map(([x, y]) => {
                const [px, py] = CHART.toPixel(x, y);
                return {
                    px: [px + 2, py - 2],
                    snap: true
                };
            }).concat([{
                px: [300, 150],
                snap: 5
            }])
        }]
    };
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec));
    const out = cli('run', path.join(dir, 'spec.json'), '--quiet');
    expect(out).toMatch(/^  Circles \[axes Chart\]: 5 points; check OK, 100% of the ink explained$/m);
    const results = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const circles = results.datasets.find((d) => d.name === 'Circles');
    const sorted = circles.rows.map((r) => [+r[0], +r[1]]).sort((a, b) => a[0] - b[0]);
    sorted.forEach(([x, y], k) => {
        // 0.05 x units = 3 px, 0.5 y units = 2 px
        expect(Math.abs(x - MARKERS[k][0]), `x of marker ${k}`).toBeLessThan(0.02);
        expect(Math.abs(y - MARKERS[k][1]), `y of marker ${k}`).toBeLessThan(0.15);
    });
    // the seed marker is cut out of the line, so the template is the whole
    // joined network and its point lands off the marker: the check says so
    const seeded = results.datasets.find((d) => d.name === 'Seeded');
    expect(seeded.count).toBeGreaterThanOrEqual(1);
    if (!seeded.check.ok) {
        expect(out).toMatch(/dataset "Seeded": check: .*point\(s\) off the ink/);
    }
    // the marker finder: no shape or size, the markers found on the line
    expect(out).toMatch(/^  Found \[axes Chart\]: 5 points; check OK/m);
    const found = results.datasets.find((d) => d.name === 'Found');
    found.rows.map((r) => [+r[0], +r[1]]).sort((a, b) => a[0] - b[0]).forEach(([x, y], k) => {
        expect(Math.abs(x - MARKERS[k][0]), `x of marker ${k}`).toBeLessThan(0.02);
        expect(Math.abs(y - MARKERS[k][1]), `y of marker ${k}`).toBeLessThan(0.15);
    });
    const snapped = results.datasets.find((d) => d.name === 'Snapped');
    snapped.rows.slice(0, MARKERS.length).forEach((r, k) => {
        expect(Math.abs(+r[0] - MARKERS[k][0]), `x of snapped point ${k}`).toBeLessThan(0.01);
        expect(Math.abs(+r[1] - MARKERS[k][1]), `y of snapped point ${k}`).toBeLessThan(0.1);
    });
    expect(out).toMatch(/dataset "Snapped": point \[300,150\]: nothing to snap to within 5 px \(kept as given\)/);
    expect(found.extraction.params.foundSize).toBeGreaterThanOrEqual(7);
    expect(found.extraction.params.foundSize).toBeLessThan(12);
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

test('run checks the data labels printed on bars and beside points against the values', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-data-labels');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // bars 0..100 over py 500..100 with their values above them; the last
    // label is wrong (printed 70, the bar is 55); points with labels to
    // their upper right on a second chart
    const BARS = [42, 17.5, 88, 55];
    const bars = await makeChart(page, `(ctx) => {
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'center';
        ${JSON.stringify(BARS)}.forEach((v, c) => {
            ctx.fillStyle = '#4c72b0';
            ctx.fillRect(150 + c * 140, 500 - 4 * v, 80, 4 * v);
            ctx.fillStyle = '#333';
            ctx.fillText(c === 3 ? '70' : String(v), 190 + c * 140, 500 - 4 * v - 6);
        });
    }`);
    fs.writeFileSync(path.join(dir, 'bars.png'), bars);
    const PTS = [
        [2, 30],
        [4, 55],
        [6, 42],
        [8, 75]
    ];
    const points = await makeChart(page, `(ctx) => {
        ctx.font = '12px sans-serif';
        for (const [x, y] of ${JSON.stringify(PTS)}) {
            const px = 100 + 60 * x,
                py = 500 - 4 * y;
            ctx.fillStyle = '#d62728';
            ctx.beginPath();
            ctx.arc(px, py, 5, 0, 2 * Math.PI);
            ctx.fill();
            ctx.fillStyle = '#222';
            ctx.fillText(String(y), px + 8, py - 8);
        }
    }`);
    fs.writeFileSync(path.join(dir, 'points.png'), points);
    const spec = {
        name: 'labels',
        images: ['bars.png', 'points.png'],
        axes: [{
            name: 'Bars',
            type: 'bar',
            calibration: {
                p1: [100, 500, 0],
                p2: [100, 100, 100]
            }
        }, {
            name: 'XY',
            image: 1,
            calibration: {
                x1: [100, 500, 0],
                x2: [700, 500, 10],
                y1: [100, 500, 0],
                y2: [100, 100, 100]
            }
        }],
        datasets: [{
            name: 'Bars',
            axes: 'Bars',
            extract: {
                algorithm: 'bars',
                color: '#4c72b0'
            }
        }, {
            name: 'Points',
            axes: 'XY',
            extract: {
                algorithm: 'markers',
                color: '#d62728',
                params: {
                    shape: 'circle',
                    size: 10
                }
            }
        }]
    };
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec));
    const out = cli('run', path.join(dir, 'spec.json'), '--quiet');
    expect(out).toMatch(/^  Bars \[axes Bars\]: 4 points.*; data labels 3 of 4 agree \(see warnings\)$/m);
    expect(out).toMatch(/dataset "Bars": data label "70" at \[.*\] reads 70, point 4 .* is 55(\.\d+)? \(beyond rounding/);
    expect(out).toMatch(/^  Points \[axes XY\]: 4 points.*; data labels 4 of 4 agree$/m);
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

test('panels: the plots of a multi-panel figure in reading order', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-panels');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    const png = await makePng(page, 900, 420, `(ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.font = '12px sans-serif';
        ctx.fillStyle = '#000';
        for (const x0 of [70, 360, 650]) {
            ctx.beginPath();
            ctx.moveTo(x0, 40);
            ctx.lineTo(x0, 340);
            ctx.lineTo(x0 + 220, 340);
            ctx.stroke();
            for (let k = 0; k <= 4; k++) {
                ctx.fillText(String(k * 5), x0 + k * 55 - 4, 358);
                ctx.fillText(String(k * 25), x0 - 28, 344 - k * 75);
            }
        }
    }`);
    const image = path.join(dir, 'panels.png');
    fs.writeFileSync(image, png);
    const out = cli('panels', image);
    expect(out).toMatch(/^3 panels \(reading order\)/);
    const res = JSON.parse(cli('panels', image, '--json'));
    expect(res.map((p) => p.kind)).toEqual(['axes', 'axes', 'axes']);
    res.forEach((p, k) => {
        const x0 = [70, 360, 650][k];
        expect(Math.abs(p.frame[0] - x0)).toBeLessThan(2);
        expect(Math.abs(p.frame[3] - 340)).toBeLessThan(2);
        // the crop keeps the tick labels
        expect(p.crop[0]).toBeLessThan(x0 - 28);
        expect(p.crop[3]).toBeGreaterThan(358);
    });
});

test('axes: ticks, log spacing, label montage and a spec fragment', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-axes');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // x linear 0..10 (labels every 2, minor ticks every 1); y log 0.1..1000
    // (labels per decade, minor ticks at 2..9); one decade is 100 px
    const png = await makeChart(page, `(ctx) => {
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        for (let v = 0; v <= 10; v++) {
            const x = 100 + 60 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, v % 2 ? 505 : 509);
            ctx.stroke();
            if (v % 2 === 0) {
                ctx.fillText(String(v), x, 526);
            }
        }
        ctx.textAlign = 'right';
        for (let d = -1; d < 3; d++) {
            for (let m = 1; m <= 9; m++) {
                const y = Math.round(500 - 100 * (d + 1 + Math.log10(m))) + 0.5;
                ctx.beginPath();
                ctx.moveTo(99, y);
                ctx.lineTo(m === 1 ? 91 : 95, y);
                ctx.stroke();
            }
            ctx.fillText(String(Math.pow(10, d)), 86, Math.round(500 - 100 * (d + 1)) + 5);
        }
        ctx.beginPath();
        ctx.moveTo(99, 100.5);
        ctx.lineTo(91, 100.5);
        ctx.stroke();
        ctx.fillText('1000', 86, 105);
        ctx.strokeStyle = '#1f77b4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let v = 0; v <= 10; v += 0.1) {
            const y = 500 - 100 * (Math.log10(0.2 * Math.pow(1.9, v)) + 1);
            v ? ctx.lineTo(100 + 60 * v, y) : ctx.moveTo(100, y);
        }
        ctx.stroke();
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const out = cli('axes', image);
    expect(out).toMatch(/^x axis \(y \d+(\.\d+)?\): 6 major ticks every 120(\.\d+)? px .*minor 1 per interval/m);
    expect(out).toMatch(/^y axis \(x \d+(\.\d+)?\): 5 major ticks every 100(\.\d+)? px .*log \(minor ticks at 2\.\.9\)/m);
    expect(out).not.toMatch(/no label/);
    // the labels read, sure: the spec right away, no montage
    expect(out).toMatch(/^proposed: x:0,2,4,6,8,10 y:0\.1,1,10,100,1000 \(x linear, confidence [\d.]+; y log, confidence [\d.]+\)$/m);
    const proposed = JSON.parse(out.trim().split('\n').pop());
    expect(proposed.yLog).toBe(true);
    expect(proposed.calibration.y2[2]).toBe(1000);
    expect(fs.existsSync(path.join(dir, 'chart-labels.png'))).toBe(false);
    expect(cli('axes', image, '--montage')).toMatch(/^labels: .*chart-labels\.png/m);
    // whole labels: "10" wider than "8", "100" wider than "10"
    const res = JSON.parse(cli('axes', image, '--json'));
    const labelWidth = (a, n) => {
        const t = a.anchors.find((k) => k.n === n);
        return t.label[2] - t.label[0];
    };
    expect(labelWidth(res.x, 6)).toBeGreaterThan(1.5 * labelWidth(res.x, 5));
    expect(labelWidth(res.y, 4)).toBeGreaterThan(1.3 * labelWidth(res.y, 3));
    expect(res.x.ticks.filter((t) => !t.major).length).toBe(5);
    expect(res.y.ticks.filter((t) => !t.major).length).toBe(4 * 8);
    const montage = path.join(dir, 'chart-labels.png');
    expect(fs.existsSync(montage)).toBe(true);

    const spec = cli('axes', image, '--labels', 'x:0,2,4,6,8,10 y:0.1,1,10,100,1000');
    expect(spec).toMatch(/fit residual .*: x 0(\.\d+)? px, y 0(\.\d+)? px\n/);
    const axes = JSON.parse(spec.trim().split('\n').pop());
    expect(axes.xLog).toBe(false);
    expect(axes.yLog).toBe(true);
    expect(axes.calibration.x1[0]).toBeCloseTo(100.5, 1);
    expect(axes.calibration.x2[0]).toBeCloseTo(700.5, 1);
    expect(axes.calibration.x2[2]).toBe(10);
    expect(axes.calibration.y1[1]).toBeCloseTo(500.5, 1);
    expect(axes.calibration.y2[1]).toBeCloseTo(100.5, 1);
    expect(axes.calibration.y2[2]).toBe(1000);
    expect(axes.checks.length).toBe(4 + 3);

    // the wrong number of values, and a shifted label
    expect(() => cli('axes', image, '--labels', 'x:0,2,4,6,8 y:0.1,1,10,100,1000')).toThrow(/5 x values for 6 major ticks/);
    expect(cli('axes', image, '--labels', 'x:0,2,4,6,8,12 y:0.1,1,10,100,1000')).toMatch(/CHECK the values/);
});

test('axes: labels read with decimal commas and minus signs, one fixed by the spacing', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-axes-read');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // x: 0,0 .. 2,5 every 0,5 (the 1,5 label smudged); y: −40 .. 40 every 20
    const png = await makeChart(page, `(ctx) => {
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '13px serif';
        ctx.textAlign = 'center';
        ['0,0', '0,5', '1,0', '1,5', '2,0', '2,5'].forEach((t, k) => {
            const x = 100 + 120 * k + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, 508);
            ctx.stroke();
            ctx.fillText(t, x, 524);
        });
        ctx.fillRect(452, 513, 14, 6);
        ctx.textAlign = 'right';
        ['\u221240', '\u221220', '0', '20', '40'].forEach((t, k) => {
            const y = 500 - 100 * k + 0.5;
            ctx.beginPath();
            ctx.moveTo(99, y);
            ctx.lineTo(92, y);
            ctx.stroke();
            ctx.fillText(t, 88, y + 4);
        });
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const out = cli('axes', image);
    expect(out).toMatch(/^proposed: x:0,0\.5,1,1\.5,2,2\.5 y:-40,-20,0,20,40 \(.*x4 read ".*", fixed by the spacing/m);
    const axes = JSON.parse(out.trim().split('\n').pop());
    expect(axes.calibration.x2[2]).toBe(2.5);
    expect(axes.calibration.y1[2]).toBe(-40);
});

test('axes: labels between the ticks, an image border, the rotated axis title', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-axes-categories');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // makeChart's frame is replaced: a border around the image, the axes L
    // inside it, category labels between the x ticks, a rotated y title
    const png = await makeChart(page, `(ctx) => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 800, 600);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.strokeRect(5.5, 5.5, 789, 589);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(120, 80);
        ctx.lineTo(120, 480);
        ctx.lineTo(740, 480);
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.fillStyle = '#000';
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
        for (let k = 0; k <= 6; k++) {
            const x = 120 + 100 * k + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 481);
            ctx.lineTo(x, 488);
            ctx.stroke();
            if (k < 6) {
                ctx.fillText(months[k], x + 50, 504);
            }
        }
        ctx.textAlign = 'right';
        for (let k = 0; k <= 4; k++) {
            const y = 480 - 100 * k + 0.5;
            ctx.beginPath();
            ctx.moveTo(119, y);
            ctx.lineTo(112, y);
            ctx.stroke();
            ctx.fillText(String(25 * k), 106, y + 5);
        }
        ctx.save();
        ctx.translate(60, 280);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.fillText('Rainfall (mm)', 0, 0);
        ctx.restore();
        ctx.fillStyle = '#4c72b0';
        [60, 45, 80, 30, 70, 90].forEach((v, k) => ctx.fillRect(145 + 100 * k, 480 - 4 * v, 50, 4 * v));
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const out = cli('axes', image);
    expect(out).toMatch(/^frame axes /m);
    expect(out).toMatch(/^x axis .*: 7 major ticks every 100(\.\d+)? px .*labels between the ticks \(categories\), 6 positions:/m);
    expect(out).toMatch(/^  x1 170\.5  x2 270\.5 .* x6 670\.5$/m);
    expect(out).toMatch(/^y axis .*: 5 major ticks every 100(\.\d+)? px/m);
    expect(out).not.toMatch(/no label/);
    const res = JSON.parse(cli('axes', image, '--json'));
    // the y labels hold only the numbers, not the rotated title left of them
    for (const t of res.y.anchors) {
        expect(t.label[0]).toBeGreaterThan(70);
    }
    const spec = cli('axes', image, '--labels', 'x:1,2,3,4,5,6 y:0,25,50,75,100');
    const axes = JSON.parse(spec.trim().split('\n').pop());
    expect(axes.calibration.x1[0]).toBeCloseTo(170.5, 1);
    expect(axes.calibration.y2[2]).toBe(100);
});

test('run checks each dataset against its ink; --issue-views shows only the flagged spots', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-check');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // a blue curve and a blue note inside the plot
    const png = await makeChart(page, `(ctx) => {
        ctx.strokeStyle = '#1f77b4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 0; x <= 10; x += 0.05) {
            const [px, py] = [100 + 60 * x, 500 - 4 * (20 + 5 * x)];
            x ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.stroke();
        ctx.fillStyle = '#1f77b4';
        ctx.font = 'bold 18px sans-serif';
        ctx.fillText('Note: rising trend', 380, 180);
    }`);
    fs.writeFileSync(path.join(dir, 'chart.png'), png);
    const spec = {
        name: 'check',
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
            name: 'Curve',
            axes: 'Chart',
            extract: {
                algorithm: 'averaging-window',
                color: '#1f77b4',
                box: [103, 103, 698, 498]
            }
        }]
    };
    const specFile = path.join(dir, 'spec.json');
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const out = cli('run', specFile, '--quiet', '--issue-views');
    expect(out).toMatch(/^  Curve \[axes Chart\]: \d+ points; check FAILED \(see warnings\)$/m);
    expect(out).toMatch(/dataset "Curve": check: .*unexplained ink region\(s\) \[[3-5]\d\d,1[5-8]\d,/);
    expect(out).toMatch(/issues\.png: \d+ flagged spot\(s\)/);
    const issues = path.join(dir, 'issues.png');
    expect(fs.existsSync(issues)).toBe(true);
    const check = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8')).datasets[0].check;
    expect(check.ok).toBe(false);
    expect(check.unexplained.length).toBeGreaterThan(0);

    // leaving the note out: the check passes and no issues image is written
    fs.rmSync(issues);
    spec.datasets[0].extract.exclude = [
        [370, 160, 580, 190]
    ];
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const ok = cli('run', specFile, '--quiet', '--issue-views');
    expect(ok).toMatch(/^  Curve \[axes Chart\]: \d+ points; check OK, \d+% of the ink explained$/m);
    expect(ok).toContain('no flagged spots (no issues.png)');
    expect(fs.existsSync(issues)).toBe(false);
});

test('curves picks one of several same-color curves; trace follows a loop through via points', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-curves');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // two black curves crossing (y = 50 ± 30 sin x) and a red ellipse
    const png = await makeChart(page, `(ctx) => {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        for (const s of [1, -1]) {
            ctx.beginPath();
            for (let x = 0.1; x <= 9.9; x += 0.02) {
                const p = [100 + 60 * x, 500 - 4 * (50 + s * 30 * Math.sin(x))];
                x === 0.1 ? ctx.moveTo(...p) : ctx.lineTo(...p);
            }
            ctx.stroke();
        }
        ctx.strokeStyle = '#d62728';
        ctx.beginPath();
        ctx.ellipse(400, 300, 120, 60, 0, 0, 2 * Math.PI);
        ctx.stroke();
    }`);
    fs.writeFileSync(path.join(dir, 'chart.png'), png);
    const px = (x, y) => [100 + 60 * x, 500 - 4 * y];
    const box = [103, 103, 698, 498];
    const spec = {
        name: 'curves',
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
            name: 'Upper',
            axes: 'Chart',
            extract: {
                algorithm: 'curves',
                color: '#000000',
                box: box,
                params: {
                    near: px(1.5, 50 + 30 * Math.sin(1.5)),
                    step: 6
                }
            }
        }, {
            name: 'Lower',
            axes: 'Chart',
            extract: {
                algorithm: 'curves',
                color: '#000000',
                box: box,
                params: {
                    near: px(1.5, 50 - 30 * Math.sin(1.5)),
                    step: 6
                }
            }
        }, {
            name: 'Loop',
            axes: 'Chart',
            extract: {
                algorithm: 'trace',
                color: '#d62728',
                box: box,
                params: {
                    via: [0, 72, 144, 216, 288, 359].map(a => [400 + 120 * Math.cos(a * Math.PI / 180), 300 + 60 * Math.sin(a * Math.PI / 180)]),
                    step: 8
                }
            }
        }]
    };
    const specFile = path.join(dir, 'spec.json');
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const out = cli('run', specFile, '--quiet');
    // the other curve's ink is not counted against a curve
    expect(out).toMatch(/^  Upper \[axes Chart\]: \d+ points; check OK/m);
    expect(out).toMatch(/^  Lower \[axes Chart\]: \d+ points; check OK/m);
    expect(out).toMatch(/^  Loop \[axes Chart\]: \d+ points; check OK/m);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const byName = Object.fromEntries(res.datasets.map(d => [d.name, d]));
    for (const [name, s] of [
            ['Upper', 1],
            ['Lower', -1]
        ]) {
        const d = byName[name];
        const off = d.rows.filter(([x, y]) => Math.abs(y - (50 + s * 30 * Math.sin(x))) > 1.5);
        expect(off, `${name} points off its curve`).toEqual([]);
        expect(Math.min(...d.rows.map(r => r[0]))).toBeLessThan(0.4);
        expect(Math.max(...d.rows.map(r => r[0]))).toBeGreaterThan(9.6);
        // where the curves cross: x = π, 2π, 3π (pixels 288, 477, 665)
        expect(d.extraction.crossings.length).toBe(3);
        expect(d.extraction.tracks.length).toBe(2);
    }
    // the loop: all the way round the ellipse
    const loop = byName.Loop.pixels;
    const err = loop.map(([x, y]) => Math.abs(Math.hypot((x - 400) / 120, (y - 300) / 60) - 1));
    expect(Math.max(...err)).toBeLessThan(0.03);
    expect(loop.length).toBeGreaterThan(50);

    // without near, the tool lists the curves to choose from
    delete spec.datasets[0].extract.params.near;
    fs.writeFileSync(specFile, JSON.stringify(spec));
    expect(() => cli('run', specFile, '--quiet')).toThrow(/the color draws 2 curves; give params\.near \[px, py\].*curve 1: \[/);
});

test('run with no box: the plot area without text and legend, the algorithm chosen, grid lines ignored, every curve of a color', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-auto');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    const png = await makeChart(page, `(ctx) => {
        const P = ${CHART.toPixel.toString()};
        // a dark gray grid and tick marks pointing into the plot (between
        // the grid lines)
        ctx.strokeStyle = '#555555';
        ctx.lineWidth = 1;
        for (let x = 1; x < 10; x++) {
            ctx.beginPath();
            ctx.moveTo(100 + 60 * x + 0.5, 101);
            ctx.lineTo(100 + 60 * x + 0.5, 499);
            ctx.stroke();
        }
        for (let y = 20; y < 100; y += 20) {
            ctx.beginPath();
            ctx.moveTo(101, 500 - 4 * y + 0.5);
            ctx.lineTo(699, 500 - 4 * y + 0.5);
            ctx.stroke();
        }
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        for (let x = 0.5; x < 10; x++) {
            ctx.beginPath();
            ctx.moveTo(100 + 60 * x, 499);
            ctx.lineTo(100 + 60 * x, 492);
            ctx.stroke();
        }
        const curve = (f, color, x0, x1) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let x = x0; x <= x1; x += 0.05) {
                x === x0 ? ctx.moveTo(...P(x, f(x))) : ctx.lineTo(...P(x, f(x)));
            }
            ctx.stroke();
        };
        curve((x) => 30 + 3 * x, '#1f77b4', 0.2, 9.8);
        ctx.fillStyle = '#2ca02c';
        for (let x = 0.5; x < 10; x += 1) {
            ctx.beginPath();
            ctx.arc(...P(x, 70 + 8 * Math.sin(x)), 5, 0, 2 * Math.PI);
            ctx.fill();
        }
        curve((x) => 12 + 0.4 * x * x, '#000000', 0.2, 9.8);
        curve((x) => 50 + 25 * Math.sin(x), '#d62728', 0.2, 9.8);
        curve((x) => 50 - 25 * Math.sin(x), '#d62728', 0.2, 9.8);
        // a legend inside the plot, with a blue swatch, and a black label
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(560, 101, 139, 59);
        ctx.strokeStyle = '#1f77b4';
        ctx.beginPath();
        ctx.moveTo(570, 125);
        ctx.lineTo(600, 125);
        ctx.stroke();
        ctx.fillStyle = '#2ca02c';
        ctx.beginPath();
        ctx.arc(585, 147, 5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.font = '14px sans-serif';
        ctx.fillStyle = '#000000';
        ctx.fillText('Linear', 608, 130);
        ctx.fillText('Samples', 608, 152);
        ctx.fillText('Quadratic growth', 150, 150);
    }`);
    fs.writeFileSync(path.join(dir, 'chart.png'), png);
    const spec = {
        name: 'auto',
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
            name: 'Linear',
            axes: 'Chart',
            extract: {
                algorithm: 'auto',
                color: '#1f77b4'
            }
        }, {
            name: 'Samples',
            axes: 'Chart',
            extract: {
                algorithm: 'auto',
                color: '#2ca02c'
            }
        }, {
            name: 'Quadratic',
            axes: 'Chart',
            extract: {
                algorithm: 'averaging-window',
                color: '#000000',
                distance: 160,
                ignoreGrid: true,
                params: {
                    xStep: 5,
                    yStep: 5
                }
            }
        }, {
            name: 'Red',
            axes: 'Chart',
            extract: {
                algorithm: 'curves',
                color: '#d62728',
                params: {
                    near: 'all',
                    step: 6
                }
            }
        }]
    };
    const specFile = path.join(dir, 'spec.json');
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const out = cli('run', specFile, '--quiet');
    expect(out).toMatch(/^  Linear \[axes Chart\]: \d+ points \{auto: averaging-window for line \(xStep \d+\); plot area \[\d+,\d+,\d+,\d+\], text\/legend left out\}; check OK/m);
    expect(out).toMatch(/^  Samples \[axes Chart\]: 10 points \{auto: marker-finder for markers; plot area/m);
    expect(out).toMatch(/^  Quadratic \[axes Chart\]: \d+ points \{plot area .*; grid ignored\}; check OK/m);
    expect(out).toMatch(/^  Red 1 \[axes Chart\]: \d+ points/m);
    expect(out).toMatch(/^  Red 2 \[axes Chart\]: \d+ points/m);
    expect(out).toMatch(/^note: dataset "Red": 2 curves of the color/m);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const byName = Object.fromEntries(res.datasets.map(d => [d.name, d]));
    // the area is inside the frame, clear of the tick marks pointing in
    const area = byName.Linear.extraction.area;
    expect(area[0]).toBeGreaterThanOrEqual(101);
    expect(area[1]).toBeLessThanOrEqual(103);
    expect(area[3]).toBeLessThanOrEqual(492);
    expect(area[3]).toBeGreaterThanOrEqual(485);
    const off = (rows, f, tol) => rows.filter(([x, y]) => Math.abs(y - f(x)) > tol);
    // no points on the legend's swatch, the label or the grid lines
    expect(off(byName.Linear.rows, (x) => 30 + 3 * x, 1.5)).toEqual([]);
    expect(off(byName.Samples.rows, (x) => 70 + 8 * Math.sin(x), 1)).toEqual([]);
    expect(off(byName.Quadratic.rows, (x) => 12 + 0.4 * x * x, 1.5)).toEqual([]);
    expect(byName.Quadratic.rows.length).toBeGreaterThan(50);
    // Red 1 is the upper curve at x = 1.5
    for (const [name, s] of [
            ['Red 1', 1],
            ['Red 2', -1]
        ]) {
        const rows = byName[name].rows.filter(([x]) => Math.abs(x - 1.5) < 0.3);
        expect(off(rows, (x) => 50 + s * 25 * Math.sin(x), 1.5), name).toEqual([]);
    }
});

test('draft: one montage of tick and legend labels, then a spec that runs clean', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-draft');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    const png = await makeChart(page, `(ctx) => {
        const P = ${CHART.toPixel.toString()};
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        for (let v = 0; v <= 10; v += 2) {
            const x = 100 + 60 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, 508);
            ctx.stroke();
            ctx.fillText(String(v), x, 526);
        }
        ctx.textAlign = 'right';
        for (let v = 0; v <= 100; v += 20) {
            const y = 500 - 4 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(99, y);
            ctx.lineTo(92, y);
            ctx.stroke();
            ctx.fillText(String(v), 86, y + 5);
        }
        const curve = (f, color) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let x = 0.2; x <= 9.8; x += 0.05) {
                x === 0.2 ? ctx.moveTo(...P(x, f(x))) : ctx.lineTo(...P(x, f(x)));
            }
            ctx.stroke();
        };
        curve((x) => 20 + 6 * x, '#1f77b4');
        curve((x) => 50 + 25 * Math.sin(x), '#d62728');
        curve((x) => 50 - 25 * Math.sin(x), '#d62728');
        ctx.fillStyle = '#2ca02c';
        for (let x = 0.5; x < 10; x += 1) {
            ctx.beginPath();
            ctx.arc(...P(x, 88 + 6 * Math.sin(x)), 4, 0, 2 * Math.PI);
            ctx.fill();
        }
        // the legend, right of the plot
        ctx.textAlign = 'left';
        ctx.strokeStyle = '#1f77b4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(716, 130);
        ctx.lineTo(740, 130);
        ctx.stroke();
        ctx.fillStyle = '#2ca02c';
        ctx.beginPath();
        ctx.arc(728, 154, 4, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = '#222';
        ctx.fillText('Linear', 746, 135);
        ctx.fillText('Samples', 746, 159);
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const out = cli('draft', image);
    expect(out).toMatch(/^series: .*#d62728 line \(2 curves\)/m);
    // the blue line is cut where the red curves cross it: line or mixed
    expect(out).toMatch(/#1f77b4 (line|mixed) legend L1/);
    expect(out).toMatch(/#2ca02c markers legend L2/);
    expect(out).toMatch(/^labels: .*chart-labels\.png/m);
    // the tick labels read for sure: in the next command, not in the montage
    expect(out).toMatch(/^proposed: x:0,2,4,6,8,10 y:0,20,40,60,80,100 /m);
    expect(out).toMatch(/^next: draft .* --labels "x:0,2,4,6,8,10 y:0,20,40,60,80,100" --names "L1:\?,L2:\?" --out /m);
    expect(fs.existsSync(path.join(dir, 'chart-labels.png'))).toBe(true);

    const specFile = path.join(dir, 'work', 'spec.json');
    const made = cli('draft', image, '--labels', 'x:0,2,4,6,8,10 y:0,20,40,60,80,100', '--names', 'L1:Linear,L2:Samples',
        '--out', specFile, '--name', 'drafted');
    expect(made).toMatch(/^wrote .*spec\.json: xy axes Plot, 3 dataset\(s\)/m);
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    expect(spec.name).toBe('drafted');
    expect(spec.images).toEqual(['../chart.png']);
    const byColor = Object.fromEntries(spec.datasets.map((d) => [d.extract.color, d]));
    expect(byColor['#1f77b4'].name).toBe('Linear');
    expect(byColor['#2ca02c'].name).toBe('Samples');
    expect(byColor['#d62728'].extract.algorithm).toBe('curves');
    expect(byColor['#d62728'].extract.params.near).toBe('all');
    expect(spec.axes[0].calibration.x2[2]).toBe(10);

    const run = cli('run', specFile, '--quiet');
    expect(run).toMatch(/worst error 0(\.\d+)?% of axis/);
    // two curves of one color: one look at the overlay
    expect(run).toMatch(/^verdict: checks OK; look at the overlay once: 1 color/m);
    for (const name of ['Linear', 'Samples', 'Series 1 1', 'Series 1 2']) {
        expect(run).toMatch(new RegExp(`^  ${name} \\[axes Plot\\]: \\d+ points.*check OK`, 'm'));
    }
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'work', 'results.json'), 'utf8'));
    const lin = res.datasets.find((d) => d.name === 'Linear');
    expect(lin.rows.filter(([x, y]) => Math.abs(y - (20 + 6 * x)) > 0.6)).toEqual([]);
    expect(res.datasets.find((d) => d.name === 'Samples').count).toBe(10);
});

test('black series told apart by their markers: series lists the shapes, draft a dataset per shape, shape each and near', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-shapes');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    const png = await makeChart(page, `(ctx) => {
        const P = ${CHART.toPixel.toString()};
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        for (let v = 0; v <= 10; v += 2) {
            const x = 100 + 60 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, 508);
            ctx.stroke();
            ctx.fillText(String(v), x, 526);
        }
        ctx.textAlign = 'right';
        for (let v = 0; v <= 100; v += 20) {
            const y = 500 - 4 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(99, y);
            ctx.lineTo(92, y);
            ctx.stroke();
            ctx.fillText(String(v), 86, y + 5);
        }
        const shape = (kind, x, y) => {
            ctx.fillStyle = '#000';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            if (kind === 'square') {
                ctx.rect(x - 6, y - 6, 12, 12);
                ctx.fillStyle = '#fff';
                ctx.fill();
                ctx.stroke();
            } else if (kind === 'triangle') {
                ctx.moveTo(x, y - 6);
                ctx.lineTo(x + 6, y + 6);
                ctx.lineTo(x - 6, y + 6);
                ctx.closePath();
                ctx.fill();
            } else {
                ctx.arc(x, y, 6, 0, 2 * Math.PI);
                ctx.fill();
            }
        };
        const series = [['circle', (x) => 10 + 6 * x], ['square', (x) => 75 - 5 * x], ['triangle', (x) => 25 + 20 * Math.sin(x)]];
        for (const [kind, f] of series) {
            const pts = [];
            for (let x = 0.5; x < 7.6; x += 1) {
                pts.push(P(x, f(x)));
            }
            ctx.lineWidth = 1;
            ctx.beginPath();
            pts.forEach((p, k) => k ? ctx.lineTo(...p) : ctx.moveTo(...p));
            ctx.stroke();
            pts.forEach((p) => shape(kind, ...p));
        }
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'left';
        ['triangle', 'circle', 'square'].forEach((kind, k) => {
            shape(kind, 580, 130 + 26 * k);
            ctx.fillStyle = '#000';
            ctx.fillText(['Gamma', 'Alpha', 'Beta'][k], 596, 136 + 26 * k);
        });
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const series = cli('series', image);
    for (const sh of ['hollow square 8 \\(\\d+ px, legend 3\\)', '[:;] circle 8 \\(\\d+ px, legend 2\\)', 'triangle-up 8 \\(\\d+ px, legend 1\\)']) {
        expect(series).toMatch(new RegExp('^  shapes: .*' + sh, 'm'));
    }

    const specFile = path.join(dir, 'work', 'spec.json');
    const made = cli('draft', image, '--labels', 'x:0,2,4,6,8,10 y:0,20,40,60,80,100', '--names', 'L1:Gamma,L2:Alpha,L3:Beta',
        '--out', specFile);
    expect(made).toMatch(/^wrote .*spec\.json: xy axes Plot, 3 dataset\(s\)/m);
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    const shapes = Object.fromEntries(spec.datasets.map((d) => [d.name, d.extract.params.shape]));
    expect(shapes).toEqual({
        Gamma: 'triangle-up',
        Alpha: 'circle',
        Beta: 'hollow square'
    });
    // a dataset per shape ("each", in the legend's order) and one by a
    // marker near a pixel
    spec.datasets = [{
        name: 'S',
        axes: 'Plot',
        extract: {
            algorithm: 'marker-finder',
            color: '#000000',
            distance: spec.datasets[0].extract.distance,
            params: {
                shape: 'each'
            }
        }
    }, {
        name: 'Near',
        axes: 'Plot',
        extract: {
            algorithm: 'marker-finder',
            color: '#000000',
            distance: spec.datasets[0].extract.distance,
            params: {
                near: CHART.toPixel(3.5, 10 + 6 * 3.5)
            }
        }
    }];
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const run = cli('run', specFile, '--quiet');
    for (const name of ['S triangle-up', 'S circle', 'S hollow square', 'Near']) {
        expect(run).toMatch(new RegExp(`^  ${name} \\[axes Plot\\]: 8 points.*check OK`, 'm'));
    }
    expect(run).toMatch(/note: dataset "S": 3 marker shapes of the color/);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'work', 'results.json'), 'utf8'));
    const near = res.datasets.find((d) => d.name === 'Near');
    expect(near.rows.filter(([x, y]) => Math.abs(y - (10 + 6 * x)) > 0.6)).toEqual([]);
});

test('black lines told apart by their dash pattern: series lists the styles, draft a dataset per line, style each', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-styles');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    const png = await makeChart(page, `(ctx) => {
        const P = ${CHART.toPixel.toString()};
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        for (let v = 0; v <= 10; v += 2) {
            const x = 100 + 60 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, 508);
            ctx.stroke();
            ctx.fillText(String(v), x, 526);
        }
        ctx.textAlign = 'right';
        for (let v = 0; v <= 100; v += 20) {
            const y = 500 - 4 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(99, y);
            ctx.lineTo(92, y);
            ctx.stroke();
            ctx.fillText(String(v), 86, y + 5);
        }
        const DASH = {
            solid: [],
            dashed: [7.4, 3.2],
            dotted: [2, 3.3]
        };
        const line = (style, pts) => {
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 2;
            ctx.lineCap = 'butt';
            ctx.setLineDash(DASH[style]);
            ctx.beginPath();
            pts.forEach((p, k) => k ? ctx.lineTo(...p) : ctx.moveTo(...p));
            ctx.stroke();
            ctx.setLineDash([]);
        };
        const series = [['solid', (x) => 20 + 6 * x], ['dashed', (x) => 50 + 30 * Math.sin(x)], ['dotted', (x) => 92 - 0.5 * (x - 4) ** 2]];
        for (const [style, f] of series) {
            const pts = [];
            for (let x = 0.2; x <= 7.5; x += 0.02) {
                pts.push(P(x, f(x)));
            }
            line(style, pts);
        }
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'left';
        ['dotted', 'solid', 'dashed'].forEach((style, k) => {
            line(style, [
                [560, 130 + 26 * k],
                [600, 130 + 26 * k]
            ]);
            ctx.fillStyle = '#000';
            ctx.fillText(['Gamma', 'Alpha', 'Beta'][k], 608, 136 + 26 * k);
        });
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const series = cli('series', image);
    for (const st of ['solid x \\d+\\.\\.\\d+, legend 1', 'dashed x \\d+\\.\\.\\d+, legend 2', 'dotted x \\d+\\.\\.\\d+, swatch left of label']) {
        expect(series).toMatch(new RegExp('^  styles: .*' + st, 'm'));
    }

    const specFile = path.join(dir, 'work', 'spec.json');
    cli('draft', image, '--labels', 'x:0,2,4,6,8,10 y:0,20,40,60,80,100', '--out', specFile);
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    expect(spec.datasets.map((d) => d.extract.algorithm)).toEqual(['curves', 'curves', 'curves']);
    expect(spec.datasets.map((d) => d.extract.params.style).sort()).toEqual(['dashed', 'dotted', 'solid']);
    const fs3 = {
        solid: (x) => 20 + 6 * x,
        dashed: (x) => 50 + 30 * Math.sin(x),
        dotted: (x) => 92 - 0.5 * (x - 4) ** 2
    };
    let run = cli('run', specFile, '--quiet');
    for (const d of spec.datasets) {
        expect(run).toMatch(new RegExp(`^  ${d.name} \\[axes Plot\\]: \\d+ points.*check OK`, 'm'));
    }
    let res = JSON.parse(fs.readFileSync(path.join(dir, 'work', 'results.json'), 'utf8'));
    for (const d of spec.datasets) {
        const rows = res.datasets.find((r) => r.name === d.name).rows;
        expect(rows.length, d.name).toBeGreaterThan(30);
        expect(rows.filter(([x, y]) => Math.abs(y - fs3[d.extract.params.style](x)) > 1), d.name).toEqual([]);
    }
    // a dataset per line ("each", in the legend's order)
    spec.datasets = [{
        name: 'S',
        axes: 'Plot',
        extract: {
            algorithm: 'curves',
            color: '#000000',
            distance: spec.datasets[0].extract.distance,
            params: {
                style: 'each'
            }
        }
    }];
    fs.writeFileSync(specFile, JSON.stringify(spec));
    run = cli('run', specFile, '--quiet');
    expect(run).toMatch(/note: dataset "S": 3 lines of the color by dash pattern, as "S dotted" \(legend swatch 1\), "S solid" \(legend swatch 2\), "S dashed" \(legend swatch 3\)/);
    res = JSON.parse(fs.readFileSync(path.join(dir, 'work', 'results.json'), 'utf8'));
    expect(res.datasets.map((d) => d.name)).toEqual(['S dotted', 'S solid', 'S dashed']);
});

test('draft --panel: each panel of a figure drafted on its own, appended to one spec', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-draft-panels');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // two boxed panels, x 0..10 and y 0..100 each: a blue line in the
    // first (y = 10 + 8x), a red one in the second (y = 90 - 7x)
    const png = await makePng(page, 900, 440, `(ctx) => {
        ctx.font = '13px sans-serif';
        [[80, '#1f77b4', (x) => 10 + 8 * x], [520, '#d62728', (x) => 90 - 7 * x]].forEach(([x0, color, f]) => {
            const P = (x, y) => [x0 + 30 * x, 360 - 3 * y];
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 1;
            ctx.strokeRect(x0 + 0.5, 60.5, 300, 300);
            ctx.fillStyle = '#000';
            ctx.textAlign = 'center';
            for (let v = 0; v <= 10; v += 2) {
                const x = x0 + 30 * v + 0.5;
                ctx.beginPath();
                ctx.moveTo(x, 361);
                ctx.lineTo(x, 367);
                ctx.stroke();
                ctx.fillText(String(v), x, 382);
            }
            ctx.textAlign = 'right';
            for (let v = 0; v <= 100; v += 25) {
                const y = 360 - 3 * v + 0.5;
                ctx.beginPath();
                ctx.moveTo(x0, y);
                ctx.lineTo(x0 - 6, y);
                ctx.stroke();
                ctx.fillText(String(v), x0 - 9, y + 4);
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let x = 0.3; x <= 9.7; x += 0.1) {
                x === 0.3 ? ctx.moveTo(...P(x, f(x))) : ctx.lineTo(...P(x, f(x)));
            }
            ctx.stroke();
        });
    }`);
    const image = path.join(dir, 'figure.png');
    fs.writeFileSync(image, png);
    const out = cli('draft', image, '--panel', '2');
    expect(out).toMatch(/^panel 2 \(offset \d+,\d+\): frame box \[5\d\d/m);
    expect(out).toMatch(/^series: #d62728 line/m);
    expect(out).toMatch(/^next: draft .* --panel 2 --append --labels "x:0,2,4,6,8,10 y:0,25,50,75,100"/m);
    // all labels read, no legend: no montage
    expect(fs.existsSync(path.join(dir, 'figure-panel2-labels.png'))).toBe(false);
    const specFile = path.join(dir, 'spec.json');
    const labels = ['--labels', 'x:0,2,4,6,8,10 y:0,25,50,75,100'];
    // --out alone: the tick labels as read
    const first = cli('draft', image, '--panel', '1', '--out', specFile);
    expect(first).toMatch(/^tick labels read: x:0,2,4,6,8,10 y:0,25,50,75,100 /m);
    expect(first).toMatch(/^wrote .*: xy axes Panel 1, 1 dataset/m);
    expect(cli('draft', image, '--panel', '2', '--append', ...labels, '--out', specFile)).toMatch(/^added to .*: xy axes Panel 2, 1 dataset/m);
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    expect(spec.images).toEqual(['figure.png']);
    expect(spec.axes.map((a) => a.name)).toEqual(['Panel 1', 'Panel 2']);
    expect(spec.axes[1].calibration.x1[0]).toBeCloseTo(520.5, 0);
    expect(spec.datasets.map((d) => d.name)).toEqual(['Series 1', 'Series 1 (Panel 2)']);
    const run = cli('run', specFile, '--quiet');
    expect(run).toMatch(/^verdict: OK, nothing to look at$/m);
    expect(run).toMatch(/axes Panel 1 .*worst error 0(\.\d+)?% of axis/);
    expect(run).toMatch(/axes Panel 2 .*worst error 0(\.\d+)?% of axis/);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const [a, b] = res.datasets;
    expect(a.extraction.area[2]).toBeLessThan(390);
    expect(b.extraction.area[0]).toBeGreaterThan(515);
    expect(a.rows.filter(([x, y]) => Math.abs(y - (10 + 8 * x)) > 1)).toEqual([]);
    expect(b.rows.filter(([x, y]) => Math.abs(y - (90 - 7 * x)) > 1)).toEqual([]);
});

test('heatmap with no color bar ticks given: the bar and its labeled ticks are found', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-heatmap');
    fs.mkdirSync(dir, {
        recursive: true
    });
    // 5 × 4 cells over the plot box, values -1..3 on a blue-to-yellow map;
    // the bar at x 730..750 from -1 (y 500) to 3 (y 100), ticks at halves
    // and labels at integers
    const values = [
        [2.6, 1.9, 0.4, -0.7, 1.2],
        [0.0, 2.2, 2.9, 1.5, -0.2],
        [-0.9, 0.8, 1.7, 2.4, 0.6],
        [1.1, -0.4, 0.3, 2.0, 2.7]
    ];
    await page.goto('/index.html');
    const png = await makeChart(page, `(ctx) => {
        const rgb = (t) => 'rgb(' + [40 + 210 * t, 60 + 170 * t, 160 - 120 * t].map(Math.round).join(',') + ')';
        ${JSON.stringify(values)}.forEach((row, r) => row.forEach((v, c) => {
            ctx.fillStyle = rgb((v + 1) / 4);
            ctx.fillRect(101 + c * 119.6, 101 + r * 99.5, 119.6, 99.5);
        }));
        for (let y = 100; y < 500; y++) { ctx.fillStyle = rgb((500 - y - 0.5) / 400); ctx.fillRect(730, y, 20, 1); }
        ctx.fillStyle = '#000'; ctx.font = '13px sans-serif';
        for (let v = -1; v <= 3; v += 0.5) {
            const y = 500 - (v + 1) * 100;
            ctx.fillRect(751, y - 0.5, 5, 1);
            if (v === Math.round(v)) { ctx.fillText(String(v), 760, y + 4); }
        }
    }`);
    fs.writeFileSync(path.join(dir, 'chart.png'), png);
    const spec = {
        name: 'heatmap',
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
            name: 'Cells',
            axes: 'Chart',
            extract: {
                algorithm: 'heatmap'
            }
        }]
    };
    const specFile = path.join(dir, 'spec.json');
    fs.writeFileSync(specFile, JSON.stringify(spec));
    // no values: the ticks to give them for
    let err = '';
    try {
        cli('run', specFile, '--quiet');
    } catch (e) {
        err = e.stderr + e.stdout;
    }
    expect(err).toMatch(/color bar found \(vertical\); give params.colorBar \{"v1", "v2"\}: the values at p1 \[740,500\] \(label box \[\d+,\d+,\d+,\d+\]\) \(bottom\) and p2 \[740,100\]/);
    spec.datasets[0].extract.params = {
        colorBar: {
            v1: -1,
            v2: 3
        }
    };
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const out = cli('run', specFile, '--quiet');
    expect(out).toMatch(/Cells \[axes Chart\]: 20 points \{.*color bar found: v1 at p1 \[740,500\], v2 at p2 \[740,100\]; 9 ticks, 5 labeled\}/);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const cells = res.datasets[0];
    const at = (k) => cells.fields.indexOf(k);
    for (const row of cells.rows) {
        const v = values[row[at('Row')]][row[at('Col')]];
        expect(Math.abs(row[at('Value')] - v)).toBeLessThan(0.04);
    }
});

test('polar: the grid center, rings and spokes, a label montage and a spec fragment', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-polar');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // a compass: 0° up, angles growing clockwise
    fs.writeFileSync(path.join(dir, 'polar.png'), await makePolar(page, true));
    const img = path.join(dir, 'polar.png');
    const out = cli('polar', img);
    const center = out.match(/^center ([\d.]+),([\d.]+)$/m).slice(1).map(Number);
    expect(Math.abs(center[0] - POLAR.cx)).toBeLessThan(0.1);
    expect(Math.abs(center[1] - POLAR.cy)).toBeLessThan(0.1);
    const list = (name) => out.match(new RegExp('^' + name + ' \\(.*\\): (.*)$', 'm'))[1].split('  ').map(t => +t.split(' ')[1]);
    const rings = list('rings'),
        spokes = list('spokes');
    expect(rings.map((r, k) => Math.abs(r - 50 * (k + 1)) < 0.3), String(rings)).toEqual([true, true, true, true, true]);
    expect(spokes.map((a, k) => Math.abs(a - 45 * k) < 0.15), String(spokes)).toEqual(Array(8).fill(true));
    // every ring and spoke has its label in the montage
    expect(out).not.toMatch(/no label/);
    expect(fs.existsSync(path.join(dir, 'polar-labels.png'))).toBe(true);
    expect(out).toMatch(/next: polar .* --labels "r:\?,\?,\?,\?,\? a:\?,\?,\?,\?,\?,\?,\?,\?"/);
    // the compass labels from east counterclockwise: 90, 45, 0, 315, ...
    const fragment = cli('polar', img, '--labels', 'r:0.2,0.4,0.6,0.8,1.0 a:90,45,0,315,270,225,180,135');
    expect(fragment).toMatch(/^fit residual: r 0(\.\d+)? px .*theta 0(\.\d+)?°/m);
    const axes = JSON.parse(fragment.trim().split('\n').pop());
    expect(axes.type).toBe('polar');
    expect(axes.degrees).toBe(true);
    expect(axes.clockwise).toBe(true);
    expect(axes.rLog).toBe(false);
    expect(axes.checks.length).toBe(9);
    // the fragment in a spec: its checks pass
    const spec = {
        name: 'polar',
        images: ['polar.png'],
        axes: [Object.assign({
            name: 'Compass'
        }, axes)],
        datasets: []
    };
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec));
    cli('run', path.join(dir, 'spec.json'), '--quiet');
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const checks = res.axes[0].checks;
    expect(checks.length).toBe(18);
    for (const c of checks) {
        expect(c.errorPercentOfAxis, JSON.stringify(c)).toBeLessThan(0.2);
    }
});

// wedges of a pie (clockwise from 12 o'clock): color, percent, legend name
const PIE = [
    ['#4c72b0', 35, 'North'],
    ['#dd8452', 25, 'East'],
    ['#55a868', 22.5, 'South'],
    ['#c44e52', 12.5, 'West'],
    ['#8172b3', 5, 'Other']
];
// six radar spokes clockwise from 12 o'clock, center (400, 300), radius
// 200; values 0..1 of the radius
const RADAR_RED = [0.8, 0.55, 0.9, 0.35, 0.7, 0.6];
const RADAR_BLUE = [0.4, 0.75, 0.3, 0.65, 0.2, 0.85];

test('pie and radar axes: the disc and the spokes found, wedges named by color, vertices per spoke', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-pie-radar');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // a donut at (380, 290) with white separators and a legend on the right
    fs.writeFileSync(path.join(dir, 'pie.png'), await makePng(page, 800, 600, `(ctx) => {
        let t = -Math.PI / 2;
        for (const [c, v] of ${JSON.stringify(PIE)}) {
            const t1 = t + v / 100 * 2 * Math.PI;
            ctx.beginPath(); ctx.moveTo(380, 290); ctx.arc(380, 290, 170, t, t1); ctx.closePath();
            ctx.fillStyle = c; ctx.fill();
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
            t = t1;
        }
        ctx.beginPath(); ctx.arc(380, 290, 70, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.font = '14px sans-serif';
        ${JSON.stringify(PIE)}.forEach(([c, v, n], k) => {
            ctx.fillStyle = c; ctx.fillRect(640, 200 + 24 * k, 14, 14);
            ctx.fillStyle = '#222'; ctx.fillText(n, 662, 212 + 24 * k);
        });
    }`));
    fs.writeFileSync(path.join(dir, 'radar.png'), await makePng(page, 800, 600, `(ctx) => {
        const n = 6;
        const pt = (k, f) => [400 + f * 200 * Math.cos(-Math.PI / 2 + k * 2 * Math.PI / n), 300 + f * 200 * Math.sin(-Math.PI / 2 + k * 2 * Math.PI / n)];
        ctx.strokeStyle = '#cccccc'; ctx.lineWidth = 1;
        for (const f of [0.2, 0.4, 0.6, 0.8, 1]) {
            ctx.beginPath();
            for (let k = 0; k <= n; k++) { const p = pt(k % n, f); k ? ctx.lineTo(...p) : ctx.moveTo(...p); }
            ctx.stroke();
        }
        for (let k = 0; k < n; k++) { ctx.beginPath(); ctx.moveTo(400, 300); ctx.lineTo(...pt(k, 1)); ctx.stroke(); }
        const series = (vals, color, fill) => {
            ctx.beginPath();
            vals.forEach((v, k) => { const p = pt(k, v); k ? ctx.lineTo(...p) : ctx.moveTo(...p); });
            ctx.closePath();
            if (fill) { ctx.globalAlpha = 0.25; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1; }
            ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
        };
        series(${JSON.stringify(RADAR_RED)}, '#d62728', false);
        series(${JSON.stringify(RADAR_BLUE)}, '#1f77b4', true);
    }`));
    expect(cli('series', path.join(dir, 'pie.png'))).toContain('looks like a donut chart: 5 wedges around 380,290 (axes type "pie")');
    expect(cli('draft', path.join(dir, 'pie.png'))).toMatch(/looks like a donut chart: 5 wedges .*\nnext: a spec with pie axes and pie-wedges \(pie_radar\.md\)/);
    const name = `e2e_digitize_pie_${Date.now()}_${test.info().workerIndex}`;
    const spec = {
        name,
        images: ['pie.png', 'radar.png'],
        axes: [{
            name: 'Pie',
            type: 'pie'
        }, {
            name: 'Radar',
            type: 'radar',
            image: 1,
            // approximate: refined where the spokes meet
            calibration: {
                center: [398, 303],
                tip: [404, 104]
            },
            min: 0,
            max: 1,
            names: ['A', 'B', 'C', 'D', 'E', 'F']
        }],
        datasets: [{
            name: 'Shares',
            axes: 'Pie',
            extract: {
                algorithm: 'auto',
                names: Object.fromEntries(PIE.map(([c, , n]) => [c, n]))
            }
        }, {
            name: 'Red',
            axes: 'Radar',
            extract: {
                algorithm: 'auto',
                color: '#d62728'
            }
        }, {
            name: 'Blue',
            axes: 'Radar',
            extract: {
                algorithm: 'radar',
                color: '#1f77b4'
            }
        }]
    };
    const specFile = path.join(dir, 'spec.json');
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const out = cli('run', specFile, '--quiet', '--project', '--projects-dir', writableDir, '--export', 'csv');
    // the disc (radius 170 less the separators' white edge) and the spokes
    const nums = (re) => (re.exec(out) || []).slice(1).map(Number);
    const [pcx, pcy, pr, hole, sx, sy] = nums(/axes Pie \(pie, image 0\): pie center ([\d.]+),([\d.]+), radius ([\d.]+), donut hole ([\d.]+), start ([\d.]+),([\d.]+)/);
    expect(Math.hypot(pcx - 380, pcy - 290), out).toBeLessThan(0.3);
    expect(Math.abs(pr - 169.5)).toBeLessThan(1.5);
    expect(Math.abs(hole - 70 / 170)).toBeLessThan(0.02);
    expect(Math.hypot(sx - 380, sy - (290 - pr))).toBeLessThan(1);
    const [rcx, rcy, tx, ty] = nums(/axes Radar \(radar, image 1\): 6 spokes, center ([\d.]+),([\d.]+), tip ([\d.]+),([\d.]+)/);
    expect(Math.hypot(rcx - 400, rcy - 300), out).toBeLessThan(0.3);
    expect(Math.hypot(tx - 400, ty - 100)).toBeLessThan(1);
    expect(out).toMatch(/^  Shares \[axes Pie\]: 5 points \{5 wedges\}$/m);
    expect(out).toMatch(/^  Red \[axes Radar\]: 6 points \{6 of 6 spokes\}$/m);
    expect(out).toMatch(/^verdict: (OK, nothing to look at|checks OK)/m);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const by = Object.fromEntries(res.datasets.map((d) => [d.name, d]));
    expect(by.Shares.fields).toEqual(['Label', 'Percent', 'Start', 'Sweep', 'Color']);
    expect(by.Shares.rows.map((r) => r[0])).toEqual(PIE.map((w) => w[2]));
    by.Shares.rows.forEach((r, i) => expect(Math.abs(r[1] - PIE[i][1]), `${r[0]}: ${r[1]}%`).toBeLessThan(0.15));
    for (const [n, vals] of [
            ['Red', RADAR_RED],
            ['Blue', RADAR_BLUE]
        ]) {
        expect(by[n].fields).toEqual(['Label', 'Value', 'Spoke']);
        expect(by[n].rows.map((r) => r[0])).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
        by[n].rows.forEach((r, k) => expect(Math.abs(r[1] - vals[k]), `${n} ${r[0]}: ${r[1]}`).toBeLessThan(0.012));
    }
    expect(fs.readFileSync(path.join(dir, name + '.csv'), 'utf8').split('\n')[1]).toMatch(/^Label,Percent,Start,Sweep,Color/);

    // the project opens in the app with the same tables
    const projectFile = path.join(writableDir, name + '.tar.gz');
    try {
        await page.goto(`${writableURL}/index.html?project=${name}.tar.gz`);
        await page.waitForFunction(() => window.wpd && wpd.appData.getPlotData().getDatasetCount() === 3);
        const tables = await page.evaluate(() => Object.fromEntries(wpd.appData.getPlotData().getDatasets().map((ds) => {
            wpd.plotDataProvider.setDataSource(ds);
            return [ds.name, wpd.plotDataProvider.getData().rawData];
        })));
        for (const n of ['Shares', 'Red', 'Blue']) {
            expect(tables[n].map((r) => r.map((v) => typeof v === 'number' ? +v.toFixed(6) : v)), n)
                .toEqual(by[n].rows.map((r) => r.map((v) => typeof v === 'number' ? +v.toFixed(6) : v)));
        }
    } finally {
        fs.rmSync(projectFile, {
            force: true
        });
    }
});

// box plots: [x, whisker lo, Q1, median, Q3, whisker hi, outliers]; error
// bars: [x, y, lo, hi] (data units of the standard test chart)
const BOX_PLOTS = [
    [2, 12, 25, 31, 40, 55, [70]],
    [4, 30, 38, 46, 52, 64, []],
    [6, 20, 34, 40.5, 50, 72, [10, 85]],
    [8, 40, 52, 60, 68, 80, []]
];
const ERROR_POINTS = [
    [1, 30, 5, 8],
    [3, 55, 10, 6],
    [5, 42, 4, 4],
    [7, 70, 12, 9],
    [9, 60, 7.5, 15]
];

test('box plots and error bars: boxes with whiskers and outliers, error bars at extracted markers', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-boxes');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    fs.writeFileSync(path.join(dir, 'boxes.png'), await makeChart(page, `(ctx) => {
        const X = (x) => 100 + x * 60, Y = (y) => 500 - y * 4;
        for (const [x, lo, q1, med, q3, hi, out] of ${JSON.stringify(BOX_PLOTS)}) {
            const c = X(x);
            ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(c, Y(q3)); ctx.lineTo(c, Y(hi)); ctx.moveTo(c - 10, Y(hi)); ctx.lineTo(c + 10, Y(hi));
            ctx.moveTo(c, Y(q1)); ctx.lineTo(c, Y(lo)); ctx.moveTo(c - 10, Y(lo)); ctx.lineTo(c + 10, Y(lo));
            ctx.stroke();
            ctx.fillStyle = '#9ecae1';
            ctx.fillRect(c - 22, Y(q3), 44, Y(q1) - Y(q3));
            ctx.strokeStyle = '#1f77b4';
            ctx.strokeRect(c - 22, Y(q3), 44, Y(q1) - Y(q3));
            ctx.strokeStyle = '#ff7f0e';
            ctx.beginPath(); ctx.moveTo(c - 22, Y(med)); ctx.lineTo(c + 22, Y(med)); ctx.stroke();
            ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
            for (const o of out) { ctx.beginPath(); ctx.arc(c, Y(o), 4, 0, 7); ctx.stroke(); }
        }
    }`));
    // markers with error bars of their own color
    fs.writeFileSync(path.join(dir, 'errors.png'), await makeChart(page, `(ctx) => {
        const P = ${CHART.toPixel.toString()};
        ctx.strokeStyle = '#d62728';
        ctx.fillStyle = '#d62728';
        ctx.lineWidth = 1.5;
        for (const [x, y, lo, hi] of ${JSON.stringify(ERROR_POINTS)}) {
            const [cx, cy] = P(x, y);
            const top = P(x, y + hi)[1], bottom = P(x, y - lo)[1];
            ctx.beginPath();
            ctx.moveTo(cx, top); ctx.lineTo(cx, bottom);
            ctx.moveTo(cx - 5, top); ctx.lineTo(cx + 5, top);
            ctx.moveTo(cx - 5, bottom); ctx.lineTo(cx + 5, bottom);
            ctx.stroke();
            ctx.beginPath(); ctx.arc(cx, cy, 5, 0, 7); ctx.fill();
        }
    }`));
    const calibration = {
        x1: [100, 500, 0],
        x2: [700, 500, 10],
        y1: [100, 500, 0],
        y2: [100, 100, 100]
    };
    expect(cli('series', path.join(dir, 'boxes.png'))).toContain('looks like box plots: 4 vertical boxes (algorithm "box-plot")');
    expect(cli('series', path.join(dir, 'errors.png'))).not.toContain('looks like');
    const name = `e2e_digitize_boxes_${Date.now()}_${test.info().workerIndex}`;
    const spec = {
        name,
        images: ['boxes.png', 'errors.png'],
        axes: [{
            name: 'Boxes',
            calibration,
            checks: [{
                px: [400, 500],
                x: 5
            }]
        }, {
            name: 'Errors',
            image: 1,
            calibration,
            checks: [{
                px: [400, 500],
                x: 5
            }]
        }],
        datasets: [{
            name: 'Groups',
            axes: 'Boxes',
            extract: {
                algorithm: 'box-plot'
            }
        }, {
            name: 'Means',
            axes: 'Errors',
            extract: {
                algorithm: 'marker-finder',
                color: '#d62728'
            },
            errorBars: 'y'
        }]
    };
    const specFile = path.join(dir, 'spec.json');
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const out = cli('run', specFile, '--quiet', '--project', '--projects-dir', writableDir);
    expect(out).toMatch(/^  Groups \[axes Boxes\]: 4 points \{4 boxes, 3 outliers; plot area \[[\d.,]+\]\}$/m);
    expect(out).toMatch(/^  Groups Outliers \[axes Boxes\]: 3 points$/m);
    expect(out).toMatch(/^  Means \[axes Errors\]: 5 points \{y error bars 5 of 5; auto|^  Means \[axes Errors\]: 5 points \{y error bars 5 of 5; plot area/m);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const by = Object.fromEntries(res.datasets.map((d) => [d.name, d]));
    expect(by.Groups.fields).toEqual(['X', 'Y', 'Whisker Lo', 'Q1', 'Q3', 'Whisker Hi']);
    BOX_PLOTS.forEach(([x, lo, q1, med, q3, hi], i) => {
        const want = [x, med, lo, q1, q3, hi];
        by.Groups.rows[i].forEach((v, k) => expect(Math.abs(v - want[k]), `box ${i} ${by.Groups.fields[k]}: ${v}`).toBeLessThan(0.3));
    });
    expect(by['Groups Outliers'].rows.map((r) => Math.round(r[1])).sort((a, b) => a - b)).toEqual([10, 70, 85]);
    expect(by.Means.fields).toEqual(['X', 'Y', 'Y Lo', 'Y Hi']);
    ERROR_POINTS.forEach(([x, y, lo, hi], i) => {
        const want = [x, y, y - lo, y + hi];
        by.Means.rows[i].forEach((v, k) => expect(Math.abs(v - want[k]), `point ${i} ${by.Means.fields[k]}: ${v}`).toBeLessThan(0.3));
    });
    expect(by.Means.errorBars).toEqual({
        y: {
            found: 5,
            of: 5,
            mirrored: 0
        }
    });

    // the project opens in the app with the same tables
    const projectFile = path.join(writableDir, name + '.tar.gz');
    try {
        await page.goto(`${writableURL}/index.html?project=${name}.tar.gz`);
        await page.waitForFunction(() => window.wpd && wpd.appData.getPlotData().getDatasetCount() === 3);
        const tables = await page.evaluate(() => Object.fromEntries(wpd.appData.getPlotData().getDatasets().map((ds) => {
            wpd.plotDataProvider.setDataSource(ds);
            const d = wpd.plotDataProvider.getData();
            return [ds.name, [d.fields, d.rawData]];
        })));
        for (const n of ['Groups', 'Groups Outliers', 'Means']) {
            const round = (rows) => rows.map((r) => r.map((v) => typeof v === 'number' ? +v.toFixed(6) : v));
            expect(tables[n][0], n).toEqual(by[n].fields);
            expect(round(tables[n][1]), n).toEqual(round(by[n].rows));
        }
    } finally {
        fs.rmSync(projectFile, {
            force: true
        });
    }
});

test('figures: the figures of a document page, without the body text and captions', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-figures');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // a page: text, a figure with a legend at its right and its caption,
    // more text, a figure of two panels and its caption
    const png = await makePng(page, 1200, 1600, `(ctx) => {
        ctx.fillStyle = '#111';
        ctx.font = '18px serif';
        const para = (y0, n) => {
            for (let k = 0; k < n; k++) {
                ctx.fillText('The measured response follows the model closely over the whole range of inputs we tried.', 100, y0 + 26 * k);
            }
        };
        para(90, 6);
        const plot = (x0, y0, w, h, color) => {
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x0, y0, w, h);
            ctx.font = '14px sans-serif';
            ctx.fillStyle = '#000';
            for (let k = 0; k <= 4; k++) {
                ctx.beginPath();
                ctx.moveTo(x0 + k * w / 4, y0 + h);
                ctx.lineTo(x0 + k * w / 4, y0 + h + 6);
                ctx.stroke();
                ctx.fillText(String(k * 5), x0 + k * w / 4 - 4, y0 + h + 22);
                ctx.fillText(String(k * 25), x0 - 32, y0 + h - k * h / 4 + 5);
            }
            ctx.fillText('Time (s)', x0 + w / 2 - 25, y0 + h + 42);
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x0, y0 + h - 10);
            ctx.lineTo(x0 + w, y0 + 20);
            ctx.stroke();
        };
        plot(220, 300, 560, 330, '#1f77b4');
        // the legend, right of the plot
        ctx.strokeStyle = '#1f77b4';
        ctx.beginPath();
        ctx.moveTo(800, 330);
        ctx.lineTo(830, 330);
        ctx.stroke();
        ctx.fillStyle = '#000';
        ctx.fillText('Measured', 838, 335);
        ctx.font = '18px serif';
        ctx.fillText('Figure 1. The response of the system to a step input, measured and modeled.', 100, 730);
        para(800, 5);
        plot(170, 1000, 360, 300, '#d62728');
        plot(680, 1000, 360, 300, '#2ca02c');
        ctx.font = '18px serif';
        ctx.fillText('Figure 2. Left: the first run. Right: the second run, after the change.', 100, 1400);
        para(1460, 4);
    }`);
    const image = path.join(dir, 'page.png');
    fs.writeFileSync(image, png);
    const out = cli('figures', image, '--crop', path.join(dir, 'figs'));
    expect(out).toMatch(/^2 figures \(reading order\)/);
    const res = JSON.parse(cli('figures', image, '--json'));
    const [a, b] = res.map((f) => f.box);
    // figure 1: the plot, its labels and the legend; not the text above or
    // the caption below
    expect(a[0]).toBeLessThan(180);
    expect(a[2]).toBeGreaterThan(900);
    expect(a[1]).toBeGreaterThan(232);
    expect(a[3]).toBeLessThan(712);
    expect(a[3]).toBeGreaterThan(680);
    // figure 2: both panels
    expect(res[1].panels).toBe(2);
    expect(b[0]).toBeLessThan(140);
    expect(b[2]).toBeGreaterThan(1040);
    expect(b[1]).toBeGreaterThan(932);
    expect(b[3]).toBeLessThan(1382);
    expect(fs.existsSync(path.join(dir, 'figs', 'page-fig2.png'))).toBe(true);

    // two columns, a figure in each with its own caption: two figures
    const two = await makePng(page, 1200, 800, `(ctx) => {
        ctx.font = '16px serif';
        ctx.fillStyle = '#111';
        for (const x0 of [60, 640]) {
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x0 + 60, 120, 400, 300);
            ctx.font = '14px sans-serif';
            for (let k = 0; k <= 4; k++) {
                ctx.fillText(String(k * 5), x0 + 56 + k * 100, 442);
                ctx.fillText(String(k * 25), x0 + 26, 425 - k * 75);
            }
            ctx.font = '16px serif';
            ctx.fillText('Figure ' + (x0 < 600 ? 1 : 2) + '. The output of the second stage over time.', x0, 500);
            for (let k = 0; k < 5; k++) {
                ctx.fillText('Body text of the column runs on here, line after line.', x0, 560 + 24 * k);
            }
        }
    }`);
    const twoImage = path.join(dir, 'two.png');
    fs.writeFileSync(twoImage, two);
    const cols = JSON.parse(cli('figures', twoImage, '--json'));
    expect(cols.length).toBe(2);
    expect(cols[0].box[2]).toBeLessThan(640);
    expect(cols[1].box[0]).toBeGreaterThan(560);
});

test('figures: small panels with hairline axes on a page full of text, also rendered large', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-figures-text');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    for (const k of [1, 3]) {
        // two columns of text; six L-shaped panels in the right one
        const png = await makePng(page, 1700 * k, 2400 * k, `(ctx) => {
            ctx.scale(${k}, ${k});
            ctx.fillStyle = '#111';
            ctx.font = '22px serif';
            const line = 'The measured response follows the model closely over the whole range of inputs tried.';
            for (let y = 80; y < 2340; y += 27) {
                ctx.fillText(line, 90, y, 720);
                if (y < 900 || y > 1560) {
                    ctx.fillText(line, 880, y, 720);
                }
            }
            for (let p = 0; p < 6; p++) {
                const x = 960 + 225 * (p % 3), y = 990 + 250 * Math.floor(p / 3);
                ctx.fillStyle = '#000';
                ctx.fillRect(x, y, 1.2, 190);
                ctx.fillRect(x, y + 190, 180, 1.2);
                ctx.font = '13px sans-serif';
                for (let t = 0; t <= 3; t++) {
                    ctx.fillText((0.2 * t).toFixed(1), x - 26, y + 185 - 55 * t);
                    ctx.fillText(String(t), x + 8 + 50 * t, y + 208);
                }
                ctx.fillStyle = '#1f77b4';
                for (let q = 0; q < 40; q++) {
                    ctx.fillRect(x + 8 + 4 * q, y + 30 + 3 * q + 17 * Math.sin(q * 2.4), 2, 2);
                }
            }
        }`);
        const image = path.join(dir, 'page' + k + '.png');
        fs.writeFileSync(image, png);
        const res = JSON.parse(cli('figures', image, '--json'));
        expect(res.map((f) => f.panels), 'at ' + k + 'x').toEqual([6]);
        const b = res[0].box.map((v) => v / k);
        expect(b[0]).toBeGreaterThan(820);
        expect(b[0]).toBeLessThan(940);
        expect(b[1]).toBeGreaterThan(900);
        expect(b[1]).toBeLessThan(990);
        expect(b[2]).toBeGreaterThan(1585);
        expect(b[3]).toBeGreaterThan(1440);
        expect(b[3]).toBeLessThan(1545);
    }
});

test('run: points past the calibration ticks are fine inside the plot frame, not outside it', async ({
    page
}) => {
    const dir = test.info().outputPath('digitize-outside');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    fs.writeFileSync(path.join(dir, 'chart.png'), await makePng(page, 800, 600, `(ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(100, 50, 600, 450);
    }`));
    // ticks only over the middle of the axes
    const run = (points) => {
        const spec = path.join(dir, 'spec.json');
        fs.writeFileSync(spec, JSON.stringify({
            name: 'outside',
            images: ['chart.png'],
            axes: [{
                name: 'Plot',
                type: 'xy',
                calibration: {
                    x1: [300, 500, 1],
                    x2: [500, 500, 2],
                    y1: [100, 350, 1],
                    y2: [100, 250, 2]
                }
            }],
            datasets: [{
                name: 'A',
                axes: 'Plot',
                points: points.map((px) => ({
                    px
                }))
            }]
        }));
        return cli('run', spec);
    };
    expect(run([
        [650, 80],
        [400, 300]
    ])).not.toContain('outside the calibrated area');
    expect(run([
        [760, 80],
        [400, 300]
    ])).toContain('1 point(s) lie well outside the calibrated area');
});

test('draft: a right-hand y axis becomes a second axes on the same x', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-right-axis');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // left y 0..100, right y 0..1: the red line is read against the right
    // axis, y = 0.9 - 0.06 x
    const png = await makeChart(page, `(ctx) => {
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        for (let v = 0; v <= 10; v += 2) {
            const x = 100 + 60 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, 508);
            ctx.stroke();
            ctx.fillText(String(v), x, 526);
        }
        for (let v = 0; v <= 100; v += 20) {
            const y = 500 - 4 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(99, y);
            ctx.lineTo(92, y);
            ctx.moveTo(701, y);
            ctx.lineTo(708, y);
            ctx.stroke();
            ctx.textAlign = 'right';
            ctx.fillText(String(v), 86, y + 5);
            ctx.textAlign = 'left';
            ctx.fillText((v / 100).toFixed(1), 714, y + 5);
        }
        ctx.strokeStyle = '#1f77b4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(100 + 60 * 0.3, 500 - 4 * (20 + 6 * 0.3));
        ctx.lineTo(100 + 60 * 9.7, 500 - 4 * (20 + 6 * 9.7));
        ctx.stroke();
        ctx.strokeStyle = '#d62728';
        ctx.beginPath();
        ctx.moveTo(100 + 60 * 0.3, 500 - 400 * (0.9 - 0.06 * 0.3));
        ctx.lineTo(100 + 60 * 9.7, 500 - 400 * (0.9 - 0.06 * 9.7));
        ctx.stroke();
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const out = cli('draft', image);
    expect(out).toMatch(/^right y axis \(x 70\d(\.\d+)?\): 6 major ticks/m);
    // the right axis' labels read too
    expect(out).toMatch(/^proposed: x:0,2,4,6,8,10 y:0,20,40,60,80,100 r:0,0\.2,0\.4,0\.6,0\.8,1 \(/m);
    expect(out).toMatch(/--labels "x:0,2,4,6,8,10 y:0,20,40,60,80,100 r:0,0\.2,0\.4,0\.6,0\.8,1"/);
    expect(out).not.toMatch(/r1\.\. right axis/);
    const specFile = path.join(dir, 'spec.json');
    const made = cli('draft', image, '--labels', 'x:0,2,4,6,8,10 y:0,20,40,60,80,100 r:0,0.2,0.4,0.6,0.8,1', '--out', specFile);
    expect(made).toMatch(/fit residual: x 0 px, y 0 px, right 0 px/);
    expect(made).toMatch(/the right axis is "Plot \(right\)"/);
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    expect(spec.axes.map((a) => a.name)).toEqual(['Plot', 'Plot (right)']);
    expect(spec.axes[1].calibration.x2).toEqual(spec.axes[0].calibration.x2);
    expect(spec.axes[1].calibration.y2[0]).toBeCloseTo(700.5, 0);
    expect(spec.axes[1].calibration.y2[2]).toBe(1);
    const red = spec.datasets.findIndex((d) => d.extract.color === '#d62728');
    cli('run', specFile, '--quiet', '--set', `datasets[${red}].axes=Plot (right)`);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const rows = res.datasets[red].rows;
    expect(rows.filter(([x, y]) => Math.abs(y - (0.9 - 0.06 * x)) > 0.006)).toEqual([]);
});

test('draft --clean: a tilted, uneven, specked scan straightened and cleaned, the edits saved in the project', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-clean');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // the chart of the draft test, turned 1.5° on a paper darkening to the
    // right, with a few dark specks
    const png = await makePng(page, 800, 600, `(ctx) => {
        const g = ctx.createLinearGradient(0, 0, 800, 0);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(1, '#b8b8b0');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 800, 600);
        ctx.translate(400, 300);
        ctx.rotate(1.5 * Math.PI / 180);
        ctx.translate(-400, -300);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(100, 100, 600, 400);
        ctx.fillStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        for (let v = 0; v <= 10; v += 2) {
            const x = 100 + 60 * v;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, 508);
            ctx.stroke();
            ctx.fillText(String(v), x, 526);
        }
        ctx.textAlign = 'right';
        for (let v = 0; v <= 100; v += 20) {
            const y = 500 - 4 * v;
            ctx.beginPath();
            ctx.moveTo(99, y);
            ctx.lineTo(92, y);
            ctx.stroke();
            ctx.fillText(String(v), 86, y + 5);
        }
        ctx.strokeStyle = '#1f77b4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(100 + 60 * 0.3, 500 - 4 * (20 + 6 * 0.3));
        ctx.lineTo(100 + 60 * 9.7, 500 - 4 * (20 + 6 * 9.7));
        ctx.stroke();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        let seed = 7;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        ctx.fillStyle = '#303030';
        for (let k = 0; k < 2500; k++) {
            ctx.fillRect(Math.floor(rnd() * 800), Math.floor(rnd() * 600), 1, 1);
        }
    }`);
    const image = path.join(dir, 'scan.png');
    fs.writeFileSync(image, png);
    const out = cli('draft', image, '--clean');
    expect(out).toMatch(/^clean: tilted 1\.[45]\d*°, uneven paper .* -> flatten, rotate$/m);
    // light specks are left: a median filter would wear thin ticks away
    expect(out).toMatch(/--clean --labels/);
    const specFile = path.join(dir, 'spec.json');
    cli('draft', image, '--clean', '--labels', 'x:0,2,4,6,8,10 y:0,20,40,60,80,100', '--out', specFile, '--name', 'cleaned');
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    expect(spec.imageEdits[0].map((o) => o.type)).toEqual(['flatten', 'rotate']);
    expect(spec.imageEdits[0][1].degrees).toBeCloseTo(-1.5, 0);
    // the line is the one series: the specks left are not a dotted series
    expect(spec.datasets.length).toBe(1);
    const blue = spec.datasets[0];
    const run = cli('run', specFile, '--quiet', '--project', '--projects-dir', dir);
    expect(run).toMatch(/worst error 0(\.[0-2]\d*)?% of axis/);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const rows = res.datasets.find((d) => d.name === blue.name).rows;
    expect(rows.length).toBeGreaterThan(50);
    expect(rows.filter(([x, y]) => Math.abs(y - (20 + 6 * x)) > 1)).toEqual([]);
    // the project keeps the original image and the edits
    const tar = require('node:zlib').gunzipSync(fs.readFileSync(path.join(dir, 'cleaned.tar.gz'))).toString('latin1');
    expect(tar).toContain('"imageEdits":{"0":{"1":{"ops":[{"type":"flatten"');
});

test('draft: series named from labels written beside the curves', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-inline-labels');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // three curves with no legend: a label at the right end of two (one
    // black text, one in the curve's color) and one above the middle of the
    // third; and a title in the plot
    const png = await makeChart(page, `(ctx) => {
        const P = ${CHART.toPixel.toString()};
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        for (let v = 0; v <= 10; v += 2) {
            const x = 100 + 60 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, 508);
            ctx.stroke();
            ctx.fillText(String(v), x, 526);
        }
        ctx.textAlign = 'right';
        for (let v = 0; v <= 100; v += 20) {
            const y = 500 - 4 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(99, y);
            ctx.lineTo(92, y);
            ctx.stroke();
            ctx.fillText(String(v), 86, y + 5);
        }
        const curve = (f, color, x1) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let x = 0.2; x <= x1; x += 0.05) {
                x === 0.2 ? ctx.moveTo(...P(x, f(x))) : ctx.lineTo(...P(x, f(x)));
            }
            ctx.stroke();
        };
        curve((x) => 15 + 2 * x, '#1f77b4', 8.5);
        curve((x) => 40 + 3 * x, '#d62728', 8.5);
        curve((x) => 80 - 3 * x, '#2ca02c', 9.8);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#000';
        ctx.fillText('Low', ...P(8.65, 15 + 2 * 8.5 - 1));
        ctx.fillStyle = '#d62728';
        ctx.fillText('High', ...P(8.65, 40 + 3 * 8.5 - 1));
        ctx.fillStyle = '#000';
        ctx.fillText('Falling', ...P(4.6, 80 - 3 * 4.5 + 3));
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText('Three runs', 360, 130);
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const out = cli('draft', image);
    expect(out).toMatch(/#1f77b4 line label L\d/);
    expect(out).toMatch(/#d62728 line label L\d/);
    expect(out).toMatch(/#2ca02c line label L\d/);
    expect(out).toMatch(/--names "L1:\?,L2:\?,L3:\?"/);
    const json = JSON.parse(cli('draft', image, '--json'));
    const tagOf = Object.fromEntries(json.series.map((c) => [c.hex, c.legend]));
    // the labels' boxes are where they were written
    const box = (hex) => json.labels.find((l) => l.tag === tagOf[hex]).box;
    expect(box('#1f77b4')[0]).toBeGreaterThan(610);
    expect(box('#1f77b4')[3]).toBeGreaterThan(360);
    expect(box('#d62728')[3]).toBeLessThan(300);
    expect(box('#2ca02c')[0]).toBeLessThan(400);
    const specFile = path.join(dir, 'spec.json');
    const names = `${tagOf['#1f77b4']}:Low,${tagOf['#d62728']}:High,${tagOf['#2ca02c']}:Falling`;
    cli('draft', image, '--labels', 'x:0,2,4,6,8,10 y:0,20,40,60,80,100', '--names', names, '--out', specFile);
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    expect(Object.fromEntries(spec.datasets.map((d) => [d.extract.color, d.name]))).toEqual({
        '#1f77b4': 'Low',
        '#d62728': 'High',
        '#2ca02c': 'Falling'
    });
    // the labels are left out of the extraction
    const run = cli('run', specFile, '--quiet');
    expect(run).toMatch(/^verdict: OK, nothing to look at$/m);
});

test('draft: a y axis broken in two scales gets an axis break', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-axis-break');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // y ticks every 80 px: 0, 10, 20 below the break (8 px per unit), 100,
    // 150, 200 above it (1.6 px per unit), break marks across the axis between;
    // a blue line in the lower part, a red one in the upper
    const png = await makeChart(page, `(ctx) => {
        const lowY = (v) => 500 - 8 * v,
            highY = (v) => 260 - 1.6 * (v - 100);
        const X = (x) => 100 + 60 * x;
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        for (let v = 0; v <= 10; v += 2) {
            const x = X(v) + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, 508);
            ctx.stroke();
            ctx.fillText(String(v), x, 526);
        }
        ctx.textAlign = 'right';
        const tick = (y, v) => {
            ctx.beginPath();
            ctx.moveTo(99, y + 0.5);
            ctx.lineTo(92, y + 0.5);
            ctx.stroke();
            ctx.fillText(String(v), 86, y + 5);
        };
        [0, 10, 20].forEach((v) => tick(lowY(v), v));
        [100, 150, 200].forEach((v) => tick(highY(v), v));
        ctx.beginPath();
        ctx.moveTo(93, 296);
        ctx.lineTo(107, 290);
        ctx.moveTo(93, 310);
        ctx.lineTo(107, 304);
        ctx.stroke();
        const curve = (f, toY, color) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let x = 0.2; x <= 9.8; x += 0.05) {
                x === 0.2 ? ctx.moveTo(X(x), toY(f(x))) : ctx.lineTo(X(x), toY(f(x)));
            }
            ctx.stroke();
        };
        curve((x) => 2 + 1.5 * x, lowY, '#1f77b4');
        curve((x) => 110 + 8 * x, highY, '#d62728');
    }`);
    const image = path.join(dir, 'chart.png');
    fs.writeFileSync(image, png);
    const out = cli('draft', image);
    expect(out).toMatch(/^y axis .*: 6 major ticks/m);
    const specFile = path.join(dir, 'spec.json');
    const made = cli('draft', image, '--labels', 'x:0,2,4,6,8,10 y:0,10,20,100,150,200', '--names', '#1f77b4:Low,#d62728:High', '--out', specFile);
    expect(made).toMatch(/^broken y axis: the ticks need two scales; a break added with the part 100\.\.200/m);
    expect(made).toMatch(/fit residual: x 0 px, y 0(\.\d+)? px$/m);
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    expect(spec.axes[0].calibration.y1[2]).toBe(0);
    expect(spec.axes[0].calibration.y2[2]).toBe(20);
    expect(spec.axes[0].breaks.y).toHaveLength(1);
    const run = cli('run', specFile, '--quiet');
    expect(run).toMatch(/^verdict: OK, nothing to look at$/m);
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const rows = (n) => res.datasets.find((d) => d.name === n).rows;
    expect(rows('Low').length).toBeGreaterThan(20);
    expect(rows('Low').filter(([x, y]) => Math.abs(y - (2 + 1.5 * x)) > 0.2)).toEqual([]);
    expect(rows('High').length).toBeGreaterThan(20);
    expect(rows('High').filter(([x, y]) => Math.abs(y - (110 + 8 * x)) > 1)).toEqual([]);
});

// A vector PDF drawn by hand: frame 50..350 x 50..250 pt, x 0..10 and y
// 0..100 with ticks and Helvetica labels; data clipped to the frame.
function vectorChartPdf() {
    const X = (x) => 50 + 30 * x,
        Y = (y) => 50 + 2 * y;
    const f = (v) => +v.toFixed(3);
    // Helvetica digits are 0.556 em wide
    const label = (text, x, y, size = 8) => `BT /F1 ${size} Tf ${f(x)} ${f(y)} Td (${text}) Tj ET\n`;
    const width = (text, size = 8) => text.length * 0.556 * size;
    let c = '0 0 0 RG 1 w 50 50 300 200 re S\n';
    for (let x = 0; x <= 10; x += 2) {
        c += `${X(x)} 50 m ${X(x)} 46 l S\n` + label(String(x), X(x) - width(String(x)) / 2, 36);
    }
    for (let y = 0; y <= 100; y += 20) {
        c += `50 ${Y(y)} m 46 ${Y(y)} l S\n` + label(String(y), 44 - width(String(y)), Y(y) - 2.9);
    }
    c += 'q 50 50 300 200 re W n\n';
    // a blue polyline y = x^2 and a dashed red line
    c += '0 0 1 RG 1.5 w ' + VECTOR_LINE.map(([x, y], i) => `${X(x)} ${Y(y)} ${i ? 'l' : 'm'}`).join(' ') + ' S\n';
    c += `1 0 0 RG 1 w [4 2] 0 d ${X(0)} ${Y(50)} m ${X(10)} ${Y(80)} l S [] 0 d\n`;
    // green squares, then purple circles (Bezier) placed by a transform
    for (const [x, y] of VECTOR_SQUARES) {
        c += `0 0.5 0 rg ${f(X(x) - 2)} ${f(Y(y) - 2)} 4 4 re f\n`;
    }
    const r = 2.5,
        k = 0.5523 * r;
    for (const [x, y] of VECTOR_CIRCLES) {
        c += `q 1 0 0 1 ${X(x)} ${Y(y)} cm 0.5 0 0.5 rg ${r} 0 m ${r} ${f(k)} ${f(k)} ${r} 0 ${r} c ${f(-k)} ${r} ${-r} ${f(k)} ${-r} 0 c ` +
            `${-r} ${f(-k)} ${f(-k)} ${-r} 0 ${-r} c ${f(k)} ${-r} ${r} ${f(-k)} ${r} 0 c f Q\n`;
    }
    c += 'Q\n';
    // a legend inside the frame: the line's handle and its name
    c += '0 0 1 RG 1.5 w 60 235 m 80 235 l S\n0 0 0 rg ' + label('quadratic', 84, 232.1);
    // page 2: bars on y 0..50 over categories A..D
    let b = '0 0 0 RG 1 w 50 50 300 200 re S\n';
    for (let y = 0; y <= 50; y += 10) {
        b += `50 ${50 + 4 * y} m 46 ${50 + 4 * y} l S\n` + label(String(y), 44 - width(String(y)), 50 + 4 * y - 2.9);
    }
    VECTOR_BARS.forEach(([name, v], i) => {
        const x = X(2 + 2 * i);
        b += `0.2 0.4 0.8 rg ${x - 15} 50 30 ${4 * v} re f\n0 0 0 rg ` + label(name, x - 2.7, 36);
    });
    return makePdf([c, b]);
}
const VECTOR_LINE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => [x, x * x]);
const VECTOR_SQUARES = [
    [1, 20],
    [3, 45],
    [5, 60],
    [7, 52],
    [9, 80]
];
const VECTOR_CIRCLES = [
    [2, 70],
    [4, 30],
    [6, 90],
    [8, 10]
];
const VECTOR_BARS = [
    ['A', 12.5],
    ['B', 33],
    ['C', 47.25],
    ['D', 21]
];

test('vectors: exact series, axes and bars from a vector PDF', async () => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-vectors');
    fs.mkdirSync(dir, {
        recursive: true
    });
    const pdf = path.join(dir, 'figure.pdf');
    fs.writeFileSync(pdf, vectorChartPdf());

    // at scale 3 the frame is 150..1050 x 150..750 px
    const out = cli('vectors', pdf);
    expect(out).toMatch(/^page 1 of 2, 1200x900 px/);
    expect(out).toMatch(/^frame 1 \[.*\]: xy axes from ticks, residual x 0 px, y 0 px$/m);
    expect(out).toMatch(/^  1 line #0000ff 4\.5 px solid: 11 points, bbox \[150,150,1050,750\], frame 1, legend "quadratic"$/m);
    expect(out).toMatch(/^  2 line #ff0000 3 px dashed 12,6: 2 points/m);
    expect(out).toMatch(/^  3 markers #008000 square 12x12 px filled: 5 points/m);
    expect(out).toMatch(/^  4 markers #800080 circle 15x15 px filled: 4 points/m);
    const res = JSON.parse(cli('vectors', pdf, '--json'));
    const axes = res.axes[0].spec;
    expect(axes.calibration.x1.slice(0, 1).concat(axes.calibration.x1[2])).toEqual([150, 0]);
    expect(axes.calibration.x2[0]).toBe(1050);
    expect(axes.calibration.y1.slice(1)).toEqual([750, 0]);
    expect(axes.calibration.y2.slice(1)).toEqual([150, 100]);
    expect(axes.checks.length).toBe(8);

    const bars = JSON.parse(cli('vectors', pdf, '--page', '2', '--json'));
    expect(bars.axes[0].spec.type).toBe('bar');
    expect(bars.series.map((s) => [s.kind, s.count, s.labels])).toEqual([
        ['bars', 4, ['A', 'B', 'C', 'D']]
    ]);

    // the page images as prepare renders them, then the exact points
    cli('prepare', pdf, '--out', dir);
    // and the plot cut out of page 1, with the same box for the vectors
    const box = '100,100,1100,800';
    cli('crop', path.join(dir, 'images', 'figure_p1.png'), '--box', box, '--out', path.join(dir, 'images', 'crop.png'));
    const cropped = JSON.parse(cli('vectors', pdf, '--box', box, '--json'));
    const vector = (series, extra = {}) => Object.assign({
        pdf: 'figure.pdf',
        page: 1,
        series
    }, extra);
    const spec = {
        name: 'vectors',
        images: ['images/figure_p1.png', 'images/figure_p2.png', 'images/crop.png'],
        axes: [Object.assign({
            name: 'Chart'
        }, axes), Object.assign({
            name: 'Bars',
            image: 1
        }, bars.axes[0].spec), Object.assign({
            name: 'Crop',
            image: 2
        }, cropped.axes[0].spec)],
        datasets: [{
            name: 'Line',
            axes: 'Chart',
            vector: vector(1)
        }, {
            name: 'Squares',
            axes: 'Chart',
            vector: {
                pdf: 'figure.pdf',
                color: '#008000'
            }
        }, {
            name: 'Circles',
            axes: 'Chart',
            vector: vector(4)
        }, {
            name: 'Bars',
            axes: 'Bars',
            vector: vector(1, {
                page: 2
            })
        }, {
            // one panel's points: x 0..5 (150..600 px at scale 3)
            name: 'Left circles',
            axes: 'Chart',
            vector: vector(4, {
                within: [0, 0, 600, 1000]
            })
        }, {
            name: 'Cropped circles',
            axes: 'Crop',
            vector: vector(4, {
                box: box.split(',').map(Number)
            })
        }]
    };
    const specFile = path.join(dir, 'spec.json');
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const run = cli('run', specFile, '--quiet');
    expect(run).toMatch(/axes Chart \(xy, image 0\): 8 checks, worst error 0% of axis/);
    expect(run).toMatch(/verdict: OK, nothing to look at/);
    const results = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    const rows = Object.fromEntries(results.datasets.map((d) => [d.name, d.rows]));
    const close = (got, want) => {
        expect(got.length).toBe(want.length);
        got.forEach((r, i) => r.forEach((v, k) => typeof v === 'number' ? expect(Math.abs(v - want[i][k])).toBeLessThan(1e-3) :
            expect(v).toBe(want[i][k])));
    };
    close(rows.Line, VECTOR_LINE);
    close(rows.Squares, VECTOR_SQUARES);
    close(rows.Circles, VECTOR_CIRCLES);
    close(rows['Cropped circles'], VECTOR_CIRCLES);
    expect(VECTOR_CIRCLES.some((r) => r[0] > 5)).toBe(true);
    close(rows['Left circles'], VECTOR_CIRCLES.filter((r) => r[0] <= 5));
    close(rows.Bars, VECTOR_BARS);
});

test('series: the small dots of a scatter plot are one series, not split into made-up shapes or dotted lines', async ({
    page
}) => {
    test.setTimeout(120000);
    const dir = test.info().outputPath('digitize-dots');
    fs.mkdirSync(dir, {
        recursive: true
    });
    await page.goto('/index.html');
    // 400 dots 4 px (marker shapes) or 3 px wide (dotted lines), many
    // overlapping, around a falling line
    for (const r of [2, 1.4]) {
        const png = await makeChart(page, `(ctx) => {
            let seed = 11;
            const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
            ctx.fillStyle = '#4040ff';
            for (let k = 0; k < 400; k++) {
                const x = 0.2 + 9.6 * rnd(),
                    y = 90 - 7 * x + 25 * (rnd() - 0.5);
                ctx.beginPath();
                ctx.arc(100 + 60 * x, 500 - 4 * y, ${r}, 0, 2 * Math.PI);
                ctx.fill();
            }
        }`);
        const image = path.join(dir, `dots-${r}.png`);
        fs.writeFileSync(image, png);
        const out = cli('series', image);
        expect(out).toMatch(/#4040ff\s+(markers|dotted)/);
        expect(out).not.toMatch(/shapes:|styles:/);
    }
});
