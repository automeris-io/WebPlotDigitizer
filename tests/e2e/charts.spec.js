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

// Chart objects: re-plotting datasets as a vector chart, laid over the
// original plot or on a canvas.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    loadImage,
    makeChart,
    calibrateXY,
    addPoints,
    selectTree,
    dragImage,
    expectPopupVisible,
    menu,
    download,
    CHART,
} = require('./helpers');

const objects = (page) => page.evaluate(() => wpd.annotations.getObjects());
const f = (x) => 10 + 8 * x - 0.4 * x * x;
const XS = [0.5, 2.5, 4.5, 6.5, 8.5];

function near(actual, expected, tol) {
    expect(Math.abs(actual - expected), `${actual} ~ ${expected}`).toBeLessThanOrEqual(tol);
}

async function digitized(page) {
    await openApp(page);
    const png = await makeChart(page, `(ctx) => {
        ctx.strokeStyle = '#d33'; ctx.lineWidth = 2; ctx.beginPath();
        for (let x = 0; x <= 10; x += 0.1) ctx.lineTo(100 + x * 60, 500 - (10 + 8 * x - 0.4 * x * x) * 4);
        ctx.stroke();
    }`);
    await loadImage(page, png, 'curve.png');
    await calibrateXY(page);
    await addPoints(page, XS.map(x => CHART.toPixel(x, f(x))));
}

// centers of the chart's markers, in image pixels
const markers = (page) => page.locator('#annotationLayer [data-type="chart"] circle.chart-marker')
    .evaluateAll(els => els.map(e => [parseFloat(e.getAttribute('cx')), parseFloat(e.getAttribute('cy'))]));

