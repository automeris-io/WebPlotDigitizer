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

// Pie and donut charts: Pie axes (Detect Pie or two clicks), Pie Wedges
// extraction, wedges added by hand, the table and export, save and load.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    clickImage,
    expectPopupVisible,
    calibrateAxesDialogButton,
    selectTree,
    menu,
    download,
    closeStartPopup,
} = require('./helpers');

// wedges of 35, 25, 22.5, 12.5 and 5% clockwise from 12 o'clock, center
// (400, 300), radius 180, white separators, printed percentages and names
const WEDGES = [
    ['#4c72b0', 35, 'A'],
    ['#dd8452', 25, 'B'],
    ['#55a868', 22.5, 'C'],
    ['#c44e52', 12.5, 'D'],
    ['#8172b3', 5, 'E']
];

function pieDraw(hole = 0) {
    return `(ctx) => {
        let t = -Math.PI / 2;
        for (const [c, v, n] of ${JSON.stringify(WEDGES)}) {
            const t1 = t + v / 100 * 2 * Math.PI;
            ctx.beginPath(); ctx.moveTo(400, 300); ctx.arc(400, 300, 180, t, t1); ctx.closePath();
            ctx.fillStyle = c; ctx.fill();
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
            t = t1;
        }
        if (${hole} > 0) {
            ctx.beginPath(); ctx.arc(400, 300, 180 * ${hole}, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
        }
        t = -Math.PI / 2;
        for (const [c, v, n] of ${JSON.stringify(WEDGES)}) {
            const tm = t + v / 100 * Math.PI;
            ctx.font = 'bold 15px sans-serif';
            ctx.fillStyle = '#fff';
            ctx.fillText(v + '%', 400 + 120 * Math.cos(tm) - 15, 300 + 120 * Math.sin(tm) + 5);
            ctx.fillStyle = '#222';
            ctx.fillText(n, 400 + 200 * Math.cos(tm) - 5, 300 + 200 * Math.sin(tm) + 5);
            t += v / 100 * 2 * Math.PI;
        }
    }`;
}

async function pieTable(page) {
    return page.evaluate(() => {
        wpd.plotDataProvider.setDataSource(wpd.tree.getActiveDataset());
        return wpd.plotDataProvider.getData();
    });
}

async function startPieCalibration(page) {
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-pie').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await expect(page.locator('#pie-axes-sidebar')).toBeVisible();
}

test('pie: Detect Pie, Pie Wedges, names, table, export, save and load', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, pieDraw()));
    await startPieCalibration(page);
    await expect(page.locator('#pie-axes-calibrate')).toBeDisabled();
    await page.locator('#pie-axes-detect').click();
    await expect(page.locator('#pie-axes-calibrate')).toBeEnabled();
    const cal = await page.evaluate(() => {
        const t = wpd.graphicsWidget.getActiveTool();
        return [0, 1].map((i) => t._calibration.getPoint(i));
    });
    expect(Math.hypot(cal[0].px - 400, cal[0].py - 300)).toBeLessThan(0.3);
    expect(Math.hypot(cal[1].px - 400, cal[1].py - 120)).toBeLessThan(1.5); // the rim at 12 o'clock
    await page.fill('#pie-axes-categories', 'A, B, C, D, E');
    await page.locator('#pie-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();

    // Pie Wedges is the algorithm for pie axes
    await expect(page.locator('#auto-extract-algo-name option')).toHaveCount(1);
    await expect(page.locator('#auto-extract-algo-name')).toHaveValue('pieWedges');
    await page.locator('#algo-run-btn').click();
    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset().getCount())).toBe(5);

    const table = await pieTable(page);
    expect(table.fields).toEqual(['Label', 'Percent', 'Start', 'Sweep', 'Color']);
    expect(table.rawData.map((r) => r[0])).toEqual(['A', 'B', 'C', 'D', 'E']);
    table.rawData.forEach((r, i) => expect(Math.abs(r[1] - WEDGES[i][1]), `wedge ${r[0]}: ${r[1]}%`).toBeLessThan(0.1));
    expect(table.rawData.map((r) => r[4])).toEqual(WEDGES.map((w) => w[0]));

    // the data table popup and CSV export carry the same columns
    await page.locator('#acquire-data-sidebar input[value="View Data"], input[value="View Data"]').first().click();
    await expectPopupVisible(page, 'csv-window');
    await expect(page.locator('#csv-window')).toContainText('Percent');
    await page.locator('#csv-window input[value="Close"]').click();
    await selectTree(page, 'Datasets');
    await page.locator('#dataset-group-tree-widget input[value="Export All Data"]').click();
    await expectPopupVisible(page, 'export-all-data-popup');
    await page.selectOption('#export-all-data-format', 'csv');
    const csv = await download(page, () => page.locator('#export-all-data-popup input[value="Download"]').click());
    const rows = csv.text().trim().split('\n').map((r) => r.split(',').map((c) => c.trim()));
    expect(rows[1].slice(0, 4)).toEqual(['Label', 'Percent', 'Start', 'Sweep']);
    expect(rows[2][0]).toBe('A');
    expect(Number(rows[2][1])).toBeCloseTo(35, 0);

    // save and load: the axes, the wedges and their names come back
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'pie');
    const file = await download(page, () => page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    await selectTree(page, 'Datasets', 'Default Dataset');
    const again = await pieTable(page);
    expect(again.rawData.map((r) => r.slice(0, 2).map((v) => typeof v === 'number' ? v.toFixed(3) : v)))
        .toEqual(table.rawData.map((r) => r.slice(0, 2).map((v) => typeof v === 'number' ? v.toFixed(3) : v)));
    expect(await page.evaluate(() => wpd.appData.getPlotData().getAxesColl()[0] instanceof wpd.PieAxes)).toBe(true);
});

