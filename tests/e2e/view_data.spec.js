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

// View Data (sorting, formatting, other datasets, measurements, download
// and copy) and overriding point values with the Adjust tool.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    calibrateAxesDialogButton,
    clickImage,
    dragImage,
    addPoints,
    selectTree,
    expectPopupVisible,
    download,
    CHART,
} = require('./helpers');

const table = (page) => page.locator('#digitized-data-table').inputValue();
const rowsOf = (text) => text.trim().split('\n').map((r) => r.split(/[,;\t] ?/).map(Number));

async function viewData(page) {
    await page.locator('input[value="View Data"]:visible').first().click();
    await expectPopupVisible(page, 'csv-window');
}

test('View Data: sort, format, another dataset, download and copy', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    // x = 5, 1, 3
    await addPoints(page, [CHART.toPixel(5, 50), CHART.toPixel(1, 10), CHART.toPixel(3, 30)]);
    // a second dataset of the same axes
    await page.evaluate(() => {
        const axes = wpd.appData.getPlotData().getAxesColl()[0];
        const ds = new wpd.Dataset();
        ds.name = 'Second';
        ds.addPixel(400, 300);
        wpd.appData.addDataset(ds, axes);
        wpd.tree.refresh();
    });
    await selectTree(page, 'Default Dataset');
    await viewData(page);
    await expect(page.locator('#data-variables')).toHaveText('X, Y');
    const close = (a, b) => Math.abs(a - b) < 0.1;
    let rows = rowsOf(await table(page));
    expect(rows.map((r) => r[0]).every((x, i) => close(x, [5, 1, 3][i])), JSON.stringify(rows)).toBe(true);

    // sorted by X, both ways; the order menu is off for "as added"
    await expect(page.locator('#data-sort-order')).toBeDisabled();
    await page.selectOption('#data-sort-variables', 'X');
    await expect(page.locator('#data-sort-order')).toBeEnabled();
    rows = rowsOf(await table(page));
    expect(rows.map((r) => Math.round(r[0]))).toEqual([1, 3, 5]);
    await page.selectOption('#data-sort-order', 'descending');
    rows = rowsOf(await table(page));
    expect(rows.map((r) => Math.round(r[0]))).toEqual([5, 3, 1]);

    // two digits after the point, decimal comma, semicolons
    await page.selectOption('#data-number-format-style', 'fixed');
    await page.fill('#data-number-format-digits', '2');
    await page.selectOption('#data-number-format-decimal-separator', 'comma');
    await page.fill('#data-number-format-separator', '; ');
    await page.locator('#csv-window input[value="Format"]').click();
    const text = await table(page);
    expect(text.split('\n')[0]).toMatch(/^5,\d\d; 50,\d\d$/);

    // download as shown, and copy
    const file = await download(page, () => page.locator('#csv-window input[value="Download"]').click());
    expect(file.name).toBe('Default Dataset.csv');
    expect(file.text().trim()).toBe(text.trim());
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.locator('#csv-window input[value="Copy to Clipboard"]').click();
    expect((await page.evaluate(() => navigator.clipboard.readText())).trim()).toBe(text.trim());

    // the other dataset
    await page.selectOption('#data-table-dataset-list', 'Second');
    rows = (await table(page)).trim().split('\n');
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatch(/^5,0\d; 50,0\d$/);
    // an Excel file of it
    await page.selectOption('#data-table-download-format', 'xlsx');
    const xlsx = await download(page, () => page.locator('#csv-window input[value="Download"]').click());
    expect(xlsx.name).toBe('Second.xlsx');
    expect([...xlsx.bytes().subarray(0, 2)]).toEqual([0x50, 0x4b]);
});

