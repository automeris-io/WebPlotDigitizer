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

// Image editing: crop, rotate, flip, straighten, perspective, tones and grid
// removal; everything on the image moves with it, undo/redo, and the edits
// are saved with the project.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    makePng,
    makeChart,
    loadImage,
    dragImage,
    clickImage,
    selectTree,
    calibrateAxesDialogButton,
    calibrateXY,
    addPoints,
    datasetValues,
    expectClose,
    expectPopupVisible,
    menu,
    download,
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

// pixel of the image used for extraction (not the display-only adjustment)
async function extractPixelAt(page, x, y) {
    return page.evaluate(([x, y]) => {
        const img = wpd.graphicsWidget.getImageData();
        const i = (y * img.width + x) * 4;
        return [...img.data.slice(i, i + 3)];
    }, [x, y]);
}

const editLog = (page) => page.locator('#image-editing-log li').allTextContents();

const pixels = (page) => page.evaluate(() => {
    const ds = wpd.tree.getActiveDataset() || wpd.appData.getPlotData().getDatasets()[0];
    return [...Array(ds.getCount()).keys()].map((i) => [ds.getPixel(i).x, ds.getPixel(i).y]);
});

// calibrated chart with three data points
async function digitizedChart(page) {
    await openApp(page);
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.fillStyle = 'rgb(0,0,255)';
        ctx.fillRect(240, 290, 20, 20);
    }));
    await calibrateXY(page);
    await addPoints(page, [
        [250, 300],
        [400, 200],
        [600, 450]
    ]);
    return datasetValues(page);
}

async function saveProject(page) {
    await closeStartPopup(page);
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'edited');
    return download(page, () => page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
}

async function loadProject(page, file) {
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
}

test('crop, rotate and flip keep calibration and data; undo puts them back', async ({
    page
}) => {
    const values = await digitizedChart(page);
    const original = await pixels(page);

    await selectTree(page, 'Image');
    await page.locator('#image-editing-crop').click();
    await dragImage(page, [60, 60], [760, 560]);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await imageSize(page)).width).toBeLessThan(800);
    const cropped = await imageSize(page);
    expect(Math.abs(cropped.width - 700)).toBeLessThanOrEqual(2);
    expect(Math.abs(cropped.height - 500)).toBeLessThanOrEqual(2);
    expectClose(await datasetValues(page), values, 1e-6);
    // the point on the blue square is still on it
    const [p0] = await pixels(page);
    expect(await extractPixelAt(page, Math.floor(p0[0]), Math.floor(p0[1]))).toEqual([0, 0, 255]);

    await page.locator('#image-editing-rotate').click();
    await page.locator('#image-editing-rotate-cw').click();
    await expect.poll(() => imageSize(page)).toEqual({
        width: cropped.height,
        height: cropped.width
    });
    await page.locator('#image-editing-flip-h').click();
    expectClose(await datasetValues(page), values, 1e-6);
    const [q0] = await pixels(page);
    expect(await extractPixelAt(page, Math.floor(q0[0]), Math.floor(q0[1]))).toEqual([0, 0, 255]);
    expect(await editLog(page)).toEqual([
        expect.stringMatching(new RegExp(`^crop to ${cropped.width}×${cropped.height} px at \\(\\d+, \\d+\\)$`)),
        'rotate 90° clockwise',
        'flip horizontally'
    ]);

    for (let i = 0; i < 3; i++) {
        await page.locator('#image-editing-undo').click();
    }
    await expect.poll(() => imageSize(page)).toEqual({
        width: 800,
        height: 600
    });
    expectClose(await pixels(page), original, 1e-6);
    expect(await editLog(page)).toEqual([]);
    await expect(page.locator('#image-editing-undo')).toBeDisabled();

    // redo all, then remove all edits in one step
    for (let i = 0; i < 3; i++) {
        await page.locator('#image-editing-redo').click();
    }
    await expect.poll(() => imageSize(page)).toEqual({
        width: cropped.height,
        height: cropped.width
    });
    await page.locator('#image-editing-revert').click();
    await expect.poll(() => imageSize(page)).toEqual({
        width: 800,
        height: 600
    });
    expectClose(await pixels(page), original, 1e-6);
    expectClose(await datasetValues(page), values, 1e-6);
});

