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

// Calibrate axes by clicking, then extract, edit and view points by hand.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    addPoints,
    clickImage,
    imageToScreen,
    selectTree,
    datasetValues,
    expectClose,
    CHART,
    expectPopupVisible,
    waitForAppReady,
    closeStartPopup,
    calibrateAxesDialogButton,
} = require('./helpers');

test('XY calibration and manual extraction, delete and view data', async ({
    page
}) => {
    await openApp(page);
    const truth = [
        [1, 10],
        [5, 50],
        [9, 90]
    ];
    await loadImage(page, await makeChart(page));
    await calibrateXY(page, {
        name: 'Linear Axes'
    });

    await expect(page.locator('#tree-container')).toContainText('Linear Axes');
    await expect(page.locator('#tree-container')).toContainText('Default Dataset');

    await addPoints(page, truth.map(([x, y]) => CHART.toPixel(x, y)));
    // one click is ~1 image pixel: 1/60 in x and 1/4 in y
    expectClose(await datasetValues(page), truth, [0.05, 0.6]);

    // delete the middle point by clicking near it
    await page.locator('#delete-point-button').click();
    await clickImage(page, ...CHART.toPixel(5, 50));
    expectClose(await datasetValues(page), [truth[0], truth[2]], [0.05, 0.6]);

    // the data table shows the remaining values
    await selectTree(page, 'Datasets', 'Default Dataset');
    await page.locator('#dataset-item-tree-widget input[value="View Data"]').click();
    await expectPopupVisible(page, 'csv-window');
    const table = (await page.locator('#digitized-data-table').inputValue()).trim().split('\n')
        .map((row) => row.split(',').map(Number));
    expectClose(table, [truth[0], truth[2]], [0.05, 0.6]);
});

test('log scale calibration maps clicks to log values', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    // y from 1 at pixel 500 to 1000 at pixel 100: each decade is 400/3 px
    await calibrateXY(page, {
        values: [0, 10, 1, 1000],
        yLog: true
    });
    const decade = 400 / 3;
    await addPoints(page, [
        [160, 500 - decade],
        [400, 500 - 2 * decade]
    ]);
    const values = await datasetValues(page);
    expectClose(values.map(([x, y]) => [x, Math.log10(y)]), [
        [1, 1],
        [5, 2]
    ], [0.05, 0.02]);
});

test('adding a dataset selects it, and new points go to it', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await addPoints(page, [CHART.toPixel(2, 20)]);

    await page.locator('button[data-tooltip="Add Dataset"]').click();
    await expectPopupVisible(page, 'add-dataset-popup');
    await page.fill('#add-single-dataset-name-input', 'Second');
    await page.locator('#add-dataset-popup input[value="Add Single Dataset"]').click();
    await expectPopupVisible(page, 'add-dataset-popup', false);

    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset()?.name)).toBe('Second');
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    await addPoints(page, [CHART.toPixel(3, 30), CHART.toPixel(4, 40)]);

    expectClose(await datasetValues(page, 'Default Dataset'), [
        [2, 20]
    ], [0.05, 0.6]);
    expectClose(await datasetValues(page, 'Second'), [
        [3, 30],
        [4, 40]
    ], [0.05, 0.6]);
});

