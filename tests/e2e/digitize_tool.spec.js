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
    const lines = cli('lines', image);
    expect(lines).toMatch(/"y":500,"x0":99,"x1":701/);
    expect(lines).toMatch(/"x":100,"y0":99,"y1":501/);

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