test('edits are saved with the project and applied again on load', async ({
    page
}) => {
    const values = await digitizedChart(page);
    await selectTree(page, 'Image');
    await page.locator('#image-editing-rotate').click();
    await page.fill('#image-editing-angle', '5');
    await page.locator('#image-editing-rotate-apply').click();
    await page.locator('#image-editing-crop').click();
    await dragImage(page, [80, 80], [700, 560]);
    await page.keyboard.press('Enter');
    await page.locator('#image-editing-adjust').click();
    await page.locator('#image-adjust-invert').check();
    await page.locator('#image-adjust-apply').click();
    const size = await imageSize(page);
    const edited = await pixels(page);
    expectClose(await datasetValues(page), values, 1e-6);
    expect(await editLog(page)).toHaveLength(3);

    const file = await saveProject(page);
    await loadProject(page, file.path);

    expect(await imageSize(page)).toEqual(size);
    expectClose(await pixels(page), edited, 1e-9);
    expectClose(await datasetValues(page, 'Default Dataset'), values, 1e-6);
    await selectTree(page, 'Image');
    expect(await editLog(page)).toEqual([
        'rotate 5° clockwise',
        expect.stringMatching(/^crop to /),
        'adjust: invert (display only)'
    ]);
    // the display is inverted, extraction still sees the original colors
    const [p0] = edited;
    expect(await extractPixelAt(page, Math.floor(p0[0]), Math.floor(p0[1]))).toEqual([0, 0, 255]);
    expect(await pixelAt(page, Math.floor(p0[0]), Math.floor(p0[1]))).toEqual([255, 255, 0]);
});

test('straighten measures and removes the tilt of a scan', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makePng(page, 800, 600, (ctx, w, h) => {
        ctx.translate(w / 2, h / 2);
        ctx.rotate(-4 * Math.PI / 180);
        ctx.translate(-w / 2, -h / 2);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(150, 150, 500, 300);
        ctx.fillStyle = '#000';
        ctx.font = '16px sans-serif';
        for (let i = 0; i <= 10; i += 2) {
            ctx.fillText(String(i), 145 + i * 50, 475);
        }
    }));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Image');
    await page.locator('#image-editing-rotate').click();
    await page.locator('#image-editing-detect-tilt').click();
    const angle = parseFloat(await page.locator('#image-editing-angle').inputValue());
    expect(Math.abs(angle - 4)).toBeLessThan(0.1);
    await expect(page.locator('#image-editing-tilt-info')).toContainText('4');
    await page.locator('#image-editing-rotate-apply').click();
    await expect(page.locator('#image-editing-log li')).toHaveCount(1);

    // the top edge of the frame is now level: same row at both ends
    const rows = await page.evaluate(() => {
        const img = wpd.graphicsWidget.getImageData();
        const topEdge = (x) => {
            for (let y = 0; y < img.height; y++) {
                if (img.data[(y * img.width + x) * 4] < 100) {
                    return y;
                }
            }
            return -1;
        };
        return [topEdge(Math.round(img.width * 0.3)), topEdge(Math.round(img.width * 0.7))];
    });
    expect(Math.abs(rows[0] - rows[1])).toBeLessThanOrEqual(1);
});

test('fix perspective turns a keystoned plot into a rectangle', async ({
    page
}) => {
    const quad = [
        [180, 100],
        [640, 140],
        [660, 500],
        [150, 470]
    ];
    await openApp(page);
    await loadImage(page, await makePng(page, 800, 600, `(ctx) => {
        const q = ${JSON.stringify(quad)};
        ctx.fillStyle = 'rgb(0,0,255)';
        ctx.beginPath();
        q.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
        ctx.closePath();
        ctx.fill();
    }`));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Image');
    await page.locator('#image-editing-perspective').click();
    // the corner handles start 15% in from the image corners
    const handles = [
        [120, 90],
        [680, 90],
        [680, 510],
        [120, 510]
    ];
    for (let i = 0; i < 4; i++) {
        await dragImage(page, handles[i], quad[i]);
    }
    await page.keyboard.press('Enter');
    await expect(page.locator('#image-editing-log li')).toHaveCount(1);
    const size = await imageSize(page);
    expect(Math.abs(size.width - 485)).toBeLessThanOrEqual(3);
    expect(Math.abs(size.height - 365)).toBeLessThanOrEqual(3);
    // the quad now fills the image
    for (const [fx, fy] of [
            [0.5, 0.5],
            [0.02, 0.02],
            [0.98, 0.02],
            [0.98, 0.98],
            [0.02, 0.98]
        ]) {
        const px = await extractPixelAt(page, Math.floor(size.width * fx), Math.floor(size.height * fy));
        expect(px[2], `pixel at ${fx}, ${fy}`).toBeGreaterThan(200);
        expect(px[0], `pixel at ${fx}, ${fy}`).toBeLessThan(60);
    }
});

