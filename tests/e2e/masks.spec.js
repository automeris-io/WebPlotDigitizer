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

// The mask tools drawn by hand: Pen, Erase and Erase All for automatic
// extraction, and the grid removal's own Box mask.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    clickImage,
    dragImage,
    imageToScreen,
    datasetValues,
    selectTree,
    expectPopupVisible,
    CHART,
} = require('./helpers');

// y = 9x drawn in red from (0, 0) to (10, 90), 4 px wide
const drawLine = (ctx) => {
    ctx.strokeStyle = 'rgb(220,0,0)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(100, 500);
    ctx.lineTo(700, 140);
    ctx.stroke();
};

async function setupCurve(page) {
    await openApp(page);
    await loadImage(page, await makeChart(page, drawLine));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await clickImage(page, ...CHART.toPixel(5, 45));
    await expect.poll(() => page.evaluate(() =>
        wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset()).fgColor
    )).toEqual([220, 0, 0]);
}

// a stroke through image pixels, with the mouse moving in small steps
async function stroke(page, points) {
    const screen = [];
    for (const [x, y] of points) {
        screen.push(await imageToScreen(page, x, y));
    }
    await page.mouse.move(screen[0].x, screen[0].y);
    await page.mouse.down();
    for (let i = 1; i < screen.length; i++) {
        const a = screen[i - 1],
            b = screen[i];
        for (let k = 1; k <= 8; k++) {
            await page.mouse.move(a.x + (b.x - a.x) * k / 8, a.y + (b.y - a.y) * k / 8);
            await page.waitForTimeout(10);
        }
    }
    await page.mouse.up();
}

// the mask's x range (image px) and size
function maskInfo(page) {
    return page.evaluate(() => {
        const mask = wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset()).mask;
        const W = wpd.graphicsWidget.getImageSize().width;
        let x0 = Infinity,
            x1 = -Infinity,
            n = 0;
        const xs = new Set();
        for (const i of mask || []) {
            const x = i % W;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            xs.add(x);
            n++;
        }
        return {
            n,
            x0,
            x1,
            columns: [...xs]
        };
    });
}

const xsOf = (points) => points.map(([x]) => x);

test('pen and eraser draw the mask by hand; Erase All clears it', async ({
    page
}) => {
    await setupCurve(page);

    // paint along the line from x = 2 to x = 6, 30 px wide
    await page.locator('#pen-mask').click();
    await expect(page.locator('#mask-paint-container')).toBeVisible();
    await page.fill('#paint-thickness-value', '30');
    await expect(page.locator('#paint-thickness')).toHaveValue('30');
    await stroke(page, [CHART.toPixel(2, 18), CHART.toPixel(6, 54)]);
    // the mask is taken when the tool is put down
    await page.locator('#view-mask').click();
    let mask = await maskInfo(page);
    expect(mask.n).toBeGreaterThan(4000);
    expect(mask.x0).toBeGreaterThan(CHART.toPixel(2, 0)[0] - 20);
    expect(mask.x1).toBeLessThan(CHART.toPixel(6, 0)[0] + 20);

    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(10);
    let xs = xsOf(await datasetValues(page));
    expect(Math.min(...xs)).toBeGreaterThan(1.6);
    expect(Math.max(...xs)).toBeLessThan(6.4);
    expect(Math.min(...xs)).toBeLessThan(2.5);
    expect(Math.max(...xs)).toBeGreaterThan(5.5);

    // erase across the middle (x = 3.5 to 4.5) with a wide eraser
    await page.locator('#erase-mask').click();
    await expect(page.locator('#mask-erase-container')).toBeVisible();
    await page.fill('#erase-thickness-value', '60');
    await stroke(page, [CHART.toPixel(4, 0), CHART.toPixel(4, 100)]);
    await page.locator('#view-mask').click();
    const before = mask.n;
    mask = await maskInfo(page);
    expect(mask.n).toBeLessThan(before);
    const gap = mask.columns.filter((x) => Math.abs(x - CHART.toPixel(4, 0)[0]) < 25);
    expect(gap).toEqual([]);

    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => xsOf(await datasetValues(page)).some((x) => x > 3.65 && x < 4.35)).toBe(false);
    xs = xsOf(await datasetValues(page));
    expect(xs.some((x) => x < 3.5)).toBe(true);
    expect(xs.some((x) => x > 4.5)).toBe(true);

    // Erase All asks first
    await page.locator('#erase-mask').click();
    await page.locator('#clear-mask-btn').click();
    await expectPopupVisible(page, 'ok-cancel-popup');
    await page.locator('#ok-cancel-popup input[value="OK"]').click();
    await page.locator('#view-mask').click();
    expect((await maskInfo(page)).n).toBe(0);
});

