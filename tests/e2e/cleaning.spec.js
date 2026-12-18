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

// Clean up (Image Editing): each cleaning op previews live, applies as an
// undoable edit used for extraction, is logged, and is saved with the
// project.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    makePng,
    loadImage,
    dragImage,
    selectTree,
    calibrateAxesDialogButton,
    expectPopupVisible,
    menu,
    download,
} = require('./helpers');

// A "scan": paper lit unevenly (white at the left, gray at the right), a
// black frame, a red and a blue curve, and dark specks.
async function scan(page) {
    return makePng(page, 800, 600, `(ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, 'rgb(250,250,250)');
        g.addColorStop(1, 'rgb(150,150,150)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(100, 100, 600, 400);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgb(220,30,30)';
        ctx.beginPath();
        for (let x = 100; x <= 700; x += 5) ctx.lineTo(x, 300 - 120 * Math.sin((x - 100) / 95));
        ctx.stroke();
        ctx.strokeStyle = 'rgb(30,60,220)';
        ctx.beginPath();
        for (let x = 100; x <= 700; x += 5) ctx.lineTo(x, 450 - (x - 100) * 0.5);
        ctx.stroke();
        let seed = 5;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        ctx.fillStyle = '#000';
        for (let k = 0; k < 400; k++) ctx.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h), 1, 1);
    }`);
}

// pixel of the image used for extraction
async function extractPixel(page, x, y) {
    return page.evaluate(([x, y]) => {
        const img = wpd.graphicsWidget.getImageData();
        const i = (y * img.width + x) * 4;
        return [...img.data.slice(i, i + 3)];
    }, [x, y]);
}

// pixel on screen (the displayed image, previews included)
async function shownPixel(page, x, y) {
    return page.evaluate(([x, y]) => {
        const ctx = wpd.graphicsWidget.getAllContexts().oriImageCtx;
        return [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)];
    }, [x, y]);
}

const editLog = (page) => page.locator('#image-editing-log li').allTextContents();

// dark speck pixels in a clear part of the paper
async function specks(page) {
    return page.evaluate(() => {
        const img = wpd.graphicsWidget.getImageData();
        let n = 0;
        for (let y = 520; y < 590; y++) {
            for (let x = 10; x < 790; x++) {
                if (img.data[4 * (y * img.width + x)] < 60) n++;
            }
        }
        return n;
    });
}

async function clean(page, op) {
    await page.selectOption('#image-clean-op', op);
}

async function setRange(page, id, value) {
    await page.locator(id).evaluate((el, v) => {
        el.value = v;
        el.dispatchEvent(new Event('input'));
        el.dispatchEvent(new Event('change'));
    }, String(value));
}

