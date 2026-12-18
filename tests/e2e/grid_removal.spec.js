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

// Remove Grid: lines found when the sidebar opens, outlined; a click keeps
// one; Apply, undo/redo; the options; reopening and Reset. Ignore grid
// lines in Automatic Extraction.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    clickImage,
    selectTree,
    calibrateXY,
    datasetValues,
} = require('./helpers');

// gray grid lines every 50 px down and 60 px across inside the frame
// (100..700 x 100..500), a red curve across them
function gridChart(page) {
    return makeChart(page, (ctx) => {
        ctx.strokeStyle = 'rgb(170,170,170)';
        ctx.lineWidth = 1;
        for (let y = 150.5; y < 500; y += 50) {
            ctx.beginPath();
            ctx.moveTo(101, y);
            ctx.lineTo(699, y);
            ctx.stroke();
        }
        for (let x = 160.5; x < 700; x += 60) {
            ctx.beginPath();
            ctx.moveTo(x, 101);
            ctx.lineTo(x, 499);
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgb(220,0,0)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(110, 480);
        ctx.lineTo(690, 120);
        ctx.stroke();
    });
}

const pixelAt = (page, x, y) => page.evaluate(([x, y]) => {
    const img = wpd.graphicsWidget.getImageData();
    const i = (y * img.width + x) * 4;
    return [...img.data.slice(i, i + 3)];
}, [x, y]);

const isGray = (p) => p[0] < 230 && Math.abs(p[0] - p[1]) < 10 && Math.abs(p[1] - p[2]) < 10;

async function openRemoveGrid(page) {
    await selectTree(page, 'Axes');
    await page.locator('input[value="Remove Grid"]').click();
    await expect(page.locator('#grid-detection-sidebar')).toBeVisible();
}

test('the grid is found when the sidebar opens; a click keeps a line', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await gridChart(page));
    await calibrateXY(page);
    await openRemoveGrid(page);

    // 7 horizontal and 9 vertical lines, the frame left
    await expect(page.locator('#grid-status')).toContainText('16');
    const lines = await page.evaluate(() => wpd.gridDetection.shownLines().map((l) => [l.horizontal, Math.floor(l.c)]));
    expect(lines.filter((l) => l[0]).map((l) => l[1])).toEqual([150, 200, 250, 300, 350, 400, 450]);
    expect(lines.filter((l) => !l[0]).length).toBe(9);
    await expect(page.locator('#grid-apply')).toBeEnabled();
    // outlined in blue on the data layer
    const blue = await page.evaluate(() => {
        const ctx = wpd.graphicsWidget.getAllContexts().oriDataCtx;
        const d = ctx.getImageData(300, 250, 1, 1).data;
        return [d[0], d[1], d[2], d[3]];
    });
    expect(blue[2] > 150 && blue[0] < 100 && blue[3] > 0, String(blue)).toBe(true);

    // keep the line at y = 250: dashed orange
    await clickImage(page, 330, 250);
    await expect(page.locator('#grid-status')).toContainText('15');
    await expect(page.locator('#grid-status')).toContainText('1');
    const orange = await page.evaluate(() => {
        const d = wpd.graphicsWidget.getAllContexts().oriDataCtx.getImageData(200, 250, 100, 1).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
            n += d[i] > 200 && d[i + 1] > 100 && d[i + 1] < 180 && d[i + 2] < 80 ? 1 : 0;
        }
        return n;
    });
    expect(orange).toBeGreaterThan(30);
    await clickImage(page, 330, 250);
    await expect(page.locator('#grid-status')).toContainText('16');
    await clickImage(page, 330, 250);

    await page.locator('#grid-apply').click();
    await expect(page.locator('#grid-status')).toContainText('15');
    await expect(page.locator('#grid-apply')).toBeDisabled();
    // y = 200 gone, y = 250 kept, the frame and the curve kept
    expect(await pixelAt(page, 330, 200)).toEqual([255, 255, 255]);
    expect(isGray(await pixelAt(page, 330, 250))).toBe(true);
    expect((await pixelAt(page, 100, 300))[0]).toBeLessThan(80);
    const crossing = Math.round(110 + (480 - 200.5) * 580 / 360);
    const red = await pixelAt(page, crossing, 200);
    expect(red[0] > 180 && red[1] < 80, String(red)).toBe(true);

    // undo and redo (Image sidebar)
    await selectTree(page, 'Image');
    await expect(page.locator('#image-editing-log li')).toHaveText(['remove grid lines']);
    await page.locator('#image-editing-undo').click();
    await expect.poll(() => pixelAt(page, 330, 200).then(isGray)).toBe(true);
    await page.locator('#image-editing-redo').click();
    await expect.poll(() => pixelAt(page, 330, 200)).toEqual([255, 255, 255]);
});

