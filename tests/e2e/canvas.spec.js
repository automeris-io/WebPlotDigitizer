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

// Canvases: File > New Canvas, drawing and placing images on it, the
// objects list, SVG/PNG export at the canvas's physical size, the
// resolution check of placed pictures, and canvases saved in projects next
// to images.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    makeChart,
    makePng,
    loadImage,
    dragImage,
    clickImage,
    calibrateXY,
    addPoints,
    datasetValues,
    expectPopupVisible,
    menu,
    download,
    CHART,
} = require('./helpers');

async function newCanvas(page, preset, background = 'white') {
    await closeStartPopup(page);
    await menu(page, 'File', 'New Canvas...');
    await expectPopupVisible(page, 'new-canvas-popup');
    await page.selectOption('#new-canvas-preset', preset);
    await page.selectOption('#new-canvas-background', background);
    await page.locator('#new-canvas-create').click();
    await expect(page.locator('#annotations-sidebar')).toBeVisible();
}

async function objects(page) {
    return page.evaluate(() => wpd.annotations.getObjects());
}

async function files(page) {
    return page.evaluate(() => wpd.appData.getFileManager().getFiles().map(f => f.name));
}

async function pngSize(bytes) {
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

test('New Canvas: draw, place an image, objects list, export at its physical size', async ({
    page
}) => {
    await openApp(page);
    await newCanvas(page, 'a4');
    // the canvas replaces the start image
    expect(await files(page)).toEqual(['Canvas 1.png']);
    expect(await page.evaluate(() => wpd.graphicsWidget.getImageSize())).toEqual({
        width: 794,
        height: 1123
    });
    await expect(page.locator('#canvas-div')).toHaveClass(/wpd-canvas-page/);

    await page.locator('#annotation-tool-rect').click();
    await dragImage(page, [100, 100], [400, 300]);
    await page.locator('#annotation-tool-text').click();
    await clickImage(page, 120, 500);
    await page.locator('#annotation-image-file').setInputFiles({
        name: 'plot.png',
        mimeType: 'image/png',
        buffer: await makeChart(page)
    });
    await expect.poll(async () => (await objects(page)).length).toBe(3);
    const img = (await objects(page))[2];
    expect(img.type).toBe('image');
    // an 800 x 600 chart fits in 60% of the page width, centered
    expect(img.p[1][0] - img.p[0][0]).toBeCloseTo(794 * 0.6, 6);
    expect((img.p[2][1] - img.p[0][1]) / (img.p[1][0] - img.p[0][0])).toBeCloseTo(0.75, 6);
    await expect(page.locator('#annotation-layer image')).toHaveCount(1);

    // resize the picture from a corner: it keeps its shape
    const corner = img.p[2];
    await dragImage(page, corner, [corner[0] - 100, corner[1]]);
    const resized = (await objects(page))[2];
    expect((resized.p[2][1] - resized.p[0][1]) / (resized.p[1][0] - resized.p[0][0])).toBeCloseTo(0.75, 2);
    expect(resized.p[1][0] - resized.p[0][0]).toBeLessThan(img.p[1][0] - img.p[0][0] - 50);

    // objects list: topmost first
    const rows = page.locator('#annotation-objects .annotation-object');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('plot.png');
    await expect(rows.nth(2)).toContainText('Rectangle');
    // hide the rectangle, lock the label
    await rows.nth(2).locator('.annotation-object-toggle').first().click();
    await expect(page.locator('#annotation-layer [data-index]')).toHaveCount(2);
    await rows.nth(1).locator('.annotation-object-toggle').nth(1).click();
    expect((await objects(page))[1].locked).toBe(true);
    await page.locator('#annotation-tool-select').click();
    await clickImage(page, 130, 510);
    expect(await page.evaluate(() => wpd.annotations.getSelected())).toBe(-1);
    // selecting from the list still works
    await rows.nth(1).locator('.annotation-object-label').click();
    expect(await page.evaluate(() => wpd.annotations.getSelected())).toBe(1);

    const svg = (await download(page, () => page.locator('#annotation-export-svg').click())).text();
    expect(svg).toMatch(/^<svg[^>]* width="210mm" height="297mm"/);
    expect(svg).toContain('viewBox="0 0 794 1123"');
    expect(svg).toMatch(/<rect id="wpd-background"[^>]*fill="#ffffff"/);
    expect(svg).not.toContain('id="wpd-image"');
    expect(svg).toMatch(/<image [^>]*href="data:image\/png/);
    expect(svg).not.toContain('data-type="rect"');

    await page.selectOption('#annotation-export-scale', '2');
    const png = (await download(page, () => page.locator('#annotation-export-png').click())).bytes();
    expect(await pngSize(png)).toEqual([1588, 2246]);
});

test('a canvas joins an image project, takes pasted images, and is saved with it', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await addPoints(page, [CHART.toPixel(2, 20), CHART.toPixel(6, 70)]);
    const values = await datasetValues(page);

    await newCanvas(page, 'journal-2');
    expect(await files(page)).toEqual(['chart.png', 'Canvas 1.png']);
    await expect(page.locator('#image-file-select')).toHaveValue('1');
    expect(await page.evaluate(() => wpd.canvasDocs.physicalSize())).toEqual({
        width: '180mm',
        height: '120mm'
    });

    // paste an image while drawing: it is placed on the canvas
    await page.evaluate(async (b64) => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], 'pasted.png', {
            type: 'image/png'
        }));
        window.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: dt
        }));
    }, (await makeChart(page)).toString('base64'));
    await expect.poll(async () => (await objects(page)).length).toBe(1);
    expect(await files(page)).toHaveLength(2);
    await page.locator('#annotation-tool-ellipse').click();
    await dragImage(page, [50, 50], [150, 120]);
    const drawn = await objects(page);

    // the image and its data are untouched
    await page.selectOption('#image-file-select', {
        index: 0
    });
    await expect.poll(() => page.evaluate(() => wpd.graphicsWidget.getImageSize().width)).toBe(800);
    await expect(page.locator('#canvas-div')).not.toHaveClass(/wpd-canvas-page/);
    expect(await objects(page)).toEqual([]);
    expect(await datasetValues(page, 'Default Dataset')).toEqual(values);

    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'with_canvas');
    const project = await download(page, () =>
        page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());

    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(project.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    expect(await files(page)).toEqual(['chart.png', 'Canvas 1.png']);
    expect(await datasetValues(page, 'Default Dataset')).toEqual(values);

    await page.selectOption('#image-file-select', {
        index: 1
    });
    await expect(page.locator('#annotations-sidebar')).toBeVisible();
    await expect(page.locator('#canvas-div')).toHaveClass(/wpd-canvas-page/);
    await expect.poll(() => objects(page)).toEqual(drawn);
    await expect(page.locator('#annotation-layer image')).toHaveCount(1);
    expect(await page.evaluate(() => wpd.annotations.assetURL(wpd.annotations.getObjects()[0].ref)))
        .toMatch(/^data:image\/png;base64,/);
    expect(await page.evaluate(() => wpd.canvasDocs.physicalSize())).toEqual({
        width: '180mm',
        height: '120mm'
    });
});