test('flatten, remove noise, remove a color and erase: preview, apply, undo, save', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await scan(page), 'scan.png');
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Image');
    await page.locator('#image-editing-clean').click();
    await expect(page.locator('#image-editing-panel-clean')).toBeVisible();

    // flatten: the gray right side becomes white paper; ink stays dark
    expect((await extractPixel(page, 760, 50))[0]).toBeLessThan(170);
    await clean(page, 'flatten');
    await setRange(page, '#image-clean-radius', 30);
    await expect.poll(async () => (await shownPixel(page, 760, 50))[0]).toBeGreaterThan(245);
    expect((await extractPixel(page, 760, 50))[0], 'a preview does not change extraction').toBeLessThan(170);
    await page.locator('#image-clean-apply').click();
    await expect(page.locator('#image-editing-panel-clean')).toBeHidden();
    expect((await extractPixel(page, 760, 50))[0]).toBeGreaterThan(245);
    expect((await extractPixel(page, 700, 300))[0], 'frame').toBeLessThan(60);
    expect(await editLog(page)).toEqual(['flatten light background (radius 30 px)']);

    // remove noise
    const before = await specks(page);
    expect(before).toBeGreaterThan(20);
    await page.locator('#image-editing-clean').click();
    await clean(page, 'median');
    await page.locator('#image-clean-apply').click();
    expect(await specks(page)).toBe(0);
    expect((await extractPixel(page, 700, 300))[0], 'the 2-px frame survives').toBeLessThan(60);

    // remove the blue curve: pick its swatch
    await page.locator('#image-editing-clean').click();
    await clean(page, 'removeColor');
    const swatches = page.locator('#image-clean-swatches .image-clean-swatch');
    await expect(swatches.first()).toBeVisible();
    const colors = await swatches.evaluateAll(els => els.map(e => e.title));
    const blue = colors.find(c => parseInt(c.substr(5, 2), 16) > 150 && parseInt(c.substr(1, 2), 16) < 100);
    expect(blue, colors.join()).toBeTruthy();
    await swatches.nth(colors.indexOf(blue)).click();
    await page.locator('#image-clean-apply').click();
    const onBlue = await extractPixel(page, 400, 300);
    expect(onBlue[2] - onBlue[0], 'blue curve gone').toBeLessThan(30);
    const onRed = await extractPixel(page, 101, 300);
    expect(onRed[0] - onRed[2], 'red curve kept').toBeGreaterThan(100);

    // erase the frame's top-left corner with a box
    await page.locator('#image-editing-clean').click();
    await clean(page, 'erase');
    // the tool stays on through the panel's preview and for a second box
    // (redrawing the image used to drop it)
    await page.waitForTimeout(400);
    await dragImage(page, [80, 80], [140, 140]);
    await expect.poll(async () => (await extractPixel(page, 100, 120))[0]).toBeGreaterThan(240);
    await dragImage(page, [660, 460], [740, 540]);
    await expect.poll(async () => (await extractPixel(page, 700, 480))[0]).toBeGreaterThan(240);
    const log = await editLog(page);
    expect(log).toHaveLength(5);
    expect(log[2]).toMatch(/^remove color #/);
    expect(log[3]).toMatch(/^erase \d+×\d+ px at/);

    // undo the erases; then save and load the project
    await page.locator('#image-editing-undo').click();
    expect((await extractPixel(page, 700, 480))[0]).toBeLessThan(60);
    await page.locator('#image-editing-undo').click();
    expect((await extractPixel(page, 100, 120))[0]).toBeLessThan(60);
    await closeStartPopup(page);
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'cleaned');
    const project = await download(page, () =>
        page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    const cleaned = await page.evaluate(() => Array.from(wpd.graphicsWidget.getImageData().data.slice(0, 4000 * 4)));

    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(project.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    await selectTree(page, 'Image');
    expect(await editLog(page)).toEqual(log.slice(0, 3));
    expect(await page.evaluate(() => Array.from(wpd.graphicsWidget.getImageData().data.slice(0, 4000 * 4))))
        .toEqual(cleaned);
});

test('black and white, reduce colors, sharpen; leaving the panel drops the preview', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await scan(page), 'scan.png');
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Image');
    await page.locator('#image-editing-clean').click();

    // adaptive black and white keeps the shaded right side white
    await clean(page, 'threshold');
    await page.selectOption('#image-clean-method', 'adaptive');
    await expect.poll(async () => (await shownPixel(page, 760, 50))).toEqual([255, 255, 255]);
    // closing the panel drops the preview
    await page.locator('#image-editing-clean').click();
    await expect.poll(async () => (await shownPixel(page, 760, 50))[0]).toBeLessThan(170);
    expect(await editLog(page)).toEqual([]);

    // reduce to 4 colors: the palette is shown and stored in the edit
    await page.locator('#image-editing-clean').click();
    await clean(page, 'posterize');
    await setRange(page, '#image-clean-colors', 4);
    await expect(page.locator('#image-clean-swatches .image-clean-swatch')).toHaveCount(4);
    await page.locator('#image-clean-apply').click();
    const distinct = await page.evaluate(() => {
        const d = wpd.graphicsWidget.getImageData().data,
            set = new Set();
        for (let i = 0; i < d.length; i += 4) set.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]);
        return set.size;
    });
    expect(distinct).toBe(4);
    const edits = await page.evaluate(() => wpd.imageEdits.serialize());
    expect(JSON.stringify(edits)).toContain('"palette"');

    // sharpen
    await page.locator('#image-editing-clean').click();
    await clean(page, 'sharpen');
    await page.locator('#image-clean-apply').click();
    expect(await editLog(page)).toEqual(['reduce to 4 colors', 'sharpen (amount 1, radius 1 px)']);

    // the erase tool goes away with the panel
    await page.locator('#image-editing-clean').click();
    await clean(page, 'erase');
    expect(await page.evaluate(() => wpd.graphicsWidget.getActiveTool() instanceof wpd.EraseTool)).toBe(true);
    await page.locator('#image-editing-clean').click();
    expect(await page.evaluate(() => wpd.graphicsWidget.getActiveTool() instanceof wpd.EraseTool)).toBe(false);
});
