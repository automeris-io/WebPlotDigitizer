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

// Smart objects: data labels bound to points, significance brackets,
// insets (zoom callouts), color bars; resolution check of placed pictures
// on canvases; all kept through image edits and project save/load.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    loadImage,
    makeChart,
    makePng,
    calibrateXY,
    addPoints,
    selectTree,
    dragImage,
    clickImage,
    expectPopupVisible,
    menu,
    download,
    CHART,
} = require('./helpers');

const objects = (page) => page.evaluate(() => wpd.annotations.getObjects());

function near(actual, expected, tol = 2) {
    expect(Math.abs(actual - expected), `${actual} ~ ${expected}`).toBeLessThanOrEqual(tol);
}

// bar chart with 3 bars at x = 2, 5, 8; points on the bar tops
async function barChart(page) {
    await openApp(page);
    const png = await makeChart(page, `(ctx) => {
        const bars = [[2, 40, '#4477aa'], [5, 75, '#ee6677'], [8, 55, '#228833']];
        for (const [x, y, c] of bars) { ctx.fillStyle = c; ctx.fillRect(100 + x * 60 - 40, 500 - y * 4, 80, y * 4); }
        for (let k = 0; k < 40; k++) { ctx.fillStyle = k % 2 ? '#000' : '#f0f'; ctx.fillRect(560 + (k % 8) * 12, 130 + Math.floor(k / 8) * 10, 6, 6); }
    }`);
    await loadImage(page, png, 'bars.png');
    await calibrateXY(page);
    await addPoints(page, [CHART.toPixel(2, 40), CHART.toPixel(5, 75), CHART.toPixel(8, 55)]);
    await selectTree(page, 'Annotations');
}

test('data labels follow their points; brackets', async ({
    page
}) => {
    await barChart(page);
    await page.locator('#annotation-tool-datalabel').click();
    await expect(page.locator('#annotation-row-show')).toBeVisible();
    await page.locator('#annotation-digits').fill('2');
    await page.locator('#annotation-digits').dispatchEvent('change');
    for (const [x, y] of [
            [2, 40],
            [5, 75]
        ]) {
        const p = CHART.toPixel(x, y);
        await clickImage(page, p[0] + 3, p[1] + 2);
    }
    let objs = await objects(page);
    expect(objs.map(o => o.text)).toEqual(['(2, 40)', '(5, 75)']);
    expect(objs[0].data).toEqual({
        ds: 'Default Dataset',
        i: 0,
        show: 'xy',
        digits: 2
    });
    near(objs[0].target[0], CHART.toPixel(2, 40)[0], 1.5);
    await expect(page.locator('#annotation-objects .bi-tag')).toHaveCount(2);

    // away from any point: a message
    await clickImage(page, 300, 450);
    await expectPopupVisible(page, 'messagePopup');
    await page.locator('#messagePopup input[type=button]').click();

    // the point moves in the dataset view (as the arrow keys would move
    // it): the label follows
    await selectTree(page, 'Default Dataset');
    await page.evaluate(([x, y]) => {
        const ds = wpd.appData.getPlotData().getDatasets()[0];
        ds.setPixelAt(1, x, y);
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.forceHandlerRepaint();
    }, CHART.toPixel(5, 80));
    await expect.poll(async () => (await objects(page))[1].text).toBe('(5, 80)');
    await selectTree(page, 'Annotations');

    // only Y, more digits
    await page.locator('#annotation-tool-select').click();
    const lab = (await objects(page))[0];
    await clickImage(page, lab.at[0] + 5, lab.at[1] + 5);
    await expect(page.locator('#annotation-row-text')).toBeHidden();
    await page.locator('#annotation-show').selectOption('y');
    await page.locator('#annotation-digits').fill('4');
    await page.locator('#annotation-digits').dispatchEvent('change');
    await expect.poll(async () => (await objects(page))[0].text).toMatch(/^\d+(\.\d+)?$/);
    near(parseFloat((await objects(page))[0].text), 40, 0.5);

    // brackets: horizontal (mark above), preset mark
    await page.locator('#annotation-tool-bracket').click();
    await dragImage(page, [220, 120], [400, 124]);
    objs = await objects(page);
    const br = objs[2];
    expect(br.type).toBe('bracket');
    expect(br.text).toBe('*');
    expect(br.p[0][1]).toBe(br.p[1][1]);
    await page.locator('#annotation-mark').selectOption('***');
    expect((await objects(page))[2].text).toBe('***');
    await expect(page.locator('#annotationLayer [data-type="bracket"] text')).toHaveText('***');

    // drag the right end: it stays level; the tick handle sets the drop
    await page.locator('#annotation-tool-select').click();
    await clickImage(page, 300, br.p[0][1]);
    await dragImage(page, [br.p[1][0], br.p[1][1]], [580, br.p[1][1] + 30]);
    let b2 = (await objects(page))[2];
    near(b2.p[1][0], 580);
    expect(b2.p[1][1]).toBe(br.p[0][1]);
    await dragImage(page, [br.p[0][0], br.p[0][1] + br.drop], [br.p[0][0], br.p[0][1] + 40]);
    b2 = (await objects(page))[2];
    near(b2.drop, 40);

    // vertical bracket: label on the right
    await page.locator('#annotation-tool-bracket').click();
    await dragImage(page, [720, 200], [722, 400]);
    const vb = (await objects(page))[3];
    expect(vb.p[0][0]).toBe(vb.p[1][0]);
    const geo = await page.evaluate((o) => wpd.annotationModel.bracketGeometry(o), vb);
    expect(geo.center[0]).toBeGreaterThan(vb.p[0][0]);
});

