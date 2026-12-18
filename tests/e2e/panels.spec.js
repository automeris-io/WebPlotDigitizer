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

// Multi-panel figures: the Select Axes Type popup offers one axes per panel;
// each panel is calibrated in turn (zoomed into view, named Panel k, with a
// dataset of its name); Plot Area masks the panel of the dataset's axes.

const {
    test,
    expect,
    openApp,
    makePng,
    loadImage,
    clickImage,
    expectPopupVisible,
    calibrateAxesDialogButton,
} = require('./helpers');

// a 2 x 2 figure: panel k has x 0..10 over its width and y 0..(k+1)*10 over
// its height
const PANELS = [
    [80, 50, 360, 260],
    [480, 50, 760, 260],
    [80, 340, 360, 550],
    [480, 340, 760, 550]
];
const FIGURE = `(ctx) => {
    const panels = ${JSON.stringify(PANELS)};
    ctx.font = '12px sans-serif';
    panels.forEach(([x0, y0, x1, y1], i) => {
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
        ctx.fillStyle = '#000';
        for (let k = 0; k <= 5; k++) {
            const x = x0 + k * (x1 - x0) / 5, y = y1 - k * (y1 - y0) / 5;
            ctx.fillRect(x - 0.75, y1, 1.5, 6); ctx.fillRect(x0 - 6, y - 0.75, 6, 1.5);
            ctx.fillText(String(k * 2), x - 4, y1 + 20);
            ctx.fillText(String(k * 2 * (i + 1)), x0 - 30, y + 4);
        }
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText('(' + 'abcd'[i] + ')', x0 - 40, y0 - 12);
        ctx.font = '12px sans-serif';
        ctx.strokeStyle = ['#c00', '#06c', '#090', '#808'][i]; ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k <= 40; k++) {
            const x = x0 + 5 + k * (x1 - x0 - 10) / 40;
            const y = y1 - 5 - (y1 - y0 - 10) * (0.5 + 0.4 * Math.sin(k / 6 + i));
            k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
    });
}`;

test('multi-panel figure: one axes per panel, calibrated in turn', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makePng(page, 840, 600, FIGURE));
    // loading the image opens the Select Axes Type popup
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-xy').click();
    await expect(page.locator('#calibrate-axes-panels-row')).toBeVisible();
    await expect(page.locator('#calibrate-axes-panels-text')).toHaveText('One axes per panel (4 panels found)');
    // not offered for pie charts
    await page.locator('#calibrate-axes-option-pie').click();
    await expect(page.locator('#calibrate-axes-panels-row')).toBeHidden();
    await page.locator('#calibrate-axes-option-xy').click();
    await page.locator('#calibrate-axes-panels').check();
    await calibrateAxesDialogButton(page, 'calibrate').click();

    for (let i = 0; i < 4; i++) {
        const [x0, y0, x1, y1] = PANELS[i];
        await expect(page.locator('#xy-axes-sidebar')).toBeVisible();
        await expect(page.locator('#xy-axes-sidebar p.panel-status')).toHaveText(`Panel ${i + 1} of 4: calibrate this panel; the next one follows`);
        await expect(page.locator('#xy-axes-name')).toHaveValue(`Panel ${i + 1}`);
        // the panel is in view, zoomed in
        const view = await page.evaluate(([x0, y0, x1, y1]) => {
            const c = document.getElementById('graphics-container');
            const r = c.getBoundingClientRect();
            const a = wpd.graphicsWidget.imageToScreenPx(x0, y0),
                b = wpd.graphicsWidget.imageToScreenPx(x1, y1);
            return {
                inside: a.x >= c.scrollLeft && a.y >= c.scrollTop && b.x <= c.scrollLeft + c.clientWidth && b.y <= c.scrollTop + c.clientHeight,
                zoom: wpd.graphicsWidget.getZoomRatio()
            };
        }, PANELS[i]);
        expect(view.inside).toBe(true);
        await page.keyboard.down('Alt');
        await clickImage(page, x0, y1);
        await clickImage(page, x1, y1);
        await clickImage(page, x0, y1);
        await clickImage(page, x0, y0);
        await page.keyboard.up('Alt');
        await page.fill('#xy-axes-x1', '0');
        await page.fill('#xy-axes-x2', '10');
        await page.fill('#xy-axes-y1', '0');
        await page.fill('#xy-axes-y2', String(10 * (i + 1)));
        await page.locator('#xy-axes-calibrate').click();
    }
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    await expect(page.locator('#xy-axes-sidebar p.panel-status')).toBeHidden();

    const summary = await page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        return {
            axes: plotData.getAxesNames(),
            datasets: plotData.getDatasets().map((ds) => [ds.name, plotData.getAxesForDataset(ds).name]),
            // the middle of each panel in its own values
            mid: plotData.getAxesColl().map((ax, i) => {
                const p = [
                    [220, 155],
                    [620, 155],
                    [220, 445],
                    [620, 445]
                ][i];
                return ax.pixelToData(p[0], p[1]);
            })
        };
    });
    expect(summary.axes).toEqual(['Panel 1', 'Panel 2', 'Panel 3', 'Panel 4']);
    expect(summary.datasets).toEqual([
        ['Panel 1', 'Panel 1'],
        ['Panel 2', 'Panel 2'],
        ['Panel 3', 'Panel 3'],
        ['Panel 4', 'Panel 4']
    ]);
    summary.mid.forEach((v, i) => {
        expect(Math.abs(v[0] - 5)).toBeLessThan(0.1);
        expect(Math.abs(v[1] - 5 * (i + 1))).toBeLessThan(0.1 * (i + 1));
    });

    // Plot Area on panel 3's dataset masks panel 3 only
    // the dataset (the axes of the same name comes first in the tree)
    await page.locator('#tree-container').getByText('Panel 3', {
        exact: true
    }).last().click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    await page.locator('#plot-area-mask').click();
    const mask = await page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        const ds = plotData.getDatasets()[2];
        const ad = plotData.getAutoDetectionDataForDataset(ds);
        const W = wpd.graphicsWidget.getImageData().width;
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
        for (const i of ad.mask) {
            const x = i % W,
                y = Math.floor(i / W);
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
        return [x0, y0, x1, y1];
    });
    expect(mask[0]).toBeGreaterThan(78);
    expect(mask[1]).toBeGreaterThan(338);
    expect(mask[2]).toBeLessThan(362);
    expect(mask[3]).toBeLessThan(552);
});