test('Snap on click: points land on markers, the ring previews, Alt and the toolbar button click exactly', async ({
    page
}) => {
    await openApp(page);
    // markers at sub-pixel positions; clicks 2-3 px off them
    const marks = [
        [250.3, 300.6],
        [400.7, 220.2],
        [550.4, 380.8]
    ];
    await loadImage(page, await makeChart(page, `(ctx) => {
        ctx.fillStyle = 'rgb(0,128,0)';
        for (const [x, y] of ${JSON.stringify(marks)}) {
            ctx.beginPath();
            ctx.arc(x, y, 5, 0, 2 * Math.PI);
            ctx.fill();
        }
    }`));
    // calibration clicks 2 px off the frame's corners land on them
    await calibrateXY(page, {
        pixels: [
            [102, 498],
            [698, 502],
            [98, 502],
            [102, 102]
        ]
    });
    const cal = await page.evaluate(() => {
        const axes = wpd.appData.getPlotData().getAxesColl()[0];
        const c = axes.calibration;
        const out = [];
        for (let i = 0; i < c.getCount(); i++) {
            out.push([c.getPoint(i).px, c.getPoint(i).py]);
        }
        return out;
    });
    CHART.calPixels.forEach(([x, y], k) => {
        expect(Math.hypot(cal[k][0] - x, cal[k][1] - y), `calibration point ${k}: ${cal[k]}`).toBeLessThan(0.3);
    });

    await page.locator('#manual-select-button').click();
    // the ring shows where a click will land
    const near = await imageToScreen(page, marks[0][0] + 2, marks[0][1] - 2);
    await page.mouse.move(near.x, near.y);
    const ring = page.locator('#click-snap-ring');
    await expect(ring).toBeVisible();
    const box = await ring.boundingBox();
    const at = await imageToScreen(page, ...marks[0]);
    expect(Math.hypot(box.x + box.width / 2 - at.x, box.y + box.height / 2 - at.y)).toBeLessThan(1.5);

    for (const [x, y] of marks) {
        await clickImage(page, x + 2, y - 2);
    }
    const pixels = () => page.evaluate(() => wpd.tree.getActiveDataset().getAllPixels().map(p => [p.x, p.y]));
    let got = await pixels();
    expect(got.length).toBe(3);
    got.forEach(([x, y], k) => {
        expect(Math.hypot(x - marks[k][0], y - marks[k][1]), `point ${k} at (${x}, ${y})`).toBeLessThan(0.3);
    });

    // Alt: exactly where clicked (to the screen pixel; snapped it would be 3 px off)
    await page.keyboard.down('Alt');
    await clickImage(page, marks[1][0] + 3, marks[1][1]);
    await page.keyboard.up('Alt');
    got = await pixels();
    expect(Math.hypot(got[3][0] - marks[1][0] - 3, got[3][1] - marks[1][1])).toBeLessThan(1.5);

    // off with the magnet button in the toolbar (and kept)
    const $snapBtn = page.locator('#snap-clicks-btn');
    await expect($snapBtn).toHaveClass(/pressed-button/);
    await $snapBtn.click();
    await expect($snapBtn).not.toHaveClass(/pressed-button/);
    expect(await page.evaluate(() => window.localStorage.getItem('wpd.snapClicks'))).toBe('off');
    await clickImage(page, marks[2][0] + 3, marks[2][1]);
    got = await pixels();
    expect(Math.hypot(got[4][0] - marks[2][0] - 3, got[4][1] - marks[2][1])).toBeLessThan(1.5);
    await page.mouse.move(near.x, near.y);
    await expect(ring).toBeHidden();
});

test('the magnified view hides and shows from the toolbar, kept between sessions', async ({
    page
}) => {
    await openApp(page);
    await closeStartPopup(page);
    const $zoom = page.locator('#zoom-div');
    const $btn = page.locator('#magnified-view-btn');
    const sidebarHeight = () => page.evaluate(() => document.getElementById('sidebar-controls-container').offsetHeight);
    await expect($zoom).toBeVisible();
    await expect($btn).toHaveClass(/pressed-button/);
    const before = await sidebarHeight();

    // hidden: the sidebar takes its room
    await $btn.click();
    await expect($zoom).toBeHidden();
    await expect(page.locator('#zoom-settings-button')).toBeHidden();
    await expect($btn).not.toHaveClass(/pressed-button/);
    expect(await sidebarHeight()).toBeGreaterThan(before + 200);

    await page.reload();
    await waitForAppReady(page);
    await closeStartPopup(page);
    await expect($zoom).toBeHidden();
    await page.locator('#magnified-view-btn').click();
    await expect($zoom).toBeVisible();
    expect(await sidebarHeight()).toBe(before);
});