test('chart of digitized data: ranges, overlay on the plot, options, renames', async ({
    page
}) => {
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'New Canvas...');
    await page.locator('#new-canvas-create').click();
    await expect(page.locator('#annotations-sidebar')).toBeVisible();
    // nothing digitized yet: a message, no chart
    await page.locator('#annotation-tool-chart').click();
    await dragImage(page, [100, 100], [300, 250]);
    await expectPopupVisible(page, 'messagePopup');
    await page.locator('#messagePopup input[type=button]').click();
    expect(await objects(page)).toHaveLength(0);

    await page.reload();
    await digitized(page);
    await selectTree(page, 'Annotations');
    await page.locator('#annotation-tool-chart').click();
    await dragImage(page, [150, 150], [450, 400]);
    let [chart] = await objects(page);
    expect(chart.type).toBe('chart');
    expect(chart.axes).toBe('XY');
    expect([chart.x.min, chart.x.max, chart.y.min, chart.y.max]).toEqual([0, 10, 10, 50]);
    expect(await markers(page)).toHaveLength(XS.length);
    await expect(page.locator('#annotation-row-chart')).toBeVisible();
    await expect(page.locator('#annotation-objects')).toContainText('XY');

    // laid over the original plot: each marker sits on its digitized point
    await page.locator('#annotation-chart-ymin').fill('0');
    await page.locator('#annotation-chart-ymin').dispatchEvent('change');
    await page.locator('#annotation-chart-ymax').fill('100');
    await page.locator('#annotation-chart-ymax').dispatchEvent('change');
    await page.locator('#annotation-chart-fit').click();
    chart = (await objects(page))[0];
    // the frame's corners are where the calibration puts the range's corners
    const corners = await page.evaluate(() => {
        const axes = wpd.appData.getPlotData().getAxesColl()[0];
        return [axes.dataToPixel(0, 100), axes.dataToPixel(10, 0)];
    });
    near(chart.p[0][0], corners[0].x, 1e-6);
    near(chart.p[0][1], corners[0].y, 1e-6);
    near(chart.p[2][0], corners[1].x, 1e-6);
    near(chart.p[2][1], corners[1].y, 1e-6);
    near(chart.p[2][1], 500, 3);
    const pts = await page.evaluate(() => wpd.appData.getPlotData().getDatasets()[0].getAllPixels());
    const ms = await markers(page);
    ms.sort((a, b) => a[0] - b[0]);
    pts.sort((a, b) => a.x - b.x);
    ms.forEach((m, k) => {
        near(m[0], pts[k].x, 0.01);
        near(m[1], pts[k].y, 0.01);
    });

    // the chart redraws when a point moves
    await selectTree(page, 'Default Dataset');
    await page.evaluate(([x, y]) => {
        const ds = wpd.appData.getPlotData().getDatasets()[0];
        ds.setPixelAt(0, x, y);
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.forceHandlerRepaint();
    }, CHART.toPixel(0.5, 90));
    await selectTree(page, 'Annotations');
    await page.locator('#annotation-tool-select').click();
    await expect.poll(async () => Math.min(...(await markers(page)).map(m => m[1]))).toBeLessThan(CHART.toPixel(0, 89)[1]);

    // select the chart again: options
    const box = await page.evaluate(() => wpd.annotationView.getBounds(wpd.annotations.getObjects()[0]));
    await page.evaluate(() => wpd.annotations.select(0));
    await page.locator('#annotation-chart-show').selectOption('both');
    await expect(page.locator('#annotationLayer [data-type="chart"] g[clip-path] path')).toHaveCount(1);
    await page.locator('#annotation-chart-ylog').check();
    chart = (await objects(page))[0];
    expect(chart.y.log).toBe(true);
    expect([chart.y.min, chart.y.max]).toEqual([10, 100]);
    await expect(page.locator('#annotationLayer [data-type="chart"] text')).toContainText(['10', '20', '50', '100']);
    await page.locator('#annotation-chart-xtitle').fill('Time (s)');
    await page.locator('#annotation-chart-xtitle').dispatchEvent('change');
    await expect(page.locator('#annotationLayer [data-type="chart"] text').filter({
        hasText: 'Time (s)'
    })).toHaveCount(1);
    await page.locator('#annotation-chart-legend').uncheck();
    await expect(page.locator('#annotationLayer [data-type="chart"] text').filter({
        hasText: 'Default Dataset'
    })).toHaveCount(0);
    // hide the dataset
    await page.locator('#annotation-chart-datasets input').uncheck();
    expect((await objects(page))[0].datasets).toEqual([]);
    expect(await markers(page)).toHaveLength(0);
    await page.locator('#annotation-chart-datasets input').check();
    expect((await objects(page))[0].datasets).toBe(null);
    expect(box.width).toBeGreaterThan(600);

    // renaming the dataset and the axes keeps the chart
    await page.evaluate(() => {
        const o = wpd.annotations.getObjects()[0];
        wpd.annotations.update(0, Object.assign({}, o, {
            datasets: ['Default Dataset']
        }));
    });
    await selectTree(page, 'Default Dataset');
    await page.evaluate(() => {
        document.getElementById('rename-dataset-name-input').value = 'Run 1';
        wpd.dataSeriesManagement.renameDataset();
    });
    await page.evaluate(() => {
        // as Rename in the axes' context menu does
        const axes = wpd.appData.getPlotData().getAxesColl()[0];
        wpd.annotations.renameAxes(axes.name, 'Plot A');
        axes.name = 'Plot A';
    });
    chart = (await objects(page))[0];
    expect(chart.datasets).toEqual(['Run 1']);
    expect(chart.axes).toBe('Plot A');
    await selectTree(page, 'Annotations');
    expect(await markers(page)).toHaveLength(XS.length);
});

test('a chart on a canvas re-plots data of another image; SVG export', async ({
    page
}) => {
    await digitized(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'New Canvas...');
    await page.locator('#new-canvas-create').click();
    await expect(page.locator('#annotations-sidebar')).toBeVisible();
    await page.locator('#annotation-tool-chart').click();
    await dragImage(page, [150, 150], [600, 500]);
    const [chart] = await objects(page);
    expect(chart.axes).toBe('XY');
    expect(await markers(page)).toHaveLength(XS.length);
    await expect(page.locator('#annotation-chart-fit')).toBeDisabled();
    const svg = (await download(page, () => page.locator('#annotation-export-svg').click())).text();
    expect(svg.match(/class="chart-marker"/g)).toHaveLength(XS.length);
    expect(svg).toContain('clip-path="url(#wpd-chart-clip-');
});
