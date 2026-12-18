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

// Multi-page PDFs and multiple images: each page/image gets its own calibration
// and data, and switching shows only that page's or image's axes and datasets.

const {
    test,
    expect,
    openApp,
    loadFiles,
    selectTree,
    calibrateXY,
    addPoints,
    datasetValues,
    projectSummary,
    expectClose,
    makePdf,
    makeChart,
    CHART,
} = require('./helpers');

// 400 x 300 pt pages with a plot box from (50, 50) to (350, 250) pt and a line:
// rising on page 1, falling on page 2.
const box = '0 0 0 RG 2 w 50 50 300 200 re S';
const PDF = makePdf([
    `${box} 1 0 0 RG 3 w 50 50 m 350 250 l S`,
    `${box} 0 0 1 RG 3 w 50 250 m 350 50 l S`,
]);

test('multi-page PDF keeps calibration and data per page', async ({
    page
}) => {
    await openApp(page);
    await loadFiles(page, {
        name: 'two_pages.pdf',
        mimeType: 'application/pdf',
        buffer: PDF
    });
    await expect(page.locator('#image-page-nav-select')).toBeVisible();
    await expect(page.locator('#image-page-nav-select option')).toHaveCount(2);
    // unlike images, PDFs don't open the axes type dialog on load: calibrateXY
    // opens it from the toolbar

    // pdf.js renders at some scale: map PDF points to image pixels
    const size = await page.evaluate(() => wpd.graphicsWidget.getImageSize());
    const s = size.width / 400;
    expect(size.height / s).toBeCloseTo(300, 0);
    const px = (xPt, yPt) => [xPt * s, (300 - yPt) * s];
    const calPixels = [px(50, 50), px(350, 50), px(50, 50), px(50, 250)];
    const toPixel = (x, y) => px(50 + x * 30, 50 + y * 2); // x 0..10, y 0..100

    await calibrateXY(page, {
        pixels: calPixels,
        name: 'Page 1 Axes'
    });
    await addPoints(page, [toPixel(2, 20), toPixel(8, 80)]);

    await page.locator('#image-and-page-navbar input[value="Next"]').click();
    await expect(page.locator('#image-page-nav-select')).toHaveValue('2');
    // the new page has no axes yet
    await expect(page.locator('#tree-container')).not.toContainText('Page 1 Axes');
    await calibrateXY(page, {
        pixels: calPixels,
        values: [0, 1, 0, 1],
        name: 'Page 2 Axes'
    });
    const page2Dataset = await page.evaluate(() => wpd.tree.getActiveDataset().name);
    await addPoints(page, [toPixel(5, 50)]);
    expectClose(await datasetValues(page), [
        [0.5, 0.5]
    ], 0.01);

    await page.locator('#image-and-page-navbar input[value="Previous"]').click();
    await expect(page.locator('#image-page-nav-select')).toHaveValue('1');
    const tree = page.locator('#tree-container');
    await expect(tree).toContainText('Page 1 Axes');
    await expect(tree).not.toContainText('Page 2 Axes');
    expectClose(await datasetValues(page, 'Default Dataset'), [
        [2, 20],
        [8, 80]
    ], [0.1, 1]);

    // both pages' data still exist in the project
    const summary = await projectSummary(page);
    expect(summary.axes).toEqual(['Page 1 Axes', 'Page 2 Axes']);
    expect(summary.datasets.find((d) => d.name === page2Dataset)).toMatchObject({
        axes: 'Page 2 Axes',
        count: 1
    });
});

test('two images keep calibration and data per image', async ({
    page
}) => {
    await openApp(page);
    const chart = await makeChart(page);
    await loadFiles(page, [{
        name: 'first.png',
        mimeType: 'image/png',
        buffer: chart
    }, {
        name: 'second.png',
        mimeType: 'image/png',
        buffer: chart
    }]);
    await expect(page.locator('#image-file-select')).toBeVisible();
    await expect(page.locator('#image-file-select option')).toHaveCount(2);

    await calibrateXY(page, {
        name: 'First Axes'
    });
    await addPoints(page, [CHART.toPixel(1, 10)]);

    await page.selectOption('#image-file-select', {
        index: 1
    });
    await expect(page.locator('#tree-container')).not.toContainText('First Axes');
    await calibrateXY(page, {
        values: [0, 1, 0, 1],
        name: 'Second Axes'
    });
    await addPoints(page, [CHART.toPixel(5, 50)]);
    expectClose(await datasetValues(page), [
        [0.5, 0.5]
    ], 0.01);

    await page.selectOption('#image-file-select', {
        index: 0
    });
    await expect(page.locator('#tree-container')).toContainText('First Axes');
    expectClose(await datasetValues(page, 'Default Dataset'), [
        [1, 10]
    ], [0.05, 0.6]);

    // the same names on both images: the tree selects the current image's
    await page.evaluate(() => {
        const second = wpd.appData.getPlotData().getDatasets()[1];
        second.name = 'Default Dataset';
        wpd.appData.getPlotData().getAxesColl()[1].name = 'First Axes';
    });
    await page.selectOption('#image-file-select', {
        index: 1
    });
    await selectTree(page, 'Datasets', 'Default Dataset');
    const selected = () => page.evaluate(() => ({
        dataset: wpd.appData.getPlotData().getDatasets().indexOf(wpd.tree.getActiveDataset()),
        axes: wpd.appData.getPlotData().getAxesColl().indexOf(wpd.tree.getActiveAxes())
    }));
    expect((await selected()).dataset).toBe(1);
    await selectTree(page, 'Axes', 'First Axes');
    expect((await selected()).axes).toBe(1);
});

test('Delete All Datasets deletes the datasets of the image shown, not of other images', async ({
    page
}) => {
    await openApp(page);
    const chart = await makeChart(page);
    await loadFiles(page, [{
        name: 'first.png',
        mimeType: 'image/png',
        buffer: chart
    }, {
        name: 'second.png',
        mimeType: 'image/png',
        buffer: chart
    }]);
    await calibrateXY(page);
    await addPoints(page, [CHART.toPixel(1, 10)]);
    await page.locator('button[data-tooltip="Add Dataset"]').click();
    await page.fill('#add-single-dataset-name-input', 'Second');
    await page.locator('#add-dataset-popup input[value="Add Single Dataset"]').click();
    await addPoints(page, [CHART.toPixel(3, 30)]);

    await page.selectOption('#image-file-select', {
        index: 1
    });
    await calibrateXY(page, {
        name: 'Other Axes'
    });
    await addPoints(page, [CHART.toPixel(5, 50)]);
    const names = () => page.evaluate(() => wpd.appData.getPlotData().getDatasets().map((ds) => ds.name));
    expect(await names(page)).toHaveLength(3);

    await page.selectOption('#image-file-select', {
        index: 0
    });
    await page.locator('#tree-container').getByText('Datasets', {
        exact: true
    }).click();
    await page.locator('#dataset-group-tree-widget input[value="Delete All Datasets"]').click();
    await page.locator('#ok-cancel-popup-ok-button').click();
    // the first image's two datasets are gone, from the data and the tree
    await expect.poll(() => names(page)).toHaveLength(1);
    await expect(page.locator('#tree-container')).not.toContainText('Second');
    expect(await page.evaluate(() => wpd.appData.getPlotData().getAxesColl().length)).toBe(2);

    // the second image keeps its dataset and point
    await page.selectOption('#image-file-select', {
        index: 1
    });
    await expect(page.locator('#tree-container')).toContainText('Other Axes');
    expect(await page.evaluate(() => wpd.appData.getPlotData().getDatasets()[0].getCount())).toBe(1);
});