test('keyboard: nudging and tool keys work after clicking outside the image, not while typing or with Ctrl/Cmd', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {}`));
    await calibrateXY(page);
    // Add Point with no points yet: the arrows have nothing to nudge (used to
    // throw), the tool keys still switch
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('d');
    await expect(page.locator('#delete-point-button')).toHaveClass(/pressed-button/);
    await addPoints(page, [
        [200, 300],
        [300, 250]
    ]);
    const pts = () => page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            out.push([ds.getPixel(i).x, ds.getPixel(i).y]);
        }
        return {
            pts: out,
            sel: ds.getSelectedPixels(),
            adjust: wpd.graphicsWidget.getActiveTool() instanceof wpd.AdjustDataPointTool
        };
    });
    await page.keyboard.press('s');
    expect((await pts()).adjust).toBe(true);
    await clickImage(page, 300, 250);
    expect((await pts()).sel).toEqual([1]);

    // a click on the sidebar (or a toolbar button) no longer cuts the keys off
    await page.locator('#acquire-data-sidebar').click({
        position: {
            x: 5,
            y: 5
        }
    });
    let x0 = (await pts()).pts[1][0];
    await page.keyboard.press('ArrowRight');
    expect((await pts()).pts[1][0]).toBeGreaterThan(x0);
    await page.locator('#extended-crosshair-btn').click();
    x0 = (await pts()).pts[1][0];
    await page.keyboard.press('ArrowLeft');
    expect((await pts()).pts[1][0]).toBeLessThan(x0);

    // Ctrl/Cmd+A is the browser's, not "Add Point"
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Meta+a');
    expect((await pts()).adjust).toBe(true);

    // typing in a field doesn't move points or switch tools
    const before = await pts();
    const $field = page.locator('#acquire-data-sidebar input[type="text"]:visible').first();
    await $field.click();
    await page.keyboard.type('ads');
    await page.keyboard.press('ArrowRight');
    expect(await pts()).toEqual(before);
});

test('bar charts: E edits the selected label, then W/Q/E and the arrows carry on', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {
        ctx.fillStyle = '#4c72b0';
        for (const [x, v] of [[200, 40], [320, 75], [440, 55]]) ctx.fillRect(x - 30, 500 - 4 * v, 60, 4 * v);
    }`));
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-bar').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await clickImage(page, 100, 500);
    await clickImage(page, 100, 100);
    await page.fill('#bar-axes-p1', '0');
    await page.fill('#bar-axes-p2', '100');
    await page.locator('#bar-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    await addPoints(page, [
        [200, 340],
        [320, 200],
        [440, 280]
    ]);
    const state = () => page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            out.push(ds.getPixel(i).metadata.label);
        }
        return {
            labels: out,
            sel: ds.getSelectedPixels(),
            y2: ds.getPixel(2).y
        };
    });

    await page.keyboard.press('s');
    await clickImage(page, 200, 340);
    expect((await state()).sel).toEqual([0]);

    // E opens the editor on the selected bar (the label selected: typing replaces it)
    await page.keyboard.press('e');
    await expectPopupVisible(page, 'data-point-label-editor');
    await page.keyboard.type('Alpha');
    await page.keyboard.press('Enter');
    await expectPopupVisible(page, 'data-point-label-editor', false);
    let s = await state();
    expect(s.labels[0]).toBe('Alpha');
    expect(s.sel).toEqual([0]);

    // W: next bar, E again, OK with the mouse
    await page.keyboard.press('w');
    expect((await state()).sel).toEqual([1]);
    await page.keyboard.press('e');
    await expectPopupVisible(page, 'data-point-label-editor');
    await page.keyboard.type('Beta');
    await page.locator('#data-point-label-editor input[type=button]').first().click();
    await expectPopupVisible(page, 'data-point-label-editor', false);
    expect((await state()).labels[1]).toBe('Beta');

    // keys still reach the tool after the mouse OK
    await page.keyboard.press('w');
    expect((await state()).sel).toEqual([2]);
    // Q goes back, as the Keyboard Shortcuts window says (#489)
    await page.keyboard.press('q');
    expect((await state()).sel).toEqual([1]);
    await page.keyboard.press('w');
    expect((await state()).sel).toEqual([2]);
    const shortcut = (key) => page.locator('#adjust-data-points-keyboard-shortcuts-window tr', {
        has: page.locator('td', {
            hasText: new RegExp('^' + key + ' -$')
        })
    }).locator('td').nth(1);
    await expect(shortcut('Q')).toHaveText('Select previous point');
    await expect(shortcut('W')).toHaveText('Select next point');
    const y = (await state()).y2;
    await page.keyboard.press('ArrowDown');
    expect((await state()).y2).toBeGreaterThan(y);

    // Escape cancels and keeps the label
    await page.keyboard.press('e');
    await expectPopupVisible(page, 'data-point-label-editor');
    await page.keyboard.type('Gamma');
    await page.keyboard.press('Escape');
    await expectPopupVisible(page, 'data-point-label-editor', false);
    s = await state();
    expect(s.labels).toEqual(['Alpha', 'Beta', 'Bar2']);
    expect(s.sel).toEqual([2]);

    // with nothing selected, E switches to Edit Labels as before
    await page.evaluate(() => wpd.tree.getActiveDataset().unselectAll());
    await page.keyboard.press('e');
    await expect(page.locator('#edit-data-labels')).toHaveClass(/pressed-button/);
});