test('options pick the lines; reopening shows the removal; Reset puts the grid back', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await gridChart(page));
    await calibrateXY(page);
    await openRemoveGrid(page);
    await expect(page.locator('#grid-status')).toContainText('16');

    // vertical lines only
    await page.locator('#grid-horiz-enable').uncheck();
    await expect(page.locator('#grid-status')).toContainText('9');
    await page.locator('#grid-apply').click();
    expect(isGray(await pixelAt(page, 330, 250))).toBe(true);
    expect(await pixelAt(page, 400, 330)).toEqual([255, 255, 255]);

    // leave and come back: the removal is shown, not detected again
    await selectTree(page, 'Image');
    await openRemoveGrid(page);
    await expect(page.locator('#grid-status')).toContainText('Reset');
    await expect(page.locator('#grid-apply')).toBeDisabled();
    await expect(page.locator('#grid-reset')).toBeEnabled();
    expect(await pixelAt(page, 400, 330)).toEqual([255, 255, 255]);

    // Detect shows the image without the removal while picking
    await page.locator('#grid-horiz-enable').check();
    await page.locator('#grid-detect').click();
    await expect(page.locator('#grid-status')).toContainText('16');
    expect(isGray(await pixelAt(page, 400, 330))).toBe(true);
    // leaving without Apply keeps the earlier removal
    await selectTree(page, 'Image');
    await expect.poll(() => pixelAt(page, 400, 330)).toEqual([255, 255, 255]);

    await openRemoveGrid(page);
    await page.locator('#grid-reset').click();
    expect(isGray(await pixelAt(page, 400, 330))).toBe(true);
    expect(await page.evaluate(() => wpd.imageEdits.getEdits().grid)).toBe(null);
    await expect(page.locator('#grid-reset')).toBeDisabled();
});

test('a line color under Advanced removes only lines of that color', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.lineWidth = 1;
        for (let y = 150.5; y < 500; y += 50) {
            ctx.strokeStyle = (y - 150.5) % 100 === 0 ? 'rgb(170,170,170)' : 'rgb(120,170,230)';
            ctx.beginPath();
            ctx.moveTo(101, y);
            ctx.lineTo(699, y);
            ctx.stroke();
        }
    }));
    await calibrateXY(page);
    await openRemoveGrid(page);
    await page.locator('#grid-advanced summary').click();
    await page.evaluate(() => {
        wpd.appData.getPlotData().getGridDetectionData().lineColor = [170, 170, 170];
    });
    await page.locator('#grid-detect').click();
    const ys = await page.evaluate(() => wpd.gridDetection.shownLines().map((l) => Math.floor(l.c)));
    expect(ys).toEqual([150, 250, 350, 450]);
    await page.locator('#grid-color-auto').click();
    await expect(page.locator('#grid-color-auto')).toHaveClass(/pressed-button/);
    expect(await page.evaluate(() => wpd.appData.getPlotData().getGridDetectionData().lineColor)).toBe(null);
});

test('Ignore grid lines: extraction reads the image without its grid, the image is kept', async ({
    page
}) => {
    await openApp(page);
    // a black line y = 9x over a dark grid of the same color
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.strokeStyle = 'rgb(0,0,0)';
        ctx.lineWidth = 1;
        for (let y = 150.5; y < 500; y += 50) {
            ctx.beginPath();
            ctx.moveTo(101, y);
            ctx.lineTo(699, y);
            ctx.stroke();
        }
        for (let x = 160.5; x < 700; x += 60) {
            ctx.beginPath();
            ctx.moveTo(x, 101);
            ctx.lineTo(x, 499);
            ctx.stroke();
        }
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(100, 500);
        ctx.lineTo(700, 140);
        ctx.stroke();
    }));
    await calibrateXY(page);
    await page.evaluate(() => {
        const ad = wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset());
        ad.fgColor = [0, 0, 0];
        ad.colorDistance = 120;
    });
    await page.locator('#plot-area-mask').click();
    const offLine = async () => (await datasetValues(page)).filter(([x, y]) => Math.abs(y - 9 * x) > 1).length;

    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(40);
    // the grid lines are read as the curve too
    expect(await offLine()).toBeGreaterThan(5);

    await page.locator('#ignore-grid').check();
    await page.locator('#algo-run-btn').click();
    await expect.poll(offLine).toBe(0);
    const xs = (await datasetValues(page)).map(([x]) => x);
    expect(Math.min(...xs)).toBeLessThan(0.5);
    expect(Math.max(...xs)).toBeGreaterThan(9.5);
    // the image itself still has its grid
    expect(await pixelAt(page, 330, 250)).toEqual([0, 0, 0]);
    expect(await page.evaluate(() => wpd.imageEdits.getEdits().grid)).toBe(null);

    // saved with the dataset's extraction settings
    const saved = await page.evaluate(() => {
        const ad = wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset());
        return ad.serialize().ignoreGrid;
    });
    expect(saved).toBe(true);
});
