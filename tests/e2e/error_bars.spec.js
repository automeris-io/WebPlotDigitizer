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

test('by hand: nudge an end with the arrow keys, set one where none is found, undo, kept by Find All', async ({
    page
}) => {
    await openApp(page);
    // the last point has no error bar drawn
    await loadImage(page, await makeChart(page, draw.replace(/ctx\.beginPath\(\);\s+ctx\.moveTo\(cx, top\)/, 'if (x === 9) { ctx.beginPath(); ctx.arc(cx, cy, 5, 0, 7); ctx.fill(); continue; } $&')));
    await calibrateXY(page);
    await page.locator('#manual-select-button').click();
    await page.keyboard.down('Alt');
    for (const [x, y] of POINTS) {
        await clickImage(page, ...px(x, y));
    }
    await page.keyboard.up('Alt');
    await page.keyboard.press('b');
    await page.locator('#error-bar-find-all').click();
    await expect(page.locator('#error-bar-status')).toContainText('4');
    const bar = (i) => page.evaluate((i) => wpd.tree.getActiveDataset().getErrorBar(i, 'y'), i);
    const found = await bar(0);

    // click the top end: it is selected, not searched again; arrow keys
    // move it along the stem only, Shift faster
    await clickImage(page, ...px(1, 38));
    await page.keyboard.press('ArrowLeft');
    expect(await bar(0)).toEqual(found);
    for (let k = 0; k < 3; k++) {
        await page.keyboard.press('ArrowUp');
    }
    const small = found[0].y - (await bar(0))[0].y;
    expect(small).toBeGreaterThan(0);
    await page.keyboard.press('Shift+ArrowUp');
    const nudged = await bar(0);
    expect(found[0].y - nudged[0].y - small).toBeCloseTo(small / 3 * 10, 3);
    expect(nudged[0].x).toBe(found[0].x);
    expect(nudged[0].manual).toBe(true);
    expect(nudged[1]).toEqual(found[1]);

    // the nudges are one undo step
    await page.locator('#point-undo').click();
    expect(await bar(0)).toEqual(found);
    await page.locator('#point-redo').click();
    expect(await bar(0)).toEqual(nudged);

    // nothing found at the last point: drag up from it, the other side mirrors
    await clickImage(page, ...px(9, 60));
    await expect(page.locator('#error-bar-status')).toContainText('drag from it');
    expect(await bar(4)).toBe(null);
    const drag = async (from, to) => {
        const a = await imageToScreen(page, ...from),
            b = await imageToScreen(page, ...to);
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move(b.x, b.y, {
            steps: 5
        });
        await page.mouse.up();
    };
    await drag(px(9, 60), px(9, 75));
    let t = await table(page);
    expect(Math.abs(t.rawData[4][3] - 75)).toBeLessThan(0.3);
    expect(Math.abs(t.rawData[4][2] - 45)).toBeLessThan(0.3);
    expect((await bar(4))[1].mirrored).toBe(true);
    // then the other end on its own; the whole drag is one undo step
    await drag(px(9, 45), px(9, 52));
    t = await table(page);
    expect(Math.abs(t.rawData[4][2] - 52)).toBeLessThan(0.3);
    expect(Math.abs(t.rawData[4][3] - 75)).toBeLessThan(0.3);

    // an end stops at its point
    const before = await bar(4);
    await drag(px(9, 52), px(9, 66));
    t = await table(page);
    expect(Math.abs(t.rawData[4][2] - 60)).toBeLessThan(0.3);
    await page.waitForTimeout(1100);
    await drag(px(9, 75), px(9, 80));
    await page.locator('#point-undo').click();
    expect(Math.abs((await table(page)).rawData[4][3] - 75)).toBeLessThan(0.3);
    expect(before[0].manual).toBe(true);

    // Find All and a click on the point keep what was set by hand
    const byHand = [await bar(0), await bar(4)];
    await page.locator('#error-bar-find-all').click();
    await expect(page.locator('#error-bar-status')).toContainText('5');
    await clickImage(page, ...px(1, 30));
    expect([await bar(0), await bar(4)]).toEqual(byHand);
    // the point selected: the first press picks the end on that side
    await page.keyboard.press('ArrowDown');
    expect(await bar(0)).toEqual(byHand[0]);
    await page.keyboard.press('ArrowDown');
    expect((await bar(0))[1].y).toBeGreaterThan(byHand[0][1].y);
    // Delete, then a click finds it afresh
    await page.keyboard.press('Delete');
    expect(await bar(0)).toBe(null);
    await clickImage(page, ...px(1, 30));
    expect(await bar(0)).toEqual(found);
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
