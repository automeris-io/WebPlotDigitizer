const {
    test,
    expect,
    openApp,
    loadImage,
    makeChart,
    calibrateXY,
    clickImage,
    addPoints,
    selectTree
} = require('./helpers');

// a chart with a right-hand Y axis: 0..4000 over px 500..100 at x 700
test('secondary Y axis shares X and reads the right scale', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);

    // the axes item: Add Secondary Y
    await selectTree(page, 'Axes', 'XY');
    const $btn = page.locator('#axes-secondary-y-btn');
    await expect($btn).toBeVisible();
    await $btn.click();
    await expect(page.locator('#xy2-axes-sidebar')).toBeVisible();
    await expect(page.locator('#xy2-axes-primary')).toHaveText('XY');
    await expect(page.locator('#xy2-axes-calibrate')).toBeDisabled();
    await page.keyboard.down('Alt');
    await clickImage(page, 700, 400);
    await clickImage(page, 700, 200);
    await page.keyboard.up('Alt');
    await page.fill('#xy2-axes-y1', '1000');
    await page.fill('#xy2-axes-y2', '3000');
    await expect(page.locator('#xy2-axes-calibrate')).toBeEnabled();
    await page.locator('#xy2-axes-calibrate').click();

    const info = await page.evaluate(() => {
        const axes = wpd.appData.getPlotData().getAxesColl();
        return {
            names: axes.map(a => a.name),
            secondaryOf: axes[1].getMetadata().secondaryOf,
            xy: axes[1].pixelToData(400, 300),
            primary: axes[0].pixelToData(400, 300),
            datasets: wpd.appData.getPlotData().getDatasets().length
        };
    });
    expect(info.names).toEqual(['XY', 'XY (right Y)']);
    expect(info.secondaryOf).toBe('XY');
    expect(info.xy[0]).toBeCloseTo(5, 1);
    expect(Math.abs(info.xy[1] - 2000)).toBeLessThan(25);
    expect(info.primary[1]).toBeCloseTo(50, 0);
    expect(info.datasets).toBe(1);

    // a dataset on the right scale
    await page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        const ds = new wpd.Dataset();
        ds.name = 'Right';
        plotData.addDataset(ds);
        plotData.setAxesForDataset(ds, plotData.getAxesColl()[1]);
        wpd.appData.getFileManager().addDatasetsToCurrentFile([ds]);
        wpd.tree.refresh();
    });
    await selectTree(page, 'Datasets', 'Right');
    await expect(page.locator('#dataset-item-axes-select option:checked')).toHaveText('XY (right Y)');
    await addPoints(page, [
        [250, 350]
    ]);
    const value = await page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        const ds = plotData.getDatasets()[1];
        const p = ds.getPixel(0);
        return plotData.getAxesForDataset(ds).pixelToData(p.x, p.y);
    });
    expect(value[0]).toBeCloseTo(2.5, 0);
    expect(value[1]).toBeCloseTo(1500, -2);

    // the button is for XY axes only (it stays after save/load)
    const reloaded = await page.evaluate(() => {
        const json = wpd.appData.getPlotData().serialize();
        const pd = new wpd.PlotData();
        pd.deserialize(json);
        const a = pd.getAxesColl()[1];
        return [a.name, a.getMetadata().secondaryOf, a.pixelToData(400, 300)[1]];
    });
    expect(reloaded[0]).toBe('XY (right Y)');
    expect(reloaded[1]).toBe('XY');
    expect(reloaded[2]).toBeCloseTo(info.xy[1], 6);
});
