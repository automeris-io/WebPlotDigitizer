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
