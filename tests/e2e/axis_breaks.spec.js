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

// Broken axes: Add Axis Break on an XY axes item (two ticks of the other
// part), points in both parts, the break line, save and load, remove.

const {
    test,
    expect,
    openApp,
    makePng,
    loadImage,
    calibrateXY,
    clickImage,
    addPoints,
    selectTree,
    menu,
    download,
    expectPopupVisible,
    closeStartPopup,
} = require('./helpers');

// y 0..10 over px 500..300, a break, y 200..1000 over px 240..40 (4 per px);
// x 0..10 over px 100..700
const BROKEN = `(ctx) => {
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(100, 500); ctx.lineTo(700, 500); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(100, 500); ctx.lineTo(100, 290); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(100, 250); ctx.lineTo(100, 30); ctx.stroke();
    // the break marks
    ctx.beginPath(); ctx.moveTo(92, 294); ctx.lineTo(108, 286); ctx.moveTo(92, 254); ctx.lineTo(108, 246); ctx.stroke();
    ctx.font = '13px sans-serif'; ctx.fillStyle = '#000'; ctx.textAlign = 'right';
    for (let v = 0; v <= 10; v += 2) { const y = 500 - v * 20; ctx.fillRect(94, y - 0.75, 6, 1.5); ctx.fillText(String(v), 88, y + 4); }
    for (let v = 200; v <= 1000; v += 200) { const y = 240 - (v - 200) / 4; ctx.fillRect(94, y - 0.75, 6, 1.5); ctx.fillText(String(v), 88, y + 4); }
    ctx.textAlign = 'center';
    for (let v = 0; v <= 10; v += 2) { const x = 100 + v * 60; ctx.fillRect(x - 0.75, 500, 1.5, 6); ctx.fillText(String(v), x, 520); }
    ctx.fillStyle = '#1f77b4';
    for (const [x, y] of [[160, 440], [280, 380], [400, 170], [520, 90], [640, 420]]) { ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); }
}`;

test('broken axes: add a Y break, points read in both parts, save and load, remove', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makePng(page, 800, 560, BROKEN));
    await calibrateXY(page, {
        pixels: [
            [100, 500],
            [700, 500],
            [100, 500],
            [100, 300]
        ],
        values: [0, 10, 0, 10]
    });

    // Add Axis Break on the axes item: for XY axes only
    await selectTree(page, 'Axes', 'XY');
    await expect(page.locator('#axes-break-btn')).toBeVisible();
    await page.locator('#axes-break-btn').click();
    await expect(page.locator('#xy-break-sidebar')).toBeVisible();
    await expect(page.locator('#xy-break-apply')).toBeDisabled();
    await expect(page.locator('#xy-break-remove')).toBeHidden();
    // the ticks at 200 and 1000 (snapped onto them)
    await clickImage(page, 97, 240);
    await clickImage(page, 97, 40);
    await expect(page.locator('#xy-break-apply')).toBeEnabled();
    await page.fill('#xy-break-v1', '200');
    await page.fill('#xy-break-v2', '1000');
    await page.locator('#xy-break-apply').click();
    const info = await page.evaluate(() => {
        const ax = wpd.appData.getPlotData().getAxesColl()[0];
        return {
            breaks: ax.getBreaks(),
            lines: ax.getBreakLines()
        };
    });
    expect(info.breaks.y.length).toBe(1);
    expect(info.breaks.x.length).toBe(0);
    // the parts meet halfway between the ticks at 10 (px 300) and 200 (px 240)
    expect(Math.abs(info.lines[0].a.y - 270)).toBeLessThan(2);

    // points in both parts
    await selectTree(page, 'Datasets', 'Default Dataset');
    await page.keyboard.down('Alt');
    await addPoints(page, [
        [160, 440],
        [400, 170],
        [520, 90]
    ]);
    await page.keyboard.up('Alt');
    const values = async () => page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        const ds = plotData.getDatasets()[0];
        const ax = plotData.getAxesForDataset(ds);
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            out.push(ax.pixelToData(ds.getPixel(i).x, ds.getPixel(i).y));
        }
        return out;
    });
    const v = await values();
    expect(Math.abs(v[0][1] - 3)).toBeLessThan(0.15); // lower part: 20 px per unit
    expect(Math.abs(v[1][1] - 480)).toBeLessThan(8); // upper part: 4 per px
    expect(Math.abs(v[2][1] - 800)).toBeLessThan(8);
    expect(Math.abs(v[1][0] - 5)).toBeLessThan(0.05);

    // save and load
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'broken');
    const file = await download(page, () => page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    const again = await values();
    again.forEach((p, i) => {
        expect(p[0]).toBeCloseTo(v[i][0], 6);
        expect(p[1]).toBeCloseTo(v[i][1], 6);
    });

    // the break sidebar lists it; Remove Breaks takes it away
    await selectTree(page, 'Axes', 'XY');
    await page.locator('#axes-break-btn').click();
    await expect(page.locator('#xy-break-list')).toHaveText('Breaks: 0 on X, 1 on Y');
    await page.locator('#xy-break-remove').click();
    await expect(page.locator('#xy-break-list')).toHaveText('');
    expect(await page.evaluate(() => wpd.appData.getPlotData().getAxesColl()[0].hasBreaks())).toBe(false);
});
