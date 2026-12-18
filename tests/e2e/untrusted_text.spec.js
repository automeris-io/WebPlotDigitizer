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

// Text from a project file or the page's URL is shown as text, never run as
// HTML (issues #448, #449).

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    loadImage,
    makeChart,
    calibrateXY,
    addPoints,
    menu,
    expectPopupVisible,
    selectTree,
} = require('./helpers');

const PAYLOAD = '<img src=x onerror="window.__xss=1">';

test('metadata keys and parameters from a project file are shown as text', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await addPoints(page, [
        [200, 200],
        [300, 150]
    ]);
    // the project as saved, with crafted text where the file holds names
    const json = await page.evaluate((payload) => {
        const plotData = wpd.appData.getPlotData();
        const ds = plotData.getDatasets()[0];
        const auto = plotData.getAutoDetectionDataForDataset(ds);
        auto.algorithm = new wpd.AveragingWindowAlgo();
        auto.algorithm._wasRun = true;
        const out = plotData.serialize();
        const dsOut = out.datasetColl[0];
        dsOut.metadataKeys = [payload];
        dsOut.data.forEach((p) => {
            p.metadata = {
                [payload]: 1
            };
        });
        dsOut.autoDetectionData.algorithm.xStep = payload;
        return JSON.stringify(out);
    }, PAYLOAD);

    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles({
        name: 'crafted.json',
        mimeType: 'application/json',
        buffer: Buffer.from(json)
    });
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();

    // Automatic Extraction: the parameter field holds the text
    await selectTree(page, 'Datasets', 'Default Dataset');
    await expect(page.locator('#auto-extract-algo-name')).toHaveValue('averagingWindow');
    await expect(page.locator('#algo-parameter-container input').first()).toHaveValue(PAYLOAD);
    await expect(page.locator('#algo-parameter-container img')).toHaveCount(0);

    // View Data: the variable names and the sort menu
    await page.locator('input[value="View Data"]').first().click();
    await expectPopupVisible(page, 'csv-window');
    await expect(page.locator('#data-variables')).toContainText(PAYLOAD);
    await expect(page.locator('#csv-window img')).toHaveCount(0);
    expect(await page.locator('#data-sort-variables option').allTextContents())
        .toContain(PAYLOAD);
    await page.locator('#csv-window input[value="Close"]').click();

    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('a ?projectId= that cannot be fetched is shown as text', async ({
    page
}) => {
    await openApp(page, '/index.html?projectId=' + encodeURIComponent(PAYLOAD));
    await expectPopupVisible(page, 'message-popup');
    // the fetch failed: the message names the project id, as typed
    await expect(page.locator('#message-popup-text')).toContainText(PAYLOAD);
    await expect(page.locator('#message-popup-text img')).toHaveCount(0);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});
