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

// Managing the project's objects through the UI: datasets (add one or
// several, rename, delete), axes (rename, delete with or without their
// datasets), PDF page labels and point groups.

const {
    test,
    expect,
    openApp,
    makeChart,
    makePdf,
    loadFiles,
    loadImage,
    calibrateXY,
    addPoints,
    selectTree,
    expectPopupVisible,
    clickImage,
    menu,
    download,
    closeStartPopup,
    CHART,
} = require('./helpers');

const names = (page) => page.evaluate(() => ({
    axes: wpd.appData.getPlotData().getAxesColl().map((a) => a.name),
    datasets: wpd.appData.getPlotData().getDatasets().map((d) => d.name),
}));

// (the button's action may open the popup again with another question)
async function okCancel(page, ok = true) {
    await expectPopupVisible(page, 'ok-cancel-popup');
    await page.locator('#ok-cancel-popup input[type=button]').nth(ok ? 0 : 1).click();
}

async function messageOk(page) {
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
}

test('datasets: add one or several, rename, delete', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await addPoints(page, [CHART.toPixel(2, 20)]);

    await selectTree(page, 'Datasets');
    await page.locator('input[value="Add Dataset"]').click();
    await expectPopupVisible(page, 'add-dataset-popup');
    await page.fill('#add-single-dataset-name-input', 'Upper');
    await page.locator('input[value="Add Single Dataset"]').click();
    expect((await names(page)).datasets).toEqual(['Default Dataset', 'Upper']);
    await expect(page.locator('#tree-container').getByText('Upper', {
        exact: true
    })).toBeVisible();

    // a name in use is refused, and the dialog comes back
    await selectTree(page, 'Datasets');
    await page.locator('input[value="Add Dataset"]').click();
    await page.fill('#add-single-dataset-name-input', 'Upper');
    await page.locator('input[value="Add Single Dataset"]').click();
    await messageOk(page);
    await expectPopupVisible(page, 'add-dataset-popup');
    // two more, numbered
    await page.fill('#add-multiple-datasets-count-input', '2');
    await page.locator('input[value="Add Multiple Datasets"]').click();
    expect((await names(page)).datasets).toEqual(['Default Dataset', 'Upper', 'Dataset 2', 'Dataset 3']);

    // rename (Enter), and not to a name in use
    await selectTree(page, 'Dataset 2');
    await page.locator('input[value="Rename Dataset"]').click();
    await expectPopupVisible(page, 'rename-dataset-popup');
    await expect(page.locator('#rename-dataset-name-input')).toHaveValue('Dataset 2');
    await page.fill('#rename-dataset-name-input', 'Lower');
    await page.press('#rename-dataset-name-input', 'Enter');
    await expectPopupVisible(page, 'rename-dataset-popup', false);
    await page.locator('input[value="Rename Dataset"]').click();
    await page.fill('#rename-dataset-name-input', 'Upper');
    await page.locator('#rename-dataset-popup input[value="Rename"]').click();
    await messageOk(page);
    await page.locator('#rename-dataset-popup input[value="Cancel"]').click();
    expect((await names(page)).datasets).toEqual(['Default Dataset', 'Upper', 'Lower', 'Dataset 3']);

    // delete one: Cancel keeps it
    await selectTree(page, 'Dataset 3');
    await page.locator('input[value="Delete Dataset"]').click();
    await okCancel(page, false);
    await page.locator('input[value="Delete Dataset"]').click();
    await okCancel(page);
    expect((await names(page)).datasets).toEqual(['Default Dataset', 'Upper', 'Lower']);
    await expect(page.locator('#tree-container').getByText('Dataset 3', {
        exact: true
    })).toHaveCount(0);

    // and all of them
    await selectTree(page, 'Datasets');
    await page.locator('input[value="Delete All Datasets"]').click();
    await okCancel(page);
    expect((await names(page)).datasets).toEqual([]);
});

test('axes: rename, delete with or without its datasets', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page, {
        name: 'First'
    });
    await addPoints(page, [CHART.toPixel(2, 20)]);
    await calibrateXY(page, {
        name: 'Second'
    });
    expect(await names(page)).toEqual({
        axes: ['First', 'Second'],
        datasets: ['Default Dataset']
    });
    await page.evaluate(() => {
        const ds = new wpd.Dataset();
        ds.name = 'Of Second';
        wpd.appData.addDataset(ds, wpd.appData.getPlotData().getAxesColl()[1]);
        wpd.tree.refresh();
    });

    await selectTree(page, 'Second');
    await page.locator('#axes-item-tree-widget input[value="Rename"]').click();
    await expectPopupVisible(page, 'rename-axes-popup');
    await expect(page.locator('#rename-axes-name-input')).toHaveValue('Second');
    await page.fill('#rename-axes-name-input', 'Right');
    await page.press('#rename-axes-name-input', 'Enter');
    expect((await names(page)).axes).toEqual(['First', 'Right']);
    // a name in use is refused
    await selectTree(page, 'Right');
    await page.locator('#axes-item-tree-widget input[value="Rename"]').click();
    await page.fill('#rename-axes-name-input', 'First');
    await page.locator('#rename-axes-popup input[value="Rename"]').click();
    await messageOk(page);
    await page.locator('#rename-axes-popup input[value="Cancel"]').click();
    expect((await names(page)).axes).toEqual(['First', 'Right']);

    // delete Right and its dataset
    await selectTree(page, 'Right');
    await page.locator('#axes-item-tree-widget input[value="Delete"]').click();
    await okCancel(page);
    await expect(page.locator('#ok-cancel-popup')).toContainText('Delete all datasets associated with this axes?');
    await okCancel(page);
    expect(await names(page)).toEqual({
        axes: ['First'],
        datasets: ['Default Dataset']
    });

    // delete First but keep its dataset (no axes now)
    await selectTree(page, 'First');
    await page.locator('#axes-item-tree-widget input[value="Delete"]').click();
    await okCancel(page);
    await expect(page.locator('#ok-cancel-popup')).toContainText('Delete all datasets associated with this axes?');
    await okCancel(page, false);
    expect(await names(page)).toEqual({
        axes: [],
        datasets: ['Default Dataset']
    });
    expect(await page.evaluate(() => {
        const pd = wpd.appData.getPlotData();
        return pd.getAxesForDataset(pd.getDatasets()[0]);
    })).toBeFalsy();
});

