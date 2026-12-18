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

// The color picker's chips show the image's palette (series colors with
// their anti-aliased edges folded in); a chip or the eyedropper sets the
// color and a color distance that keeps a close neighbor out.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    clickImage,
    datasetValues,
    CHART,
} = require('./helpers');

// red y = 4x + 20 and orange y = 60 - 3x (RGB distance ~112, one color
// under the old 120 default), blue y = 80 - 2x, 3 px wide
const drawLines = (ctx) => {
    const line = (color, f) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(100, 500 - 4 * f(0));
        ctx.lineTo(700, 500 - 4 * f(10));
        ctx.stroke();
    };
    line('#d62728', x => 4 * x + 20);
    line('#ff7f0e', x => 60 - 3 * x);
    line('#1f77b4', x => 80 - 2 * x);
};

const autoData = (page) => page.evaluate(() => {
    const ad = wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset());
    return {
        color: ad.fgColor,
        distance: ad.colorDistance,
        field: document.getElementById('color-distance-value').value
    };
});

test('palette chips and the eyedropper set color and distance', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, drawLines));
    await calibrateXY(page);
    await page.locator('#color-button').click();

    const chips = page.locator('#color-picker-dominant-colors .color-option-box');
    await expect(chips.first()).toHaveClass(/color-option-background/);
    const kinds = await chips.evaluateAll(els => els.map(e => e.className.match(/color-option-(?!box)(\w+)/)[1]));
    expect(kinds.filter(k => k === 'chromatic').length, kinds.join(' ')).toBe(3);
    expect(kinds.indexOf('neutral')).toBeGreaterThan(kinds.lastIndexOf('chromatic'));

    // the red chip: its exact color and a distance below the red-orange gap
    const red = chips.filter({
        has: page.locator('xpath=self::*[contains(@style, "rgb(214, 39, 40)")]')
    });
    await expect(red).toHaveCount(1);
    expect(await red.getAttribute('title')).toMatch(/RGB 214, 39, 40 · [\d.]+% .*distance \d+/);
    await red.click();
    let ad = await autoData(page);
    expect(ad.color).toEqual([214, 39, 40]);
    expect(ad.distance).toBeGreaterThanOrEqual(30);
    expect(ad.distance).toBeLessThan(56);
    expect(ad.field).toBe(String(ad.distance));
    await expect(red).toHaveClass(/selected/);

    // the eyedropper on the blue line, 1 px off its center: snaps to the
    // palette's blue
    const [bx, by] = CHART.toPixel(5, 70);
    await clickImage(page, bx, by + 1);
    ad = await autoData(page);
    expect(ad.color).toEqual([31, 119, 180]);
    expect(ad.distance).toBeGreaterThan(56);

    // back to red: the averaging window finds red only, not orange
    await red.click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(30);
    for (const [x, y] of await datasetValues(page)) {
        expect(Math.abs(y - (4 * x + 20)), `(${x}, ${y}) is off the red line`).toBeLessThan(1.5);
    }
});
