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

// Area charts: picking an area's color suggests Area Fill; a stacked layer
// gets lower and height columns; translucent areas that overlap are read
// under each other; the algorithm is saved with the project.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    menu,
    download,
    expectPopupVisible,
    closeStartPopup,
} = require('./helpers');

// x 0..10 over px 100..700, y 0..100 over px 500..100 (calibrateXY)
const lowerY = (x) => 30 + 10 * Math.sin(x / 1.5);
const upperH = (x) => 20 + 8 * Math.cos(x / 2);

const stacked = `(ctx) => {
    const X = (x) => 100 + x * 60, Y = (y) => 500 - y * 4;
    const lowerY = ${lowerY.toString()}, upperH = ${upperH.toString()};
    const layer = (top, bottom, color) => {
        ctx.beginPath();
        ctx.moveTo(X(0), Y(bottom(0)));
        for (let x = 0; x <= 10.0001; x += 0.05) ctx.lineTo(X(x), Y(top(x)));
        for (let x = 10; x >= -0.0001; x -= 0.05) ctx.lineTo(X(x), Y(bottom(x)));
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
    };
    layer(lowerY, () => 0, '#4c72b0');
    layer((x) => lowerY(x) + upperH(x), lowerY, '#dd8452');
    // the frame, and legend swatches inside it
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
    ctx.strokeRect(100.5, 100.5, 600, 400);
    ctx.fillStyle = '#4c72b0'; ctx.fillRect(600, 120, 20, 12);
    ctx.fillStyle = '#dd8452'; ctx.fillRect(600, 140, 20, 12);
    ctx.fillStyle = '#000'; ctx.font = '13px sans-serif';
    ctx.fillText('Base', 626, 131); ctx.fillText('Extra', 626, 151);
}`;

// the palette chip nearest a color
async function pickColor(page, rgb) {
    await page.locator('#color-button').click();
    const chips = page.locator('#color-picker-dominant-colors .color-option-box');
    const styles = await chips.evaluateAll(els => els.map(e => getComputedStyle(e).backgroundColor));
    const dist = (s) => {
        const c = s.match(/\d+/g).map(Number);
        return Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2]);
    };
    const best = styles.reduce((b, s, i) => dist(s) < dist(styles[b]) ? i : b, 0);
    expect(dist(styles[best])).toBeLessThan(6);
    await chips.nth(best).click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
}

async function rows(page) {
    return page.evaluate(() => {
        wpd.plotDataProvider.setDataSource(wpd.tree.getActiveDataset());
        return wpd.plotDataProvider.getData();
    });
}

test('stacked areas: suggestion, values, lower and height columns, save and load', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, stacked));
    await calibrateXY(page);

    await pickColor(page, [221, 132, 82]);
    await expect(page.locator('#algo-suggestion')).toBeVisible();
    await expect(page.locator('#algo-suggestion-text')).toHaveText(/a filled area → Area Fill/);
    await page.locator('#algo-suggestion-apply').click();
    await expect(page.locator('#auto-extract-algo-name')).toHaveValue('areaFill');
    await page.fill('#algo-param-xStep', '10');
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await rows(page)).rawData.length).toBeGreaterThan(50);

    const t = await rows(page);
    expect(t.fields).toEqual(['X', 'Y', 'Lower', 'Height']);
    // from one side of the frame to the other (within ΔX)
    expect(Math.min(...t.rawData.map(r => r[0]))).toBeLessThan(0.2);
    expect(Math.max(...t.rawData.map(r => r[0]))).toBeGreaterThan(9.8);
    // the clicked calibration adds about a pixel's error (0.25 in y)
    for (const [x, y, lower, height] of t.rawData) {
        expect(x).toBeGreaterThan(-0.05);
        expect(x).toBeLessThan(10.05);
        expect(Math.abs(y - lowerY(x) - upperH(x)), `y at ${x}`).toBeLessThan(0.6);
        expect(Math.abs(lower - lowerY(x)), `lower at ${x}`).toBeLessThan(0.6);
        expect(Math.abs(height - upperH(x)), `height at ${x}`).toBeLessThan(0.6);
    }

    // the base layer: on the x axis, values only (legend swatch left out)
    await page.locator('button[data-tooltip="Add Dataset"]').click();
    await expectPopupVisible(page, 'add-dataset-popup');
    await page.fill('#add-single-dataset-name-input', 'Base');
    await page.locator('#add-dataset-popup input[value="Add Single Dataset"]').click();
    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset()?.name)).toBe('Base');
    await pickColor(page, [76, 114, 176]);
    await page.selectOption('#auto-extract-algo-name', 'areaFill');
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await rows(page)).rawData.length).toBeGreaterThan(100);
    const base = await rows(page);
    expect(base.fields).toEqual(['X', 'Y']);
    for (const [x, y] of base.rawData) {
        expect(Math.abs(y - lowerY(x)), `base at ${x}`).toBeLessThan(0.6);
    }

    // save and load: points and the algorithm
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'areas');
    const file = await download(page, () => page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    const again = await page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        const ds = plotData.getDatasets()[0];
        return {
            count: ds.getCount(),
            keys: ds.getMetadataKeys(),
            algo: plotData.getAutoDetectionDataForDataset(ds).algorithm instanceof wpd.AreaFillAlgo
        };
    });
    expect(again).toEqual({
        count: t.rawData.length,
        keys: ['lower', 'height'],
        algo: true
    });
});

test('translucent areas that overlap: each layer read under the others', async ({
    page
}) => {
    // three bumps at 50% opacity over x 0..10
    const bumps = [
        [2.5, 1.2, 55],
        [5, 1, 40],
        [7.5, 1.3, 65]
    ];
    const f = (b, x) => 3 + b[2] * Math.exp(-(((x - b[0]) / b[1]) ** 2));
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {
        const X = (x) => 100 + x * 60, Y = (y) => 500 - y * 4;
        const f = ${f.toString()};
        ${JSON.stringify(bumps)}.forEach((b, i) => {
            ctx.beginPath(); ctx.moveTo(X(0), Y(0));
            for (let x = 0; x <= 10.0001; x += 0.05) ctx.lineTo(X(x), Y(f(b, x)));
            ctx.lineTo(X(10), Y(0)); ctx.closePath();
            ctx.globalAlpha = 0.5; ctx.fillStyle = ['#4c72b0', '#dd8452', '#55a868'][i]; ctx.fill(); ctx.globalAlpha = 1;
        });
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.strokeRect(100.5, 100.5, 600, 400);
    }`));
    await calibrateXY(page);
    // the middle layer, seen through: (221, 132, 82) at 50% over white
    await pickColor(page, [238, 194, 169]);
    await page.selectOption('#auto-extract-algo-name', 'areaFill');
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await rows(page)).rawData.length).toBeGreaterThan(100);
    const t = await rows(page);
    expect(t.fields).toEqual(['X', 'Y']);
    const xs = t.rawData.map(r => r[0]);
    // all the way across, under both other layers
    expect(Math.min(...xs)).toBeLessThan(0.2);
    expect(Math.max(...xs)).toBeGreaterThan(9.8);
    // in image pixels (the edges are steep: the clicked calibration's error
    // in x would show in y)
    const pixels = await page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            out.push([ds.getPixel(i).x, ds.getPixel(i).y]);
        }
        return out;
    });
    for (const [px, py] of pixels) {
        expect(Math.abs(py - (500 - 4 * f(bumps[1], (px - 100) / 60))), `y at ${px}`).toBeLessThan(1.2);
    }
});
