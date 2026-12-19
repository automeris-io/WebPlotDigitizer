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

// Calibrating the axes types no other test calibrates through the UI
// (polar, ternary, image, circular chart recorder), reading points against
// them, and resizing the image under calibrated axes.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    calibrateAxesDialogButton,
    isPopupVisible,
    expectPopupVisible,
    clickImage,
    selectTree,
    CHART,
    makePolar,
    POLAR,
} = require('./helpers');

async function startCalibration(page, type) {
    if (!(await isPopupVisible(page, 'calibrate-axes-options'))) {
        await page.locator('button[data-tooltip="Add Axes Calibration"]').click();
        await expectPopupVisible(page, 'calibrate-axes-options');
    }
    await page.locator('#calibrate-axes-option-' + type).click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
}

// exact clicks (snapping would move them onto the chart's lines)
async function open(page) {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await page.evaluate(() => wpd.clickSnap.setOn(false));
}

async function clickAll(page, pixels) {
    for (const [x, y] of pixels) {
        await clickImage(page, x, y);
    }
}

// data values of image pixels, through the last axes
const dataAt = (page, pixels) => page.evaluate((pixels) => {
    const axes = wpd.appData.getPlotData().getAxesColl().slice(-1)[0];
    return pixels.map(([x, y]) => axes.pixelToData(x, y));
}, pixels);

// tol: one for all, or one per column (clicks land to a screen pixel)
const near = (actual, expected, tol) => actual.every((row, i) =>
    row.every((v, j) => Math.abs(v - expected[i][j]) <= (Array.isArray(tol) ? tol[j] : tol)));

test('polar axes: Detect Origin puts the origin at the grid center; none on a plain chart', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makePolar(page));
    await page.evaluate(() => wpd.clickSnap.setOn(false));
    await startCalibration(page, 'polar');
    await expect(page.locator('#polar-axes-detect')).toBeVisible();
    await page.locator('#polar-axes-detect').click();
    await expect(page.locator('#polar-axes-calibrate')).toBeDisabled();
    // then P1 (r 0.4 at 0°) and P2 (r 1 at 90°) are clicked
    await clickAll(page, [
        [POLAR.cx + 100, POLAR.cy],
        [POLAR.cx, POLAR.cy - 250]
    ]);
    await expect(page.locator('#polar-axes-calibrate')).toBeEnabled();
    // Detect again keeps them
    await page.locator('#polar-axes-detect').click();
    await page.fill('#polar-axes-r1', '0.4');
    await page.fill('#polar-axes-theta1', '0');
    await page.fill('#polar-axes-r2', '1');
    await page.fill('#polar-axes-theta2', '90');
    await page.locator('#polar-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    const o = await page.evaluate(() => {
        const p = wpd.appData.getPlotData().getAxesColl().slice(-1)[0].calibration.getPoint(0);
        return [p.px, p.py];
    });
    expect(Math.abs(o[0] - POLAR.cx), String(o)).toBeLessThan(0.1);
    expect(Math.abs(o[1] - POLAR.cy), String(o)).toBeLessThan(0.1);
    const d = await dataAt(page, [
        [POLAR.cx - 150 * Math.SQRT1_2, POLAR.cy - 150 * Math.SQRT1_2]
    ]);
    expect(near(d, [
        [0.6, 135]
    ], [0.01, 0.5]), JSON.stringify(d)).toBe(true);

    // a chart with no polar grid
    await loadImage(page, await makeChart(page));
    await startCalibration(page, 'polar');
    await page.locator('#polar-axes-detect').click();
    await expectPopupVisible(page, 'message-popup');
    await expect(page.locator('#message-popup')).toContainText('No circles of a polar grid were found');
});