test('donut by hand: two clicks, anticlockwise, wedges added by clicking, labels edited', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, pieDraw(0.55)));
    await startPieCalibration(page);
    // the center, then the rim at 12 o'clock
    await page.keyboard.down('Alt');
    await clickImage(page, 400, 300);
    await clickImage(page, 400, 125);
    await page.keyboard.up('Alt');
    await page.selectOption('#pie-axes-direction', 'anticlockwise');
    await page.locator('#pie-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();

    // boundaries at 12 o'clock and between B and C (60% clockwise = 216°)
    await page.locator('#manual-select-button').click();
    const at = (deg) => [400 + 150 * Math.cos((deg - 90) * Math.PI / 180), 300 + 150 * Math.sin((deg - 90) * Math.PI / 180)];
    await page.keyboard.down('Alt'); // exactly where clicked
    await clickImage(page, ...at(0));
    await clickImage(page, ...at(216));
    await page.keyboard.up('Alt');
    let table = await pieTable(page);
    expect(table.rawData.length).toBe(2);
    // anticlockwise from 12 o'clock: 144° to the B/C boundary, then 216° back
    // (clicks land within a screen pixel: about half a degree here)
    expect(Math.abs(table.rawData[1][2] - 144)).toBeLessThan(1.2);
    expect(Math.abs(table.rawData[1][1] - 60)).toBeLessThan(0.4);
    expect(Math.abs(table.rawData[0][1] - 40)).toBeLessThan(0.4);

    // Edit Labels (E) and Adjust Point: a label for the first wedge
    await page.keyboard.press('s');
    await clickImage(page, ...at(0));
    await page.keyboard.press('e');
    await expectPopupVisible(page, 'data-point-label-editor');
    await page.keyboard.type('Rest');
    await page.keyboard.press('Enter');
    table = await pieTable(page);
    expect(table.rawData[0][0]).toBe('Rest');
    // value overrides (R) do not apply to wedges
    await page.keyboard.press('r');
    await expectPopupVisible(page, 'data-point-value-override-editor', false);
    expect(await page.evaluate(() => wpd.appData.getPlotData().getAxesColl()[0].getShape().inner)).toBe(0);
});

test('Detect Pie on a tilted donut finds its hole and tilt', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {
        ctx.save(); ctx.translate(400, 300); ctx.rotate(0.2); ctx.scale(1, 0.55);
        const parts = [['#4c72b0', 0.5], ['#dd8452', 0.3], ['#55a868', 0.2]];
        let t = -Math.PI / 2;
        for (const [c, f] of parts) {
            ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 200, t, t + f * 2 * Math.PI); ctx.closePath();
            ctx.fillStyle = c; ctx.fill(); t += f * 2 * Math.PI;
        }
        ctx.beginPath(); ctx.arc(0, 0, 100, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.restore();
    }`));
    await startPieCalibration(page);
    await page.locator('#pie-axes-detect').click();
    await page.locator('#pie-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    const shape = await page.evaluate(() => wpd.appData.getPlotData().getAxesColl()[0].getShape());
    expect(shape.ratio).toBeCloseTo(0.55, 1);
    expect(shape.tilt).toBeCloseTo(0.2, 1);
    expect(shape.inner).toBeCloseTo(0.5, 1);
    await page.locator('#algo-run-btn').click();
    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset().getCount())).toBe(3);
    const table = await pieTable(page);
    [50, 30, 20].forEach((v, i) => expect(Math.abs(table.rawData[i][1] - v), `wedge ${i}: ${table.rawData[i][1]}%`).toBeLessThan(0.2));
});