test('a pen mask is kept in the project with its run', async ({
    page
}) => {
    await setupCurve(page);
    await page.locator('#pen-mask').click();
    await page.fill('#paint-thickness-value', '20');
    await stroke(page, [CHART.toPixel(2, 18), CHART.toPixel(6, 54)]);
    await page.locator('#view-mask').click();
    const mask = await maskInfo(page);
    expect(mask.n).toBeGreaterThan(1000);
    // (the mask is saved with the algorithm's settings once it has run)
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(5);
    // saved and read back: the same pixels
    const again = await page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        const json = JSON.parse(JSON.stringify(plotData.serialize()));
        const copy = new wpd.PlotData();
        copy.deserialize(json);
        const ds = copy.getDatasets()[0];
        return copy.getAutoDetectionDataForDataset(ds).mask.size;
    });
    expect(again).toBe(mask.n);
});

test('grid removal only inside its Box mask', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.strokeStyle = 'rgb(160,160,160)';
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
    }));
    await calibrateXY(page);
    await selectTree(page, 'Axes');
    await page.locator('input[value="Remove Grid"]').click();
    await expect(page.locator('#grid-detection-sidebar')).toBeVisible();

    // only the left half
    await page.locator('#grid-mask-box').click();
    await expect(page.locator('#grid-mask-box')).toHaveClass(/pressed-button/);
    await dragImage(page, [105, 105], [395, 495]);
    // View shows it (and keeps it)
    await page.locator('#grid-mask-view').click();
    await expect(page.locator('#grid-mask-view')).toHaveClass(/pressed-button/);
    const gridMask = await page.evaluate(() => {
        const m = wpd.appData.getPlotData().getGridDetectionData().gridMask;
        return [m.xmin, m.xmax, m.ymin, m.ymax, m.pixels.size];
    });
    expect(Math.abs(gridMask[0] - 105)).toBeLessThan(3);
    expect(Math.abs(gridMask[1] - 395)).toBeLessThan(3);
    expect(gridMask[4]).toBeGreaterThan(280 * 380);

    await page.fill('#grid-horiz-perc', '30');
    await page.fill('#grid-vert-perc', '30');
    await page.locator('#grid-detection-sidebar input[value="Detect"]').click();
    const pixel = (x, y) => page.evaluate(([x, y]) => {
        const img = wpd.graphicsWidget.getImageData();
        const i = (y * img.width + x) * 4;
        return [...img.data.slice(i, i + 3)];
    }, [x, y]);
    // the line at y = 250: gone inside the box, kept outside it
    await expect.poll(() => pixel(300, 250)).toEqual([255, 255, 255]);
    expect((await pixel(600, 250))[0]).toBeLessThan(200);
    // the line at x = 340 inside, x = 580 outside
    expect(await pixel(340, 320)).toEqual([255, 255, 255]);
    expect((await pixel(580, 320))[0]).toBeLessThan(200);

    // Clear empties the mask
    await page.locator('#grid-mask-clear').click();
    expect(await page.evaluate(() => wpd.appData.getPlotData().getGridDetectionData().gridMask.pixels.size)).toBe(0);
});