test('polar axes: origin and two points, degrees and radians', async ({
    page
}) => {
    await open(page);
    await startCalibration(page, 'polar');
    await expect(page.locator('#polar-axes-sidebar')).toBeVisible();
    // origin (400, 300); r = 1 at 0°, r = 2 at 90° (up)
    await clickAll(page, [
        [400, 300],
        [500, 300],
        [400, 100]
    ]);
    await expect(page.locator('#polar-axes-calibrate')).toBeEnabled();
    await page.fill('#polar-axes-r1', '1');
    await page.fill('#polar-axes-theta1', '0');
    await page.fill('#polar-axes-r2', '2');
    await page.fill('#polar-axes-theta2', '90');
    await page.locator('#polar-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    let d = await dataAt(page, [
        [300, 300],
        [400, 450]
    ]);
    expect(near(d, [
        [1, 180],
        [1.5, 270]
    ], [0.02, 0.5]), JSON.stringify(d)).toBe(true);

    // edited: radians, clockwise
    await selectTree(page, 'Polar');
    await expect(page.locator('#polar-axes-sidebar')).toBeVisible();
    await expect(page.locator('#polar-axes-r2')).toHaveValue('2');
    await page.fill('#polar-axes-theta2', String(-Math.PI / 2));
    await page.selectOption('#polar-axes-angular-units', 'radians');
    await page.selectOption('#polar-axes-angular-orientation', 'clockwise');
    await page.locator('#polar-axes-calibrate').click();
    d = await dataAt(page, [
        [300, 300]
    ]);
    expect(near(d, [
        [1, Math.PI]
    ], 0.02), JSON.stringify(d)).toBe(true);
});

test('ternary axes: corners, 0 to 1 and 0 to 100', async ({
    page
}) => {
    await open(page);
    await startCalibration(page, 'ternary');
    await expect(page.locator('#ternary-axes-sidebar')).toBeVisible();
    // an equilateral triangle, 400 px sides
    const h = 200 * Math.sqrt(3);
    await clickAll(page, [
        [200, 500],
        [600, 500],
        [400, 500 - h]
    ]);
    await page.locator('#ternary-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    const center = [400, 500 - h / 3];
    let d = await dataAt(page, [center]);
    expect(near(d, [
        [1 / 3, 1 / 3, 1 / 3]
    ], 0.01), JSON.stringify(d)).toBe(true);

    await selectTree(page, 'Ternary');
    await page.selectOption('#ternary-axes-scale', 'scale100');
    await page.locator('#ternary-axes-calibrate').click();
    d = await dataAt(page, [center]);
    expect(near(d, [
        [100 / 3, 100 / 3, 100 / 3]
    ], 0.5), JSON.stringify(d)).toBe(true);
});

test('image axes: pixel coordinates, no calibration points', async ({
    page
}) => {
    await open(page);
    await startCalibration(page, 'image');
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    await page.locator('#manual-select-button').click();
    await clickImage(page, 250, 150);
    const pts = await page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const axes = wpd.appData.getPlotData().getAxesForDataset(ds);
        const p = ds.getPixel(0);
        return [axes.name, axes.pixelToData(p.x, p.y)];
    });
    expect(pts[0]).toBe('Image');
    expect(near([pts[1]], [
        [250, 150]
    ], 1)).toBe(true);
});