test('tone adjustments change only the display unless used for extraction', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Image');

    await page.locator('#image-editing-adjust').click();
    await expect(page.locator('#image-adjust-histogram')).toBeVisible();
    await page.locator('#image-adjust-invert').check();
    // live preview before applying
    await expect.poll(() => pixelAt(page, 5, 5)).toEqual([0, 0, 0]);
    await page.locator('#image-adjust-apply').click();
    expect(await pixelAt(page, 5, 5)).toEqual([0, 0, 0]);
    expect(await extractPixelAt(page, 5, 5)).toEqual([255, 255, 255]);

    await page.locator('#image-editing-adjust').click();
    await page.locator('#image-adjust-extract').check();
    await page.locator('#image-adjust-apply').click();
    await expect.poll(() => extractPixelAt(page, 5, 5)).toEqual([0, 0, 0]);
    expect(await editLog(page)).toEqual(['adjust: invert (used for extraction)']);

    await page.locator('#image-editing-undo').click();
    await expect.poll(() => extractPixelAt(page, 5, 5)).toEqual([255, 255, 255]);
    expect(await pixelAt(page, 5, 5)).toEqual([0, 0, 0]);

    // closing the panel without applying discards the preview
    await page.locator('#image-editing-adjust').click();
    await page.locator('#image-adjust-reset').click();
    await expect.poll(() => pixelAt(page, 5, 5)).toEqual([255, 255, 255]);
    await page.locator('#image-editing-adjust').click();
    await expect.poll(() => pixelAt(page, 5, 5)).toEqual([0, 0, 0]);

    // a preview never reaches extraction, and leaving the sidebar drops it
    await page.locator('#image-editing-adjust').click();
    await page.locator('#image-adjust-reset').click();
    await page.locator('#image-adjust-extract').check();
    await expect.poll(() => pixelAt(page, 5, 5)).toEqual([255, 255, 255]);
    expect(await extractPixelAt(page, 5, 5)).toEqual([255, 255, 255]);
    await selectTree(page, 'Axes');
    await expect.poll(() => pixelAt(page, 5, 5)).toEqual([0, 0, 0]);
    expect(await editLog(page)).toEqual(['adjust: invert (display only)']);
});

test('grid removal is kept through later edits and with the project', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.strokeStyle = 'rgb(160,160,160)';
        ctx.lineWidth = 1;
        for (let y = 150.5; y < 500; y += 50) {
            ctx.beginPath();
            ctx.moveTo(101, y);
            ctx.lineTo(699, y);
            ctx.stroke();
        }
        for (let x = 160.5; x < 700; x += 60) {
            ctx.beginPath();
            ctx.moveTo(x, 101);
            ctx.lineTo(x, 499);
            ctx.stroke();
        }
        // a red curve across them
        ctx.strokeStyle = 'rgb(220,0,0)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(110, 480);
        ctx.lineTo(690, 120);
        ctx.stroke();
    }));
    await calibrateXY(page);
    await selectTree(page, 'Axes');
    await page.locator('input[value="Remove Grid"]').click();
    await expect(page.locator('#grid-detection-sidebar')).toBeVisible();
    // found by itself when the sidebar opens: no box, no color
    await expect(page.locator('#grid-apply')).toBeEnabled();
    await page.locator('#grid-apply').click();
    await expect.poll(() => extractPixelAt(page, 300, 250)).toEqual([255, 255, 255]);
    // the curve where it crosses the line y = 250 (x = 110 + 230 * 580 / 360)
    const crossing = Math.round(110 + (480 - 250.5) * 580 / 360);
    const red = await extractPixelAt(page, crossing, 250);
    expect(red[0] > 180 && red[1] < 80 && red[2] < 80, String(red)).toBe(true);
    const grid = await page.evaluate(() => wpd.imageEdits.getEdits().grid);
    expect(grid.mode).toBe('repair');
    expect(grid.colors.length).toBe(1);

    // saved and read back: the same pixels
    const before = await page.evaluate(() => Array.from(wpd.graphicsWidget.getImageData().data.slice(0, 800 * 600 * 4)).join());
    await page.evaluate(() => {
        const saved = JSON.parse(JSON.stringify(wpd.imageEdits.serialize()));
        wpd.imageEdits.load(saved);
        wpd.imageEdits.show(true);
    });
    expect(await page.evaluate(() => Array.from(wpd.graphicsWidget.getImageData().data.slice(0, 800 * 600 * 4)).join())).toBe(before);

    await selectTree(page, 'Image');
    expect(await editLog(page)).toEqual(['remove grid lines']);
    await page.locator('#image-editing-flip-v').click();
    // the gridline at y = 250 is now at y = 600 - 251 = 349 and still removed
    expect(await extractPixelAt(page, 300, 349)).toEqual([255, 255, 255]);
    expect(await editLog(page)).toEqual(['flip vertically', 'remove grid lines']);
    await page.locator('#image-editing-undo').click();
    await expect.poll(() => extractPixelAt(page, 300, 250)).toEqual([255, 255, 255]);
});

test('File > Export Image saves the edited image as PNG', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Image');
    await page.locator('#image-editing-rotate').click();
    await page.locator('#image-editing-rotate-cw').click();
    const png = await download(page, () => menu(page, 'File', 'Export Image (PNG)'));
    expect(png.name).toBe('wpd_image.png');
    const bytes = png.bytes();
    expect([...bytes.subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
    // IHDR width and height
    expect(bytes.readUInt32BE(16)).toBe(600);
    expect(bytes.readUInt32BE(20)).toBe(800);
});
