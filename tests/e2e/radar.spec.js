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

// Radar (spider) charts: Radar axes (Detect Spokes or typed), Radar Vertices
// extraction, a spoke with its own scale, points added by hand, the table,
// save and load.

const {
    test,
    expect,
    openApp,
    makePng,
    loadImage,
    clickImage,
    expectPopupVisible,
    calibrateAxesDialogButton,
    selectTree,
    menu,
    download,
    closeStartPopup,
} = require('./helpers');

// six spokes clockwise from 12 o'clock, center (400, 300), radius 200; a red
// line series and a blue filled one (values as shares of the radius)
const RED = [0.8, 0.55, 0.9, 0.35, 0.7, 0.6];
const BLUE = [0.4, 0.75, 0.3, 0.65, 0.2, 0.85];

function radarDraw(n = 6) {
    return `(ctx) => {
        const n = ${n};
        const pt = (k, f) => [400 + f * 200 * Math.cos(-Math.PI / 2 + k * 2 * Math.PI / n), 300 + f * 200 * Math.sin(-Math.PI / 2 + k * 2 * Math.PI / n)];
        ctx.strokeStyle = '#cccccc'; ctx.lineWidth = 1;
        for (const f of [0.2, 0.4, 0.6, 0.8, 1]) {
            ctx.beginPath();
            for (let k = 0; k <= n; k++) { const p = pt(k % n, f); k ? ctx.lineTo(...p) : ctx.moveTo(...p); }
            ctx.stroke();
        }
        for (let k = 0; k < n; k++) { ctx.beginPath(); ctx.moveTo(400, 300); ctx.lineTo(...pt(k, 1)); ctx.stroke(); }
        ctx.font = '14px sans-serif'; ctx.fillStyle = '#222'; ctx.textAlign = 'center';
        for (let k = 0; k < n; k++) { const p = pt(k, 1.12); ctx.fillText('Axis ' + 'ABCDEFGH'[k], p[0], p[1] + 5); }
        const series = (vals, color, fill) => {
            ctx.beginPath();
            vals.slice(0, n).forEach((v, k) => { const p = pt(k, v); k ? ctx.lineTo(...p) : ctx.moveTo(...p); });
            ctx.closePath();
            if (fill) { ctx.globalAlpha = 0.25; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1; }
            ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
        };
        series(${JSON.stringify(RED)}, '#d62728', false);
        series(${JSON.stringify(BLUE)}, '#1f77b4', true);
    }`;
}

async function radarTable(page) {
    return page.evaluate(() => {
        wpd.plotDataProvider.setDataSource(wpd.tree.getActiveDataset());
        return wpd.plotDataProvider.getData();
    });
}

async function startRadarCalibration(page) {
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-radar').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await expect(page.locator('#radar-axes-sidebar')).toBeVisible();
}

async function pickColor(page, rgb) {
    await page.locator('#color-button').click();
    const chips = page.locator('#color-picker-dominant-colors .color-option-box');
    const styles = await chips.evaluateAll(els => els.map(e => getComputedStyle(e).backgroundColor));
    const dist = (s) => {
        const c = s.match(/\d+/g).map(Number);
        return Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2]);
    };
    const best = styles.reduce((b, s, i) => dist(s) < dist(styles[b]) ? i : b, 0);
    expect(dist(styles[best])).toBeLessThan(6);
    await chips.nth(best).click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
}

