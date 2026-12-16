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

// Calibrate axes by clicking, then extract, edit and view points by hand.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    addPoints,
    clickImage,
    imageToScreen,
    selectTree,
    datasetValues,
    expectClose,
    CHART,
    expectPopupVisible,
} = require('./helpers');

test('XY calibration and manual extraction, delete and view data', async ({
    page
}) => {
    await openApp(page);
    const truth = [
        [1, 10],
        [5, 50],
        [9, 90]
    ];
    await loadImage(page, await makeChart(page));
    await calibrateXY(page, {
        name: 'Linear Axes'
    });

    await expect(page.locator('#tree-container')).toContainText('Linear Axes');
    await expect(page.locator('#tree-container')).toContainText('Default Dataset');

    await addPoints(page, truth.map(([x, y]) => CHART.toPixel(x, y)));
    // one click is ~1 image pixel: 1/60 in x and 1/4 in y
    expectClose(await datasetValues(page), truth, [0.05, 0.6]);

    // delete the middle point by clicking near it
    await page.locator('#delete-point-button').click();
    await clickImage(page, ...CHART.toPixel(5, 50));
    expectClose(await datasetValues(page), [truth[0], truth[2]], [0.05, 0.6]);

    // the data table shows the remaining values
    await selectTree(page, 'Datasets', 'Default Dataset');
    await page.locator('#dataset-item-tree-widget input[value="View Data"]').click();
    await expectPopupVisible(page, 'csvWindow');
    const table = (await page.locator('#digitizedDataTable').inputValue()).trim().split('\n')
        .map((row) => row.split(',').map(Number));
    expectClose(table, [truth[0], truth[2]], [0.05, 0.6]);
});

test('log scale calibration maps clicks to log values', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    // y from 1 at pixel 500 to 1000 at pixel 100: each decade is 400/3 px
    await calibrateXY(page, {
        values: [0, 10, 1, 1000],
        yLog: true
    });
    const decade = 400 / 3;
    await addPoints(page, [
        [160, 500 - decade],
        [400, 500 - 2 * decade]
    ]);
    const values = await datasetValues(page);
    expectClose(values.map(([x, y]) => [x, Math.log10(y)]), [
        [1, 1],
        [5, 2]
    ], [0.05, 0.02]);
});

test('adding a dataset selects it, and new points go to it', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await addPoints(page, [CHART.toPixel(2, 20)]);

    await page.locator('button[data-tooltip="Add Dataset"]').click();
    await expectPopupVisible(page, 'add-dataset-popup');
    await page.fill('#add-single-dataset-name-input', 'Second');
    await page.locator('#add-dataset-popup input[value="Add Single Dataset"]').click();
    await expectPopupVisible(page, 'add-dataset-popup', false);

    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset()?.name)).toBe('Second');
    await expect(page.locator('#acquireDataSidebar')).toBeVisible();
    await addPoints(page, [CHART.toPixel(3, 30), CHART.toPixel(4, 40)]);

    expectClose(await datasetValues(page, 'Default Dataset'), [
        [2, 20]
    ], [0.05, 0.6]);
    expectClose(await datasetValues(page, 'Second'), [
        [3, 30],
        [4, 40]
    ], [0.05, 0.6]);
});

test('Snap on click: points land on markers, the ring previews, Alt and the setting click exactly', async ({
    page
}) => {
    await openApp(page);
    // markers at sub-pixel positions; clicks 2-3 px off them
    const marks = [
        [250.3, 300.6],
        [400.7, 220.2],
        [550.4, 380.8]
    ];
    await loadImage(page, await makeChart(page, `(ctx) => {
        ctx.fillStyle = 'rgb(0,128,0)';
        for (const [x, y] of ${JSON.stringify(marks)}) {
            ctx.beginPath();
            ctx.arc(x, y, 5, 0, 2 * Math.PI);
            ctx.fill();
        }
    }`));
    // calibration clicks 2 px off the frame's corners land on them
    await calibrateXY(page, {
        pixels: [
            [102, 498],
            [698, 502],
            [98, 502],
            [102, 102]
        ]
    });
    const cal = await page.evaluate(() => {
        const axes = wpd.appData.getPlotData().getAxesColl()[0];
        const c = axes.calibration;
        const out = [];
        for (let i = 0; i < c.getCount(); i++) {
            out.push([c.getPoint(i).px, c.getPoint(i).py]);
        }
        return out;
    });
    CHART.calPixels.forEach(([x, y], k) => {
        expect(Math.hypot(cal[k][0] - x, cal[k][1] - y), `calibration point ${k}: ${cal[k]}`).toBeLessThan(0.3);
    });

    await page.locator('#manual-select-button').click();
    // the ring shows where a click will land
    const near = await imageToScreen(page, marks[0][0] + 2, marks[0][1] - 2);
    await page.mouse.move(near.x, near.y);
    const ring = page.locator('#click-snap-ring');
    await expect(ring).toBeVisible();
    const box = await ring.boundingBox();
    const at = await imageToScreen(page, ...marks[0]);
    expect(Math.hypot(box.x + box.width / 2 - at.x, box.y + box.height / 2 - at.y)).toBeLessThan(1.5);

    for (const [x, y] of marks) {
        await clickImage(page, x + 2, y - 2);
    }
    const pixels = () => page.evaluate(() => wpd.tree.getActiveDataset().getAllPixels().map(p => [p.x, p.y]));
    let got = await pixels();
    expect(got.length).toBe(3);
    got.forEach(([x, y], k) => {
        expect(Math.hypot(x - marks[k][0], y - marks[k][1]), `point ${k} at (${x}, ${y})`).toBeLessThan(0.3);
    });

    // Alt: exactly where clicked (to the screen pixel; snapped it would be 3 px off)
    await page.keyboard.down('Alt');
    await clickImage(page, marks[1][0] + 3, marks[1][1]);
    await page.keyboard.up('Alt');
    got = await pixels();
    expect(Math.hypot(got[3][0] - marks[1][0] - 3, got[3][1] - marks[1][1])).toBeLessThan(1.5);

    // off in the Magnified View settings (and kept)
    await page.locator('#zoom-settings-button').click();
    await expect(page.locator('#snap-clicks-value')).toBeChecked();
    await page.locator('#snap-clicks-value').uncheck();
    await page.locator('#zoom-settings-popup input[type="button"]').first().click();
    expect(await page.evaluate(() => window.localStorage.getItem('wpd.snapClicks'))).toBe('off');
    await clickImage(page, marks[2][0] + 3, marks[2][1]);
    got = await pixels();
    expect(Math.hypot(got[4][0] - marks[2][0] - 3, got[4][1] - marks[2][1])).toBeLessThan(1.5);
    await page.mouse.move(near.x, near.y);
    await expect(ring).toBeHidden();
});