test('circular chart recorder: five points, times and values', async ({
    page
}) => {
    await open(page);
    await startCalibration(page, 'circular-chart-recorder');
    await expect(page.locator('#ccr-axes-sidebar')).toBeVisible();
    // the chart turns about (400, 300); the pen swings on a 200 px arc about
    // (600, 300). Three points along the pen's arc at 50, 100 and 150 px
    // from the center (values 0, -, 100), two more 150 px out.
    const penAt = (r) => {
        const a = r * r / 400;
        return [400 + a, 300 - Math.sqrt(r * r - a * a)];
    };
    await clickAll(page, [penAt(50), penAt(100), penAt(150),
        [400, 450],
        [250, 300]
    ]);
    await page.fill('#ccr-tstart', '2024/01/01 00:00');
    await page.fill('#ccr-t0', '2024/01/01 00:00');
    await page.selectOption('#ccr-rotation-time', 'day');
    await page.fill('#ccr-r0', '0');
    await page.fill('#ccr-r2', '100');
    await page.locator('#ccr-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    const read = (pixels) => page.evaluate((pixels) => {
        const axes = wpd.appData.getPlotData().getAxesColl()[0];
        return pixels.map(([x, y]) => [axes.pixelToData(x, y), axes.pixelToLiveString(x, y)]);
    }, pixels);
    // a quarter turn of the point on the pen's arc 100 px out, either way
    const p = penAt(100);
    const turn = (deg) => {
        const t = deg * Math.PI / 180;
        const dx = p[0] - 400,
            dy = p[1] - 300;
        return [400 + dx * Math.cos(t) - dy * Math.sin(t), 300 + dx * Math.sin(t) + dy * Math.cos(t)];
    };
    // (dates are read as UTC)
    const t0 = Date.UTC(2024, 0, 1);
    // hours after T0 (wrapped to -12..12 around the expected value) and values
    const check = async (expected) => {
        const d = await read([p, turn(90), turn(-90), penAt(150)]);
        const got = d.map(([
            [t, v]
        ], i) => {
            let h = (t - t0) / 3600000 - expected[i][0];
            h = ((h % 24) + 36) % 24 - 12;
            return [h + expected[i][0], v];
        });
        expect(near(got, expected, [0.1, 1]), JSON.stringify(d)).toBe(true);
        return d;
    };
    const d = await check([
        [0, 50],
        [6, 50],
        [18, 50],
        [0, 100]
    ]);
    expect(d[1][1]).toMatch(/^2024\/01\/01 06:0\d, (4\.9|5\.0)\d+e\+1$/);

    // turning the other way swaps the quarter turns
    await selectTree(page, await page.evaluate(() => wpd.appData.getPlotData().getAxesColl()[0].name));
    await expect(page.locator('#ccr-axes-sidebar')).toBeVisible();
    await expect(page.locator('#ccr-r2')).toHaveValue('100');
    await page.selectOption('#ccr-direction', 'clockwise');
    await page.locator('#ccr-axes-calibrate').click();
    await check([
        [0, 50],
        [18, 50],
        [6, 50],
        [0, 100]
    ]);
});

test('resize: the image scaled, calibration and points kept, undo', async ({
    page
}) => {
    await open(page);
    await calibrateXY(page);
    await page.locator('#manual-select-button').click();
    await clickImage(page, ...CHART.toPixel(5, 50));
    const state = () => page.evaluate(() => {
        const ds = wpd.appData.getPlotData().getDatasets()[0];
        const axes = wpd.appData.getPlotData().getAxesForDataset(ds);
        const p = ds.getPixel(0);
        return {
            size: wpd.graphicsWidget.getImageSize(),
            pixel: [p.x, p.y],
            data: axes.pixelToData(p.x, p.y)
        };
    });
    const before = await state();

    await selectTree(page, 'Image');
    await page.locator('#image-editing-resize').click();
    await expect(page.locator('#image-editing-panel-resize')).toBeVisible();
    await expect(page.locator('#image-editing-resize-info')).toHaveText('800×600 → 1600×1200 px');
    await page.fill('#image-editing-scale', '1.5');
    await expect(page.locator('#image-editing-resize-info')).toHaveText('800×600 → 1200×900 px');
    await page.selectOption('#image-editing-resample-method', 'lanczos');
    await page.locator('#image-editing-resize-apply').click();
    await expect.poll(async () => (await state()).size).toEqual({
        width: 1200,
        height: 900
    });
    const after = await state();
    expect(Math.abs(after.pixel[0] - before.pixel[0] * 1.5)).toBeLessThan(1);
    expect(Math.abs(after.pixel[1] - before.pixel[1] * 1.5)).toBeLessThan(1);
    expect(near([after.data], [before.data], 0.01)).toBe(true);
    expect(await page.evaluate(() => wpd.imageEdits.getEdits().ops.map((o) => [o.type, o.scale, o.method])))
        .toEqual([
            ['resample', 1.5, 'lanczos']
        ]);

    await page.locator('#image-editing-undo').click();
    await expect.poll(async () => (await state()).size).toEqual({
        width: 800,
        height: 600
    });
    expect(near([(await state()).pixel], [before.pixel], 0.01)).toBe(true);
});
