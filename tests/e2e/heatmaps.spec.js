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

// Heatmaps: the Heatmap algorithm with a color bar set from two clicked
// ticks and their values; a value per cell, the matrix export, save and
// load.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    clickImage,
    menu,
    download,
    expectPopupVisible,
    closeStartPopup,
} = require('./helpers');

// 5 × 4 cells over the plot box (x 0..10, y 0..100), values -1..3 on a
// viridis-like map; the bar at x 730..750 from -1 (y 500) to 3 (y 100),
// ticks at integers beside it
const VALUES = [
    [2.6, 1.9, 0.4, -0.7, 1.2],
    [0.0, 2.2, 2.9, 1.5, -0.2],
    [-0.9, 0.8, 1.7, 2.4, 0.6],
    [1.1, -0.4, 0.3, 2.0, 2.7]
];

const draw = `(ctx) => {
    const C = [[0.2777, 0.0054, 0.3341], [0.1051, 1.4046, 1.3846], [-0.3309, 0.2148, 0.0951], [-4.6342, -5.7991, -19.3324], [6.2283, 14.1799, 56.6906], [4.7764, -13.7451, -65.3530], [-5.4355, 4.6459, 26.3124]];
    const map = (t) => [0, 1, 2].map(k => Math.max(0, Math.min(255, Math.round(255 * C.reduceRight((acc, c) => acc * t + c[k], 0)))));
    const rgb = (t) => 'rgb(' + map(t).join(',') + ')';
    ${JSON.stringify(VALUES)}.forEach((row, r) => row.forEach((v, c) => {
        ctx.fillStyle = rgb((v + 1) / 4);
        ctx.fillRect(101 + c * 119.6, 101 + r * 99.5, 119.6, 99.5);
    }));
    for (let y = 100; y < 500; y++) { ctx.fillStyle = rgb((500 - y - 0.5) / 400); ctx.fillRect(730, y, 20, 1); }
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.strokeRect(729.5, 99.5, 21, 401);
    ctx.fillStyle = '#000'; ctx.font = '13px sans-serif';
    for (let v = -1; v <= 3; v++) { const y = 500 - (v + 1) * 100; ctx.fillRect(751, y - 0.5, 5, 1); ctx.fillText(String(v), 760, y + 4); }
}`;

async function altClick(page, x, y) {
    await page.keyboard.down('Alt');
    await clickImage(page, x, y);
    await page.keyboard.up('Alt');
}