test('PDF page labels: one page, all pages from a number, reset, saved', async ({
    page
}) => {
    await openApp(page);
    await loadFiles(page, {
        name: 'three.pdf',
        mimeType: 'application/pdf',
        buffer: makePdf(['0 0 0 RG 2 w 50 50 300 200 re S', '0 0 1 RG 3 w 50 50 m 350 250 l S', '1 0 0 RG 3 w 50 250 m 350 50 l S'])
    });
    const options = () => page.locator('#image-page-nav-select option').allTextContents();
    await expect(page.locator('#image-page-nav-select option')).toHaveCount(3);
    const relabel = page.locator('input[value="Page Labels"]');
    await relabel.click();
    await expectPopupVisible(page, 'image-page-relabel-popup');
    // a name: one page only
    await expect(page.locator('#image-page-relabel-set-button')).toBeDisabled();
    await page.locator('#image-page-relabel-input').pressSequentially('Cover');
    await expect(page.locator('#image-page-relabel-set-button')).toBeEnabled();
    await expect(page.locator('#image-page-relabel-all-checkbox')).toBeDisabled();
    await page.locator('#image-page-relabel-set-button').click();
    await expectPopupVisible(page, 'image-page-relabel-popup', false);
    await expect.poll(options).toEqual(['Cover (page 1 within file)', '2', '3']);

    // a number: all pages counted from it
    await page.selectOption('#image-page-nav-select', '2');
    await relabel.click();
    await page.locator('#image-page-relabel-input').pressSequentially('11');
    await page.locator('#image-page-relabel-all-checkbox').check();
    await page.locator('#image-page-relabel-set-button').click();
    await expect.poll(options).toEqual(['10 (page 1 within file)', '11 (page 2 within file)', '12 (page 3 within file)']);
    // reset this page's
    await relabel.click();
    await expect(page.locator('#image-page-relabel-delete-button')).toBeEnabled();
    await page.locator('#image-page-relabel-delete-button').click();
    await expect.poll(options).toEqual(['10 (page 1 within file)', '2', '12 (page 3 within file)']);

    // saved in the project and read back
    await closeStartPopup(page);
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    const file = await download(page, () =>
        page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file.path);
    await messageOk(page);
    await expect.poll(options).toEqual(['10 (page 1 within file)', '2', '12 (page 3 within file)']);

    // Reset All
    await relabel.click();
    await page.locator('#image-page-relabel-delete-all-button').click();
    await expect.poll(options).toEqual(['1', '2', '3']);
});

test('point groups: points added a tuple at a time, a group deleted with its points', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await selectTree(page, 'Default Dataset');
    await page.locator('#dataset-edit-point-groups-button').click();
    await expectPopupVisible(page, 'point-group-settings-popup');
    await page.fill('#point-group-0', 'Mean');
    await page.locator('#point-group-add-button').click();
    await expect(page.locator('#point-group-1')).toBeFocused();
    await page.keyboard.type('Upper');
    await page.locator('#point-group-save-button').click();
    await expectPopupVisible(page, 'point-group-settings-popup', false);

    const state = () => page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const tuples = [];
        for (let t = 0; t < ds.getTupleCount(); t++) {
            tuples.push(ds.getTuple(t));
        }
        return {
            groups: ds.getPointGroups(),
            count: ds.getCount(),
            tuples
        };
    });
    expect((await state()).groups).toEqual(['Mean', 'Upper']);

    await selectTree(page, 'Default Dataset');
    await page.locator('#manual-select-button').click();
    await expect(page.locator('#point-groups-controls')).toBeVisible();
    await expect(page.locator('#current-point-group-name')).toHaveText('Mean');
    await clickImage(page, ...CHART.toPixel(2, 20));
    await expect(page.locator('#current-point-group-name')).toHaveText('Upper');
    await clickImage(page, ...CHART.toPixel(2, 30));
    await clickImage(page, ...CHART.toPixel(5, 50));
    await clickImage(page, ...CHART.toPixel(5, 60));
    let s = await state();
    expect(s.count).toBe(4);
    expect(s.tuples).toEqual([
        [0, 1],
        [2, 3]
    ]);

    // the Upper group deleted with its points
    await page.locator('#dataset-edit-point-groups-button').click();
    await expect(page.locator('#point-group-1')).toHaveValue('Upper');
    await page.locator('#point-group-table input[type=button]').click();
    await page.locator('#point-group-save-button').click();
    await okCancel(page);
    s = await state();
    expect(s.groups).toEqual(['Mean']);
    expect(s.count).toBe(2);
    await expect(page.locator('#point-groups-controls')).toBeHidden();
});
