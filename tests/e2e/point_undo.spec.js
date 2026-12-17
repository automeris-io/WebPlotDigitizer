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

// Undo and redo of point edits in Manual Extraction: the sidebar buttons and
// Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    addPoints,
    clickImage,
    CHART,
} = require('./helpers');

const points = (page) => page.evaluate(() => wpd.tree.getActiveDataset().getAllPixels().map(p => [
    Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10
]));

test('point edits undo and redo by gesture, keys and buttons', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {
        ctx.strokeStyle = 'rgb(220,0,0)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(100, 500);
        ctx.lineTo(700, 140);
        ctx.stroke();
    }`));
    await calibrateXY(page);
    const $undo = page.locator('#point-undo');
    const $redo = page.locator('#point-redo');
    await expect($undo).toBeVisible();
    await expect($undo).toBeDisabled();
    await expect($redo).toBeDisabled();

    await addPoints(page, [
        [200, 300],
        [300, 250],
        [400, 200]
    ]);
    await expect.poll(() => points(page)).toHaveLength(3);
    await expect($undo).toBeEnabled();

    // Ctrl/Cmd+Z takes back the last click, Shift brings it back
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => points(page)).toHaveLength(2);
    await expect($redo).toBeEnabled();
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => points(page)).toHaveLength(3);

    // nudging a point three times is one step
    const start = await points(page);
    await page.keyboard.press('s');
    await clickImage(page, 300, 250);
    for (let i = 0; i < 3; i++) {
        await page.keyboard.press('ArrowRight');
    }
    await expect.poll(async () => (await points(page))[1][0]).toBeGreaterThan(start[1][0]);
    await $undo.click();
    await expect.poll(() => points(page)).toEqual(start);

    // a deleted point comes back
    await page.keyboard.press('d');
    await clickImage(page, 200, 300);
    await expect.poll(() => points(page)).toHaveLength(2);
    await $undo.click();
    await expect.poll(() => points(page)).toEqual(start);

    // an algorithm run is one step
    await page.locator('#color-button').click();
    await clickImage(page, ...CHART.toPixel(5, 45));
    await expect.poll(() => page.evaluate(() =>
        wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset()).fgColor
    )).toEqual([220, 0, 0]);
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await points(page)).length).toBeGreaterThan(40);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => points(page)).toEqual(start);
    await $redo.click();
    await expect.poll(async () => (await points(page)).length).toBeGreaterThan(40);

    // typing in a field keeps Ctrl/Cmd+Z for the field
    const count = (await points(page)).length;
    await page.locator('#color-distance-value').click();
    await page.keyboard.press('ControlOrMeta+z');
    expect((await points(page)).length).toBe(count);
});
