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

// Annotations: drawing with each tool, selecting, moving, resizing and
// deleting, undo/redo, scale bars from Set Scale, SVG/PNG export, and
// annotations moving with image edits and saved with the project.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    makeChart,
    loadImage,
    dragImage,
    clickImage,
    selectTree,
    calibrateAxesDialogButton,
    expectPopupVisible,
    menu,
    download,
} = require('./helpers');

// clicks land on whole screen pixels: about one image pixel at this zoom
function near(actual, expected, tol = 2.5) {
    expect(Math.abs(actual - expected), `${actual} ~ ${expected}`).toBeLessThanOrEqual(tol);
}

async function objects(page) {
    return page.evaluate(() => wpd.annotations.getObjects());
}

async function startAnnotating(page) {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Annotations');
    await expect(page.locator('#annotations-sidebar')).toBeVisible();
}

async function tool(page, name) {
    await page.locator('#annotation-tool-' + name).click();
    await expect(page.locator('#annotation-tool-' + name)).toHaveClass(/pressed-button/);
}

// Set Scale: `pixels` px between two clicks is `length` `units`.
async function setScale(page, length, units) {
    await page.locator('#annotation-tool-scalebar').click();
    await page.locator('#annotation-set-scale').click();
    await expect(page.locator('#map-axes-sidebar')).toBeVisible();
    await clickImage(page, 100, 550);
    await clickImage(page, 300, 550);
    await page.fill('#map-axes-scale', String(length));
    await page.fill('#map-axes-units', units);
    await page.locator('#map-axes-calibrate').click();
    await selectTree(page, 'Annotations');
}

test('draw with each tool; select, move, resize, delete; undo and redo', async ({
    page
}) => {
    await startAnnotating(page);

    await tool(page, 'rect');
    await dragImage(page, [200, 150], [300, 250]);
    await tool(page, 'ellipse');
    await dragImage(page, [400, 150], [500, 210]);
    await tool(page, 'arrow');
    await dragImage(page, [600, 400], [650, 300]);
    await tool(page, 'line');
    await dragImage(page, [100, 50], [300, 50]);
    await tool(page, 'polygon');
    for (const [x, y] of [
            [150, 350],
            [250, 350],
            [200, 450]
        ]) {
        await clickImage(page, x, y);
    }
    await page.keyboard.press('Enter');
    await tool(page, 'callout');
    await clickImage(page, 450, 400);
    await clickImage(page, 500, 400);
    await tool(page, 'panel');
    await clickImage(page, 20, 20);
    await clickImage(page, 420, 20);
    await tool(page, 'text');
    // drag from the feature to the label: a leader arrow
    await dragImage(page, [300, 250], [350, 320]);
    await page.locator('#annotation-text').fill('peak');
    await page.locator('#annotation-text').dispatchEvent('change');

    let objs = await objects(page);
    expect(objs.map(o => o.type)).toEqual(['rect', 'ellipse', 'line', 'line', 'polygon', 'callout',
        'callout', 'text', 'text', 'text'
    ]);
    const [rect, ellipse, arrow, line, polygon] = objs;
    near(rect.p[0][0], 200);
    near(rect.p[2][1], 250);
    near(ellipse.c[0], 450);
    near(Math.abs(ellipse.a[0]), 50);
    expect(arrow.head).toBe('end');
    expect(line.head).toBe('none');
    expect(polygon.p.length).toBe(3);
    expect(objs.slice(5, 7).map(o => o.text)).toEqual(['1', '2']);
    expect(objs.slice(7, 9).map(o => o.text)).toEqual(['A', 'B']);
    expect(objs[9].text).toBe('peak');
    near(objs[9].target[0], 300);
    // the SVG layer shows them
    await expect(page.locator('#annotationLayer [data-index]')).toHaveCount(10);
    await expect(page.locator('#annotationLayer text').filter({
        hasText: 'peak'
    })).toHaveCount(1);

    // select the rectangle by its outline and move it
    await tool(page, 'select');
    await clickImage(page, 200, 200);
    await expect.poll(() => page.evaluate(() => wpd.annotations.getSelected())).toBe(0);
    await dragImage(page, [200, 200], [230, 220]);
    objs = await objects(page);
    near(objs[0].p[0][0], 230);
    near(objs[0].p[0][1], 170);

    // resize with the bottom-right handle
    await dragImage(page, [330, 270], [380, 300]);
    objs = await objects(page);
    near(objs[0].p[2][0], 380);
    near(objs[0].p[2][1], 300);
    near(objs[0].p[0][0], 230);

    // restyle from the sidebar
    await page.locator('#annotation-width').fill('5');
    await page.locator('#annotation-width').dispatchEvent('change');
    expect((await objects(page))[0].width).toBe(5);

    // nudge with the arrow keys (once out of the field: keys typed in a
    // field stay there), then delete
    await page.keyboard.press('ArrowRight');
    expect((await objects(page))[0].p[0][0]).toBeCloseTo(230, 0);
    await page.locator('#annotation-width').blur();
    await page.keyboard.press('ArrowRight');
    expect((await objects(page))[0].p[0][0]).toBeGreaterThan(230);
    await page.keyboard.press('Delete');
    expect((await objects(page)).length).toBe(9);

    // undo: delete, nudge, width, resize, move
    for (let i = 0; i < 5; i++) {
        await page.locator('#annotation-undo').click();
    }
    objs = await objects(page);
    expect(objs.length).toBe(10);
    near(objs[0].p[0][0], 200);
    expect(objs[0].width).toBe(2);
    // keyboard shortcuts work while the image has the focus
    await clickImage(page, 760, 580);
    await page.keyboard.press('Control+Shift+Z');
    near((await objects(page))[0].p[0][0], 230);
    await page.keyboard.press('Control+Z');
    near((await objects(page))[0].p[0][0], 200);

    // hide and show
    await page.locator('#annotation-visible').click();
    await expect(page.locator('#annotationLayer')).toBeHidden();
    await page.locator('#annotation-visible').click();
    await expect(page.locator('#annotationLayer')).toBeVisible();
});