test('a transparent canvas exports without a background', async ({
    page
}) => {
    await openApp(page);
    await newCanvas(page, 'slide', 'transparent');
    await page.locator('#annotation-tool-ellipse').click();
    await dragImage(page, [300, 200], [600, 500]);
    const svg = (await download(page, () => page.locator('#annotation-export-svg').click())).text();
    expect(svg).toMatch(/^<svg[^>]* width="13.333in" height="7.5in"/);
    expect(svg).not.toContain('wpd-background');
    const png = (await download(page, () => page.locator('#annotation-export-png').click())).bytes();
    const corner = await page.evaluate(async (b64) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + b64;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        // a corner, and the most opaque pixel across the ellipse's left side
        const row = ctx.getImageData(280, 350, 40, 1).data;
        let alpha = 0;
        for (let i = 3; i < row.length; i += 4) {
            alpha = Math.max(alpha, row[i]);
        }
        return [Array.from(ctx.getImageData(5, 5, 1, 1).data), alpha];
    }, png.toString('base64'));
    expect(corner[0][3]).toBe(0);
    expect(corner[1]).toBe(255);
});

test('resolution check of placed pictures; poster templates', async ({
    page
}) => {
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'New Canvas...');
    await expectPopupVisible(page, 'new-canvas-popup');
    await page.selectOption('#new-canvas-preset', 'poster-a0');
    expect(await page.inputValue('#new-canvas-width')).toBe('841');
    expect(await page.inputValue('#new-canvas-height')).toBe('1189');
    await page.selectOption('#new-canvas-preset', 'journal-1');
    await page.locator('#new-canvas-create').click();
    await expect(page.locator('#annotations-sidebar')).toBeVisible();

    // a 300 x 200 px picture, placed 0.6 x 85 mm wide: about 150 dpi
    const png = await makePng(page, 300, 200, `(ctx) => { ctx.fillStyle = '#36c'; ctx.fillRect(20, 20, 260, 160); }`);
    await page.locator('#annotation-image-file').setInputFiles({
        name: 'photo.png',
        mimeType: 'image/png',
        buffer: png
    });
    await expect(page.locator('#annotation-row-dpi')).toBeVisible();
    const dpi = parseInt(await page.locator('#annotation-dpi').textContent(), 10);
    expect(Math.abs(dpi - 300 / (0.6 * 85 / 25.4))).toBeLessThanOrEqual(2);
    await expect(page.locator('#annotation-dpi')).toHaveClass(/annotation-dpi-low/);
    await expect(page.locator('#annotation-objects .annotation-dpi-warning')).toHaveCount(1);

    // smaller: over 300 dpi, no warning
    await page.evaluate(() => {
        const o = wpd.annotations.getObjects()[0];
        const b = wpd.annotationModel.bounds(o);
        wpd.annotations.update(0, wpd.annotationModel.fitTo(o, b, {
            x: b.x,
            y: b.y,
            width: b.width / 2.2,
            height: b.height / 2.2
        }));
    });
    await expect(page.locator('#annotation-objects .annotation-dpi-warning')).toHaveCount(0);
    await expect(page.locator('#annotation-dpi')).not.toHaveClass(/annotation-dpi-low/);

    // on an ordinary image there is no print size: no resolution row
    expect(await page.evaluate(() => wpd.annotations.imageDPI({
        type: 'rect'
    }))).toBe(null);
});