test('heatmap: color bar from two ticks, a value per cell, matrix export, save and load', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, draw));
    await calibrateXY(page);

    await page.selectOption('#auto-extract-algo-name', 'heatmap');
    await expect(page.locator('#heatmap-controls')).toBeVisible();
    await expect(page.locator('#algo-param-cell')).toHaveValue('auto');
    // running first asks for the bar
    await page.locator('#algo-run-btn').click();
    await expect(page.locator('#heatmap-status')).toHaveText('Set the color bar first');

    await page.locator('#heatmap-colorbar-btn').click();
    await expect(page.locator('#heatmap-colorbar-btn')).toHaveClass(/pressed-button/);
    await expect(page.locator('#heatmap-status')).toHaveText('Click a labeled tick on the color bar');
    // the ticks of 0 and 2, beside the bar
    await altClick(page, 753, 400);
    await expect(page.locator('#heatmap-status')).toHaveText(/Click another labeled tick/);
    await altClick(page, 753, 200);
    await expect(page.locator('#heatmap-colorbar-values')).toBeVisible();
    await expect(page.locator('#heatmap-v1')).toBeFocused();
    await expect(page.locator('#heatmap-status')).toHaveText('Type the values at the two ticks');
    await page.fill('#heatmap-v1', '0');
    await page.fill('#heatmap-v2', '2');
    await page.locator('#heatmap-v2').press('Tab');
    // the bar followed to its ends: -1 to 3 (within a click's error)
    await expect(page.locator('#heatmap-status')).toHaveText(/^Color bar: \S+ to \S+$/);
    const [lo, hi] = (await page.locator('#heatmap-status').textContent()).match(/-?[\d.]+/g).map(Number);
    expect(Math.abs(lo + 1)).toBeLessThan(0.05);
    expect(Math.abs(hi - 3)).toBeLessThan(0.05);
    await expect(page.locator('#heatmap-colorbar-preview')).toBeVisible();

    await page.locator('#algo-run-btn').click();
    await expect(page.locator('#heatmap-status')).toHaveText('Cells: 20 (4 × 5)');
    const cells = await page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            out.push(ds.getPixel(i).metadata);
        }
        return out;
    });
    expect(cells.length).toBe(20);
    for (const c of cells) {
        // the clicked ticks may be a pixel off: 1% of the scale
        expect(Math.abs(c.value - VALUES[c.row][c.col]), `cell ${c.row},${c.col}: ${c.value}`).toBeLessThan(0.06);
    }

    // the matrix with the cells, Y down the side, X across
    const matrix = await page.evaluate(() => wpd.dataExport.getDatasetTables().find(t => t.name === 'Default Dataset matrix'));
    expect(matrix.headers.length).toBe(6);
    expect(matrix.headers.slice(1).map(Number).map(Math.round)).toEqual([1, 3, 5, 7, 9]);
    expect(matrix.rows.map(r => Math.round(r[0] / 12.5) * 12.5)).toEqual([87.5, 62.5, 37.5, 12.5]);
    expect(Math.abs(matrix.rows[1][3] - VALUES[1][2])).toBeLessThan(0.06);

    // save and load: the points and the color bar
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'heatmap');
    const file = await download(page, () => page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    const again = await page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        const ds = plotData.getDatasets()[0];
        const algo = plotData.getAutoDetectionDataForDataset(ds).algorithm;
        return {
            count: ds.getCount(),
            keys: ds.getMetadataKeys(),
            heatmap: algo instanceof wpd.HeatmapAlgo,
            bar: algo.getColorBar && algo.getColorBar()
        };
    });
    expect(again.count).toBe(20);
    expect(again.keys).toEqual(['value', 'row', 'col']);
    expect(again.heatmap).toBe(true);
    expect([again.bar.v1, again.bar.v2]).toEqual([0, 2]);
});

test('heatmap: Find places the color bar ticks, only the values are typed', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, draw));
    await calibrateXY(page);
    await page.selectOption('#auto-extract-algo-name', 'heatmap');
    await page.locator('#heatmap-colorbar-find').click();
    // the outermost labeled ticks: -1 (bottom) and 3 (top)
    const bar = await page.evaluate(() => wpd.algoManager.getAutoDetectionData().algorithm.getColorBar());
    expect(Math.abs(bar.p1.y - 500)).toBeLessThan(0.6);
    expect(Math.abs(bar.p2.y - 100)).toBeLessThan(0.6);
    expect(Math.abs(bar.p1.x - 740)).toBeLessThan(1);
    await expect(page.locator('#heatmap-v1')).toBeFocused();
    await expect(page.locator('#heatmap-status')).toHaveText('Type the values at the two ticks');
    await page.fill('#heatmap-v1', '-1');
    await page.fill('#heatmap-v2', '3');
    await page.locator('#heatmap-v2').press('Tab');
    await expect(page.locator('#heatmap-status')).toHaveText(/^Color bar: \S+ to \S+$/);
    const [lo, hi] = (await page.locator('#heatmap-status').textContent()).match(/-?[\d.]+/g).map(Number);
    expect(Math.abs(lo + 1)).toBeLessThan(0.03);
    expect(Math.abs(hi - 3)).toBeLessThan(0.03);
    await page.locator('#algo-run-btn').click();
    await expect(page.locator('#heatmap-status')).toHaveText('Cells: 20 (4 × 5)');
    const cells = await page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            out.push(ds.getPixel(i).metadata);
        }
        return out;
    });
    for (const c of cells) {
        expect(Math.abs(c.value - VALUES[c.row][c.col]), `cell ${c.row},${c.col}: ${c.value}`).toBeLessThan(0.04);
    }
});

test('heatmap: Find with no color bar says so', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {
        ctx.fillStyle = '#4c72b0';
        ctx.fillRect(200, 200, 300, 150);
    }`));
    await calibrateXY(page);
    await page.selectOption('#auto-extract-algo-name', 'heatmap');
    await page.locator('#heatmap-colorbar-find').click();
    await expect(page.locator('#heatmap-status')).toHaveText(/No color bar with ticks found/);
    expect(await page.evaluate(() => wpd.algoManager.getAutoDetectionData().algorithm.getColorBar())).toBe(null);
});
