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

// Error bars: the Error Bars tool (B) in Manual Extraction finds the stems
// and caps at the points (Find All or a click), ends can be dragged, Delete
// removes one; Y Lo / Y Hi columns in the table and export, kept in the
// project.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    clickImage,
    imageToScreen,
    expectPopupVisible,
    calibrateAxesDialogButton,
    selectTree,
    menu,
    download,
    closeStartPopup,
} = require('./helpers');

// markers at (x, y) with error bars from y - lo to y + hi (data units: x
// 0..10 over px 100..700, y 0..100 over px 500..100)
const POINTS = [
    [1, 30, 5, 8],
    [3, 55, 10, 6],
    [5, 42, 4, 4],
    [7, 70, 12, 9],
    [9, 60, 7.5, 15]
];
const px = (x, y) => [100 + x * 60, 500 - y * 4];

const draw = `(ctx) => {
    const px = ${px.toString()};
    ctx.strokeStyle = '#d62728';
    ctx.fillStyle = '#d62728';
    ctx.lineWidth = 1.5;
    for (const [x, y, lo, hi] of ${JSON.stringify(POINTS)}) {
        const [cx, cy] = px(x, y);
        const top = px(x, y + hi)[1], bottom = px(x, y - lo)[1];
        ctx.beginPath();
        ctx.moveTo(cx, top); ctx.lineTo(cx, bottom);
        ctx.moveTo(cx - 5, top); ctx.lineTo(cx + 5, top);
        ctx.moveTo(cx - 5, bottom); ctx.lineTo(cx + 5, bottom);
        ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, 5, 0, 7); ctx.fill();
    }
}`;

async function table(page) {
    return page.evaluate(() => {
        wpd.plotDataProvider.setDataSource(wpd.tree.getActiveDataset());
        return wpd.plotDataProvider.getData();
    });
}

test('XY: Find All, drag an end, delete one, table, export, save and load', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, draw));
    await calibrateXY(page);
    await page.locator('#manual-select-button').click();
    await page.keyboard.down('Alt');
    for (const [x, y] of POINTS) {
        await clickImage(page, ...px(x, y));
    }
    await page.keyboard.up('Alt');

    // B switches to the tool; Find All finds every error bar
    await page.keyboard.press('b');
    await expect(page.locator('#error-bar-button')).toHaveClass(/pressed-button/);
    await expect(page.locator('#error-bar-controls')).toBeVisible();
    await expect(page.locator('#error-bar-direction')).toHaveValue('y');
    await page.locator('#error-bar-find-all').click();
    await expect(page.locator('#error-bar-status')).toContainText('5');
    let t = await table(page);
    expect(t.fields).toEqual(['X', 'Y', 'Y Lo', 'Y Hi']);
    POINTS.forEach(([x, y, lo, hi], i) => {
        expect(Math.abs(t.rawData[i][2] - (y - lo)), `point ${i} lo ${t.rawData[i][2]}`).toBeLessThan(0.15);
        expect(Math.abs(t.rawData[i][3] - (y + hi)), `point ${i} hi ${t.rawData[i][3]}`).toBeLessThan(0.15);
    });

    // drag the top end of the first error bar up by 5 units (20 px)
    const [cx, top] = px(1, 38);
    const a = await imageToScreen(page, cx, top);
    const b = await imageToScreen(page, cx + 3, top - 20);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, {
        steps: 4
    });
    await page.mouse.up();
    t = await table(page);
    expect(t.rawData[0][3]).toBeCloseTo(43, 0);
    expect(Math.abs(t.rawData[0][2] - 25)).toBeLessThan(0.15);

    // click a point: its error bar again; Delete removes it
    await clickImage(page, ...px(3, 55));
    await page.keyboard.press('Delete');
    t = await table(page);
    expect(t.rawData[1].slice(2)).toEqual([null, null]);

    // View Data and CSV export carry the columns
    await page.locator('input[value="View Data"]').first().click();
    await expectPopupVisible(page, 'csv-window');
    await expect(page.locator('#csv-window')).toContainText('Y Lo');
    await page.locator('#csv-window input[value="Close"]').click();
    await selectTree(page, 'Datasets');
    await page.locator('#dataset-group-tree-widget input[value="Export All Data"]').click();
    await expectPopupVisible(page, 'export-all-data-popup');
    await page.selectOption('#export-all-data-format', 'csv');
    const csv = await download(page, () => page.locator('#export-all-data-popup input[value="Download"]').click());
    const rows = csv.text().trim().split('\n').map((r) => r.split(',').map((c) => c.trim()));
    expect(rows[1]).toEqual(['X', 'Y', 'Y Lo', 'Y Hi']);
    expect(Number(rows[4][2])).toBeCloseTo(38, 0);

    // save and load
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'errorbars');
    const file = await download(page, () => page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    await selectTree(page, 'Datasets', 'Default Dataset');
    const again = await table(page);
    expect(again.rawData).toEqual(t.rawData);
});

test('bars: error bars drawn over the bars, Value Lo / Value Hi', async ({
    page
}) => {
    const bars = [
        [200, 40, 6],
        [320, 75.5, 4],
        [440, 55, 10]
    ];
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {
        for (const [x, v, e] of ${JSON.stringify(bars)}) {
            const top = 500 - 4 * v;
            ctx.fillStyle = '#4c72b0';
            ctx.fillRect(x - 30, top, 60, 500 - top);
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(x, top - 4 * e); ctx.lineTo(x, top + 4 * e);
            ctx.moveTo(x - 8, top - 4 * e); ctx.lineTo(x + 8, top - 4 * e);
            ctx.moveTo(x - 8, top + 4 * e); ctx.lineTo(x + 8, top + 4 * e);
            ctx.stroke();
        }
    }`));
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-bar').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await clickImage(page, 100, 500);
    await clickImage(page, 100, 100);
    await page.fill('#bar-axes-p1', '0');
    await page.fill('#bar-axes-p2', '100');
    await page.locator('#bar-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    await expect(page.locator('#error-bar-row')).toBeVisible();
    await page.locator('#manual-select-button').click();
    await page.keyboard.down('Alt');
    for (const [x, v] of bars) {
        await clickImage(page, x, 500 - 4 * v);
    }
    await page.keyboard.up('Alt');
    await page.locator('#error-bar-button').click();
    await page.locator('#error-bar-find-all').click();
    const t = await table(page);
    expect(t.fields).toEqual(['Label', 'Value', 'Value Lo', 'Value Hi']);
    bars.forEach(([x, v, e], i) => {
        expect(Math.abs(t.rawData[i][2] - (v - e)), `bar ${i} lo ${t.rawData[i][2]}`).toBeLessThan(0.2);
        expect(Math.abs(t.rawData[i][3] - (v + e)), `bar ${i} hi ${t.rawData[i][3]}`).toBeLessThan(0.2);
    });
});

test('pie axes have no error bars', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await page.locator('#calibrate-axes-option-pie').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await clickImage(page, 400, 300);
    await clickImage(page, 400, 150);
    await page.locator('#pie-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    await expect(page.locator('#error-bar-row')).toBeHidden();
    await page.keyboard.press('b');
    await expect(page.locator('#error-bar-controls')).toBeHidden();
});