test.describe('on a 2x display', () => {
    test.use({
        deviceScaleFactor: 2
    });

    test('the layers sit on whole device pixels; points have a halo and a dark ring', async ({
        page
    }) => {
        await openApp(page);
        // a curve in the dataset's own color
        await loadImage(page, await makeChart(page, `(ctx) => {
            ctx.strokeStyle = 'rgb(200,0,0)'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(100, 300); ctx.lineTo(700, 300); ctx.stroke();
        }`));
        await calibrateXY(page);
        await addPoints(page, [
            [400, 300]
        ]);
        await page.evaluate(() => {
            wpd.tree.getActiveDataset().colorRGB = new wpd.Color(200, 0, 0);
            wpd.graphicsWidget.zoomFit();
        });
        const layout = await page.evaluate(() => {
            const c = document.getElementById('data-canvas');
            const r = c.getBoundingClientRect();
            return {
                raster: c.width,
                css: r.width,
                left: r.left,
                top: r.top
            };
        });
        expect(layout.css * 2).toBeCloseTo(layout.raster, 6);
        expect(layout.left * 2).toBeCloseTo(Math.round(layout.left * 2), 6);
        expect(layout.top * 2).toBeCloseTo(Math.round(layout.top * 2), 6);

        // across the marker: the fill, then the dark ring, then the white halo
        const ring = await page.evaluate(() => {
            const p = wpd.graphicsWidget.imageToCanvasPx(400, 300);
            const ctx = document.getElementById('data-canvas').getContext('2d');
            const at = (dx) => Array.from(ctx.getImageData(Math.round(p.x + dx), Math.round(p.y), 1, 1).data);
            return {
                center: at(0),
                ring: at(-9),
                halo: at(-11.5)
            };
        });
        expect(ring.center.slice(0, 3)).toEqual([200, 0, 0]);
        expect(Math.max(...ring.ring.slice(0, 3))).toBeLessThan(90);
        expect(ring.ring[3]).toBeGreaterThan(150);
        expect(Math.min(...ring.halo.slice(0, 3))).toBeGreaterThan(200);
        expect(ring.halo[3]).toBeGreaterThan(150);
    });
});

test('at high zoom the overlay layers cover the view, not the whole image; points still draw and click right', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await addPoints(page, [CHART.toPixel(5, 50)]);
    const at = CHART.toPixel(5, 50);
    // the marker's pixel on the data layer, in the layer's own pixels
    const markerOnLayer = () => page.evaluate(() => {
        const gw = wpd.graphicsWidget;
        const o = gw.getOverlayRect();
        const p = wpd.tree.getActiveDataset().getPixel(0);
        const c = gw.imageToCanvasPx(p.x, p.y);
        const ctx = document.getElementById('data-canvas').getContext('2d');
        const px = ctx.getImageData(Math.round(c.x - o.x), Math.round(c.y - o.y), 1, 1).data;
        return {
            o: o,
            alpha: px[3],
            layer: [ctx.canvas.width, ctx.canvas.height],
            full: gw.getDisplaySize()
        };
    });

    await page.evaluate(([x, y]) => {
        const gw = wpd.graphicsWidget;
        gw.zoomToImageRect(x - 2, y - 2, x + 2, y + 2, 0);
    }, at);
    let r = await markerOnLayer();
    const full = r.full.width * r.full.height;
    expect(r.layer[0] * r.layer[1]).toBeLessThan(full / 20);
    expect(r.alpha).toBeGreaterThan(200);

    // scrolled far away and back: placed again, still drawn
    await page.evaluate(() => {
        const c = document.getElementById('graphics-container');
        c.scrollLeft = 0;
        c.scrollTop = 0;
    });
    await page.waitForTimeout(100);
    const moved = await page.evaluate(() => wpd.graphicsWidget.getOverlayRect());
    expect(moved.x).toBe(0);
    expect(moved.y).toBe(0);
    await page.evaluate(([x, y]) => wpd.graphicsWidget.zoomToImageRect(x - 2, y - 2, x + 2, y + 2, 0), at);
    await page.waitForTimeout(100);
    r = await markerOnLayer();
    expect(r.alpha).toBeGreaterThan(200);

    // a click lands where it is meant to
    await page.locator('#manual-select-button').click();
    await clickImage(page, at[0] + 1.5, at[1] + 1);
    const pts = await page.evaluate(() => wpd.tree.getActiveDataset().getAllPixels().map((p) => [p.x, p.y]));
    expect(pts.length).toBe(2);
    expectClose(pts[1], [at[0] + 1.5, at[1] + 1], [0.3, 0.3]);
});
