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

// Find Scale Bar in the Annotations sidebar on a synthetic micrograph.

const {
    test,
    expect,
    openApp,
    makePng,
    loadImage,
    selectTree,
    calibrateAxesDialogButton,
    expectPopupVisible,
} = require('./helpers');

// 640 x 400: gray background; dark disks of radius 10, 15 and 20 px in the
// left half; a gray ramp (x = 340..600, from 0 to 255) as a band at y =
// 60..100 (things that are not scale bars); and a white scale bar 200 px long (x = 400..600) on a black box
// at the bottom right.
const DISKS = [
    [80, 140, 10],
    [160, 200, 15],
    [100, 290, 20],
    [220, 110, 10]
];

async function micrograph(page) {
    return makePng(page, 640, 400, `(ctx, w, h) => {
        ctx.fillStyle = 'rgb(200,200,200)';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgb(40,40,40)';
        for (const [x, y, r] of ${JSON.stringify(DISKS)}) {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fill();
        }
        for (let x = 340; x <= 600; x++) {
            const v = Math.round((x - 340) * 255 / 260);
            ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
            ctx.fillRect(x, 60, 1, 40);
        }
        ctx.fillStyle = '#000';
        ctx.fillRect(380, 340, 240, 40);
        ctx.fillStyle = '#fff';
        ctx.fillRect(400, 355, 200, 8);
    }`);
}

test('Find Scale Bar sets the scale from a solid bar', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await micrograph(page), 'cells.png');
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Annotations');
    await expect(page.locator('#annotations-sidebar')).toBeVisible();
    // the button is beside Set Scale, shown with the scale bar tool
    await expect(page.locator('#analysis-find-scalebar')).toBeHidden();
    await page.locator('#annotation-tool-scalebar').click();
    await expect(page.locator('#analysis-find-scalebar')).toBeVisible();

    // find the scale bar: 200 px is 50 µm
    await page.locator('#analysis-find-scalebar').click();
    await expectPopupVisible(page, 'scalebar-found-popup');
    await expect(page.locator('#scalebar-found-info')).toHaveText('200.0 px');
    await page.fill('#scalebar-found-length', '50');
    await page.fill('#scalebar-found-units', 'µm');
    await page.locator('#scalebar-found-apply').click();
    await expectPopupVisible(page, 'scalebar-found-popup', false);
    expect(await page.evaluate(() => wpd.analysis.scale())).toEqual({
        pxPerUnit: 4,
        unit: 'µm'
    });
    // the scale bar tool now uses it
    await expect(page.locator('#annotation-scale-info')).toContainText('4 px/µm');
});

test('no scale bar: a message, and no axes are added', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makePng(page, 300, 200, `(ctx) => {
        ctx.fillStyle = '#333';
        ctx.beginPath();
        ctx.arc(150, 100, 40, 0, 7);
        ctx.fill();
    }`));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Annotations');
    await page.locator('#annotation-tool-scalebar').click();
    await page.locator('#analysis-find-scalebar').click();
    await expectPopupVisible(page, 'message-popup');
    await expect(page.locator('#message-popup')).toContainText('No scale bar found');
    expect(await page.evaluate(() => wpd.appData.getPlotData().getAxesColl().length)).toBe(0);
});
