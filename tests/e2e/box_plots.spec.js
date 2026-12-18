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

// Box plots: the Box Plot tool (O) in Manual Extraction finds boxes (Find
// All or a click inside one): Whisker Lo / Q1 / Q3 / Whisker Hi columns,
// the median as the point's value, outliers in "<dataset> Outliers"; drag,
// delete, save and load.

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

// [x, whisker lo, Q1, median, Q3, whisker hi, outliers] in data units (x
// 0..10 over px 100..700, y 0..100 over px 500..100)
const BOXES = [
    [2, 12, 25, 31, 40, 55, [70]],
    [4, 30, 38, 46, 52, 64, []],
    [6, 20, 34, 40.5, 50, 72, [10, 85]],
    [8, 40, 52, 60, 68, 80, []]
];

const draw = `(ctx) => {
    const X = (x) => 100 + x * 60, Y = (y) => 500 - y * 4;
    for (const [x, lo, q1, med, q3, hi, out] of ${JSON.stringify(BOXES)}) {
        const c = X(x);
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(c, Y(q3)); ctx.lineTo(c, Y(hi)); ctx.moveTo(c - 10, Y(hi)); ctx.lineTo(c + 10, Y(hi));
        ctx.moveTo(c, Y(q1)); ctx.lineTo(c, Y(lo)); ctx.moveTo(c - 10, Y(lo)); ctx.lineTo(c + 10, Y(lo));
        ctx.stroke();
        ctx.strokeStyle = '#1f77b4';
        ctx.strokeRect(c - 22, Y(q3), 44, Y(q1) - Y(q3));
        ctx.strokeStyle = '#ff7f0e';
        ctx.beginPath(); ctx.moveTo(c - 22, Y(med)); ctx.lineTo(c + 22, Y(med)); ctx.stroke();
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
        for (const o of out) { ctx.beginPath(); ctx.arc(c, Y(o), 4, 0, 7); ctx.stroke(); }
    }
}`;

async function table(page, name = null) {
    return page.evaluate((name) => {
        const plotData = wpd.appData.getPlotData();
        const ds = name == null ? wpd.tree.getActiveDataset() : plotData.getDatasets().find(d => d.name === name);
        wpd.plotDataProvider.setDataSource(ds);
        return wpd.plotDataProvider.getData();
    }, name);
}

test('XY: Find All, outliers, drag the median, delete a box, export, save and load', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, draw));
    await calibrateXY(page);
    await page.keyboard.press('o');
    await expect(page.locator('#box-plot-button')).toHaveClass(/pressed-button/);
    await expect(page.locator('#box-plot-controls')).toBeVisible();
    await page.locator('#box-plot-find-all').click();
    await expect(page.locator('#box-plot-status')).toContainText('4');

    let t = await table(page);
    expect(t.fields).toEqual(['X', 'Y', 'Whisker Lo', 'Q1', 'Q3', 'Whisker Hi']);
    BOXES.forEach(([x, lo, q1, med, q3, hi], i) => {
        const want = [x, med, lo, q1, q3, hi];
        t.rawData[i].forEach((v, k) => expect(Math.abs(v - want[k]), `box ${i} ${t.fields[k]}: ${v}`).toBeLessThan(0.2));
    });
    const out = await table(page, 'Default Dataset Outliers');
    const outY = out.rawData.map(r => Math.round(r[1])).sort((a, b) => a - b);
    expect(outY).toEqual([10, 70, 85]);

    // drag the first median down by 3 units (12 px)
    const a = await imageToScreen(page, 220, 500 - 31 * 4);
    const b = await imageToScreen(page, 222, 500 - 28 * 4);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, {
        steps: 4
    });
    await page.mouse.up();
    t = await table(page);
    expect(Math.abs(t.rawData[0][1] - 28)).toBeLessThan(0.5); // a screen pixel
    expect(Math.abs(t.rawData[0][0] - 2)).toBeLessThan(0.05);

    // Delete removes the selected box and its outliers
    await page.keyboard.press('Delete');
    t = await table(page);
    expect(t.rawData.length).toBe(3);
    expect((await table(page, 'Default Dataset Outliers')).rawData.length).toBe(2);

    // a click inside a box puts it back
    await clickImage(page, 225, 500 - 35 * 4);
    t = await table(page);
    expect(t.rawData.length).toBe(4);
    expect((await table(page, 'Default Dataset Outliers')).rawData.length).toBe(3);

    // CSV export carries the columns
    await selectTree(page, 'Datasets');
    await page.locator('#dataset-group-tree-widget input[value="Export All Data"]').click();
    await expectPopupVisible(page, 'export-all-data-popup');
    await page.selectOption('#export-all-data-format', 'csv');
    const csv = await download(page, () => page.locator('#export-all-data-popup input[value="Download"]').click());
    const rows = csv.text().trim().split('\n').map((r) => r.split(',').map((c) => c.trim()));
    expect(rows[1].slice(0, 6)).toEqual(['X', 'Y', 'Whisker Lo', 'Q1', 'Q3', 'Whisker Hi']);

    // save and load
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'boxes');
    const file = await download(page, () => page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    await selectTree(page, 'Datasets', 'Default Dataset');
    const again = await table(page, 'Default Dataset');
    expect(again.rawData).toEqual(t.rawData);
});

test('bar axes: filled horizontal boxes with category names', async ({
    page
}) => {
    // horizontal boxes over x 100..700 = 0..100 (6 px per unit), categories
    // at y 180, 300, 420
    const boxes = [
        [180, 10, 20, 30, 45, 60],
        [300, 25, 35, 50, 58, 75],
        [420, 5, 15, 22, 35, 50]
    ];
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {
        const X = (v) => 100 + v * 6;
        const colors = ['#4c72b0', '#dd8452', '#55a868'];
        ${JSON.stringify(boxes)}.forEach(([y, lo, q1, med, q3, hi], i) => {
            ctx.strokeStyle = '#3d3d3d'; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(X(lo), y); ctx.lineTo(X(q1), y); ctx.moveTo(X(q3), y); ctx.lineTo(X(hi), y); ctx.stroke();
            ctx.fillStyle = colors[i]; ctx.fillRect(X(q1), y - 25, X(q3) - X(q1), 50);
            ctx.strokeRect(X(q1), y - 25, X(q3) - X(q1), 50);
            ctx.beginPath(); ctx.moveTo(X(med), y - 25); ctx.lineTo(X(med), y + 25); ctx.stroke();
        });
    }`));
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-bar').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await clickImage(page, 100, 500);
    await clickImage(page, 700, 500);
    await page.fill('#bar-axes-p1', '0');
    await page.fill('#bar-axes-p2', '100');
    await page.fill('#bar-axes-categories', 'Low, Mid, High');
    await page.locator('#bar-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    await page.locator('#box-plot-button').click();
    await expect(page.locator('#box-plot-direction')).toHaveValue('x');
    await page.locator('#box-plot-find-all').click();
    const t = await table(page);
    expect(t.fields).toEqual(['Label', 'Value', 'Whisker Lo', 'Q1', 'Q3', 'Whisker Hi']);
    expect(t.rawData.map(r => r[0])).toEqual(['Low', 'Mid', 'High']);
    boxes.forEach(([y, lo, q1, med, q3, hi], i) => {
        const want = [med, lo, q1, q3, hi];
        t.rawData[i].slice(1).forEach((v, k) => expect(Math.abs(v - want[k]), `box ${i} ${t.fields[k + 1]}: ${v}`).toBeLessThan(0.2));
    });
});