test('radar: Detect Spokes, Radar Vertices, names, own scale, table, save and load', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makePng(page, 800, 600, radarDraw()));
    await startRadarCalibration(page);
    await expect(page.locator('#radar-axes-calibrate')).toBeDisabled();
    // Detect Spokes needs the two clicks first
    await page.locator('#radar-axes-detect').click();
    await expect(page.locator('#radar-axes-status')).toHaveText('Click the center and the end of a spoke first');
    // the center, then the end of the first spoke 3° off its line
    await page.keyboard.down('Alt');
    await clickImage(page, 400, 300);
    await clickImage(page, 400 + 200 * Math.sin(0.05), 300 - 200 * Math.cos(0.05));
    await page.keyboard.up('Alt');
    await expect(page.locator('#radar-axes-calibrate')).toBeEnabled();
    await page.locator('#radar-axes-detect').click();
    await expect(page.locator('#radar-axes-status')).toHaveText('6 spokes found');
    await expect(page.locator('#radar-axes-spokes')).toHaveValue('6');
    // the center where the spokes meet, the end on the first spoke and the
    // outer ring
    const [center, tip] = await page.evaluate(() => [0, 1].map((i) => wpd.graphicsWidget.getActiveTool()._calibration.getPoint(i)));
    expect(Math.hypot(center.px - 400, center.py - 300)).toBeLessThan(0.3);
    expect(Math.abs(tip.px - 400)).toBeLessThan(0.3);
    expect(Math.abs(tip.py - 100)).toBeLessThan(0.5);
    await page.fill('#radar-axes-min', '0');
    await page.fill('#radar-axes-max', '10');
    await page.fill('#radar-axes-categories', 'A, B, C, D, E, F');
    await page.fill('#radar-axes-ranges', ', , 0:50');
    await page.locator('#radar-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    // no guided trace on radar axes
    await expect(page.locator('#trace-button')).toBeHidden();

    // Radar Vertices is the algorithm for radar axes
    await expect(page.locator('#auto-extract-algo-name option')).toHaveCount(1);
    await expect(page.locator('#auto-extract-algo-name')).toHaveValue('radar');
    await pickColor(page, [214, 39, 40]);
    await page.locator('#algo-run-btn').click();
    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset().getCount())).toBe(6);
    const table = await radarTable(page);
    expect(table.fields).toEqual(['Label', 'Value', 'Spoke']);
    expect(table.rawData.map((r) => r[0])).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(table.rawData.map((r) => r[2])).toEqual([1, 2, 3, 4, 5, 6]);
    table.rawData.forEach((r, i) => {
        const truth = RED[i] * (i === 2 ? 50 : 10);
        const span = i === 2 ? 50 : 10;
        expect(Math.abs(r[1] - truth) / span, `spoke ${r[0]}: ${r[1]} vs ${truth}`).toBeLessThan(0.004);
    });
    await expect(page.locator('#algo-quality-note')).toBeHidden();

    // the CSV export carries the same columns
    await selectTree(page, 'Datasets');
    await page.locator('#dataset-group-tree-widget input[value="Export All Data"]').click();
    await expectPopupVisible(page, 'export-all-data-popup');
    await page.selectOption('#export-all-data-format', 'csv');
    const csv = await download(page, () => page.locator('#export-all-data-popup input[value="Download"]').click());
    const rows = csv.text().trim().split('\n').map((r) => r.split(',').map((c) => c.trim()));
    expect(rows[1].slice(0, 3)).toEqual(['Label', 'Value', 'Spoke']);
    expect(rows[4][0]).toBe('C');
    expect(Number(rows[4][1])).toBeCloseTo(45, 0);

    // save and load: the axes (spokes, scale, own range, names) come back
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'radar');
    const file = await download(page, () => page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    await selectTree(page, 'Datasets', 'Default Dataset');
    const again = await radarTable(page);
    expect(again.rawData.map((r) => [r[0], r[1].toFixed(4)])).toEqual(table.rawData.map((r) => [r[0], r[1].toFixed(4)]));
    const opts = await page.evaluate(() => {
        const ax = wpd.appData.getPlotData().getAxesColl()[0];
        return ax instanceof wpd.RadarAxes ? ax.getOptions() : null;
    });
    expect(opts).toEqual({
        spokes: 6,
        clockwise: true,
        min: 0,
        max: 10,
        ranges: [null, null, [0, 50]]
    });
});

test('radar by hand: typed spokes, anticlockwise, points added by clicking, kept by a run', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makePng(page, 800, 600, radarDraw(5)));
    await startRadarCalibration(page);
    await page.keyboard.down('Alt');
    await clickImage(page, 400, 300);
    await clickImage(page, 400, 100);
    await page.keyboard.up('Alt');
    await page.fill('#radar-axes-spokes', '5');
    // drawn clockwise: with anticlockwise the second spoke is the last one
    await page.selectOption('#radar-axes-direction', 'anticlockwise');
    await page.locator('#radar-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();

    await page.locator('#manual-select-button').click();
    const pt = (k, f) => [400 + f * 200 * Math.cos(-Math.PI / 2 + k * 2 * Math.PI / 5), 300 + f * 200 * Math.sin(-Math.PI / 2 + k * 2 * Math.PI / 5)];
    await page.keyboard.down('Alt');
    await clickImage(page, ...pt(4, BLUE[4]));
    await clickImage(page, ...pt(1, BLUE[1]));
    await page.keyboard.up('Alt');
    const table = await radarTable(page);
    expect(table.rawData.map((r) => r[2])).toEqual([2, 5]);
    expect(table.rawData[0][0]).toBe('Spoke 2');
    expect(Math.abs(table.rawData[0][1] - 100 * BLUE[4])).toBeLessThan(1);
    expect(Math.abs(table.rawData[1][1] - 100 * BLUE[1])).toBeLessThan(1);

    // Radar Vertices keeps the points placed by hand (one per spoke) and
    // finds the other spokes
    await pickColor(page, [31, 119, 180]);
    await page.locator('#algo-run-btn').click();
    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset().getCount())).toBe(5);
    const spokes = (await radarTable(page)).rawData.map((r) => r[2]).sort();
    expect(spokes).toEqual([1, 2, 3, 4, 5]);
});
