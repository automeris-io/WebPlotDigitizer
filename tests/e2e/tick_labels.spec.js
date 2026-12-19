const {
    test,
    expect,
    openApp,
    loadImage,
    makeChart,
    clickImage,
    dragImage,
    expectPopupVisible,
    calibrateAxesDialogButton
} = require('./helpers');

// x: 0..10 over px 100..700 (labels every 2, at 120 px); y: 0..100 over px
// 500..100 (labels every 20, at 80 px)
async function labeledChart(page) {
    return makeChart(page, `(ctx) => {
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        for (let v = 0; v <= 10; v += 2) {
            const x = 100 + 60 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 501);
            ctx.lineTo(x, 509);
            ctx.stroke();
            ctx.fillText(String(v), x, 526);
        }
        ctx.textAlign = 'right';
        for (let v = 0; v <= 100; v += 20) {
            const y = 500 - 4 * v + 0.5;
            ctx.beginPath();
            ctx.moveTo(99, y);
            ctx.lineTo(91, y);
            ctx.stroke();
            ctx.fillText(String(v), 86, y + 5);
        }
    }`);
}

async function startXY(page) {
    await page.locator('button[data-tooltip="Add Axes Calibration"]').click();
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-xy').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await expect(page.locator('#xy-axes-sidebar')).toBeVisible();
}

const fields = (page) => page.evaluate(() => ['x1', 'x2', 'y1', 'y2'].map((f) => {
    const el = document.getElementById('xy-axes-' + f);
    return {
        value: el.value,
        read: el.classList.contains('label-read'),
        icon: !document.getElementById('xy-axes-' + f + '-read').hidden
    };
}));

test('XY calibration values read from the tick labels', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await labeledChart(page));
    await page.locator('#calibrate-axes-option-xy').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await expect(page.locator('#xy-axes-sidebar')).toBeVisible();
    await expect(page.locator('#xy-axes-read-labels')).toBeChecked();

    // a value typed before its point is placed stays
    await page.fill('#xy-axes-y2', '75');
    await clickImage(page, 220.5, 500); // x = 2
    await clickImage(page, 580.5, 500); // x = 8
    await clickImage(page, 100, 420.5); // y = 20
    await clickImage(page, 100, 180.5); // y = 80
    let f = await fields(page);
    expect(f.map((q) => q.value)).toEqual(['2', '8', '20', '75']);
    expect(f.map((q) => q.read)).toEqual([true, true, true, false]);
    expect(f.map((q) => q.icon)).toEqual([true, true, true, false]);

    // moving X2 to another tick reads that label; editing a value unmarks it
    await dragImage(page, [580.5, 500], [460.5, 500]);
    await page.fill('#xy-axes-y1', '20');
    f = await fields(page);
    expect(f[1]).toEqual({
        value: '6',
        read: true,
        icon: true
    });
    expect(f[2].read).toBe(false);
    await page.fill('#xy-axes-y2', '80');
    await page.locator('#xy-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    const v = await page.evaluate(() => wpd.appData.getPlotData().getAxesColl()[0].pixelToData(400.5, 300.5));
    expect(v[0]).toBeCloseTo(5, 1);
    expect(v[1]).toBeCloseTo(50, 0);

    // off: a new calibration fills nothing (kept for the next session)
    await startXY(page);
    await page.locator('#xy-axes-read-labels').uncheck();
    await page.fill('#xy-axes-x1', '0');
    for (const [x, y] of [
            [340.5, 500],
            [700.5, 500],
            [100, 340.5],
            [100, 100.5]
        ]) {
        await clickImage(page, x, y);
    }
    f = await fields(page);
    expect(f.map((q) => q.read)).toEqual([false, false, false, false]);
    expect(await page.evaluate(() => window.localStorage.getItem('wpd.readTickLabels'))).toBe('off');
    await page.evaluate(() => window.localStorage.removeItem('wpd.readTickLabels'));
});
