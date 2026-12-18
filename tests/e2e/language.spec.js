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

// Switch the UI language from the menu and run a workflow in that language
// (tree paths and messages are looked up through translated strings).

const {
    test,
    expect,
    openApp,
    waitForAppReady,
    closeStartPopup,
    makeChart,
    loadImage,
    calibrateXY,
    addPoints,
    expectPopupVisible,
    datasetValues,
    expectClose,
    CHART,
} = require('./helpers');

async function switchLanguage(page, languageName) {
    await closeStartPopup(page);
    const $menu = page.locator('.wpd-menu', {
        has: page.locator('.wpd-menu-header [title]')
    });
    await $menu.hover();
    await Promise.all([
        page.waitForEvent('load'),
        $menu.locator('li', {
            hasText: languageName
        }).click(),
    ]);
    await waitForAppReady(page);
}

test('switch to German and extract data, then back to English', async ({
    page
}) => {
    await openApp(page);
    await switchLanguage(page, 'Deutsch');
    expect(new URL(page.url()).pathname).toBe('/index.de_DE.html');
    await expect(page.locator('#tree-container')).toContainText('Datensätze');
    await expect(page.locator('#load-new-image .popupheading')).toHaveText('Bilddatei(en) laden');

    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    // the new dataset is found through the translated tree path
    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset()?.name)).toBeTruthy();
    await addPoints(page, [CHART.toPixel(3, 30)]);
    expectClose(await datasetValues(page), [
        [3, 30]
    ], [0.05, 0.6]);
    await expect(page.locator('#tree-container')).toContainText('Datensätze');

    await switchLanguage(page, 'English');
    expect(new URL(page.url()).pathname).toBe('/index.html');
    await expect(page.locator('#tree-container')).toContainText('Datasets');
    await expectPopupVisible(page, 'load-new-image');
});