test('View Data of measurements: distances, angles and areas', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await page.evaluate(() => wpd.clickSnap.setOn(false));
    await selectTree(page, 'Measurements');
    await clickImage(page, 150, 150);
    await clickImage(page, 350, 150);
    await page.locator('#measure-tool-area').click();
    for (const [x, y] of [
            [200, 400],
            [300, 400],
            [300, 500],
            [200, 500],
            [200, 400]
        ]) {
        await clickImage(page, x, y);
    }
    const group = (name) => page.locator('#measure-list .measure-group', {
        hasText: name
    });
    await group('Distance').locator('.measure-view-data').click();
    await expectPopupVisible(page, 'csv-window');
    expect(await page.locator('#data-variables').textContent()).toMatch(/Distance/);
    expect(Math.abs(parseFloat((await table(page)).split(/[,;\t]/)[1]) - 200)).toBeLessThan(1.5);
    let file = await download(page, () => page.locator('#csv-window input[value="Download"]').click());
    expect(file.name).toBe('distances.csv');

    // the area, from the same window
    await page.selectOption('#data-table-dataset-list', 'area');
    expect(await page.locator('#data-variables').textContent()).toMatch(/Area/);
    expect(Math.abs(parseFloat((await table(page)).split(/[,;\t] ?/)[1]) - 10000)).toBeLessThan(200);
    file = await download(page, () => page.locator('#csv-window input[value="Download"]').click());
    expect(file.name).toBe('areas.csv');
});

test('override point values: one point, several points, clear', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await addPoints(page, [CHART.toPixel(2, 20), CHART.toPixel(6, 60)]);
    const overrides = () => page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const md = ds.getPixel(i).metadata;
            out.push(md && md.overrides ? md.overrides : null);
        }
        return out;
    });
    const fields = page.locator('#data-point-value-override-editor-table input[type="text"]');

    // the first point: Y typed over
    await page.locator('#manual-adjust-button').click();
    await clickImage(page, ...CHART.toPixel(2, 20));
    await expect(page.locator('#value-overrides-controls')).toBeVisible();
    await page.keyboard.press('r');
    await expectPopupVisible(page, 'data-point-value-override-editor');
    await expect(fields).toHaveCount(2);
    // (the R that opened it is not typed into the field)
    await expect(fields.nth(0)).not.toHaveValue(/r/);
    expect(Math.abs(parseFloat(await fields.nth(1).inputValue()) - 20)).toBeLessThan(0.5);
    await fields.nth(1).fill('42');
    await page.locator('#data-point-value-override-editor input[value="OK"]').click();
    await expectPopupVisible(page, 'data-point-value-override-editor', false);
    expect(await overrides(page)).toEqual([{
        y: 42
    }, null]);
    await expect(page.locator('#overridden-data-indicator')).toBeVisible();

    // View Data shows it
    await viewData(page);
    await expect(page.locator('#data-variables')).toHaveText('X, Y, X-Override, Y-Override');
    expect((await table(page)).split('\n')[0]).toMatch(/42$/);
    await page.locator('#csv-window input[value="Close"]').click();

    // both points (a box around them): X for both, with the button
    await page.locator('#manual-adjust-button').click();
    await dragImage(page, [140, 480], [520, 200]);
    await page.locator('#override-data-values').click();
    await expectPopupVisible(page, 'data-point-value-override-editor');
    await expect(fields.nth(0)).toHaveValue('');
    await fields.nth(0).fill('7');
    await fields.nth(0).press('Enter');
    expect(await overrides(page)).toEqual([{
        x: 7,
        y: 42
    }, {
        x: 7
    }]);

    // Clear on the first point takes its overrides off
    await clickImage(page, ...CHART.toPixel(2, 20));
    await page.keyboard.press('r');
    await page.locator('#data-point-value-override-editor input[value="Clear"]').click();
    await page.locator('#data-point-value-override-editor input[value="OK"]').click();
    expect(await overrides(page)).toEqual([null, {
        x: 7
    }]);

    // saved with the project
    const saved = await page.evaluate(() => JSON.parse(JSON.stringify(wpd.appData.getPlotData().serialize()))
        .datasetColl[0].data.map((p) => p.metadata && p.metadata.overrides || null));
    expect(saved).toEqual([null, {
        x: 7
    }]);
});
