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

// Image editing: crop the image, then undo and redo the crop.

const {
    test,
    expect,
    openApp,
    makePng,
    loadImage,
    dragImage,
    selectTree,
    calibrateAxesDialogButton,
} = require('./helpers');

async function pixelAt(page, x, y) {
    return page.evaluate(([x, y]) => {
        const ctx = wpd.graphicsWidget.getAllContexts().oriImageCtx;
        return [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)];
    }, [x, y]);
}

const imageSize = (page) => page.evaluate(() => wpd.graphicsWidget.getImageSize());

test('crop, undo and redo', async ({
    page
}) => {
    await openApp(page);
    // white image with a blue square at (200..260, 150..210)
    await loadImage(page, await makePng(page, 800, 600, (ctx) => {
        ctx.fillStyle = 'rgb(0,0,255)';
        ctx.fillRect(200, 150, 60, 60);
    }));
    await calibrateAxesDialogButton(page, 'cancel').click();

    await selectTree(page, 'Image');
    await expect(page.locator('#image-editing-sidebar')).toBeVisible();
    await page.locator('#image-editing-crop').click();
    await dragImage(page, [150, 100], [550, 400]);
    await page.keyboard.press('Enter');

    // about 400 x 300, and the square is now near (50, 50)
    await expect.poll(async () => (await imageSize(page)).width).toBeLessThan(800);
    const cropped = await imageSize(page);
    expect(Math.abs(cropped.width - 400)).toBeLessThanOrEqual(3);
    expect(Math.abs(cropped.height - 300)).toBeLessThanOrEqual(3);
    expect(await pixelAt(page, 80, 80)).toEqual([0, 0, 255]);

    await page.locator('#image-editing-undo').click();
    await expect.poll(() => imageSize(page)).toEqual({
        width: 800,
        height: 600
    });
    expect(await pixelAt(page, 230, 180)).toEqual([0, 0, 255]);
    expect(await pixelAt(page, 80, 80)).toEqual([255, 255, 255]);

    await page.locator('#image-editing-redo').click();
    await expect.poll(() => imageSize(page)).toEqual(cropped);
    expect(await pixelAt(page, 80, 80)).toEqual([0, 0, 255]);
});