test('inset and color bar; SVG export; image edits; save and load', async ({
    page
}) => {
    await barChart(page);
    await page.locator('#annotation-tool-inset').click();
    await dragImage(page, [555, 125], [655, 185]);
    let [inset] = await objects(page);
    expect(inset.type).toBe('inset');
    near(inset.s[0][0], 555);
    const w = inset.p[1][0] - inset.p[0][0];
    near(w / (inset.s[1][0] - inset.s[0][0]), 2.5, 0.01);
    await expect(page.locator('#annotationLayer [data-type="inset"] use')).toHaveCount(1);
    await expect(page.locator('#annotationLayer #wpd-inset-source')).toHaveCount(1);
    expect(await page.locator('#annotationLayer [data-type="inset"] path').count()).toBe(4);

    // the copy shows the image: magenta squares in it
    // drag the copy: the source stays; drag the source: the copy stays
    await page.locator('#annotation-tool-select').click();
    const cx = (inset.p[0][0] + inset.p[2][0]) / 2,
        cy = (inset.p[0][1] + inset.p[2][1]) / 2;
    await dragImage(page, [cx, cy], [cx - 20, cy + 10]);
    let moved = (await objects(page))[0];
    expect(moved.s).toEqual(inset.s);
    near(moved.p[0][0], inset.p[0][0] - 20);
    await dragImage(page, [inset.s[0][0] + 50, inset.s[0][1] + 1], [inset.s[0][0] + 50, inset.s[0][1] + 21]);
    let moved2 = (await objects(page))[0];
    near(moved2.s[0][1], inset.s[0][1] + 20);
    expect(moved2.p).toEqual(moved.p);
    // resize the source from its corner
    const sb = moved2.s;
    await dragImage(page, [sb[2][0], sb[2][1]], [sb[2][0] + 20, sb[2][1] + 10]);
    const moved3 = (await objects(page))[0];
    near(moved3.s[2][0], sb[2][0] + 20);
    expect(moved3.s[0]).toEqual(sb[0]);

    // color bar
    await page.locator('#annotation-tool-colorbar').click();
    await dragImage(page, [730, 150], [750, 450]);
    await expect(page.locator('#annotationLayer .annotation-guide')).toHaveCount(0);
    // a click (here next to the bar's edge, where the start snaps) draws nothing
    await clickImage(page, 300, inset.s[0][1] - 40);
    await clickImage(page, 755, 300);
    expect(await objects(page)).toHaveLength(2);
    await page.locator('#annotation-tool-select').click();
    await clickImage(page, 740, 300);
    await page.locator('#annotation-cmap').selectOption('magma');
    await page.locator('#annotation-min').fill('10');
    await page.locator('#annotation-min').dispatchEvent('change');
    await page.locator('#annotation-max').fill('20');
    await page.locator('#annotation-max').dispatchEvent('change');
    await page.locator('#annotation-text').fill('Density');
    await page.locator('#annotation-text').dispatchEvent('change');
    const cb = (await objects(page))[1];
    expect([cb.cmap, cb.min, cb.max, cb.text]).toEqual(['magma', 10, 20, 'Density']);
    const cbg = page.locator('#annotationLayer [data-type="colorbar"]');
    await expect(cbg.locator('stop')).toHaveCount(9);
    await expect(cbg.locator('text')).toHaveText(['10', '12.5', '15', '17.5', '20', 'Density']);

    // SVG export: the image is embedded once, the inset uses it
    const svg = (await download(page, () => page.locator('#annotation-export-svg').click())).text();
    expect(svg.split('data:image/png').length - 1).toBe(1);
    expect(svg).toContain('href="#wpd-image"');

    // rotate the image: both boxes of the inset turn with it
    const before = await objects(page);
    await selectTree(page, 'Image');
    await page.locator('#image-editing-rotate').click();
    await page.locator('#image-editing-rotate-cw').click();
    await expect.poll(async () => (await objects(page))[0].s[0][0]).not.toBe(before[0].s[0][0]);
    const turned = (await objects(page))[0];
    const size = await page.evaluate(() => wpd.graphicsWidget.getImageSize());
    // 90° clockwise: (x, y) -> (H - y, x), H the old height
    near(turned.s[0][0], size.width - before[0].s[0][1], 1);
    near(turned.s[0][1], before[0].s[0][0], 1);
    await page.locator('#image-editing-undo').click();
    await expect.poll(async () => (await objects(page))[0].s[0][0]).toBeCloseTo(before[0].s[0][0], 6);

    // save and load: everything comes back
    const saved = await objects(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'smart');
    const project = await download(page, () =>
        page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(project.path);
    await expectPopupVisible(page, 'messagePopup');
    await page.locator('#messagePopup input[type=button]').click();
    await expect.poll(async () => (await objects(page)).length).toBe(2);
    expect(await objects(page)).toEqual(saved);
    await selectTree(page, 'Annotations');
    await expect(page.locator('#annotationLayer [data-type="inset"] use')).toHaveCount(1);
});

test('canvas: resolution check of placed pictures; poster templates', async ({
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
    near(dpi, 300 / (0.6 * 85 / 25.4), 2);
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
