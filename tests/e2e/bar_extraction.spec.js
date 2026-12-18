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

// Bar extraction in the app: bar axes, the bar color from the palette chips,
// and a chart with a legend swatch and error bars in the bar color, which
// used to come out as extra bars.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    clickImage,
    expectPopupVisible,
    calibrateAxesDialogButton,
    datasetValues,
    closeStartPopup,
    menu,
    download,
} = require('./helpers');

async function calibrateBars(page, categories = '') {
    // the axes popup opens with a new image
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-bar').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await expect(page.locator('#bar-axes-sidebar')).toBeVisible();
    await clickImage(page, 100, 500);
    await clickImage(page, 100, 100);
    await page.fill('#bar-axes-p1', '0');
    await page.fill('#bar-axes-p2', '100');
    await page.fill('#bar-axes-categories', categories);
    await page.locator('#bar-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
}

// values 40, 75.5, 55, 90.25 on 0..100 over py 500..100 (4 px per unit)
const BARS = [
    [200, 40],
    [320, 75.5],
    [440, 55],
    [560, 90.25]
];

const draw = `(ctx) => {
    ctx.fillStyle = '#4c72b0';
    ctx.strokeStyle = '#4c72b0';
    ctx.lineWidth = 2;
    for (const [x, v] of ${JSON.stringify(BARS)}) {
        const top = 500 - 4 * v;
        ctx.fillRect(x - 30, top, 60, 500 - top);
        // an error bar of +-5 with caps
        ctx.beginPath();
        ctx.moveTo(x, top - 20);
        ctx.lineTo(x, top + 20);
        ctx.moveTo(x - 8, top - 20);
        ctx.lineTo(x + 8, top - 20);
        ctx.stroke();
    }
    // the legend swatch and its text
    ctx.fillRect(600, 120, 24, 12);
    ctx.fillStyle = '#000';
    ctx.font = '14px sans-serif';
    ctx.fillText('Revenue', 630, 131);
}`;

test('bar extraction ignores the legend swatch and error bars', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, draw));
    await calibrateBars(page);

    // the bar color from its chip
    await page.locator('#color-button').click();
    await page.locator('#color-picker-dominant-colors .color-option-box[style*="rgb(76, 114, 176)"]').click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    await expect(page.locator('#auto-extract-algo-name')).toHaveValue('barExtraction');
    await expect(page.locator('#algo-param-delVal')).toHaveValue('1.5');
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(4);
    // labels in order, and the bar ends in image pixels (the values also
    // carry the clicked calibration's error)
    const rows = await page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            out.push([p.metadata.label, p.x, p.y]);
        }
        return out;
    });
    expect(rows.map(r => r[0])).toEqual(['Bar0', 'Bar1', 'Bar2', 'Bar3']);
    rows.forEach(([, x, y], k) => {
        expect(Math.abs(x - BARS[k][0]), `bar ${k} center`).toBeLessThan(0.6);
        expect(Math.abs(y - (500 - 4 * BARS[k][1])), `bar ${k} end`).toBeLessThan(0.3);
    });
});

// stacked segments (values 0..100 over py 500..100): three layers, three
// categories
const STACK = [
    ['#4c72b0', [20, 30, 15]],
    ['#dd8452', [25, 10, 30]],
    ['#55a868', [15, 35, 20]]
];

test('All Colors: stacked bars become a dataset per color, with categories and segments', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {
        const tops = [0, 0, 0];
        for (const [color, vals] of ${JSON.stringify(STACK)}) {
            ctx.fillStyle = color;
            vals.forEach((v, c) => {
                ctx.fillRect(170 + c * 180, 500 - 4 * (tops[c] + v), 80, 4 * v);
                tops[c] += v;
            });
        }
    }`));
    await calibrateBars(page, 'Q1, Q2, Q3');
    await expect(page.locator('#bar-extraction-controls')).toBeVisible();
    await page.locator('#bar-all-colors-btn').click();
    await expect.poll(() => page.evaluate(() => wpd.appData.getPlotData().getDatasets().length)).toBe(3);
    const result = await page.evaluate(() => {
        const pd = wpd.appData.getPlotData();
        return pd.getDatasets().map(ds => {
            const ad = pd.getAutoDetectionDataForDataset(ds);
            const rows = [];
            for (let i = 0; i < ds.getCount(); i++) {
                rows.push(ds.getPixel(i).metadata);
            }
            return {
                name: ds.name,
                color: ad.fgColor,
                keys: ds.getMetadataKeys(),
                rows: rows
            };
        });
    });
    expect(result.map(r => r.name)).toEqual(['Default Dataset', 'Dataset 1', 'Dataset 2']);
    expect(result.map(r => r.color)).toEqual([
        [76, 114, 176],
        [221, 132, 82],
        [85, 168, 104]
    ]);
    for (const r of result) {
        expect(r.rows.map(m => m.label)).toEqual(['Q1', 'Q2', 'Q3']);
    }
    expect(result[0].keys).toEqual(['label']);
    for (const k of [1, 2]) {
        expect(result[k].keys).toEqual(['label', 'base', 'segment']);
        // segments are differences of two clicked-calibration values
        result[k].rows.forEach((m, c) => expect(Math.abs(m.segment - STACK[k][1][c]), `${k}/${c}`).toBeLessThan(0.15));
    }

    // the categories and the extraction are saved with the project
    await closeStartPopup(page);
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'e2e_bars');
    const file = await download(page, () => page.locator('#export-json-window input[value="Download JSON"]').click());
    const json = JSON.parse(file.text());
    expect(json.axesColl[0].metadata.categories).toEqual(['Q1', 'Q2', 'Q3']);
    expect(json.datasetColl.map(d => d.metadataKeys)).toEqual([
        ['label'],
        ['label', 'base', 'segment'],
        ['label', 'base', 'segment']
    ]);
    expect(json.datasetColl[1].autoDetectionData.algorithm.algoType).toBe('BarExtractionAlgo');
});