test('scale bar from Set Scale; SVG and PNG export', async ({
    page
}) => {
    await startAnnotating(page);
    await tool(page, 'scalebar');
    await expect(page.locator('#annotation-scale-info')).toContainText('Set Scale');
    // 200 px = 50 um: 4 px/um
    await setScale(page, 50, 'um');
    await tool(page, 'scalebar');
    await expect(page.locator('#annotation-scale-info')).toContainText('4 px/um');
    await clickImage(page, 100, 560);
    const [bar] = await objects(page);
    expect(bar.type).toBe('scalebar');
    expect(bar.length).toBe(50);
    expect(bar.unit).toBe('um');
    await expect(page.locator('#annotationLayer text').filter({
        hasText: '50 um'
    })).toHaveCount(1);
    const width = await page.evaluate(() =>
        document.querySelector('#annotationLayer [data-type=scalebar] rect').getAttribute('width'));
    expect(parseFloat(width)).toBeCloseTo(200, 3);

    // a new length from the sidebar
    await tool(page, 'select');
    await clickImage(page, 150, 560);
    await page.locator('#annotation-length').fill('25');
    await page.locator('#annotation-length').dispatchEvent('change');
    await expect(page.locator('#annotationLayer text').filter({
        hasText: '25 um'
    })).toHaveCount(1);

    const svg = (await download(page, () => page.locator('#annotation-export-svg').click())).text();
    expect(svg).toContain('<svg');
    expect(svg).toContain('id="wpd-image"');
    expect(svg).toContain('25 um');
    expect(svg).toMatch(/<metadata[^>]*>[^<]*scalebar/);
    expect(svg).toContain('viewBox="0 0 800 600"');

    await page.selectOption('#annotation-export-scale', '2');
    const png = (await download(page, () => page.locator('#annotation-export-png').click())).bytes();
    expect(png.slice(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(1600);
    expect(png.readUInt32BE(20)).toBe(1200);
    // the bar is drawn into the PNG: dark red pixels along it
    const red = await page.evaluate(async (b64) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + b64;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return Array.from(ctx.getImageData(2 * 150, 2 * 560, 1, 1).data);
    }, png.toString('base64'));
    expect(red[0]).toBeGreaterThan(200);
    expect(red[1]).toBeLessThan(60);
});

test('annotations move with image edits and are saved with the project', async ({
    page
}) => {
    await startAnnotating(page);
    await tool(page, 'rect');
    await dragImage(page, [200, 150], [300, 250]);
    await tool(page, 'text');
    await clickImage(page, 400, 300);

    // crop: everything shifts by the crop offset
    await selectTree(page, 'Image');
    await page.locator('#image-editing-crop').click();
    await dragImage(page, [100, 100], [700, 500]);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await objects(page))[0].p[0][0]).toBeLessThan(150);
    let objs = await objects(page);
    near(objs[0].p[0][0], 100);
    near(objs[1].at[1], 200);

    // rotate 90 degrees: the box turns, the text stays upright
    await page.locator('#image-editing-rotate').click();
    await page.locator('#image-editing-rotate-cw').click();
    objs = await objects(page);
    const xs = objs[0].p.map(p => p[0]);
    near(Math.max(...xs) - Math.min(...xs), 100);

    // undo the rotation: back where they were after the crop
    await page.locator('#image-editing-undo').click();
    const afterCrop = await objects(page);
    near(afterCrop[0].p[0][0], 100);

    const project = await saveProject(page);
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(project.path);
    await expectPopupVisible(page, 'messagePopup');
    await page.locator('#messagePopup input[type=button]').click();
    await expect.poll(async () => (await objects(page)).length).toBe(2);
    expect(await objects(page)).toEqual(afterCrop);
    await expect(page.locator('#annotationLayer [data-index]')).toHaveCount(2);
});

async function saveProject(page) {
    await closeStartPopup(page);
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'annotated');
    return download(page, () => page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
}
